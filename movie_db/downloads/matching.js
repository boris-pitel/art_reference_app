import {createTmdb} from '../enrichment/tmdb.js';
import {directorKey} from '../public/catalogue.js';
const normalize=value=>directorKey(value||'').replace(/[^\p{L}\p{N}]/gu,'');
export function filenameIdentity(name){
 name=name.replace(/\.(?:mkv|mp4|avi|mov|m4v|webm|mpg|mpeg|ts|m2ts|torrent)$/i,'');
 const year=/(?:^|[^\d])((?:19|20)\d{2})(?:[^\d]|$)/.exec(name);
 const title=(year?name.slice(0,year.index):name).replace(/\[[^\]]*\]/g,' ').replace(/[._]/g,' ').replace(/\b(?:1080[pi]|720p|2160p|bluray|bdrip|dvdrip|webrip|web dl|hdtv|x264|x265|h264|h265)\b.*$/i,'').replace(/[()[\]\s_-]+$/,'').replace(/\s+/g,' ').trim();
 return {title,year:year?Number(year[1]):null};
}
export function createMovieMatcher(root,{token,apiKey,client}={}){
 client??=createTmdb(root+'/synology-tmdb-cache',{token,apiKey,maxRequests:100000,intervalMs:350});
 async function search(query,year){const result=await client.request('/search/movie',{query,include_adult:'true',...(year?{primary_release_year:String(year)}:{})});return (result.data.results||[]).slice(0,20).map(item=>({id:item.id,title:item.title,originalTitle:item.original_title,year:Number(item.release_date?.slice(0,4))||null,description:item.overview||''}));}
 async function load(id){if(!Number.isSafeInteger(id)||id<1)throw new Error('Select a movie identity.');const value=await client.request('/movie/'+id,{append_to_response:'keywords,credits,external_ids'});
  if(value.data.id!==id)throw new Error('Movie identity differs from the selected result.');return value;
 }
 async function preview(id){const {data:item}=await load(id);return {id:item.id,title:item.title,originalTitle:item.original_title,year:Number(item.release_date?.slice(0,4))||null,
  director:(item.credits?.crew||[]).filter(c=>c.job==='Director').map(c=>c.name).join('; '),cast:(item.credits?.cast||[]).slice(0,6).map(c=>c.name),
  runtime:item.runtime||null,countries:(item.production_countries||[]).map(c=>c.name),description:item.overview||''};}
 async function details(id,{director:manualDirector}={}){const value=await load(id);let item=value.data;
  if(item.id!==id)throw new Error('Movie identity differs from the selected result.');
  const crew=item.credits?.crew||[];
  const directors=crew.filter(c=>c.job==='Director').map(c=>c.name).filter(Boolean);
  const director=directors.join('; ')||manualDirector,year=Number(item.release_date?.slice(0,4));
  if(!director||!Number.isInteger(year))throw new Error('This metadata has no verified director/year. Choose a different result.');
  if(!directors.length)item={...item,credits:{...item.credits,crew:[...crew,{job:'Director',name:director}]}};
  return {expected:{title:item.original_title||item.title,alternateTitles:[item.title],displayTitle:item.title,director,year,content_type:'film'},item,checkedAt:value.checkedAt,title:item.title,director,year};
 }
 return {search,details,preview,async automatic(name){const parsed=filenameIdentity(name);if(!parsed.year||!parsed.title)return null;
  const candidates=(await search(parsed.title,parsed.year)).filter(item=>item.year===parsed.year&&[item.title,item.originalTitle].some(t=>normalize(t)===normalize(parsed.title)));
  return candidates.length===1?details(candidates[0].id):null;
 }};
}
