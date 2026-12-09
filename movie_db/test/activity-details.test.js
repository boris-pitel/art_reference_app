import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ensureAccountActivity,recordAccountActivity,listActivityEvents} from '../core/account-activity.js';
import {describeDevice,requestDetails,summarizeBody,movieFromPath} from '../core/activity-details.js';

test('records each action with its details next to the daily total',()=>{
 const db=new DatabaseSync(':memory:');ensureAccountActivity(db);
 const at=Date.UTC(2026,11,9,10,0,0);
 recordAccountActivity(db,'a@example.com','browse',at,{query:{genre:'Anthology'}});
 recordAccountActivity(db,'a@example.com','browse',at+5000,{query:{length:'short'}});
 recordAccountActivity(db,'a@example.com','critic-search',at,{movie:{id:1}});
 assert.equal(db.prepare("SELECT count FROM frame_user_activity WHERE kind='browse'").get().count,2);
 const events=listActivityEvents(db,{email:'a@example.com',day:'2026-12-09',kind:'browse'});
 assert.deepEqual(events.map(event=>event.details.query),[{length:'short'},{genre:'Anthology'}]);
 assert.equal(listActivityEvents(db,{email:'a@example.com',day:'2026-12-09',kind:'critic-search'}).length,1);
 recordAccountActivity(db,'a@example.com','browse',at+91*86400000,{});
 assert.equal(listActivityEvents(db,{email:'a@example.com',day:'2026-12-09',kind:'browse'}).length,0);
});

test('describes devices, including TV browsers',()=>{
 assert.deepEqual(describeDevice('Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7633) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.3.1 like Chrome/120.0 Safari/537.36').browser,'Amazon Silk');
 assert.equal(describeDevice('Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7633) Silk/120').os,'Fire TV');
 assert.equal(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1').browser,'Safari');
 assert.equal(describeDevice('').browser,'Unknown');
});

test('request details keep same-site pages and drop secrets from bodies',()=>{
 const req={method:'GET',headers:{host:'movies.example',referer:'https://movies.example/?genre=Drama','user-agent':'x'}};
 const details=requestDetails(req,new URL('https://movies.example/api/browse?genre=Drama&limit=48'));
 assert.equal(details.page,'/?genre=Drama');assert.deepEqual(details.query,{genre:'Drama',limit:'48'});
 assert.equal(requestDetails({...req,headers:{...req.headers,referer:'https://elsewhere.example/'}},new URL('https://movies.example/api/browse')).page,null);
 assert.deepEqual(summarizeBody({name:'Noir',password:'x',apiKey:'y',movieIds:[1,2]}),{name:'Noir',movieIds:[1,2]});
});

test('finds the film from the API path',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT,year INTEGER)');db.prepare('INSERT INTO movies VALUES(5,?,1945)').run('Dead of Night');
 assert.deepEqual(movieFromPath(db,'/api/watchlist/5'),{id:5,title:'Dead of Night',year:1945});
 assert.deepEqual(movieFromPath(db,'/api/movies/5/critiques'),{id:5,title:'Dead of Night',year:1945});
 assert.equal(movieFromPath(db,'/api/browse'),null);
});

test('admin lists a user\'s favorites, recommendations and categories',async()=>{
 const {createAdmin}=await import('../core/admin.js');
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT,year INTEGER,director TEXT);
  CREATE TABLE frame_account_bindings(email TEXT);CREATE TABLE frame_account_sessions(token_hash TEXT,email TEXT,created_at INTEGER,expires_at INTEGER);
  CREATE TABLE user_watchlist(user_id TEXT,movie_id INTEGER,added_at TEXT);CREATE TABLE user_recommendations(user_id TEXT,movie_id INTEGER,added_at TEXT);
  CREATE TABLE user_categories(id INTEGER PRIMARY KEY,user_id TEXT,name TEXT,name_key TEXT,created_at TEXT);CREATE TABLE category_movies(category_id INTEGER,movie_id INTEGER,added_at TEXT);`);
 db.prepare('INSERT INTO movies VALUES(1,?,1945,?)').run('Dead of Night','Alberto Cavalcanti');db.prepare('INSERT INTO movies VALUES(2,?,1964,?)').run('Kwaidan','Masaki Kobayashi');
 db.exec(`INSERT INTO user_watchlist VALUES('a@example.com',1,'2026-12-01'),('a@example.com',2,'2026-12-05'),('b@example.com',1,'2026-12-02');
  INSERT INTO user_recommendations VALUES('a@example.com',2,'2026-12-03');INSERT INTO user_categories VALUES(7,'a@example.com','Ghosts','ghosts','2026-12-01');INSERT INTO category_movies VALUES(7,2,'2026-12-04');`);
 const lists=createAdmin(db,{dataPath:'.'}).savedLists('A@example.com');
 assert.deepEqual(lists.favorites.map(m=>m.title),['Kwaidan','Dead of Night']);
 assert.deepEqual(lists.recommendations.map(m=>m.id),[2]);
 assert.deepEqual(lists.categories.map(c=>[c.name,c.movies.map(m=>m.title)]),[['Ghosts',['Kwaidan']]]);
 assert.throws(()=>createAdmin(db,{dataPath:'.'}).savedLists('nobody'),/Choose a user/);
});
