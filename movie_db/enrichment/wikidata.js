import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

export function claims(entity,property){
 const statements=(entity.claims?.[property]||[]).filter(s=>s.rank!=='deprecated');
 const preferred=statements.filter(s=>s.rank==='preferred');
 return (preferred.length?preferred:statements).map(s=>s.mainsnak?.datavalue?.value).filter(v=>v!=null);
}
export function names(entity){return [...Object.values(entity.labels||{}).map(v=>v.value),...Object.values(entity.aliases||{}).flat().map(v=>v.value),...claims(entity,'P1476').map(v=>v.text)].filter(Boolean);}
export const normalize=text=>String(text||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
export function selectInspectedMatch(row,candidates){
 const directors=String(row.director||'').split(/,|\s+&\s+/).map(normalize).filter(Boolean);
 if(!row.year||!directors.length)return null;
 const matches=candidates.filter(c=>c.names.some(n=>normalize(n)===normalize(row.title))&&c.years.includes(row.year)&&directors.every(d=>c.directors.some(x=>x.names.some(n=>normalize(n)===d))));
 return matches.length===1?matches[0]:null;
}
export function selectMatch(row,candidates,entities){
 const directors=String(row.director||'').split(/,|\s+&\s+/).map(normalize).filter(Boolean);
 if(!row.year||!directors.length)return {status:'needs-review',reason:'Missing year or director for verification'};
 const matches=candidates.filter(entity=>{
  if(!names(entity).some(n=>normalize(n)===normalize(row.title)))return false;
  if(!claims(entity,'P577').some(v=>v.precision>=9&&Number(v.time?.match(/^\+(\d{4})/)?.[1])===row.year))return false;
  const sourceDirectors=claims(entity,'P57').flatMap(v=>names(entities[v.id]||{})).map(normalize);
  return directors.every(d=>sourceDirectors.includes(d));
 });
 return matches.length===1?{status:'matched',entity:matches[0],reason:'Exact normalized title, release year and all listed directors'}:
  {status:'needs-review',reason:matches.length?'Multiple verified candidates':'No unique title/year/director match'};
}

export function createWikidata(cacheDirectory){
 let nextRequest=0,cooldown=0;
 async function request(parameters){
  const url=new URL('https://www.wikidata.org/w/api.php');url.search=new URLSearchParams({format:'json',...parameters});
  const file=resolve(cacheDirectory,createHash('sha256').update(url.href).digest('hex')+'.json');
  try{const cache=JSON.parse(await readFile(file,'utf8'));if(Date.now()-Date.parse(cache.savedAt)<30*86400000)return cache.data;}catch{}
  let error;
  for(let attempt=0;attempt<4;attempt++){
   try{
    const start=Math.max(Date.now(),nextRequest,cooldown);nextRequest=start+800;await delay(start-Date.now());
    const response=await fetch(url,{headers:{'User-Agent':process.env.MOVIE_DB_USER_AGENT||'MovieCatalogue/1.0 (https://github.com/boris-pitel/art_reference_app)'},signal:AbortSignal.timeout(45000)});
    if(response.status===429||response.status===503){const header=response.headers.get('retry-after');const wait=/^\d+$/.test(header||'')?Number(header)*1000:Date.parse(header)-Date.now();cooldown=Date.now()+Math.max(60000,Number.isFinite(wait)?wait:0);console.log('Wikidata requested a cooldown; cached progress is retained.');}
    if(!response.ok)throw new Error(`Wikidata HTTP ${response.status}`);
    const data=await response.json();if(data.error)throw new Error(`Wikidata: ${data.error.code}`);
    await mkdir(cacheDirectory,{recursive:true});await writeFile(file+'.tmp',JSON.stringify({savedAt:new Date().toISOString(),data}));await rename(file+'.tmp',file);await delay(250);return data;
   }catch(e){error=e;if(attempt<3)await delay(Math.max(5000*2**attempt,cooldown-Date.now()));}
  }
  throw error;
 }
 async function getEntities(ids,props='labels|aliases|claims'){
  const entities={};const unique=[...new Set(ids)].filter(id=>/^Q\d+$/.test(id));
  for(let i=0;i<unique.length;i+=50){const result=await request({action:'wbgetentities',ids:unique.slice(i,i+50).join('|'),props,languages:'en',languagefallback:'1'});Object.assign(entities,result.entities);}
  return entities;
 }
 const adapter={id:'wikidata',async inspectFilms(rows,progress=()=>{}){
  const searches=[];
  for(const row of rows){
   const title=row.title.replace(/\s+volume\s+\d+$/i,'').replace(/\s+/g,' ').replace(/"/g,'').trim();
   const query=`"${title}" haswbstatement:P57`;
   try{const result=await request({action:'query',list:'search',srsearch:query,srnamespace:'0',srlimit:'20',maxlag:'5'});
    searches.push({row,query,totalHits:result.query?.searchinfo?.totalhits,ids:(result.query?.search||[]).map(r=>r.title)});
   }catch(error){searches.push({row,query,error:error.message,ids:[]});}
   progress(searches.length,rows.length);
  }
  const candidates=await getEntities(searches.flatMap(s=>s.ids));
  const linked=await getEntities(Object.values(candidates).flatMap(e=>['P57','P495'].flatMap(p=>claims(e,p).map(v=>v.id))),'labels|aliases');
  return searches.map(s=>({movieId:s.row.id,query:s.query,totalHits:s.totalHits,error:s.error,candidates:s.ids.map(id=>{
   const e=candidates[id]||{};
   return {id,url:`https://www.wikidata.org/wiki/${id}`,names:names(e),years:[...new Set(claims(e,'P577').filter(v=>v.precision>=9).map(v=>Number(v.time?.match(/^\+(\d{4})/)?.[1])).filter(Boolean))],
    directors:claims(e,'P57').map(v=>({id:v.id,names:names(linked[v.id]||{})})),countries:claims(e,'P495').map(v=>({id:v.id,label:linked[v.id]?.labels?.en?.value||null}))};
  })}));
 },async lookup(rows,progress=()=>{}){
  const searches=new Map(),errors=new Map();let cursor=0,done=0;
  async function worker(){while(cursor<rows.length){const row=rows[cursor++];try{
   const result=await request({action:'wbsearchentities',search:row.title.replace(/\s+/g,' ').trim(),language:'en',type:'item',limit:'10',maxlag:'5'});searches.set(row.id,(result.search||[]).map(s=>s.id));
  }catch(e){errors.set(row.id,e.message);}progress(++done,rows.length);}}
  await Promise.all([worker(),worker()]);
  const candidates=await getEntities([...searches.values()].flat());
  const linked=await getEntities(Object.values(candidates).flatMap(e=>['P57','P495'].flatMap(p=>claims(e,p).map(v=>v.id))),'labels|aliases');
  const results=rows.map(row=>{
   if(errors.has(row.id))return {row,status:'error',reason:errors.get(row.id)};
   const list=(searches.get(row.id)||[]).map(id=>candidates[id]).filter(Boolean);
   const match=selectMatch(row,list,linked);
   if(match.status!=='matched')return {row,...match,candidates:list.map(e=>({id:e.id,title:e.labels?.en?.value||null,url:`https://www.wikidata.org/wiki/${e.id}`}))};
   const entity=match.entity;
   const countries=claims(entity,'P495').map(v=>({id:v.id,name:linked[v.id]?.labels?.en?.value}));
   return {row,status:'matched',reason:match.reason,sourceId:entity.id,sourceUrl:`https://www.wikidata.org/wiki/${entity.id}`,
    values:{country:countries.length&&countries.every(c=>c.name)?[...new Set(countries.map(c=>c.name))].join(' / '):null},
    evidence:{title:row.title,year:row.year,director:row.director,countryEntities:countries,revision:entity.lastrevid}};
  });
  const unresolved=results.filter(r=>r.status==='needs-review').map(r=>r.row);
  if(unresolved.length){
   const extra=await adapter.inspectFilms(unresolved,(done,total)=>{if(done%20===0||done===total)console.log(`Wikidata film-focused fallback: ${done}/${total}`);});
   for(const search of extra){
    const result=results.find(r=>r.row.id===search.movieId);if(search.error){result.fallbackError=search.error;continue;}
    const c=selectInspectedMatch(result.row,search.candidates);
    if(!c||!c.countries.length||c.countries.some(country=>!country.label))continue;
    Object.assign(result,{status:'matched',reason:'Unique exact title, release year and all listed directors from film-focused search',sourceId:c.id,sourceUrl:c.url,
     values:{country:[...new Set(c.countries.map(country=>country.label))].join(' / ')},evidence:{title:result.row.title,year:result.row.year,director:result.row.director,countryEntities:c.countries,discoveryQuery:search.query}});
   }
  }
  return results;
 }};
 return adapter;
}
