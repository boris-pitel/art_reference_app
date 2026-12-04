import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseDetails, durationSeconds, fetchCatalogue, catalogueOnly } from '../providers/criterion/parse.js';
import { readExport, normalize, provider } from '../providers/criterion/index.js';
import { openDatabase, importMovies } from '../core/database.js';

const item = {mediaid:'abcd1234',title:'A Film',contentType:'film',duration:65,release_date:'1980-01-01'};
const script = value => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const movie = {'@type':'Movie',name:'A Film',url:'https://www.criterionchannel.com/films/abcd1234/a-film',datePublished:'1980-01-01',duration:'PT1M5S',genre:['Drama'],inLanguage:['French'],countryOfOrigin:{name:'France'},actor:[{name:'Actor'}],description:'A synopsis',image:'https://example.com/image.jpg'};
const video = {'@type':'VideoObject',director:[{name:'Director'}],uploadDate:'2026-01-01'};
test('404 details retain only evidenced catalogue fields and a labelled search fallback', () => {
  const row = catalogueOnly(item,'2026-10-27T00:00:00Z');
  assert.equal(row.year,1980); assert.equal(row.durationSeconds,65);
  assert.equal(row.description,null); assert.equal(row.posterUrl,null);
  assert.match(row.detailsStatus,/catalogue_only/); assert.match(row.watchUrl,/\/search\?q=/);
  assert.deepEqual(row.offers,[]);
});
test('Criterion metadata preserves film year, exact seconds and separate languages', () => {
  const row = parseDetails(script(movie)+script(video),item,'2026-10-27T00:00:00Z');
  assert.equal(row.year,1980); assert.equal(row.durationSeconds,65); assert.equal(row.director,'Director');
  assert.deepEqual(row.spokenLanguages,['French']); assert.equal(row.subtitles,null); assert.deepEqual(row.offers,[]);
  assert.equal(durationSeconds('PT3H5M18S'),11118); assert.equal(durationSeconds('PT0S'),null);
  assert.throws(()=>parseDetails(script({...movie,url:'https://www.criterionchannel.com/films/other/wrong'})+script(video),item,''),/identity/);
  assert.throws(()=>parseDetails('<title>Geo Block</title>',item,''),/region block/);
});
test('multipart film has video metadata, unknown duration and original catalogue year', () => {
  const row = parseDetails(script({...video,name:'Multipart',url:'https://www.criterionchannel.com/series/abcd1234/multipart',duration:'PT0S'}),{...item,contentType:'series',duration:0},'2026-10-27T00:00:00Z');
  assert.equal(row.year,1980); assert.equal(row.durationSeconds,null); assert.equal(row.rawSource.movie,null);
});
test('Brief Encounters retains its original year across Criterion collection and reimport', () => {
  const listing = {...item, mediaid:'QwKskvpe', title:'Brief Encounters', release_date:'2023-01-01'};
  const detail = {...movie, name:listing.title, url:'https://www.criterionchannel.com/films/QwKskvpe/brief-encounters', datePublished:listing.release_date};
  assert.equal(catalogueOnly(listing,'').year,1967);
  assert.equal(parseDetails(script(detail)+script(video),listing,'').year,1967);
  assert.equal(normalize({providerMovieId:listing.mediaid,year:2023}).year,1967);
});
test('catalogue pagination reconciles unique IDs and rejects loops, duplicates and changing totals', async () => {
  const first = {items:[item],total:2,paging:{next_pagination_key:'next'}};
  const second = {items:[{...item,mediaid:'second'}],total:2,paging:{}};
  const result = await fetchCatalogue(async key => key ? second : first);
  assert.equal(result.items.length,2);
  await assert.rejects(()=>fetchCatalogue(async()=>first),/Duplicate|Repeated/);
  await assert.rejects(()=>fetchCatalogue(async key=>key ? {...second,total:3} : first),/changed/);
  await assert.rejects(()=>fetchCatalogue(async()=>({...first,paging:{}})),/incomplete/);
});
test('trial or incomplete exports cannot be imported', () => {
  const payload = {providerId:'criterion',records:[{}],expectedTotal:1,complete:false,errors:[]};
  assert.equal(readExport(payload).length,1);
  assert.throws(()=>readExport(payload,{forImport:true}),/incomplete/);
  assert.equal(readExport({...payload,complete:true},{forImport:true}).length,1);
  assert.throws(()=>readExport({...payload,complete:true,expectedTotal:2},{forImport:true}),/incomplete/);
});
test('new metadata persists through shared importer and reimport remains idempotent', () => {
  const db = openDatabase(':memory:');
  try {
    const row = normalize(parseDetails(script(movie)+script(video),item,'2026-10-27T00:00:00Z'));
    importMovies(db,provider,[row]); importMovies(db,provider,[row]);
    const stored = db.prepare('SELECT * FROM movies').get();
    assert.equal(stored.duration_seconds,65); assert.equal(stored.genres_json,'["Drama"]');
    assert.equal(stored.spoken_languages_json,'["French"]'); assert.equal(stored.subtitles,null);
    assert.equal(db.prepare('SELECT count(*) n FROM movies').get().n,1);
    assert.equal(db.prepare('SELECT count(*) n FROM availability').get().n,0);
  } finally { db.close(); }
});
test('version 1 databases migrate without losing existing movies', () => {
  const folder = mkdtempSync(join(tmpdir(),'criterion-migration-'));
  const path = join(folder,'old.sqlite');
  let db;
  try {
    db = openDatabase(path);
    for (const column of ['duration_seconds','genres_json','spoken_languages_json','subtitles','content_type','season_count']) db.exec(`ALTER TABLE movies DROP COLUMN ${column}`);
    db.exec("INSERT INTO movies(title,year) VALUES('Existing Klassiki film',1924); PRAGMA user_version=1");
    db.close(); db = openDatabase(path);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,3);
    const existing = db.prepare('SELECT * FROM movies').get();
    assert.equal(existing.title,'Existing Klassiki film'); assert.equal(existing.duration_seconds,null);
    assert.equal(existing.content_type,'film'); assert.equal(existing.season_count,null);
  } finally { db?.close(); rmSync(folder,{recursive:true,force:true}); }
});
