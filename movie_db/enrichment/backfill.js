// Missing-only enrichment from explicit provider taxonomy and strict catalogue matches.
// Run from movie_db: node enrichment/backfill.js [--apply]
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {DatabaseSync,backup} from 'node:sqlite';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {page as arrowPage} from '../providers/arrow/parse.js';
import {missing,planEnrichment,applyEnrichment} from './core.js';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
export const normalize=value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function identity(row){return row.year&&normalize(row.director)?JSON.stringify([normalize(row.title),row.year,normalize(row.director),row.content_type??'film']):null;}
export function catalogueMatches(rows){
 const index=new Map();for(const row of rows){const key=identity(row);if(key)index.set(key,[...(index.get(key)??[]),row]);}
 const results=[];
 for(const row of rows){const candidates=(index.get(identity(row))??[]).filter(r=>r.id!==row.id&&r.provider_id!==row.provider_id);
  for(const field of ['genres','description']){
   const column=field==='genres'?'genres_json':field;if(!missing(row[column]))continue;
   const sources=candidates.filter(r=>!missing(r[column]));if(!sources.length)continue;
   // Conflicting classifications require review, never choose an arbitrary provider.
   if(new Set(sources.map(r=>r[column])).size!==1)continue;
   const source=sources[0];results.push({row,status:'matched',sourceId:`${source.provider_id}:${source.provider_movie_id}`,sourceUrl:source.source_url,
    values:{[field]:field==='genres'?JSON.parse(source[column]):source[column]},evidence:{method:'exact normalized title, year, director and content type; unanimous populated source values',sourceMovieId:source.id}});
  }
 }return results;
}
async function run(){
 await mkdir(resolve(root,'data/backfill'),{recursive:true});const load=async name=>JSON.parse(await readFile(resolve(root,'data',name),'utf8'));
 const db=new DatabaseSync(resolve(root,'data/movies.sqlite'));db.exec('PRAGMA foreign_keys=ON');
 try{
 const rows=db.prepare('SELECT m.*,p.provider_id,p.provider_movie_id,p.source_url,p.watch_url FROM movies m JOIN provider_movies p ON p.movie_id=m.id').all();
 const results=[];const add=(row,genres,sourceUrl,evidence)=>results.push({row,status:'matched',sourceId:row.provider_movie_id,sourceUrl,values:{genres},evidence});
 const izzy=await load('izzy_catalogue.json');for(const item of izzy.items.filter(i=>i.categories?.includes('DOCUMENTARY FILMS'))){const row=rows.find(r=>r.provider_id==='izzy'&&r.provider_movie_id===item.id);if(row)add(row,['Documentary'],item.url,{category:'DOCUMENTARY FILMS',catalogueCheckedAt:izzy.checkedAt});}
 const arrow=await load('arrow_movies.json');const mappings={'what-the-folk':['Horror','Folk Horror'],'sci-fi-stunners-1':['Science Fiction'],'regional-horror':['Horror'],'japanese-horror':['Horror'],'killer-k-horror':['Horror'],'k-horror-lives':['Horror'],'giallo-ary':['Giallo'],'deutsche-horrorfilme':['Horror'],'j-horror-legends':['Horror']};
 // Follow nested movie/playlist cards using the collector's validated cached pages.
 // The ARROW page parser limits movie pages to their main feature, excluding extras.
 const inherited=new Map();
 for(const slug of Object.keys(mappings)){const origin=`https://www.arrowvideochannel.com/${slug}`,seen=new Set(),pending=[origin];while(pending.length){const url=pending.pop();if(seen.has(url))continue;seen.add(url);let cached;try{cached=await load(`arrow/cache/${createHash('sha256').update(url).digest('hex')}.json`);}catch(e){if(e.code==='ENOENT')continue;throw e;}const parsed=arrowPage(cached.html,url);if(parsed.next)pending.push(parsed.next);for(const item of parsed.items){if(item.type==='video'){const membership=inherited.get(item.id)??new Set();membership.add(origin);inherited.set(item.id,membership);}else if(['movie','playlist'].includes(item.type))pending.push(item.url);}}}
 for(const item of arrow.records){const memberships=[...(item.rawSource?.catalogue?.collections??[]),...(inherited.get(item.providerMovieId)??[])];const selected=[...new Set(memberships.filter(u=>mappings[new URL(u).pathname.slice(1)]))];if(!selected.length)continue;const row=rows.find(r=>r.provider_id==='arrow'&&r.provider_movie_id===item.providerMovieId);if(row)add(row,[...new Set(selected.flatMap(u=>mappings[new URL(u).pathname.slice(1)]))],selected[0],{explicitGenreCollections:selected,catalogueCheckedAt:arrow.catalogueCheckedAt});}
 // Optional official archive evidence, collected separately with page URLs and exact watch URL paths.
 try{const archives=await load('backfill/klassiki-genres.json');for(const item of archives){const candidates=rows.filter(r=>r.provider_id==='klassiki'&&new URL(r.watch_url).pathname.replace(/\/$/,'')===item.watchPath);if(candidates.length===1)add(candidates[0],item.genres,item.sourceUrl,{archivePages:item.pages,identity:'exact unique watch URL path'});}}catch(e){if(e.code!=='ENOENT')throw e;}
 try{results.push(...await load('backfill/refreshed-plots.json'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const reviewed=JSON.parse(await readFile(resolve(root,'enrichment/reviewed-metadata.json'),'utf8'));
 for(const item of reviewed){const row=rows.find(r=>r.provider_id===item.provider&&r.provider_movie_id===item.providerMovieId&&r.title===item.title&&r.year===item.year);if(row)results.push({row,status:'matched',sourceId:item.providerMovieId,sourceUrl:item.sourceUrl,values:item.values,evidence:{method:'human-reviewed public source, title and release year checked; description paraphrased',title:item.title,year:item.year,reviewedAt:'2026-10-28'}});}
 const plan=planEnrichment(results,['genres','description']);const apply=process.argv.includes('--apply');const backupPath=apply?resolve(root,`data/movies.before-metadata-backfill-${Date.now()}.sqlite`):null;if(apply)await backup(db,backupPath);
 const before=coverage(rows);let updated=apply?applyEnrichment(db,plan,'provider_taxonomy'):0;
 // Include newly filled provider taxonomy as possible sources on the next step.
 const refreshed=apply?db.prepare('SELECT m.*,p.provider_id,p.provider_movie_id,p.source_url,p.watch_url FROM movies m JOIN provider_movies p ON p.movie_id=m.id').all():rows;
 const matches=planEnrichment(catalogueMatches(refreshed),['genres','description']);if(apply)updated+=applyEnrichment(db,matches,'verified_catalogue_match');
 const afterRows=db.prepare('SELECT m.*,p.provider_id FROM movies m JOIN provider_movies p ON p.movie_id=m.id').all();
 const report={checkedAt:new Date().toISOString(),applied:apply,backupPath,updated,before,after:coverage(afterRows),records:[...plan,...matches].filter(p=>Object.keys(p.updates).length),unresolved:afterRows.filter(r=>missing(r.genres_json)||missing(r.description)).map(r=>({id:r.id,provider:r.provider_id,title:r.title,missingGenres:missing(r.genres_json),missingPlot:missing(r.description)}))};
 const reportText=JSON.stringify(report,null,2);await writeFile(resolve(root,`data/backfill/report-${Date.now()}.json`),reportText);await writeFile(resolve(root,'data/backfill/report.json'),reportText);console.log(JSON.stringify({updated,backupPath,before,after:report.after},null,2));
 }finally{db.close();}
}
function coverage(rows){return Object.fromEntries([...new Set(rows.map(r=>r.provider_id))].map(provider=>{const group=rows.filter(r=>r.provider_id===provider);return [provider,{total:group.length,genres:group.filter(r=>!missing(r.genres_json)).length,plots:group.filter(r=>!missing(r.description)).length}];}));}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await run();
