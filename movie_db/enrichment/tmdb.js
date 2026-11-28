import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {directorKey,directorNames} from '../public/catalogue.js';
import {tmdbRatingValues} from '../core/ratings.js';
const key=value=>directorKey(String(value??'')).replace(/[^\p{L}\p{N}]/gu,'');
export const tmdbType=row=>row.content_type==='series'?'tv':'movie';
export const thinPlot=value=>!value||value.trim().length<240||value.trim().split(/\s+/).length<45;
export function titleYearMatches(row,item,type=tmdbType(row)){
 const titles=[item.title,item.original_title,item.name,item.original_name].filter(Boolean).map(key);
 return !!row.year&&Number((type==='tv'?item.first_air_date:item.release_date)?.slice(0,4))===row.year&&[row.title,...(row.alternateTitles||[])].some(t=>titles.includes(key(t)));
}
export function inspectTmdb(row,item){
 const reject=reason=>({status:'needs-review',reason});
 const type=tmdbType(row);
 if(!Number.isSafeInteger(item.id)||item.id<1||!titleYearMatches(row,item,type))return reject('Title or original title and exact release year do not agree');
 if(type==='tv'?!('first_air_date' in item):!('release_date' in item))return reject('Film/series type differs');
 const imdbId=item.external_ids?.imdb_id||item.imdb_id;
 if(row.verifiedImdbId&&imdbId!==row.verifiedImdbId)return reject('Verified IMDb identity does not agree');
 const credits=type==='tv'?item.aggregate_credits:item.credits;
 const ours=directorNames(row.director).map(key),directors=(credits?.crew||[]).filter(c=>c.job==='Director'||c.jobs?.some(j=>j.job==='Director')).map(c=>key(c.name));
 const directorVerified=ours.length>0&&ours.every(n=>directors.includes(n));
 const castOurs=new Set(directorNames(row.cast_text).map(key)),castMatches=[...new Set((credits?.cast||[]).map(c=>key(c.name)).filter(n=>castOurs.has(n)))];
 if(ours.length&&!directorVerified&&!row.verifiedImdbId)return reject('Listed directors do not agree with TMDb credits');
 if(!row.verifiedImdbId&&!directorVerified&&castMatches.length<2)return reject('Needs verified IMDb ID, matching directors, or at least two matching cast members');
 const raw=type==='tv'?item.keywords?.results:item.keywords?.keywords;
 if(!Array.isArray(raw))return reject('TMDb keyword response missing; retry rather than recording an empty result');
 const keywords=[...new Map(raw.filter(k=>Number.isSafeInteger(k.id)&&k.id>0&&typeof k.name==='string'&&k.name.trim()).map(k=>[k.id,{id:k.id,name:k.name.trim()}])).values()];
 const plot=typeof item.overview==='string'?item.overview.trim():'';
 const existing=Math.max((row.description||'').length,...(row.existingPlots||[]).map(p=>p.length));
 const rating=tmdbRatingValues(item);
 return {status:'matched',sourceId:`${type}:${item.id}`,sourceUrl:`https://www.themoviedb.org/${type}/${item.id}`,keywords,...(rating?{rating}:{}),plot:thinPlot(row.bestPlot??row.description)&&plot.length>existing?plot:null,evidence:{title:item.title||item.name,originalTitle:item.original_title||item.original_name,year:row.year,type,tmdbId:item.id,imdbId:imdbId||null,method:row.verifiedImdbId?'Verified IMDb ID, title and year':directorVerified?'Title, year and all listed directors':'Title, year and at least two cast members',directorVerified,castMatches:castMatches.length}};
}
export function createTmdb(cachePath,{token,apiKey,fetcher=fetch,maxRequests=500,intervalMs=350,cacheTtlMs=30*86400000,now=Date.now,sleep=delay}={}){
 if(!token&&!apiKey)throw new Error('Configure TMDB_READ_ACCESS_TOKEN or TMDB_API_KEY in movie_db/.env');
 let requests=0,next=0;
 async function request(path,params={}){
  if(!/^\/(?:search\/(?:movie|tv|person)|person\/\d+(?:\/(?:movie_credits|tv_credits))?|find\/tt\d+|(?:movie|tv)\/\d+|discover\/(?:movie|tv)|watch\/providers\/(?:movie|tv))$/.test(path))throw new Error('Unsupported TMDb endpoint');
  const query={language:'en-US',...params},file=resolve(cachePath,createHash('sha256').update(JSON.stringify([path,query])).digest('hex')+'.json');
  try{const v=JSON.parse(await readFile(file,'utf8'));if(now()-Date.parse(v.checkedAt)<cacheTtlMs)return v;}catch(e){if(e.code!=='ENOENT')throw new Error('Unreadable TMDb cache');}
  for(let attempt=0;attempt<3;attempt++){
   if(requests>=maxRequests){const error=new Error('TMDb batch request budget reached; cached results retained for resume');error.code='REQUEST_BUDGET';throw error;}
   const wait=Math.max(0,next-now());if(wait)await sleep(Math.min(wait,60000));next=now()+intervalMs;
   const url=new URL('https://api.themoviedb.org/3'+path);url.search=new URLSearchParams(query);if(!token)url.searchParams.set('api_key',apiKey);
   requests++;let response;try{response=await fetcher(url,{headers:token?{Authorization:'Bearer '+token}:{},signal:AbortSignal.timeout(30000)});}catch{if(attempt<2){await sleep(1000*(attempt+1));continue;}throw new Error('TMDb connection failed; credentials omitted');}
   if([401,403].includes(response.status)){const e=new Error('TMDb authentication failed; check local credentials');e.code='AUTH';throw e;}
   if(response.status===429||response.status>=500){if(attempt<2){const seconds=Number(response.headers?.get('retry-after'));await sleep(Math.min(60000,Math.max(1000,Number.isFinite(seconds)?seconds*1000:2000*(attempt+1))));continue;}}
   if(!response.ok){const error=new Error('TMDb HTTP '+response.status+'; credentials omitted');error.status=response.status;throw error;}
   let data;try{data=await response.json();}catch{throw new Error('TMDb response is not JSON');}
   const value={data,checkedAt:new Date(now()).toISOString()};await mkdir(cachePath,{recursive:true});await writeFile(file+'.tmp',JSON.stringify(value));await rename(file+'.tmp',file);return value;
  }
 }
 return {get requests(){return requests;},request,async lookup(row){
  const type=tmdbType(row);let candidates;
  if(row.verifiedTmdbId){if(!new RegExp('^'+type+':\\d+$').test(row.verifiedTmdbId))return {status:'needs-review',reason:'Stored TMDb type conflicts with catalogue'};candidates=[{id:Number(row.verifiedTmdbId.split(':')[1])}];}
  else if(row.verifiedImdbId){const found=await request('/find/'+row.verifiedImdbId,{external_source:'imdb_id'});candidates=found.data[type==='tv'?'tv_results':'movie_results'];}
  else{if(!row.year)return {status:'needs-review',reason:'Missing release year'};const found=await request('/search/'+type,{query:row.title,include_adult:'true',...(type==='movie'?{primary_release_year:String(row.year)}:{first_air_date_year:String(row.year)})});if(!Array.isArray(found.data.results)||found.data.total_pages>1)return {status:'needs-review',reason:'Search response missing or has multiple pages; requires identity review'};candidates=found.data.results.filter(c=>titleYearMatches(row,c,type));}
  if(!Array.isArray(candidates)||!candidates.length)return {status:'needs-review',reason:'No exact title/year or external-ID result'};
  if(candidates.length>5)return {status:'needs-review',reason:'Too many candidates; requires identity review'};
  const matches=[],reasons=[];
  for(const candidate of candidates){const result=await request('/'+type+'/'+candidate.id,{append_to_response:type==='tv'?'keywords,aggregate_credits,external_ids':'keywords,credits,external_ids'}),inspected=inspectTmdb(row,result.data);if(inspected.status==='matched')matches.push({...inspected,checkedAt:result.checkedAt});else reasons.push(inspected.reason);}
  return matches.length===1?matches[0]:{status:'needs-review',reason:matches.length?'Multiple verified candidates; no automatic selection':reasons.join('; ')};
 }};
}
