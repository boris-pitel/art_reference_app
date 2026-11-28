import {proposals} from '../../isearch/benchmarks/balanced-theme-proposals.js';
const normalize=text=>String(text).normalize('NFKC').replace(/\s+/g,' ').trim();
export function buildDataset(pack,liveRecords,reviews){
 const shared=reviews.recommendationReviews.find(review=>review.seed===2248&&review.movieId===371);
 return pack.map(row=>{
  const live=liveRecords.find(record=>record.movie_id===row.film.id),approved=live?.reviewed_json&&live.reviewed_hash===live.source_hash;
  if(approved){const profile=JSON.parse(live.reviewed_json),sources=JSON.parse(live.sources_json);
   return {...row,sources,status:'owner-reviewed',themes:profile.items.filter(item=>['central','supporting'].includes(item.role)).map(item=>({label:item.label,role:item.role,evidence:[{sourceId:item.sourceId,quote:item.quote}]}))};}
  const sources=[...row.sources];if(row.film.id===2248&&shared?.ownerWords)sources.push({id:'owner-shared-concern',text:shared.ownerWords,url:null,label:'Owner-confirmed shared concern; development example only'});
  const specification=proposals[row.film.id];if(!specification)throw new Error('No proposal for '+row.film.title);
  const themes=specification.map(([role,label,quote])=>{
   const source=sources.find(source=>normalize(source.text).includes(normalize(quote)));
   if(!source)throw new Error(row.film.title+': quotation not found: '+quote);
   return {label,role:role==='c'?'central':'supporting',evidence:[{sourceId:source.id,quote}]};});
  return {...row,sources,status:'editorial draft',themes};
 });
}
export function validateDataset(profiles,config){
 if(profiles.length!==30||new Set(profiles.map(profile=>profile.film.id)).size!==30)throw new Error('Expected 30 distinct films');
 const strata=new Map();for(const profile of profiles){strata.set(profile.stratum,(strata.get(profile.stratum)||0)+1);
  if(!profile.themes.some(theme=>theme.role==='central'))throw new Error('Missing central concern');
  for(const theme of profile.themes){if(!theme.label?.trim()||theme.label.length>100)throw new Error('Invalid theme label');
   for(const evidence of theme.evidence){const source=profile.sources.find(source=>source.id===evidence.sourceId);
    if(!source||normalize(evidence.quote).length<4||!normalize(source.text).includes(normalize(evidence.quote)))throw new Error('Unsupported quotation');}}
 }
 if(strata.size!==5||[...strata.values()].some(count=>count!==6))throw new Error('Unbalanced sample');
 if(profiles.filter(profile=>profile.split==='development').length!==20||profiles.filter(profile=>profile.split==='held-out').length!==10)throw new Error('Invalid split');
 const byId=new Map(profiles.map(profile=>[profile.film.id,profile]));
 for(const [split,pairs] of [['development',config.development],['heldOut',config.heldOut]])for(const pair of pairs){
  if(!byId.has(pair.a)||!byId.has(pair.b)||pair.a===pair.b)throw new Error('Invalid comparison');
  if(split==='development'&&[pair.a,pair.b].some(id=>byId.get(id).split!=='development'))throw new Error('Held-out leakage');
  if(split==='heldOut'&&[pair.a,pair.b].every(id=>byId.get(id).split!=='held-out'))throw new Error('Held-out pair has no reserved film');
 }
 return true;
}
