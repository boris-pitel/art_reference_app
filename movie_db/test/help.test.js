import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';
import {chooseHelpLanguage} from '../public/help.js';

const html=readFileSync(new URL('../public/help.html',import.meta.url),'utf8');
const article=language=>html.match(new RegExp(`<article lang="${language}"[\\s\\S]*?</article>`))[0];

test('help opens in the language asked for, then the last one chosen, then the browser language',()=>{
 assert.equal(chooseHelpLanguage({requested:'ru',saved:'en',preferred:['en-US']}),'ru');
 assert.equal(chooseHelpLanguage({requested:'fr',saved:'ru'}),'ru');
 assert.equal(chooseHelpLanguage({preferred:['de','ru-RU','en']}),'ru');
 assert.equal(chooseHelpLanguage({preferred:['de']}),'en');assert.equal(chooseHelpLanguage(),'en');
});
test('both languages have the same sections, contents and button names',()=>{
 const ids=text=>[...text.matchAll(/<section id="..-([a-z]+)"/g)].map(match=>match[1]),count=(text,tag)=>text.split(tag).length-1;
 const en=article('en'),ru=article('ru');
 assert.ok(ids(en).length>5);assert.deepEqual(ids(en),ids(ru));
 for(const [language,text] of [['en',en],['ru',ru]])assert.deepEqual([...text.matchAll(/href="#(..)-([a-z]+)"/g)].map(match=>match[1]+match[2]),ids(text).map(id=>language+id));
 for(const tag of ['<li>','<summary>','<h3>'])assert.equal(count(en,tag),count(ru,tag),tag);
 const names=text=>new Set([...text.matchAll(/<b(?: lang="en")?>([^<]+)<\/b>/g)].map(match=>match[1]));
 assert.deepEqual([...names(ru)].filter(name=>!names(en).has(name)),[]);
});
test('help can be read without signing in, shows nothing private, and leaves the library closed',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-help-')),path=join(folder,'movies.sqlite');openDatabase(path).close();
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},accounts:{config:{mode:'frame',publicOrigin:'https://movies.example.com'}},downloadWorker:false,playbackEnabled:false,intelligentSearch:{close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const visit=(route,outside=true)=>fetch(base+route,{redirect:'manual',headers:outside?{'x-forwarded-for':'203.0.113.5'}:{}});
 try{
  for(const route of ['/help','/help?lang=ru']){const response=await visit(route),text=await response.text();assert.equal(response.status,200);
   assert.match(text,/<a href="\/login">Sign in<\/a>/);assert.match(text,/Как пользоваться Kino Lantern/);
   assert.doesNotMatch(text,/id="tab-|library tabs|synology|jellyfin|infuse|home library|owner@/i);}
  assert.equal((await visit('/help.js')).status,200);
  for(const route of ['/','/friends','/app.js'])assert.equal((await visit(route)).status,303,route);
  assert.equal((await visit('/api/browse')).status,401);
  assert.match(await(await visit('/help',false)).text(),/id="tab-help" href="\/help" aria-current="page"/);
  assert.match(await(await visit('/login')).text(),/href="\/help\?lang=ru"/);
 }finally{await new Promise(done=>app.close(done));rmSync(folder,{recursive:true,force:true});}
});
