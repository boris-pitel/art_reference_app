import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {personNameQuery} from '../isearch/synonyms.js';
import {rank,MODEL_KEY} from '../isearch/core.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {ensureSubtitleSchema} from '../subtitles/store.js';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('WordNet supplies proper-name aliases without treating ordinary ambiguous words or stories as person searches',()=>{
 const person=personNameQuery('Dostoevsky');assert.ok(person.aliases.includes('dostoyevsky'));assert.ok(person.aliases.includes('fyodor dostoevsky'));
 assert.ok(personNameQuery('Fyodor Dostoyevsky'));
 for(const text of ['brown','Paris','rose','a writer escapes from prison','"Dostoevsky"','“Dostoevsky”'])assert.equal(personNameQuery(text),null,text);
});

test('name searches reject incidental subtitle mentions and semantic guesses, accept alternate spellings and deduplicate works',()=>{
 const movies=[{id:1,title:'An adaptation',workId:1},{id:2,title:'A passing mention'},{id:3,title:'A Russian story'},{id:4,title:'Another adaptation'},{id:5,title:'Other listing',workId:1}];
 const docs=[{movieId:1,text:'Adapted from Dostoevsky.',excerpt:'Adapted from Dostoevsky.'},
  {movieId:2,source:'subtitle',text:'Have you read Dostoevsky?',excerpt:'Have you read Dostoevsky?',vector:[1,0]},
  {movieId:3,text:'A Russian writer considers his unhappy life.',excerpt:'A Russian writer considers his unhappy life.',vector:[0.9,0.1]},
  {movieId:4,text:'Based on a novel by Fyodor Dostoyevsky.',excerpt:'Based on a novel by Fyodor Dostoyevsky.'},
  {movieId:5,text:'Another Dostoevsky adaptation.',excerpt:'Another Dostoevsky adaptation.'}];
 const result=rank('Dostoevsky',null,docs,movies);assert.deepEqual(result.results.map(row=>row.id),[1,4]);
 assert.deepEqual(rank('Dostoyevsky',null,docs,movies).results,result.results);
 assert.ok(result.results.every(row=>row.reasons.includes('Name in the indexed description')));
 assert.equal(rank('Hemingway',null,docs,movies).matched,0);
});

test('name FTS retrieval honors scope before its limit, excludes subtitles, and reads no embeddings',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE documents(movie_id INTEGER,part INTEGER,hash TEXT,text TEXT,excerpt TEXT,embedding BLOB,PRIMARY KEY(movie_id,part))');
 const insert=db.prepare('INSERT INTO documents VALUES(?,0,?,?,?,?)'),vector=Buffer.from(Float32Array.from([0.1,0.99]).buffer);
 insert.run(1,'outside','Dostoevsky '.repeat(20),'Dostoevsky '.repeat(20),vector);
 insert.run(2,'inside','An adaptation of Dostoyevsky.','An adaptation of Dostoyevsky.',vector);
 ensureSubtitleSchema(db);db.prepare('INSERT INTO subtitle_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(3,'source',0,'mention','I read Dostoevsky.','I read Dostoevsky.',vector,0,1000,'en','https://example.com','human');
 const retrieval=createRetrieval(':memory:');
 try{
  retrieval.sync(db,{model:MODEL_KEY,builtAt:'plots',ready:'true',subtitleModel:MODEL_KEY,subtitlesBuiltAt:'subs'});
  const movies=[{id:2,title:'Adaptation'},{id:3,title:'Mention'}],found=retrieval.selectName(db,'Dostoevsky',movies,{limit:1});
  assert.deepEqual(found.movies.map(movie=>movie.id),[2]);assert.equal(found.docs[0].vector,undefined);
  assert.equal(rank('Dostoevsky',null,found.docs,found.movies,150,{interpretation:found.interpretation}).results[0].id,2);
  assert.throws(()=>retrieval.selectName(db,'a remembered story',movies));
  assert.throws(()=>retrieval.selectName(db,'Dostoevsky',movies,{limit:0}));
 }finally{retrieval.close();db.close();}
});

test('the actual search worker routes a person name without creating or loading a vector snapshot',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-name-worker-')),path=join(folder,'index.sqlite'),db=new DatabaseSync(path);
 db.exec('CREATE TABLE documents(movie_id INTEGER,part INTEGER,hash TEXT,text TEXT,excerpt TEXT,embedding BLOB,PRIMARY KEY(movie_id,part));CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT)');
 const meta={model:MODEL_KEY,builtAt:'plots',ready:'true'};for(const [key,value] of Object.entries(meta))db.prepare('INSERT INTO metadata VALUES(?,?)').run(key,value);
 db.prepare('INSERT INTO documents VALUES(1,0,?,?,?,?)').run('adaptation','Based on Dostoyevsky.','Based on Dostoyevsky.',Buffer.from(Float32Array.from([1,0]).buffer));
 const cache=createRetrieval(path+'.candidates.sqlite');cache.sync(db,meta);cache.close();db.close();
 const worker=new Worker(new URL('../isearch/worker.js',import.meta.url),{workerData:{indexPath:path}});
 try{
  const result=once(worker,'message');worker.postMessage({id:1,query:'Dostoevsky',movies:[{id:1,title:'An adaptation',country:'France'}]});
  const [message]=await result;assert.equal(message.error,undefined);assert.equal(message.response.results[0].id,1);assert.equal(message.response.retrieval.timings.embedMs,0);
  assert.equal(existsSync(path+'.candidates.sqlite.vectors'),false);
 }finally{await worker.terminate();rmSync(folder,{recursive:true,force:true});}
});
