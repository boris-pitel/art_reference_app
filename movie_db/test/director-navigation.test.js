import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('director navigation clears list, style and search restrictions',()=>{
 const controls=['director','list','provider','style','isearch','search','actor','country','genre','year','type','sort'];
 const nodes=Object.fromEntries(controls.map(id=>[id,{value:'active'}]));let closed=false,cleared=false,rendered=false;
 nodes.details={open:true,close(){closed=true;}};nodes.results={scrollIntoView(){}};
 nodes['exclude-documentaries']={checked:true};
 nodes['exact-title']={checked:true};
 const context={navigation:null,controls,$:id=>nodes[id],clearIntelligentSearch(){cleared=true;},document:{querySelectorAll:()=>[]},renderStyleDirectors(){},render(){rendered=true;}};
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').split('function browseDirector(name)')[1].split('function directorLinks')[0];
 vm.runInNewContext('function browseDirector(name)'+source,context);context.browseDirector('Roger Vadim');
 assert.equal(nodes.director.value,'Roger Vadim');assert.equal(nodes.sort.value,'title');
 for(const id of controls.filter(id=>!['director','sort'].includes(id)))assert.equal(nodes[id].value,'');
 assert.equal(context.styleSelection,'');assert.equal(context.openMovieId,null);assert.ok(closed&&cleared&&rendered);
 assert.equal(nodes['exclude-documentaries'].checked,false);
 assert.equal(nodes['exact-title'].checked,false);
});
