import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {evidenceFor,expansionPrompt,validateExpansion,phraseCandidates,rerankPrompt,validateScores,shuffled,rankOf} from '../experiments/search-ai/evidence.js';

test('trial prompts omit evaluation answers, baseline scores and account data',()=>{
 const prepared={query:'a remembered scene',expectedIds:[999],candidates:[{id:1,title:'Candidate',plot:'Story evidence',baselineScore:0.9}]};
 const prompt=rerankPrompt(prepared.query,prepared.candidates.map(({id,title,plot})=>({id,title,plot})));
 const data=JSON.parse(prompt[1].content);
 assert.deepEqual(data,{query:prepared.query,candidates:[{id:1,title:'Candidate',plot:'Story evidence'}]});
 assert.equal(JSON.stringify(prompt).includes('expectedIds'),false);
 assert.equal(JSON.stringify(prompt).includes('baselineScore'),false);
});

test('query expansion receives the query alone and rejects unbounded output',()=>{
 assert.equal(expansionPrompt('a remembered scene')[1].content,'a remembered scene');
 assert.deepEqual(validateExpansion({queries:['a clearer description'],phrases:['a clue'],titles:[]}),{queries:['a clearer description'],phrases:['a clue'],titles:[]});
 assert.throws(()=>validateExpansion({queries:['a','b','c'],phrases:[],titles:[]}));
 assert.throws(()=>validateExpansion({queries:['x'.repeat(601)],phrases:[],titles:[]}));
 assert.throws(()=>validateExpansion({queries:['valid'],phrases:[],titles:[{name:'Not a title string'}]}));
});

test('phrase retrieval finds a distinctive event without a semantic similarity floor',()=>{
 const cache=new DatabaseSync(':memory:');
 try{
  cache.exec("CREATE TABLE passages(id INTEGER PRIMARY KEY,movie_id INTEGER);CREATE VIRTUAL TABLE passage_fts USING fts5(text);INSERT INTO passages VALUES(1,20),(2,30),(3,20);INSERT INTO passage_fts(rowid,text) VALUES(1,'The helicopter crashed into a frozen lake'),(2,'A family quarrel in a hotel'),(3,'The helicopter crashed again');");
  assert.deepEqual(phraseCandidates(cache,['helicopter crashed']),[20]);
  assert.deepEqual(phraseCandidates(cache,['helicopter crashed into a frozen lake and the pilot mourns']),[20]);
  assert.deepEqual(phraseCandidates(cache,['no matching phrase']),[]);
  assert.deepEqual(phraseCandidates(cache,['" OR hotel']),[]);
 }finally{cache.close();}
});

test('model scores must cover supplied films exactly and cannot invent candidates',()=>{
 const candidates=[{id:1},{id:2}],valid={results:[{id:1,score:90,reason:'Matching events'},{id:2,score:4,reason:'Unrelated'}]};
 assert.deepEqual(validateScores(valid,candidates),valid.results);
 for(const bad of [
  {results:[valid.results[0]]},
  {results:[valid.results[0],valid.results[0]]},
  {results:[valid.results[0],{id:999,score:100,reason:'Invented'}]},
  {results:[valid.results[0],{id:2,score:101,reason:'Out of bounds'}]},
 ])assert.throws(()=>validateScores(bad,candidates));
 assert.equal(rankOf(valid.results,[999]),null);
 assert.equal(rankOf(valid.results,[2]),2);
});

test('trial shuffle is reproducible and preserves the full candidate set',()=>{
 const candidates=Array.from({length:12},(_,i)=>({id:i+1}));
 assert.deepEqual(shuffled(candidates,'case'),shuffled(candidates,'case'));
 assert.deepEqual(shuffled(candidates,'case').map(row=>row.id).sort((a,b)=>a-b),candidates.map(row=>row.id));
 assert.notDeepEqual(shuffled(candidates,'case'),shuffled(candidates,'other'));
});

test('evidence export includes only movie plots and relevant timed subtitles',()=>{
 const db=new DatabaseSync(':memory:'),ix=new DatabaseSync(':memory:');
 try{
  db.exec("CREATE TABLE movies(id INTEGER,title TEXT,year INTEGER,director TEXT,description TEXT); CREATE TABLE movie_plots(movie_id INTEGER,source TEXT,plot TEXT,source_url TEXT); INSERT INTO movies VALUES(1,'Film',1998,'Director','Original plot'); CREATE TABLE accounts(email TEXT,password TEXT); INSERT INTO accounts VALUES('private@example.com','secret');");
  ix.exec('CREATE TABLE subtitle_documents(movie_id INTEGER,excerpt TEXT,embedding BLOB,start_ms INTEGER,end_ms INTEGER,source_url TEXT)');
  const insert=ix.prepare('INSERT INTO subtitle_documents VALUES(1,?,?,1000,2000,?)');
  insert.run('Relevant dialogue',Buffer.from(Float32Array.from([1,0]).buffer),'https://example.com/subtitle');
  insert.run('Less relevant dialogue',Buffer.from(Float32Array.from([0,1]).buffer),'https://example.com/subtitle');
  const evidence=evidenceFor(db,ix,1,[1,0]);
  assert.equal(evidence.subtitles[0].text,'Relevant dialogue');assert.equal(evidence.subtitles[0].startMs,1000);
  assert.equal(JSON.stringify(evidence).includes('private@example.com'),false);
  assert.equal(JSON.stringify(evidence).includes('secret'),false);
 }finally{db.close();ix.close();}
});
