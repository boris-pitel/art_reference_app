import {approveAccounts} from './support/approve.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createSearchLog,describeSearch} from '../core/search-log.js';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';

test('search history preserves text and zero matches, bounds retained data and pages without overlap',()=>{
 const db=new DatabaseSync(':memory:');let at=Date.UTC(2026,0,1);const log=createSearchLog(db,{now:()=>at});
 log.record('old@example.com',{kind:'isearch',query:'old',status:200,resultCount:0,durationMs:3});at+=91*86400000;
 for(let i=0;i<57;i++)log.record('person@example.com',{kind:'isearch',query:'ВОЙНА '+i,filters:{country:'Poland',token:'SECRET'},status:200,resultCount:0,durationMs:5});
 const first=log.list();assert.equal(first.searches.length,50);assert.ok(first.nextCursor);assert.equal(first.searches[0].resultCount,0);assert.equal(first.searches[0].filters.token,undefined);
 const second=log.list(new URLSearchParams({before:String(first.nextCursor)}));assert.equal(second.searches.length,7);assert.equal(second.nextCursor,null);assert.equal(new Set([...first.searches,...second.searches].map(x=>x.id)).size,57);
 assert.equal(log.list(new URLSearchParams({q:'война',email:'PERSON@example.com',kind:'isearch'})).searches.length,50);
 assert.equal(db.prepare('SELECT count(*) n FROM frame_search_log WHERE email=?').get('old@example.com').n,0);
 assert.throws(()=>log.list(new URLSearchParams({before:'-1'})),/Invalid/);db.close();
});

test('search descriptions distinguish dialogue and exclude hints, paging, and result rendering',()=>{
 assert.equal(describeSearch('/api/isearch',new URLSearchParams({q:'"Some words"'})).kind,'dialogue');
 assert.equal(describeSearch('/api/isearch',new URLSearchParams({q:'Warsaw sewers'})).kind,'isearch');
 assert.equal(describeSearch('/api/isearch',new URLSearchParams({q:'A film about clowns',identify:'1'}),'POST').kind,'describe');
 assert.equal(describeSearch('/api/isearch',new URLSearchParams({q:'A film about clowns',plotMatches:'1'}),'POST'),null);
 for(const [route,params] of [['/api/people',{q:'Waj'}],['/api/browse',{}],['/api/browse',{excludeDocumentaries:'1'}],['/api/browse',{search:'film',offset:'48'}],['/api/browse',{ids:'1,2',search:'film'}]])assert.equal(describeSearch(route,new URLSearchParams(params)),null);
 assert.equal(describeSearch('/api/browse',new URLSearchParams({director:'Wajda'})).filters.director,'Wajda');
});

test('Describe a film searches appear in the search history and user activity, including failed ones',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-describe-log-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);
 db.exec("INSERT INTO movies(id,title,content_type,director,country,year) VALUES(1,'First film','film','Director One','Poland',1957)");db.close();
 approveAccounts(path,'person@example.com');const guess={title:'First film',year:1957,director:'Director One',type:'film',reason:'It fits.'};
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider:{async confirm(email){return {email,providerId:email};}}},downloadWorker:false,
  filmIdentification:{apiKey:'fixture',async request(url,options){if(options.body.includes('broken clue'))throw Error('offline');return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({intent:'title_search',guesses:[guess]})}]}]});}},
  intelligentSearch:{async search(){return {results:[]};},close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const call=(route,cookie,body)=>fetch(base+route,{method:body?'POST':'GET',headers:{'x-forwarded-for':'203.0.113.5',...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json',Origin:base}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const signIn=async email=>(await call('/api/auth/confirm',null,{accessToken:email})).headers.get('set-cookie').split(';')[0];
 try{
  const owner=await signIn('owner@example.com'),person=await signIn('person@example.com');
  const found=await call('/api/isearch?identify=1&q=Warsaw%20sewers&country=Poland',person,{});assert.equal(found.status,200);assert.equal((await found.json()).guesses.length,1);
  assert.ok((await call('/api/isearch?identify=1&q=broken%20clue',person,{})).status>=400);
  const {searches}=await(await call('/api/admin/searches?kind=describe',owner)).json();assert.equal(searches.length,2);
  const good=searches.find(x=>x.query==='Warsaw sewers');assert.equal(good.email,'person@example.com');assert.equal(good.resultCount,1);assert.equal(good.filters.country,'Poland');
  assert.ok(searches.find(x=>x.query==='broken clue').error);
  const {activity}=await(await call('/api/admin/activity?email=person%40example.com',owner)).json();assert.equal(activity.find(x=>x.kind==='describe-film').count,1);
  assert.equal(activity.some(x=>x.kind==='story-search'),false);
 }finally{await new Promise(resolve=>app.close(resolve));rmSync(folder,{recursive:true,force:true});}
});

test('HTTP search history includes I-search success and errors, stays owner-only, and logs actual result counts',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-search-log-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);
 db.exec("INSERT INTO movies(id,title,content_type,director,country,year) VALUES(1,'First film','film','Director One','Poland',1957),(2,'Second film','film','Director Two','France',1960)");db.close();
 approveAccounts(path,'person@example.com');const app=createApp(path,{identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider:{async confirm(email){return {email,providerId:email};}}},downloadWorker:false,intelligentSearch:{async search(q){if(q==='broken')throw Error('Search timed out');return {results:[{id:1,score:1},{id:1,score:.9}]};},async similar(){return {results:[{id:2,score:.7}]};},close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const call=(route,cookie,body)=>fetch(base+route,{redirect:'manual',method:body?'POST':'GET',headers:{'x-forwarded-for':'203.0.113.5',...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json',Origin:base}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const signIn=async email=>(await call('/api/auth/confirm',null,{accessToken:email})).headers.get('set-cookie').split(';')[0];
 try{
  assert.equal((await call('/api/admin/searches')).status,401);const owner=await signIn('owner@example.com'),person=await signIn('person@example.com');
  assert.equal((await call('/api/admin/searches',person)).status,403);
  await(await call('/api/browse?search=not-found&country=Poland',person)).json();
  await(await call('/api/isearch?q=Warsaw&country=Poland',person)).json();
  await(await call('/api/isearch?q=%22Some%20words%22',person)).json();
  assert.equal((await call('/api/isearch?q=broken',person)).status,503);
  await(await call('/api/movies/1/similar?mode=story',person)).json();
  await(await call('/api/people?kind=director&q=Dir',person)).json();await(await call('/api/browse?search=film&offset=48',person)).json();
  const result=await(await call('/api/admin/searches',owner)).json();assert.equal(result.searches.length,5);
  const story=result.searches.find(x=>x.query==='Warsaw');assert.equal(story.kind,'isearch');assert.equal(story.resultCount,1);assert.equal(story.filters.country,'Poland');assert.equal(story.email,'person@example.com');assert.ok(story.durationMs>=0);
  const failed=result.searches.find(x=>x.query==='broken');assert.equal(failed.status,503);assert.equal(failed.error,'Search timed out');assert.equal(failed.resultCount,null);
  assert.equal(result.searches.find(x=>x.kind==='catalogue').resultCount,0);assert.equal(result.searches.find(x=>x.kind==='similar').query,'First film');assert.equal(result.searches.find(x=>x.kind==='dialogue').query,'"Some words"');
  const filtered=await(await call('/api/admin/searches?kind=isearch&q=Warsaw&email=person%40example.com',owner)).json();assert.equal(filtered.searches.length,1);
  assert.equal((await call('/api/admin/searches?kind=unknown',owner)).status,400);
 }finally{await new Promise(resolve=>app.close(resolve));rmSync(folder,{recursive:true,force:true});}
});
