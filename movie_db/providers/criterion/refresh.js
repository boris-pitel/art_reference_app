import {mkdir,readFile,writeFile,rename,open,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {backup} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {request} from './collect.js';
import {fetchCatalogue,parseDetails,catalogueOnly} from './parse.js';
import {provider} from './index.js';
import {validate} from '../../core/validate.js';
import {openDatabase,importMovies} from '../../core/database.js';
import {directorKey} from '../../public/catalogue.js';

const runId=new Date().toISOString().replace(/[:.]/g,'-'),folder=resolve('data/criterion_refresh',runId),statusPath='data/criterion_refresh_status.json';
await mkdir(folder,{recursive:true});
const save=async(p,v)=>{await writeFile(p+'.tmp',JSON.stringify(v,null,2));await rename(p+'.tmp',p);};
const state={runId,running:true,state:'scanning',startedAt:new Date().toISOString(),results:[],scope:'Criterion Channel public all-films catalogue, observed default market'};
const progress=async()=>{const counts={};for(const r of state.results)counts[r.state]=(counts[r.state]||0)+1;await save(join(folder,'journal.json'),state);await save(statusPath,{...state,results:undefined,checked:state.results.length,counts,folder,updatedAt:new Date().toISOString()});};
let lock,db;
try{
 lock=await open('data/criterion.lock','wx');await lock.writeFile(JSON.stringify({pid:process.pid,runId}));await progress();
 let previous;try{previous=JSON.parse(await readFile('data/criterion_catalogue.json','utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const {items,total}=await fetchCatalogue(async key=>{const params=new URLSearchParams({page_limit:'60'});if(key!=null)params.set('pagination_key',key);const page=await request('https://www.criterionchannel.com/api/all-films/results?'+params,true);await delay(150);return page;},(count,expected)=>{state.scanned=count;state.expected=expected;});
 const snapshot={complete:true,checkedAt:new Date().toISOString(),items,total};await save(join(folder,'catalogue.json'),snapshot);
 db=openDatabase(resolve('data/movies.sqlite'));
 const listed=db.prepare("SELECT movie_id FROM provider_movies WHERE provider_id='criterion' AND provider_movie_id=?");
 const liveIds=db.prepare("SELECT provider_movie_id FROM provider_movies WHERE provider_id='criterion'").all().map(r=>r.provider_movie_id);
 const oldIds=new Set(previous?.items?.map(i=>i.mediaid)||liveIds),nowIds=new Set(items.map(i=>i.mediaid));
 const selected=items.filter(i=>!listed.get(i.mediaid));
 const changes={addedSinceSnapshot:items.filter(i=>!oldIds.has(i.mediaid)),missingNeedsVerification:[...oldIds].filter(id=>!nowIds.has(id)),notLinked: selected.map(i=>i.mediaid)};await save(join(folder,'changes.json'),changes);
 Object.assign(state,{discovered:total,selected:selected.length,missingNeedsVerification:changes.missingNeedsVerification.length,state:'importing'});await progress();
 state.backupPath=resolve('data/backups/before-criterion-refresh-'+Date.now()+'.sqlite');await mkdir('data/backups',{recursive:true});await backup(db,state.backupPath);
 const titles=new Map();for(const row of db.prepare('SELECT id,title,year,director,country,runtime_minutes,description,cast_text,content_type FROM movies').all()){const k=directorKey(row.title);if(!titles.has(k))titles.set(k,[]);titles.get(k).push(row);}
 const names=value=>(value||'').split(/[;,]/).map(directorKey).filter(Boolean);
 for(const item of selected){
  try{
   let parsed;try{parsed=parseDetails(await request('https://www.criterionchannel.com/'+(item.contentType==='series'?'series':'films')+'/'+encodeURIComponent(item.mediaid)),item,new Date().toISOString());}catch(e){if(e.status!==404)throw e;parsed=catalogueOnly(item,new Date().toISOString());}
   const row=validate([{...parsed,contentType:item.contentType}],provider)[0];
   const candidates=(titles.get(directorKey(row.title))||[]).filter(c=>c.content_type===row.contentType&&(!c.year||!row.year||Math.abs(c.year-row.year)<=1));
   const directors=names(row.director),cast=new Set(names(row.cast));
   const compatible=candidates.filter(c=>!directors.length||!names(c.director).length||names(c.director).some(n=>directors.includes(n)));
   const matches=compatible.filter(c=>c.year&&row.year&&Math.abs(c.year-row.year)<=1&&((directors.length&&names(c.director).some(n=>directors.includes(n)))||names(c.cast_text).filter(n=>cast.has(n)).length>=2));
   let match;
   if(matches.length===1)match=matches[0];
   else if(compatible.length){state.results.push({id:item.mediaid,title:row.title,state:'needs-review',candidates:compatible.map(c=>c.id),record:row});continue;}
   if(row.detailsStatus!=='ok'&&!match){state.results.push({id:item.mediaid,title:row.title,state:'needs-review',reason:'Detail page unavailable; insufficient metadata',candidates:[],record:row});continue;}
   importMovies(db,provider,[row],{preserveMovieMetadata:true,resolveMovieId:()=>match?.id});
   const movieId=listed.get(item.mediaid).movie_id;state.results.push({id:item.mediaid,title:row.title,state:match?'linked-existing-title':'new-title-imported',movieId});
   if(!match){const k=directorKey(row.title);if(!titles.has(k))titles.set(k,[]);titles.get(k).push({id:movieId,title:row.title,year:row.year,director:row.director,country:row.country,runtime_minutes:row.runtimeMinutes,cast_text:row.cast,content_type:row.contentType});}
  }catch(e){state.results.push({id:item.mediaid,title:item.title,state:'error',error:e.message});if(/region block/.test(e.message))throw e;}
  await progress();await delay(200);
 }
 state.running=false;state.state=state.results.some(r=>r.state==='error')?'completed-with-errors':'complete';state.finishedAt=new Date().toISOString();await progress();await save('data/criterion_catalogue.json',snapshot);console.log(JSON.stringify({state:state.state,discovered:total,selected:selected.length,folder}));
}catch(e){state.running=false;state.state='failed';state.error=e.code||e.message;await progress();throw e;}finally{db?.close();if(lock){await lock.close();await unlink('data/criterion.lock');}}
