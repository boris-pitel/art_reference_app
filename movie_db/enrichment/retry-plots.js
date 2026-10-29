import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {loadEnvFile} from 'node:process';
import {DatabaseSync,backup} from 'node:sqlite';
import {createOmdb,inspectPlot,savePlots} from './omdb.js';
import {parseHtml,text} from '../providers/dafilms/html.js';
import {directorKey} from '../public/catalogue.js';
const root=fileURLToPath(new URL('..',import.meta.url));
export function candidateTitles(row,review={}){
 const title=row.title,brackets=/^(.*?)\s*\[([^\]]+)\]\s*$/.exec(title);
 return [...new Set([title,...(row.alternateTitles??[]),...(review.aliases??[]),...(brackets?[brackets[1].trim(),brackets[2].trim()]:[])].filter(Boolean))].slice(0,8);
}
export function originalTitles(record){
 const facts=record.rawSource?.facts??{},content=record.rawSource?.content??{};
 return [...new Set([facts['Original Title'],facts['Original title'],record.originalTitle,record.original_title,content.originalTitle,content.original_title].flat().filter(v=>typeof v==='string'&&v.trim()))];
}
export function verifyOfficialText(row,review,html){
 if(review.expectedTitle!==row.title||review.expectedYear!==row.year||review.provider!==row.provider_id||!review.expectedDirector||directorKey(review.expectedDirector)!==directorKey(row.director))return false;
 const content=directorKey(text(parseHtml(html)));
 return review.official.terms.length>=3&&review.official.terms.every(term=>content.includes(directorKey(term)));
}
export async function retryOne(row,adapter,review={},official=null){
 const attempts=[],matches=new Map(),identities=new Map();const titles=candidateTitles(row,review);
 const checked={...row,alternateTitles:titles};
 async function inspect(result,request){
  const judged=inspectPlot(checked,result.data,review);const item={row,...judged,checkedAt:result.checkedAt};
  attempts.push({request,status:judged.status,reason:judged.reason??null,returnedTitle:result.data.Title,returnedYear:result.data.Year,returnedDirector:result.data.Director,imdbId:result.data.imdbID});
  if(judged.identityVerified)identities.set(judged.imdbId,item);
  if(judged.status==='matched')matches.set(judged.imdbId,item);
 }
 // A previously verified ID is preferred over title rediscovery, but metadata is still checked.
 if(row.verifiedImdbId||review.lookupImdbId)await inspect(await adapter.lookup(row,{imdbId:row.verifiedImdbId??review.lookupImdbId}),'IMDb ID');
 for(const title of titles){if(matches.size)break;await inspect(await adapter.lookup(row,{title}),`title/year: ${title}`);}
 // Search returns multiple candidates; inspect bounded, same-year/type, exact-alias candidates.
 if(!matches.size){
  const seen=new Set([...identities.keys()]);let remaining=5;
  for(const title of titles.slice(0,3)){if(matches.size||remaining<=0)break;
   const result=await adapter.search(title);
   const candidates=(result.data.Search??[]).filter(c=>/^tt\d{7,10}$/.test(c.imdbID??'')&&titles.some(t=>directorKey(t)===directorKey(c.Title))&&[row.year,...(review.yearEvidence?review.acceptedYears??[]:[])].includes(Number(String(c.Year).slice(0,4)))&&c.Type===(row.content_type==='series'?'series':'movie'));
   for(const candidate of candidates){if(seen.has(candidate.imdbID)||remaining--<=0)continue;seen.add(candidate.imdbID);await inspect(await adapter.lookup(row,{imdbId:candidate.imdbID}),`candidate ID: ${candidate.imdbID}`);}
  }
 }
 // A documented year difference permits an additional request, never an unreviewed ±1 match.
 if(!matches.size&&review.yearEvidence)for(const year of review.acceptedYears??[])for(const title of titles){if(matches.size)break;await inspect(await adapter.lookup({...row,year},{title}),`reviewed year ${year}: ${title}`);}
 if(matches.size===1&&identities.size<=1)return {...matches.values().next().value,attempts};
 if(matches.size>1||identities.size>1)return {row,status:'needs-review',reason:'Multiple verified identities; manual review required',attempts,checkedAt:new Date().toISOString()};
 const identity=identities.values().next().value;
 if(official&&official.summary.trim().length>(row.description??'').trim().length)return {row,status:'matched',source:'reviewed_source',sourceUrl:official.url,plot:official.summary.trim(),imdbId:identity?.imdbId??null,identityVerified:!!identity,
  evidence:{...identity?.evidence,officialSourceVerified:true,method:'Reviewed paraphrase with title, date and filmmaker evidence on an official source',sourceTerms:official.terms,sourceUrl:official.url},attempts,checkedAt:official.checkedAt};
 return {...(identity??{row,status:'needs-review',checkedAt:new Date().toISOString()}),reason:identity?.reason??'No verified improvement after aliases, candidate search and official-source review',attempts};
}
export async function officialPage(row,review){
 if(!review.official)return null;
 const url=new URL(review.official.url);if(url.protocol!=='https:')throw new Error('Official source must use HTTPS');
 const folder=resolve(root,'data/enrichment-cache/official-plots');await mkdir(folder,{recursive:true});
 const path=resolve(folder,createHash('sha256').update(url.href).digest('hex')+'.json');let page;
 try{page=JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;const response=await fetch(url,{signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error(`Official source HTTP ${response.status}`);page={url:url.href,html:await response.text(),checkedAt:new Date().toISOString()};await writeFile(path,JSON.stringify(page));}
 if(!verifyOfficialText(row,review,page.html))throw new Error('Official page did not confirm reviewed identity evidence');
 return {...review.official,checkedAt:page.checkedAt};
}
async function run(){
 try{loadEnvFile(resolve(root,'.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const args=process.argv.slice(2),apply=args.includes('--apply');let reportPath=resolve(root,'data/omdb/unresolved-audit.json');
 for(let i=0;i<args.length;i++){if(args[i]==='--apply')continue;if(args[i]==='--report')reportPath=resolve(args[++i]);else throw new Error('Usage: node enrichment/retry-plots.js [--report PATH] [--apply]');}
 const input=JSON.parse(await readFile(reportPath,'utf8')),rules=JSON.parse(await readFile(resolve(root,'enrichment/reviewed-plot-matches.json'),'utf8'));
 const ids=[...new Set(input.records.filter(r=>!r.status||r.status==='needs-review').map(r=>r.movieId??r.row?.id))];if(!ids.length||ids.some(id=>!Number.isSafeInteger(id))||ids.length>100)throw new Error('Select 1–100 valid movie IDs in a review report');
 const db=new DatabaseSync(resolve(root,'data/movies.sqlite'));db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
 try{
  const adapter=createOmdb(resolve(root,'data/enrichment-cache/omdb'),process.env.OMDB_API_KEY),results=[];
  for(const id of ids){const row=db.prepare('SELECT m.*,p.provider_id,p.provider_movie_id FROM movies m JOIN provider_movies p ON p.movie_id=m.id WHERE m.id=?').get(id);if(!row)throw new Error('Selected title no longer exists');
   if(db.prepare("SELECT name FROM sqlite_master WHERE name='movie_external_ids'").get())row.verifiedImdbId=db.prepare("SELECT external_id FROM movie_external_ids WHERE movie_id=? AND source='imdb'").get(id)?.external_id;
   // Reuse original titles from canonical provider exports, where present.
   try{const raw=JSON.parse(await readFile(resolve(root,`data/${row.provider_id}_movies.json`),'utf8'));const record=(raw.records??(Array.isArray(raw)?raw:[])).find(r=>String(r.providerMovieId)===row.provider_movie_id);if(record)row.alternateTitles=originalTitles(record);}catch(e){if(e.code!=='ENOENT')throw e;}
   const rule=rules.find(r=>r.provider===row.provider_id&&r.expectedTitle===row.title&&r.expectedYear===row.year&&(!r.expectedDirector||directorKey(r.expectedDirector)===directorKey(row.director)))??{};
   let official=null,officialError=null;try{official=await officialPage(row,rule);}catch(e){officialError=e.message;}
   const review={...rule};if(review.yearEvidence&&!official&&!review.yearReviewedAt){delete review.yearEvidence;delete review.acceptedYears;}
   const result=await retryOne(row,adapter,review,official);if(officialError)result.officialError=officialError;results.push(result);console.log(`${results.length}/${ids.length} ${row.title}: ${result.status}${result.reason?' — '+result.reason:''}`);
  }
  const backupPath=apply?resolve(root,`data/movies.before-plot-retry-${Date.now()}.sqlite`):null;if(backupPath)await backup(db,backupPath);
  const added=apply?savePlots(db,results):0;
  const report={checkedAt:new Date().toISOString(),applied:apply,selected:ids.length,added,verifiedIdentities:results.filter(r=>r.identityVerified).length,backupPath,records:results};
  const output=resolve(root,`data/omdb/retry-${Date.now()}.json`);await writeFile(output,JSON.stringify(report,null,2));console.log(JSON.stringify({selected:ids.length,added,matched:results.filter(r=>r.status==='matched').length,verifiedIdentities:report.verifiedIdentities,backupPath,report:output},null,2));
 }finally{db.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))try{await run();}catch(error){console.error(error.message);process.exitCode=1;}
