import {parseHtml,all,first,text,hasClass} from './html.js';
export const host='https://americas.dafilms.com';
export function sourceUrl(value,base=host){const url=new URL(value,base);if(url.protocol!=='https:'||url.origin!==host)throw new Error('Unexpected DAFilms source host');return url.href;}
export function filmId(value){const url=new URL(sourceUrl(value));const id=/^\/film\/(\d+)(?:-|\/|$)/.exec(url.pathname)?.[1];if(!id)throw new Error('Invalid DAFilms film URL');return id;}
export function parseCatalogue(html,url){
 const document=parseHtml(html),lists=all(document,n=>n.tag==='ul'&&hasClass(n,'sec-items--list'));
 if(lists.length!==1)throw new Error('Ambiguous DAFilms main catalogue list');
 const cards=lists[0].children.filter(n=>typeof n!=='string'&&hasClass(n,'sec-items--item__video'));
 const items=cards.map(card=>{
  const link=first(card,n=>n.tag==='a'&&/^\/film\/\d+/.test(n.attrs.href||''));if(!link)throw new Error('Missing DAFilms listing URL');
  const watchUrl=sourceUrl(link.attrs.href,url),title=text(first(card,n=>hasClass(n,'title')));if(!title)throw new Error('Missing DAFilms listing title');
  return {id:filmId(watchUrl),title,url:watchUrl,posterUrl:first(card,n=>n.tag==='img')?.attrs.src||null};
 });
 if(!items.length)throw new Error('Empty DAFilms catalogue page');
 const pagination=first(document,n=>hasClass(n,'pagination'));
 if(!pagination)throw new Error('Missing DAFilms pagination');
 const current=Number(text(first(pagination,n=>n.tag==='li'&&hasClass(n,'active'))));
 if(current!==Number(new URL(url).searchParams.get('page')||1))throw new Error('Unexpected DAFilms current page');
 const links=all(pagination,n=>n.tag==='a'&&n.attrs.href).map(n=>sourceUrl(n.attrs.href,url));
 const pages=links.map(u=>Number(new URL(u).searchParams.get('page')||1));
 const last=Math.max(current,...pages);
 const next=links.find(u=>Number(new URL(u).searchParams.get('page'))===current+1)||null;
 if(current<last&&!next)throw new Error('Broken DAFilms next-page chain');
 return {items,current,last,next};
}
export async function fetchCatalogue(get,report=()=>{}){
 const pages=[],items=[],ids=new Set();let url=host+'/film?oa=1',last=null;
 while(url){
  if(pages.some(p=>p.url===url)||pages.length>=1000)throw new Error('Repeated or excessive DAFilms pagination');
  const page=parseCatalogue(await get(url),url);last??=page.last;if(last!==page.last)throw new Error('DAFilms catalogue page count changed during traversal');
  for(const item of page.items){if(ids.has(item.id))throw new Error('Duplicate DAFilms film ID across pages');ids.add(item.id);items.push(item);}
  pages.push({url,count:page.items.length,next:page.next});report(page.current,last,items.length);url=page.next;
 }
 if(pages.length!==last)throw new Error('Incomplete DAFilms catalogue pagination');
 return {providerId:'dafilms',scope:'Americas',sourceHost:host,complete:true,collectedAt:new Date().toISOString(),pages,expectedTotal:items.length,items};
}
export function parseDetails(html,item,checkedAt){
 const document=parseHtml(html),canonical=first(document,n=>n.tag==='link'&&n.attrs.rel==='canonical')?.attrs.href;
 if(!canonical||filmId(canonical)!==item.id)throw new Error('DAFilms detail identity mismatch');
 const scope=first(document,n=>hasClass(n,'ui-movie-detail'));if(!scope)throw new Error('Missing DAFilms main film details');
 const title=text(first(document,n=>n.tag==='h1'&&hasClass(n,'detail-h1'))||first(scope,n=>n.tag==='h2'&&hasClass(n,'detail-h2')&&hasClass(n,'title')));if(!title)throw new Error('Missing DAFilms detail title');
 const facts={};
 function values(node){const lists=all(node,n=>n.tag==='li');return lists.length?lists.map(n=>text(n).replace(/\s*,\s*$/,'')).filter(Boolean):[text(node)].filter(Boolean);}
 for(const dt of all(scope,n=>n.tag==='dt')){
  const parent=all(scope,n=>n.children.includes(dt))[0];const index=parent.children.indexOf(dt);
  const dd=parent.children.slice(index+1).find(n=>typeof n!=='string');if(dd?.tag==='dd')facts[text(dt)]=values(dd);
 }
 const details=first(scope,n=>n.tag==='ul'&&hasClass(n,'list-details'));
 for(const li of details?.children.filter(n=>typeof n!=='string'&&n.tag==='li')||[]){
  const key=text(first(li,n=>hasClass(n,'label'))),value=first(li,n=>hasClass(n,'value'));if(key&&value)facts[key]=values(value);
 }
 const yearText=facts.Year?.[0]||'',runtimeText=facts.Runtime?.[0]||facts.Duration?.[0]||'';
 const year=Number(/\b(?:18|19|20|21)\d{2}\b/.exec(yearText)?.[0])||null;
 const minutes=Number(/^(\d+)\s*min/i.exec(runtimeText)?.[1])||null;
 const synopsis=first(scope,n=>n.attrs.id==='synopsis');
 const meta=name=>first(document,n=>n.tag==='meta'&&(n.attrs.property===name||n.attrs.name===name))?.attrs.content||null;
 const access=first(scope,n=>hasClass(n,'film-access'));
 return {providerId:'dafilms',providerMovieId:item.id,title,year,director:facts.Direction?.join(', ')||null,country:facts.Country?.join(' / ')||null,
  cast:facts.Cast?.join(', ')||null,genres:facts.Genre||facts.Genres||null,spokenLanguages:facts['Audio Tracks']||null,subtitles:facts.Subtitles?.join(', ')||null,
  runtimeMinutes:minutes,durationSeconds:null,description:text(synopsis)||meta('description'),posterUrl:meta('og:image')||item.posterUrl,
  watchUrl:sourceUrl(canonical),sourceUrl:sourceUrl(canonical),checkedAt,detailsStatus:'ok',offers:[],
  rawSource:{facts,catalogue:item,scope:'Americas',sourceHost:host,accessLabels:text(access)||null,availability:'country-specific playback unverified'}};
}
