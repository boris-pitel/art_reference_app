import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSearchQuery} from '../isearch/query-spelling.js';
import {interpretQuery,rank} from '../isearch/core.js';

test('misspelled descriptions use corrected words consistently and recover Russian origin',()=>{
 const p=prepareSearchQuery('russsian movei about honest tief');
 assert.equal(p.query,'russian movie about honest thief');
 assert.deepEqual(p.corrections,[{from:'russsian',to:'russian'},{from:'movei',to:'movie'},{from:'tief',to:'thief'}]);
 const movies=[{id:1,title:'Story',country:'Russia'},{id:2,title:'Another',country:'United States of America'}];
 const interpretation=interpretQuery(p.query,movies);assert.deepEqual(interpretation.countries,['Russia','Soviet Union']);assert.ok(interpretation.terms.includes('thief'));assert.ok(!interpretation.terms.includes('tief'));
 const docs=movies.map(m=>({movieId:m.id,text:'An honest thief changes his life.',excerpt:'An honest thief changes his life.',vector:[0.6]}));
 assert.equal(rank(p.query,[1],docs,movies).results[0].id,1);
 assert.equal(prepareSearchQuery('a polish moive about an honset thief').query,'a polish movie about an honest thief');
});

test('correct spelling, function words, names, inflections and quoted dialogue are preserved',()=>{
 for(const q of ['russian movie about honest thief','a man dies from sex change operation his step son cries','a film about Kanal and Persona','Dostoevsky','Warsaw uprising fighters hiding in the sewage system','"russsian movei about honest tief"','a man says “honset tief','русский фильм о честном воре']){
  assert.deepEqual(prepareSearchQuery(q),{query:q,corrections:[]},q);
 }
 assert.deepEqual(interpretQuery('a Russian spy in Morocco',[]).countries,[]);
 assert.deepEqual(interpretQuery('a Soviet film',[]).countries,['Soviet Union']);
});
