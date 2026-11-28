import {readFile,writeFile,mkdir,open,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {backup} from 'node:sqlite';
import {openDatabase,importMovies} from '../../core/database.js';
import {saveTmdb} from '../../enrichment/tmdb-store.js';
import {provider,readExport} from './index.js';
import {chooseTubiMatch,identityKey} from './match.js';
const folder=resolve('data/tubi-russian-import'),apply=process.argv.includes('--apply');
const snapshot=JSON.parse(await readFile(folder+'/snapshot.json','utf8')),rows=readExport(snapshot,{forImport:true});
let reviews={};try{reviews=JSON.parse(await readFile(folder+'/reviewed.json','utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
const db=openDatabase(resolve('data/movies.sqlite'));let lock;
try{
 const candidates=db.prepare("SELECT m.*,e.external_id externalId,i.external_id imdbId FROM movies m LEFT JOIN movie_external_ids e ON e.movie_id=m.id AND e.source='tmdb' LEFT JOIN movie_external_ids i ON i.movie_id=m.id AND i.source='imdb'").all();
 const byExternal=new Map(),byImdb=new Map(),byTitle=new Map();
 const add=(map,key,value)=>{if(!key)return;if(!map.has(key))map.set(key,[]);map.get(key).push(value);};
 for(const c of candidates){add(byExternal,c.externalId,c);add(byImdb,c.imdbId,c);add(byTitle,identityKey(c.title),c);}
 const plan=rows.map(row=>{
  const related=new Map();for(const c of [...(byExternal.get(row.providerMovieId)||[]),...(byImdb.get(row.rawSource.imdbId)||[]),...[row.title,row.rawSource.originalTitle,...row.rawSource.alternateTitles].flatMap(t=>byTitle.get(identityKey(t))||[])])related.set(c.id,c);
  let match=chooseTubiMatch(row,[...related.values()]);
  const review=reviews[row.providerMovieId];if(review){
   if(!review.reason||!Array.isArray(review.sources)||!review.sources.length)throw Error('Missing review evidence');
   if(review.newTitle){if(!match.movieId)match={newTitle:true,reason:review.reason};}
   else {const c=candidates.find(c=>c.id===review.movieId);if(!c||c.title!==review.expectedTitle||c.year!==review.expectedYear||c.director!==review.expectedDirector||c.externalId&&c.externalId!==row.providerMovieId)throw Error('Reviewed catalogue identity changed');match={movieId:c.id,reason:review.reason};}
  }
  return {row,match};
 });
 const report={at:new Date().toISOString(),selected:rows.length,excluded:snapshot.excluded,counts:{},results:plan.map(({row,match})=>({id:row.providerMovieId,title:row.title,originalTitle:row.rawSource.originalTitle,year:row.year,director:row.director,...match,candidateDetails:match.candidates?.map(id=>{const c=candidates.find(m=>m.id===id);return {id:c.id,title:c.title,year:c.year,director:c.director,runtime:c.runtime_minutes,description:c.description,cast:c.cast_text,externalId:c.externalId};})}))};
 for(const p of plan){const k=p.match.review?'needs-review':p.match.movieId?'link-existing':'new-title';report.counts[k]=(report.counts[k]||0)+1;}
 await writeFile(folder+'/plan.json',JSON.stringify(report,null,2));
 if(apply){
  lock=await open(folder+'/import.lock','wx');
  const approved=plan.filter(p=>!p.match.review);if(!approved.length)throw Error('No verified rows to import');
  await mkdir('data/backups',{recursive:true});report.backupPath=resolve('data/backups/before-tubi-russian-'+Date.now()+'.sqlite');await backup(db,report.backupPath);
  const previous=db.prepare('SELECT * FROM provider_movies WHERE provider_id=?').all(provider.id);await writeFile(folder+'/previous-listings-'+Date.now()+'.json',JSON.stringify(previous));
  const targets=new Map(approved.map(p=>[p.row.providerMovieId,p.match.movieId]));
  report.imported=importMovies(db,provider,approved.map(p=>p.row),{preserveMovieMetadata:true,resolveMovieId:row=>targets.get(row.providerMovieId)});
  const listing=db.prepare('SELECT movie_id FROM provider_movies WHERE provider_id=? AND provider_movie_id=?');
  saveTmdb(db,approved.map(({row})=>({movieId:listing.get(provider.id,row.providerMovieId).movie_id,status:'matched',sourceId:row.providerMovieId,sourceUrl:row.sourceUrl,checkedAt:row.checkedAt,plot:null,keywords:row.rawSource.keywords,evidence:row.rawSource.evidence,rating:row.rawSource.rating})));
  report.newMovieIds=approved.filter(p=>p.match.newTitle).map(p=>listing.get(provider.id,p.row.providerMovieId).movie_id);
  report.movieIds=approved.map(p=>listing.get(provider.id,p.row.providerMovieId).movie_id);
  report.results=report.results.map(r=>({...r,...(!r.review?{movieId:listing.get(provider.id,r.id).movie_id}:{})}));
  await writeFile(folder+'/import-report.json',JSON.stringify(report,null,2));
 }
 console.log(JSON.stringify({applied:apply,selected:report.selected,counts:report.counts,imported:report.imported,newMovieIds:report.newMovieIds,needsReview:report.results.filter(r=>r.review)}));
}finally{db.close();if(lock){await lock.close();await unlink(folder+'/import.lock');}}
