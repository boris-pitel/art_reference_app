import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {host,scope,sourceUrl,props,traverse,parseFilm,exclusionReason} from './parse.js';
import {validate} from '../../core/validate.js';
const data=resolve(dirname(fileURLToPath(import.meta.url)),'../../data'),root=resolve(data,'arrow'),cache=resolve(root,'cache');
async function save(path,value){await writeFile(path+'.tmp',JSON.stringify(value,null,2)+'\n');await rename(path+'.tmp',path);}
export async function collect(options=[]){
 let limit=null,refresh=false;for(let i=0;i<options.length;i++){if(options[i]==='--limit'){limit=Number(options[++i]);if(!Number.isInteger(limit)||limit<1)throw new Error('Invalid limit');}else if(options[i]==='--refresh')refresh=true;else throw new Error('Unknown ARROW option');}
 await mkdir(cache,{recursive:true});let nextRequest=0;
 async function get(url){sourceUrl(url);const path=resolve(cache,createHash('sha256').update(url).digest('hex')+'.json');
  if(!refresh)try{const c=JSON.parse(await readFile(path,'utf8'));if(c.url===url&&Date.now()-Date.parse(c.checkedAt)<86400000)return c.html;}catch{}
  let last;for(let attempt=0;attempt<4;attempt++){try{const start=Math.max(Date.now(),nextRequest);nextRequest=start+180;await delay(start-Date.now());const r=await fetch(url,{signal:AbortSignal.timeout(45000)});
   if(!r.ok)throw Object.assign(new Error('ARROW HTTP '+r.status),{stop:r.status<500&&r.status!==429});if(new URL(r.url).pathname!==new URL(url).pathname)throw Object.assign(new Error('ARROW redirect '+url),{stop:true});
   const html=await r.text();await save(path,{url,checkedAt:new Date().toISOString(),html});return html;
  }catch(e){last=e;if(e.stop)break;await delay(2000*2**attempt);}}throw last;
 }
 const seeds=new Map(),indexes=[];
 for(const [file,path,hero] of [['browser-stream.json','/stream-now',1],['browser-collections.json','/collection',0]]){
  const snapshot=JSON.parse(await readFile(resolve(root,file),'utf8'));
  if(snapshot.url!==host+path||Date.now()-Date.parse(snapshot.checkedAt)>86400000)throw new Error('Refresh ARROW browser index snapshot');
  const rows=props(await get(host+path));if(!rows||snapshot.sections.length!==rows.total-hero||new Set(snapshot.sections.map(s=>s.url)).size!==snapshot.sections.length)throw new Error('ARROW index count mismatch');
  indexes.push({url:snapshot.url,total:rows.total,heroRows:hero,sections:snapshot.sections,checkedAt:snapshot.checkedAt});
  for(const s of snapshot.sections)seeds.set(sourceUrl(s.url),s);
  for(const row of rows._embedded?.items||[]){const url=row._links?.collection_page?.href;if(url)seeds.set(sourceUrl(url),{title:row.name,url:sourceUrl(url)});}
 }
 let catalogue;
 try{if(!refresh){const c=JSON.parse(await readFile(resolve(data,'arrow_catalogue.json'),'utf8'));if(c.version===4&&c.complete&&c.items?.length&&JSON.stringify(c.indexes)===JSON.stringify(indexes))catalogue=c;}}catch{}
 if(!catalogue){
  const candidates=new Map(),excluded=[],collections=[],series=new Map();
  for(const collection of seeds.values()){
   if(seeds.size>1000)throw new Error('Excessive ARROW collections');
   const listing=await traverse(collection.url,get);collections.push({collection,pages:listing.pages});
   if(listing.empty){excluded.push({url:collection.url,title:collection.title,reason:'public collection renders an empty item grid in the observed region'});continue;}
   if(listing.series){excluded.push({url:collection.url,title:collection.title,reason:'series container'});continue;}
   if(listing.movie){for(const extra of listing.extras)excluded.push({...extra,url:collection.url,reason:'bonus feature outside main movie section'});}
   for(const item of listing.items){
    if(item.type==='playlist'||item.type==='movie'){if(!seeds.has(item.url))seeds.set(item.url,item);continue;}
    if(item.type==='series'){excluded.push({...item,reason:'series'});series.set(item.url,item);continue;}
    const existing=candidates.get(item.id);if(existing){if(existing.title!==item.title)throw new Error('Conflicting ARROW video title '+item.id);existing.collections.push(collection.url);existing.mainFeature ||= listing.movie;}
    else candidates.set(item.id,{...item,mainFeature:listing.movie,collections:[collection.url]});
   }
   if(collections.length%20===0)console.log(`ARROW collections ${collections.length}/${seeds.size}; unique main videos ${candidates.size}`);
  }
  for(const item of series.values()){const listing=await traverse(item.url,get);collections.push({collection:item,pages:listing.pages,excludedSeries:true});for(const episode of listing.items){excluded.push({...episode,seriesUrl:item.url,reason:'video within explicit series container'});candidates.delete(episode.id);}}
  for(const extra of excluded){if(extra.reason==='bonus feature outside main movie section'&&candidates.has(extra.id)&&!candidates.get(extra.id).mainFeature)candidates.delete(extra.id);}
  if(!candidates.size)throw new Error('Empty ARROW inventory');
  catalogue={version:4,providerId:'arrow',scope,complete:true,checkedAt:new Date().toISOString(),indexes,collections,items:[...candidates.values()],excluded};await save(resolve(data,'arrow_catalogue.json'),catalogue);
 }
 const selected=limit?catalogue.items.slice(0,limit):catalogue.items,records=new Array(selected.length),errors=[],excluded=[...catalogue.excluded];let cursor=0,done=0;
 async function worker(){while(cursor<selected.length){const i=cursor++,item=selected[i];try{let reason=exclusionReason(item),row;if(!reason){row=parseFilm(await get(item.url),item,new Date().toISOString());reason=exclusionReason(item,row);}if(reason)excluded.push({...item,reason,description:row?.description,detailExclusion:true});else records[i]=validate([row],{id:'arrow'})[0];}catch(e){errors.push({id:item.id,title:item.title,url:item.url,error:e.message});console.error(item.title+': '+e.message);}if(++done%50===0||done===selected.length)console.log(`ARROW details ${done}/${selected.length}; errors ${errors.length}`);}}
 await Promise.all([worker(),worker(),worker()]);const valid=records.filter(Boolean);if(valid.length)validate(valid,{id:'arrow'});
 const detailExcluded=excluded.filter(x=>x.detailExclusion).length;
 const payload={providerId:'arrow',scope,complete:!limit&&!errors.length&&valid.length+detailExcluded===catalogue.items.length,expectedTotal:catalogue.items.length-detailExcluded,sourceVideoCount:catalogue.items.length,detailExcluded,catalogueCheckedAt:catalogue.checkedAt,finishedAt:new Date().toISOString(),records:valid,excluded,errors};
 const output=resolve(data,limit?'arrow_sample.json':payload.complete?'arrow_movies.json':'arrow_incomplete.json');await save(output,payload);
 if(payload.complete){const fields=['providerMovieId','title','year','director','country','cast','genres','spokenLanguages','subtitles','durationSeconds','runtimeMinutes','description','posterUrl','watchUrl','checkedAt'];const q=v=>'"'+String(Array.isArray(v)?v.join(' / '):v??'').replaceAll('"','""')+'"';await writeFile(resolve(data,'arrow_movies.csv'),[fields.join(','),...valid.map(r=>fields.map(f=>q(r[f])).join(','))].join('\r\n')+'\r\n');}
 console.log(`ARROW saved ${valid.length}; complete ${payload.complete}`);if(errors.length)throw new Error('ARROW details incomplete; cached source retained');
}
