import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase,importMovies} from '../core/database.js';
import {ensureSynologySchema} from '../core/synology.js';
import {ensureMembership} from '../core/membership.js';
import {createApp} from '../server.js';
import {approveAs} from './support/approve.js';

const owner='owner@example.com',general='general@example.com',family='family@example.com',admin='admin@example.com';
async function site(t,{playbackEnabled=false}={}){
 const folder=mkdtempSync(join(tmpdir(),'membership-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);
 const film=(id,title,director)=>({providerId:'test',providerMovieId:id,title,year:1990,director,description:'Plot',genres:['Drama'],spokenLanguages:['French'],castText:'',watchUrl:'https://example.com/'+id,sourceUrl:'https://example.com',checkedAt:'2026-10-27T00:00:00Z',offers:[]});
 importMovies(db,{id:'test',name:'Streaming service',website:'https://example.com'},[film('1','Streamed film','Ann Shared'),film('2','Both places','Ann Shared')]);
 ensureSynologySchema(db);
 const both=db.prepare("SELECT id FROM movies WHERE title='Both places'").get().id,streamed=db.prepare("SELECT id FROM movies WHERE title='Streamed film'").get().id;
 const home=Number(db.prepare("INSERT INTO movies(title,year,director,country,genres_json) VALUES('Home only',1950,'Hidden Person','Narnia','[\"Secret genre\"]')").run().lastInsertRowid);
 for(const id of [both,home])db.prepare('INSERT INTO synology_files(movie_id,relative_path,bytes,checked_at) VALUES(?,?,1,?)').run(id,`film${id}.mkv`,'2026-10-27');
 db.close();
 approveAs(path,'general',general);approveAs(path,'family',family);approveAs(path,'admin',admin);
 const searched=[];
 const app=createApp(path,{identity:{localEmail:owner},playbackEnabled,downloadWorker:false,directorBios:{apiKey:''},
  accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'},provider:{async confirm(email){return {email,providerId:email};}}},
  recommendationEmail:{config:{user:'x@example.com',appPassword:'x'},transport:{async sendMail(){}}},
  intelligentSearch:{async search(query,eligible){searched.push(eligible.map(movie=>movie.title).sort());return {results:eligible.map(movie=>({id:movie.id,title:movie.title}))};},close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');
 t.after(async()=>{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+app.address().port;
 const call=(route,cookie,{method='GET',body}={})=>fetch(base+route,{method,redirect:'manual',headers:{'x-forwarded-for':'203.0.113.5',...(cookie?{Cookie:cookie}:{}),...(method==='GET'?{}:{Origin:base,'Content-Type':'application/json'})},...(method==='GET'?{}:{body:JSON.stringify(body??{})})});
 const signIn=async email=>(await call('/api/auth/confirm',null,{method:'POST',body:{accessToken:email}})).headers.get('set-cookie').split(';')[0];
 const cookies={};for(const email of [owner,general,family,admin])cookies[email]=await signIn(email);
 return {call,cookies,ids:{both,streamed,home},searched,path,signIn};
}
const json=async response=>(await response).json();

test('a general member finds no trace of the home library anywhere',async t=>{
 const {call,cookies,ids,searched}=await site(t),me=cookies[general];
 const listing=await json(call('/api/browse',me));
 assert.deepEqual(listing.movies.map(movie=>movie.title),['Both places','Streamed film']);assert.equal(listing.total,2);assert.equal(listing.catalogueTotal,2);
 assert.equal((await json(call('/api/browse?provider=synology',me))).total,0);
 assert.equal((await json(call('/api/browse?provider=synology,test',me))).total,2);
 assert.equal((await json(call('/api/browse?director=Hidden+Person',me))).total,0);
 assert.equal((await json(call('/api/browse?ids='+ids.home,me))).total,0);
 const meta=await json(call('/api/browse/meta',me));
 assert.equal(meta.total,2);assert.deepEqual(meta.providers.map(provider=>provider.id),['test']);
 assert.ok(!meta.genres.includes('Secret genre'));assert.ok(!meta.years.includes(1950));
 assert.deepEqual((await json(call('/api/people?kind=director&q=Hidden',me))).names,[]);
 assert.equal((await json(call('/api/people?kind=director&q=Ann',me))).names.length,1);
 await json(call('/api/isearch?q=anything',me));assert.deepEqual(searched.at(-1),['Both places','Streamed film']);
 assert.deepEqual((await json(call('/api/director-bio?name=Hidden+Person',me))).titles??[],[]);
 for(const route of [`/api/movies/${ids.home}`,`/api/movies/${ids.home}/similar`,`/api/movies/${ids.home}/critiques`,`/api/movies/${ids.both}/jellyfin`,'/api/synology','/synology.js','/downloads','/downloads.js','/admin.js'])assert.equal((await call(route,me)).status,404,route);
 for(const route of ['/admin','/api/admin/users','/api/downloads'])assert.equal((await call(route,me)).status,403,route);
 for(const list of ['watchlist','recommendations','watched'])assert.equal((await call(`/api/${list}/${ids.home}`,me,{method:'PUT'})).status,404);
 assert.equal((await call(`/api/movies/${ids.both}/synology`,me,{method:'POST',body:{relativePath:'x.mkv'}})).status,404);
 const category=(await json(call('/api/categories',me,{method:'POST',body:{name:'Mine'}}))).category;
 assert.equal((await call(`/api/categories/${category.id}/items`,me,{method:'PUT',body:{movieIds:[ids.home]}})).status,404);
 // Every page, script and answer a general member can open.
 for(const route of ['/','/friends','/app.js','/friends.js','/catalogue.js','/director-card.js','/style.css','/library-state.js','/api/browse','/api/browse/meta',`/api/movies/${ids.both}`,'/api/friends','/api/categories']){
  const response=await call(route,me);assert.equal(response.status,200,route);
  assert.doesNotMatch(await response.text(),/synology|jellyfin|infuse|home network|Home only|href="\/downloads"/i,route);
 }
});

test('a film marked as public domain opens to every member, without any sign of the home library',async t=>{
 const {call,cookies,ids}=await site(t,{playbackEnabled:true}),me=cookies[general];
 const fileOf=async id=>(await json(call('/api/movies/'+id,cookies[owner]))).synologyFiles[0];
 const file=await fileOf(ids.home),mark=(email,publicDomain,fileId=file.id)=>call(`/api/movies/${ids.home}/synology/${fileId}`,cookies[email],{method:'PUT',body:{publicDomain}});
 assert.equal(file.publicDomain,false);
 assert.equal((await mark(general,true)).status,404);assert.equal((await mark(family,true)).status,403);
 assert.equal((await mark(owner,'yes')).status,400);assert.equal((await mark(owner,true,(await fileOf(ids.both)).id)).status,404);
 assert.equal((await call('/api/movies/'+ids.home,me)).status,404);
 assert.equal((await mark(admin,true)).status,200);assert.equal((await fileOf(ids.home)).publicDomain,true);
 const film=await call('/api/movies/'+ids.home,me),text=await film.text();assert.equal(film.status,200);
 assert.deepEqual(JSON.parse(text).publicFilms,[{url:'/watch/'+file.id}]);assert.doesNotMatch(text,/synology|jellyfin|film\d+\.mkv/i);
 assert.deepEqual((await json(call('/api/movies/'+ids.both,me))).publicFilms,[]);
 const listing=await call('/api/browse?provider=public_domain',me),listed=await listing.text();assert.deepEqual(JSON.parse(listed).movies.map(movie=>movie.title),['Home only']);assert.doesNotMatch(listed,/synology/i);
 assert.equal((await json(call('/api/browse?access=free',me))).total,1);
 const meta=await json(call('/api/browse/meta',me));assert.equal(meta.total,3);assert.deepEqual(meta.providers.map(provider=>provider.id).sort(),['public_domain','test']);assert.doesNotMatch(JSON.stringify(meta),/synology|home/i);
 for(const route of ['/synology.js',`/api/movies/${ids.home}/jellyfin`])assert.equal((await call(route,me)).status,404,route);
 assert.equal((await mark(admin,false)).status,200);assert.equal((await call('/api/movies/'+ids.home,me)).status,404);
});

test('family members use the home library; administrators also manage the site',async t=>{
 const {call,cookies,ids}=await site(t);
 for(const email of [family,admin,owner]){
  const me=cookies[email];
  assert.equal((await json(call('/api/browse',me))).total,3,email);assert.equal((await json(call('/api/browse?provider=synology',me))).total,2);
  assert.equal((await json(call('/api/movies/'+ids.home,me))).synologyFiles.length,1);
  assert.ok((await json(call('/api/browse/meta',me))).providers.some(provider=>provider.id==='synology'&&provider.description));
  assert.equal((await call('/synology.js',me)).status,200);
  const manages=email!==family;
  assert.equal((await json(call('/api/synology',me))).canEdit,manages);
  assert.equal((await call('/admin',me)).status,manages?200:403);assert.equal((await call('/downloads',me)).status,manages?200:404);
  assert.equal((await (await call('/',me)).text()).includes('href="/downloads"'),manages);
 }
});

test('only the owner can add, change or remove administrators; changes apply at once',async t=>{
 const {call,cookies,ids}=await site(t),set=(actor,email,level)=>call('/api/admin/accounts/level',cookies[actor],{method:'POST',body:{email,level}});
 assert.equal((await set(general,general,'family')).status,403);assert.equal((await set(family,family,'admin')).status,403);
 assert.equal((await set(admin,general,'admin')).status,403);assert.equal((await set(admin,admin,'general')).status,403);
 assert.equal((await set(admin,owner,'general')).status,400);assert.equal((await set(owner,owner,'general')).status,400);
 assert.equal((await set(owner,general,'boss')).status,400);
 assert.equal((await call('/api/movies/'+ids.home,cookies[general])).status,404);
 assert.equal((await set(admin,general,'family')).status,200);assert.equal((await call('/api/movies/'+ids.home,cookies[general])).status,200);
 assert.equal((await set(admin,general,'general')).status,200);assert.equal((await call('/api/movies/'+ids.home,cookies[general])).status,404);
 assert.equal((await set(owner,family,'admin')).status,200);assert.equal((await call('/admin',cookies[family])).status,200);
 for(const [route,body] of [['sessions/revoke',{email:owner}],['sessions/revoke',{email:admin}],['accounts/decision',{email:admin,decision:'declined'}]])assert.equal((await call('/api/admin/'+route,cookies[family],{method:'POST',body})).status,403);
 assert.equal((await set(owner,family,'general')).status,200);assert.equal((await call('/admin',cookies[family])).status,403);
 const events=(await json(call('/api/admin/audit',cookies[owner]))).events;assert.ok(events.some(event=>event.action==='membership-admin'&&event.actor===owner&&event.subject===family));
});

test('new accounts are approved at a chosen level, and removing access also removes the level',async t=>{
 const {call,cookies,signIn}=await site(t),decide=(email,decision,level)=>json(call('/api/admin/accounts/decision',cookies[owner],{method:'POST',body:{email,decision,level}}));
 for(const email of ['new@example.com','cousin@example.com'])assert.equal((await json(call('/api/auth/confirm',null,{method:'POST',body:{accessToken:email}}))).approvalRequired,true);
 assert.equal((await decide('new@example.com','approved')).level,'general');
 assert.equal((await decide('cousin@example.com','approved','family')).level,'family');
 assert.equal((await json(call('/api/browse',await signIn('cousin@example.com')))).total,3);
 assert.equal((await decide('cousin@example.com','declined')).level,'general');
 assert.equal((await decide('cousin@example.com','approved')).level,'general');
});

test('deleting a user erases all their data, leaves others alone and lets them only ask again',async t=>{
 const {call,cookies,ids,path,signIn}=await site(t),me=cookies[family],remove=(actor,email)=>call('/api/admin/accounts/delete',cookies[actor],{method:'POST',body:{email}});
 for(const list of ['watchlist','recommendations','watched'])for(const cookie of [me,cookies[general]])assert.equal((await call(`/api/${list}/${ids.both}`,cookie,{method:'PUT'})).status,200);
 const category=(await json(call('/api/categories',me,{method:'POST',body:{name:'Mine'}}))).category;
 await call(`/api/categories/${category.id}/items`,me,{method:'PUT',body:{movieIds:[ids.both]}});
 await call('/api/friends/request',me,{method:'POST',body:{email:general}});await json(call('/api/isearch?q=anything',me));
 const grants=new DatabaseSync(join(path,'..','playback-grants.sqlite'));
 grants.exec(`CREATE TABLE playback_history(email TEXT);INSERT INTO playback_history VALUES('${family}'),('${general}')`);
 assert.equal((await remove(general,family)).status,403);assert.equal((await remove(family,general)).status,403);
 assert.equal((await remove(admin,owner)).status,400);assert.equal((await remove(owner,owner)).status,400);assert.equal((await remove(admin,admin)).status,400);
 assert.equal((await remove(owner,'nobody@example.com')).status,404);
 assert.equal((await remove(owner,family)).status,200);
 const db=new DatabaseSync(path);
 try{
  // Scans every table, so a future table with personal rows cannot be forgotten.
  for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()){
   const rows=JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all());
   if(name!=='frame_admin_audit')assert.ok(!rows.includes(family),name);
  }
  assert.equal(db.prepare('SELECT count(*) n FROM category_movies').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM user_watchlist WHERE user_id=?').get(general).n,1);
 }finally{db.close();}
 assert.deepEqual(grants.prepare('SELECT email FROM playback_history').all().map(row=>row.email),[general]);grants.close();
 assert.equal((await call('/api/browse',me)).status,401);
 assert.ok(!JSON.stringify(await json(call('/api/admin/users',cookies[owner]))).includes(family));
 assert.equal((await json(call('/api/auth/confirm',null,{method:'POST',body:{accessToken:family}}))).approvalRequired,true);
 assert.equal((await remove(owner,admin)).status,200);assert.equal((await call('/api/browse',cookies[admin])).status,401);
});

test('people who could already stream become family; everybody else starts as general',()=>{
 const folder=mkdtempSync(join(tmpdir(),'membership-seed-')),grantsPath=join(folder,'grants.sqlite'),grants=new DatabaseSync(grantsPath);
 grants.exec("CREATE TABLE streaming_grants(email TEXT,granted_at INTEGER);INSERT INTO streaming_grants VALUES('Streamer@example.com',1)");grants.close();
 const db=new DatabaseSync(':memory:');ensureMembership(db,{grantsPath});
 assert.deepEqual(db.prepare('SELECT email,level FROM frame_membership').all().map(row=>({...row})),[{email:'streamer@example.com',level:'family'}]);
 db.exec("UPDATE frame_membership SET level='general'");ensureMembership(db,{grantsPath});
 assert.equal(db.prepare('SELECT level FROM frame_membership').get().level,'general');
 db.close();rmSync(folder,{recursive:true,force:true});
});
