import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { validateSnapshot, parseDetails } from './parse.js';
import { validate } from '../../core/validate.js';
const data=resolve(dirname(fileURLToPath(import.meta.url)),'../../data');
let cooldownUntil=0;
async function save(path,value){await writeFile(path+'.tmp',JSON.stringify(value,null,2)+'\n');await rename(path+'.tmp',path);}
async function fetchPage(url){
  let last;
  for(let attempt=0;attempt<4;attempt++){
    try{
      if(cooldownUntil>Date.now())await delay(cooldownUntil-Date.now());
      const response=await fetch(url,{signal:AbortSignal.timeout(45000)});
      if(!response.ok){
        if(response.status===429){
          const retry=response.headers.get('retry-after');
          const wait=Number(retry)>0 ? Number(retry)*1000 : Math.max(0,Date.parse(retry)-Date.now()) || 15000;
          cooldownUntil=Date.now()+Math.min(120000,Math.max(15000,wait));
        }
        throw Object.assign(new Error(`HTTP ${response.status}`),{fatal:response.status!==429 && response.status<500});
      }
      return {html:await response.text(),url:response.url};
    }catch(error){last=error;if(error.fatal)break;if(attempt<3)await delay(1000*2**attempt);}
  }
  throw last;
}
export async function collect(options=[]){
  let source=resolve(data,'kino_catalogue.json'),limit=null,refresh=false;
  for(let i=0;i<options.length;i++){
    if(options[i]==='--catalogue'){if(!options[i+1])throw new Error('--catalogue requires a path');source=resolve(options[++i]);}
    else if(options[i]==='--limit'){limit=Number(options[++i]);if(!Number.isInteger(limit)||limit<1)throw new Error('Invalid --limit');}
    else if(options[i]==='--refresh')refresh=true;
    else throw new Error(`Unknown Kino option: ${options[i]}`);
  }
  let snapshot;
  try{snapshot=JSON.parse(await readFile(source,'utf8'));}catch{throw new Error('Export Kino All Films in the browser first; see providers/kino/README.md');}
  const all=validateSnapshot(snapshot);
  const selected=limit&&limit<all.length ? Array.from({length:limit},(_,i)=>all[Math.floor(i*(all.length-1)/Math.max(1,limit-1))]) : all;
  await mkdir(resolve(data,'kino-cache'),{recursive:true});
  const records=new Array(selected.length),errors=[];let cursor=0,done=0;
  async function worker(){while(cursor<selected.length){const index=cursor++,item=selected[index];
    const key=new URL(item.watchUrl).pathname.replace(/^\/+|\/+$/g,'');
    const cache=resolve(data,'kino-cache',encodeURIComponent(key)+'.json');
    try{let record;
      if(!refresh){try{const cached=JSON.parse(await readFile(cache,'utf8'));if(Date.now()-Date.parse(cached.checkedAt)<86400000&&cached.rawSource?.catalogue.watchUrl===item.watchUrl)record=cached;}catch{}}
      if(!record){const page=await fetchPage(item.watchUrl);record=parseDetails(page.html,item,page.url,new Date().toISOString());validate([record],{id:'kino'});await save(cache,record);await delay(200);}
      records[index]=record;
    }catch(error){errors.push({title:item.title,watchUrl:item.watchUrl,error:error.message});console.error(`Detail failed: ${item.title}: ${error.message}`);}
    done++;if(done%25===0||done===selected.length)console.log(`Kino details: ${done}/${selected.length}; errors: ${errors.length}`);
  }}
  await Promise.all(Array.from({length:2},worker));
  const valid=records.filter(Boolean);if(valid.length)validate(valid,{id:'kino'});
  const payload={providerId:'kino',sourceUrl:'https://kinofilmcollection.com/search',catalogueCollectedAt:snapshot.collectedAt,finishedAt:new Date().toISOString(),expectedTotal:all.length,complete:!limit&&!errors.length&&valid.length===all.length,records:valid,errors};
  const output=resolve(data,limit?'kino_sample.json':payload.complete?'kino_movies.json':'kino_incomplete.json');await save(output,payload);
  if(payload.complete){const fields=['providerMovieId','title','year','director','country','genres','cast','languageSubtitles','subtitles','durationSeconds','description','posterUrl','watchUrl','checkedAt'];const quote=value=>'"'+String(Array.isArray(value)?value.join(' / '):value??'').replaceAll('"','""')+'"';await writeFile(resolve(data,'kino_movies.csv'),[fields.join(','),...valid.map(row=>fields.map(field=>quote(row[field])).join(','))].join('\r\n')+'\r\n');}
  console.log(`Saved ${valid.length}/${selected.length} to ${output}; complete: ${payload.complete}`);
  if(errors.length)throw new Error('Kino details incomplete; checkpoints saved. Inspect errors and retry.');
}
