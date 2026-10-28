import {parseHtml,all,first,text,hasClass} from '../dafilms/html.js';
export const host='https://watch.mhzchoice.com',scope='Nordic Noir collection; one record per film or series, excluding seasons, episodes and extras';
export function sourceUrl(value,base=host){const u=new URL(value,base);if(u.origin!==host||u.hash||u.username||u.password)throw new Error('Unexpected MHz Choice URL');return u.href;}
export function listPage(html,url){const d=parseHtml(html);const items=all(d,n=>n.tag==='li'&&n.attrs['data-item-id']).map(n=>{
 const id=n.attrs['data-item-id'],type=n.attrs['data-item-type'],a=first(n,x=>x.tag==='a'&&hasClass(x,'browse-item-link')),title=text(first(n,x=>x.tag==='strong'));
 if(!/^\d+$/.test(id)||!['series','movie'].includes(type)||!a||!title)throw new Error('Invalid or unclassified MHz Choice catalogue item');
 return {id,type,title,url:sourceUrl(a.attrs.href,url)};
 });
 const next=[...new Set(all(d,n=>n.tag==='a'&&/\?html=1(?:&|&amp;)page=\d+/.test(n.attrs.href||'')).map(n=>sourceUrl(n.attrs.href,url)))];if(next.length>1)throw new Error('Ambiguous MHz Choice pagination');return {items,next:next[0]||null};}
export async function discover(get){const items=[],pages=[],ids=new Set();let url=host+'/nordic-noir';while(url){if(pages.some(p=>p.url===url)||pages.length>100)throw new Error('Repeated MHz Choice pagination');const p=listPage(await get(url),url);if(!p.items.length)throw new Error('Empty MHz Choice catalogue page');for(const i of p.items){if(ids.has(i.id))throw new Error('Duplicate MHz Choice catalogue ID');ids.add(i.id);items.push(i);}pages.push({url,count:p.items.length,next:p.next});url=p.next;}return {items,pages};}
const countryNames=new Map();const names=new Intl.DisplayNames(['en'],{type:'region'});for(let a=65;a<=90;a++)for(let b=65;b<=90;b++){const code=String.fromCharCode(a,b),name=names.of(code);if(name!==code)countryNames.set(name.toUpperCase(),name);}
const titleCase=s=>s.toLowerCase().replace(/\b\p{L}/gu,c=>c.toUpperCase());
export function parseDetails(html,item,checkedAt){
 const d=parseHtml(html),meta=name=>first(d,n=>n.tag==='meta'&&(n.attrs.name===name||n.attrs.property===name))?.attrs.content?.trim();
 const canonical=sourceUrl(meta('og:url'));
 if(canonical!==item.url||!all(d,n=>n.attrs['data-track-content-id']===item.id).length)throw new Error('MHz Choice detail identity mismatch');
 const title=text(first(d,n=>n.tag==='h1'&&hasClass(n,'collection-title')));
 if(title!==item.title)throw new Error('MHz Choice title mismatch');
 const description=meta('description');if(!description)throw new Error('Missing MHz Choice description');
 const header=/^([A-Z0-9 ,/|'’&().\-\r\n]+\|\s*(?:18|19|20)\d{2})(?:\s*\n|$)/.exec(description);
 if(!header)throw new Error('Unrecognized MHz Choice production header');
 const parts=header[1].split('|').map(x=>x.trim()),year=Number(parts.at(-1)),country=countryNames.get(parts[1]);
 if(!country)throw new Error('Unrecognized MHz Choice country label '+parts[1]);
 const languagePart=parts.find(x=>/ WITH .* SUBTITLES$/.test(x)),language=/^(.*?) WITH (.*?) SUBTITLES$/.exec(languagePart||'');
 const genres=[...new Set([parts[0].replace(/^DRAMA\s*-\s*CRIME$/,'Crime drama'),...parts.slice(2,-1).filter(x=>x!==languagePart&&!/^TV-/.test(x)),'Nordic Noir'].map(titleCase))];
 const seasons=[...new Set(all(d,n=>n.tag==='option'&&/\/season:\d+$/.test(n.attrs.value||'')).map(n=>sourceUrl(n.attrs.value)))];
 const contentType=item.type==='series'?'series':'film';
 const facts={};for(const n of all(d,n=>n.attrs['data-meta-field-name'])){const k=n.attrs['data-meta-field-name'],v=n.attrs['data-meta-field-value'];if(v)(facts[k]??=[]).push(v);}
 return {providerId:'mhz_choice',providerMovieId:item.id,title,contentType,seasonCount:contentType==='series'&&seasons.length?seasons.length:null,year,country,director:null,cast:facts.casts?.join(', ')||null,
  genres,spokenLanguages:language?[titleCase(language[1])]:null,subtitles:language?titleCase(language[2]):null,runtimeMinutes:null,durationSeconds:null,
  description:description.slice(header[0].length).trim(),posterUrl:meta('og:image')||null,watchUrl:canonical,sourceUrl:canonical,checkedAt,detailsStatus:'ok',offers:[],
  rawSource:{catalogue:item,header:header[1],seasons,metadata:facts,yearMeaning:'Provider-supplied title year; not independently verified original premiere',scope,availability:'Service advertises US/Canada; title-specific offers not inferred'}};
}
