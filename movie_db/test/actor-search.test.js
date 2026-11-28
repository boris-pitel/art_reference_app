import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createActorSearch} from '../core/actor-search.js';
import {actorIndex,matchesActor} from '../public/catalogue.js';
const movies=[{id:1,cast_text:'Ann; François D’Arcy; Isabelle Huppert'},{id:2,cast_text:'Anna; Francois DArcy; Isabelle Adjani'},{id:3,cast_text:'Anna; Isabelle Huppert; Robert Downey, Jr.'},{id:4,cast_text:null}];
test('actor reverse lookup preserves exact identities, accents, punctuation and partial-name matching',()=>{
 const lookup=createActorSearch(movies),index=actorIndex(movies);
 for(const query of ['Ann','Anna','François','Francois DArcy','Isabelle','Isabelle Huppert','Downey','No such actor'])assert.deepEqual([...lookup.movieIds(query)].sort(),movies.filter(m=>matchesActor(m,query,index)).map(m=>m.id).sort(),query);
 assert.deepEqual([...lookup.movieIds('Ann')],[1]);assert.ok(lookup.hints('isabelle').includes('Isabelle Huppert'));assert.deepEqual(lookup.hints(''),[]);
});
test('actor cache survives restart and invalidates when cast metadata changes',()=>{
 const folder=mkdtempSync(join(tmpdir(),'actors-')),cachePath=join(folder,'actors.json');try{
 createActorSearch(movies,{cachePath}).warm();assert.deepEqual([...createActorSearch(movies,{cachePath}).movieIds('Isabelle Huppert')],[1,3]);
 const updated=movies.map(m=>m.id===1?{...m,cast_text:'Another Actor'}:m);assert.deepEqual([...createActorSearch(updated,{cachePath}).movieIds('Isabelle Huppert')],[3]);
 assert.deepEqual([...createActorSearch(updated,{cachePath}).movieIds('Another Actor')],[1]);
 }finally{rmSync(folder,{recursive:true,force:true});}
});
