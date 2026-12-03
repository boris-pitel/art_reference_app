import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {documents,MODEL_KEY} from './core.js';
import {embed} from './model.js';
import {readSubjects} from '../enrichment/tmdb-store.js';
const provider=process.argv[2],movieOption=process.argv.indexOf('--movie'),movieId=movieOption<0?null:Number(process.argv[movieOption+1]);if(movieOption>=0&&(!Number.isSafeInteger(movieId)||movieId<1))throw new Error('Invalid --movie ID');if(!provider)throw new Error('Usage: node isearch/update-provider.js PROVIDER');
const root=fileURLToPath(new URL('..',import.meta.url)),db=new DatabaseSync(resolve(root,'data/movies.sqlite'),{readOnly:true}),index=new DatabaseSync(resolve(root,'data/isearch.sqlite'));
try{
 const metadata=new Map(index.prepare('SELECT key,value FROM metadata').all().map(r=>[r.key,r.value]));if(metadata.get('model')!==MODEL_KEY||metadata.get('ready')!=='true')throw new Error('Build the complete index first');
 const rows=db.prepare('SELECT m.* FROM movies m WHERE EXISTS (SELECT 1 FROM provider_movies p WHERE p.movie_id=m.id AND p.provider_id=?)'+(movieId?' AND m.id=?':'')).all(...(movieId?[provider,movieId]:[provider]));if(!rows.length)throw new Error('Provider has no titles');
 const hasPlots=db.prepare("SELECT name FROM sqlite_master WHERE name='movie_plots'").get();
 const pending=[],partCounts=new Map();
 for(const row of rows){row.subjects=readSubjects(db,row.id).get(row.id)||[];const plots=hasPlots?db.prepare('SELECT source,plot FROM movie_plots WHERE movie_id=? ORDER BY source').all(row.id):[];const docs=documents(row,plots);partCounts.set(row.id,docs.length);for(const doc of docs){const existing=index.prepare('SELECT hash FROM documents WHERE movie_id=? AND part=?').get(doc.movieId,doc.part);if(existing?.hash!==doc.hash)pending.push(doc);}}
 const prepared=[];for(let i=0;i<pending.length;i+=16){const batch=pending.slice(i,i+16),vectors=await embed(batch.map(d=>d.text),{download:false});batch.forEach((doc,j)=>prepared.push({...doc,embedding:Buffer.from(vectors[j].buffer)}));}
 index.exec('BEGIN IMMEDIATE');try{const prune=index.prepare('DELETE FROM documents WHERE movie_id=? AND part>=?');for(const [id,count] of partCounts)prune.run(id,count);const put=index.prepare('INSERT OR REPLACE INTO documents VALUES (?,?,?,?,?,?)');for(const d of prepared)put.run(d.movieId,d.part,d.hash,d.text,d.excerpt,d.embedding);const meta=index.prepare('INSERT OR REPLACE INTO metadata VALUES (?,?)');meta.run('titles',String(db.prepare('SELECT count(*) n FROM movies').get().n));meta.run('builtAt',new Date().toISOString());index.exec('COMMIT');}catch(error){index.exec('ROLLBACK');throw error;}
 console.log(JSON.stringify({provider,titles:rows.length,indexed:prepared.length}));
}finally{index.close();db.close();}
