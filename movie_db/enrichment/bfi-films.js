import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {normalize} from './wikidata.js';

const root='https://www.bfi.org.uk';
export function parseFilmRecord(html,expectedId){
 const json=/<script[^>]*>\s*var initialPageState = ([\s\S]*?)<\/script>/.exec(html)?.[1];
 if(!json)throw new Error('Missing BFI film page metadata');
 const film=JSON.parse(json.replace(/;\s*$/,'')).componentState?.film;
 if(!film||film.uuid!==expectedId||!film.name||!film.url?.startsWith(`/film/${expectedId}/`))throw new Error('BFI film identity mismatch');
 const sourceUrl=new URL(film.url,root);if(sourceUrl.origin!==root||!sourceUrl.pathname.startsWith(`/film/${expectedId}/`))throw new Error('BFI film URL mismatch');
 const playerPath=(()=>{try{const u=new URL(film.links?.player);return u.hostname==='player.bfi.org.uk'?u.pathname:'';}catch{return '';}})();
 const alias=/\/watch-(.+)-\d{4}-online$/.exec(playerPath)?.[1]?.replaceAll('-',' ');
 return {id:film.uuid,title:film.name,aliases:alias?[alias]:[],year:/^\d{4}$/.test(film.year)?Number(film.year):null,
  director:film.credits?.director||null,country:typeof film.productionCountries==='string'?film.productionCountries.split(',').map(c=>c.trim()).filter(Boolean).join(' / ')||null:null,
  url:sourceUrl.href};
}
export function matchFilmRecord(row,candidates){
 const directors=String(row.director||'').split(/,|\s+and\s+|\s+&\s+/).map(normalize).filter(Boolean);
 if(!directors.length)return {status:'needs-review',reason:'Missing director for BFI film verification'};
 const matches=candidates.filter(c=>[c.title,...c.aliases].some(t=>normalize(t)===normalize(row.title))&&
  c.year&&(!row.year||Math.abs(c.year-row.year)<=1)&&directors.every(d=>String(c.director||'').split(/,|\s+and\s+|\s+&\s+/).map(normalize).includes(d)));
 if(matches.length!==1)return {status:'needs-review',reason:matches.length?'Multiple BFI film matches':'No unique BFI film title/director/year match',candidates:candidates.map(c=>({id:c.id,title:c.title,year:c.year,director:c.director,url:c.url}))};
 const c=matches[0];if(!c.country)return {status:'needs-review',reason:'Verified BFI film has no production country',sourceUrl:c.url};
 return {status:'matched',reason:row.year?'Unique BFI title/alias, directors and compatible year':'Unique BFI full title/alias and directors; provider year absent',sourceId:c.id,sourceUrl:c.url,
  values:{country:c.country},evidence:{title:c.title,aliases:c.aliases,director:c.director,catalogueYear:row.year??null,sourceYear:c.year,productionCountries:c.country}};
}
export function createBfiFilms(cacheDirectory){
 async function get(url){
  const u=new URL(url);
  if(u.protocol!=='https:'||!(u.hostname==='core-cms.bfi.org.uk'&&u.pathname==='/api/films'||u.hostname==='www.bfi.org.uk'&&/^\/film\/[a-f0-9-]{36}\//.test(u.pathname)))throw new Error('Unexpected BFI film URL');
  const file=resolve(cacheDirectory,createHash('sha256').update(url).digest('hex')+'.json');
  try{const saved=JSON.parse(await readFile(file,'utf8'));if(Date.now()-Date.parse(saved.checkedAt)<7*86400000)return saved.text;}catch{}
  for(let attempt=0;attempt<3;attempt++){
   const r=await fetch(url,{signal:AbortSignal.timeout(45000),headers:{'User-Agent':'MovieCatalogue/1.0 (https://github.com/boris-pitel/art_reference_app)'}});
   if([429,503].includes(r.status)){const h=r.headers.get('retry-after');const wait=/^\d+$/.test(h||'')?Number(h)*1000:Date.parse(h)-Date.now();if(attempt===2)throw new Error('BFI film source rate limited');console.log('BFI film source requested a cooldown.');await delay(Math.max(10000,Number.isFinite(wait)?wait:0));continue;}
   if(!r.ok)throw new Error(`BFI film HTTP ${r.status}`);
   if(new URL(r.url).hostname!==u.hostname)throw new Error('Unexpected BFI film redirect');
   const text=await r.text();await mkdir(cacheDirectory,{recursive:true});await writeFile(file+'.tmp',JSON.stringify({checkedAt:new Date().toISOString(),text}));await rename(file+'.tmp',file);await delay(400);return text;
  }
 }
 async function search(title){
  const url=new URL('https://core-cms.bfi.org.uk/api/films');
  for(const [k,v] of Object.entries({'filter[title-search][condition][path]':'title','filter[title-search][condition][operator]':'CONTAINS','filter[title-search][condition][value]':title,'fields[films]':'title,film','page[limit]':'50'}))url.searchParams.set(k,v);
  let next=url.href;const seen=new Set(),found=new Map();
  while(next){if(seen.has(next)||seen.size>=4)throw new Error('Incomplete or cyclic BFI film search pagination');seen.add(next);
   const page=JSON.parse(await get(next));if(!Array.isArray(page.data)||page.errors)throw new Error('Malformed BFI film search');
   for(const item of page.data){const a=item.attributes;if(!a?.title||!a.film)continue;found.set(a.film,{id:a.film,title:a.title.trim()});}
   next=page.links?.next?.href||null;
  }
  return [...found.values()];
 }
 return {id:'bfi_films',async inspect(row,terms){
  const queries=[],found=new Map();
  for(const term of [...new Set(terms)].filter(Boolean)){
   const results=await search(term);queries.push({term,count:results.length});for(const result of results)found.set(result.id,result);
  }
  const keys=new Set(terms.map(normalize));
  const candidates=[];
  for(const candidate of found.values()){
   if(!keys.has(normalize(candidate.title)))continue;
   if(!/^[a-f0-9-]{36}$/.test(candidate.id))throw new Error('Invalid BFI film ID');
   const slug=candidate.title.normalize('NFKD').replace(/[^-a-z0-9\s]/gi,'').trim().replace(/[-\s]+/g,'-').toLowerCase();
   candidates.push(parseFilmRecord(await get(`${root}/film/${candidate.id}/${slug}`),candidate.id));
  }
  return {queries,indexCandidates:[...found.values()],candidates};
 },async lookup(rows,progress=()=>{}){
  const results=[];
  for(const row of rows){try{
   const title=row.title.trim();let found=await search(title);
   if(!found.length){const short=title.split(':')[0].trim();if(short!==title)found=await search(short);}
   const possible=found.filter(c=>normalize(c.title)===normalize(title)||normalize(c.title)===normalize(title.split(':')[0]));
   const records=[];
   for(const c of possible){if(!/^[a-f0-9-]{36}$/.test(c.id))throw new Error('Invalid BFI film ID');const slug=c.title.normalize('NFKD').replace(/[^-a-z0-9\s]/gi,'').trim().replace(/[-\s]+/g,'-').toLowerCase();records.push(parseFilmRecord(await get(`${root}/film/${c.id}/${slug}`),c.id));}
   results.push({row,...matchFilmRecord(row,records)});
  }catch(error){results.push({row,status:'error',reason:error.message});}
  progress(results.length,rows.length);
  }
  return results;
 }};
}
