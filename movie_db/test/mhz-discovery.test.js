import test from 'node:test';import assert from 'node:assert/strict';import {discoverFull} from '../providers/mhz_choice/discovery.js';import {host} from '../providers/mhz_choice/parse.js';
const card=(id,type='series')=>`<li data-item-id="${id}" data-item-type="${type}"><a class="browse-item-link" href="/title-${id}"><strong>Title ${id}</strong></a></li>`;
const browse='<div data-props="'+JSON.stringify({rows:{total:2,_embedded:{items:[]}}}).replaceAll('"','&quot;')+'"></div>';
const snapshot={url:host+'/browse',checkedAt:new Date().toISOString(),sections:[{title:'Theme',url:host+'/theme'}]};
test('full MHz discovery reconciles browser totals and deduplicates shared titles across collections',async()=>{
 const get=async u=>u===host+'/browse'?browse:u===host+'/theme'?card(1)+card(2,'movie'):card(1);
 const result=await discoverFull(get,snapshot);assert.equal(result.items.length,2);assert.equal(result.items.find(x=>x.id==='1').collections.length,2);assert.equal(result.collections.length,2);
 assert.deepEqual(snapshot.sections,[{title:'Theme',url:host+'/theme'}]);
 await assert.rejects(discoverFull(get,{...snapshot,sections:[]}),/count mismatch/);
});
test('full MHz discovery refuses pagination loops and unrecognised empty grids',async()=>{
 await assert.rejects(discoverFull(async u=>u===host+'/browse'?browse:card(1)+`<a href="/theme?html=1&amp;page=2">Next</a>`,snapshot),/Duplicate|Repeated/);
 await assert.rejects(discoverFull(async u=>u===host+'/browse'?browse:'<h1>Unavailable</h1>',snapshot),/empty/);
});
