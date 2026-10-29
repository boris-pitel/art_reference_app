// Resumable, request-budgeted enrichment. Never holds a DB transaction during network work.
import {readFile,writeFile,rename,mkdir,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {loadEnvFile} from 'node:process';
import {DatabaseSync,backup} from 'node:sqlite';
import {createOmdb,savePlots} from './omdb.js';
import {retryOne,originalTitles,officialPage} from './retry-plots.js';
import {directorNames,directorKey} from '../public/catalogue.js';
const root=fileURLToPath(new URL('..',import.meta.url));
export const fingerprint=row=>createHash('sha256').update(JSON.stringify(['plot-pipeline-v2',row.id,row.title,row.year,row.director,row.content_type,row.description])).digest('hex');
export function selectBatch(rows,done,limit){
 const groups=Object.values(Object.groupBy(rows.filter(r=>!done[fingerprint(r)]),r=>r.provider_id));const result=[];
 while(result.length<limit&&groups.some(g=>g.length))for(const group of groups)if(group.length&&result.length<limit)result.push(group.shift());return result;
}
async function run(){
 try{loadEnvFile(resolve(root,'.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
 let limit=500,maxRequests=500,apply=false;const args=process.argv.slice(2);
 for(let i=0;i<args.length;i++){if(args[i]==='--apply')apply=true;else if(args[i]==='--limit')limit=Number(args[++i]);else if(args[i]==='--requests')maxRequests=Number(args[++i]);else throw new Error('Usage: node enrichment/bulk-plots.js [--apply] [--limit 500] [--requests 500]');}
 if(!Number.isInteger(limit)||limit<1||limit>1000||!Number.isInteger(maxRequests)||maxRequests<1||maxRequests>800)throw new Error('Limit must be 1–1000 and requests 1–800');
 const folder=resolve(root,'data/omdb');await mkdir(folder,{recursive:true});
 const checkpoint=resolve(folder,'bulk-progress.json');let progress={completed:{}};
 try{progress=JSON.parse(await readFile(checkpoint,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const db=new DatabaseSync(resolve(root,'data/movies.sqlite'));db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
 try{
  const rows=db.prepare("SELECT m.*,p.provider_id,p.provider_movie_id FROM movies m JOIN provider_movies p ON p.movie_id=m.id WHERE NOT EXISTS(SELECT 1 FROM movie_plots x WHERE x.movie_id=m.id) ORDER BY LENGTH(COALESCE(m.description,'')),m.id").all()
   .filter(r=>r.year&&directorNames(r.director).length&&(r.description??'').trim().length<180);
  // Reuse the reviewed retry work rather than spending this batch on the same unresolved titles.
  const done={...progress.completed};for(const file of (await readdir(folder)).filter(f=>f.startsWith('retry-')&&/^retry-\d+\.json$/.test(f))){const report=JSON.parse(await readFile(resolve(folder,file),'utf8'));if(report.applied)for(const result of report.records)done[fingerprint(result.row)]={status:result.status};}
  const selected=selectBatch(rows,done,limit),rules=JSON.parse(await readFile(resolve(root,'enrichment/reviewed-plot-matches.json'),'utf8'));
  const adapter=createOmdb(resolve(root,'data/enrichment-cache/omdb'),process.env.OMDB_API_KEY,fetch,{maxRequests});
  const runId=Date.now(),reportPath=resolve(folder,`bulk-${runId}.json`),backupPath=apply&&selected.length?resolve(root,`data/movies.before-bulk-plots-${runId}.sqlite`):null;
  if(backupPath)await backup(db,backupPath);
  const report={startedAt:new Date().toISOString(),status:'running',applied:apply,eligible:rows.length,selected:selected.length,maxRequests,requests:0,checked:0,added:0,backupPath,records:[],reportPath};
  async function persist(){report.requests=adapter.requests;report.allowance=adapter.allowance;report.updatedAt=new Date().toISOString();await writeFile(reportPath+'.tmp',JSON.stringify(report,null,2));await rename(reportPath+'.tmp',reportPath);if(apply){await writeFile(checkpoint+'.tmp',JSON.stringify(progress,null,2));await rename(checkpoint+'.tmp',checkpoint);}}
  await persist();const snapshots=new Map();
  for(const row of selected){try{
   const identity=db.prepare("SELECT external_id,evidence_json FROM movie_external_ids WHERE movie_id=? AND source='imdb'").get(row.id);if(identity){row.verifiedImdbId=identity.external_id;row.verifiedIdentityEvidence=JSON.parse(identity.evidence_json);}
   if(!snapshots.has(row.provider_id)){
    let records=[];try{const raw=JSON.parse(await readFile(resolve(root,`data/${row.provider_id}_movies.json`),'utf8'));records=raw.records??(Array.isArray(raw)?raw:[]);}catch(e){if(e.code!=='ENOENT')throw e;}
    snapshots.set(row.provider_id,new Map(records.filter(r=>r.providerMovieId!=null).map(r=>[String(r.providerMovieId),r])));
   }
   const record=snapshots.get(row.provider_id).get(row.provider_movie_id);if(record)row.alternateTitles=originalTitles(record);
   const rule=rules.find(r=>r.provider===row.provider_id&&r.expectedTitle===row.title&&r.expectedYear===row.year&&directorKey(r.expectedDirector)===directorKey(row.director))??{};
   let official=null,officialError=null;try{official=await officialPage(row,rule);}catch(e){officialError=e.message;}
   const review={...rule};if(review.yearEvidence&&!official&&!review.yearReviewedAt){delete review.yearEvidence;delete review.acceptedYears;}
   const result=await retryOne(row,adapter,review,official);if(officialError)result.officialError=officialError;
   if(apply)report.added+=savePlots(db,[result]);report.records.push(result);report.checked++;
   if(apply)progress.completed[fingerprint(row)]={status:result.status,checkedAt:new Date().toISOString(),report:reportPath};
   await persist();if(report.checked%10===0)console.log(JSON.stringify({checked:report.checked,added:report.added,requests:adapter.requests,lastTitle:row.title}));
  }catch(error){report.status=error.code==='REQUEST_BUDGET'?'request-budget-reached':error.code==='DAILY_BUDGET'?'daily-budget-reached':'stopped';report.reason=error.message;report.pendingMovieId=row.id;await persist();break;}}
  if(report.status==='running')report.status='complete';report.finishedAt=new Date().toISOString();report.remainingUnattempted=rows.filter(r=>!done[fingerprint(r)]&&!progress.completed[fingerprint(r)]).length;await persist();
  console.log(JSON.stringify({status:report.status,checked:report.checked,added:report.added,requests:report.requests,allowance:report.allowance,remainingUnattempted:report.remainingUnattempted,backupPath,reportPath},null,2));
 }finally{db.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))try{await run();}catch(error){console.error(error.message);process.exitCode=1;}
