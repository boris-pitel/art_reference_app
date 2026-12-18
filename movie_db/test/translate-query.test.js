import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {once} from 'node:events';
import {openDatabase} from '../core/database.js';import {createApp} from '../server.js';
import {needsTranslation,createQueryTranslator,translationPayload} from '../isearch/translate-query.js';

const reply=text=>({ok:true,async json(){return {status:'completed',output:[{content:[{type:'output_text',text}]}]};}});

test('only descriptions in another script are translated, and quoted dialogue never is',()=>{
 assert.equal(needsTranslation('Племя каннибалов съели журналистов, производство Италия'),true);
 assert.equal(needsTranslation('ქალი და მამაკაცი მთებში'),true);
 assert.equal(needsTranslation('cannibals eat journalists in the jungle'),false);
 assert.equal(needsTranslation('Une femme attend son mari'),false);
 assert.equal(needsTranslation('"Я вернусь" сказал он'),false);
 assert.equal(translationPayload('текст').input,'текст');
});

test('translator asks once per description, cleans the reply and reports failures',async()=>{
 assert.equal(createQueryTranslator({apiKey:''}),null);
 const sent=[];const translator=createQueryTranslator({apiKey:'key',request:async(url,init)=>{sent.push(JSON.parse(init.body));return reply('  A cannibal tribe eats\n journalists. Italian film. ');}});
 assert.equal(translator.cached('Племя'),undefined);
 assert.equal(await translator.translate('Племя'),'A cannibal tribe eats journalists. Italian film.');
 assert.equal(await translator.translate('Племя'),'A cannibal tribe eats journalists. Italian film.');
 assert.equal(sent.length,1);assert.equal(translator.cached('Племя'),'A cannibal tribe eats journalists. Italian film.');
 const broken=createQueryTranslator({apiKey:'key',request:async()=>({ok:false})});
 await assert.rejects(broken.translate('Племя'));
});

test('plot search uses the English translation and falls back to the original when translation fails',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-translate-')),path=join(folder,'movies.sqlite'),db=openDatabase(path);
 db.exec("INSERT INTO movies(id,title,year,country,content_type,director) VALUES(1,'Jungle',1980,'Italy','film','Someone')");db.close();
 const searched=[];let failing=false;
 const app=createApp(path,{identity:{localEmail:'owner@example.com'},downloadWorker:false,
  queryTranslation:{apiKey:'key',request:async()=>failing?{ok:false}:reply('Cannibals eat journalists. Italian film.')},
  intelligentSearch:{async search(q,movies){searched.push(q);return {results:movies.map(x=>({id:x.id,score:1}))};},close(){}}});
 app.listen(0,'127.0.0.1');await once(app,'listening');const base='http://127.0.0.1:'+app.address().port;
 const ask=async q=>(await fetch(base+'/api/isearch?'+new URLSearchParams({q}))).json();
 try{
  const translated=await ask('Каннибалы съели журналистов');
  assert.equal(searched.at(-1),'Cannibals eat journalists. Italian film.');assert.equal(translated.translatedQuery,'Cannibals eat journalists. Italian film.');
  assert.equal(translated.query,'Каннибалы съели журналистов');
  const english=await ask('cannibals in the jungle');assert.equal(searched.at(-1),'cannibals in the jungle');assert.equal(english.translatedQuery,undefined);
  failing=true;const fallback=await ask('Другое описание');
  assert.equal(searched.at(-1),'Другое описание');assert.equal(fallback.translationFailed,true);assert.equal(fallback.results.length,1);
 }finally{app.close();await once(app,'close');rmSync(folder,{recursive:true,force:true});}
});
