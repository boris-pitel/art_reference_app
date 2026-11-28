import {parseDiscovery} from './parse.js';
const DAY=86400000;
export function splitDateRange(from,to){const a=Date.parse(from),b=Date.parse(to);if(!Number.isFinite(a)||!Number.isFinite(b)||a>=b)throw new Error('Cannot split date range');const middle=a+Math.floor((b-a)/DAY/2)*DAY;return [[from,new Date(middle).toISOString().slice(0,10)],[new Date(middle+DAY).toISOString().slice(0,10),to]];}
// Date partitions avoid TMDB's 500-page limit and capped total counts.
export async function discoverAll(client,type,providers,onPage=()=>{},{through=new Date().toISOString().slice(0,10),monetization='flatrate|rent|buy'}={}){
 const field=type==='tv'?'first_air_date':'primary_release_date';
 const base={watch_region:'US',with_watch_providers:providers.map(p=>p.id).join('|'),with_watch_monetization_types:monetization,include_adult:'true',sort_by:field+'.asc',...(type==='tv'?{include_null_first_air_dates:'false'}:{})};
 const items=new Map(),partitions=[];
 async function range(from,to){
  // TMDB can silently ignore far-future filters. Such partitions are outside a current catalogue.
  if(from>through){partitions.push({type,from,to,count:0,pages:0,skipped:'Future-only partition outside current-catalogue scope'});return;}
  const query={...base,[field+'.gte']:from,[field+'.lte']:to};const first=parseDiscovery((await client.request('/discover/'+type,{...query,page:'1'})).data,type);
  if(first.total_results>9000||first.total_pages>450){for(const [a,b] of splitDateRange(from,to))await range(a,b);return;}
  if(first.page!==1)throw new Error('Unexpected first discovery page');
  const collected=[...first.results];await onPage({type,from,to,page:1,pages:first.total_pages});
  for(let page=2;page<=first.total_pages;page++){const result=parseDiscovery((await client.request('/discover/'+type,{...query,page:String(page)})).data,type);if(result.page!==page||result.total_results!==first.total_results)throw new Error('TMDb catalogue changed during discovery; resume with a fresh snapshot');collected.push(...result.results);await onPage({type,from,to,page,pages:first.total_pages});}
  if(collected.length!==first.total_results||new Set(collected.map(i=>i.id)).size!==collected.length)throw new Error('Discovery partition does not reconcile');
  let futureExcluded=0;
  for(const item of collected){const date=type==='tv'?item.first_air_date:item.release_date;if(!date||date<from||date>to||items.has(item.id))throw new Error('Unexpected date or duplicate across discovery partitions');if(date>through){futureExcluded++;continue;}items.set(item.id,{type,id:item.id,title:item.title||item.name});}
  partitions.push({type,from,to,count:collected.length,pages:first.total_pages,futureExcluded});
 }
 await range('1800-01-01','2200-12-31');return {items:[...items.values()],partitions,through,scope:'US Amazon offers, titles with known release/first-air dates from 1800 through '+through};
}
