import {readFile,readdir,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {claims,names,normalize,createWikidata} from './wikidata.js';
import {createBfiFilms} from './bfi-films.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),data=resolve(root,'data');
const providerId=process.argv[2]||'bfi_classics';
if(!/^[a-z_]+$/.test(providerId))throw new Error('Invalid provider ID');
const db=new DatabaseSync(resolve(data,'movies.sqlite'),{readOnly:true});
const rows=db.prepare("SELECT m.*,p.provider_movie_id,p.watch_url FROM movies m JOIN provider_movies p ON p.movie_id=m.id WHERE p.provider_id=? AND (m.country IS NULL OR TRIM(m.country)='' OR LOWER(TRIM(m.country))='unknown') ORDER BY m.id").all(providerId);db.close();
const wiki=JSON.parse(await readFile(resolve(data,`${providerId}_enrichment_wikidata.json`),'utf8'));
const bfi=JSON.parse(await readFile(resolve(data,`${providerId}_enrichment_bfi_films.json`),'utf8'));
const entities={};
for(const filename of await readdir(resolve(data,'enrichment-cache/wikidata'))){if(!filename.endsWith('.json'))continue;
 const saved=JSON.parse(await readFile(resolve(data,'enrichment-cache/wikidata',filename),'utf8'));
 for(const [id,entity] of Object.entries(saved.data?.entities||{}))entities[id]={...entities[id],...entity,claims:{...entities[id]?.claims,...entity.claims},labels:{...entities[id]?.labels,...entity.labels},aliases:{...entities[id]?.aliases,...entity.aliases}};
}
function inspectWiki(row){
 const original=wiki.records.find(r=>r.row.id===row.id);
 const originalCandidates=original?.candidates||(original?.sourceId?[{id:original.sourceId,title:entities[original.sourceId]?.labels?.en?.value,url:original.sourceUrl}]:[]);
 const candidates=originalCandidates.map(c=>{
  const entity=entities[c.id]||{},directors=claims(entity,'P57').map(v=>({id:v.id,names:names(entities[v.id]||{})}));
  const years=[...new Set(claims(entity,'P577').filter(v=>v.precision>=9).map(v=>Number(v.time?.match(/^\+(\d{4})/)?.[1])).filter(Boolean))];
  const providerDirectors=String(row.director||'').split(/,|\s+&\s+/).map(s=>s.trim()).filter(Boolean);
  const missingDirectors=providerDirectors.filter(d=>!directors.some(x=>x.names.some(n=>normalize(n)===normalize(d))));
  return {...c,titleAliases:names(entity),instanceOf:claims(entity,'P31').map(v=>v.id),years,directors,countries:claims(entity,'P495').map(v=>({id:v.id,label:entities[v.id]?.labels?.en?.value||null})),
   titleMatches:names(entity).some(n=>normalize(n)===normalize(row.title)),yearMatches:years.includes(row.year),missingDirectors};
 });
 return {originalReason:original?.reason||null,candidates};
}
function termsFor(title){
 const clean=title.replace(/\s+/g,' ').trim(),base=clean.replace(/\s+volume\s+\d+$/i,'');
 return [...new Set([clean,base,clean.replace(/\s*\[[^\]]+\]/g,'').trim(),/\[([^\]]+)\]/.exec(clean)?.[1],clean.replace(/\s*&\s*/g,' and ')])].filter(Boolean);
}
function diagnose(row,wikidata,bfiOriginal,expanded){
 const faults=[],actions=[];
 if(!row.year){faults.push('Provider release year is missing');actions.push('Verify the year against a reviewed film identity');}
 if(!row.director){faults.push('Provider director is missing');actions.push('Verify director before automatic enrichment');}
 if(/Ã|Â/.test(row.director||'')){faults.push('Provider director contains corrupted character encoding');actions.push('Repair character encoding and rerun matching');}
 if(/\s{2,}/.test(row.title)){faults.push('Provider title has repeated spaces; the BFI text search used those literal spaces');actions.push('Collapse whitespace before source discovery');}
 if(/\bvolume\s+\d+$/i.test(row.title)){faults.push('Provider entry is a numbered TV compilation volume; the search used the volume title');actions.push('Review series/volume identity; do not silently substitute the series record');}
 const relevant=wikidata.candidates.filter(c=>c.titleMatches&&(c.years.includes(row.year)||c.directors.some(d=>d.names.some(n=>String(row.director||'').split(',').some(v=>normalize(v)===normalize(n))))));
 if(!wikidata.candidates.length)faults.push('Wikidata title search returned no candidates');
 else if(!relevant.length)faults.push('Wikidata search candidates did not establish the requested film identity');
 for(const c of relevant){
  if(!c.titleMatches)faults.push(`Wikidata ${c.id}: title/alias did not match`);
  if(!c.yearMatches)faults.push(`Wikidata ${c.id}: provider year ${row.year??'unknown'} versus source years ${c.years.join(', ')||'missing'}`);
  if(c.missingDirectors.length)faults.push(`Wikidata ${c.id}: director check failed for ${c.missingDirectors.join(', ')}; reference directors: ${c.directors.map(d=>d.names[0]||d.id).join(', ')||'missing'}`);
  if(!c.countries.length)faults.push(`Wikidata ${c.id}: no country-of-origin claim`);
 }
 for(const c of wikidata.candidates.filter(c=>c.titleMatches&&c.instanceOf.some(id=>['Q11424','Q24862','Q202866','Q24869','Q506240'].includes(id))&&!relevant.includes(c))){
  const absent=[!c.years.length?'release year':null,!c.directors.length?'director':null,!c.countries.length?'country of origin':null].filter(Boolean);
  if(absent.length)faults.push(`Exact-title Wikidata film candidate ${c.id} is missing: ${absent.join(', ')}; its identity cannot be established from the required fields`);
 }
 const previous=bfiOriginal?.candidates||[];
 if(previous.length){for(const c of previous){
  if(row.year&&c.year&&Math.abs(row.year-c.year)>1)faults.push(`BFI ${c.id}: provider year ${row.year} versus source year ${c.year}`);
  const expected=String(row.director||'').split(/,|\s+and\s+|\s+&\s+/).map(normalize).filter(Boolean),actual=String(c.director||'').split(/,|\s+and\s+|\s+&\s+/).map(normalize);
  if(expected.some(d=>!actual.includes(d)))faults.push(`BFI ${c.id}: provider director "${row.director}" versus source director "${c.director||'missing'}"`);
 }}else faults.push('Original BFI search produced no candidate surviving its exact-title discovery filter');
 if(expanded.error)faults.push('Expanded BFI search error: '+expanded.error);
 else if(expanded.candidates.length){
  for(const c of expanded.candidates){
   const direct=String(row.director||'').split(/,|\s+and\s+|\s+&\s+/).filter(Boolean).every(d=>String(c.director||'').split(/,|\s+and\s+|\s+&\s+/).some(n=>normalize(n)===normalize(d)));
   faults.push(`Expanded BFI candidate: "${c.title}" (${c.year??'unknown'}), director ${c.director||'missing'}, country ${c.country||'missing'}; ${direct?'director agrees':'director needs review'}`);
  }
  actions.push('Review the saved BFI candidates and compare title/year/director before accepting a country');
 }else if(!expanded.error)faults.push('Expanded BFI title variants also produced no exact title/variant record; this does not establish absence from BFI');
 if(!expanded.error){
  faults.push('BFI discovery checks: '+expanded.queries.map(q=>`"${q.term}" returned ${q.count} index entries`).join('; '));
  if(expanded.indexCandidates?.length&&!expanded.candidates.length)faults.push('BFI returned differently named records excluded by title verification: '+expanded.indexCandidates.slice(0,10).map(c=>c.title).join('; '));
 }
 if(!actions.length)actions.push('Review candidate differences or use another authoritative film record; keep country unknown meanwhile');
 return {faults:[...new Set(faults)],actions:[...new Set(actions)]};
}
const adapter=createBfiFilms(resolve(data,'enrichment-cache/bfi_films')),audits=[];
const expandedWiki=await createWikidata(resolve(data,'enrichment-cache/wikidata')).inspectFilms(rows,(done,total)=>{if(done%10===0||done===total)console.log(`Film-focused Wikidata audit: ${done}/${total}`);});
for(const row of rows){
 const wikidata=inspectWiki(row),original=bfi.records.find(r=>r.row.id===row.id);let expanded;
 try{expanded=await adapter.inspect(row,termsFor(row.title));}catch(error){expanded={error:error.message,queries:[],candidates:[]};}
 const diagnosis=diagnose(row,wikidata,original,expanded),newWiki=expandedWiki.find(r=>r.movieId===row.id);
 if(newWiki?.error)diagnosis.faults.push('Film-focused Wikidata search error: '+newWiki.error);
 if(newWiki&&!newWiki.error)diagnosis.faults.push(`Film-focused Wikidata query returned ${newWiki.totalHits??'an unknown number of'} hits; inspected ${newWiki.candidates.length} candidates${newWiki.totalHits>newWiki.candidates.length?' (result cap reached; this search is not exhaustive)':''}`);
 const originalIds=new Set(wikidata.candidates.map(c=>c.id));
 const newRelevant=(newWiki?.candidates||[]).filter(c=>{
  const normalizedTitle=normalize(row.title.replace(/\s+volume\s+\d+$/i,''));
  return c.names.some(n=>normalize(n)===normalizedTitle)&&c.directors.some(d=>d.names.some(n=>String(row.director||'').split(',').some(v=>normalize(v)===normalize(n))));
 });
 for(const c of newRelevant){
  if(!originalIds.has(c.id))diagnosis.faults.push(`Film-focused search found ${c.id}, which was absent from the original top-ten title search`);
  if(row.year&&!c.years.includes(row.year))diagnosis.faults.push(`Expanded Wikidata ${c.id}: provider year ${row.year} versus source years ${c.years.join(', ')||'missing'}`);
  const unmatched=String(row.director||'').split(',').map(d=>d.trim()).filter(d=>d&&!c.directors.some(x=>x.names.some(n=>normalize(n)===normalize(d))));
  if(unmatched.length)diagnosis.faults.push(`Expanded Wikidata ${c.id}: director check still fails for ${unmatched.join(', ')}`);
  if(!c.countries.length)diagnosis.faults.push(`Expanded Wikidata ${c.id}: country-of-origin claim is missing`);
  else if(!unmatched.length&&row.year&&c.years.includes(row.year))diagnosis.actions.unshift(`Review ${c.id}: film-focused discovery now supplies a title/year/director match with country data`);
 }
 const successfulNewCandidate=newRelevant.some(c=>!originalIds.has(c.id)&&row.year&&c.years.includes(row.year)&&c.countries.length&&String(row.director||'').split(',').every(d=>c.directors.some(x=>x.names.some(n=>normalize(n)===normalize(d)))));
 const exact=wikidata.candidates.filter(c=>c.titleMatches);
 let category='Candidate identity not verified';
 if(/\bvolume\s+\d+$/i.test(row.title))category='TV compilation volume';
 else if(!row.year||!row.director)category='Missing provider year/director';
 else if(/Ã|Â/.test(row.director||''))category='Corrupted director encoding';
 else if(/\s{2,}/.test(row.title))category='Repeated spaces in search title';
 else if(row.title.includes('[')&&expanded.candidates.length)category='Bracketed alternate title';
 else if(row.director==='Derek Jarmian'&&expanded.candidates.some(c=>c.director==='Derek Jarman'))category='Director spelling differs from verified record';
 else if(successfulNewCandidate)category='Original top-ten search missed a verifiable candidate';
 else if(exact.some(c=>c.directors.length&&!c.missingDirectors.length&&c.years.length&&!c.yearMatches)||newRelevant.some(c=>c.years.length&&!c.years.includes(row.year)&&String(row.director||'').split(',').every(d=>c.directors.some(x=>x.names.some(n=>normalize(n)===normalize(d)))))||expanded.candidates.some(c=>c.year&&row.year&&Math.abs(c.year-row.year)>1&&String(row.director||'').split(',').every(d=>String(c.director||'').split(',').some(n=>normalize(n)===normalize(d)))))category='Release-year disagreement';
 else if(exact.some(c=>c.yearMatches&&c.directors.length&&c.missingDirectors.length))category='Director credit/name disagreement';
 else if(exact.some(c=>(!c.directors.length||!c.years.length||!c.countries.length)&&(c.instanceOf.some(id=>['Q11424','Q24862','Q202866','Q24869','Q506240'].includes(id))||c.directors.some(d=>d.names.some(n=>String(row.director||'').split(',').some(v=>normalize(v)===normalize(n)))))))category='Reference metadata incomplete';
 else if(!newRelevant.length&&!expanded.candidates.length&&newWiki.totalHits>newWiki.candidates.length)category='Broad search reached candidate limit';
 else if(!newRelevant.length&&!expanded.candidates.length)category='No verified candidate found by current searches';
 audits.push({movieId:row.id,title:row.title,year:row.year,director:row.director,category,providerMovieId:row.provider_movie_id,providerUrl:row.watch_url,wikidata,expandedWikidata:newWiki,bfiOriginal:original,expandedBfi:expanded,...diagnosis});
 console.log(`Audited ${audits.length}/${rows.length}: ${row.title}`);
}
const categories={};for(const audit of audits)categories[audit.category]=(categories[audit.category]||0)+1;
const report={providerId,checkedAt:new Date().toISOString(),total:audits.length,databaseChanged:false,categories,records:audits};
await mkdir(data,{recursive:true});const stem=resolve(data,`${providerId}_unresolved_audit`);
await writeFile(stem+'.json',JSON.stringify(report,null,2)+'\n');
const q=value=>'"'+String(value??'').replaceAll('"','""')+'"';
await writeFile(stem+'.csv',['Title,Year,Director,Primary category,Why unresolved,Next action,Provider URL,Source URLs',...audits.map(r=>[r.title,r.year,r.director,r.category,r.faults.join(' | '),r.actions.join(' | '),r.providerUrl,[...r.wikidata.candidates.map(c=>c.url),...r.expandedWikidata.candidates.map(c=>c.url),...r.expandedBfi.candidates.map(c=>c.url)].join(' | ')].map(q).join(','))].join('\r\n')+'\r\n');
const md=['# Unresolved BFI country audit','',`Reviewed ${audits.length} entries. No database values were changed.`,`Checked: ${report.checkedAt}`,'','## Primary categories','',...Object.entries(categories).map(([category,count])=>`- ${category}: ${count}`),'','Categories identify the first actionable issue; entries may have additional independent blockers. No search result is not proof that a film is absent from a source.',''];
for(const r of audits){md.push(`## ${r.title} (${r.year??'year unknown'})`,'',`Primary category: ${r.category}. Provider director: ${r.director||'not supplied'}. [Provider listing](${r.providerUrl})`,'',...r.faults.map(f=>'- '+f),'','Next: '+r.actions.join('; '),'');for(const c of r.wikidata.candidates.filter(c=>c.titleMatches&&(c.years.length||c.directors.length||c.instanceOf.includes('Q11424'))))md.push(`- [Wikidata ${c.id}](${c.url})`);for(const c of r.expandedWikidata.candidates.filter(c=>c.names.some(n=>normalize(n)===normalize(r.title.replace(/\s+volume\s+\d+$/i,'')))))md.push(`- [Expanded Wikidata ${c.id}](${c.url})`);for(const c of r.expandedBfi.candidates)md.push(`- [BFI: ${c.title}](${c.url})`);md.push(`- [Reproduce film-focused Wikidata search](https://www.wikidata.org/w/index.php?search=${encodeURIComponent(r.expandedWikidata.query)})`,'');}
await writeFile(stem+'.md',md.join('\n'));console.log(`Saved ${audits.length} audited entries: ${stem}.{json,csv,md}`);
