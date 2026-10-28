import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {openDatabase,importMovies} from '../core/database.js';
import {createApp} from '../server.js';
test('To Watch persists across app restarts, remains unique and protects writes',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'watchlist-')),path=join(folder,'movies.sqlite');
 const db=openDatabase(path);const provider={id:'test',name:'Test',website:'https://example.com'};
 const movie={providerId:'test',providerMovieId:'1',title:'Film',watchUrl:'https://example.com/film',sourceUrl:'https://example.com/film',checkedAt:new Date().toISOString(),offers:[]};
 importMovies(db,provider,[movie]);const id=db.prepare('SELECT id FROM movies').get().id;db.close();
 let app=createApp(path);
 const start=async()=>{app.listen(0,'127.0.0.1');await once(app,'listening');return `http://127.0.0.1:${app.address().port}`;};
 const stop=()=>new Promise((resolve,reject)=>app.close(error=>error?reject(error):resolve()));
 try{
  let base=await start();
  const write=(method,extra={})=>fetch(`${base}/api/watchlist/${id}`,{method,headers:{'Content-Type':'application/json',...extra}});
  assert.equal((await write('PUT',{Origin:'https://foreign.example'})).status,403);
  assert.equal((await fetch(`${base}/api/watchlist/${id}`,{method:'PUT'})).status,403);
  assert.equal((await fetch(`${base}/api/watchlist/999`,{method:'PUT',headers:{'Content-Type':'application/json'}})).status,404);
  assert.equal((await write('PUT')).status,200);await write('PUT');
  let items=(await (await fetch(base+'/api/watchlist')).json()).items;assert.equal(items.length,1);assert.equal(items[0].movie_id,id);const added=items[0].added_at;
  await stop();app=createApp(path);base=await start();
  items=(await (await fetch(base+'/api/watchlist')).json()).items;assert.equal(items.length,1);assert.equal(items[0].added_at,added);
  assert.equal((await write('DELETE')).status,200);await write('DELETE');
  assert.deepEqual((await (await fetch(base+'/api/watchlist')).json()).items,[]);
  assert.equal((await (await fetch(base+'/api/catalogue')).json()).movies.length,1);
 }finally{if(app.listening)await stop();rmSync(folder,{recursive:true,force:true});}
});
