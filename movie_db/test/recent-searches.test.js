import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecentSearches} from '../public/recent-searches.js';
function storage(){const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value)};}
test('recent searches retain twelve distinct entries per field and survive reload',()=>{
 const disk=storage(),h=createRecentSearches(disk);h.setScope('boris@example.com');
 for(let i=0;i<14;i++)h.remember('title','Film '+i);
 h.remember('isearch','"Of all the gin joints"');
 h.remember('title',' film  5 ');
 assert.equal(h.list('title').length,12);assert.equal(h.list('title')[0],'film  5');assert.ok(!h.list('title').includes('Film 5'));
 assert.deepEqual(h.list('isearch'),['"Of all the gin joints"']);
 const reload=createRecentSearches(disk);reload.setScope('BORIS@example.com');assert.deepEqual(reload.list('title'),h.list('title'));
 reload.clear('title');assert.deepEqual(reload.list('title'),[]);assert.equal(reload.list('isearch').length,1);
 reload.setScope('other@example.com');assert.deepEqual(reload.list('isearch'),[]);
});
test('empty queries, malformed storage and unavailable browser storage are harmless',()=>{
 const h=createRecentSearches({getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}});h.setScope('owner');h.remember('title','');h.remember('title','  ');h.remember('title','Persona');assert.deepEqual(h.list('title'),['Persona']);
 h.setScope('');h.remember('title','Private query');assert.deepEqual(h.list('title'),[]);
 const broken=createRecentSearches({getItem:()=>'{bad json',setItem(){}});broken.setScope('owner');assert.deepEqual(broken.list('title'),[]);
});
