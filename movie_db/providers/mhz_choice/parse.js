import {parseHtml,all,first,text,hasClass} from '../dafilms/html.js';
import {metadata,normalizeCountryLabel,normalizeGenreLabel} from './metadata.js';
export const host='https://watch.mhzchoice.com',scope='full public A-Z and Browse catalogue; one record per film or series, excluding seasons, episodes, trailers and extras';
export function sourceUrl(value,base=host){const u=new URL(value,base);if(u.origin!==host||u.hash||u.username||u.password)throw new Error('Unexpected MHz Choice URL');return u.href;}
export function listPage(html,url){const d=parseHtml(html);const items=all(d,n=>n.tag==='li'&&n.attrs['data-item-id']).map(n=>{
 const id=n.attrs['data-item-id'],sourceType=n.attrs['data-item-type'],type=sourceType|| (['/genres','/countries'].includes(new URL(url).pathname)?'playlist':null),a=first(n,x=>x.tag==='a'&&hasClass(x,'browse-item-link')),title=text(first(n,x=>x.tag==='strong'));
 if(!/^\d+$/.test(id)||!['series','movie','playlist','video','season'].includes(type)||!a||!title)throw new Error('Invalid or unclassified MHz Choice catalogue item '+JSON.stringify({url,id,type,title}));
 const duration=text(first(n,x=>hasClass(x,'duration-container')));
 return {id,type,sourceType,title,url:sourceUrl(a.attrs.href,url),durationSeconds:/^\d+:\d{2}(?::\d{2})?$/.test(duration)?duration.split(':').reduce((n,v)=>n*60+Number(v),0):null};
 });
 const next=[...new Set(all(d,n=>n.tag==='a'&&/\?html=1(?:&|&amp;)page=\d+/.test(n.attrs.href||'')).map(n=>sourceUrl(n.attrs.href,url)))];if(next.length>1)throw new Error('Ambiguous MHz Choice pagination');return {items,next:next[0]||null};}
export async function discover(get){const items=[],pages=[],ids=new Set();let url=host+'/nordic-noir';while(url){if(pages.some(p=>p.url===url)||pages.length>100)throw new Error('Repeated MHz Choice pagination');const p=listPage(await get(url),url);if(!p.items.length)throw new Error('Empty MHz Choice catalogue page');for(const i of p.items){if(ids.has(i.id))throw new Error('Duplicate MHz Choice catalogue ID');ids.add(i.id);items.push(i);}pages.push({url,count:p.items.length,next:p.next});url=p.next;}return {items,pages};}
export function parseDetails(html,item,checkedAt){
 const d=parseHtml(html),meta=name=>first(d,n=>n.tag==='meta'&&(n.attrs.name===name||n.attrs.property===name))?.attrs.content?.trim();
 const canonical=sourceUrl(meta('og:url'));
 if(canonical!==item.url)throw new Error('MHz Choice detail identity mismatch');
 const title=text(first(d,n=>n.tag==='h1'&&hasClass(n,'collection-title')));
 const clean=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim();
 if(clean(title)!==clean(item.title))throw new Error('MHz Choice title mismatch');
 const numericIdentity=!!all(d,n=>n.attrs['data-track-content-id']===item.id).length;
 if(!numericIdentity&&item.type!=='video')throw new Error('MHz Choice detail identity mismatch');
 const {rawMetadata,...facts}=metadata(html,item);if(!facts.description)throw new Error('Missing MHz Choice plot');
 const enrichment=[];
 if(!facts.country){const evidence=(item.categoryEvidence||[]).filter(e=>e.field==='country'&&normalizeCountryLabel(e.value));if(evidence.length){facts.country=[...new Set(evidence.map(e=>normalizeCountryLabel(e.value)))].join(' / ');enrichment.push(...evidence);}}
 if(!facts.genres.length){const evidence=(item.categoryEvidence||[]).filter(e=>e.field==='genre'&&normalizeGenreLabel(e.value));if(evidence.length){facts.genres=[...new Set(evidence.map(e=>normalizeGenreLabel(e.value)))];enrichment.push(...evidence);}}
 if(item.collections?.includes(host+'/nordic-noir'))facts.genres=[...new Set([...facts.genres,'Nordic Noir'])];
 if(!facts.genres.length)facts.genres=null;
 const seasons=[...new Set(all(d,n=>n.tag==='option'&&/\/season:\d+$/.test(n.attrs.value||'')).map(n=>sourceUrl(n.attrs.value)))];
 const contentType=item.type==='series'?'series':'film';
 const durationSeconds=contentType==='film'?item.durationSeconds||null:null;
 return {providerId:'mhz_choice',providerMovieId:item.providerMovieId||item.id,title,contentType,seasonCount:contentType==='series'&&seasons.length?seasons.length:null,...facts,
  runtimeMinutes:durationSeconds?Math.max(1,Math.round(durationSeconds/60)):null,durationSeconds,watchUrl:canonical,sourceUrl:canonical,checkedAt,detailsStatus:numericIdentity?'ok':'basic_html',offers:[],
  rawSource:{catalogue:item,seasons,...rawMetadata,categoryEnrichment:enrichment,identityMethod:numericIdentity?'numeric ID and canonical URL':'source card ID, exact canonical URL and matching video heading',scope,availability:'Service advertises US/Canada; title-specific offers not inferred'}};
}
export function movieFeature(html,url){
 const d=parseHtml(html),movie=first(d,n=>hasClass(n,'collection-movie')),main=movie&&first(movie,n=>hasClass(n,'movie-container'));
 if(!main)throw new Error('Missing MHz Choice main feature section');
 const cards=all(main,n=>n.tag==='li'&&n.attrs['data-item-id']);if(cards.length!==1)throw new Error('Ambiguous MHz Choice main feature');
 const card=cards[0],link=first(card,n=>n.tag==='a'&&hasClass(n,'browse-item-link')),duration=text(first(card,n=>hasClass(n,'duration-container')));
 if(card.attrs['data-item-type']!=='video'||!/^\d+$/.test(card.attrs['data-item-id'])||!link)throw new Error('Invalid MHz Choice main video');
 return {id:card.attrs['data-item-id'],type:'video',title:text(first(card,n=>n.tag==='strong')),url:sourceUrl(link.attrs.href,url),durationSeconds:/^\d+:\d{2}(?::\d{2})?$/.test(duration)?duration.split(':').reduce((n,v)=>n*60+Number(v),0):null};
}
