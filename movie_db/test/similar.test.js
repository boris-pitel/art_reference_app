import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {rankSimilar,plotReference} from '../isearch/similar.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {MODEL_KEY} from '../isearch/core.js';

test('similarity favors plot meaning, explains sourced subjects and excludes the seed and duplicate listings',()=>{
 const seed={id:1,workId:1,memberIds:[1,2],director:'Source Director',genres_json:'["Drama"]'};
 const movies=[{id:1},{id:2,workId:1},
  {id:3,director:'Other Director',genres_json:'["Drama"]'},
  {id:4,workId:3,director:'Other Director',genres_json:'["Drama"]'},
  {id:5,director:'Source Director',genres_json:'["Drama"]'},
  {id:6,director:'Source Director',genres_json:'["Drama"]'}];
 const docs=[{movieId:1,vector:[1,0],excerpt:'source'}, {movieId:2,vector:[1,0],excerpt:'source alias'},
  {movieId:3,vector:[.9,.43],excerpt:'A related story'}, {movieId:4,vector:[.85,.52],excerpt:'Another listing'},
  {movieId:5,vector:[.4,.91],excerpt:'A less related story'}, {movieId:6,vector:[.1,.99],excerpt:'An unrelated story'}];
 const subjects=new Map([[1,new Map([['identity crisis','Identity crisis']])],
  [4,new Map([['identity crisis','Identity crisis']])], [6,new Map([['identity crisis','Identity crisis']])]]);
 const result=rankSimilar(seed,[1,0],docs,movies,subjects);
 assert.deepEqual(result.results.map(r=>r.id),[3,5]);
 assert.deepEqual(result.results[0].sharedSubjects,['Identity crisis']);
 assert.match(result.results[0].reasons.join(' '),/Shared subjects: Identity crisis/);
 assert.equal(result.basis.visualStyle,false);assert.equal(result.basis.dialogue,false);
 const untagged=rankSimilar(seed,[1,0],docs,movies,new Map());
 assert.equal(untagged.basis.subjects,false);assert.ok(untagged.results.every(r=>!r.reasons.some(reason=>reason.startsWith('Shared subjects:'))));
});

test('plot reference uses stored excerpts across aliases and omits appended title/cast metadata',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE documents(movie_id INTEGER,part INTEGER,excerpt TEXT,text TEXT)');
  const put=db.prepare('INSERT INTO documents VALUES(?,?,?,?)');
  put.run(1,0,'Two people question their identities.','Two people question their identities. Title: Source. Cast: Actor.');
  put.run(2,0,'A relationship becomes ambiguous.','A relationship becomes ambiguous. Director: Famous Person.');
  const reference=plotReference(db,{id:1,memberIds:[1,2]},new Map([[1,new Map([['identity','Identity crisis']])]]));
  assert.match(reference.text,/Two people question/);assert.match(reference.text,/relationship becomes ambiguous/);
  assert.match(reference.text,/Identity crisis/);assert.doesNotMatch(reference.text,/Cast:|Title:|Famous Person/);
  assert.throws(()=>plotReference(db,{id:99,memberIds:[99]},new Map()),{code:'NO_PLOT'});
 }finally{db.close();}
});

test('plot candidates stay within the filter scope and never use subtitle passages',()=>{
 const db=new DatabaseSync(':memory:'),retrieval=createRetrieval(':memory:');
 try{
  db.exec('CREATE TABLE documents(movie_id INTEGER,part INTEGER,hash TEXT,text TEXT,excerpt TEXT,embedding BLOB)');
  const put=db.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?)');
  for(const id of [1,2,3])put.run(id,0,String(id),'Stored plot','Stored plot',Buffer.from(Float32Array.from([1,0]).buffer));
  retrieval.sync(db,{model:MODEL_KEY,builtAt:'first'});
  const source={id:1,memberIds:[1,2]};
  const selected=retrieval.relatedPlots(db,source,[{id:2},{id:3}],[1,0]);
  assert.deepEqual(selected.docs.map(doc=>doc.movieId),[3]);
  assert.equal(retrieval.relatedPlots(db,source,[]).docs.length,0);
  assert.throws(()=>retrieval.relatedPlots(db,{id:99,memberIds:[99]},[{id:3}]),{code:'NO_PLOT'});
 }finally{retrieval.close();db.close();}
});

test('similarity loads only plot vectors and is unaffected by subtitle generations or dimensions',()=>{
 const db=new DatabaseSync(':memory:'),retrieval=createRetrieval(':memory:');
 try{
  db.exec('CREATE TABLE documents(movie_id INTEGER,part INTEGER,hash TEXT,text TEXT,excerpt TEXT,embedding BLOB); CREATE TABLE subtitle_documents(movie_id INTEGER,hash TEXT,text TEXT,excerpt TEXT,embedding BLOB)');
  const put=db.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?)');
  for(const id of [1,2])put.run(id,0,String(id),'A related plot','A related plot',Buffer.from(Float32Array.from([1,0]).buffer));
  db.prepare('INSERT INTO subtitle_documents VALUES(?,?,?,?,?)').run(99,'subtitle','Dialogue','Dialogue',Buffer.from(Float32Array.from([0,1,0]).buffer));
  const meta={model:MODEL_KEY,builtAt:'plot-1',subtitleModel:MODEL_KEY,subtitlesBuiltAt:'subs-1'};retrieval.sync(db,meta);
  const read=()=>retrieval.relatedPlots(db,{id:1,memberIds:[1]},[{id:2},{id:99}],[1,0]).docs.map(doc=>doc.movieId);
  assert.deepEqual(read(),[2]);
  db.prepare('UPDATE subtitle_documents SET hash=?,excerpt=?').run('updated','Different dialogue');
  retrieval.sync(db,{...meta,subtitlesBuiltAt:'subs-2'});assert.deepEqual(read(),[2]);
 }finally{retrieval.close();db.close();}
});

test('a synopsis already contained in another listing contributes only once, whichever listing comes first',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE documents(movie_id INTEGER,part INTEGER,excerpt TEXT)');
  const short='An actress refuses to speak to her nurse.',long='A relationship changes. '+short;
  const put=db.prepare('INSERT INTO documents VALUES(?,?,?)');put.run(1,0,long);put.run(2,0,short);put.run(3,0,'An unrelated relationship changes differently.');
  for(const ids of [[1,2,3],[2,1,3]]){
   const result=plotReference(db,{id:ids[0],memberIds:ids},new Map());
   assert.equal(result.passages,2);assert.equal(result.text.split(short).length-1,1);
   assert.match(result.text,/unrelated relationship/);
  }
  put.run(4,0,'Art');put.run(5,0,'Heart');
  assert.equal(plotReference(db,{id:4,memberIds:[4,5]},new Map()).passages,2);
 }finally{db.close();}
});
