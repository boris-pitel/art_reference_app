import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {pageData,fetchCatalogue,normalizeFilm} from './parse.js';
import {validate} from '../../core/validate.js';
const data=resolve(dirname(fileURLToPath(import.meta.url)),'../../data');
async function save(path,value){await writeFile(path+'.tmp',JSON.stringify(value,null,2)+'\n');await rename(path+'.tmp',path);}
async function get(url){let last;for(let attempt=0;attempt<4;attempt++){try{
  const response=await fetch(url,{signal:AbortSignal.timeout(45000)});
  if(!response.ok)throw Object.assign(new Error(`MUBI HTTP ${response.status}`),{stop:response.status!==429&&response.status<500});
  const html=await response.text();return {data:pageData(html),url:response.url,checkedAt:new Date().toISOString()};
}catch(error){last=error;if(error.stop)break;if(attempt<3)await delay(2000*2**attempt);}}throw last;}
export async function collect(options=[]){
  let limit=null,refresh=false;
  for(let i=0;i<options.length;i++){
    if(options[i]==='--limit'){limit=Number(options[++i]);if(!Number.isInteger(limit)||limit<1)throw new Error('Invalid --limit');}
    else if(options[i]==='--refresh')refresh=true;
    else throw new Error(`Unknown MUBI option: ${options[i]}`);
  }
  await mkdir(data,{recursive:true});
  let catalogue;
  if(!refresh){try{const cached=JSON.parse(await readFile(resolve(data,'mubi_catalogue.json'),'utf8'));if(cached.complete&&cached.region==='US'&&Date.now()-Date.parse(cached.collectedAt)<300000)catalogue=cached;}catch{}}
  if(!catalogue){catalogue=await fetchCatalogue(async page=>{
    const result=await get(`https://mubi.com/en/browse?sort=alphabetical&page=${page}`);await delay(200);return result;
  },(page,pages,count,total)=>console.log(`MUBI US: page ${page}/${pages}; ${count}/${total} entries`));await save(resolve(data,'mubi_catalogue.json'),catalogue);}
  const selected=limit&&limit<catalogue.films.length?Array.from({length:limit},(_,i)=>catalogue.films[Math.floor(i*(catalogue.films.length-1)/Math.max(1,limit-1))]):catalogue.films;
  const records=[],errors=[];
  for(const item of selected){try{
    let film=item.film,sourceUrl=item.sourceUrl,checkedAt=item.checkedAt;
    if(limit){const detail=await get(`https://mubi.com/en/films/${encodeURIComponent(film.slug)}`);if(detail.data.initFilm?.id!==film.id)throw new Error('MUBI film identity mismatch');film=detail.data.initFilm;sourceUrl=detail.url;checkedAt=detail.checkedAt;}
    records.push(normalizeFilm(film,sourceUrl,checkedAt));
  }catch(error){errors.push({id:item.film.id,title:item.film.title,error:error.message});}}
  if(records.length)validate(records,{id:'mubi'});
  const payload={providerId:'mubi',region:'US',catalogueTotal:catalogue.totalEntries,expectedTotal:catalogue.films.length,excluded:catalogue.excluded,finishedAt:new Date().toISOString(),complete:!limit&&!errors.length&&records.length===catalogue.films.length,records,errors};
  const output=resolve(data,limit?'mubi_sample.json':payload.complete?'mubi_movies.json':'mubi_incomplete.json');await save(output,payload);
  if(payload.complete){const fields=['providerMovieId','title','year','director','country','genres','spokenLanguages','subtitles','durationSeconds','description','posterUrl','watchUrl','checkedAt'];const quote=v=>'"'+String(Array.isArray(v)?v.join(' / '):v??'').replaceAll('"','""')+'"';await writeFile(resolve(data,'mubi_movies.csv'),[fields.join(','),...records.map(row=>fields.map(f=>quote(row[f])).join(','))].join('\r\n')+'\r\n');}
  console.log(`Saved ${records.length} films; excluded ${catalogue.excluded.length} series/episodes; complete: ${payload.complete}; ${output}`);
  if(errors.length)throw new Error('MUBI collection has errors; inspect export before import');
}
