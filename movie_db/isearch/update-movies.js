import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {documents,MODEL_KEY} from './core.js';
import {embed} from './model.js';
import {readSubjects} from '../enrichment/tmdb-store.js';

// Publish only selected catalogue plots. Never clear readiness or touch subtitle passages.
export async function indexMovies({databasePath,indexPath,movieIds,embedder=embed,onProgress}){
 const ids=[...new Set(movieIds)];
 if(!ids.length||ids.some(id=>!Number.isSafeInteger(id)||id<1))throw new Error('Provide existing positive movie IDs.');
 const db=new DatabaseSync(databasePath,{readOnly:true}),index=new DatabaseSync(indexPath);
 const metadata=()=>Object.fromEntries(index.prepare('SELECT key,value FROM metadata').all().map(r=>[r.key,r.value]));
 const check=()=>{const meta=metadata();if(meta.ready!=='true'||meta.model!==MODEL_KEY)throw new Error('A ready index using the current model is required.');};
 try{
  index.exec('PRAGMA busy_timeout=5000');check();
  const movies=db.prepare('SELECT * FROM movies WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id').all(JSON.stringify(ids));
  if(movies.length!==ids.length)throw new Error('One or more movies do not exist.');
  const subjects=readSubjects(db),getPlots=db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_plots'").get()?db.prepare('SELECT source,plot FROM movie_plots WHERE movie_id=? ORDER BY source'):null;
  const docs=movies.flatMap(movie=>documents({...movie,subjects:subjects.get(movie.id)||[]},getPlots?.all(movie.id)||[]));
  const existing=index.prepare('SELECT movie_id,part,hash FROM documents WHERE movie_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(ids));
  const old=new Map(existing.map(row=>[row.movie_id+':'+row.part,row.hash]));
  const pending=docs.filter(doc=>old.get(doc.movieId+':'+doc.part)!==doc.hash)
   .sort((a,b)=>a.text.length-b.text.length),vectors=[];
  for(let i=0;i<pending.length;i+=16){
   const batch=await embedder(pending.slice(i,i+16).map(doc=>doc.text));
   if(batch.length!==Math.min(16,pending.length-i))throw new Error('Embedding batch size differs.');
   for(const vector of batch){if(vector.length!==384||!Array.from(vector).every(Number.isFinite)||!Array.from(vector).some(v=>v!==0))throw new Error('Invalid plot embedding.');vectors.push(Float32Array.from(vector));}
   onProgress?.(vectors.length,pending.length);
  }
  const valid=new Set(docs.map(doc=>doc.movieId+':'+doc.part)),stale=existing.filter(row=>!valid.has(row.movie_id+':'+row.part));
  if(!pending.length&&!stale.length)return {titles:movies.length,indexed:0,removed:0};
  index.exec('BEGIN IMMEDIATE');try{
   check();const put=index.prepare('INSERT OR REPLACE INTO documents(movie_id,part,hash,text,excerpt,embedding) VALUES(?,?,?,?,?,?)');
   pending.forEach((doc,i)=>put.run(doc.movieId,doc.part,doc.hash,doc.text,doc.excerpt,Buffer.from(vectors[i].buffer)));
   const remove=index.prepare('DELETE FROM documents WHERE movie_id=? AND part=?');for(const row of stale)remove.run(row.movie_id,row.part);
   const putMeta=index.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)');putMeta.run('builtAt',new Date().toISOString()+'-plots-'+randomUUID());
   putMeta.run('titles',String(db.prepare('SELECT COUNT(*) n FROM movies').get().n));index.exec('COMMIT');
  }catch(error){index.exec('ROLLBACK');throw error;}
  return {titles:movies.length,indexed:pending.length,removed:stale.length};
 }finally{index.close();db.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const root=fileURLToPath(new URL('..',import.meta.url));
 console.log(JSON.stringify(await indexMovies({databasePath:resolve(root,'data/movies.sqlite'),indexPath:resolve(root,'data/isearch.sqlite'),movieIds:process.argv.slice(2).map(Number)})));
}
