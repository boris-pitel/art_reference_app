import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanLabel,normalizeMetadata} from '../core/metadata.js';
import {openDatabase,importMovies} from '../core/database.js';
import {repairMetadata,applyRepairs} from '../enrichment/repair-metadata.js';
import {selectInspectedMatch} from '../enrichment/wikidata.js';
test('text repair is reversible and leaves legitimate accented names intact',()=>{
 assert.equal(cleanLabel('JosÃ© Padilha'),'José Padilha');assert.equal(cleanLabel('The  Weight of Water'),'The Weight of Water');
 assert.equal(cleanLabel('Ângela'),'Ângela');assert.equal(cleanLabel('Miklós Jancsó'),'Miklós Jancsó');
});
test('reviewed spelling corrections are guarded by provider ID, listing ID, title, year and old value',()=>{
 const row={providerId:'bfi_classics',providerMovieId:'4121900',title:'The Angelic Conversation',year:1985,director:'Derek Jarmian'};
 assert.equal(normalizeMetadata(row).director,'Derek Jarman');
 for(const extra of [{providerId:'other'},{providerMovieId:'other'},{title:'Other'},{year:1986},{director:'Another Person'}])assert.equal(normalizeMetadata({...row,...extra}).director,extra.director||row.director);
});
test('database repairs are recorded, idempotent, preserve offers and survive source reimports',async()=>{
 const db=openDatabase(':memory:'),provider={id:'bfi_classics',name:'BFI',website:'https://example.com'};
 const row={providerId:provider.id,providerMovieId:'4121900',title:'The Angelic Conversation',year:1985,director:'Derek Jarmian',watchUrl:'https://example.com/watch',sourceUrl:'https://example.com/film',checkedAt:'2026-10-27T00:00:00Z',offers:[{countryCode:'US',accessType:'subscription',url:'https://example.com/watch'}]};
 try{
  importMovies(db,provider,[row]);assert.equal(db.prepare('SELECT director FROM movies').get().director,'Derek Jarman');
  db.prepare('UPDATE movies SET director=?').run('Derek Jarmian');const changes=await repairMetadata(db,provider.id);
  assert.equal(applyRepairs(db,changes),1);assert.equal(applyRepairs(db,changes),0);assert.equal(db.prepare('SELECT count(*) n FROM metadata_corrections').get().n,1);
  importMovies(db,provider,[row]);assert.equal(db.prepare('SELECT director FROM movies').get().director,'Derek Jarman');assert.equal(db.prepare('SELECT count(*) n FROM availability').get().n,1);
 }finally{db.close();}
});
test('film-focused fallback preserves strict identity checks and rejects ambiguity',()=>{
 const row={title:'Bully',year:2001,director:'Larry Clark'};
 const candidate={id:'Q1',names:['Bully'],years:[2001],directors:[{names:['Larry Clark']}],countries:[{label:'United States'}]};
 assert.equal(selectInspectedMatch(row,[candidate]).id,'Q1');
 for(const extra of [{title:'Other'},{year:2002},{director:'Another Director'},{year:null}])assert.equal(selectInspectedMatch({...row,...extra},[candidate]),null);
 assert.equal(selectInspectedMatch(row,[candidate,{...candidate,id:'Q2'}]),null);
});
