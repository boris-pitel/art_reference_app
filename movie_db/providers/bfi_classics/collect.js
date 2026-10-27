import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {decode} from '../kino/parse.js';
import {traverse,parseFilm,sameHost} from './parse.js';
import {validate} from '../../core/validate.js';
import {createBfiReleases} from '../../enrichment/bfi-releases.js';
import {enrichExport} from '../../enrichment/core.js';
import {createBfiFilms} from '../../enrichment/bfi-films.js';
const root='https://www.bfiplayerclassics.com',data=resolve(dirname(fileURLToPath(import.meta.url)),'../../data');
async function save(path,value){await writeFile(path+'.tmp',JSON.stringify(value,null,2)+'\n');await rename(path+'.tmp',path);}
let cooldown=0;
async function get(url){let last;for(let attempt=0;attempt<4;attempt++){try{
 if(cooldown>Date.now())await delay(cooldown-Date.now());
 const r=await fetch(url,{signal:AbortSignal.timeout(45000)});if(!r.ok){if(r.status===429)cooldown=Date.now()+Math.max(15000,Math.min(120000,(Number(r.headers.get('retry-after'))||15)*1000));throw Object.assign(new Error(`HTTP ${r.status}`),{stop:r.status!==429&&r.status<500});}
 if(new URL(r.url).pathname!==new URL(url).pathname)throw Object.assign(new Error('Unexpected page redirect'),{stop:true});
 await delay(150);return await r.text();
 }catch(error){last=error;if(error.stop)break;if(attempt<3)await delay(1000*2**attempt);}}throw last;}
export async function collect(options=[]){
 let limit=null,refresh=false,filmRecords=false;for(let i=0;i<options.length;i++){if(options[i]==='--limit'){limit=Number(options[++i]);if(!Number.isInteger(limit)||limit<1)throw new Error('Invalid trial limit');}else if(options[i]==='--refresh')refresh=true;else if(options[i]==='--enrich-film-records')filmRecords=true;else throw new Error('Unknown option '+options[i]);}
 await mkdir(resolve(data,'bfi-classics-cache'),{recursive:true});let catalogue;
 if(!refresh){try{const c=JSON.parse(await readFile(resolve(data,'bfi_classics_catalogue.json'),'utf8'));if(c.complete&&Date.now()-Date.parse(c.collectedAt)<3600000)catalogue=c;}catch{}}
 if(!catalogue){
  const index=await traverse(root+'/all-collections',get);
  const collections=new Map(index.items.map(item=>[item.url,item]));
  const browse=await get(root+'/browse');
  const props=[...browse.matchAll(/data-props="([^"]+)"/g)].map(m=>{try{return JSON.parse(decode(m[1]));}catch{return null;}}).find(p=>p?.rows);
  for(const item of props?.rows?._embedded?.items||[]){const url=sameHost(item._links.collection_page.href);collections.set(url,{id:String(item.id||item.slug),url,title:item.name});}
  const videos=new Map(),provenance=[];
  for(const collection of collections.values()){
   if(collections.size>200)throw new Error('Excessive nested collection count');
   const listing=await traverse(collection.url,get);provenance.push({collection,pages:listing.pages});
   for(const item of listing.items){if(item.type==='playlist'){
     if(!collections.has(item.url))collections.set(item.url,item);
     continue;
    }
    const existing=videos.get(item.id);
    if(existing){if(existing.title!==item.title||existing.durationSeconds&&item.durationSeconds&&existing.durationSeconds!==item.durationSeconds)throw new Error('Conflicting shared video metadata');existing.collections.push(collection.url);}
    else videos.set(item.id,{...item,collections:[collection.url]});
   }
   console.log(`Classics collections: ${provenance.length}/${collections.size}; unique videos: ${videos.size}`);
  }
  catalogue={providerId:'bfi_classics',scope:'public collection index plus server-rendered Browse sections',complete:true,collectedAt:new Date().toISOString(),indexPages:index.pages,collections:provenance,items:[...videos.values()]};
  await save(resolve(data,'bfi_classics_catalogue.json'),catalogue);
 }
 const all=catalogue.items,selected=limit&&limit<all.length?Array.from({length:limit},(_,i)=>all[Math.floor(i*(all.length-1)/Math.max(1,limit-1))]):all;
 const records=new Array(selected.length),errors=[];let cursor=0,done=0;
 async function worker(){while(cursor<selected.length){const i=cursor++,item=selected[i],path=resolve(data,'bfi-classics-cache',item.id+'.json');try{let row;
  if(!refresh){try{const cached=JSON.parse(await readFile(path,'utf8'));if(cached.providerMovieId===item.id&&Date.now()-Date.parse(cached.checkedAt)<86400000)row={...cached,rawSource:{...cached.rawSource,catalogue:item}};}catch{}}
  if(!row){row=parseFilm(await get(item.url),item,new Date().toISOString());validate([row],{id:'bfi_classics'});await save(path,row);}
  records[i]=row;
 }catch(error){errors.push({id:item.id,title:item.title,error:error.message});console.error(item.title+': '+error.message);}
 done++;if(done%25===0||done===selected.length)console.log(`Classics details: ${done}/${selected.length}; errors: ${errors.length}`);
 }}
 await Promise.all([worker(),worker()]);let valid=records.filter(Boolean),enrichment;
 if(valid.length)valid=validate(valid,{id:'bfi_classics'});
 try{const result=await enrichExport(valid,createBfiReleases(resolve(data,'enrichment-cache/bfi_releases')));valid=result.records;enrichment={source:'bfi_releases',matched:result.matched,review:result.review,errors:result.errors};}
 catch(error){enrichment={source:'bfi_releases',errors:1,error:error.message};console.error('Additional BFI metadata unavailable: '+error.message);}
 if(filmRecords){try{const result=await enrichExport(valid,createBfiFilms(resolve(data,'enrichment-cache/bfi_films')));valid=result.records;enrichment.filmRecords={source:'bfi_films',matched:result.matched,review:result.review,errors:result.errors};}
 catch(error){enrichment.filmRecords={source:'bfi_films',errors:1,error:error.message};console.error('BFI film record enrichment unavailable: '+error.message);}}
 if(valid.length)valid=validate(valid,{id:'bfi_classics'});
 const payload={providerId:'bfi_classics',scope:catalogue.scope,catalogueCollectedAt:catalogue.collectedAt,expectedTotal:all.length,complete:!limit&&!errors.length&&valid.length===all.length,records:valid,errors,enrichment};
 const output=resolve(data,limit?'bfi_classics_sample.json':payload.complete?'bfi_classics_movies.json':'bfi_classics_incomplete.json');await save(output,payload);
 if(payload.complete){const fields=['providerMovieId','title','year','director','country','cast','genres','durationSeconds','description','watchUrl','checkedAt'];const q=v=>'"'+String(Array.isArray(v)?v.join(' / '):v??'').replaceAll('"','""')+'"';await writeFile(resolve(data,'bfi_classics_movies.csv'),[fields.join(','),...valid.map(row=>fields.map(f=>q(row[f])).join(','))].join('\r\n')+'\r\n');}
 console.log(`Saved ${valid.length}/${selected.length}; complete: ${payload.complete}`);if(errors.length)throw new Error('Classics details incomplete; checkpoints saved');
}
