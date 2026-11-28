import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {openDatabase,importMovies} from '../core/database.js';
import {createBrowserCatalogue} from '../core/browse.js';
import {movieSpokenLanguages,matchesSpokenLanguage} from '../public/catalogue.js';
import {createApp} from '../server.js';

function fixture(db){
 importMovies(db,{id:'test',name:'Fixture',website:'https://example.com'},[
  {title:'Russian original',country:'United States',spokenLanguages:null},
  {title:'Bilingual film',country:'France',spokenLanguages:['French','Russian']},
  {title:'English film',country:'Russia',spokenLanguages:['English']},
  {title:'Unlisted language',country:'Russia',spokenLanguages:null,languageSubtitles:'English subtitles'},
  {title:'Russian original alias',country:'United States',spokenLanguages:['ru','russian']},
 ].map((r,i)=>({...r,providerId:'test',providerMovieId:String(i+1),year:2000,director:'Director',description:'Two people confront a difficult choice.',watchUrl:'https://example.com',sourceUrl:'https://example.com',checkedAt:'2026-11-28T00:00:00Z',offers:[]})));
 db.exec("CREATE TABLE IF NOT EXISTS movie_external_ids(movie_id INTEGER NOT NULL REFERENCES movies(id),source TEXT NOT NULL,external_id TEXT NOT NULL,evidence_json TEXT NOT NULL,checked_at TEXT NOT NULL,PRIMARY KEY(movie_id,source)); INSERT INTO movie_external_ids VALUES(1,'tmdb','movie:1','{}','2026-11-28'),(5,'tmdb','movie:1','{}','2026-11-28');");
}
test('spoken language uses recorded audio languages, not country or subtitle labels',()=>{
 assert.deepEqual(movieSpokenLanguages({country:'Russia',language_subtitles:'English subtitles'}),[]);
 assert.deepEqual(movieSpokenLanguages({spoken_languages_json:'["ru","Russian","English",null,{}]'}),['Russian','English']);
 assert.deepEqual(movieSpokenLanguages({spoken_languages_json:'broken'}),[]);
 assert.equal(matchesSpokenLanguage({spoken_languages_json:'["Russian","French"]'},'ru'),true);
 assert.equal(matchesSpokenLanguage({spoken_languages_json:'["Russian"]'},'English'),false);
 assert.equal(matchesSpokenLanguage({spoken_languages_json:null},'unknown'),true);
});
test('language filters combine with other criteria, preserve aliases and keep cached queries separate',()=>{
 const db=openDatabase(':memory:');try{fixture(db);const browser=createBrowserCatalogue(db),query=x=>browser.browse(new URLSearchParams(x));
 assert.deepEqual(browser.meta().languages,['English','French','Russian']);
 assert.deepEqual(query({language:'Russian'}).movies.map(m=>m.id),[2,1]);
 assert.equal(query({language:'English'}).total,1);
 assert.equal(query({language:'Russian',country:'Russia'}).total,0);
 assert.equal(query({language:'Russian',country:'France'}).total,1);
 assert.equal(query({language:'unknown'}).total,1);
 assert.equal(query({language:'Russian',search:'original'}).total,1);
 assert.equal(query({language:'Russian',list:'to-watch'}).total,0);
 assert.equal(browser.browse(new URLSearchParams({language:'Russian',list:'to-watch'}),new Set([1])).total,1);
 assert.equal(query({language:'Russian'}).total,2);
 }finally{db.close();}
});
test('language applies to HTTP browsing, I-search, similar films, category bulk adds and search history',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-language-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);fixture(db);db.close();let eligible,similar;
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},downloadWorker:false,intelligentSearch:{async search(q,movies){eligible=movies;return {results:movies.map(m=>({id:m.id,score:1}))};},async similar(seed,movies){similar=movies;return {results:[]};},close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 async function call(route,body,method='POST'){const r=await fetch(base+route,body?{method,headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify(body)}:{});assert.ok(r.ok,'HTTP '+r.status);return r.json();}
 try{
  const meta=await call('/api/browse/meta');assert.ok(meta.languages.includes('Russian'));
  assert.equal((await call('/api/browse?language=Russian&country=France')).total,1);
  await call('/api/isearch?q=choice&language=Russian&country=France');assert.deepEqual(eligible.map(m=>m.id),[2]);
  await call('/api/movies/1/similar?language=Russian');assert.deepEqual(similar.map(m=>m.id),[2]);
  const created=await call('/api/categories',{name:'Russian audio'});
  assert.equal((await call('/api/categories/'+created.category.id+'/items',{filterQuery:'language=Russian'},'PUT')).added,2);
  const history=await call('/api/admin/searches?kind=isearch');assert.equal(history.searches[0].filters.language,'Russian');
 }finally{await new Promise(r=>app.close(r));rmSync(folder,{recursive:true,force:true});}
});
