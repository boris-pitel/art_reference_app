import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {approveAs} from './support/approve.js';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';
import {answerCost,createPieceGuide,guidePayload,openPieceAnswers,readAnswer} from '../core/piece-guide.js';
import {createAiUsage} from '../core/ai-usage.js';
import {otherRecordings} from '../public/song-search.js';

const cite=(text,part,url,title)=>{const at=[...text.slice(0,text.indexOf(part))].length;return {type:'url_citation',url,title,start_index:at,end_index:at+[...part].length};};
const reply=(text,annotations=[],extra={})=>({status:'completed',usage:{input_tokens:12000,output_tokens:500,input_tokens_details:{cached_tokens:2000}},output:[{type:'web_search_call',action:{type:'search'}},{type:'web_search_call',action:{type:'open_page'}},{type:'message',content:[{type:'output_text',text,annotations}]}],...extra});

test('only the piece and the question are sent, and the web is always searched',()=>{
 const payload=guidePayload({composer:'Bach',title:'Suite',question:'Why?',email:'x@example.com'});
 assert.deepEqual(JSON.parse(payload.input),{composer:'Bach',piece:'Suite',question:'Why?'});assert.equal(payload.store,false);assert.equal(payload.tool_choice,'required');assert.equal(JSON.stringify(payload).includes('example.com'),false);
 assert.deepEqual(JSON.parse(guidePayload({composer:'Bach',title:'Suite'}).input),{composer:'Bach',piece:'Suite'});
});
test('an answer becomes headings, paragraphs and numbered sources',()=>{
 const text='## The 🎻 story\nIt is *very* famous. ([a.org](https://a.org/x))\nTwice ([a.org](https://a.org/x#p2)), and **bold**.';
 const first='([a.org](https://a.org/x))',second='([a.org](https://a.org/x#p2))';
 const {blocks,sources}=readAnswer({text,annotations:[cite(text,second,'https://a.org/x?utm_source=openai#p2','B'),cite(text,first,'https://a.org/x?utm_source=openai','<em>A</em> title')]});
 assert.deepEqual(blocks,[{heading:'The 🎻 story'},{parts:['It is very famous.',1]},{parts:['Twice,',1,' and bold.']}]);
 assert.equal(sources.length,1);assert.deepEqual(Object.keys(sources[0]),['url','title','site']);
});
test('an unsafe or misplaced source is left out',()=>{
 const text='Plain words.',at={type:'url_citation',title:'t',start_index:0,end_index:0};
 const {blocks,sources}=readAnswer({text,annotations:[{...at,url:'javascript:alert(1)'},{...at,url:'https://user:pw@a.org/'},{...at,url:'not a link'},{...at,url:'https://a.org/',end_index:99}]});
 assert.deepEqual(sources,[]);assert.deepEqual(blocks,[{parts:['Plain words.']}]);
});
test('the cost counts tokens and searches, not opened pages',()=>{assert.equal(answerCost(reply('x')),0.0226);});
test('failures become clear messages and give the search back',async()=>{
 const quiet=console.error;console.error=()=>{};
 try{await assert.rejects(createPieceGuide({apiKey:'k',request:async()=>Response.json({error:{message:'secret detail'}},{status:400})})({title:'x'}),error=>error.statusCode===502&&!/secret/.test(error.message));}finally{console.error=quiet;}
 await assert.rejects(createPieceGuide({apiKey:'k',request:async()=>Response.json(reply('half',[],{status:'incomplete'}))})({title:'x'}),{statusCode:502});
 let release;const guide=createPieceGuide({apiKey:'k',atOnce:1,request:()=>new Promise(done=>{release=()=>done(Response.json(reply('Fine.')));})}),first=guide({title:'x'});
 await assert.rejects(guide({title:'y'}),{statusCode:429});release();assert.deepEqual((await first).blocks,[{parts:['Fine.']}]);
 assert.equal(createPieceGuide({apiKey:' '}),null);
});
test('the text about a piece is kept, and its limit is counted apart from other AI requests',async()=>{
 const db=new DatabaseSync(':memory:'),kept=openPieceAnswers(db);assert.equal(kept.get('a'),null);kept.set('a',{at:'1',blocks:[]});kept.set('a',{at:'2',blocks:[]});assert.equal(kept.get('a').at,'2');
 const films=createAiUsage(db,{dailyLimit:5}),pieces=createAiUsage(db,{ownerEmail:'o',dailyLimit:2,ownerDailyLimit:3,table:'piece_guide_usage',refusal:n=>'Only '+n});
 await pieces.spend('p',async()=>1);await pieces.spend('p',async()=>1);await assert.rejects(pieces.spend('p',async()=>1),{message:'Only 2',statusCode:429});
 assert.equal(pieces.left('p'),0);assert.equal(pieces.left('o'),3);assert.equal(films.left('p'),5);
});
test('other recordings are the same piece under any nickname, and never another piece',()=>{
 const work=(id,composer,title)=>({album:{id},composer,artists:['x'],track:{title}}),works=[work('a','B','Piano Sonata No. 23 in F minor, Op. 57 “Appassionata”'),work('b','B','Piano Sonata No. 23 in F minor, Op. 57 “Appassionata” (1805)'),work('c','B','Piano Sonata No. 2 in A major, Op. 2 No. 2'),work('e','B','Scherzo in D minor'),work('f','B','Scherzo in F major'),work('d','C','Piano Sonata No. 23 in F minor, Op. 57')];
 assert.deepEqual(otherRecordings(works,works[0]).map(w=>w.album.id),['b']);assert.deepEqual(otherRecordings(works,works[3]),[]);
});
test('family & friends can dig deeper; saved texts are free, limits and access are kept, and only the owner sees costs',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-deeper-')),path=join(folder,'movies.sqlite');openDatabase(path).close();approveAs(path,'family','family@example.com');approveAs(path,'general','general@example.com');
 const track=(number,title)=>({number,title,file:number+'.mp3',seconds:1});
 writeFileSync(join(folder,'classical-config.json'),JSON.stringify({root:folder}));
 writeFileSync(join(folder,'classical.json'),JSON.stringify({albums:[{id:'aaaaaaaaaaaa',composer:'Bach',performer:'P',title:'T',folder:'x',tracks:[track(1,'Suite No. 1'),track(2,'Suite No. 1 (1720)'),track(3,'Suite No. 2')]}]}));
 const asked=[];let fail=false;
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider:{async confirm(email){return {email,providerId:email};}}},downloadWorker:false,digUsage:{dailyLimit:3},
  pieceGuide:async piece=>{asked.push(piece);await new Promise(r=>setTimeout(r,20));if(fail)throw Object.assign(Error('Busy'),{statusCode:429});return {blocks:[{parts:['Answer '+asked.length]}],sources:[],at:'now',cost:0.02};}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const headers={'x-forwarded-for':'203.0.113.5',Origin:base,'Content-Type':'application/json'};
 const login=async email=>(await fetch(base+'/api/auth/confirm',{method:'POST',headers,body:JSON.stringify({accessToken:email})})).headers.get('set-cookie').split(';')[0];
 try{
  const owner=await login('owner@example.com'),family=await login('family@example.com'),general=await login('general@example.com');
  const post=async(cookie,body,more={})=>{const r=await fetch(base+'/api/classical/deeper',{method:'POST',headers:{...headers,...(cookie?{Cookie:cookie}:{}),...more},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
  const get=async(cookie,piece)=>{const r=await fetch(base+'/api/classical/deeper?piece='+encodeURIComponent(piece),{headers:{...headers,Cookie:cookie}});return {status:r.status,...await r.json()};};
  const one='Bach | Suite No. 1';
  assert.equal((await post('',{piece:one})).status,401);assert.equal((await post(general,{piece:one})).status,404);assert.equal((await post(family,{piece:one},{Origin:'https://evil.example'})).status,403);
  assert.equal((await post(family,{piece:'Bach | Unknown'})).status,404);assert.equal((await post(family,{piece:one,question:'x'.repeat(301)})).status,400);assert.equal(asked.length,0);
  assert.deepEqual(await get(family,one),{status:200,configured:true,canRefresh:false,left:3,result:null});
  // Asked twice at once, and again under another spelling of the same recording: one search.
  const [a,b]=await Promise.all([post(family,{piece:one}),post(owner,{piece:one})]);assert.equal(asked.length,1);assert.deepEqual(asked[0],{composer:'Bach',title:'Suite No. 1'});
  assert.equal(a.result.cost,undefined);assert.equal(b.result.cost,0.02);assert.equal((await get(family,'Bach | Suite No. 1 (1720)')).result.blocks[0].parts[0],'Answer 1');
  // Only the owner can search again, and a question is answered but not kept.
  await post(family,{piece:one,refresh:true});assert.equal(asked.length,1);await post(owner,{piece:one,refresh:true});assert.equal(asked.length,2);
  const own=await post(family,{piece:one,question:'  Why \n so? '});assert.deepEqual(asked[2],{composer:'Bach',title:'Suite No. 1',question:'Why so?'});assert.equal(own.left,1);assert.equal((await get(family,one)).result.blocks[0].parts[0],'Answer 2');
  fail=true;assert.equal((await post(family,{piece:one,question:'q'})).status,429);fail=false;assert.equal((await get(family,one)).left,1);
  await post(family,{piece:one,question:'q'});const over=await post(family,{piece:'Bach | Suite No. 2'});assert.equal(over.status,429);assert.match(over.error,/today’s 3 searches/);
  assert.equal((await get(family,one)).result.blocks[0].parts[0],'Answer 2');
 }finally{app.closeAllConnections?.();await new Promise(r=>app.close(r));rmSync(folder,{recursive:true,force:true});}
});
