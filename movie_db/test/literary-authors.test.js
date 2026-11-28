import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {once} from 'node:events';
import {openDatabase} from '../core/database.js';import {createApp} from '../server.js';import {createBrowserCatalogue} from '../core/browse.js';
import {createLiteraryAuthors,literaryMovieIds} from '../core/literary-authors.js';
function fixture(db){
 db.exec('CREATE TABLE IF NOT EXISTS movie_external_ids(movie_id INTEGER NOT NULL REFERENCES movies(id),source TEXT NOT NULL,external_id TEXT NOT NULL,evidence_json TEXT NOT NULL,checked_at TEXT NOT NULL,PRIMARY KEY(movie_id,source))');
 db.exec(`INSERT INTO movies(id,title,year,country,content_type,director) VALUES
 (1,'Stalker',1979,'USSR','film','Andrei Tarkovsky'),(2,'Dead Man Letters',1986,'USSR','film','Konstantin Lopushansky'),
 (3,'Stalker',2023,'UK','film','Other'),(4,'Stalker',1979,'USSR','film','Andrei Tarkovsky'),(5,'A television adaptation',2020,'France','series','Other');`);
 const put=db.prepare("INSERT INTO movie_external_ids VALUES(?,'tmdb',?,'{}','2026-11-26')");for(const [id,key]of [[1,'movie:1398'],[2,'movie:73920'],[3,'movie:777'],[4,'movie:1398'],[5,'tv:70']])put.run(id,key);
}
function metadata(){const calls=[];return {calls,async request(path){calls.push(path);
 if(path==='/search/person')return {results:[{id:10,name:'Boris Strugatskiy',known_for_department:'Writing'},{id:11,name:'Someone Else',known_for_department:'Writing'}]};
 if(path==='/person/10/movie_credits')return {crew:[{id:1398,job:'Novel'},{id:1398,job:'Writer'},{id:73920,job:'Writer'}]};
 if(path==='/person/10/tv_credits')return {crew:[{id:70,job:'Novel'}]};
 if(path==='/person/10')return {id:10,also_known_as:['Boris Strugatsky','Борис Стругацкий']};
 if(path.startsWith('/person/11/'))return {crew:[{id:73920,job:'Screenplay'},{id:777,job:'Story'},{id:777,job:'Characters'}]};throw Error('Unexpected metadata request '+path);
 }};}

test('literary lookup uses source credits and verified IDs, preserves aliases, caches requests and combines filters',async()=>{
 const db=openDatabase(':memory:');fixture(db);const source=metadata(),authors=createLiteraryAuthors(db,{request:source.request});
 await Promise.all([authors.ensure('Strugatsky'),authors.ensure('Strugatsky')]);assert.equal(source.calls.filter(x=>x==='/search/person').length,1);
 assert.deepEqual([...literaryMovieIds(db,'Strugatsky')],[1,4,5]);assert.deepEqual(authors.suggestions('Стругацкий'),['Boris Strugatskiy']);
 assert.ok(!authors.suggestions('Someone').length);const count=source.calls.length;await authors.ensure('Boris Strugatsky');await authors.ensure('Strug');assert.equal(source.calls.length,count);
 const browse=createBrowserCatalogue(db);assert.equal(browse.browse(new URLSearchParams({author:'Strugatsky'})).total,2);
 const films=browse.browse(new URLSearchParams({author:'Strugatsky',type:'film',country:'USSR'}));assert.equal(films.total,1);assert.equal(films.movies[0].id,1);
 assert.equal(browse.browse(new URLSearchParams({author:'Strugatsky',country:'UK'})).total,0);
 assert.equal(browse.browse(new URLSearchParams({author:'Unknown Author'})).total,0);
 assert.equal(authors.sources([1,4])[0].role,'Novel');assert.equal(authors.sources([2]).length,0);db.close();
});

test('metadata failures do not silently cache an author as absent',async()=>{
 const db=openDatabase(':memory:');let fail=true;const source=metadata(),authors=createLiteraryAuthors(db,{request:(...args)=>{if(fail)throw Error('Private token URL must not escape');return source.request(...args);}});
 await assert.rejects(authors.ensure('Strugatsky'),e=>e.statusCode===503&&!e.message.includes('token'));assert.equal(db.prepare('SELECT count(*) n FROM literary_author_queries').get().n,0);
 fail=false;await authors.ensure('Strugatsky');assert.deepEqual(authors.suggestions('Strugatsky'),['Boris Strugatskiy']);db.close();
});

test('verified literary attributions survive upstream author-credit refreshes',async()=>{
 const db=openDatabase(':memory:');fixture(db);let time=1000;const source=metadata();
 const authors=createLiteraryAuthors(db,{request:source.request,now:()=>time,queryTtlMs:10});
 await authors.ensure('Strugatsky');
 db.prepare("INSERT INTO literary_source_overrides VALUES(10,'movie:777','Novel','https://example.com/verified-adaptation',?)").run(time);
 time+=20;await authors.ensure('Strugatsky');
 assert.ok(literaryMovieIds(db,'Strugatsky').has(3));
 assert.equal(authors.sources([3])[0].sourceUrl,'https://example.com/verified-adaptation');db.close();
});

test('an exact author name excludes a different author with a longer matching name',()=>{
 const db=openDatabase(':memory:');fixture(db);createLiteraryAuthors(db,{request:async()=>{throw Error('Not needed');}});
 db.exec("INSERT INTO literary_authors VALUES(20,'Stephen King',1),(21,'Stephen King-Hall',1); INSERT INTO literary_author_names VALUES(20,'stephenking'),(21,'stephenkinghall'),(21,'stephenking'); INSERT INTO literary_source_credits VALUES(20,'movie:1398','Novel','https://example.com',1),(21,'movie:73920','Novel','https://example.com',1)");
 assert.deepEqual([...literaryMovieIds(db,'Stephen King')],[1,4]);db.close();
});

test('HTTP author filter applies to browse, I-search, category result sets, details and logging',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-authors-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);fixture(db);db.close();const source=metadata();let searched;
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},downloadWorker:false,literaryAuthors:{request:source.request},intelligentSearch:{async search(q,movies){searched=movies;return {results:movies.map(x=>({id:x.id,score:1}))};},close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const call=(route,body,method='POST')=>fetch(base+route,body?{method,headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 try{
  const hints=await(await call('/api/people?kind=author&q=Strugatsky')).json();assert.deepEqual(hints.names,['Boris Strugatskiy']);
  const rows=await(await call('/api/browse?author=Strugatsky&type=film')).json();assert.equal(rows.total,1);
  await(await call('/api/isearch?q=mystery&author=Strugatsky&type=film')).json();assert.deepEqual(searched.map(x=>x.id),[1,4]);
  const detail=await(await call('/api/movies/1')).json();assert.equal(detail.literarySources[0].name,'Boris Strugatskiy');
  const created=await(await call('/api/categories',{name:'Adaptations'})).json(),category=created.category.id;
  const added=await(await call('/api/categories/'+category+'/items',{filterQuery:'author=Strugatsky&type=film'},'PUT')).json();assert.equal(added.added,1);
  const history=await(await call('/api/admin/searches?kind=isearch')).json();assert.equal(history.searches[0].filters.author,'Strugatsky');
  const combined=await(await call('/api/browse?author=Strugatsky&category='+category)).json();assert.equal(combined.total,1);
 }finally{await new Promise(resolve=>app.close(resolve));rmSync(folder,{recursive:true,force:true});}
});
