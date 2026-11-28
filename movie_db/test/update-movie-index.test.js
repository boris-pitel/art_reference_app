import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from '../core/database.js';
import {indexMovies} from '../isearch/update-movies.js';
import {MODEL_KEY} from '../isearch/core.js';
test('incremental movie plots become searchable without touching other movies or subtitles; repeat is a no-op',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'plot-update-')),databasePath=join(folder,'movies.sqlite'),indexPath=join(folder,'index.sqlite');
 const db=openDatabase(databasePath),index=new DatabaseSync(indexPath);
 db.prepare('INSERT INTO movies(id,title,description) VALUES(1,?,?)').run('New film','Two people struggle with a difficult relationship.');
 index.exec('CREATE TABLE documents(movie_id INTEGER,part INTEGER,hash TEXT,text TEXT,excerpt TEXT,embedding BLOB,PRIMARY KEY(movie_id,part)); CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT); CREATE TABLE subtitle_documents(text TEXT); INSERT INTO subtitle_documents VALUES(\'preserve subtitle\')');
 index.prepare('INSERT INTO metadata VALUES(?,?)').run('ready','true');index.prepare('INSERT INTO metadata VALUES(?,?)').run('model',MODEL_KEY);index.prepare('INSERT INTO metadata VALUES(?,?)').run('builtAt','original');
 index.prepare('INSERT INTO documents VALUES(9,0,?,?,?,?)').run('unrelated','Keep','Keep',Buffer.from([1]));
 let calls=0;const embedder=async texts=>{calls++;return texts.map(()=>Float32Array.from({length:384},(_,i)=>i===0?1:0));};
 try{
  assert.equal((await indexMovies({databasePath,indexPath,movieIds:[1],embedder})).indexed,1);
  assert.match(index.prepare('SELECT excerpt FROM documents WHERE movie_id=1').get().excerpt,/difficult relationship/);
  assert.equal(index.prepare('SELECT hash FROM documents WHERE movie_id=9').get().hash,'unrelated');
  assert.equal(index.prepare('SELECT text FROM subtitle_documents').get().text,'preserve subtitle');
  assert.equal(index.prepare("SELECT value FROM metadata WHERE key='ready'").get().value,'true');
  const generation=index.prepare("SELECT value FROM metadata WHERE key='builtAt'").get().value;
  assert.equal((await indexMovies({databasePath,indexPath,movieIds:[1],embedder})).indexed,0);assert.equal(calls,1);
  assert.equal(index.prepare("SELECT value FROM metadata WHERE key='builtAt'").get().value,generation);
  db.prepare('UPDATE movies SET description=? WHERE id=1').run('A different synopsis.');
  await assert.rejects(indexMovies({databasePath,indexPath,movieIds:[1],embedder:async()=>[Float32Array.from([NaN])]}),/Invalid plot embedding/);
  assert.equal(index.prepare("SELECT value FROM metadata WHERE key='builtAt'").get().value,generation);
  index.prepare("UPDATE metadata SET value='different' WHERE key='model'").run();
  await assert.rejects(indexMovies({databasePath,indexPath,movieIds:[1],embedder}),/current model/);
 }finally{index.close();db.close();rmSync(folder,{recursive:true,force:true});}
});
