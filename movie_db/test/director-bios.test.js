import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createDirectorBios,shortDescription} from '../core/director-bios.js';
import {directorKey} from '../public/catalogue.js';

function database(films){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE directors(id INTEGER PRIMARY KEY,name TEXT,name_key TEXT UNIQUE,movie_count INTEGER);
 CREATE TABLE movies(id INTEGER,title TEXT,year INTEGER);CREATE TABLE movie_directors(movie_id INTEGER,director_id INTEGER);CREATE TABLE movie_external_ids(movie_id INTEGER,source TEXT,external_id TEXT)`);
 for(const [id,name,tmdb] of films){
  db.prepare('INSERT INTO directors(name,name_key,movie_count) VALUES(?,?,1) ON CONFLICT(name_key) DO UPDATE SET movie_count=movie_count+1').run(name,directorKey(name));
  db.prepare('INSERT INTO movies VALUES(?,?,2000)').run(id,'Film '+id);
  db.prepare('INSERT INTO movie_directors VALUES(?,(SELECT id FROM directors WHERE name_key=?))').run(id,directorKey(name));
  if(tmdb)db.prepare("INSERT INTO movie_external_ids VALUES(?,'tmdb',?)").run(id,tmdb);
 }
 return db;
}
const credit=(id,name,job='Director')=>({id,name,job});
// Answers by address; a missing one is a 404.
function web(answers){
 const calls=[];
 const fetcher=async url=>{
  calls.push(url);const key=url.hostname==='api.themoviedb.org'?url.pathname.slice(2):url.hostname;
  let value=answers[key];if(typeof value==='function')value=value(url);if(value instanceof Error)throw value;if(value instanceof Response)return value;
  return value===undefined?new Response('{}',{status:404}):new Response(JSON.stringify(value));
 };
 return {fetcher,calls};
}
const wikidata=(id,title)=>({entities:{[id]:{sitelinks:{enwiki:{title}}}}});
const article=(extract,title,item)=>({query:{pages:[{extract,title,pageprops:{wikibase_item:item}}]}});

test('the description keeps whole sentences, drops the opening brackets and respects initials',()=>{
 const text='Andrei Tarkovsky (Russian: Андрей (Арсеньевич), pronounced [x] ; 4 April 1932 – 29 December 1986) was a Soviet film director. He admired Cecil B. DeMille and others. '+'A longer sentence about his films. '.repeat(40);
 const short=shortDescription(text);
 assert.match(short,/^Andrei Tarkovsky was a Soviet film director\. He admired Cecil B\. DeMille and others\. A longer/);
 assert.ok(short.length<=650&&short.endsWith('films.'));
 assert.equal(shortDescription('She is a director (and painter).'),'She is a director (and painter).');
 assert.equal(shortDescription('One. Cecil B. '+'long '.repeat(300),{target:30}),'One.');
 const cut=shortDescription('word '.repeat(400));assert.ok(cut.length<=651&&cut.endsWith('…'));
 assert.equal(shortDescription(null),'');
});

test('directors sharing a name are told apart by the film, and answers are remembered',async()=>{
 const db=database([[1,'Steve McQueen','movie:10'],[2,'Steve McQueen','movie:20']]);
 const long='is a film director whose work is widely known. '.repeat(5);
 const {fetcher,calls}=web({'/movie/10/credits':{crew:[credit(100,'Steve McQueen')]},'/movie/20/credits':{crew:[credit(200,'Steve McQueen'),credit(300,'Steve McQueen','Producer')]},
  '/person/100':{name:'Steve McQueen',birthday:'1969-10-09',place_of_birth:'London, England',external_ids:{wikidata_id:'Q1'},biography:'TMDB text.'},'/person/200':{birthday:'1930-03-24',deathday:'1980-11-07',biography:'A different person.'},
  'www.wikidata.org':wikidata('Q1','Steve McQueen (director)'),'en.wikipedia.org':url=>url.searchParams.get('titles')==='Steve McQueen (director)'?article('Steve McQueen '+long,'Steve McQueen (director)','Q1'):article('The actor.','Steve McQueen','Q2')});
 const bios=createDirectorBios(db,{apiKey:'k',fetcher});
 const [first,same]=await Promise.all([bios.get('Steve McQueen',1),bios.get('Steve McQueen',1)]);
 assert.deepEqual(first,same);assert.equal(first.source,'Wikipedia');assert.equal(first.facts,'Born 1969 · London, England');
 assert.equal(first.sourceUrl,'https://en.wikipedia.org/wiki/Steve_McQueen_(director)');assert.equal(first.films,2);
 assert.equal(calls.length,5);
 const second=await bios.get('Steve McQueen',2);
 assert.equal(second.text,'A different person.');assert.equal(second.source,'TMDB');assert.equal(second.facts,'1930–1980');
 // The name alone is ambiguous, so no description is better than a wrong one.
 const unknown=await bios.get('Steve McQueen');assert.equal(unknown.text,undefined);assert.deepEqual(unknown.titles,['Film 1 (2000)','Film 2 (2000)']);
 const before=calls.length;await bios.get('Steve McQueen',1);await bios.get('Steve McQueen');assert.equal(calls.length,before);
});

test('a film without credits falls back to the director’s other films; failures are not remembered',async()=>{
 const db=database([[1,'Ann Example',null],[2,'Ann Example','tv:5']]);
 const answers={'/tv/5/aggregate_credits':{crew:[{id:7,name:'Ann Example',jobs:[{job:'Director'}]}]},'/person/7':new Error('offline')};
 const {fetcher}=web(answers),bios=createDirectorBios(db,{apiKey:'secret',fetcher});
 await assert.rejects(bios.get('Ann Example',1),error=>error.statusCode===502&&!error.message.includes('secret'));
 answers['/person/7']={biography:'Ann Example directs.'};
 assert.equal((await bios.get('Ann Example',1)).text,'Ann Example directs.');
 await assert.rejects(bios.get('Nobody Known'),{statusCode:404});
 assert.deepEqual(await createDirectorBios(db,{apiKey:'',fetcher}).get('Ann Example',1),{name:'Ann Example',films:2});
});

test('when Wikipedia says wait, Frame stops asking it, shows TMDB’s text and returns later',async()=>{
 const db=database([[1,'Ann Example','movie:1'],[2,'Bob Example','movie:2']]);let time=1e12,busy=true;
 const person=(name,item)=>({name,biography:name+' from TMDB.',external_ids:{wikidata_id:item}});
 const {fetcher,calls}=web({'/movie/1/credits':{crew:[credit(1,'Ann Example')]},'/movie/2/credits':{crew:[credit(2,'Bob Example')]},'/person/1':person('Ann Example','Q1'),'/person/2':person('Bob Example','Q2'),
  'en.wikipedia.org':()=>busy?new Response('wait',{status:429,headers:{'retry-after':'40'}}):article('Ann Example from Wikipedia, told at much greater length.','Ann Example','Q1')});
 const bios=createDirectorBios(db,{apiKey:'k',fetcher,now:()=>time}),asked=()=>calls.filter(url=>url.hostname==='en.wikipedia.org').length;
 const first=await bios.get('Ann Example',1);assert.equal(first.source,'TMDB');assert.equal('provisional' in first,false);
 assert.equal((await bios.get('Bob Example',2)).source,'TMDB');assert.equal(asked(),1);
 busy=false;time+=2*3600000;
 assert.equal((await bios.get('Ann Example',1)).source,'Wikipedia');assert.equal(asked(),2);
});
