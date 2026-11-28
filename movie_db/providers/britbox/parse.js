export const host='https://www.britbox.com';
export const sitemapUrl=host+'/dynamic-sitemap.xml';
export function decode(s){return s.replace(/&(?:quot|apos|amp|lt|gt|#\d+|#x[\da-f]+);/gi,e=>{const n=e.slice(1,-1);if(n[0]==='#')return String.fromCodePoint(n[1].toLowerCase()==='x'?parseInt(n.slice(2),16):Number(n.slice(1)));return {quot:'"',apos:"'",amp:'&',lt:'<',gt:'>'}[n]??e;});}
export function parseSitemap(xml){const urls=[...new Set([...xml.matchAll(/href="(https:\/\/www\.britbox\.com\/us\/(?:show|movie)\/[^"<>]+)"/g)].map(m=>decode(m[1])))];if(!urls.length)throw new Error('No US film/series pages in BritBox sitemap');return urls;}
export function parseTitle(html,url,checkedAt){
 const match=html.match(/<hero-actions\b[^>]*:item="([^"]+)"/);if(!match)throw new Error('Missing structured title metadata');
 const hero=JSON.parse(decode(match[1])),item=hero.show||hero,expected=new URL(url).pathname.split('/')[2];
 if(!['show','movie'].includes(item.type)||item.type!==expected||!item.id||!item.title||!item.path)throw new Error('Unexpected title identity or type');
 const watchUrl=host+'/us'+item.path,requested=new URL(url).pathname,canonical=new URL(watchUrl).pathname;
 if(canonical!==requested&&!(typeof item.customId==='string'&&item.customId&&requested.endsWith('_'+item.customId)&&canonical.endsWith('_'+item.customId)&&canonical.startsWith('/us/'+expected+'/')))throw new Error('Title path does not match requested page');
 const names=role=>[...new Set((item.credits||[]).filter(c=>c.role===role).map(c=>c.name).filter(Boolean))].join('; ')||null;
 const genres=[...new Set([...(item.genres||[]),...(typeof item.customFields?.SubGenre==='string'?item.customFields.SubGenre.split(';'):[])].map(s=>s.trim()).filter(Boolean))];
 return {providerId:'britbox',providerMovieId:String(item.id),title:item.title,contentType:item.type==='show'?'series':'film',seasonCount:item.type==='show'&&item.availableSeasonCount>0?item.availableSeasonCount:null,year:item.releaseYear||null,director:names('director'),cast:names('actor'),country:null,genres,description:item.description||item.shortDescription||null,runtimeMinutes:item.type==='movie'&&item.duration?Math.round(item.duration/60):null,posterUrl:item.images?.poster||item.images?.tile||null,watchUrl,sourceUrl:url,checkedAt,offers:[],detailsStatus:'public_us_catalogue_playback_unverified',rawSource:{scope:'US',item,availabilityNote:'Public US metadata only. ComingSoon flags also appear on established titles; playback not verified.'}};
}
