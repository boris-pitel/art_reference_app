import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {documents,MODEL_KEY} from './core.js';
import {embed} from './model.js';
import {readSubjects} from '../enrichment/tmdb-store.js';
import {createRetrieval} from './retrieval.js';
const root=fileURLToPath(new URL('..',import.meta.url));await mkdir(resolve(root,'data'),{recursive:true});
const db=new DatabaseSync(resolve(root,'data/movies.sqlite'),{readOnly:true}),index=new DatabaseSync(resolve(root,'data/isearch.sqlite'));
try{
 index.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS documents(movie_id INTEGER,part INTEGER,hash TEXT,text TEXT,excerpt TEXT,embedding BLOB,PRIMARY KEY(movie_id,part)); CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT)');
 const put=index.prepare('INSERT OR REPLACE INTO metadata VALUES (?,?)');put.run('ready','false');put.run('model',MODEL_KEY);
 const rows=db.prepare('SELECT * FROM movies ORDER BY id').all(),plots=db.prepare("SELECT name FROM sqlite_master WHERE name='movie_plots'").get()?db.prepare('SELECT movie_id,source,plot FROM movie_plots ORDER BY source').all():[];
 const byMovie=new Map();for(const plot of plots)byMovie.set(plot.movie_id,[...(byMovie.get(plot.movie_id)??[]),plot]);
 const subjects=readSubjects(db);for(const row of rows)row.subjects=subjects.get(row.id)||[];
 const all=rows.flatMap(row=>documents(row,byMovie.get(row.id))),existing=new Map(index.prepare('SELECT movie_id,part,hash FROM documents').all().map(d=>[`${d.movie_id}:${d.part}`,d.hash]));
 // Similar-length batches avoid padding every short description to the longest one.
 const pending=all.filter(d=>existing.get(`${d.movieId}:${d.part}`)!==d.hash).sort((a,b)=>a.text.length-b.text.length);console.log(JSON.stringify({titles:rows.length,chunks:all.length,pending:pending.length,model:MODEL_KEY}));
 const insert=index.prepare('INSERT OR REPLACE INTO documents VALUES (?,?,?,?,?,?)');
 for(let i=0;i<pending.length;i+=16){const batch=pending.slice(i,i+16),vectors=await embed(batch.map(d=>d.text),{download:true});index.exec('BEGIN');try{batch.forEach((d,j)=>insert.run(d.movieId,d.part,d.hash,d.text,d.excerpt,Buffer.from(vectors[j].buffer)));index.exec('COMMIT');}catch(e){index.exec('ROLLBACK');throw e;}if(i%320===0||i+16>=pending.length)console.log(`Indexed ${Math.min(i+16,pending.length)}/${pending.length} chunks`);}
 const valid=new Set(all.map(d=>`${d.movieId}:${d.part}`));const remove=index.prepare('DELETE FROM documents WHERE movie_id=? AND part=?');for(const row of index.prepare('SELECT movie_id,part FROM documents').all())if(!valid.has(`${row.movie_id}:${row.part}`))remove.run(row.movie_id,row.part);
 put.run('builtAt',new Date().toISOString());put.run('titles',String(rows.length));
 const retrieval=createRetrieval(resolve(root,'data/isearch.sqlite.candidates.sqlite'));
 try{console.log('Updating compact candidate index.');retrieval.sync(index,Object.fromEntries(index.prepare('SELECT * FROM metadata').all().map(row=>[row.key,row.value])));retrieval.warmPlots(index);}finally{retrieval.close();}
 put.run('ready','true');console.log('Intelligent search index ready.');
}finally{index.close();db.close();}
