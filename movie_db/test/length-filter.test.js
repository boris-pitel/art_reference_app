import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesLength,movieMinutes} from '../public/catalogue.js';
import {filterMovies} from '../isearch/core.js';

test('movie length prefers exact duration, then listed runtime',()=>{
 assert.equal(movieMinutes({duration_seconds:1500,runtime_minutes:90}),25);
 assert.equal(movieMinutes({runtime_minutes:90}),90);
 assert.equal(movieMinutes({runtime_minutes:0}),null);
});

test('length ranges include their upper bound and exclude the lower one',()=>{
 assert.equal(matchesLength({runtime_minutes:40},'short'),true);
 assert.equal(matchesLength({runtime_minutes:41},'short'),false);
 assert.equal(matchesLength({runtime_minutes:41},'40-75'),true);
 assert.equal(matchesLength({runtime_minutes:100},'75-100'),true);
 assert.equal(matchesLength({runtime_minutes:200},'over-180'),true);
 assert.equal(matchesLength({runtime_minutes:200},''),true);
});

test('films tagged as shorts without a runtime count as shorts, not as unknown',()=>{
 const tagged={genres_json:JSON.stringify(['Shorts'])},untagged={genres_json:'[]'};
 assert.equal(matchesLength(tagged,'short'),true);
 assert.equal(matchesLength(tagged,'unknown'),false);
 assert.equal(matchesLength(untagged,'unknown'),true);
 assert.equal(matchesLength(untagged,'short'),false);
 assert.equal(matchesLength({runtime_minutes:120,genres_json:JSON.stringify(['Short'])},'short'),false);
});

test('the catalogue filter applies the length range',()=>{
 const movies=[{id:1,title:'A',runtime_minutes:12},{id:2,title:'B',runtime_minutes:95},{id:3,title:'C'}];
 assert.deepEqual(filterMovies(movies,{length:'short'}).map(m=>m.id),[1]);
 assert.deepEqual(filterMovies(movies,{length:'unknown'}).map(m=>m.id),[3]);
 assert.equal(filterMovies(movies,{}).length,3);
});
