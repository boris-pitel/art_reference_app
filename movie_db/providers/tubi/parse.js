import {tmdbRatingValues} from '../../core/ratings.js';
export const provider={id:'tubi',name:'Tubi US',website:'https://tubitv.com/'};
export function parseTubi(item,checkedAt,{directUrl}={}){
 if(!Number.isSafeInteger(item.id)||item.id<1||typeof item.title!=='string'||!item.title.trim())throw Error('Invalid Tubi movie identity');
 if(item.original_language!=='ru')return {excluded:true,reason:'Original language is not Russian'};
 const us=item['watch/providers']?.results?.US;
 const types=[['ads','ads'],['free','free']].filter(([key])=>us?.[key]?.some(p=>p.provider_id===73));
 if(!types.length)return {excluded:true,reason:'No current Tubi US offer'};
 if(!us.link||new URL(us.link).origin!=='https://www.themoviedb.org')throw Error('Missing trusted US availability link');
 if(!Array.isArray(item.credits?.crew)||!Array.isArray(item.credits?.cast)||!Array.isArray(item.keywords?.keywords))throw Error('Incomplete movie credits or keywords');
 if(directUrl){const u=new URL(directUrl);if(u.origin!=='https://tubitv.com'||!/^\/movies\/\d+\//.test(u.pathname))throw Error('Invalid verified Tubi watch link');}
 const watchUrl=directUrl||us.link,keywords=item.keywords.keywords.map(k=>({id:k.id,name:k.name}));
 const year=Number(item.release_date?.slice(0,4))||null;
 return {providerId:provider.id,providerMovieId:'movie:'+item.id,title:item.title.trim(),year,
 director:[...new Set(item.credits.crew.filter(c=>c.job==='Director').map(c=>c.name).filter(Boolean))].join('; ')||null,directorScope:'work',
 country:item.production_countries?.map(c=>c.name).filter(Boolean).join(' / ')||null,
 cast:item.credits.cast.slice(0,40).map(c=>c.name).filter(Boolean).join('; ')||null,
 description:item.overview?.trim()||null,genres:item.genres?.map(g=>g.name)||[],
 spokenLanguages:item.spoken_languages?.map(l=>l.english_name||l.name).filter(Boolean)||[],
 runtimeMinutes:item.runtime>0?item.runtime:null,posterUrl:item.poster_path?'https://image.tmdb.org/t/p/w500'+item.poster_path:null,
 contentType:'film',watchUrl,sourceUrl:'https://www.themoviedb.org/movie/'+item.id,checkedAt,
 offers:types.map(([,accessType])=>({countryCode:'US',accessType,url:watchUrl})),
 accessOptions:types.map(([,accessType])=>({countryCode:'US',accessType,externalProviderId:'73',providerName:'Tubi TV',url:watchUrl})),
 detailsStatus:directUrl?'tubi_direct_link_and_us_availability':'tmdb_justwatch_us_snapshot',
 rawSource:{originalTitle:item.original_title,alternateTitles:(item.alternative_titles?.titles||[]).map(t=>t.title),imdbId:item.imdb_id||item.external_ids?.imdb_id||null,keywords,
 evidence:{method:'Verified TMDb movie identity and per-title Tubi US offer',tmdbId:item.id,type:'movie',year},rating:tmdbRatingValues(item)}};
}
