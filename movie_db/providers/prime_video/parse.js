export const provider={id:'prime_video',name:'Prime Video US',website:'https://www.amazon.com/Prime-Video/b?node=2676882011'};
const subscriptionIds=new Set([9,2100]);
export function providerCatalogue(responses){
 const entries=new Map();for(const response of responses){if(!Array.isArray(response.results))throw new Error('Invalid TMDb provider catalogue');for(const p of response.results)if(subscriptionIds.has(p.provider_id)||p.provider_id===10||/Amazon Channel\s*$/i.test(p.provider_name||''))entries.set(p.provider_id,{id:p.provider_id,name:p.provider_name});}
 if(!entries.has(9)||!entries.has(10))throw new Error('Missing core Amazon providers');return [...entries.values()].sort((a,b)=>a.id-b.id);
}
export function parseDiscovery(data,type){if(!['movie','tv'].includes(type)||!Array.isArray(data.results)||!Number.isInteger(data.total_results)||data.total_results<0||!Number.isInteger(data.total_pages)||!Number.isInteger(data.page))throw new Error('Invalid TMDb discovery page');for(const item of data.results)if(!Number.isSafeInteger(item.id)||item.id<1)throw new Error('Invalid discovered title ID');return data;}
export function parsePrime(item,type,providers,checkedAt,{target=provider,subscriptions=subscriptionIds}={}){
 if(!['movie','tv'].includes(type)||!Number.isSafeInteger(item.id)||item.id<1||typeof(type==='tv'?item.name:item.title)!=='string')throw new Error('Invalid TMDb title identity');
 const us=item['watch/providers']?.results?.US;if(!us)return {excluded:true,reason:'No US availability in the per-title snapshot'};
 if(!us.link||new URL(us.link).origin!=='https://www.themoviedb.org')throw new Error('Missing trusted regional watch link');
 const allowed=new Map(providers.map(p=>[p.id,p])),options=new Map();
 for(const [key,accessType] of [['flatrate','subscription'],['rent','rent'],['buy','buy']])for(const entry of us[key]||[]){
  const found=allowed.get(entry.provider_id);if(!found)continue;
  let kind=accessType;
  if(accessType==='subscription'){if(entry.provider_id===10)continue;if(!subscriptions.has(entry.provider_id))kind='channel_subscription';}
  else if(entry.provider_id!==10)continue;
  const option={countryCode:'US',accessType:kind,externalProviderId:String(entry.provider_id),providerName:found.name,url:us.link};options.set(kind+':'+entry.provider_id,option);
 }
 const accessOptions=[...options.values()];if(!accessOptions.length)return {excluded:true,reason:target===provider?'No qualifying Amazon US subscription, channel, rent or buy offer':'No qualifying '+target.name+' subscription offer'};
 const offers=[...new Map(accessOptions.filter(o=>o.accessType!=='channel_subscription').map(o=>[o.accessType,{countryCode:'US',accessType:o.accessType,url:o.url}])).values()];
 const credits=type==='tv'?item.aggregate_credits:item.credits;
 const director=[...new Set((credits?.crew||[]).filter(c=>c.job==='Director'||c.jobs?.some(j=>j.job==='Director')).map(c=>c.name).filter(Boolean))].join('; ')||null;
 const countries=(item.production_countries||[]).map(c=>c.name).filter(Boolean);
 const rawKeywords=type==='tv'?item.keywords?.results:item.keywords?.keywords;
 if(!Array.isArray(rawKeywords))throw new Error('Missing keyword response');
 const keywords=[...new Map(rawKeywords.filter(k=>Number.isSafeInteger(k.id)&&typeof k.name==='string'&&k.name.trim()).map(k=>[k.id,{id:k.id,name:k.name.trim()}])).values()];
 const date=type==='tv'?item.first_air_date:item.release_date,year=date?Number(date.slice(0,4)):null;
 return {providerId:target.id,providerMovieId:`${type}:${item.id}`,title:type==='tv'?item.name:item.title,year,director,directorScope:type==='tv'?'series_episodes':'work',country:countries.join(' / ')||null,cast:[...new Set((credits?.cast||[]).slice(0,40).map(c=>c.name).filter(Boolean))].join('; ')||null,description:item.overview?.trim()||null,genres:(item.genres||[]).map(g=>g.name).filter(Boolean),spokenLanguages:(item.spoken_languages||[]).map(l=>l.english_name||l.name).filter(Boolean),runtimeMinutes:type==='movie'&&item.runtime>0?item.runtime:null,posterUrl:item.poster_path?'https://image.tmdb.org/t/p/w500'+item.poster_path:null,contentType:type==='tv'?'series':'film',seasonCount:type==='tv'&&item.number_of_seasons>0?item.number_of_seasons:null,watchUrl:us.link,sourceUrl:`https://www.themoviedb.org/${type}/${item.id}`,checkedAt,offers,accessOptions,detailsStatus:type==='tv'?'tmdb_justwatch_us_series_scope_unverified':'tmdb_justwatch_us_snapshot',rawSource:{tmdbId:item.id,type,imdbId:item.external_ids?.imdb_id||item.imdb_id||null,keywords,availabilitySource:'JustWatch via TMDB',evidence:{method:'Direct TMDb identity from provider discovery and per-title US availability',tmdbId:item.id,type,year}}};
}
