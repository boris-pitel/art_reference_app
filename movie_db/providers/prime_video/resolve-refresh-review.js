import {readFile,writeFile,rename,mkdir,open,unlink} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {backup} from 'node:sqlite';
import {openDatabase,importMovies} from '../../core/database.js';
import {saveTmdb} from '../../enrichment/tmdb-store.js';
import {provider} from './parse.js';
const apply=process.argv.includes('--apply');
const scan=JSON.parse(await readFile('data/prime_video_id_refresh_status.json','utf8'));
const folder=dirname(scan.snapshot),journalPath=join(folder,'import.json');
const journal=JSON.parse(await readFile(journalPath,'utf8'));
const evidence=JSON.parse(await readFile('output/prime-review-evidence.json','utf8'));
const links=new Map([
 ['movie:511',[125,'Same verified TMDb identity on two existing records; attach to oldest record without merging records.']],
 ['movie:46908',[44,'Same verified TMDb identity on two existing records; attach to oldest record without merging records.']],
 ['movie:1043361',[4266,'Same verified TMDb identity on two existing records; attach to oldest record without merging records.']],
 ['movie:157229',[2077,'Same title, year, Hong Kong production, 96-minute runtime and youth-romance plot; Patrick Tam name variant.']],
 ['movie:184149',[141286,'Same title, year, director, runtime, country and plot.']],
 ['movie:362140',[141366,'Same title, year, director, runtime, country and plot.']],
 ['movie:1037085',[143198,'Same title, year, director, runtime, cast and plot.']],
 ['movie:1479333',[8547,'Same director, country, 95-minute runtime and distinctive disappearing-aristocrat plot; next-year release difference.']],
 ['tv:247614',[11718,'Same year, country and distinctive curfew/detective Pamela Green plot.']],
 ['tv:284146',[11720,'Same year, Finland production and distinctive icebreaker/Sanna Tanner rescue plot.']],
 ['tv:131672',[11942,'French metadata confirms police officer and investigating judge pairing; same French crime series, next-year release difference.']],
 ['movie:314821',[63597,'Identical distinctive animated Musketeers synopsis and same year; probable duplicate TMDb source records. Preserve existing identity.']],
 ['movie:1820448',[78336,'Identical named characters, desert burial, shepherd rescue, 80000/100000-yuan bargain and truck breakdown; runtime 29 versus 30 minutes, next-year date. Preserve existing identity.']]
]);
const holds=new Map([
 ['tv:341702','Probable duplicate Beast Machines record, but new source lists one season versus two; no cast or IMDb identity to confirm offer scope.'],
 ['tv:248568','No plot, cast, director or external identity on incoming Sabor a ti record; dates differ.'],
 ['tv:342122','Same Lanterns synopsis, but incoming IMDb ID tt2654599 conflicts with existing tt26545992. Source correction needed.']
]);
const distinctExceptions=new Map([
 ['movie:1814133','Incoming synopsis explicitly identifies a 67-minute feature edit of the 212-minute serial; retain as separate edition.'],
 ['movie:678492','Mexican Lovecraft mystery versus Kazakh hockey documentary; different country, language and plot.'],
 ['movie:1096826','Italian thriller about Lisa, a film runner accused of murder, versus crime drama about siblings Ayomide and Nifemi.'],
 ['tv:130701','French/Argentine production directed by Bernard Flament versus British Richard Hammond competition; separate national editions.'],
 ['tv:340382','Incoming cast Martin Soneby and Cecilia Forss differs from American Zero Kazama-hosted series; separate national editions.'],
 ['tv:66133','American Tankard-family reality series versus Swedish family-inheritance drama; different country and plot.'],
 ['tv:155743','Japanese workplace love triangle versus Malaysian rape-allegation thriller; different country and plot.']
]);
const norm=s=>(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const decisions=evidence.map(e=>{
 if(holds.has(e.source))return {id:e.source,title:e.row.title,action:'hold',reason:holds.get(e.source)};
 if(links.has(e.source)){const [movieId,reason]=links.get(e.source);return {id:e.source,title:e.row.title,action:'link',movieId,reason};}
 const directors=(e.row.director||'').split(';').map(norm).filter(Boolean);
 const clearlyDifferent=directors.length&&e.candidates.every(c=>{const old=(c.movie.director||'').split(';').map(norm).filter(Boolean);return old.length&&old.every(d=>!directors.includes(d));});
 const reason=distinctExceptions.get(e.source)||(clearlyDifferent?'Same-title collision: different credited directors; reviewed country/runtime/plot evidence confirms a separate work.':null);
 if(!reason)throw Error('Missing reviewed decision for '+e.source);
 return {id:e.source,title:e.row.title,action:'insert',reason};
});
const report={runId:scan.runId,apply,decisions,counts:Object.fromEntries(['insert','link','hold'].map(action=>[action,decisions.filter(d=>d.action===action).length]))};
await writeFile('output/prime-review-resolution.json',JSON.stringify(report,null,2));
if(!apply){console.log(JSON.stringify(report.counts));process.exit(0);}
let lock,db;
const save=async(path,value)=>{await writeFile(path+'.tmp',JSON.stringify(value,null,2));await rename(path+'.tmp',path);};
try{
 lock=await open('data/prime_video.lock','wx');await lock.writeFile(JSON.stringify({pid:process.pid,task:'resolve-review'}));
 db=openDatabase(resolve('data/movies.sqlite'));
 await mkdir('data/backups',{recursive:true});report.backupPath=resolve('data/backups/before-prime-review-'+Date.now()+'.sqlite');await backup(db,report.backupPath);
 const pending=decisions.filter(d=>d.action!=='hold');
 for(const d of pending){
  const e=evidence.find(e=>e.source===d.id);
  if(d.movieId&&!e.candidates.some(c=>c.movie.id===d.movieId))throw Error('Unexpected link target');
  const identities=d.movieId?db.prepare("SELECT external_id FROM movie_external_ids WHERE movie_id=? AND source='tmdb'").all(d.movieId):[];
  d.preserveIdentity=identities.some(i=>i.external_id!==d.id);
 }
 const targets=new Map(pending.map(d=>[d.id,d.movieId]));
 report.importResult=importMovies(db,provider,pending.map(d=>evidence.find(e=>e.source===d.id).row),{preserveMovieMetadata:true,resolveMovieId:r=>targets.get(r.providerMovieId)});
 const listing=db.prepare("SELECT movie_id FROM provider_movies WHERE provider_id='prime_video' AND provider_movie_id=?");
 saveTmdb(db,pending.filter(d=>!d.preserveIdentity).map(d=>{const row=evidence.find(e=>e.source===d.id).row;return {movieId:listing.get(d.id).movie_id,status:'matched',sourceId:d.id,sourceUrl:row.sourceUrl,checkedAt:row.checkedAt,plot:null,keywords:row.rawSource.keywords,evidence:row.rawSource.evidence};}));
 for(const d of pending){const result=journal.results.find(r=>r.id===d.id);result.state=d.action==='insert'?'new-film-imported':'linked-existing-film';result.movieId=listing.get(d.id).movie_id;result.resolution={reason:d.reason,preserveExistingIdentity:d.preserveIdentity,checkedAt:new Date().toISOString()};}
 for(const d of decisions.filter(d=>d.action==='hold'))journal.results.find(r=>r.id===d.id).reviewReason=d.reason;
 await save(journalPath,journal);
 const statusPath='data/prime_video_refresh_import_status.json',status=JSON.parse(await readFile(statusPath,'utf8'));status.counts={};for(const r of journal.results)status.counts[r.state]=(status.counts[r.state]||0)+1;status.reviewedAt=new Date().toISOString();await save(statusPath,status);
 report.finishedAt=new Date().toISOString();await save('output/prime-review-resolution.json',report);
 // Verify every decision reached the intended existing or newly inserted record.
 for(const d of pending){const actual=listing.get(d.id);if(!actual||(d.movieId&&actual.movie_id!==d.movieId))throw Error('Post-import verification failed: '+d.id);}
 console.log(JSON.stringify({counts:report.counts,importResult:report.importResult,verified:pending.length,remaining:decisions.filter(d=>d.action==='hold').map(d=>d.title)}));
}finally{db?.close();if(lock){await lock.close();await unlink('data/prime_video.lock');}}
