import {mkdir,writeFile,open,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadEnvFile} from 'node:process';
import {DatabaseSync,backup} from 'node:sqlite';
import {createTmdb,thinPlot} from './tmdb.js';
import {saveTmdb} from './tmdb-store.js';
export function selectTmdbRows(db,provider=null){
 const plots=db.prepare("SELECT name FROM sqlite_master WHERE name='movie_plots'").get()?db.prepare('SELECT movie_id,plot FROM movie_plots').all():[];
 const ids=db.prepare("SELECT name FROM sqlite_master WHERE name='movie_external_ids'").get()?db.prepare('SELECT * FROM movie_external_ids').all():[];
 const done=new Set(db.prepare("SELECT name FROM sqlite_master WHERE name='movie_subjects'").get()?db.prepare("SELECT movie_id FROM movie_subjects WHERE source='tmdb'").all().map(r=>r.movie_id):[]);
 const rows=db.prepare('SELECT DISTINCT m.*,p.provider_id FROM movies m JOIN provider_movies p ON m.id=p.movie_id WHERE (? IS NULL OR p.provider_id=?) ORDER BY m.id').all(provider,provider),unique=new Map();
 for(const row of rows){if(done.has(row.id)||unique.has(row.id))continue;row.existingPlots=plots.filter(p=>p.movie_id===row.id).map(p=>p.plot);row.bestPlot=[row.description||'',...row.existingPlots].sort((a,b)=>b.length-a.length)[0];row.verifiedImdbId=ids.find(i=>i.movie_id===row.id&&i.source==='imdb')?.external_id;row.verifiedTmdbId=ids.find(i=>i.movie_id===row.id&&i.source==='tmdb')?.external_id;unique.set(row.id,row);}
 return [...unique.values()].sort((a,b)=>Number(thinPlot(b.bestPlot))-Number(thinPlot(a.bestPlot))||a.bestPlot.length-b.bestPlot.length||a.id-b.id);
}
export async function runTmdb(options=[],root=fileURLToPath(new URL('..',import.meta.url)),provider=null){
 let limit=100,maxRequests=500,apply=false,planOnly=false,database=resolve(root,'data/movies.sqlite');
 for(let i=0;i<options.length;i++){const arg=options[i];if(arg==='--provider')provider=options[++i];else if(arg==='--limit')limit=Number(options[++i]);else if(arg==='--max-requests')maxRequests=Number(options[++i]);else if(arg==='--apply')apply=true;else if(arg==='--plan')planOnly=true;else if(arg==='--db')database=resolve(options[++i]);else if(arg==='--source'){if(options[++i]!=='tmdb')throw new Error('Expected TMDb source');}else if(arg==='--fields'){if(options[++i]!=='description,keywords')throw new Error('TMDb fields must be description,keywords');}else throw new Error('Unknown TMDb option '+arg);}
 if(!Number.isInteger(limit)||limit<1||!Number.isInteger(maxRequests)||maxRequests<1)throw new Error('Positive integer limit and max-requests required');
 if(provider==='all')provider=null;
 try{loadEnvFile(resolve(root,'.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const db=new DatabaseSync(database,{readOnly:!apply||planOnly});db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
 let lock;const directory=resolve(root,'data/tmdb'),lockPath=resolve(directory,'enrichment.lock');
 try{
  if(provider&&!db.prepare('SELECT id FROM providers WHERE id=?').get(provider))throw new Error('Unknown imported provider');
  const eligible=selectTmdbRows(db,provider),groups=Object.values(Object.groupBy(eligible,r=>r.provider_id)),selected=[];
  while(selected.length<limit&&groups.some(g=>g.length))for(const group of groups)if(group.length&&selected.length<limit)selected.push(group.shift());
  const coverage={provider:provider||'all',eligible:eligible.length,thinPlots:eligible.filter(r=>thinPlot(r.bestPlot)).length,selected:selected.length,maxRequests,credentialConfigured:!!(process.env.TMDB_READ_ACCESS_TOKEN||process.env.TMDB_API_KEY)};
  console.log(JSON.stringify(coverage));await mkdir(directory,{recursive:true});
  if(planOnly){await writeFile(resolve(directory,'plan.json'),JSON.stringify(coverage,null,2));return coverage;}
  const adapter=createTmdb(resolve(root,'data/enrichment-cache/tmdb'),{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY,maxRequests});
  try{lock=await open(lockPath,'wx');}catch{throw new Error('A TMDb enrichment is already running; refusing concurrent requests');}
  const records=[];let stopped=null,backupPath=null,appliedThrough=0;const saved={subjects:0,plots:0},startedAt=new Date().toISOString();
  async function checkpoint(){
   const batch=records.slice(appliedThrough);if(apply&&batch.some(r=>r.status==='matched')){
    if(!backupPath){backupPath=resolve(root,`data/backups/before-tmdb-${Date.now()}.sqlite`);await mkdir(resolve(root,'data/backups'),{recursive:true});await backup(db,backupPath);}
    const changes=saveTmdb(db,batch);saved.subjects+=changes.subjects;saved.plots+=changes.plots;
   }appliedThrough=records.length;
   await writeFile(resolve(directory,'progress.json'),JSON.stringify({startedAt,checkedAt:new Date().toISOString(),running:!stopped&&records.length<selected.length,selected:selected.length,checked:records.length,requests:adapter.requests,matched:records.filter(r=>r.status==='matched').length,review:records.filter(r=>r.status==='needs-review').length,errors:records.filter(r=>r.status==='error').length,...saved,backupPath,stopped},null,2));
  }
  for(const row of selected){try{const result=await adapter.lookup(row);records.push({movieId:row.id,title:row.title,provider:row.provider_id,...result});console.log(`TMDb ${records.length}/${selected.length}: ${row.title} — ${result.status}`);}catch(error){if(['REQUEST_BUDGET','AUTH'].includes(error.code)){stopped=error.message;break;}records.push({movieId:row.id,title:row.title,provider:row.provider_id,status:'error',reason:error.message});}if(records.length%100===0)await checkpoint();}
  await checkpoint();
  const report={...coverage,checkedAt:new Date().toISOString(),applied:apply,requests:adapter.requests,checked:records.length,matched:records.filter(r=>r.status==='matched').length,review:records.filter(r=>r.status==='needs-review').length,errors:records.filter(r=>r.status==='error').length,...saved,backupPath,stopped,records};
  const path=resolve(directory,`enrichment-${Date.now()}.json`);await writeFile(path,JSON.stringify(report,null,2));
  console.log(JSON.stringify({...report,records:undefined,report:path},null,2));
  if(stopped){const error=new Error(stopped+'; completed results saved in '+path);error.code='STOPPED';throw error;}
  return report;
 }finally{db.close();if(lock){await lock.close();await unlink(lockPath);}}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))try{await runTmdb(process.argv.slice(2));}catch(e){console.error(e.message);process.exitCode=1;}
