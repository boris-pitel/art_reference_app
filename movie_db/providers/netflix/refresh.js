import {loadEnvFile} from 'node:process';
import {mkdir,readFile,writeFile,rename,open,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {backup} from 'node:sqlite';
import {createTmdb} from '../../enrichment/tmdb.js';
import {saveTmdb} from '../../enrichment/tmdb-store.js';
import {openDatabase,importMovies} from '../../core/database.js';
import {validate} from '../../core/validate.js';
import {directorKey} from '../../public/catalogue.js';
import {discoverAll} from '../prime_video/discover.js';
import {parsePrime} from '../prime_video/parse.js';
import {compareCatalogueIds} from '../prime_video/id-diff.js';
import {indexNetflixPlots} from './index-plots.js';

export const provider={id:'netflix',name:'Netflix US',website:'https://www.netflix.com/'};
export function chooseMatch(row,candidates){
 const matches=candidates.filter(c=>c.externalId===row.providerMovieId);
 if(matches.length)return {movieId:Math.min(...matches.map(c=>c.id)),reason:'Verified TMDb identity'};
 const key=directorKey(row.title),titles=candidates.filter(c=>c.content_type===row.contentType&&directorKey(c.title)===key&&(!c.year||!row.year||Math.abs(c.year-row.year)<=1));
 if(!titles.length)return {newTitle:true};
 const dirs=v=>(v||'').split(';').map(directorKey).filter(Boolean),ours=dirs(row.director);
 const compatible=titles.filter(c=>{const old=dirs(c.director);return !ours.length||!old.length||old.some(d=>ours.includes(d));});
 const same=compatible.filter(c=>!c.externalId&&c.year&&row.year&&Math.abs(c.year-row.year)<=1&&ours.length&&dirs(c.director).some(d=>ours.includes(d))&&((row.description&&row.description===c.description)||(row.runtimeMinutes&&row.runtimeMinutes===c.runtime_minutes&&row.country===c.country)));
 if(same.length===1&&compatible.length===1)return {movieId:same[0].id,reason:'Title/year, director and identical plot or runtime/country'};
 if(!compatible.length)return {newTitle:true,reason:'Same-title collision with different credited directors'};
 return {review:true,candidates:titles.map(c=>c.id),reason:'Title/year similarity requires further identity evidence'};
}

const defaultProvider=provider;
export async function refresh(config={}){
 const provider=config.provider??defaultProvider,serviceIds=config.serviceIds??[8,1796];
 if(!/^[a-z_]+$/.test(provider.id)||!serviceIds.length||serviceIds.some(id=>!Number.isSafeInteger(id)||id<1))throw Error('Invalid provider identity');
 try{loadEnvFile(resolve('.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const runId=new Date().toISOString().replace(/[:.]/g,'-'),folder=resolve('data/'+provider.id+'_refresh',runId),statusPath='data/'+provider.id+'_refresh_status.json';
 await mkdir(folder,{recursive:true});
 const save=async(p,v)=>{await writeFile(p+'.tmp',JSON.stringify(v,null,2));await rename(p+'.tmp',p);};
 const state={runId,running:true,state:'starting',startedAt:new Date().toISOString(),scope:'Dated US '+provider.name+' subscription films and series through TMDb/JustWatch',pagesRead:0,results:[]};
 const client=createTmdb(join(folder,'cache'),{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:30000,intervalMs:180,cacheTtlMs:0});
 const progress=async()=>{const counts={};for(const r of state.results)counts[r.state]=(counts[r.state]||0)+1;await save(join(folder,'journal.json'),state);await save(statusPath,{...state,results:undefined,checked:state.results.length,counts,requests:client.requests,updatedAt:new Date().toISOString(),folder});};
 let db,lock;
 try{
  lock=await open('data/'+provider.id+'.lock','wx');await lock.writeFile(JSON.stringify({pid:process.pid,runId}));await progress();
  const services=new Map();for(const type of ['movie','tv']){const response=await client.request('/watch/providers/'+type,{watch_region:'US'});for(const p of response.data.results)if(serviceIds.includes(p.provider_id))services.set(p.provider_id,{id:p.provider_id,name:p.provider_name});}
  if(!services.has(serviceIds[0]))throw Error(provider.name+' provider missing');const providers=[...services.values()],subscriptions=new Set(services.keys());
  const through=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  db=openDatabase(resolve('data/movies.sqlite'));
  const previousListings=db.prepare("SELECT provider_movie_id FROM provider_movies WHERE provider_id='"+provider.id+"'").all().map(r=>{const [type,id]=r.provider_movie_id.split(':');return {type,id:Number(id)};});
  let previous;try{previous=JSON.parse(await readFile('data/'+provider.id+'_catalogue.json','utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  const items=[],partitions=[];
  for(const type of ['movie','tv']){
   state.state='scanning-'+type;await progress();const found=await discoverAll(client,type,providers,async page=>{state.pagesRead++;state.partition=page;if(state.pagesRead%10===0||page.page===1)await progress();},{through,monetization:'flatrate'});
   items.push(...found.items);partitions.push(...found.partitions);await save(join(folder,type+'-ids.json'),found);
  }
  const snapshot={complete:true,checkedAt:new Date().toISOString(),providers,items,partitions,scope:state.scope,through};await save(join(folder,'catalogue.json'),snapshot);
  const changes=compareCatalogueIds(previous?.complete?previous.items:previousListings,items);await save(join(folder,'changes.json'),{baseline:previous?.complete?'previous-complete-snapshot':'existing-provider-listings',added:changes.added,missingNeedsVerification:changes.missing});
  state.discovered=items.length;state.films=items.filter(i=>i.type==='movie').length;state.series=items.length-state.films;state.missingNeedsVerification=changes.missing.length;
  const listingQuery=db.prepare('SELECT movie_id FROM provider_movies WHERE provider_id=? AND provider_movie_id=?');
  const listed={get:id=>listingQuery.get(provider.id,id)};
  const selected=items.filter(i=>!listed.get(i.type+':'+i.id));state.selected=selected.length;state.state='importing';
  await mkdir('data/backups',{recursive:true});state.backupPath=resolve('data/backups/before-'+provider.id+'-refresh-'+Date.now()+'.sqlite');await backup(db,state.backupPath);await progress();
  const candidates=db.prepare("SELECT m.id,m.title,m.year,m.director,m.country,m.runtime_minutes,m.description,m.content_type,e.external_id externalId FROM movies m LEFT JOIN movie_external_ids e ON e.movie_id=m.id AND e.source='tmdb'").all();
  const external=new Map(),titles=new Map();for(const c of candidates){if(c.externalId){if(!external.has(c.externalId))external.set(c.externalId,[]);external.get(c.externalId).push(c);}const k=directorKey(c.title);if(!titles.has(k))titles.set(k,[]);titles.get(k).push(c);}
  let batch=[];
  const flush=async()=>{
   if(!batch.length)return;const targets=new Map(batch.map(b=>[b.row.providerMovieId,b.match.movieId]));
   importMovies(db,provider,batch.map(b=>b.row),{preserveMovieMetadata:true,resolveMovieId:row=>targets.get(row.providerMovieId)});
   saveTmdb(db,batch.map(({row})=>({movieId:listed.get(row.providerMovieId).movie_id,status:'matched',sourceId:row.providerMovieId,sourceUrl:row.sourceUrl,checkedAt:row.checkedAt,plot:null,keywords:row.rawSource.keywords,evidence:row.rawSource.evidence})));
   for(const {row,match} of batch){const movieId=listed.get(row.providerMovieId).movie_id;state.results.push({id:row.providerMovieId,title:row.title,state:match.movieId?'linked-existing-title':'new-title-imported',movieId,reason:match.reason});const c={id:movieId,title:row.title,year:row.year,director:row.director,country:row.country,runtime_minutes:row.runtimeMinutes,description:row.description,content_type:row.contentType,externalId:row.providerMovieId};external.set(c.externalId,[c]);const k=directorKey(c.title);if(!titles.has(k))titles.set(k,[]);titles.get(k).push(c);}
   batch=[];await progress();
  };
  for(const item of selected){
   const id=item.type+':'+item.id;
   try{
    const value=await client.request('/'+item.type+'/'+item.id,{append_to_response:item.type==='tv'?'aggregate_credits,keywords,external_ids,watch/providers':'credits,keywords,external_ids,watch/providers'});
    if(value.data.id!==item.id)throw Error('Detail identity differs from discovery');
    const parsed=parsePrime(value.data,item.type,providers,value.checkedAt,{target:provider,subscriptions});
    if(parsed.excluded){state.results.push({id,title:item.title,state:'no-current-offer',reason:parsed.reason});continue;}
    const row=validate([config.reviewRow?config.reviewRow(parsed):parsed],provider)[0],match=chooseMatch(row,external.get(id)||titles.get(directorKey(row.title))||[]);
    if(match.review){state.results.push({id,title:row.title,state:'needs-review',candidates:match.candidates,reason:match.reason,record:row});continue;}
    batch.push({row,match});if(batch.length>=25)await flush();
   }catch(e){if(['AUTH','REQUEST_BUDGET'].includes(e.code))throw e;state.results.push({id,title:item.title,state:'error',error:e.code||e.message});}
   if(state.results.length%25===0)await progress();
  }
  await flush();
  if(provider.id==='netflix'){state.state='indexing-plots';await progress();state.searchIndex=await indexNetflixPlots();}
  state.running=false;state.state=state.results.some(r=>r.state==='error')?'completed-with-errors':'complete';state.finishedAt=new Date().toISOString();await progress();
  await save('data/'+provider.id+'_catalogue.json',snapshot);console.log(JSON.stringify({state:state.state,discovered:items.length,checked:state.results.length,folder}));
 }catch(e){state.running=false;state.state='failed';state.error=e.code||e.message;await progress();throw e;}finally{db?.close();if(lock){await lock.close();await unlink('data/'+provider.id+'.lock');}}
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/,'$1')))await refresh();
