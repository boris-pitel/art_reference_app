import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase,importMovies} from '../core/database.js';
import {selectMatch,claims} from '../enrichment/wikidata.js';
import {planEnrichment,applyEnrichment} from '../enrichment/core.js';
import {catalogueMatches} from '../enrichment/backfill.js';
const claim=value=>({rank:'normal',mainsnak:{datavalue:{value}}});
const row={id:1,title:'A Film',year:1974,director:'René Director',country:null};
const director={labels:{en:{value:'Rene Director'}}};
const entity={id:'Q1',labels:{en:{value:'A Film'}},claims:{P577:[claim({time:'+1974-01-01T00:00:00Z',precision:9})],P57:[claim({id:'Q2'})]}};
const matched={row,status:'matched',sourceId:'Q1',sourceUrl:'https://www.wikidata.org/wiki/Q1',values:{country:'France'},evidence:{year:1974}};
test('genre arrays and plots fill only missing fields and retain provenance',()=>{
 const {db}=database();try{
 const current=db.prepare('SELECT * FROM movies').get();
 const result={...matched,row:current,values:{genres:['Drama'],description:'A verified synopsis.'}};
 const plan=planEnrichment([result],['genres','description']);
 assert.equal(applyEnrichment(db,plan,'test'),2);
 assert.deepEqual(JSON.parse(db.prepare('SELECT genres_json FROM movies').get().genres_json),['Drama']);
 assert.equal(applyEnrichment(db,plan,'test'),0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM metadata_enrichment').get().n,2);
 assert.deepEqual(planEnrichment([{...result,row:{genres:['Comedy'],description:'Existing'}}],['genres','description'])[0].updates,{});
 }finally{db.close();}
});
test('cross-provider enrichment requires complete identity and unanimous source values',()=>{
 const target={id:1,title:'Film',year:2001,director:'Director',provider_id:'a',genres_json:null,description:null};
 const source={...target,id:2,provider_id:'b',provider_movie_id:'x',source_url:'https://example.com/film',genres_json:'["Drama"]',description:'Plot'};
 assert.equal(catalogueMatches([target,source]).length,2);
 assert.equal(catalogueMatches([{...target,director:null},source]).length,0);
 assert.equal(catalogueMatches([target,{...source,year:2002}]).length,0);
 assert.equal(catalogueMatches([target,source,{...source,id:3,provider_id:'c',genres_json:'["Comedy"]',description:'Other'}]).filter(r=>r.row.id===1).length,0);
});
function database(){
 const db=openDatabase(':memory:');
 const provider={id:'first',name:'First',website:'https://example.com'};
 const movie={providerId:'first',providerMovieId:'1',title:row.title,year:row.year,director:row.director,country:null,watchUrl:'https://example.com/film',sourceUrl:'https://example.com/film',checkedAt:'2026-10-27T00:00:00Z',offers:[]};
 importMovies(db,provider,[movie]);return {db,provider,movie};
}
test('Wikidata matching requires title, precise release year and all listed directors',()=>{
 assert.equal(selectMatch(row,[entity],{Q2:director}).status,'matched');
 for(const changed of [{year:1975},{title:'A Film II'},{director:'Someone Else'},{year:null},{director:'Rene Director, Someone Else'}])assert.equal(selectMatch({...row,...changed},[entity],{Q2:director}).status,'needs-review');
 assert.equal(selectMatch(row,[entity,{...entity,id:'Q3'}],{Q2:director}).status,'needs-review');
});
test('Wikidata ignores deprecated statements and prefers preferred claims',()=>{
 const normal=claim({id:'Q2'}),preferred={...claim({id:'Q3'}),rank:'preferred'},deprecated={...claim({id:'Q4'}),rank:'deprecated'};
 assert.deepEqual(claims({claims:{P57:[normal,preferred,deprecated]}},'P57'),[{id:'Q3'}]);
});
test('enrichment preserves source values, rejects unsupported fields and skips unverified matches',()=>{
 assert.deepEqual(planEnrichment([{...matched,row:{...row,country:'UK'}}],['country'])[0].updates,{});
 assert.deepEqual(planEnrichment([{...matched,status:'needs-review'}],['country'])[0].updates,{});
 assert.throws(()=>planEnrichment([matched],['availability']),/Unsupported/);
});
test('enrichment stores provenance, preserves offers and survives provider reimport without duplicates',()=>{
 const {db,provider,movie}=database();try{
  movie.offers=[{countryCode:'US',accessType:'subscription',url:'https://example.com/watch'}];
  importMovies(db,provider,[movie]);
  const plan=planEnrichment([matched],['country']);
  assert.equal(applyEnrichment(db,plan,'wikidata'),1);
  assert.equal(applyEnrichment(db,plan,'wikidata'),0);
  assert.equal(db.prepare('SELECT country FROM movies').get().country,'France');
  const audit=db.prepare('SELECT * FROM metadata_enrichment').get();assert.equal(audit.source_id,'Q1');assert.equal(JSON.parse(audit.value_json),'France');
  assert.deepEqual({...db.prepare('SELECT country_code,access_type FROM availability').get()},{country_code:'US',access_type:'subscription'});
  importMovies(db,provider,[movie]);assert.equal(db.prepare('SELECT country FROM movies').get().country,'France');
 }finally{db.close();}
});
test('enrichment rechecks missing values at write time and rolls back on invalid batches',()=>{
 const {db}=database();try{
  const plan=planEnrichment([matched],['country']);
  db.prepare('UPDATE movies SET country=?').run('Japan');assert.equal(applyEnrichment(db,plan,'wikidata'),0);
  db.exec('UPDATE movies SET country=NULL');
  assert.throws(()=>applyEnrichment(db,[...plan,{...matched,updates:{unsafe:'bad'}}],'wikidata'),/Invalid/);
  assert.equal(db.prepare('SELECT country FROM movies').get().country,null);
 }finally{db.close();}
});
test('unknown country remains eligible for enrichment and cannot overwrite a known country on import',()=>{
 const {db,provider,movie}=database();try{
  assert.equal(db.prepare('SELECT country FROM movies').get().country,'unknown');
  const plan=planEnrichment([{...matched,row:{...row,country:'unknown'}}],['country']);
  assert.equal(applyEnrichment(db,plan,'wikidata'),1);
  importMovies(db,provider,[{...movie,country:'unknown'}]);
  assert.equal(db.prepare('SELECT country FROM movies').get().country,'France');
 }finally{db.close();}
});
