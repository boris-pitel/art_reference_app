import {win32} from 'node:path';
import {complete,stopped} from './bittorrent.js';
import {canonicalDownloadPath,inside,locateFiles,moveFiles,videoFile,incomingRoot} from './files.js';
import {synologyRoot,attachSynologyFile} from '../core/synology.js';
import {importSynologyMetadata} from '../core/synology-import.js';
import {indexMovies} from '../isearch/update-movies.js';
import {convertImportedSubtitles} from './subtitles.js';
import {notifyJellyfin} from './jellyfin.js';

export function createPipeline({store,api,matcher,db,databasePath,indexPath,root=synologyRoot,incoming=incomingRoot,indexer=indexMovies,locate=locateFiles,move=moveFiles,attach=attachSynologyFile,importMetadata=importSynologyMetadata,subtitles=convertImportedSubtitles,notifyLibrary=notifyJellyfin,now=Date.now}){
 const save=job=>store.put(job);
 // Music and other downloads without a film have nothing to identify, so they never wait for a review.
 const notFilm=job=>{job.stage='other';job.error=null;job.message='Not a film: nothing to import here. The files stay in the incoming folder.';save(job);};
 async function process(job,torrent){
  if(!job.files){
   job.progress=torrent.progress;job.name=torrent.name;
   if(!complete(torrent)){
    job.stage='downloading';
    job.message=torrent.status&16?'BitTorrent reports an error':torrent.status&2?'Checking files in BitTorrent':torrent.status&32?'Paused in BitTorrent':!(torrent.status&1)?'Stopped in BitTorrent':torrent.downloadSpeed>0?'Downloading':'Waiting for data in BitTorrent';
    save(job);return;
   }
   // Completion must be confirmed by the client AND every selected file's counter.
   const files=await api.files(job.hash);
   if(files.filter(f=>f.priority>0).some(f=>f.downloaded!==f.size))throw new Error('BitTorrent still reports unfinished files.');
   await api.stop(job.hash);const current=(await api.list()).find(t=>t.hash===job.hash);
   if(!current||!complete(current)||!stopped(current)){job.stage='stopping';save(job);return;}
   const located=await locate(current,files,{root,incoming});if(!located)return;
   job.files=located;job.stoppedAt=new Date(now()).toISOString();job.stage='identifying';save(job);
  }
  if(!job.metadata){
   const videos=job.files.filter(f=>videoFile(f.name));
   if(!videos.length){notFilm(job);return;}
   if(job.choice){job.metadata=await matcher.details(job.choice.tmdbId,{director:job.choice.director});job.mainFile=job.choice.mainFile;}
   else if(videos.length===1){job.metadata=await matcher.automatic(job.name);job.mainFile=videos[0].index;}
   if(!job.metadata){job.stage='review';job.message='Confirm the movie title and year before importing.';save(job);return;}
   if(!videos.some(f=>f.index===job.mainFile))throw new Error('Choose one of the downloaded movie files.');save(job);
  }
  if(!job.movieId){const imported=importMetadata(db,job.metadata.expected,job.metadata.item,job.metadata.checkedAt);job.movieId=imported.movieId;save(job);}
  if(!job.primaryPath){
   // Reconfirm the stopped state immediately before any file moves.
   const current=(await api.list()).find(t=>t.hash===job.hash);
   if(!current)throw new Error('The client job disappeared before its files could be organized.');
   await api.stop(job.hash);const checked=(await api.list()).find(t=>t.hash===job.hash);
   if(!checked||!stopped(checked))throw new Error('BitTorrent has not confirmed the torrent is stopped.');
   job.stage='moving';save(job);job.primaryPath=await move(job,job.metadata,save,{root,incoming});save(job);
  }
  // Runs once, after the move: per-file problems are recorded and never block the import.
  if(!job.subtitlesChecked){job.subtitleConversions=await subtitles(job);job.subtitlesChecked=true;save(job);}
  if(!job.registered){job.stage='registering';save(job);await attach(db,job.movieId,win32.relative(root,job.primaryPath),{root});job.registered=true;save(job);}
  // Let Jellyfin pick up the new folder now rather than at its next 12-hourly scan; a failure is recorded, not retried.
  if(!job.libraryNotified){try{job.libraryNotice=await notifyLibrary(job,{root});}catch(error){job.libraryNotice={status:'error',error:error.message};}job.libraryNotified=true;save(job);}
  if(!job.indexed){job.stage='indexing';save(job);await indexer({databasePath,indexPath,movieIds:[job.movieId]});job.indexed=true;save(job);}
  job.stage='cleanup';save(job);
  // Job removal is metadata-only. All video/subtitle files are retained in the library.
  if((await api.list()).some(t=>t.hash===job.hash)){await api.stop(job.hash);const checked=(await api.list()).find(t=>t.hash===job.hash);if(checked&&!stopped(checked))throw new Error('Client job must be stopped before clearing it.');await api.forget(job.hash);}
  if((await api.list()).some(t=>t.hash===job.hash))throw new Error('BitTorrent has not yet cleared the finished client job.');
  job.stage='ready';job.message='Available on Synology; similar-film search is ready.';job.error=null;job.readyAt=new Date(now()).toISOString();save(job);
 }
 return {async tick(){const torrents=await api.list();let handled=0;
  const seen=new Set();
  for(const torrent of torrents){let job=store.get(torrent.hash);
   if(!job){let directory;try{directory=canonicalDownloadPath(torrent.directory,{root});}catch{continue;}
    if(directory.toLowerCase()!==incoming.toLowerCase()&&!inside(incoming,directory))continue;
    job={hash:torrent.hash,name:torrent.name,stage:'downloading',createdAt:new Date(now()).toISOString(),attempts:0};
   }
   seen.add(job.hash);
   try{
    if(job.stage!=='ready'&&complete(torrent)&&!stopped(torrent))await api.stop(job.hash);
    if(job.stage==='ready'||job.stage==='other'||job.stage==='review'&&!job.choice||job.retryAt>now())continue;
    job.error=null;await process(job,torrent);handled++;
   }catch(error){job.error=error.message;job.attempts=(job.attempts||0)+1;job.retryAt=now()+Math.min(300000,5000*2**Math.min(6,job.attempts));save(job);}
  }
  // A crash after clearing the client record must not strand a fully published import.
  for(const job of store.all())if(!seen.has(job.hash)&&job.stage==='cleanup'&&job.registered&&job.indexed){job.stage='ready';job.message='Available on Synology; similar-film search is ready.';job.error=null;save(job);}
  // A successful full client snapshot is authoritative for unfinished jobs.
  // Retain the checkpoint so a re-added torrent can resume; never remove files.
  for(const job of store.all())if(!seen.has(job.hash)&&['downloading','stopping'].includes(job.stage)&&!job.files&&!job.destination&&!job.registered){job.stage='absent';job.error=null;job.message='No longer in BitTorrent';save(job);}
  // Downloads without a film leave the list once their torrent is removed (including those an older version sent to review).
  for(const job of store.all())if(['review','other'].includes(job.stage)&&job.files?.length&&!job.destination&&!job.files.some(f=>videoFile(f.name))){if(!seen.has(job.hash)){job.stage='absent';job.error=null;job.message='No longer in BitTorrent';save(job);}else if(job.stage==='review')notFilm(job);}
  return {handled,observed:torrents.length};
 }};
}
