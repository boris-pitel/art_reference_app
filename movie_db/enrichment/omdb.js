import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync,backup} from 'node:sqlite';
import {loadEnvFile} from 'node:process';
import {directorNames,directorKey} from '../public/catalogue.js';
const root=fileURLToPath(new URL('..',import.meta.url));
const normalize=value=>directorKey(String(value??''));
export function inspectPlot(row,item){
 const reject=reason=>({status:'needs-review',reason});
 if(item.Response!=='True')return reject('No OMDb result');
 if(!/^tt\d{7,10}$/.test(item.imdbID??''))return reject('Missing valid IMDb identity');
 if(normalize(row.title)!==normalize(item.Title))return reject('Title differs; requires alias review');
 if(!row.year||Number(String(item.Year).slice(0,4))!==row.year)return reject('Release year differs or is missing');
 if((row.content_type==='series'?'series':'movie')!==item.Type)return reject('Film/series type differs');
 const ours=directorNames(row.director).map(normalize),theirs=directorNames(item.Director==='N/A'?null:item.Director).map(normalize);
 if(!ours.length||!ours.every(n=>theirs.includes(n)))return reject('Director identity not verified');
 if(typeof item.Plot!=='string'||!item.Plot.trim()||item.Plot==='N/A')return reject('No plot supplied');
 if(item.Plot.trim().length<=(row.description??'').trim().length)return {status:'no-improvement',reason:'OMDb plot is no longer than the existing description'};
 return {status:'matched',plot:item.Plot.trim(),imdbId:item.imdbID,evidence:{method:'Exact normalized title, release year, type and all listed directors',title:item.Title,year:item.Year,director:item.Director,type:item.Type}};
}
export function savePlots(db,results){
 db.exec('BEGIN IMMEDIATE');let added=0;
 try{
 db.exec(`CREATE TABLE IF NOT EXISTS movie_plots (
  movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
  source TEXT NOT NULL,imdb_id TEXT NOT NULL,plot TEXT NOT NULL,
  source_url TEXT NOT NULL,checked_at TEXT NOT NULL,evidence_json TEXT NOT NULL,
  PRIMARY KEY(movie_id,source))`);
 for(const item of results){if(item.status!=='matched')continue;
  if(!/^tt\d{7,10}$/.test(item.imdbId)||!item.plot?.trim())throw new Error('Invalid extended plot');
  added+=db.prepare('INSERT OR IGNORE INTO movie_plots VALUES (?,?,?,?,?,?,?)').run(item.row.id,'omdb',item.imdbId,item.plot,'https://www.omdbapi.com/',item.checkedAt,JSON.stringify(item.evidence)).changes;
 }db.exec('COMMIT');return added;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function createOmdb(cachePath,key,fetcher=fetch){
 if(!key||key==='PASTE_YOUR_KEY_HERE')throw new Error('Configure OMDB_API_KEY in movie_db/.env');
 return {async lookup(row){
  const params={t:row.title,y:String(row.year),type:row.content_type==='series'?'series':'movie',plot:'full'};
  const file=resolve(cachePath,createHash('sha256').update(JSON.stringify(params)).digest('hex')+'.json');
  try{return JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw new Error('Unreadable OMDb cache');}
  const url=new URL('https://www.omdbapi.com/');url.search=new URLSearchParams({...params,apikey:key});
  let response;try{response=await fetcher(url,{signal:AbortSignal.timeout(30000)});}catch{throw new Error('OMDb connection failed; retry to resume');}
  if(!response.ok)throw new Error(`OMDb HTTP ${response.status}; key and request URL omitted`);
  let data;try{data=await response.json();}catch{throw new Error('OMDb response was not JSON');}
  if(/api key|limit|activate/i.test(data.Error??''))throw new Error('OMDb authentication or daily request limit requires attention');
  const cached={data,checkedAt:new Date().toISOString()};await mkdir(cachePath,{recursive:true});await writeFile(file,JSON.stringify(cached,null,2));return cached;
 }};
}
async function run(){
 try{loadEnvFile(resolve(root,'.env'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const args=process.argv.slice(2),apply=args.includes('--apply');let limit=20,provider=null;
 for(let i=0;i<args.length;i++){if(args[i]==='--apply')continue;if(args[i]==='--limit')limit=Number(args[++i]);else if(args[i]==='--provider')provider=args[++i];else throw new Error('Usage: node enrichment/omdb.js [--limit 20] [--provider ID] [--apply]');}
 if(!Number.isInteger(limit)||limit<1||limit>500)throw new Error('Limit must be 1–500');
 const adapter=createOmdb(resolve(root,'data/enrichment-cache/omdb'),process.env.OMDB_API_KEY);
 const db=new DatabaseSync(resolve(root,'data/movies.sqlite'));db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
 try{
 const hasPlots=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='movie_plots'").get();
 const rows=db.prepare(`SELECT m.*,p.provider_id FROM movies m JOIN provider_movies p ON p.movie_id=m.id WHERE (? IS NULL OR p.provider_id=?) ${hasPlots?"AND NOT EXISTS (SELECT 1 FROM movie_plots x WHERE x.movie_id=m.id AND x.source='omdb')":''} ORDER BY LENGTH(COALESCE(description,'')),m.id`).all(provider,provider);
 const eligible=rows.filter(r=>r.year&&directorNames(r.director).length&&(r.description??'').length<180);
 // Share the trial across providers rather than consuming it all on one catalogue.
 const groups=Object.values(Object.groupBy(eligible,r=>r.provider_id)),selected=[];
 while(selected.length<limit&&groups.some(g=>g.length))for(const group of groups){if(group.length&&selected.length<limit)selected.push(group.shift());}
 const results=[];for(const row of selected){const item=await adapter.lookup(row);results.push({row,...inspectPlot(row,item.data),checkedAt:item.checkedAt});console.log(`OMDb checked ${results.length}/${selected.length}: ${row.title} — ${results.at(-1).status}`);}
 const backupPath=apply&&results.some(r=>r.status==='matched')?resolve(root,`data/movies.before-omdb-${Date.now()}.sqlite`):null;
 if(backupPath)await backup(db,backupPath);const added=apply?savePlots(db,results):0;
 const report={checkedAt:new Date().toISOString(),applied:apply,requested:limit,checked:results.length,added,backupPath,counts:Object.fromEntries(['matched','needs-review','no-improvement'].map(status=>[status,results.filter(r=>r.status===status).length])),records:results};
 await mkdir(resolve(root,'data/omdb'),{recursive:true});const reportPath=resolve(root,`data/omdb/trial-${Date.now()}.json`);await writeFile(reportPath,JSON.stringify(report,null,2));console.log(JSON.stringify({checked:report.checked,added,counts:report.counts,backupPath,reportPath},null,2));
 }finally{db.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))try{await run();}catch(error){console.error(error.message);process.exitCode=1;}
