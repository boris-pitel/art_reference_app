import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cachedTmdbRatings,tmdbRatingSnapshot,saveTmdbRatings,ratingsForWork} from '../core/ratings.js';
import {ratingLabel} from '../public/catalogue.js';
const date='2026-11-14T12:00:00Z';
const snapshot=(id,score=8.123,votes=2517,type='movie',checkedAt=date)=>tmdbRatingSnapshot({id,vote_average:score,vote_count:votes},checkedAt,type);

test('ratings match verified external IDs across aliases without crossing remakes or film/TV identities',()=>{
 const db=new DatabaseSync(':memory:');try{
  assert.deepEqual(ratingsForWork(db,[1]),[]);
  db.exec("CREATE TABLE movie_external_ids(movie_id,source,external_id);INSERT INTO movie_external_ids VALUES (1,'tmdb','movie:7'),(2,'tmdb','movie:7'),(3,'tmdb','movie:8'),(4,'tmdb','tv:7')");
  saveTmdbRatings(db,[snapshot(7),snapshot(8,6.2,20),snapshot(7,7.4,30,'tv')]);
  assert.equal(ratingsForWork(db,[1,2]).length,1);assert.equal(ratingsForWork(db,[2])[0].score,8.123);
  assert.equal(ratingsForWork(db,[3])[0].score,6.2);assert.equal(ratingsForWork(db,[4])[0].score,7.4);
  assert.deepEqual(ratingsForWork(db,[999]),[]);assert.deepEqual(ratingsForWork(db,[1,3]),[]);
 }finally{db.close();}
});

test('newer snapshots replace older ones, repeat imports are idempotent, and zero votes remove a numeric score',()=>{
 const db=new DatabaseSync(':memory:');try{
  assert.equal(saveTmdbRatings(db,[snapshot(7)]),1);assert.equal(saveTmdbRatings(db,[snapshot(7)]),0);
  assert.equal(saveTmdbRatings(db,[snapshot(7,9.9,999,'movie','2026-01-01T00:00:00Z')]),0);
  assert.equal(saveTmdbRatings(db,[snapshot(7,0,0,'movie','2026-11-15T12:00:00Z')]),1);
  const row=db.prepare('SELECT * FROM movie_ratings').get();assert.equal(row.score,null);assert.equal(row.votes,0);
 }finally{db.close();}
});

test('invalid ranges, fractional vote counts and wrong source links cannot partially update a batch',()=>{
 const db=new DatabaseSync(':memory:');try{
  saveTmdbRatings(db,[snapshot(7)]);
  for(const wrong of [{...snapshot(8),score:11},{...snapshot(8),votes:1.5},{...snapshot(8),sourceUrl:'https://example.com/8'},{...snapshot(8),checkedAt:'invalid'}]){
   assert.throws(()=>saveTmdbRatings(db,[snapshot(9),wrong]),/Invalid/);
   assert.equal(db.prepare('SELECT count(*) n FROM movie_ratings').get().n,1);
  }
 }finally{db.close();}
});

test('cached discovery and details ratings retain their actual observation date and media type',()=>{
 const records=cachedTmdbRatings({checkedAt:date,data:{results:[
  {id:7,release_date:'1966-01-01',vote_average:8.123,vote_count:2517},
  {id:7,first_air_date:'2010-01-01',vote_average:7.2,vote_count:20},
  {id:8,release_date:'2000-01-01',vote_average:0,vote_count:0},
  {id:9,release_date:'2000-01-01',vote_average:99,vote_count:10},
 ]}});
 assert.deepEqual(records.map(row=>row.externalId),['movie:7','tv:7','movie:8']);
 assert.equal(records[0].checkedAt,'2026-11-14T12:00:00.000Z');assert.equal(records[2].score,null);
 assert.deepEqual(cachedTmdbRatings({data:{id:7,vote_average:8,vote_count:1}}),[]);
 assert.deepEqual(cachedTmdbRatings({checkedAt:date,data:{results:'not an array'}}),[]);
});

test('rating labels identify source, round for display, include vote count and distinguish missing from unrated',()=>{
 assert.equal(ratingLabel(snapshot(7)),'TMDB 8.1/10 · 2,517 votes');
 assert.equal(ratingLabel(snapshot(7,7,1)),'TMDB 7.0/10 · 1 vote');
 assert.equal(ratingLabel(snapshot(7,0,0)),'TMDB: Not rated yet');
 assert.equal(ratingLabel(undefined),'Rating unavailable');
});
