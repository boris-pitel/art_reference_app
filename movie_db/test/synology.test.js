import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,win32} from 'node:path';
import {once} from 'node:events';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';
import {synologyPath,synologyRoot,ensureSynologySchema,attachSynologyFile,readSynologyFiles} from '../core/synology.js';
import {importSynologyMetadata} from '../core/synology-import.js';
const root=String.raw`\\nas\movies`;
const io={root,canonical:async path=>path,inspect:async()=>({isFile:()=>true,size:100})};
function fixture(){const folder=mkdtempSync(join(tmpdir(),'synology-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);ensureSynologySchema(db);db.prepare('INSERT INTO movies(id,title,year,director) VALUES(1,?,?,?)').run('Fruits of Passion',1981,'Shuji Terayama');db.prepare('INSERT INTO movies(id,title,year,director) VALUES(2,?,?,?)').run('Other film',1981,'Another director');return {db,path,folder};}

test('Jellyfin links require a Frame identity and expose only registered film editions, never credentials',async()=>{
 const {db,path,folder}=fixture();await attachSynologyFile(db,1,'Film.mkv',io);db.close();
 const secret='b'.repeat(32);
 const app=createApp(path,{synology:io,intelligentSearch:{close(){}},jellyfin:{config:{baseUrl:'http://192.168.1.14:8096',apiKey:secret},fetcher:async url=>({ok:true,json:async()=>url.pathname==='/System/Info'?{Id:'server1'}:{Items:[{Id:'film1',Path:'/media/movies/Film.mkv'},{Id:'private1',Path:'/media/movies/unregistered.mkv'}],TotalRecordCount:2}})}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base=`http://127.0.0.1:${app.address().port}`;
 try{
  assert.equal((await fetch(base+'/api/movies/1/jellyfin',{headers:{'x-forwarded-for':'203.0.113.1'}})).status,401);
  const response=await fetch(base+'/api/movies/1/jellyfin'),body=await response.json();
  assert.equal(response.status,200);assert.equal(body.links.length,1);assert.match(body.links[0].url,/id=film1/);
  assert.ok(!JSON.stringify(body).includes(secret));assert.ok(!JSON.stringify(body).includes('private1'));
  assert.deepEqual((await(await fetch(base+'/api/movies/2/jellyfin')).json()).links,[]);
  assert.equal((await fetch(base+'/api/movies/9999/jellyfin')).status,404);
  assert.equal((await fetch(base+'/api/movies/1/jellyfin',{method:'POST'})).status,405);
 }finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
});
test('Synology confines movie paths to the configured share',()=>{
 assert.equal(synologyPath('folder/Film.mkv').path,win32.join(synologyRoot,'folder','Film.mkv'));
 assert.equal(synologyPath('Film/VIDEO_TS/VIDEO_TS.IFO').path,win32.join(synologyRoot,'Film','VIDEO_TS','VIDEO_TS.IFO'));
 assert.throws(()=>synologyPath('Film/secret.ifo'));assert.throws(()=>synologyPath('Film/VIDEO_TS.IFO'));
 for(const path of ['../film.mkv','folder/../../film.mkv','C:\\film.mkv','\\\\other\\film.mkv','film.mkv:secret','file.exe','folder./film.mkv','film.mkv\\','./film.mkv'])assert.throws(()=>synologyPath(path));
});
test('verified metadata creates one normal film and preserves production year; remakes or other directors are rejected',()=>{
 const {db,folder}=fixture();try{
  const expected={title:'Holy Week',alternateTitles:['Wielki tydzień'],year:1996,catalogueYear:1995,director:'Andrzej Wajda',content_type:'film'};
  const item={id:173510,title:'Holy Week',original_title:'Wielki tydzień',release_date:'1996-03-01',credits:{crew:[{job:'Director',name:'Andrzej Wajda'}],cast:[]},keywords:{keywords:[]},runtime:97,overview:'A synopsis.',production_countries:[{name:'Poland'}],genres:[{name:'Drama'}],spoken_languages:[{english_name:'Polish'}]};
  const first=importSynologyMetadata(db,expected,item,'2026-11-15T12:00:00Z'),again=importSynologyMetadata(db,expected,item,'2026-11-15T12:00:00Z');
  assert.equal(first.movieId,again.movieId);assert.equal(first.created,true);assert.equal(again.created,false);
  assert.equal(db.prepare('SELECT year FROM movies WHERE id=?').get(first.movieId).year,1995);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM movies').get().n,3);
  assert.throws(()=>importSynologyMetadata(db,expected,{...item,credits:{crew:[{job:'Director',name:'Someone else'}]}},'2026-11-15T12:00:00Z'));
  assert.throws(()=>importSynologyMetadata(db,expected,{...item,release_date:'2024-01-01'},'2026-11-15T12:00:00Z'));
 }finally{db.close();rmSync(folder,{recursive:true,force:true});}
});
test('files attach idempotently to existing films, reject conflicts and inaccessible or escaping files',async()=>{
 const {db,folder}=fixture();try{
  await attachSynologyFile(db,1,'Film.mkv',io);await attachSynologyFile(db,1,'film.mkv',io);
  assert.equal(readSynologyFiles(db).length,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM movies').get().n,2);
  await assert.rejects(attachSynologyFile(db,2,'FILM.mkv',io),{statusCode:409});
  await assert.rejects(attachSynologyFile(db,1,'missing.mkv',{...io,inspect:async()=>{throw new Error('offline');}}),{statusCode:422});
  await assert.rejects(attachSynologyFile(db,1,'escape.mkv',{...io,canonical:async path=>path===root?root:'C:\\secret.mkv'}),{statusCode:400});
  await assert.rejects(attachSynologyFile(db,1,'directory.mkv',{...io,inspect:async()=>({isFile:()=>false,size:12})}),{statusCode:400});
 }finally{db.close();rmSync(folder,{recursive:true,force:true});}
});
test('HTTP Synology adds ways to watch and provider filtering without duplicate titles; removal never touches video files',async()=>{
 const {db,path,folder}=fixture();db.close();const app=createApp(path,{synology:io,intelligentSearch:{close(){}}});app.listen(0,'127.0.0.1');await once(app,'listening');const base=`http://127.0.0.1:${app.address().port}`;
 const post=(body,extra={})=>fetch(base+'/api/movies/1/synology',{method:'POST',headers:{'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
 try{
  assert.equal((await (await fetch(base+'/api/browse?provider=synology')).json()).total,0);
  assert.equal((await post({relativePath:'Film.mkv'},{origin:'https://evil.example'})).status,403);
  assert.equal((await post({relativePath:'Film.mkv'},{'x-forwarded-for':'203.0.113.1'})).status,401);
  assert.equal((await post({relativePath:'../Film.mkv'})).status,400);
  assert.equal((await post({relativePath:'Film.mkv'})).status,200);
  const listing=await (await fetch(base+'/api/browse?provider=synology')).json();assert.equal(listing.total,1);assert.equal(listing.movies[0].id,1);assert.equal(listing.movies[0].providers[0].name,'Synology');
  const detail=await (await fetch(base+'/api/movies/1')).json();assert.equal(detail.synologyFiles[0].path,win32.join(root,'Film.mkv'));
  assert.equal((await (await fetch(base+'/api/browse/meta')).json()).providers.at(-1).id,'synology');
  const removed=await fetch(base+`/api/movies/1/synology/${detail.synologyFiles[0].id}`,{method:'DELETE',headers:{'Content-Type':'application/json'}});assert.equal(removed.status,200);
  assert.equal((await (await fetch(base+'/api/browse?provider=synology')).json()).total,0);
  assert.equal((await (await fetch(base+'/api/browse')).json()).total,2);
 }finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
});

test('reviewed Synology series retain TV identity, season count and episode credit scope',()=>{
 const {db,folder}=fixture();try{
 const expected={title:'A Series',year:1966,director:'A Director',content_type:'series'};
 const item={id:1574,name:'A Series',original_name:'A Series',first_air_date:'1966-05-09',number_of_seasons:3,aggregate_credits:{crew:[{name:'A Director',jobs:[{job:'Director'}]}],cast:[]},keywords:{results:[]},episode_run_time:[55]};
 const first=importSynologyMetadata(db,expected,item,'2026-12-01'),again=importSynologyMetadata(db,expected,item,'2026-12-01');
 assert.equal(first.movieId,again.movieId);assert.equal(first.sourceId,'tv:1574');const row=db.prepare('SELECT * FROM movies WHERE id=?').get(first.movieId);assert.equal(row.content_type,'series');assert.equal(row.season_count,3);assert.equal(row.director_scope,'series_episodes');assert.equal(row.director,'A Director');assert.equal(row.runtime_minutes,null);assert.equal(row.duration_seconds,null);
 assert.throws(()=>importSynologyMetadata(db,{...expected,content_type:'film'},item,'2026-12-01'));
 }finally{db.close();rmSync(folder,{recursive:true,force:true});}
});
