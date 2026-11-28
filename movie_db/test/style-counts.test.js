import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {directorKey,directorNames} from '../public/catalogue.js';
test('director counts show filtered matches and retain full catalogue total',()=>{
 const label={dataset:{director:'rogervadim',total:'9'}};
 const context={directorKey,directorNames,smartBusy:false,$:()=>({querySelectorAll:()=>[label]})};
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').split('function updateStyleCounts(movies)')[1].split('async function changeCatalogueList')[0];
 vm.runInNewContext('function updateStyleCounts(movies)'+source,context);
 context.updateStyleCounts([{director:'Roger Vadim'},{director:'Agnès Varda'}]);assert.equal(label.textContent,'1 of 9 titles');
 context.updateStyleCounts([]);assert.equal(label.textContent,'0 of 9 titles');
 context.updateStyleCounts(Array.from({length:9},()=>({director:'Roger Vadim'})));assert.equal(label.textContent,'9 titles');
 context.smartBusy=true;context.updateStyleCounts([]);assert.equal(label.textContent,'Updating…');
});
