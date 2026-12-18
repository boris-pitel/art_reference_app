import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createRecentSearches} from '../public/recent-searches.js';
function setup(fetcher){
 const values=new Map(),history=createRecentSearches({getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)});history.setScope('test@example.com');
 const events={},nodes={};const $=id=>nodes[id]??=( {value:id==='isearch'?'about painters':'',hidden:false,disabled:false,textContent:'',replaceChildren(){},setAttribute(){},removeAttribute(){},addEventListener(name,handler){events[id+':'+name]=handler;}} );
 const context={$,document:{body:{dataset:{}}},controls:['isearch','sort'],smartResults:[{id:1}],smartSequence:0,smartBusy:false,smartPhase:'complete',smartController:null,styleSelection:'',fetch:fetcher,trackFrameActivity:operation=>operation(),AbortController,URLSearchParams,clearTimeout,setTimeout,render(){},updateBrowseUrl(){},events,recentSearches:{rememberIntelligent:value=>history.remember('isearch',value)}};
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const request=app.slice(app.indexOf('async function frameFetch'),app.indexOf('async function json'));
 const source=app.split('let smartTimer;')[1].split('styles.forEach(style=>')[0];
 vm.runInNewContext(request+'let smartTimer;'+source+'\ncanIdentify=true;setIntelligentSearchOpen("description");',context);return {context,nodes,events,history};
}
test('one search box: the AI controls show for descriptions and hide for quoted dialogue',()=>{
 const {context,nodes}=setup(()=>assert.fail('Changing tabs should not send a search request.'));
 assert.equal(nodes['catalog-search-controls'].hidden,true);
 assert.equal(nodes['identify-film-controls'].hidden,false);
 assert.equal(nodes['identify-film-output'].hidden,false);
 assert.equal(nodes['intelligent-help'].hidden,false);
 context.setIntelligentSearchOpen('catalog-plot');
 assert.equal(nodes['catalog-search-controls'].hidden,true);
 assert.equal(nodes['identify-film-controls'].hidden,true);
 assert.equal(nodes['identify-film-output'].hidden,true);
});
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
  return {ids:[3,2,999],checked:3,unchecked:2,additional:[{id:3,excerpt:'Plot evidence',reasons:[]}]};
 }}));
 await context.runIntelligentSearch();
 await nodes['check-plots'].onclick();
 assert.equal(context.smartResults.length,2);
 assert.match(nodes['plot-check-status'].textContent,/Found plot evidence for 2 of 3/);
 assert.match(nodes['plot-check-status'].textContent,/Could not check 2 of 5 candidates/);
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
  assert.equal(params.get('maxResults'),'7');
  assert.equal(params.has('provider'),false);
  return {ok:true,json:async()=>({guesses:[]})};
 });
 context.controls.push('actor');
 context.$('actor').value='Al Pacino';
 context.controls.push('provider');
 context.$('provider').value='mubi';
 context.$('max-ai-results').value='7';
 await context.runFilmIdentification();
 assert.equal(nodes['identify-film-status'].textContent,'No likely title found.');
 assert.equal(nodes['intelligent-submit'].disabled,false);
});

test('an unrelated question shows film-search guidance instead of suggestions',async()=>{
 const {context,nodes}=setup(async()=>({ok:true,json:async()=>({outOfScope:true,guesses:[]})}));
 context.$('isearch').value='when was born poet Pushkin';
 await context.runFilmIdentification();
 assert.match(nodes['identify-film-status'].textContent,/This search is for films and series/);
});

test('a quoted line searches the catalogue and checks plot evidence in one action',async()=>{
 const requests=[];
 const {context,nodes}=setup(async(url,options)=>{
  const params=new URL(url,'http://frame.local').searchParams;
  assert.equal(params.get('q'),'"about painters"');
  assert.equal(params.has('maxResults'),false);
  requests.push(options.method==='POST'?'plot check':'catalog search');
  return {ok:true,json:async()=>options.method==='POST'
   ?{ids:[1],checked:1}:{results:[{id:1}],canCheckPlots:true}};
 });
 context.$('max-ai-results').value='7';
 nodes.isearch.value='"about painters"';
 await nodes['intelligent-submit'].onclick();
 assert.equal(nodes['identify-film-controls'].hidden,true);
 assert.deepEqual(requests,['catalog search','plot check']);
 assert.match(nodes['plot-check-status'].textContent,/Found plot evidence for 1 of 1/);
 assert.equal(context.smartPhase,'complete');
});

test('only Enter requests identification and an older response cannot replace the submitted clue',async()=>{
 const requests=[];
 const {context,nodes,events}=setup(url=>new Promise(resolve=>requests.push({url,resolve})));
 context.setTimeout=()=>assert.fail('Typing should not schedule identification.');
 const enter=()=>events['isearch:keydown']({key:'Enter',preventDefault(){}});
 context.$('isearch').value='first draft';
 events['isearch:input']();
 nodes.isearch.value='first clue';
 events['isearch:input']();
 assert.equal(requests.length,0);
 enter();
 assert.match(requests[0].url,/q=first\+clue/);
 nodes.isearch.value='second clue';
 events['isearch:input']();
 enter();
 assert.equal(requests.length,1);
 requests[0].resolve({ok:true,json:async()=>({guesses:[]})});
 await new Promise(setImmediate);
 assert.match(requests[1].url,/q=second\+clue/);
 assert.equal(nodes['identify-film-status'].textContent,'Identifying the film…');
 requests[1].resolve({ok:true,json:async()=>({guesses:[]})});
 await new Promise(setImmediate);
 assert.equal(nodes['identify-film-status'].textContent,'No likely title found.');
});

test('identification puts verified links before filtered and unverified suggestions',async()=>{
 const guesses=[
  {title:'Unverified',year:2017,catalogStatus:'unmatched'},
  {title:'Filtered',year:2011,catalogStatus:'filtered',movieId:2,excludedBy:['List']},
  {title:'Verified',year:1976,catalogStatus:'match',movieId:1},
 ];
 const {context,nodes}=setup(async()=>({ok:true,json:async()=>({guesses})}));
 let opened;
 context.showDetails=id=>{opened=id;};
 context.el=(tag,text)=>({tag,text,classList:{add(){}},children:[],append(...items){this.children.push(...items);}});
 let rows;
 context.$('identify-film-results').replaceChildren=(...items)=>{rows=items;};
 await context.runFilmIdentification();
 assert.deepEqual(rows.map(row=>row.children[0].text),['Verified (1976)','Filtered (2011)','Unverified (2017)']);
 const link=rows[0].children.at(-1);
 assert.equal(link.tag,'a');
 assert.equal(link.text,'View in Kino Lantern');
 assert.equal(link.href,'/?movie=1');
 link.onclick({button:0,ctrlKey:true,preventDefault:()=>assert.fail('Modified clicks should follow the link.')});
 assert.equal(opened,undefined);
 link.onclick({button:0,preventDefault(){}});
 assert.equal(opened,1);
 assert.equal(rows[1].children[2].text,'List');
 assert.equal(rows[1].children.at(-1).href,'/?movie=2');
 assert.equal(rows[2].children.some(child=>child.tag==='a'),false);
});

test('the preview opens a real Frame page in a separate tab with the hint',()=>{
 const {context,nodes}=setup(()=>assert.fail('The main page should not fetch the preview.'));
 let opened;
 context.window={open(...args){opened=args;}};
 context.$('max-ai-results').value='4';
 nodes['preview-identify'].onclick();
 const [url,target,features]=opened,preview=new URL(url,'http://frame.local');
 assert.equal(preview.pathname,'/api/isearch/identify-preview');
 assert.equal(preview.searchParams.get('q'),'about painters');
 assert.equal(preview.searchParams.get('maxResults'),'4');
 assert.equal(target,'_blank');assert.equal(features,'noopener');
});

test('films the AI names that the catalogue lacks are marked Not in Kino Lantern',async()=>{
 const {context,nodes}=setup(async()=>({ok:true,json:async()=>({guesses:[{title:'Cannibal Holocaust',year:1980,director:'Ruggero Deodato',catalogStatus:'unmatched'}]})}));
 context.el=(tag,text)=>({tag,text,classList:{add(){}},children:[],append(...items){this.children.push(...items);}});
 let rows;context.$('identify-film-results').replaceChildren=(...items)=>{rows=items;};
 await context.runFilmIdentification();
 assert.equal(rows[0].children[1].text,'Not in Kino Lantern');
 assert.equal(nodes['identify-film-status'].textContent,'The AI recognized this film, but it is not in Kino Lantern.');
});
test('when the AI cannot answer, the same description is searched by plot instead',async()=>{
 const requests=[];
 const {context,nodes}=setup(async(url,options)=>{
  requests.push(options?.method==='POST'?'identify':'plot');
  return options?.method==='POST'?{ok:false,status:429,json:async()=>({error:'You have used today’s 512 AI requests. Please try again tomorrow.'})}:{ok:true,json:async()=>({results:[{id:1}]})};
 });
 await context.submitFilmSearch();
 await new Promise(setImmediate);await new Promise(setImmediate);
 assert.deepEqual(requests,['identify','plot']);
 assert.equal(nodes['identify-film-controls'].hidden,true);
 assert.match(nodes['intelligent-status'].textContent,/^You have used today’s 512 AI requests\. Please try again tomorrow\. Showing the closest plot matches/);
});
