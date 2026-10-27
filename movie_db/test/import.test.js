import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, importMovies } from '../core/database.js';
const provider = { id: 'test', name: 'Test', website: 'https://example.com' };
const movie = (extra = {}) => ({providerId:'test',providerMovieId:'1',title:'Movie',year:1924,director:'Director',watchUrl:'https://example.com/watch',sourceUrl:'https://example.com/movie',checkedAt:'2026-10-27T00:00:00Z',offers:[],...extra});
const count = (db, table) => db.prepare(`SELECT count(*) n FROM ${table}`).get().n;
test('reimport updates stable identity, preserves missing metadata, skips stale snapshots', () => {
 const db=openDatabase(':memory:');
 try {
  assert.equal(importMovies(db,provider,[movie()]).inserted,1);
  assert.equal(importMovies(db,provider,[movie({title:'Corrected',director:null})]).updated,1);
  assert.equal(count(db,'movies'),1);
  assert.equal(db.prepare('SELECT director FROM movies').get().director,'Director');
  assert.equal(importMovies(db,provider,[movie({checkedAt:'2026-10-26T00:00:00Z'})]).skipped,1);
  assert.equal(db.prepare('SELECT title FROM movies').get().title,'Corrected');
 } finally { db.close(); }
});
test('bad batches and duplicate IDs cause no writes', () => {
 const db=openDatabase(':memory:');
 try {
  assert.throws(()=>importMovies(db,provider,[movie(),movie({providerMovieId:'2',year:'bad'})]),/year/);
  assert.equal(count(db,'movies'),0); assert.equal(count(db,'providers'),0);
  assert.throws(()=>importMovies(db,provider,[movie(),movie()]),/Duplicate/);
 } finally { db.close(); }
});
test('database failure rolls back complete batch', () => {
 const db=openDatabase(':memory:');
 try {
  db.exec("CREATE TRIGGER reject_title BEFORE INSERT ON movies WHEN NEW.title='Reject' BEGIN SELECT RAISE(ABORT,'Rejected'); END");
  assert.throws(()=>importMovies(db,provider,[movie(),movie({providerMovieId:'2',title:'Reject'})]),/Rejected/);
  assert.equal(count(db,'movies'),0); assert.equal(count(db,'provider_movies'),0); assert.equal(count(db,'providers'),0);
 } finally { db.close(); }
});
test('another provider uses shared importer without merging title matches', () => {
 const db=openDatabase(':memory:');
 try {
  importMovies(db,provider,[movie()]);
  importMovies(db,{...provider,id:'second'},[movie({providerId:'second'})]);
  assert.equal(count(db,'movies'),2); assert.equal(count(db,'providers'),2);
 } finally { db.close(); }
});
test('availability uses explicit offers, never production country', () => {
 const db=openDatabase(':memory:');
 try {
  importMovies(db,provider,[movie({country:'France'})]); assert.equal(count(db,'availability'),0);
  importMovies(db,provider,[movie({offers:[{countryCode:'US',accessType:'subscription',url:'https://example.com/watch'}]})]);
  assert.equal(count(db,'availability'),1);
  importMovies(db,provider,[movie()]); assert.equal(count(db,'availability'),0);
  assert.throws(()=>importMovies(db,provider,[movie({offers:[{countryCode:'USA',accessType:'subscription',url:'https://example.com'}]})]),/countryCode/);
 } finally { db.close(); }
});
