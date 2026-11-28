import {loadEnvFile} from 'node:process';
import {readFile,writeFile,rename,mkdir,open,unlink} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {backup} from 'node:sqlite';
import {createTmdb} from '../../enrichment/tmdb.js';
import {saveTmdb} from '../../enrichment/tmdb-store.js';
import {openDatabase,importMovies} from '../../core/database.js';
import {provider,parsePrime} from './parse.js';
import {validate} from '../../core/validate.js';

try{loadEnvFile(resolve('.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
const scan=JSON.parse(await readFile('data/prime_video_id_refresh_status.json','utf8'));
if(scan.state!=='complete')throw Error('A completed ID scan is required');
const folder=dirname(scan.snapshot),snapshot=JSON.parse(await readFile(scan.snapshot,'utf8'));
const changes=JSON.parse(await readFile(join(folder,'changes.json'),'utf8'));
const reviewedAliases=JSON.parse(await readFile(new URL('./reviewed-source-aliases.json',import.meta.url),'utf8'));
const journal=join(folder,'import.json'),statusPath=resolve('data/prime_video_refresh_import_status.json');
const save=async(path,value)=>{await writeFile(path+'.tmp',JSON.stringify(value,null,2));await rename(path+'.tmp',path);};
let state;try{state=JSON.parse(await readFile(journal,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
state??={runId:scan.runId,startedAt:new Date().toISOString(),results:[],backupPath:null};
let lock,db;
const client=createTmdb(join(folder,'details-cache'),{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:10000,intervalMs:400,cacheTtlMs:86400000});
const checkpoint=async(running=true)=>{await save(journal,state);const counts={};for(const r of state.results)counts[r.state]=(counts[r.state]||0)+1;await save(statusPath,{runId:scan.runId,running,state:running?'importing':state.error?'failed':'complete',selected:changes.notLinkedInLiveCatalogue.length,checked:state.results.length,counts,requests:client.requests,startedAt:state.startedAt,updatedAt:new Date().toISOString(),backupPath:state.backupPath,error:state.error||null});};
try{
 lock=await open('data/prime_video.lock','wx');await lock.writeFile(JSON.stringify({pid:process.pid,runId:scan.runId,task:'import-refresh'}));
 db=openDatabase(resolve('data/movies.sqlite'));
 if(!state.backupPath){await mkdir('data/backups',{recursive:true});state.backupPath=resolve('data/backups/before-prime-refresh-'+Date.now()+'.sqlite');await backup(db,state.backupPath);}
 delete state.error;await checkpoint();
 const done=new Set(state.results.filter(r=>r.state!=='error').map(r=>r.id));
 state.results=state.results.filter(r=>r.state!=='error');
 const listing=db.prepare("SELECT movie_id FROM provider_movies WHERE provider_id='prime_video' AND provider_movie_id=?");
 const identities=db.prepare("SELECT DISTINCT movie_id FROM movie_external_ids WHERE source='tmdb' AND external_id=?");
 const possible=db.prepare('SELECT id FROM movies WHERE lower(title)=lower(?) AND content_type=? AND (? IS NULL OR year BETWEEN ?-1 AND ?+1)');
 let batch=[];
 async function flush(){
  if(!batch.length)return;
  const rows=batch.map(b=>b.row),matches=new Map(batch.map(b=>[b.row.providerMovieId,b.match]));
  importMovies(db,provider,rows,{preserveMovieMetadata:true,resolveMovieId:r=>matches.get(r.providerMovieId)});
  saveTmdb(db,rows.map(row=>({movieId:listing.get(row.providerMovieId).movie_id,status:'matched',sourceId:row.providerMovieId,sourceUrl:row.sourceUrl,checkedAt:row.checkedAt,plot:null,keywords:row.rawSource.keywords,evidence:row.rawSource.evidence})));
  for(const b of batch)state.results.push({id:b.row.providerMovieId,title:b.row.title,movieId:listing.get(b.row.providerMovieId).movie_id,state:b.match==null?'new-film-imported':'linked-existing-film'});
  batch=[];await checkpoint();
 }
 for(const item of changes.notLinkedInLiveCatalogue){
  const id=item.type+':'+item.id;if(done.has(id))continue;
  try{
   if(listing.get(id)){state.results.push({id,state:'already-imported'});continue;}
   const alias=reviewedAliases[id],canonical=alias&&listing.get(alias.canonicalId);
   if(canonical){state.results.push({id,title:item.title,state:'duplicate-source-ignored',movieId:canonical.movie_id,canonicalId:alias.canonicalId,reason:alias.reason});continue;}
   const response=await client.request('/'+item.type+'/'+item.id,{append_to_response:item.type==='tv'?'aggregate_credits,keywords,external_ids,watch/providers':'credits,keywords,external_ids,watch/providers'});
   if(response.data.id!==item.id)throw Error('Discovery identity mismatch');
   const parsed=parsePrime(response.data,item.type,snapshot.providers,response.checkedAt);
   if(parsed.excluded){state.results.push({id,state:'no-current-offer',reason:parsed.reason});continue;}
   const row=validate([parsed],provider)[0],ids=identities.all(id).map(r=>r.movie_id);
   const candidates=ids.length?ids:possible.all(row.title,row.contentType,row.year,row.year,row.year).map(r=>r.id);
   if(ids.length>1||(!ids.length&&candidates.length)){state.results.push({id,title:row.title,year:row.year,state:'needs-review',candidates,record:row});continue;}
   batch.push({row,match:ids[0]??null});
   if(batch.length>=25)await flush();
  }catch(e){if(['AUTH','REQUEST_BUDGET'].includes(e.code))throw e;state.results.push({id,title:item.title,state:'error',error:e.code||e.message});}
  if(state.results.length%25===0)await checkpoint();
 }
 await flush();state.finishedAt=new Date().toISOString();await checkpoint(false);
 console.log(JSON.stringify({state:'complete',checked:state.results.length,journal}));
}catch(e){state.error=e.code||e.message;await checkpoint(false);throw e;}finally{db?.close();if(lock){await lock.close();await unlink('data/prime_video.lock');}}
