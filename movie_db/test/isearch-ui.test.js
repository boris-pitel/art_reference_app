import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createRecentSearches} from '../public/recent-searches.js';
function setup(fetcher){
 const values=new Map(),history=createRecentSearches({getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)});history.setScope('test@example.com');
 const events={},nodes={};const $=id=>nodes[id]??=( {value:id==='isearch'?'about painters':'',hidden:false,disabled:false,textContent:'',replaceChildren(){},addEventListener(name,handler){events[id+':'+name]=handler;}} );
 const context={$,controls:['isearch','sort'],smartResults:[{id:1}],smartSequence:0,smartBusy:false,smartPhase:'complete',smartController:null,styleSelection:'',fetch:fetcher,AbortController,URLSearchParams,clearTimeout,setTimeout,render(){},events,recentSearches:{rememberIntelligent:value=>history.remember('isearch',value)}};
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const request=app.slice(app.indexOf('async function frameFetch'),app.indexOf('async function json'));
 const source=app.split('let smartTimer;')[1].split('function setIntelligentSearchOpen')[0];
 vm.runInNewContext(request+'let smartTimer;'+source,context);return {context,nodes,events,history};
}
test('empty completed I-search clears prior matches and stays in search mode until Clear',async()=>{const {context,nodes,history}=setup(async()=>({ok:true,json:async()=>({results:[]})}));await context.runIntelligentSearch();assert.deepEqual(history.list('isearch'),['about painters']);assert.equal(context.smartResults.length,0);assert.equal(context.smartPhase,'complete');assert.equal(context.smartBusy,false);assert.equal(nodes['intelligent-submit'].disabled,false);assert.match(nodes['intelligent-status'].textContent,/No close matches/);context.clearIntelligentSearch();assert.equal(context.smartResults,null);assert.equal(context.smartPhase,'idle');});

test('spelling corrections are disclosed while original search history is retained',async()=>{
 const {context,nodes,history}=setup(async()=>({ok:true,json:async()=>({results:[],interpretation:{searchQuery:'russian movie about honest thief',corrections:[{from:'tief',to:'thief'}]}})}));
 nodes.isearch={value:'russsian movei about honest tief'};
 await context.runIntelligentSearch();assert.match(nodes['intelligent-status'].textContent,/Searching as: “russian movie about honest thief”/);assert.deepEqual(history.list('isearch'),['russsian movei about honest tief']);assert.equal(nodes.isearch.value,'russsian movei about honest tief');
});
test('failed requests cannot restore the catalogue or leave the submit button disabled',async()=>{const {context}=setup(async()=>{throw new Error('Network failed');});await context.runIntelligentSearch();assert.equal(context.smartResults.length,0);assert.equal(context.smartPhase,'error');assert.equal(context.smartBusy,false);});
test('an expired Cloudflare session tells the user how to sign in again',async()=>{
 const {context,nodes}=setup(async (url,options)=>{
  assert.match(url,/^\/api\/isearch\?/);
  assert.equal(options.redirect,'manual');
  return {type:'opaqueredirect',status:0};
 });
 await context.runIntelligentSearch();
 assert.equal(context.smartPhase,'error');
 assert.match(nodes['intelligent-status'].textContent,/reload this page and sign in/);
 assert.equal(nodes['intelligent-submit'].disabled,false);
});
test('editing results clears old cards and stale responses cannot repopulate them',async()=>{let complete;const {context,nodes,events}=setup(()=>new Promise(resolve=>complete=resolve));const pending=context.runIntelligentSearch();nodes.isearch.value='another description';events['isearch:input']();assert.equal(context.smartResults.length,0);assert.equal(context.smartPhase,'edited');complete({ok:true,json:async()=>({results:[{id:99}]})});await pending;assert.equal(context.smartResults.length,0);assert.equal(context.smartPhase,'edited');assert.equal(context.smartBusy,false);});
test('recognized-name results explain their evidence rather than claiming plot similarity',async()=>{const {context,nodes}=setup(async()=>({ok:true,json:async()=>({results:[{id:1}],interpretation:{person:{name:'Dostoevsky'}}})}));await context.runIntelligentSearch();assert.match(nodes['intelligent-status'].textContent,/Name matches/);assert.doesNotMatch(nodes['intelligent-status'].textContent,/Closest matches by meaning/);});

test('plot checking uses the current search, preserves all results, and ignores foreign IDs',async()=>{
 const {context,nodes}=setup(async(url,options)=>({ok:true,json:async()=>{
  if(options.method!=='POST')return {results:[{id:1},{id:2}],canCheckPlots:true};
  assert.equal(new URL(url,'http://frame.local').searchParams.get('plotMatches'),'1');
  return {ids:[3,2,999],checked:3,additional:[{id:3,excerpt:'Plot evidence',reasons:[]}]};
 }}));
 await context.runIntelligentSearch();
 await nodes['check-plots'].onclick();
 assert.equal(context.smartResults.length,2);
 assert.match(nodes['plot-check-status'].textContent,/Found plot evidence for 2 of 3/);
 assert.equal(vm.runInNewContext('[...plotMatchIds].join(",")',context),'3,2');
 context.clearIntelligentSearch();
 assert.equal(nodes['plot-check'].hidden,true);
});

test('film identification can run before I-search and sends the selected filters to Frame',async()=>{
 const {context,nodes}=setup(async(url,options)=>{
  const params=new URL(url,'http://frame.local').searchParams;
  assert.equal(options.method,'POST');
  assert.equal(params.get('identify'),'1');
  assert.equal(params.get('actor'),'Al Pacino');
  return {ok:true,json:async()=>({guesses:[]})};
 });
 context.controls.push('actor');
 context.$('actor').value='Al Pacino';
 await nodes['identify-film'].onclick();
 assert.equal(nodes['identify-film-status'].textContent,'No likely title found.');
 assert.equal(nodes['identify-film'].disabled,false);
});

test('the preview opens a separate window and displays the payload as text',async()=>{
 const payload={model:'gpt-6-luna',input:JSON.stringify({query:'about painters',filters:{}})};
 const {context,nodes}=setup(async(url,options)=>{
  const params=new URL(url,'http://frame.local').searchParams;
  assert.equal(options.method,'POST');
  assert.equal(new URL(url,'http://frame.local').pathname,'/api/isearch/identify-preview');
  assert.equal(params.get('q'),'about painters');
  return {ok:true,json:async()=>({payload})};
 });
 const element=()=>({style:{},children:[],append(...children){this.children.push(...children);}});
 const preview={document:{body:element(),createElement:element}};
 context.window={open(){return preview;}};
 await nodes['preview-identify'].onclick();
 assert.match(preview.document.title,/AI request preview/);
 const [,note,input,details]=preview.document.body.children;
 assert.match(note.textContent,/Preview only/);
 assert.deepEqual(JSON.parse(input.textContent),JSON.parse(payload.input));
 assert.deepEqual(JSON.parse(details.children[1].textContent),payload);
});
