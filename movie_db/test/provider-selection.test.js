import test from 'node:test';
import assert from 'node:assert/strict';
import {providerIds,matchesProviders} from '../public/catalogue.js';
import {filterMovies} from '../isearch/core.js';
test('providers combine with OR and never duplicate movies; unspecified means all, explicit none means no providers',()=>{
 const a={id:1,providers:[{id:'criterion'},{id:'mubi'}]},b={id:2,providers:[{id:'arrow'}]},c={id:3,providers:[{id:'klassiki'}]};
 assert.deepEqual(providerIds('criterion,mubi,criterion'),['criterion','mubi']);
 assert.ok(matchesProviders(a,'criterion'));assert.ok(matchesProviders(a,'arrow,mubi'));assert.ok(!matchesProviders(c,'arrow,mubi'));assert.ok(matchesProviders(c,''));
 assert.deepEqual(filterMovies([a,b,c],{provider:'criterion,arrow'}).map(m=>m.id),[1,2]);
 assert.deepEqual(filterMovies([a,b,c],{provider:''}).map(m=>m.id),[1,2,3]);
 assert.deepEqual(filterMovies([a,b,c],{provider:'none'}),[]);
});
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('provider controls explicitly check all on default, preserve none, and support select/unselect all',()=>{
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const nodes={provider:{value:''},'provider-summary':{},'provider-all':{},'provider-none':{}};
 const boxes=[{value:'criterion'},{value:'henri'}];
 const context={providerList:[{id:'criterion',name:'Criterion'},{id:'henri',name:'HENRI'}],providerIds,$:id=>nodes[id],document:{querySelectorAll:()=>boxes,addEventListener(){}},render(){},smartResults:null,smartBusy:false};
 const code=source.slice(source.indexOf('function syncProviderOptions()'),source.indexOf("document.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelectorAll('.provider-info')"));
 vm.runInNewContext(code,context);context.syncProviderOptions();assert.ok(boxes.every(b=>b.checked));
 nodes['provider-none'].onclick();assert.equal(nodes.provider.value,'none');assert.ok(boxes.every(b=>!b.checked));assert.equal(nodes['provider-summary'].textContent,'No providers');
 nodes['provider-all'].onclick();assert.equal(nodes.provider.value,'criterion,henri');assert.ok(boxes.every(b=>b.checked));
 assert.match(source,/map\(n=>n.value\)\.join\(','\)\|\|'none'/);
});
