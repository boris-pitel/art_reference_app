import {mkdir,readFile,writeFile,rename,open,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {backup} from 'node:sqlite';
import {collect} from './collect.js';
import {provider,readExport} from './index.js';
import {openDatabase,importMovies} from '../../core/database.js';
import {directorKey} from '../../public/catalogue.js';
const runId=new Date().toISOString().replace(/[:.]/g,'-'),folder=resolve('data/mubi_refresh',runId),statusPath='data/mubi_refresh_status.json';
await mkdir(folder,{recursive:true});
const save=async(p,v)=>{await writeFile(p+'.tmp',JSON.stringify(v,null,2));await rename(p+'.tmp',p);};
const state={runId,running:true,state:'scanning',startedAt:new Date().toISOString(),scope:'MUBI public observed-US standalone film catalogue; series/episodes excluded',results:[]};
const progress=async()=>{const counts={};for(const r of state.results)counts[r.state]=(counts[r.state]||0)+1;await save(join(folder,'journal.json'),state);await save(statusPath,{...state,results:undefined,counts,checked:state.results.length,folder,updatedAt:new Date().toISOString()});};
let lock,db;
try{
 lock=await open('data/mubi.lock','wx');await lock.writeFile(JSON.stringify({pid:process.pid,runId}));await progress();
 let previous;try{previous=JSON.parse(await readFile('data/mubi_catalogue.json','utf8'));await save(join(folder,'previous-catalogue.json'),previous);}catch(e){if(e.code!=='ENOENT')throw e;}
 await collect(['--refresh']);
 const payload=JSON.parse(await readFile('data/mubi_movies.json','utf8')),rows=readExport(payload,{forImport:true});await save(join(folder,'export.json'),payload);
 db=openDatabase(resolve('data/movies.sqlite'));
 const listed=db.prepare("SELECT movie_id FROM provider_movies WHERE provider_id='mubi' AND provider_movie_id=?");
 const liveIds=db.prepare("SELECT provider_movie_id FROM provider_movies WHERE provider_id='mubi'").all().map(r=>r.provider_movie_id);
 const oldIds=new Set(previous?.films?.map(i=>String(i.film.id))||liveIds),currentIds=new Set(rows.map(r=>r.providerMovieId));
 const selected=rows.filter(r=>!listed.get(r.providerMovieId));
 const changes={addedSinceSnapshot:rows.filter(r=>!oldIds.has(r.providerMovieId)).map(r=>({id:r.providerMovieId,title:r.title})),missingNeedsVerification:[...oldIds].filter(id=>!currentIds.has(id))};await save(join(folder,'changes.json'),changes);
 Object.assign(state,{state:'importing',discovered:rows.length,selected:selected.length,excludedSeriesEpisodes:payload.excluded.length,missingNeedsVerification:changes.missingNeedsVerification.length,upcoming:rows.filter(r=>r.detailsStatus==='upcoming').length});
 await mkdir('data/backups',{recursive:true});state.backupPath=resolve('data/backups/before-mubi-refresh-'+Date.now()+'.sqlite');await backup(db,state.backupPath);await progress();
 const titles=new Map();for(const c of db.prepare("SELECT id,title,year,director,country,description,runtime_minutes FROM movies WHERE content_type='film'").all()){const k=directorKey(c.title);if(!titles.has(k))titles.set(k,[]);titles.get(k).push(c);}
 const names=s=>(s||'').split(/[;,]/).map(directorKey).filter(Boolean);
 for(const row of selected){
  const candidates=(titles.get(directorKey(row.title))||[]).filter(c=>!row.year||!c.year||Math.abs(row.year-c.year)<=1),dirs=names(row.director);
  const compatible=candidates.filter(c=>!dirs.length||!names(c.director).length||names(c.director).some(n=>dirs.includes(n)));
  const matches=compatible.filter(c=>row.year&&c.year&&dirs.length&&names(c.director).some(n=>dirs.includes(n)));
  if(matches.length!==1&&compatible.length){state.results.push({id:row.providerMovieId,title:row.title,state:'needs-review',candidates:compatible.map(c=>c.id),record:row});await progress();continue;}
  const match=matches[0];
  importMovies(db,provider,[row],{preserveMovieMetadata:true,resolveMovieId:()=>match?.id});const movieId=listed.get(row.providerMovieId).movie_id;
  state.results.push({id:row.providerMovieId,title:row.title,state:match?'linked-existing-title':'new-title-imported',movieId,offerStatus:row.detailsStatus});
  if(!match){const k=directorKey(row.title);if(!titles.has(k))titles.set(k,[]);titles.get(k).push({id:movieId,title:row.title,year:row.year,director:row.director});}
  await progress();
 }
 state.running=false;state.state='complete';state.finishedAt=new Date().toISOString();await progress();console.log(JSON.stringify({state:state.state,discovered:rows.length,selected:selected.length,folder}));
}catch(e){state.running=false;state.state='failed';state.error=e.code||e.message;await progress();throw e;}finally{db?.close();if(lock){await lock.close();await unlink('data/mubi.lock');}}
