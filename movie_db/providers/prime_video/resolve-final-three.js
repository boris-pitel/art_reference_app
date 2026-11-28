import {readFile,writeFile,rename} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {backup} from 'node:sqlite';
import {openDatabase,importMovies} from '../../core/database.js';
import {parsePrime,provider} from './parse.js';
const scan=JSON.parse(await readFile('data/prime_video_id_refresh_status.json','utf8'));
const path=join(dirname(scan.snapshot),'import.json');
const journal=JSON.parse(await readFile(path,'utf8'));
const aliases=JSON.parse(await readFile(new URL('./reviewed-source-aliases.json',import.meta.url),'utf8'));
const snapshot=JSON.parse(await readFile(scan.snapshot,'utf8'));
const fresh=JSON.parse(await readFile('output/prime-final-three-evidence.json','utf8'));
const rows=Object.values(aliases).map(alias=>{const value=fresh.find(v=>'tv:'+v.data.id===alias.canonicalId);if(!value)throw Error('Missing canonical evidence');const row=parsePrime(value.data,'tv',snapshot.providers,value.checkedAt);if(row.excluded)throw Error('Canonical offer missing');return row;});
const db=openDatabase('data/movies.sqlite');
const report=[];
try{
 const backupPath='data/backups/before-prime-final-review-'+Date.now()+'.sqlite';await backup(db,backupPath);
 importMovies(db,provider,rows,{preserveMovieMetadata:true,filterRows:records=>records.filter(row=>db.prepare("SELECT id FROM provider_movies WHERE provider_id='prime_video' AND provider_movie_id=?").get(row.providerMovieId))});
 for(const [id,alias] of Object.entries(aliases)){
  const result=journal.results.find(r=>r.id===id);
  if(!result||!['needs-review','duplicate-source-ignored'].includes(result.state))throw Error('Unexpected review state: '+id);
  const canonical=db.prepare("SELECT id,movie_id FROM provider_movies WHERE provider_id='prime_video' AND provider_movie_id=?").get(alias.canonicalId);
  if(!canonical)throw Error('Canonical Amazon listing missing');
  const offers=db.prepare('SELECT external_provider_id,access_type FROM provider_access_options WHERE listing_id=?').all(canonical.id);
  const incoming=result.record.accessOptions;
  if(!incoming.length||incoming.some(o=>!offers.some(p=>p.external_provider_id===o.externalProviderId&&p.access_type===o.accessType)))throw Error('Canonical offers do not cover duplicate source');
  Object.assign(result,{state:'duplicate-source-ignored',movieId:canonical.movie_id,canonicalId:alias.canonicalId,resolution:{reason:alias.reason,checkedAt:new Date().toISOString(),evidenceFile:'output/prime-final-three-evidence.json'}});
  report.push({id,title:result.title,movieId:canonical.movie_id,canonicalId:alias.canonicalId,reason:alias.reason});
 }
}finally{db.close();}
const save=async(p,v)=>{await writeFile(p+'.tmp',JSON.stringify(v,null,2));await rename(p+'.tmp',p);};
await save(path,journal);
const statusPath='data/prime_video_refresh_import_status.json',status=JSON.parse(await readFile(statusPath,'utf8'));status.counts={};for(const r of journal.results)status.counts[r.state]=(status.counts[r.state]||0)+1;status.reviewedAt=new Date().toISOString();await save(statusPath,status);
await save('output/prime-final-three-resolution.json',report);
console.log(JSON.stringify({resolved:report,counts:status.counts},null,2));
