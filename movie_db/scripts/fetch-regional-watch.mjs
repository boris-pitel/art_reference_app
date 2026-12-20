// Fetches the ways to watch each catalogued film in the countries kept by core/regional-access.js, from TMDB
// (data from JustWatch). One request per film returns every country.
// Results collect in data/regional-watch-staging.sqlite (resumable: films checked within --max-age-days are skipped)
// and are copied into the catalogue once, at the end. Every write to the catalogue makes the site rebuild its
// in-memory copy, which slows searches for several seconds, so the catalogue must not be written film by film.
// Run on the server that holds the live database:
//   node scripts/fetch-regional-watch.mjs [--max-age-days 14] [--limit N] [--concurrency 8] [--apply-only]
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {ensureRegionalSchema,parseWatchProviders,saveRegionalCheck,storedRegions} from '../core/regional-access.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i>0?Number(process.argv[i+1]):fallback;};
const maxAgeDays=arg('max-age-days',14),limit=arg('limit',Infinity),concurrency=Math.min(12,arg('concurrency',8)),applyOnly=process.argv.includes('--apply-only');
const env=Object.fromEntries(readFileSync(resolve(root,'.env'),'utf8').split(/\r?\n/).map(l=>l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map(m=>[m[1],m[2].trim().replace(/^["']|["']$/g,'')]));
const apiKey=process.env.TMDB_API_KEY||env.TMDB_API_KEY;if(!apiKey&&!applyOnly)throw Error('TMDB_API_KEY is missing');
const mainPath=resolve(root,'data/movies.sqlite'),stagingPath=resolve(root,'data/regional-watch-staging.sqlite');
const staging=new DatabaseSync(stagingPath);staging.exec('PRAGMA journal_mode=WAL');ensureRegionalSchema(staging,{standalone:true});
// The first run starts from whatever the catalogue already holds, so those films are not fetched again.
if(!staging.prepare('SELECT 1 FROM regional_watch_checks LIMIT 1').get()){
 staging.exec(`ATTACH DATABASE '${mainPath.replaceAll("'","''")}' AS m`);
 if(staging.prepare("SELECT 1 FROM m.sqlite_master WHERE name='regional_watch_checks'").get())staging.exec('INSERT INTO regional_watch_checks SELECT * FROM m.regional_watch_checks;INSERT INTO regional_watch_options SELECT * FROM m.regional_watch_options;');
 staging.exec('DETACH DATABASE m');
}
const status={startedAt:new Date().toISOString(),total:0,done:0,withOptions:0,failed:0,skipped:0};
const statusPath=resolve(root,'data/regional-watch-status.json'),save=()=>writeFileSync(statusPath,JSON.stringify({...status,updatedAt:new Date().toISOString()},null,1));

if(!applyOnly){
 // Reading the catalogue does not change it, so the site keeps its in-memory copy.
 const main=new DatabaseSync(mainPath,{readOnly:true});main.exec('PRAGMA busy_timeout=10000');
 const ids=main.prepare("SELECT movie_id,external_id FROM movie_external_ids WHERE source='tmdb' ORDER BY movie_id").all();main.close();
 const cutoff=new Date(Date.now()-maxAgeDays*864e5).toISOString(),fresh=new Map();
 for(const row of staging.prepare('SELECT movie_id,count(*) n FROM regional_watch_checks WHERE checked_at>=? GROUP BY movie_id').all(cutoff))fresh.set(row.movie_id,row.n);
 const todo=ids.filter(r=>(fresh.get(r.movie_id)||0)<storedRegions.length).slice(0,limit);
 status.total=todo.length;
 let next=0,pending=[],pauseUntil=0;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const flush=()=>{if(!pending.length)return;const rows=pending;pending=[];staging.exec('BEGIN');try{for(const r of rows)saveRegionalCheck(staging,r.movieId,r.parsed,r.checkedAt);staging.exec('COMMIT');}catch(e){staging.exec('ROLLBACK');throw e;}save();};
 async function fetchOne(type,id){
  for(let attempt=0;attempt<5;attempt++){
   const wait=pauseUntil-Date.now();if(wait>0)await sleep(wait);
   let r;try{r=await fetch(`https://api.themoviedb.org/3/${type}/${id}/watch/providers?api_key=${encodeURIComponent(apiKey)}`,{signal:AbortSignal.timeout(20000)});}catch{await sleep(2000*(attempt+1));continue;}
   if(r.status===429){pauseUntil=Date.now()+1000*(Number(r.headers.get('retry-after'))||5);continue;}
   if(r.status===404)return null;
   if(!r.ok){await sleep(2000*(attempt+1));continue;}
   return await r.json();
  }
  throw Error('TMDB did not answer');
 }
 async function worker(){
  while(next<todo.length){
   const {movie_id:movieId,external_id:externalId}=todo[next++];
   const m=String(externalId).match(/^(movie|tv):(\d+)$/);
   if(!m){status.skipped++;continue;}
   try{const parsed=parseWatchProviders(await fetchOne(m[1],m[2])||{});
    if(parsed.some(p=>p.options.length))status.withOptions++;
    pending.push({movieId,parsed,checkedAt:new Date().toISOString()});status.done++;
   }catch{status.failed++;}
   if(pending.length>=200)flush();
  }
 }
 save();
 await Promise.all(Array.from({length:concurrency},worker));
 flush();
}

// One transaction replaces the catalogue's copy, so the site rebuilds once.
const main=new DatabaseSync(mainPath);main.exec('PRAGMA busy_timeout=10000');ensureRegionalSchema(main);
main.exec(`ATTACH DATABASE '${stagingPath.replaceAll("'","''")}' AS staging`);
main.exec('BEGIN');
try{
 main.exec('DELETE FROM main.regional_watch_options;DELETE FROM main.regional_watch_checks;');
 main.exec('INSERT INTO main.regional_watch_checks SELECT * FROM staging.regional_watch_checks WHERE movie_id IN (SELECT id FROM main.movies)');
 main.exec('INSERT INTO main.regional_watch_options SELECT * FROM staging.regional_watch_options WHERE movie_id IN (SELECT id FROM main.movies)');
 main.exec('COMMIT');
}catch(e){main.exec('ROLLBACK');throw e;}
status.applied=main.prepare('SELECT count(*) n FROM main.regional_watch_checks').get().n;
main.exec('DETACH DATABASE staging');main.close();staging.close();
status.finishedAt=new Date().toISOString();save();
console.log(JSON.stringify(status));
