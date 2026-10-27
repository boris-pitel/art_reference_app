import test from 'node:test';
import assert from 'node:assert/strict';
import {inventory, normalizeSnapshot, scope} from '../providers/filmin_pt/parse.js';
import {readExport} from '../providers/filmin_pt/index.js';
const item = {url:'https://www.filmin.pt/filme/example',title:'Example',director:'Director',summary:'Só para subscritores\n2025 · 1h 22min\n\nA film synopsis.'};
const checkedAt = '2026-10-27T12:00:00.000Z';
test('Filmin translates explicit production and language facts without inventing offers', () => {
  const row = normalizeSnapshot(item, {item,canonical:item.url,title:item.title,checkedAt,hero:'2025 · 1h 22min',details:'Sinopse\nA film synopsis.\nMais informação\nCredits',fullRendered:true,lists:['Países: Portugal, Alemanha','Áudio\nPortuguês (Original)\nLegendas\nInglês','Realização: A Director']});
  assert.equal(row.country,'Portugal / Germany'); assert.equal(row.runtimeMinutes,82); assert.equal(row.year,2025);
  assert.deepEqual(row.spokenLanguages,['Portuguese']); assert.equal(row.subtitles,'English'); assert.equal(row.description,'A film synopsis.'); assert.deepEqual(row.offers,[]);
});
test('Filmin missing details require recorded evidence and retain catalogue facts', () => {
  assert.throws(() => normalizeSnapshot(item,null),/evidence/);
  const row=normalizeSnapshot(item,null,{checkedAt,reason:'Blocked detail page'});
  assert.equal(row.detailsStatus,'catalogue_only'); assert.equal(row.country,null); assert.equal(row.director,'Director'); assert.equal(row.runtimeMinutes,82); assert.equal(row.description,'A film synopsis.');
});
test('Filmin indexed metadata keeps synopsis from catalogue and provenance', () => {
  const row=normalizeSnapshot(item,{item,canonical:item.url,title:item.title,checkedAt,hero:'2025 · 82min',details:'Official indexed film metadata',lists:['Países: Portugal'],sourceMethod:'public_indexed_page',sourceAge:'2 weeks ago'});
  assert.equal(row.description,'A film synopsis.'); assert.equal(row.detailsStatus,'indexed_details'); assert.equal(row.rawSource.snapshot.sourceAge,'2 weeks ago'); assert.equal(row.cast,null);
});
test('Filmin discovery rejects duplicates, count mismatches and foreign hosts', () => {
  const payload={providerId:'filmin_pt',scope,complete:true,groups:[{kind:'filme',total:1,items:[item]},{kind:'curta',total:1,items:[{...item,url:'https://www.filmin.pt/curta/example'}]}]};
  assert.equal(inventory(payload).length,2);
  const bad=structuredClone(payload); bad.groups[0].items.push(item); bad.groups[0].total=2; assert.throws(()=>inventory(bad),/Duplicate/);
  bad.groups[0].total=3; assert.throws(()=>inventory(bad),/count/);
  const foreign=structuredClone(payload); foreign.groups[0].items[0].url='https://www.filmin.es/filme/example'; assert.throws(()=>inventory(foreign),/URL/);
});
test('Filmin importer rejects incomplete and unreconciled exports', () => {
  const payload={providerId:'filmin_pt',scope,records:[{}],complete:true,errors:[],expectedTotal:1};
  assert.equal(readExport(payload,{forImport:true}).length,1);
  assert.throws(()=>readExport({...payload,expectedTotal:2},{forImport:true}),/incomplete/);
  assert.throws(()=>readExport({...payload,complete:false},{forImport:true}),/incomplete/);
});
