import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fetchCatalogue,parseDetails,host,filmId} from './parse.js';
import {validate} from '../../core/validate.js';
const data=resolve(dirname(fileURLToPath(import.meta.url)),'../../data'),cache=resolve(data,'dafilms-cache');
async function save(path,value){await writeFile(path+'.tmp',JSON.stringify(value,null,2)+'\n');await rename(path+'.tmp',path);}
export async function collect(options=[]){
 let limit=null,refresh=false;for(let i=0;i<options.length;i++){if(options[i]==='--limit'){limit=Number(options[++i]);if(!Number.isInteger(limit)||limit<1)throw new Error('Invalid --limit');}else if(options[i]==='--refresh')refresh=true;else throw new Error('Unknown DAFilms option '+options[i]);}
 await mkdir(cache,{recursive:true});let nextRequest=0,cooldown=0;
 async function get(url){
  const path=resolve(cache,createHash('sha256').update(url).digest('hex')+'.json');
  if(!refresh){try{const saved=JSON.parse(await readFile(path,'utf8'));if(Date.now()-Date.parse(saved.checkedAt)<86400000)return saved.html;}catch{}}
  let error;for(let attempt=0;attempt<4;attempt++){try{
   const start=Math.max(Date.now(),nextRequest,cooldown);nextRequest=start+300;await delay(Math.max(0,start-Date.now()));
   const r=await fetch(url,{signal:AbortSignal.timeout(45000),headers:{'User-Agent':'MovieCatalogue/1.0 (https://github.com/boris-pitel/art_reference_app)'}});
   if([429,503].includes(r.status)){const h=r.headers.get('retry-after');const wait=/^\d+$/.test(h||'')?Number(h)*1000:Date.parse(h)-Date.now();cooldown=Date.now()+Math.max(15000,Number.isFinite(wait)?wait:0);console.log('DAFilms requested a cooldown; progress is cached.');}
   if(!r.ok)throw Object.assign(new Error(`DAFilms HTTP ${r.status}`),{stop:r.status!==429&&r.status<500});
   const final=new URL(r.url);if(final.origin!==host)throw Object.assign(new Error('DAFilms redirected outside Americas scope'),{stop:true});
   if(new URL(url).pathname==='/film'){if(final.pathname!=='/film'||Number(final.searchParams.get('page')||1)!==Number(new URL(url).searchParams.get('page')||1))throw Object.assign(new Error('DAFilms catalogue redirected to another page'),{stop:true});}
   else if(filmId(r.url)!==filmId(url))throw Object.assign(new Error('DAFilms redirected to another film'),{stop:true});
   const html=await r.text();await save(path,{url,checkedAt:new Date().toISOString(),html});return html;
  }catch(e){error=e;if(e.stop)break;if(attempt<3)await delay(Math.max(2000*2**attempt,cooldown-Date.now()));}}
  throw error;
 }
 const catalogue=await fetchCatalogue(get,(page,last,count)=>{if(page%10===0||page===1||page===last)console.log(`DAFilms catalogue: ${page}/${last} pages; ${count} unique films`);});
 await save(resolve(data,'dafilms_catalogue.json'),catalogue);
 const selected=limit&&limit<catalogue.items.length?Array.from({length:limit},(_,i)=>catalogue.items[Math.floor(i*(catalogue.items.length-1)/Math.max(1,limit-1))]):catalogue.items;
 const rows=new Array(selected.length),errors=[];let cursor=0,done=0;
 async function worker(){while(cursor<selected.length){const index=cursor++,item=selected[index];try{rows[index]=validate([parseDetails(await get(item.url),item,new Date().toISOString())],{id:'dafilms'})[0];}
 catch(error){errors.push({id:item.id,title:item.title,url:item.url,error:error.message});console.error(`DAFilms ${item.id} ${item.title}: ${error.message}`);}
 done++;if(done%50===0||done===selected.length)console.log(`DAFilms details: ${done}/${selected.length}; errors: ${errors.length}`);}}
 await Promise.all([worker(),worker(),worker(),worker()]);
 const records=rows.filter(Boolean);if(records.length)validate(records,{id:'dafilms'});
 const payload={providerId:'dafilms',scope:'Americas',sourceHost:host,catalogueCollectedAt:catalogue.collectedAt,pages:catalogue.pages.length,expectedTotal:catalogue.items.length,complete:!limit&&!errors.length&&records.length===catalogue.items.length,finishedAt:new Date().toISOString(),records,errors};
 const output=resolve(data,limit?'dafilms_sample.json':payload.complete?'dafilms_movies.json':'dafilms_incomplete.json');await save(output,payload);
 if(payload.complete){const fields=['providerMovieId','title','year','director','country','cast','genres','spokenLanguages','subtitles','runtimeMinutes','description','posterUrl','watchUrl','checkedAt'];const q=value=>'"'+String(Array.isArray(value)?value.join(' / '):value??'').replaceAll('"','""')+'"';await writeFile(resolve(data,'dafilms_movies.csv'),[fields.join(','),...records.map(row=>fields.map(f=>q(row[f])).join(','))].join('\r\n')+'\r\n');}
 console.log(`Saved ${records.length}/${selected.length}; complete: ${payload.complete}; ${output}`);if(errors.length)throw new Error('DAFilms collection incomplete; cached pages retained for retry');
}
