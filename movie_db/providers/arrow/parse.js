import {parseHtml, all, first, text, hasClass} from '../dafilms/html.js';
export const host='https://www.arrowvideochannel.com';
export const scope='public stream-now and collection indexes, recursively paginated; films and shorts, excluding series and extras';
export function sourceUrl(value,base=host){const u=new URL(value,base);if(u.origin!==host||u.hash||u.username||u.password)throw new Error('Unexpected ARROW URL');return u.href;}
export const seconds=value=>/^\d+:\d{2}(?::\d{2})?$/.test(value||'')?value.split(':').reduce((n,v)=>n*60+Number(v),0):null;
export function props(html){const d=parseHtml(html);return all(d,n=>n.attrs['data-props']).map(n=>{try{return JSON.parse(n.attrs['data-props']);}catch{return null;}}).find(p=>p?.rows)?.rows;}
export function page(html,url){
 const d=parseHtml(html),movie=first(d,n=>hasClass(n,'collection-movie'));
 const main=movie?first(movie,n=>hasClass(n,'movie-container')):d;
 if(movie&&!main)throw new Error('Movie has no main feature section');
 const cards=all(main,n=>n.tag==='li'&&n.attrs['data-item-id']);
 const items=cards.map(n=>{const a=n.attrs,type=a['data-item-type'],id=a['data-item-id'],link=first(n,x=>x.tag==='a'&&hasClass(x,'browse-item-link')),img=first(n,x=>x.tag==='img');
  if(!/^\d+$/.test(id)||!['video','movie','playlist','series'].includes(type)||!link)throw new Error('Invalid ARROW catalogue card');
  const title=text(first(n,x=>x.tag==='strong'))||img?.attrs.alt;
  if(!title)throw new Error('Missing ARROW title');
  return {id,type,title,url:sourceUrl(link.attrs.href,url),durationSeconds:seconds(text(first(n,x=>hasClass(x,'duration-container')))),posterUrl:img?.attrs.src||null};
 });
 const next=[...new Set(all(d,n=>n.tag==='a'&&/\?html=1(?:&|&amp;)page=\d+/.test(n.attrs.href||'')).map(n=>sourceUrl(n.attrs.href,url)))];
 if(next.length>1)throw new Error('Ambiguous ARROW pagination');
 const empty=!items.length&&!next.length&&!!first(d,n=>hasClass(n,'collection-playlist')||hasClass(n,'episode-container'))&&!!first(d,n=>n.tag==='ul'&&hasClass(n,'js-load-more-items-container'))&&!!text(first(d,n=>hasClass(n,'collection-title')));
 return {items,next:next[0]||null,movie:!!movie,series:false,empty,extras:movie?all(d,n=>n.tag==='li'&&n.attrs['data-item-id']).filter(n=>!cards.includes(n)).map(n=>({id:n.attrs['data-item-id'],title:text(first(n,x=>x.tag==='strong'))})):[]};
}
export async function traverse(start,get){const items=[],pages=[],seen=new Set();let url=start;
 while(url){if(pages.some(p=>p.url===url)||pages.length>300)throw new Error('Repeated/excessive ARROW pagination');const p=page(await get(url),url);
  if(p.movie||p.series)return {...p,pages:[{url,count:p.items.length,next:p.next}]};
  if(!p.items.length){if(p.empty&&!pages.length)return {...p,pages:[{url,count:0,next:null}]};throw new Error('Empty ARROW collection '+url);}
  for(const i of p.items){const key=i.type+':'+i.id;if(seen.has(key))throw new Error('Duplicate ARROW page item');seen.add(key);items.push(i);}
  pages.push({url,count:p.items.length,next:p.next});url=p.next;
 }return {items,pages,movie:false,series:false,extras:[]};
}
export function parseFilm(html,item,checkedAt){
 const d=parseHtml(html),meta=name=>first(d,n=>n.tag==='meta'&&(n.attrs.name===name||n.attrs.property===name))?.attrs.content?.trim()||null;
 const canonical=sourceUrl(meta('og:url'));
 if(new URL(canonical).pathname!==new URL(item.url).pathname)throw new Error('ARROW canonical identity mismatch');
 const numericIdentity=!!all(d,n=>n.attrs['data-track-content-id']===item.id).length;
 const heading=text(first(d,n=>n.tag==='h1'&&hasClass(n,'video-title')));
 if(!numericIdentity&&heading.normalize('NFKC').toLowerCase()!==item.title.normalize('NFKC').toLowerCase())throw new Error('ARROW video identity mismatch');
 const description=meta('description');if(!description)throw new Error('Missing ARROW description');
 const facts={},directors=[];
 for(const n of all(d,n=>n.attrs['data-meta-field-name'])){const k=n.attrs['data-meta-field-name'],v=n.attrs['data-meta-field-value'];if(!v)continue;(facts[k]??=[]).push(v);}
 for(const match of html.matchAll(/<a\b([^>]*data-meta-field-name="crew"[^>]*)>[\s\S]*?<\/a>([\s\S]*?)(?=<\/div>|<a\b)/g)){
  if(/>\s*director\s*</i.test(match[2])){const n=first(parseHtml('<a '+match[1]+'></a>'),x=>x.tag==='a');if(n?.attrs['data-meta-field-value'])directors.push(n.attrs['data-meta-field-value']);}
 }
 const production=/^[\s\u200b\ufeff]*((?:18|19|20)\d{2})\s*[•·･・]\s*(.*?)\s*[•·･・]\s*Directed by\s+([^\n]+)/i.exec(description);
 const year=production?Number(production[1]):/^\d{4}/.test(facts.release_dates?.[0]||'')?Number(facts.release_dates[0].slice(0,4)):null;
 return {providerId:'arrow',providerMovieId:item.id,title:item.title,year,director:production?.[3]?.trim()||directors.join(', ')||null,country:production?.[2]?.trim()||facts.countries?.join(' / ')||null,
  cast:facts.casts?[...new Set(facts.casts)].join(', '):null,genres:facts.genres||null,spokenLanguages:facts.languages||null,subtitles:null,
  durationSeconds:item.durationSeconds,runtimeMinutes:item.durationSeconds?Math.max(1,Math.round(item.durationSeconds/60)):null,
  description:production?description.slice(production[0].length).trim():description,posterUrl:meta('og:image')||item.posterUrl,watchUrl:item.url,sourceUrl:canonical,checkedAt,detailsStatus:numericIdentity?'ok':'basic_html',offers:[],
  rawSource:{catalogue:item,metadata:facts,productionLine:production?.[0]||null,identityMethod:numericIdentity?'numeric ID and canonical URL':'source card ID, matching video heading and canonical URL',availability:'Observed public catalogue; title-specific playback regions unverified'}};
}
export function exclusionReason(item,row=null){
 if(/\/videos\/episode[-_]\d+(?:[-_/]|$)/i.test(new URL(item.url||host).pathname))return 'explicit numbered episode URL';
 if(/\s[-–:]\sEpisode\s+\d+\b/i.test(item.title))return 'explicit numbered series episode';
 if(/(?:^|\s[-–:]\s)(?:(?:original|theatrical|teaser|us|german|mandarin|english)\s+)*trailer$/i.test(item.title))return 'explicit trailer title';
 if(/audio[ -]commentary|^select scene video commentary|^interview with (?:director|star|assistant director|korean cinema expert)|^introduction to |\s[-–]\sintro(?: by .*)?$|newly filmed appreciation|^conversation between stars|:\s*the making of\b/i.test(item.title))return 'explicit interview, introduction, making-of or commentary title';
 if(row&&(/^(?:A (?:newly filmed )?featurette|Archive interview|In this new interview|Photo gallery with an audio commentary)/i.test(row.description)||/\b(?:brand new interview with|ARROW-exclusive visual essay,.*introduces the film|AGFA\) introduces|first in a three-part documentary)\b/i.test(row.description)))return 'description explicitly identifies a supplementary feature or series instalment';
 return null;
}
