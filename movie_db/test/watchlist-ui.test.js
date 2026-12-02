import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('opening To Watch clears restrictive filters and refreshes all saved IDs',async()=>{
 const ids=['list','sort','isearch','style','search','director','actor','provider','genre','country','year','type'];
 const nodes=Object.fromEntries(ids.map(id=>[id,{value:id==='list'?'to-watch':id==='sort'?'newest':'restrictive',addEventListener(){}}]));
 let cleared=false,renders=0;
 nodes['exclude-documentaries']={checked:true};
 nodes['exact-title']={checked:true};
 nodes['open-recommendations']={};nodes['open-watchlist']={};nodes.list.value='';
 const context={controls:ids,$:id=>nodes[id],clearIntelligentSearch:()=>{cleared=true;nodes.isearch.value='';},renderStyleDirectors(){},render(){renders++;},document:{querySelectorAll:()=>[]},json:async()=>({items:[{movie_id:1},{movie_id:2},{movie_id:3}]}),Set,smartResults:null,smartBusy:false};
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').split('async function changeCatalogueList()')[1].split('function browseDirector')[0];
 vm.runInNewContext('async function changeCatalogueList()'+source,context);
 await nodes['open-watchlist'].onclick();assert.equal(cleared,true);assert.equal(nodes.list.value,'to-watch');assert.equal(nodes.sort.value,'newest');
 for(const id of ids.filter(id=>!['list','sort'].includes(id)))assert.equal(nodes[id].value,'');
 assert.equal(context.watchlist.size,3);assert.equal(context.styleSelection,'');assert.equal(renders,2);
 assert.equal(nodes['exclude-documentaries'].checked,false);
 assert.equal(nodes['exact-title'].checked,false);
 await nodes['open-watchlist'].onclick();assert.equal(nodes.list.value,'');assert.equal(renders,3);
});

test('recommendations shortcut refreshes its own private list and clears inherited restrictions',async()=>{const ids=['list','sort','isearch','style','search','director','actor','provider','genre','country','year','type'],nodes=Object.fromEntries(ids.map(id=>[id,{value:id==='list'?'':id==='sort'?'title':'restricted',addEventListener(){}}]));nodes['exclude-documentaries']={checked:true};nodes['exact-title']={checked:true};nodes['open-watchlist']={};nodes['open-recommendations']={};const requested=[],context={controls:ids,$:id=>nodes[id],clearIntelligentSearch(){nodes.isearch.value='';},renderStyleDirectors(){},render(){},document:{querySelectorAll:()=>[]},json:async url=>{requested.push(url);return {items:[{movie_id:9}]};},Set,smartResults:null,smartBusy:false,watchlist:new Set([1])};const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),source=app.split('async function changeCatalogueList()')[1].split('function browseDirector')[0];vm.runInNewContext('async function changeCatalogueList()'+source,context);await nodes['open-recommendations'].onclick();assert.equal(nodes.list.value,'recommendations');assert.deepEqual(requested,['/api/recommendations']);assert.deepEqual([...context.recommendations],[9]);assert.deepEqual([...context.watchlist],[1]);for(const id of ids.filter(id=>!['list','sort'].includes(id)))assert.equal(nodes[id].value,'');await nodes['open-recommendations'].onclick();assert.equal(nodes.list.value,'');});

test('Recommend buttons add and remove independently of To Watch',async()=>{const buttons=[],nodes={list:{value:''},'watch-status':{}},requests=[];const context={watchlist:new Set([1]),watchBusy:new Set(),recommendations:new Set(),recommendationBusy:new Set(),el(){const b={dataset:{},setAttribute(k,v){this[k]=v;}};buttons.push(b);return b;},$:id=>nodes[id],document:{querySelectorAll:()=>buttons},frameFetch:async(url,options)=>{requests.push([url,options.method]);return {ok:true};},render(){},smartResults:null};const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),source=app.slice(app.indexOf('function watchButton('),app.indexOf('let smartTimer;'));vm.runInNewContext(source,context);const b=context.watchButton({id:1,title:'A film'},'recommendations');assert.equal(b.textContent,'+ Recommend');await b.onclick();assert.deepEqual(requests,[['/api/recommendations/1','PUT']]);assert.ok(context.recommendations.has(1));assert.ok(context.watchlist.has(1));assert.match(b.textContent,/Recommended/);await b.onclick();assert.deepEqual(requests[1],['/api/recommendations/1','DELETE']);assert.equal(context.recommendations.size,0);assert.ok(context.watchlist.has(1));});
