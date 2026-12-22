import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,mkdir,writeFile,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createBitTorrent,parseTorrent,complete} from '../downloads/bittorrent.js';
import {createPipeline} from '../downloads/pipeline.js';
import {relativeFile,locateFiles,moveFiles,inside,videoFile} from '../downloads/files.js';
import {filenameIdentity,createMovieMatcher} from '../downloads/matching.js';
import {openDatabase} from '../core/database.js';
import {createApp} from '../server.js';
const hash='A'.repeat(40);
function row(){const r=Array(27).fill(0);Object.assign(r,{0:hash,1:136,2:'Film.2000.1080p.mkv',3:7,4:1000,8:0,18:0,26:String.raw`M:\movies\_Incoming`});return r;}
async function fixture(){const folder=await mkdtemp(join(tmpdir(),'frame-download-'));assert.ok(inside(tmpdir(),resolve(folder)));const root=join(folder,'movies'),incoming=join(root,'_Incoming');await mkdir(incoming,{recursive:true});return {folder,root,incoming,async close(){assert.ok(inside(tmpdir(),resolve(folder)));await rm(folder,{recursive:true,force:true});}};}
test('BitTorrent API authenticates with a token, reads exact completion and cannot remove file contents',async()=>{
 const calls=[],client=createBitTorrent({port:8080,username:'owner',password:'private'},{fetcher:async(url,options)=>{calls.push({url,options});if(url.endsWith('token.html'))return new Response('<div id="token">safe-token</div>',{headers:{'set-cookie':'GUID=cookie; HttpOnly'}});const q=new URL(url).searchParams;assert.equal(q.get('token'),'safe-token');assert.equal(options.redirect,'manual');if(q.get('list'))return Response.json({torrents:[row()]});if(q.get('action')==='getfiles')return Response.json({files:[hash,[['Film.mkv',7,7,2]]]});return Response.json({});}});
 const torrent=(await client.list())[0];assert.ok(complete(torrent));assert.equal(complete({...torrent,status:138}),false);assert.equal(complete({...torrent,remaining:1}),false);assert.equal(complete({...torrent,progress:999}),false);
 assert.equal((await client.files(hash))[0].downloaded,7);await client.stop(hash);await client.forget(hash);
 assert.ok(calls.some(c=>c.url.includes('action=stop')));assert.ok(calls.some(c=>c.url.includes('action=remove')));assert.ok(!calls.some(c=>c.url.includes('removedata')));
 await assert.rejects(client.stop('../bad'));assert.throws(()=>createBitTorrent({port:80,username:'u',password:'p'}));assert.throws(()=>parseTorrent([]));
});
test('filename parsing and automatic identity require a unique exact title/year match',async()=>{
 assert.deepEqual(filenameIdentity('La.Dolce.Vita.1960.1080p.mkv'),{title:'La Dolce Vita',year:1960});
 const data={id:1,title:'La Dolce Vita',original_title:'La dolce vita',release_date:'1960-01-01',credits:{crew:[{job:'Director',name:'Federico Fellini'}]}};
 const matcher=createMovieMatcher('unused',{client:{async request(path){return {checkedAt:'2026-11-15',data:path==='/search/movie'?{results:[data]}:data};}}});
 assert.equal((await matcher.automatic('La.Dolce.Vita.1960.mkv')).director,'Federico Fellini');assert.equal(await matcher.automatic('La.Dolce.Vita.mkv'),null);assert.equal(await matcher.automatic('Other.1960.mkv'),null);
});
test('BitTorrent file manifests accept both single-job and grouped modern response shapes',async()=>{
 for(const files of [[hash,[['Film.mkv',7,7,2]]],[[hash,[['Film.mkv',7,7,2]]]]]){
  const client=createBitTorrent({port:8080,username:'u',password:'p'},{fetcher:async url=>url.endsWith('token.html')?new Response('<div id="token">abc+/=</div>'):Response.json({files})});
  assert.equal((await client.files(hash))[0].downloaded,7);
 }
 const client=createBitTorrent({port:8080,username:'u',password:'p'},{fetcher:async url=>url.endsWith('token.html')?new Response('<div id="token">t</div>'):Response.json({files:[['B'.repeat(40),[]]]})});
 await assert.rejects(client.files(hash),/Unrecognized/);
});

test('review details distinguish same-title films and tolerate incomplete metadata without importing',async()=>{
 const calls=[];const matcher=createMovieMatcher('unused',{client:{async request(path){calls.push(path);return {data:{id:42,title:'Faust',original_title:'Фауст',release_date:'2011-09-08',runtime:140,production_countries:[{name:'Russia'}],credits:{crew:[{job:'Director',name:'Aleksandr Sokurov'}],cast:[{name:'Johannes Zeiler'}]},overview:'A scholar makes a bargain.'}};}}});
 const movie=await matcher.preview(42);assert.equal(movie.director,'Aleksandr Sokurov');assert.equal(movie.year,2011);assert.equal(movie.runtime,140);assert.deepEqual(movie.cast,['Johannes Zeiler']);assert.deepEqual(movie.countries,['Russia']);assert.deepEqual(calls,['/movie/42']);
 await assert.rejects(matcher.preview('../42'),/identity/);assert.equal(calls.length,1);
 const incomplete=createMovieMatcher('unused',{client:{async request(){return {data:{id:7,title:'Faust'}};}}});
 const partial=await incomplete.preview(7);assert.equal(partial.year,null);assert.equal(partial.director,'');assert.deepEqual(partial.cast,[]);
 await assert.rejects(incomplete.details(7),/director\/year/);
 const noDirector={id:7,title:'Yoga',original_title:'Yoga',release_date:'2006-01-01',credits:{cast:[{name:'Barbara Benagh'}]}};
 const reviewed=createMovieMatcher('unused',{client:{async request(){return {data:noDirector};}}});
 await assert.rejects(reviewed.details(7),/director\/year/);
 const filled=await reviewed.details(7,{director:'Michael Wohl'});
 assert.equal(filled.expected.director,'Michael Wohl');
 assert.deepEqual(filled.item.credits.crew,[{job:'Director',name:'Michael Wohl'}]);
 assert.deepEqual(filled.item.credits.cast,noDirector.credits.cast);
 assert.equal(noDirector.credits.crew,undefined);
 assert.equal((await matcher.details(42,{director:'Other Name'})).director,'Aleksandr Sokurov');
 const mismatch=createMovieMatcher('unused',{client:{async request(){return {data:{id:8}};}}});await assert.rejects(mismatch.preview(7),/differs/);
});
test('file validation rejects traversal and partial file counters, and keeps non-video sidecars',async()=>{
 const f=await fixture();try{
  for(const path of ['../a.mkv','C:\\secret.mkv','a.mkv:stream','folder./a.mkv','\\\\host\\share'])assert.throws(()=>relativeFile(path));
  await writeFile(join(f.incoming,'Film.mkv'),'1234567');await writeFile(join(f.incoming,'Film.srt'),'sub');
  const files=[{index:0,name:'Film.mkv',size:7,downloaded:7,priority:2},{index:1,name:'Film.srt',size:3,downloaded:3,priority:2}];
  assert.equal((await locateFiles({directory:f.incoming},files,f)).length,2);
  await assert.rejects(locateFiles({directory:f.incoming},[{...files[0],downloaded:6}],f),/not finished/);
  assert.equal(await locateFiles({directory:join(f.root,'existing')},files,f),null);
 }finally{await f.close();}
});
test('completed jobs stop, move subtitles, publish and index once; a failed indexing step resumes without moving twice',async()=>{
 const f=await fixture();try{
  await writeFile(join(f.incoming,'Film.mkv'),'1234567');await writeFile(join(f.incoming,'Film.srt'),'sub');
  const jobs=new Map(),store={get:k=>structuredClone(jobs.get(k)),put:j=>jobs.set(j.hash,structuredClone(j)),all:()=>[...jobs.values()].map(j=>structuredClone(j))};
  let torrent={...parseTorrent(row()),directory:f.incoming,status:201,uploadSpeed:5},forgot=false,imports=0,indexCalls=0,moves=0,attached,notified=[];
  const api={async list(){return forgot?[]:[torrent];},async files(){return [{index:0,name:'Film.mkv',size:7,downloaded:7,priority:2},{index:1,name:'Film.srt',size:3,downloaded:3,priority:2}];},async stop(){torrent={...torrent,status:136,uploadSpeed:0};},async forget(){assert.equal(indexCalls,2);forgot=true;}};
  const metadata={title:'Film',director:'Director',year:2000,expected:{},item:{},checkedAt:'2026-11-15'};let clock=0;
  const pipeline=createPipeline({store,api,matcher:{automatic:async()=>metadata},db:null,root:f.root,incoming:f.incoming,now:()=>clock,
   notifyLibrary:async job=>{notified.push(job.destination);return {status:'notified'};},
   importMetadata(){imports++;return {movieId:77};},move:async(...args)=>{moves++;return moveFiles(...args);},attach:async(_db,id,path)=>{assert.equal(id,77);attached=path;},indexer:async()=>{indexCalls++;if(indexCalls===1)throw new Error('Transient model failure');}});
  await pipeline.tick();assert.equal(jobs.get(hash).stage,'indexing');assert.match(jobs.get(hash).error,/Transient/);assert.equal(forgot,false);
  clock=600000;await pipeline.tick();assert.equal(jobs.get(hash).stage,'ready');assert.equal(imports,1);assert.equal(moves,1);assert.equal(forgot,true);
  assert.match(attached,/Director\\Film \(2000\)\\Film.mkv$/);
  assert.equal(await readFile(join(f.root,'Director','Film (2000)','Film.srt'),'utf8'),'sub');
  await pipeline.tick();assert.equal(imports,1);
  assert.equal(notified.length,1,'Jellyfin is notified once even though indexing was retried');assert.match(notified[0],/Director\\Film \(2000\)$/);
 }finally{await f.close();}
});
test('incomplete torrents and torrents outside Incoming never move or publish; ambiguous matches stop for review',async()=>{
 const jobs=new Map(),store={get:k=>structuredClone(jobs.get(k)),put:j=>jobs.set(j.hash,structuredClone(j)),all:()=>[...jobs.values()]};
 let torrent={...parseTorrent(row()),progress:500,remaining:3},stops=0,moved=0;
 const api={list:async()=>[torrent],stop:async()=>{stops++;torrent={...torrent,status:136};},files:async()=>[{index:0,name:'Film.mkv',size:7,downloaded:7,priority:2}]};
 const pipeline=createPipeline({store,api,matcher:{automatic:async()=>null},locate:async()=>[{index:0,name:'Film.mkv'}],move:async()=>{moved++;}});
 await pipeline.tick();assert.equal(stops,0);assert.equal(jobs.get(hash).stage,'downloading');
 torrent={...torrent,progress:1000,remaining:0};await pipeline.tick();assert.equal(jobs.get(hash).stage,'review');assert.equal(moved,0);assert.ok(stops>0);
 torrent={...torrent,hash:'B'.repeat(40),directory:String.raw`M:\movies\Existing`};await pipeline.tick();assert.equal(jobs.has(torrent.hash),false);
});
test('a download without a film never asks for a review and leaves the list with its torrent',async()=>{
 const jobs=new Map(),store={get:k=>structuredClone(jobs.get(k)),put:j=>jobs.set(j.hash,structuredClone(j)),all:()=>[...jobs.values()].map(j=>structuredClone(j))};
 const old='C'.repeat(40),film='D'.repeat(40);jobs.set(old,{hash:old,stage:'review',files:[{name:'Album/01.mp3'}]});jobs.set(film,{hash:film,stage:'review',files:[{name:'Film.mkv'}]});
 let torrent={...parseTorrent(row()),progress:1000,remaining:0,status:136},present=true,reads=0;
 const pipeline=createPipeline({store,api:{list:async()=>present?[torrent]:[],stop:async()=>{},files:async()=>{reads++;return [{index:0,name:'01.flac',size:7,downloaded:7,priority:2}];}},matcher:{},locate:async()=>[{index:0,name:'01.flac'}]});
 await pipeline.tick();assert.equal(jobs.get(hash).stage,'other');assert.equal(jobs.get(old).stage,'absent');assert.equal(jobs.get(film).stage,'review');
 await pipeline.tick();assert.equal(reads,1,'it is not processed again');
 present=false;await pipeline.tick();assert.equal(jobs.get(hash).stage,'absent');assert.equal(jobs.get(film).stage,'review');
});
test('director filing preserves existing editions and recovers a move interrupted before its journal update',async()=>{
 const f=await fixture();try{
  await writeFile(join(f.incoming,'Film.mkv'),'newdata');await writeFile(join(f.incoming,'Film.srt'),'sub');
  const old=join(f.root,'Director','Film (2000)');await mkdir(old,{recursive:true});await writeFile(join(old,'Film.mkv'),'olddata');
  const files=await locateFiles({directory:f.incoming},[{index:0,name:'Film.mkv',size:7,downloaded:7,priority:2},{index:1,name:'Film.srt',size:3,downloaded:3,priority:2}],f);
  const job={hash,files,mainFile:0};let persisted,calls=0;
  await assert.rejects(moveFiles(job,{title:'Film',director:'Director',year:2000},async j=>{calls++;if(calls===1)persisted=structuredClone(j);else throw new Error('Simulated restart');},f),/Simulated restart/);
  const primary=await moveFiles(persisted,{title:'Film',director:'Director',year:2000},()=>{},f);
  assert.equal(await readFile(primary,'utf8'),'newdata');assert.equal(await readFile(join(old,'Film.mkv'),'utf8'),'olddata');
  assert.equal(await readFile(join(persisted.destination,'Film.srt'),'utf8'),'sub');
 }finally{await f.close();}
});

test('unfinished status follows actual transfers and hides removed client jobs without losing checkpoints',async()=>{
 const jobs=new Map(),store={get:k=>structuredClone(jobs.get(k)),put:j=>jobs.set(j.hash,structuredClone(j)),all:()=>[...jobs.values()]};
 let torrent={...parseTorrent(row()),progress:700,remaining:2,status:201,downloadSpeed:0},present=true,offline=false;
 const pipeline=createPipeline({store,api:{async list(){if(offline)throw Error('Client offline');return present?[torrent]:[];}}});
 await pipeline.tick();assert.equal(jobs.get(hash).message,'Waiting for data in BitTorrent');
 torrent.downloadSpeed=1000;await pipeline.tick();assert.equal(jobs.get(hash).message,'Downloading');
 torrent.status=233;await pipeline.tick();assert.equal(jobs.get(hash).message,'Paused in BitTorrent');
 torrent.status=136;await pipeline.tick();assert.equal(jobs.get(hash).message,'Stopped in BitTorrent');
 const reviewHash='B'.repeat(40);jobs.set(reviewHash,{hash:reviewHash,stage:'review',files:[{name:'Kept.mkv'}]});
 present=false;offline=true;await assert.rejects(pipeline.tick(),/offline/);assert.equal(jobs.get(hash).stage,'downloading');
 offline=false;await pipeline.tick();assert.equal(jobs.get(hash).stage,'absent');assert.equal(jobs.get(hash).progress,700);assert.equal(jobs.get(reviewHash).stage,'review');
 present=true;await pipeline.tick();assert.equal(jobs.get(hash).stage,'downloading');assert.equal(jobs.get(hash).message,'Stopped in BitTorrent');
});
test('flat DVD imports restore VIDEO_TS and resume interrupted moves without losing title sets',async()=>{
 const f=await fixture();try{
  assert.ok(videoFile('TheSecondCircle/VIDEO_TS.IFO'));assert.ok(videoFile('Film/VIDEO_TS/VIDEO_TS.IFO'));assert.ok(!videoFile('VTS_01_0.IFO'));assert.ok(!videoFile('VTS_01_1.VOB'));
  const names=['VIDEO_TS.IFO','VIDEO_TS.BUP','VIDEO_TS.VOB','VTS_01_0.IFO','VTS_01_1.VOB','VTS_02_1.VOB','notes.txt'];
  await mkdir(join(f.incoming,'TheSecondCircle'));
  for(const name of names)await writeFile(join(f.incoming,'TheSecondCircle',name),'1234567');
  const files=await locateFiles({directory:f.incoming},names.map((name,index)=>({index,name:'TheSecondCircle/'+name,size:7,downloaded:7,priority:2})),f);
  const job={hash,files,mainFile:0};let persisted,calls=0;
  await assert.rejects(moveFiles(job,{title:'The Second Circle',director:'Sokurov',year:1990},j=>{if(++calls===1)persisted=structuredClone(j);else throw Error('Interrupted');},f),/Interrupted/);
  const primary=await moveFiles(persisted,{title:'The Second Circle',director:'Sokurov',year:1990},()=>{},f);
  assert.match(primary,/VIDEO_TS\\VIDEO_TS\.IFO$/);
  for(const name of names)assert.equal(await readFile(join(persisted.destination,'TheSecondCircle',...(name==='notes.txt'?[]:['VIDEO_TS']),name),'utf8'),'1234567');
 }finally{await f.close();}
});

test('HTTP download credentials stay local and owner APIs reject cross-origin writes',async()=>{
 const f=await fixture(),databasePath=join(f.folder,'catalogue.sqlite');openDatabase(databasePath).close();
 const fake=createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url.includes('token.html'))res.end('<div id="token">test-token</div>');else res.end('{"torrents":[]}');});fake.listen(0,'127.0.0.1');await once(fake,'listening');
 const app=createApp(databasePath,{downloadWorker:false,intelligentSearch:{close(){}}});app.listen(0,'127.0.0.1');await once(app,'listening');const base=`http://127.0.0.1:${app.address().port}`;
 const post=(body,headers={})=>fetch(base+'/api/downloads/config',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 try{
  assert.equal((await post({},{Origin:'https://foreign.example'})).status,403);
  assert.equal((await post({},{'x-forwarded-for':'203.0.113.1'})).status,401);
  assert.equal((await post({port:fake.address().port,username:'owner',password:'private'})).status,200);
  const status=await (await fetch(base+'/api/downloads')).json();assert.equal(status.configured,true);assert.equal(status.local,true);assert.ok(!JSON.stringify(status).includes('private'));assert.ok(!JSON.stringify(status).includes('username'));
  assert.equal((await fetch(base+'/downloads')).status,200);
 }finally{await new Promise(r=>app.close(r));await new Promise(r=>fake.close(r));await f.close();}
});
