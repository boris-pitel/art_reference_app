import {searchText,directorNames} from '../../public/catalogue.js';
export const identityKey=value=>searchText(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}]/gu,'').replace(/^the/,'');
export function chooseTubiMatch(row,candidates){
 const external=candidates.filter(c=>c.externalId===row.providerMovieId);
 if(external.length)return {movieId:Math.min(...external.map(c=>c.id)),reason:'Verified TMDb identity'};
 const imdb=row.rawSource.imdbId,cross=imdb?candidates.filter(c=>c.imdbId===imdb):[];
 if(cross.length){if(cross.some(c=>c.externalId&&c.externalId!==row.providerMovieId))return {review:true,reason:'IMDb and TMDb identities conflict',candidates:cross.map(c=>c.id)};return {movieId:Math.min(...cross.map(c=>c.id)),reason:'Verified IMDb identity'};}
 const titles=new Set([row.title,row.rawSource.originalTitle,...row.rawSource.alternateTitles].filter(Boolean).map(identityKey));
 const named=candidates.filter(c=>(c.content_type||'film')==='film'&&titles.has(identityKey(c.title))&&c.year&&row.year&&Math.abs(c.year-row.year)<=1);
 const ours=directorNames(row.director).map(identityKey),cast=new Set(directorNames(row.cast).map(identityKey));
 if(!named.length){
  const uncertain=candidates.filter(c=>(c.content_type||'film')==='film'&&titles.has(identityKey(c.title))&&(!c.year||!row.year||directorNames(c.director).some(d=>ours.includes(identityKey(d)))));
  if(uncertain.length)return {review:true,reason:'Same title has missing or conflicting release-year data',candidates:uncertain.map(c=>c.id)};
  return {newTitle:true,reason:'No existing identity or same-title film in the adjacent-year range'};
 }
 const supported=named.filter(c=>!c.externalId&&ours.length&&directorNames(c.director).some(d=>ours.includes(identityKey(d)))&&(
  (row.description&&row.description===c.description)||
  (row.runtimeMinutes&&row.runtimeMinutes===c.runtime_minutes&&row.country===c.country)||
  directorNames(c.cast_text).filter(n=>cast.has(identityKey(n))).length>=2));
 if(supported.length===1)return {movieId:supported[0].id,reason:'Verified title/year/director plus matching plot, runtime/country or cast'};
 if(named.every(c=>c.director&&ours.length&&!directorNames(c.director).some(d=>ours.includes(identityKey(d)))))return {review:true,reason:'Same-title collision or translated director names require review',candidates:named.map(c=>c.id)};
 return {review:true,reason:'Insufficient independent evidence for a title match',candidates:named.map(c=>c.id)};
}
