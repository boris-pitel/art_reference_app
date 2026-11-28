import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {openDatabase,importMovies} from '../core/database.js';
import {createApp} from '../server.js';
import {createUserIdentity} from '../core/user-identity.js';
import {createUserWatchlist} from '../core/user-watchlist.js';
import {openThemeProfiles} from '../isearch/theme-profiles.js';

const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'test-key'};
const teamDomain='fixture.cloudflareaccess.com',audience='fixture-app';
const clock=1800000000000;
const identity={teamDomain,audience,localEmail:'owner@example.com',now:()=>clock,fetchKeys:async()=>({keys:[jwk]})};
function token(email,claims={},header={}){
  const parts=[{alg:'RS256',kid:jwk.kid,...header},{email,iss:`https://${teamDomain}`,aud:[audience],iat:clock/1000-10,exp:clock/1000+3600,...claims}].map(value=>Buffer.from(JSON.stringify(value)).toString('base64url'));
  return [...parts,sign('RSA-SHA256',Buffer.from(parts.join('.')),privateKey).toString('base64url')].join('.');
}
const request=(headers={},remoteAddress='127.0.0.1')=>({headers:{host:'movies.example.com',...headers},socket:{remoteAddress}});

test('personal categories persist, isolate owners and add the full filtered result set beyond the visible page',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-categories-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);
 for(let i=1;i<=61;i++)db.prepare("INSERT INTO movies(id,title,year,director,content_type) VALUES(?,?,?,?, 'film')").run(i,i<=60?'Bond film '+i:'Other film',1960,'Fixture director');db.close();
 const options={identity,downloadWorker:false,intelligentSearch:{close(){},search:async()=>({results:[]})}};
 let app=createApp(path,options);app.listen(0,'127.0.0.1');await once(app,'listening');let base=`http://127.0.0.1:${app.address().port}`;
 const call=async(user,url,method='GET',body,extra={})=>{const r=await fetch(base+url,{method,headers:{'cf-access-jwt-assertion':token(user),'Content-Type':'application/json',...extra},...(body!==undefined?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 try{
  const owner='owner@example.com',wife='wife@example.com';
  const created=await call(owner,'/api/categories','POST',{name:'J. Bond movies'});assert.equal(created.status,201);const id=created.data.category.id;
  assert.equal((await call(owner,'/api/categories','POST',{name:'j. bond movies'})).status,409);
  assert.deepEqual((await call(wife,'/api/categories')).data.categories,[]);
  assert.equal((await call(wife,`/api/categories/${id}/items`,'PUT',{movieIds:[1]})).status,404);
  assert.equal((await call(wife,`/api/browse?category=${id}`)).status,404);
  assert.equal((await call(owner,`/api/categories/${id}/items`,'PUT',{movieIds:[1]},{Origin:'https://foreign.example'})).status,403);
  const bulk=await call(owner,`/api/categories/${id}/items`,'PUT',{filterQuery:'search=Bond&limit=48&offset=0'});assert.equal(bulk.data.added,60);
  assert.equal((await call(owner,`/api/categories/${id}/items`,'PUT',{movieIds:[1,2]})).data.added,0);
  const page=await call(owner,`/api/browse?category=${id}&limit=48`);assert.equal(page.data.total,60);assert.equal(page.data.movies.length,48);
  assert.deepEqual(page.data.movies.slice(0,3).map(m=>m.title),['Bond film 1','Bond film 10','Bond film 11']);
  assert.deepEqual((await call(owner,`/api/browse?category=${id}&ids=3,1,2`)).data.movies.map(m=>m.id),[3,1,2]);
  assert.equal((await call(owner,`/api/browse?category=${id}&ids=1,61`)).data.total,1);
  assert.equal((await call(owner,`/api/categories?movieId=1`)).data.categories[0].contains,true);
  await call(owner,`/api/categories/${id}/items`,'DELETE',{movieIds:[1]});assert.equal((await call(owner,`/api/categories?movieId=1`)).data.categories[0].contains,false);
  assert.equal((await call(owner,`/api/categories/${id}/items`,'PUT',{movieIds:[999]})).status,404);
  await new Promise(done=>app.close(done));app=createApp(path,options);app.listen(0,'127.0.0.1');await once(app,'listening');base=`http://127.0.0.1:${app.address().port}`;
  assert.equal((await call(owner,'/api/categories')).data.categories[0].count,59);
  assert.equal((await call(wife,`/api/categories/${id}`,'DELETE')).status,404);
  await call(owner,`/api/categories/${id}`,'DELETE');assert.deepEqual((await call(owner,'/api/categories')).data.categories,[]);
  assert.equal((await call(owner,'/api/browse')).data.total,61);
 }finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
});

test('Access identity verifies signatures, claims and local boundary instead of trusting email headers',async()=>{
  let calls=0;
  const identify=createUserIdentity({...identity,fetchKeys:async()=>{calls++;return {keys:[jwk]};}});
  const verified=await identify(request({'cf-access-jwt-assertion':token('Person@Example.com'),'cf-access-authenticated-user-email':'other@example.com'}));
  assert.equal(verified.id,'person@example.com');
  await identify(request({'cf-access-jwt-assertion':token('wife@example.com')}));assert.equal(calls,1);
  for(const bad of [token('a@b.com',{exp:clock/1000}),token('a@b.com',{iss:'https://foreign.example'}),token('a@b.com',{aud:['wrong']}),token('a@b.com',{nbf:clock/1000+60}),token('a@b.com',{iat:clock/1000+60}),token('a@b.com',{}, {alg:'none'}),token('a@b.com',{}, {kid:'unknown'}),'malformed']){
    await assert.rejects(identify(request({'cf-access-jwt-assertion':bad})),{statusCode:401});
  }
  const good=token('a@b.com').split('.');
  good[1]=Buffer.from(JSON.stringify({email:'forged@example.com',iss:`https://${teamDomain}`,aud:[audience],iat:clock/1000-10,exp:clock/1000+3600})).toString('base64url');
  await assert.rejects(identify(request({'cf-access-jwt-assertion':good.join('.')})),{statusCode:401});
  await assert.rejects(identify(request({'cf-access-authenticated-user-email':'owner@example.com'})),{statusCode:401});
  assert.equal((await identify(request({host:'localhost:4318'}))).id,'owner@example.com');
  for(const headers of [{'cf-connecting-ip':'1.2.3.4'},{'x-forwarded-for':'1.2.3.4'},{forwarded:'host=movies.example.com'}]){
    await assert.rejects(identify(request({host:'localhost:4318',...headers})),{statusCode:401});
  }
  await assert.rejects(identify(request({host:'localhost:4318'},'203.0.113.1')),{statusCode:401});
  const offline=createUserIdentity({...identity,fetchKeys:async()=>{throw new Error('offline');}});
  await assert.rejects(offline(request({'cf-access-jwt-assertion':token('a@b.com')})),{statusCode:503});
});

test('shared list migration preserves timestamps, is one-time, and leaves an archive',()=>{
  const db=openDatabase(':memory:');
  try{
    importMovies(db,{id:'test',name:'Test',website:'https://example.com'},[{providerId:'test',providerMovieId:'1',title:'Film',watchUrl:'https://example.com/1',sourceUrl:'https://example.com/1',checkedAt:'2026-11-01T00:00:00Z',offers:[]}]);
    db.exec("CREATE TABLE watchlist(movie_id INTEGER PRIMARY KEY,added_at TEXT NOT NULL);INSERT INTO watchlist VALUES(1,'original-time')");
    let lists=createUserWatchlist(db,'owner@example.com');
    assert.equal(lists.items('owner@example.com')[0].added_at,'original-time');
    assert.deepEqual(lists.items('wife@example.com'),[]);
    lists.remove('owner@example.com',1);
    lists=createUserWatchlist(db,'owner@example.com');assert.deepEqual(lists.items('owner@example.com'),[]);
    assert.equal(db.prepare('SELECT count(*) AS n FROM watchlist').get().n,1);
  }finally{db.close();}
});

test('HTTP lists isolate people across saves, removals, filters, cached results and restarts',async()=>{
  const folder=mkdtempSync(join(tmpdir(),'private-watchlist-')),path=join(folder,'movies.sqlite');
  const db=openDatabase(path);
  importMovies(db,{id:'test',name:'Test',website:'https://example.com'},[1,2].map(i=>({providerId:'test',providerMovieId:String(i),title:`Film ${i}`,watchUrl:`https://example.com/${i}`,sourceUrl:`https://example.com/${i}`,checkedAt:'2026-11-01T00:00:00Z',offers:[]})));
  const ids=db.prepare('SELECT id FROM movies ORDER BY id').all().map(row=>row.id);db.close();
  const options={identity,intelligentSearch:{search:async(q,movies)=>({results:movies.map(m=>({id:m.id}))})}};
  let app=createApp(path,options),base;
  const start=async()=>{app.listen(0,'127.0.0.1');await once(app,'listening');base=`http://127.0.0.1:${app.address().port}`;};
  const stop=()=>new Promise(resolve=>app.close(resolve));
  const call=(email,url,method='GET')=>fetch(base+url,{method,headers:{'cf-access-jwt-assertion':token(email),'Content-Type':'application/json'}});
  const items=async email=>(await(await call(email,'/api/watchlist')).json()).items;
  const own='owner@example.com',wife='wife@example.com',tester='artist@example.com';
  try{
    await start();
    const profileStore=openThemeProfiles(join(folder,'theme-profiles.sqlite'));
    const proposal=profileStore.saveDraft({key:'catalogue:'+ids[0],film:{id:ids[0],title:'Film 1'},sources:[{id:'plot',text:'Two people question identity.'}],
      profile:{summary:'Identity is questioned.',items:[{label:'Identity',role:'central',confidence:'medium',sourceId:'plot',quote:'question identity'}],uncertainties:[]}});
    profileStore.close();
    const profileUrl=`/api/movies/${ids[0]}/theme-profile`;
    const review={revision:proposal.revision,items:proposal.profile.items.map(item=>({id:item.id,label:'Personal identity',role:'central'}))};
    const submit=async(email,extra={})=>fetch(base+profileUrl,{method:'POST',headers:{'cf-access-jwt-assertion':token(email),'Content-Type':'application/json',...extra},body:JSON.stringify(review)});
    assert.equal((await(await call(wife,profileUrl)).json()).canEdit,false);
    assert.equal((await submit(wife)).status,403);
    assert.equal((await submit(own,{Origin:'https://unrelated.example'})).status,403);
    assert.equal((await submit(own)).status,200);
    assert.equal((await submit(own)).status,409);
    assert.equal((await(await call(own,profileUrl)).json()).record.status,'reviewed');
    assert.equal((await call(own,`/api/watchlist/${ids[0]}`,'PUT')).status,200);
    assert.deepEqual(await items(wife),[]);assert.deepEqual(await items(tester),[]);
    await call(wife,`/api/watchlist/${ids[1]}?user_id=${own}`,'PUT');
    assert.deepEqual((await items(own)).map(row=>row.movie_id),[ids[0]]);
    assert.deepEqual((await items(wife)).map(row=>row.movie_id),[ids[1]]);
    for(const email of [own,wife,own,wife]){
      const expected=email===own?ids[0]:ids[1];
      const result=await(await call(email,'/api/browse?list=to-watch')).json();assert.deepEqual(result.movies.map(row=>row.id),[expected]);
      const smart=await(await call(email,'/api/isearch?q=film&list=to-watch')).json();assert.deepEqual(smart.results.map(row=>row.id),[expected]);
    }
    await call(wife,`/api/watchlist/${ids[0]}`,'DELETE');assert.equal((await items(own)).length,1);
    await call(wife,`/api/watchlist/${ids[0]}`,'PUT');await call(wife,`/api/watchlist/${ids[0]}`,'PUT');
    assert.equal((await items(wife)).length,2);assert.equal((await items(own)).length,1);
    await call(wife,`/api/watchlist/${ids[0]}`,'DELETE');assert.equal((await items(own)).length,1);
    for(const url of ['/api/watchlist','/api/browse?list=to-watch','/api/isearch?q=film&list=to-watch']){
      assert.equal((await fetch(base+url,{headers:{'cf-access-authenticated-user-email':own}})).status,401);
    }
    assert.equal((await fetch(base+`/api/watchlist/${ids[0]}`,{method:'DELETE',headers:{'Content-Type':'application/json','cf-access-authenticated-user-email':own}})).status,401);
    await stop();app=createApp(path,options);await start();
    assert.equal((await items(own)).length,1);assert.equal((await items(wife)).length,1);assert.deepEqual(await items(tester),[]);
  }finally{if(app.listening)await stop();rmSync(folder,{recursive:true,force:true});}
});
