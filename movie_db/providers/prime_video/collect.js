import {mkdir,readFile,writeFile,rename,open,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadEnvFile} from 'node:process';
import {backup} from 'node:sqlite';
import {createTmdb} from '../../enrichment/tmdb.js';
import {saveTmdb} from '../../enrichment/tmdb-store.js';
import {openDatabase,importMovies} from '../../core/database.js';
import {validate} from '../../core/validate.js';
import {csv} from '../../core/csv.js';
import {provider,providerCatalogue,parseDiscovery,parsePrime} from './parse.js';
import {discoverAll} from './discover.js';
const root=fileURLToPath(new URL('../..',import.meta.url)),data=resolve(root,'data');
async function save(path,value){await writeFile(path+'.tmp',JSON.stringify(value,null,2));await rename(path+'.tmp',path);}
export async function collect(options=[]){
 let limit=null,apply=false,refresh=false,database=resolve(data,'movies.sqlite');const seeds=[];
 for(let i=0;i<options.length;i++){if(options[i]==='--limit'){limit=Number(options[++i]);if(!Number.isInteger(limit)||limit<1)throw new Error('Invalid limit');}else if(options[i]==='--apply')apply=true;else if(options[i]==='--refresh')refresh=true;else if(options[i]==='--db')database=resolve(options[++i]);else if(options[i]==='--seed'){const seed=options[++i];if(!/^(movie|tv):[1-9]\d*$/.test(seed))throw new Error('Invalid seed');const [type,id]=seed.split(':');seeds.push({type,id:Number(id)});}else throw new Error('Unknown Prime Video option '+options[i]);}
 try{loadEnvFile(resolve(root,'.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
 await mkdir(data,{recursive:true});let lock,db,backupPath=null,appliedThrough=0;const startedAt=new Date().toISOString(),records=[],excluded=[],errors=[],progressPath=resolve(data,'prime_video_progress.json');
 const client=createTmdb(resolve(data,'prime_video-cache'),{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests:150000,intervalMs:400,cacheTtlMs:refresh?0:86400000});
 try{
  try{lock=await open(resolve(data,'prime_video.lock'),'wx');}catch{throw new Error('Prime Video collection already running');}
  await save(progressPath,{running:true,stage:'providers',startedAt,sample:!!limit,requests:client.requests});
  const providers=providerCatalogue([(await client.request('/watch/providers/movie',{watch_region:'US'})).data,(await client.request('/watch/providers/tv',{watch_region:'US'})).data]);
  let items=[],partitions=[];
  if(limit){const perType=Math.ceil(limit/2);for(const type of ['movie','tv']){const found=[];for(let page=1;found.length<perType;page++){const response=parseDiscovery((await client.request('/discover/'+type,{watch_region:'US',with_watch_providers:providers.map(p=>p.id).join('|'),with_watch_monetization_types:'flatrate|rent|buy',sort_by:'popularity.desc',include_adult:'true',page:String(page)})).data,type);found.push(...response.results.map(r=>({type,id:r.id,title:r.title||r.name})));if(page>=response.total_pages)break;}items.push(...found.slice(0,perType));}items=[...new Map([...seeds,...items].map(i=>[i.type+':'+i.id,i])).values()].slice(0,limit);}
  else{
   const path=resolve(data,'prime_video_catalogue.json');let cached;try{cached=JSON.parse(await readFile(path,'utf8'));}catch{}
   if(!refresh&&cached?.complete&&Date.now()-Date.parse(cached.checkedAt)<86400000){items=cached.items;partitions=cached.partitions;}
   else{let discoveryPages=0;for(const type of ['movie','tv']){const found=await discoverAll(client,type,providers,async info=>{discoveryPages++;if(info.page%100===0||info.page===1)console.log('Prime discovery '+JSON.stringify(info));if(discoveryPages%10===0||info.page===1)await save(progressPath,{running:true,stage:'discovery',startedAt,checkedAt:new Date().toISOString(),sample:false,pagesRead:discoveryPages,partition:info,requests:client.requests});});items.push(...found.items);partitions.push(...found.partitions);}await save(path,{complete:true,checkedAt:new Date().toISOString(),items,partitions,providers});}
  }
  console.log('Prime Video US '+(limit?'sample':'dated discovery')+': '+items.length+' unique titles; '+providers.length+' Amazon access providers');
  if(new Set(items.map(i=>i.type+':'+i.id)).size!==items.length)throw new Error('Duplicate discovery identity');
  if(apply)db=openDatabase(database);
  async function checkpoint(stage='details'){
   const pending=records.slice(appliedThrough);if(db&&pending.length){if(!backupPath){await mkdir(resolve(data,'backups'),{recursive:true});backupPath=resolve(data,`backups/before-prime-${Date.now()}.sqlite`);await backup(db,backupPath);}const result=importMovies(db,provider,pending);const identities=pending.map(row=>({movieId:db.prepare('SELECT movie_id FROM provider_movies WHERE provider_id=? AND provider_movie_id=?').get(provider.id,row.providerMovieId).movie_id,status:'matched',sourceId:row.providerMovieId,sourceUrl:row.sourceUrl,checkedAt:row.checkedAt,plot:null,keywords:row.rawSource.keywords,evidence:row.rawSource.evidence}));saveTmdb(db,identities);console.log('Prime checkpoint '+JSON.stringify(result));}
   appliedThrough=records.length;
   await save(progressPath,{running:stage==='details',stage,startedAt,checkedAt:new Date().toISOString(),sample:!!limit,selected:items.length,checked:records.length+excluded.length+errors.length,imported:db?records.length:0,records:records.length,excluded:excluded.length,errors:errors.length,requests:client.requests,backupPath});
  }
  let done=0;
  await checkpoint();
  for(const item of items){try{const value=await client.request('/'+item.type+'/'+item.id,{append_to_response:item.type==='tv'?'aggregate_credits,keywords,external_ids,watch/providers':'credits,keywords,external_ids,watch/providers'});if(value.data.id!==item.id)throw new Error('Title ID does not agree with discovery');const row=parsePrime(value.data,item.type,providers,value.checkedAt);if(row.excluded)excluded.push({...item,reason:row.reason});else records.push(validate([row],provider)[0]);}catch(error){if(['AUTH','REQUEST_BUDGET'].includes(error.code))throw error;if([404,410].includes(error.status)){excluded.push({...item,reason:'Title removed from TMDB (HTTP '+error.status+')'});}else errors.push({...item,error:error.message});console.error('Prime title '+item.type+':'+item.id+' — '+error.message);}if(++done%50===0){await checkpoint();console.log(`Prime details ${done}/${items.length}; excluded ${excluded.length}; errors ${errors.length}`);}}
  await checkpoint(errors.length?'incomplete':'complete');const complete=!limit&&!errors.length&&records.length+excluded.length===items.length;
  const payload={providerId:provider.id,scope:'tmdb-us-amazon-dated',scopeNote:'Dated titles discoverable through TMDB, US offers supplied by JustWatch; not an exhaustive direct Amazon export',complete,sample:!!limit,expectedTotal:items.length,startedAt,finishedAt:new Date().toISOString(),providers,partitions,records,excluded,errors,backupPath};
  const path=resolve(data,limit?'prime_video_sample.json':complete?'prime_video_movies.json':'prime_video_incomplete.json');await save(path,payload);await writeFile(path.replace(/\.json$/,'.csv'),csv(records));console.log(JSON.stringify({output:path,complete,sample:!!limit,records:records.length,excluded:excluded.length,errors:errors.length,requests:client.requests}));if(errors.length)throw new Error('Prime Video has unresolved collection errors; valid checkpoints retained');return payload;
 }catch(error){await save(progressPath,{running:false,stage:'failed',startedAt,checkedAt:new Date().toISOString(),records:records.length,excluded:excluded.length,errors:errors.length,error:error.message,backupPath});throw error;}finally{db?.close();if(lock){await lock.close();await unlink(resolve(data,'prime_video.lock'));}}
}
