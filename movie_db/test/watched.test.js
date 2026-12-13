import {approveAccounts} from './support/approve.js';
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {once} from 'node:events';import {openDatabase} from '../core/database.js';import {ensureSubjectSchema} from '../enrichment/tmdb-store.js';import {createApp} from '../server.js';
test('watched films are private per account, deduplicate works, filter browse and survive restarts',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-watched-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);ensureSubjectSchema(db);db.exec("INSERT INTO movies(id,title,year,director,content_type) VALUES(1,'Original',2000,'One Director','film'),(2,'Original',2000,'One Director','film'),(3,'Other',2001,'Other Director','film');INSERT INTO movie_external_ids VALUES(1,'tmdb','movie:42','{}','2026-12-02'),(2,'tmdb','movie:42','{}','2026-12-02'),(3,'tmdb','movie:43','{}','2026-12-02')");db.close();
 const options={identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider:{async confirm(email){return {email,providerId:email};}}},downloadWorker:false};
 approveAccounts(path,'alice@example.com','bob@example.com');let app,base;async function start(){app=createApp(path,options);app.listen(0,'127.0.0.1');await once(app,'listening');base='http://127.0.0.1:'+app.address().port;}await start();
 const call=(route,cookie,method='GET',origin=base)=>fetch(base+route,{method,headers:{'x-forwarded-for':'203.0.113.5',...(origin.startsWith('https:')?{Host:'movies.example.com'}:{}),...(cookie?{Cookie:cookie}:{}),...(method==='GET'?{}:{'Content-Type':'application/json',Origin:origin})},...(method==='GET'?{}:{body:'{}'})});
 const login=async email=>(await fetch(base+'/api/auth/confirm',{method:'POST',headers:{'Content-Type':'application/json',Origin:base,'x-forwarded-for':'203.0.113.5'},body:JSON.stringify({accessToken:email})})).headers.get('set-cookie').split(';')[0];
 try{
  const alice=await login('alice@example.com'),bob=await login('bob@example.com');
  assert.equal((await call('/api/watched')).status,401);
  assert.equal((await call('/api/watched/1',alice,'PUT','https://foreign.example')).status,403);
  assert.equal((await call('/api/watched/999',alice,'PUT')).status,404);
  assert.equal((await call('/api/watched/1',alice,'PUT')).status,200);await call('/api/watched/2',alice,'PUT');await call('/api/watched/3',bob,'PUT');
  const a=await(await call('/api/watched',alice)).json();assert.deepEqual(a.items.map(i=>i.movie_id),[1]);
  assert.deepEqual((await(await call('/api/watched',bob)).json()).items.map(i=>i.movie_id),[3]);
  assert.deepEqual((await(await call('/api/watchlist',alice)).json()).items,[]);
  assert.deepEqual((await(await call('/api/browse?list=watched',alice)).json()).movies.map(m=>m.id),[1]);
  await new Promise(r=>app.close(r));await start();
  assert.equal((await(await call('/api/watched',alice)).json()).items[0].added_at,a.items[0].added_at);
  await call('/api/watched/2',alice,'DELETE');assert.deepEqual((await(await call('/api/watched',alice)).json()).items,[]);
  assert.equal((await(await call('/api/watched',bob)).json()).items.length,1);
 }finally{await new Promise(r=>app.close(r));rmSync(folder,{recursive:true,force:true});}
});
