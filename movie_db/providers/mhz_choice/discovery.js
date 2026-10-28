import {parseHtml,all,first,text,hasClass} from '../dafilms/html.js';
import {host,sourceUrl,listPage} from './parse.js';
export function indexRows(html){const d=parseHtml(html);return all(d,n=>n.attrs['data-props']).map(n=>{try{return JSON.parse(n.attrs['data-props']);}catch{return null;}}).find(p=>p?.rows)?.rows;}
export async function discoverFull(get,snapshot,report=()=>{}){
 if(snapshot?.url!==host+'/browse'||!Number.isFinite(Date.parse(snapshot.checkedAt))||Date.now()-Date.parse(snapshot.checkedAt)>86400000)throw new Error('Refresh full MHz Choice browser index');
 const rows=indexRows(await get(host+'/browse'));
 if(!rows||snapshot.sections?.length!==rows.total-1||new Set(snapshot.sections.map(s=>s.url)).size!==snapshot.sections.length)throw new Error('MHz Choice Browse count mismatch');
 const queue=new Map(snapshot.sections.map(s=>[sourceUrl(s.url),{...s}]));queue.set(host+'/all-series',{url:host+'/all-series',title:'ALL SERIES (A - Z)'});
 for(const row of rows._embedded?.items||[]){const url=row._links?.collection_page?.href;if(url)queue.set(sourceUrl(url),{url:sourceUrl(url),title:row.name});}
 const titles=new Map(),videos=new Map(),collections=[],excluded=[];
 for(const collection of queue.values()){
  if(queue.size>1000)throw new Error('Excessive MHz Choice nested collections');
  const pages=[],seen=new Set();let url=collection.url;
  while(url){if(pages.some(p=>p.url===url)||pages.length>300)throw new Error('Repeated MHz Choice collection pagination');const html=await get(url),page=listPage(html,url);
   const d=parseHtml(html);
   if(!page.items.length){const labelled=first(d,n=>hasClass(n,'collection-playlist')||hasClass(n,'collection-category'))&&first(d,n=>n.tag==='ul'&&hasClass(n,'js-load-more-items-container'))&&text(first(d,n=>hasClass(n,'collection-title')));if(!labelled||pages.length||page.next)throw new Error('Unresolved empty MHz Choice collection '+url);excluded.push({url,reason:'verified empty public collection grid'});}
   for(const item of page.items){const key=item.type+':'+item.id;if(seen.has(key))throw new Error('Duplicate item within MHz Choice collection');seen.add(key);
    if(item.type==='playlist'){if(!queue.has(item.url))queue.set(item.url,item);const kind=collection.url===host+'/countries'?'country':collection.url===host+'/genres'?'genre':null;if(kind)Object.assign(queue.get(item.url),{categoryKind:kind,fieldLabel:item.title});continue;}
    if(item.type==='season'){excluded.push({...item,reason:'season container'});continue;}
    const map=item.type==='video'?videos:titles,existing=map.get(key);
    if(existing){if(existing.title!==item.title)throw new Error('Conflicting MHz Choice title identity '+key);existing.collections.push(collection.url);}
    else map.set(key,{...item,collections:[collection.url]});
   }
   pages.push({url,count:page.items.length,next:page.next});url=page.next;
  }
  collections.push({collection,pages});if(collections.length%10===0)report({collections:collections.length,queued:queue.size,titles:titles.size,videos:videos.size});
 }
 return {version:2,providerId:'mhz_choice',complete:true,checkedAt:new Date().toISOString(),index:{url:snapshot.url,total:rows.total,heroRows:1,sections:snapshot.sections},collections,items:[...titles.values()],videos:[...videos.values()],excluded};
}
