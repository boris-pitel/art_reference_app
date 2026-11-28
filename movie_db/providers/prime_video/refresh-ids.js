import {loadEnvFile} from 'node:process';
import {readFile,writeFile,mkdir,rename,open,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createTmdb} from '../../enrichment/tmdb.js';
import {providerCatalogue} from './parse.js';
import {discoverAll} from './discover.js';
import {compareCatalogueIds,catalogueId} from './id-diff.js';
try{loadEnvFile(resolve('.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
const started=Date.now(),runId=new Date().toISOString().replace(/[:.]/g,'-'),folder=resolve('data/prime_video_id_refresh',runId),statusPath=resolve('data/prime_video_id_refresh_status.json'),lockPath=resolve('data/prime_video.lock');await mkdir(folder,{recursive:true});
const atomic=async(path,value)=>{await writeFile(path+'.tmp',JSON.stringify(value,null,2));await rename(path+'.tmp',path);};
let lock;const status={running:true,state:'starting',runId,startedAt:new Date().toISOString(),scope:'TMDb/JustWatch dated US Amazon movies and series, including Prime, rent/buy and channels; excludes undated titles; not a direct exhaustive Amazon feed',pagesRead:0,requests:0};
const client=createTmdb(join(folder,'cache'),{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:20000,intervalMs:400,cacheTtlMs:0});
const progress=async()=>atomic(statusPath,{...status,requests:client.requests,elapsedSeconds:Math.round((Date.now()-started)/1000),updatedAt:new Date().toISOString()});
try{
 try{lock=await open(lockPath,'wx');}catch{throw Error('Another Prime Video collector holds the lock; no concurrent scan started.');}await lock.writeFile(JSON.stringify({pid:process.pid,runId}));await progress();
 const previous=JSON.parse(await readFile('data/prime_video_catalogue.json','utf8'));if(!previous.complete||!Array.isArray(previous.items))throw Error('Previous complete ID snapshot is missing.');
 const providers=providerCatalogue([(await client.request('/watch/providers/movie',{watch_region:'US'})).data,(await client.request('/watch/providers/tv',{watch_region:'US'})).data]);
 const through=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),items=[],partitions=[];
 for(const type of ['movie','tv']){status.state='scanning-'+type;await progress();const found=await discoverAll(client,type,providers,async page=>{status.pagesRead++;status.partition=page;if(status.pagesRead%10===0||page.page===1)await progress();if(status.pagesRead%100===0)console.log(JSON.stringify({state:status.state,pages:status.pagesRead,requests:client.requests,elapsedSeconds:Math.round((Date.now()-started)/1000)}));},{through});items.push(...found.items);partitions.push(...found.partitions);await atomic(join(folder,type+'-ids.json'),found);}
 const changes=compareCatalogueIds(previous.items,items),db=new DatabaseSync('data/movies.sqlite',{readOnly:true});db.exec('PRAGMA busy_timeout=5000');const listed=new Set(db.prepare("select provider_movie_id from provider_movies where provider_id='prime_video'").all().map(r=>r.provider_movie_id));db.close();
 const unlisted=items.filter(item=>!listed.has(catalogueId(item))),snapshot={complete:true,scope:status.scope,checkedAt:new Date().toISOString(),through,items,partitions,providers};await atomic(join(folder,'catalogue.json'),snapshot);
 const summary={...status,running:false,state:'complete',finishedAt:new Date().toISOString(),previousSnapshotAt:previous.checkedAt,films:items.filter(i=>i.type==='movie').length,series:items.filter(i=>i.type==='tv').length,total:items.length,addedSinceSnapshot:changes.added.length,missingSinceSnapshot:changes.missing.length,unchanged:changes.unchanged,notLinkedInLiveCatalogue:unlisted.length,requests:client.requests,elapsedSeconds:Math.round((Date.now()-started)/1000),snapshot:join(folder,'catalogue.json'),catalogueModified:false,missingPolicy:'Missing IDs require separate verification; no offers or catalogue entries were removed.'};
 await atomic(join(folder,'changes.json'),{summary,added:changes.added,missingNeedsVerification:changes.missing,notLinkedInLiveCatalogue:unlisted});await atomic(resolve('output/prime-id-refresh-report.json'),summary);await atomic(statusPath,summary);console.log(JSON.stringify(summary));
}catch(error){status.running=false;status.state='failed';status.error=error.code||error.message;await progress();console.error(status.error);process.exitCode=1;}finally{if(lock){await lock.close();await unlink(lockPath);}}
