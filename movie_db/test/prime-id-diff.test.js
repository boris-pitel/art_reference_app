import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCatalogueIds} from '../providers/prime_video/id-diff.js';
test('Amazon discovery differences keep film and series identities separate and report missing IDs without mutating catalogues',()=>{
 const previous=[{type:'movie',id:1},{type:'movie',id:3},{type:'tv',id:1}],current=[{type:'movie',id:1},{type:'movie',id:2},{type:'tv',id:1}],original=structuredClone(previous);
 assert.deepEqual(compareCatalogueIds(previous,current),{added:[{type:'movie',id:2}],missing:[{type:'movie',id:3}],unchanged:2});assert.deepEqual(previous,original);
 assert.throws(()=>compareCatalogueIds(previous,[...current,current[0]]),/Duplicate/);assert.throws(()=>compareCatalogueIds(previous,[{type:'movie',id:-1}]),/Invalid/);
});
