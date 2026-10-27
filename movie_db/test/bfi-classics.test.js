import test from 'node:test';
import assert from 'node:assert/strict';
import {listPage,traverse,sameHost} from '../providers/bfi_classics/parse.js';
import {readExport} from '../providers/bfi_classics/index.js';
const root='https://www.bfiplayerclassics.com';
const card=(id,type='video')=>`<li data-item-id="${id}" data-item-type="${type}"><a href="/${id}" class="browse-item-link"><strong>Title ${id}</strong></a><span class="duration-container">01:02:03</span></li>`;
test('Classics keeps nested playlist identities distinct from video cards',()=>{
 const page=listPage(card(1,'playlist')+card(2),root+'/collection');
 assert.deepEqual(page.items.map(i=>i.type),['playlist','video']);
 assert.equal(page.items[1].durationSeconds,3723);
 assert.throws(()=>sameHost('https://example.com/film'),/Unexpected/);
});
test('Classics follows pagination and rejects duplicate IDs and cycles',async()=>{
 const next='<a href="/collection?html=1&amp;page=2">More</a>';
 const result=await traverse(root+'/collection',async url=>url.includes('?')?card(2):card(1)+next);
 assert.equal(result.items.length,2);
 await assert.rejects(traverse(root+'/collection',async url=>url.includes('?')?card(1):card(1)+next),/Duplicate/);
 await assert.rejects(traverse(root+'/collection',async()=>card(1)+next),/Duplicate|Repeated/);
});
test('Classics refuses trial and incomplete exports for import',()=>{
 const p={providerId:'bfi_classics',records:[{}],expectedTotal:1,complete:false,errors:[]};
 assert.throws(()=>readExport(p,{forImport:true}),/incomplete/);
 assert.equal(readExport({...p,complete:true},{forImport:true}).length,1);
 assert.throws(()=>readExport({...p,complete:true,expectedTotal:2},{forImport:true}),/incomplete/);
});
