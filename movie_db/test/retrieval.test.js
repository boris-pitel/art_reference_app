import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,rmdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createRetrieval,quantize} from '../isearch/retrieval.js';
import {rank,MODEL_KEY} from '../isearch/core.js';
import {ensureSubtitleSchema} from '../subtitles/store.js';
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE documents(movie_id INTEGER,part INTEGER,hash TEXT,text TEXT,excerpt TEXT,embedding BLOB,PRIMARY KEY(movie_id,part));CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT)');
 const movies=Array.from({length:20},(_,i)=>({id:i+1,title:`Film ${i+1}`,country:i===19?'Sweden':'France'}));
 const put=db.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?)');
 for(const movie of movies){const text=movie.id===20?'An isolated widow wanders by the sea.':'An unrelated city story.';const vector=Float32Array.from(movie.id===20?[0.6,0.8]:[0.9,0.1]);put.run(movie.id,0,'hash-'+movie.id,text,text,Buffer.from(vector.buffer));}
 const meta={model:MODEL_KEY,builtAt:'first',ready:'true'};return {db,movies,meta};
}
test('quoted short dialogue is retrieved outside the semantic shortlist and obeys filters',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:',{semanticLimit:1,lexicalLimit:1});
 try{
  ensureSubtitleSchema(db);
  const text='Good morning, sir.';
  db.prepare('INSERT INTO subtitle_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(20,'source',0,'quote',text,text,Buffer.from(Float32Array.from([-0.9,0]).buffer),1000,5000,'en','https://example.com/subtitle','human');
  Object.assign(meta,{subtitleModel:MODEL_KEY,subtitlesBuiltAt:'quotes'});retrieval.sync(db,meta);
  const found=retrieval.select(db,'"Good morning"',[1,0],movies);
  assert.equal(rank('"Good morning"',[1,0],found.docs,found.movies).results[0].id,20);
  const direct=retrieval.selectDialogue(db,'"Good morning"',movies);
  assert.equal(rank('"Good morning"',[1,0],direct.docs,direct.movies).results[0].id,20);
  assert.equal(retrieval.selectDialogue(db,'"the"',movies).docs.length,0);
  assert.equal(retrieval.selectDialogue(db,'"Good morning"',movies.slice(0,5)).docs.length,0);
  const filtered=retrieval.select(db,'"Good morning"',[1,0],movies.slice(0,5));
  assert.equal(rank('"Good morning"',[1,0],filtered.docs,filtered.movies).matched,0);
 }finally{retrieval.close();db.close();}
});

test('plot route keeps weak plot candidates independent of stronger subtitle mentions and honors filters',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:');
 try{
  db.prepare('UPDATE documents SET embedding=? WHERE movie_id=20').run(Buffer.from(Float32Array.from([0.1,0.99]).buffer));
  retrieval.sync(db,meta);
  const result=retrieval.selectPlots(db,'remembered story',[1,0],movies,{limit:20});
  assert.ok(result.candidates.some(row=>row.id===20));assert.equal(result.stats.totalPlotPassages,20);
  assert.ok(result.candidates.every(row=>row.route==='plot-semantic'));
  const scope=retrieval.selectPlots(db,'remembered story',[1,0],movies.slice(0,5));
  assert.ok(scope.candidates.every(row=>row.id<=5));
  assert.throws(()=>retrieval.selectPlots(db,'query',[1,0],movies,{limit:0}));
 }finally{retrieval.close();db.close();}
});

test('plot text retrieval rescues a weak vector, scopes before limiting, and refreshes after edits',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:');
 try{
  retrieval.sync(db,meta);
  let found=retrieval.selectPlots(db,'isolated widow',[1,0],movies,{limit:1,lexicalLimit:1});
  assert.ok(found.candidates.some(row=>row.id===20&&row.route==='plot-lexical'));
  const scope=[...movies.slice(0,4),movies[19]];
  db.prepare("UPDATE documents SET excerpt='An isolated widow isolated widow',hash='outside' WHERE movie_id=19").run();
  meta.builtAt='outside';retrieval.sync(db,meta);
  found=retrieval.selectPlots(db,'isolated widow',[1,0],scope,{limit:1,lexicalLimit:1});
  assert.ok(found.candidates.some(row=>row.id===20));assert.ok(found.candidates.every(row=>scope.some(movie=>movie.id===row.id)));
  db.prepare("UPDATE documents SET excerpt='A violet orchestra',hash='changed' WHERE movie_id=20").run();
  meta.builtAt='changed';retrieval.sync(db,meta);
  found=retrieval.selectPlots(db,'violet orchestra',[1,0],scope,{limit:1,lexicalLimit:1});
  assert.ok(found.candidates.some(row=>row.id===20&&row.plot==='A violet orchestra'));
  found=retrieval.selectPlots(db,'isolated widow',[1,0],scope,{limit:1,lexicalLimit:1});
  assert.ok(found.candidates.every(row=>row.id!==20));
 }finally{retrieval.close();db.close();}
});

test('plot clue candidates require nearby words in a plot and respect eligible works',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:');
 try{
  const update=db.prepare('UPDATE documents SET excerpt=?,hash=? WHERE movie_id=?');
  update.run('A new planet threatens to collide with Earth.','collision',20);
  update.run('Earth is full of mysteries.','earth-only',19);
  update.run('A planet is heading directly toward Earth.','duplicate-work',18);
  movies[17].workId=20;
  retrieval.sync(db,meta);
  const query='movie about a planet approaching our Earth with catastrophic consequences';
  const found=retrieval.selectPlotClues(db,query,movies);
  assert.equal(found.length,1);
  assert.ok([18,20].includes(found[0].id));
  assert.match(found[0].plot,/planet.*Earth/);
  assert.deepEqual(retrieval.selectPlotClues(db,query,movies.slice(0,5)),[]);
 }finally{retrieval.close();db.close();}
});

test('single-word topics search plots independently of subtitle updates and preserve exact titles and filters',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:');
 try{
  movies[19].title='Uncle';db.prepare('UPDATE documents SET embedding=? WHERE movie_id=20').run(Buffer.from(Float32Array.from([0.1,0.99]).buffer));
  ensureSubtitleSchema(db);db.prepare('INSERT INTO subtitle_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(1,'source',0,'sub','My uncle is here.','My uncle is here.',Buffer.from(Float32Array.from([1,0]).buffer),0,1000,'en','https://example.com','human');
  Object.assign(meta,{subtitleModel:MODEL_KEY,subtitlesBuiltAt:'first-subs'});retrieval.sync(db,meta);
  assert.equal(retrieval.syncPlots(db,{...meta,subtitlesBuiltAt:'new-subs'}),false);
  const selected=retrieval.selectTopic(db,'uncle',[1,0],movies);
  assert.ok(selected.docs.every(doc=>doc.source!=='subtitle'));
  assert.equal(rank('uncle',[1,0],selected.docs,selected.movies).results[0].id,20);
  assert.ok(retrieval.selectTopic(db,'uncle',[1,0],movies.slice(0,5)).docs.every(doc=>doc.movieId<=5));
  db.prepare("UPDATE documents SET text='A violet garden',excerpt='A violet garden',hash='changed' WHERE movie_id=2").run();
  assert.equal(retrieval.syncPlots(db,{...meta,builtAt:'new-plots',subtitlesBuiltAt:'new-subs'}),true);
  assert.ok(retrieval.selectTopic(db,'violet',[1,0],[movies[1]]).docs.some(doc=>doc.excerpt==='A violet garden'));
 }finally{retrieval.close();db.close();}
});

test('compact vector quantization preserves semantic scores closely',()=>{
 const a=Float32Array.from({length:384},(_,i)=>Math.sin(i*0.7)),b=Float32Array.from({length:384},(_,i)=>Math.cos(i*0.11));
 for(const vector of [a,b]){const norm=Math.hypot(...vector);for(let i=0;i<vector.length;i++)vector[i]/=norm;}
 const qa=quantize(a),qb=quantize(b);let original=0,compact=0;
 for(let i=0;i<a.length;i++){original+=a[i]*b[i];compact+=qa.bytes[i]*qb.bytes[i]*qa.scale*qb.scale;}
 assert.ok(Math.abs(original-compact)<0.002);assert.equal(qa.bytes.byteLength,a.byteLength/4);
});

test('literal clue retrieval adds candidates without replacing semantic matches or leaking filtered films',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:',{semanticLimit:1,lexicalLimit:1});
 try{
  const put=db.prepare('UPDATE documents SET text=?,excerpt=?,embedding=? WHERE movie_id=?');
  put.run('A family argues after a sex change operation.','A family argues after a sex change operation.',Buffer.from(Float32Array.from([0.4,0]).buffer),20);
  put.run('An unrelated story.','An unrelated story.',Buffer.from(Float32Array.from([0.99,0]).buffer),1);
  retrieval.sync(db,meta);
  const found=retrieval.select(db,'a man dies from sex change operation',[1,0],movies);
  assert.ok(found.docs.some(doc=>doc.movieId===1));
  assert.ok(found.docs.some(doc=>doc.movieId===20));
  assert.ok(found.phrases.includes('sex change operation'));
  const scoped=retrieval.select(db,'a man dies from sex change operation',[1,0],movies.slice(0,5));
  assert.ok(scoped.docs.every(doc=>doc.movieId<=5));
 }finally{retrieval.close();db.close();}
});

test('a film shortlisted by dialogue also supplies its plot for story ranking',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:',{semanticLimit:1,lexicalLimit:1});
 try{
  const plot='Expatriates escape Nazis in Morocco.';
  db.prepare('UPDATE documents SET text=?,excerpt=?,embedding=? WHERE movie_id=1').run(plot,plot,Buffer.from(Float32Array.from([0.55,0]).buffer));
  ensureSubtitleSchema(db);
  const line='I visited Morocco.';
  db.prepare('INSERT INTO subtitle_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(1,'source',0,'sub-1',line,line,Buffer.from(Float32Array.from([0.95,0]).buffer),1000,5000,'en','https://example.com/subtitle','human');
  Object.assign(meta,{subtitleModel:MODEL_KEY,subtitlesBuiltAt:'first'});retrieval.sync(db,meta);
  const found=retrieval.select(db,'expatriates escape Nazis in Morocco',[1,0],movies);
  assert.ok(found.docs.some(doc=>doc.movieId===1&&doc.source==='subtitle'));
  assert.ok(found.docs.some(doc=>doc.movieId===1&&doc.source!=='subtitle'&&doc.excerpt===plot));
  const filtered=retrieval.select(db,'expatriates escape Nazis in Morocco',[1,0],movies.slice(1));
  assert.ok(filtered.docs.every(doc=>doc.movieId!==1));
 }finally{retrieval.close();db.close();}
});

test('incremental dialogue frequencies match a full rebuild through edits, removals and legacy migration',()=>{
 const {db,meta}=fixture(),folder=mkdtempSync(join(tmpdir(),'frame-frequency-')),path=join(folder,'cache.sqlite');
 let retrieval=createRetrieval(path);
 const inspection=new DatabaseSync(path);
 try{
  ensureSubtitleSchema(db);
  const insert=db.prepare('INSERT INTO subtitle_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  const add=(movie,part,text)=>insert.run(movie,'source',part,`${movie}-${part}-${text}`,text,text,
   Buffer.from(Float32Array.from([1,0]).buffer),1000,5000,'en','','human');
  add(1,0,'Café violin violin.');add(1,1,'CAFE violin, cello.');add(2,0,'Violin déjà-vu.');
  Object.assign(meta,{subtitleModel:MODEL_KEY,subtitlesBuiltAt:'1'});
  const verify=()=>{
   const expected=inspection.prepare(`SELECT term,count(*) films FROM
    (SELECT v.term,p.movie_id FROM vocabulary v JOIN passages p ON p.id=v.doc
     WHERE v.col='dialogue' GROUP BY v.term,p.movie_id) GROUP BY term ORDER BY term`).all();
   assert.deepEqual(inspection.prepare('SELECT * FROM subtitle_df ORDER BY term').all(),expected);
  };
  retrieval.sync(db,meta);verify();
  assert.equal(inspection.prepare("SELECT films FROM subtitle_df WHERE term='violin'").get().films,2);
  // Keep an unchanged film in the corpus while another film's overlapping passages change.
  db.prepare("UPDATE subtitle_documents SET excerpt='Piano piano',hash='changed' WHERE movie_id=1 AND part=0").run();
  meta.subtitlesBuiltAt='2';retrieval.sync(db,meta);verify();
  db.exec('DELETE FROM subtitle_documents WHERE movie_id=1 AND part=1');
  meta.subtitlesBuiltAt='3';retrieval.sync(db,meta);verify();
  db.exec('UPDATE subtitle_documents SET movie_id=3 WHERE movie_id=2');
  meta.subtitlesBuiltAt='4';retrieval.sync(db,meta);verify();
  db.exec('DELETE FROM subtitle_documents WHERE movie_id=1');
  meta.subtitlesBuiltAt='5';retrieval.sync(db,meta);verify();
  assert.equal(inspection.prepare("SELECT films FROM subtitle_df WHERE term='piano'").get(),undefined);
  // An existing cache upgrades its statistics without a source generation change.
  retrieval.close();retrieval=null;
  inspection.exec("DELETE FROM metadata WHERE key='subtitleStats';DELETE FROM subtitle_terms;UPDATE subtitle_df SET films=999");
  retrieval=createRetrieval(path);assert.equal(retrieval.sync(db,meta),true);verify();
  assert.equal(retrieval.sync(db,meta),false);
  // A still-running older worker may have advanced the cache without term pairs.
  inspection.exec("UPDATE metadata SET value='old-worker' WHERE key='subtitleGeneration';DELETE FROM subtitle_terms;UPDATE subtitle_df SET films=999");
  meta.subtitlesBuiltAt='old-worker';assert.equal(retrieval.sync(db,meta),true);verify();
  meta.subtitleModel='incompatible';retrieval.sync(db,meta);verify();
  assert.equal(inspection.prepare('SELECT count(*) n FROM subtitle_terms').get().n,0);
 }finally{retrieval?.close();inspection.close();db.close();rmSync(path);rmdirSync(folder);}
});
test('semantic candidates preserve meaning-only matches and country preference without lexical overlap',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:',{semanticLimit:1,lexicalLimit:1});
 try{
  retrieval.sync(db,meta);const found=retrieval.select(db,'a Swedish film about a lonely woman on the coast',Float32Array.from([0.5,0.866]),movies);
  assert.ok(found.docs.some(doc=>doc.movieId===20));assert.equal(found.stats.compactVectorBytes,40);
  assert.equal(rank('a lonely woman on the coast in Sweden',[0.5,0.866],found.docs,found.movies,150,{interpretation:found.interpretation}).results[0].id,20);
 }finally{retrieval.close();db.close();}
});
test('text candidates include low-semantic exact dialogue and rare reworded dialogue with global corpus statistics',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:',{semanticLimit:1,lexicalLimit:10});
 try{
  ensureSubtitleSchema(db);const insert=db.prepare('INSERT INTO subtitle_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  for(const movie of movies){const text=movie.id===20?"They're coming to get you, Barbra. Archie Leach said that to me last week.":'The last man said that to me during a long conversation.';insert.run(movie.id,'source',0,'sub-'+movie.id,text,text,Buffer.from(Float32Array.from([0.1,0]).buffer),1000,5000,'en','https://example.com/subtitle','human');}
  Object.assign(meta,{subtitleModel:MODEL_KEY,subtitlesBuiltAt:'sub-first'});retrieval.sync(db,meta);
  for(const query of ["They're coming to get you Barbara",'The last man who said that to me was Archie Leach']){
   const found=retrieval.select(db,query,[1,0],movies);
   const result=rank(query,[1,0],found.docs,found.movies,150,{interpretation:found.interpretation,dialogueCorpus:found.dialogueCorpus});
   assert.equal(result.results[0].id,20);assert.equal(result.results[0].source,'subtitle');assert.equal(found.dialogueCorpus.filmCount,20);
  }
 }finally{retrieval.close();db.close();}
});
test('filters apply before text candidate limits, and updates/removals keep FTS and vectors in sync',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:',{semanticLimit:1,lexicalLimit:1});
 try{
  assert.equal(retrieval.isBuilt(),false);retrieval.sync(db,meta);assert.equal(retrieval.isBuilt(),true);assert.equal(retrieval.sync(db,meta),false);
  let found=retrieval.select(db,'unrelated city',[1,0],[movies[10]]);assert.ok(found.docs.length);assert.ok(found.docs.every(doc=>doc.movieId===11));
  db.prepare('DELETE FROM documents WHERE movie_id=?').run(11);db.prepare("UPDATE documents SET text='new rareword',excerpt='new rareword',hash='updated' WHERE movie_id=20").run();meta.builtAt='second';assert.equal(retrieval.sync(db,meta),true);
  found=retrieval.select(db,'new rareword',[1,0],[movies[19]]);assert.equal(found.docs[0].excerpt,'new rareword');
  found=retrieval.select(db,'unrelated city',[1,0],[movies[10]]);assert.equal(found.docs.length,0);
  db.prepare('UPDATE documents SET movie_id=11 WHERE movie_id=20').run();meta.builtAt='third';retrieval.sync(db,meta);
  found=retrieval.select(db,'new rareword',[1,0],[movies[10]]);assert.equal(found.docs[0].movieId,11);
  assert.equal(retrieval.select(db,'unrelated city',[1,0],[]).docs.length,0);
 }finally{retrieval.close();db.close();}
});
test('a warm search worker sees subtitles added by the separate cache builder',()=>{
 const {db,movies,meta}=fixture(),folder=mkdtempSync(join(tmpdir(),'frame-cache-'));
 const path=join(folder,'candidates.sqlite');
 const worker=createRetrieval(path);
 let builder;
 try{
  worker.sync(db,meta);
  const movie=movies[0],query='Bring the silver violin';
  assert.ok(worker.select(db,query,[1,0],[movie]).docs.every(doc=>doc.source!=='subtitle'));
  ensureSubtitleSchema(db);
  db.prepare('INSERT INTO subtitle_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(
   movie.id,'source',0,'new-subtitle',query,query,Buffer.from(Float32Array.from([0.1,0]).buffer),
   1000,5000,'en','https://example.com/subtitle','human');
  Object.assign(meta,{subtitleModel:MODEL_KEY,subtitlesBuiltAt:'new-subtitle'});
  builder=createRetrieval(path);
  assert.equal(builder.sync(db,meta),true);
  assert.equal(worker.sync(db,meta),false);
  assert.ok(worker.select(db,query,[1,0],[movie]).docs.some(doc=>doc.source==='subtitle'&&doc.excerpt===query));
 }finally{
  builder?.close();worker.close();db.close();rmSync(path);rmSync(path+'.vectors',{force:true});rmdirSync(folder);
 }
});

test('vector snapshots preserve results and fall back safely after corruption or a generation change',()=>{
 const {db,movies,meta}=fixture(),folder=mkdtempSync(join(tmpdir(),'frame-vectors-')),path=join(folder,'cache.sqlite');
 let retrieval=createRetrieval(path);
 try{
  retrieval.sync(db,meta);
  const first=retrieval.select(db,'isolated widow',[0.6,0.8],movies);
  const expected=rank('isolated widow',[0.6,0.8],first.docs,first.movies);
  assert.equal(first.stats.loadedFromSnapshot,false);
  retrieval.close();retrieval=createRetrieval(path);retrieval.sync(db,meta);
  const restored=retrieval.select(db,'isolated widow',[0.6,0.8],movies);
  assert.equal(restored.stats.loadedFromSnapshot,true);
  assert.deepEqual(rank('isolated widow',[0.6,0.8],restored.docs,restored.movies),expected);
  retrieval.close();
  writeFileSync(path+'.vectors','corrupted snapshot');
  retrieval=createRetrieval(path);retrieval.sync(db,meta);
  assert.equal(retrieval.select(db,'isolated widow',[0.6,0.8],movies).stats.loadedFromSnapshot,false);
  db.prepare("UPDATE documents SET hash='new-generation',text='violet candle',excerpt='violet candle' WHERE movie_id=20").run();
  meta.builtAt='new-generation';retrieval.sync(db,meta);
  const changed=retrieval.select(db,'violet candle',[0.6,0.8],movies);
  assert.equal(changed.stats.loadedFromSnapshot,false);
  assert.equal(changed.docs.find(d=>d.movieId===20).excerpt,'violet candle');
 }finally{retrieval.close();db.close();rmSync(path);rmSync(path+'.vectors',{force:true});rmdirSync(folder);}
});

test('exact and synonym title candidates survive outside the small semantic shortlist',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:',{semanticLimit:1,lexicalLimit:1});movies[19].title='Red Serpent';
 try{retrieval.sync(db,meta);const found=retrieval.select(db,'red snake',[1,0],movies);assert.ok(found.docs.some(doc=>doc.movieId===20));}finally{retrieval.close();db.close();}
});
test('text ranking limits cannot be filled by films outside a larger filtered scope',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:',{semanticLimit:1,lexicalLimit:1});
 try{
  db.prepare("UPDATE documents SET text=?,excerpt=?,hash='outside' WHERE movie_id=19").run('isolated widow '.repeat(20),'isolated widow '.repeat(20));
  retrieval.sync(db,meta);const scope=[...movies.slice(0,4),movies[19]],found=retrieval.select(db,'isolated widow',[1,0],scope);
  assert.ok(found.docs.some(doc=>doc.movieId===20));assert.ok(found.docs.every(doc=>scope.some(movie=>movie.id===doc.movieId)));
 }finally{retrieval.close();db.close();}
});
test('disk reads skip only plot passages provably below the floor and retain exact titles',()=>{
 const {db,movies,meta}=fixture(),retrieval=createRetrieval(':memory:');
 try{
  const setVector=db.prepare('UPDATE documents SET embedding=? WHERE movie_id=?');
  setVector.run(Buffer.from(Float32Array.from([0.15,0.98]).buffer),1);
  setVector.run(Buffer.from(Float32Array.from([0.3201,0.98]).buffer),2);
  setVector.run(Buffer.from(Float32Array.from([0.1,0.98]).buffer),3);
  setVector.run(Buffer.from(Float32Array.from([0.3,0.95]).buffer),4);
  ensureSubtitleSchema(db);
  const dialogue='Bring me the last red candle.';
  db.prepare('INSERT INTO subtitle_documents VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(
   4,'source',0,'sub-4',dialogue,dialogue,Buffer.from(Float32Array.from([-0.99,0]).buffer),
   1000,5000,'en','https://example.com/subtitle','human');
  Object.assign(meta,{subtitleModel:MODEL_KEY,subtitlesBuiltAt:'sub-first'});
  movies[2].title='Isolated widow';
  retrieval.sync(db,meta);
  const found=retrieval.select(db,'isolated widow',[1,0],movies.slice(0,3));
  assert.deepEqual(found.docs.map(doc=>doc.movieId),[2,3]);
  assert.equal(found.stats.skippedPassageReads,1);
  const result=rank('isolated widow',[1,0],found.docs,found.movies);
  assert.deepEqual(result.results.map(row=>row.id),[3,2]);
  const mixed=retrieval.select(db,dialogue,[1,0],movies.slice(3,4));
  assert.equal(mixed.docs.length,2);
  const remembered=rank(dialogue,[1,0],mixed.docs,mixed.movies);
  assert.equal(remembered.results.length,1);
  assert.ok(remembered.results[0].reasons.includes('Exact dialogue match'));
 }finally{retrieval.close();db.close();}
});
