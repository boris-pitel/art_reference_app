import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('actor navigation clears list, style and search restrictions',()=>{
 const controls=['director','list','provider','style','isearch','search','actor','country','genre','year','type','sort'];
 const nodes=Object.fromEntries(controls.map(id=>[id,{value:'active'}]));let closed=false,cleared=false,rendered=false;
 nodes.details={open:true,close(){closed=true;}};nodes.results={scrollIntoView(){}};
 nodes['exclude-documentaries']={checked:true};
 nodes['exact-title']={checked:true};
 const remembered=[];
 const context={recentSearches:{rememberName:(...args)=>remembered.push(args)},navigation:null,controls,$:id=>nodes[id],clearIntelligentSearch(){cleared=true;},setIntelligentSearchOpen(open){assert.equal(open,false);},document:{querySelectorAll:()=>[]},renderStyleDirectors(){},render(){rendered=true;}};
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').split('function browseActor(name)')[1].split('function actorLinks')[0];
 vm.runInNewContext('function browseActor(name)'+source,context);context.browseActor('Roger Vadim');
 assert.deepEqual(remembered,[['actor','Roger Vadim']]);
 assert.equal(nodes.actor.value,'Roger Vadim');assert.equal(nodes.sort.value,'title');
 for(const id of controls.filter(id=>!['actor','sort'].includes(id)))assert.equal(nodes[id].value,'');
 assert.equal(context.styleSelection,'');assert.equal(context.openMovieId,null);assert.ok(closed&&cleared&&rendered);
 assert.equal(nodes['exclude-documentaries'].checked,false);
 assert.equal(nodes['exact-title'].checked,false);
});

test('cast links preserve names, support new tabs and navigate on an ordinary click',()=>{
 const elements=[],el=(tag,text,className)=>{const node={tag,textContent:text,className,children:[],append(...children){this.children.push(...children);}};elements.push(node);return node;};let selected;const context={el,displayActors:()=>['Isabelle Huppert','Robert Downey, Jr.'],actorLabels:new Map(),URLSearchParams,browseActor:name=>selected=name};
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),source=app.split('function actorLinks(movie)')[1].split('const providerDescriptions')[0];vm.runInNewContext('function actorLinks(movie)'+source,context);const group=context.actorLinks({}),links=group.children.filter(c=>typeof c!=='string');assert.equal(links.length,2);assert.equal(new URL('https://example.com'+links[1].href).searchParams.get('actor'),'Robert Downey, Jr.');let prevented=false;links[0].onclick({button:0,ctrlKey:true,preventDefault(){prevented=true;}});assert.equal(prevented,false);assert.equal(selected,undefined);links[0].onclick({button:0,preventDefault(){prevented=true;}});assert.ok(prevented);assert.equal(selected,'Isabelle Huppert');
});
