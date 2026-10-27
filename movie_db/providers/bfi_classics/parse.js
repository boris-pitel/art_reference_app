import {decode} from '../kino/parse.js';
export function sameHost(url,base='https://www.bfiplayerclassics.com/'){
 const u=new URL(decode(url),base);if(u.protocol!=='https:'||u.hostname!=='www.bfiplayerclassics.com')throw new Error('Unexpected Classics URL');return u.href;
}
const attr=(html,name)=>decode(new RegExp(`\\b${name}="([\\s\\S]*?)"`).exec(html)?.[1]||'');
const plain=text=>decode(text.replace(/<[^>]*>/g,'')).trim();
export function listPage(html,url){
 const items=[...html.matchAll(/<li\b([^>]*\bdata-item-id="\d+"[^>]*)>([\s\S]*?)<\/li>/g)].map(m=>{
  const id=attr(m[1],'data-item-id'),type=attr(m[1],'data-item-type'),fragment=m[2];
  const href=/<a\b[^>]*href="([^"]+)"[^>]*class="browse-item-link"/.exec(fragment)?.[1];
  const title=plain(/<strong[^>]*>([\s\S]*?)<\/strong>/.exec(fragment)?.[1]||'')||attr(/<img[^>]+>/.exec(fragment)?.[0]||'','alt');
  const duration=/class="duration-container[^"]*"[^>]*>\s*([\d:]+)\s*</.exec(fragment)?.[1];
  if(!href||!title||!['video','playlist'].includes(type))throw new Error('Malformed public collection item');
  return {id,type,title,url:sameHost(href,url),durationSeconds:duration?duration.split(':').reduce((n,v)=>n*60+Number(v),0):null,posterUrl:attr(/<img[^>]+>/.exec(fragment)?.[0]||'','src')||null};
 });
 const links=[...html.matchAll(/href="([^"]*\?html=1(?:&amp;|&)page=\d+)"/g)].map(m=>sameHost(m[1],url));
 if(new Set(links).size>1)throw new Error('Ambiguous next-page links');
 return {items,next:links[0]||null};
}
export async function traverse(start,get,report=()=>{}){
 const pages=[],ids=new Set(),items=[];let url=start;
 while(url){if(pages.some(p=>p.url===url)||pages.length>=100)throw new Error('Repeated or excessive catalogue pagination');
  const html=await get(url),page=listPage(html,url);
  if(!page.items.length)throw new Error('Empty collection page');
  for(const item of page.items){if(ids.has(item.id))throw new Error('Duplicate ID within a paginated collection');ids.add(item.id);items.push(item);}
  pages.push({url,count:page.items.length,next:page.next});report(url,page.items.length);url=page.next;
 }
 return {items,pages};
}
export function parseFilm(html,item,checkedAt){
 const meta=name=>decode(new RegExp(`<meta[^>]+(?:name|property)="${name}"[^>]+content="([\\s\\S]*?)"`,'i').exec(html)?.[1]||'').trim();
 const canonical=sameHost(meta('og:url'));
 const contentIds=[...html.matchAll(/data-track-content-id="(\d+)"/g)].map(m=>m[1]);
 if(!contentIds.includes(item.id))throw new Error('Classics detail identity mismatch');
 if(new URL(canonical).pathname!==new URL(item.url).pathname)throw new Error('Unexpected Classics canonical page');
 const description=meta('description');if(!description)throw new Error('Missing film description');
 const fields={};const directors=[];
 for(const m of html.matchAll(/<a\b([^>]*data-meta-field-name="[^"]+"[^>]*)>[\s\S]*?<\/a>([\s\S]*?)(?=<\/div>|<a\b)/g)){
  const name=attr(m[1],'data-meta-field-name'),value=attr(m[1],'data-meta-field-value');
  if(value){(fields[name]??=[]).push(value);if(name==='crew'&&/>\s*director\s*</i.test(m[2]))directors.push(value);}
 }
 const date=fields.release_dates?.[0];
 return {providerId:'bfi_classics',providerMovieId:item.id,title:item.title,
  year:/^\d{4}/.test(date||'')?Number(date.slice(0,4)):null,director:directors.join(', ')||null,
  country:(fields.countries||[]).join(' / ')||null,cast:fields.casts?.join(', ')||null,
  genres:fields.genres||null,spokenLanguages:fields.languages||null,subtitles:null,languageSubtitles:null,
  durationSeconds:item.durationSeconds||null,runtimeMinutes:item.durationSeconds?Math.max(1,Math.round(item.durationSeconds/60)):null,
  description,posterUrl:meta('og:image')||item.posterUrl,watchUrl:canonical,sourceUrl:canonical,checkedAt,detailsStatus:'ok',offers:[],
  rawSource:{catalogue:item,metadata:fields,accessModel:'unverified'}};
}
