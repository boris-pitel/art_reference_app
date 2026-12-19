import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {createPlayback} from '../playback/service.js';

test('Frame playback scopes every stream to a verified session and membership, rewrites manifests without credentials, and revokes active sessions',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'frame-playback-')),path=join(dir,'movies.sqlite'),db=new DatabaseSync(path);
 db.exec(`CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT); INSERT INTO movies VALUES(1,'A movie');
 CREATE TABLE synology_files(id INTEGER PRIMARY KEY,movie_id INTEGER,relative_path TEXT); INSERT INTO synology_files VALUES(7,1,'Director/Film.mkv'); INSERT INTO synology_files VALUES(8,1,'Director/DVD/VIDEO_TS/VIDEO_TS.IFO');
 CREATE TABLE frame_account_sessions(token_hash TEXT,email TEXT,expires_at INTEGER);
 CREATE TABLE frame_account_bindings(email TEXT PRIMARY KEY,provider_id TEXT,verified_at INTEGER);`);
 db.exec("CREATE TABLE frame_membership(email TEXT PRIMARY KEY,level TEXT,changed_at INTEGER)");
 const setLevel=(email,level)=>db.prepare('INSERT OR REPLACE INTO frame_membership VALUES(?,?,0)').run(email,level);
 let at=100000;
 const owner='owner@example.com',viewer='viewer@example.com',other='other@example.com';
 const token=email=>email===owner?'a'.repeat(43):email===viewer?'b'.repeat(43):'c'.repeat(43);
 for(const email of [owner,viewer,other]){db.prepare('INSERT INTO frame_account_sessions VALUES(?,?,?)').run(createHash('sha256').update(token(email)).digest('hex'),email,at+1000000);db.prepare('INSERT INTO frame_account_bindings VALUES(?,?,?)').run(email,email,at);}
 const requests=[];let external=false,dvdCalls=0,dvdNeedsReview=false,dvdPending=null;
 const service=createPlayback({databasePath:path,grantsPath:join(dir,'grants.sqlite'),now:()=>at,dvdWaitMs:5,
  config:{baseUrl:'http://nas:8096',token:'private-jellyfin-key',userId:'internal-user',ownerEmail:owner,publicOrigin:'https://frame.example',mediaRoot:'/media/movies',enableImageSubtitles:true},
  dvdPreparation:{async status(){return [{fileId:8,state:'checked'}];},retry(){},async prepare(){dvdCalls++;if(dvdPending)await dvdPending;if(dvdNeedsReview)throw Object.assign(Error('Uncertain title'),{code:'DVD_REVIEW'});return {labels:{5:'English (DVD)'},streams:[{index:5,language:'en'}]};}},
  fetcher:async(input,options)=>{
   const url=new URL(input);requests.push({url,options});assert.equal(url.origin,'http://nas:8096');assert.ok(options.headers.Authorization.includes('private-jellyfin-key'));
   if(url.pathname==='/Items')return Response.json({Items:[{Id:'abc123',Path:'/media/movies/Director/Film.mkv'},{Id:'dvd123',Path:'/media/movies/Director/DVD'}],TotalRecordCount:2});
   if(url.pathname.endsWith('/PlaybackInfo'))return Response.json({PlaySessionId:'ps',MediaSources:[{Id:'source1',RunTimeTicks:6e10,Container:'mkv',IsRemote:false,TranscodingUrl:external?'https://evil.example/videos/abc123/master.m3u8':`/videos/${url.pathname.includes('dvd123')?'dvd123':'abc123'}/master.m3u8?ApiKey=private-jellyfin-key`,DefaultAudioStreamIndex:1,MediaStreams:[{Type:'Audio',Index:1,Language:'ita',DisplayTitle:'Italian - AC3 - Stereo - Default',IsDefault:true},{Type:'Audio',Index:2,Language:'rus',Title:'Voice-over',DisplayTitle:'Russian - AC3 - Stereo'},{Type:'Subtitle',Index:5,Codec:'dvdsub',IsTextSubtitleStream:false},{Type:'Subtitle',Index:6,Language:'eng',DisplayTitle:'English',IsTextSubtitleStream:false}]}]});
   if(url.pathname.endsWith('master.m3u8'))return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nmain.m3u8?api_key=private-jellyfin-key\n');
   if(url.pathname.endsWith('main.m3u8'))return new Response('#EXTM3U\n#EXTINF:6,\nhls1/main/0.ts\n');
   if(url.pathname.endsWith('.ts'))return new Response('video-bytes',{status:206,headers:{'Content-Type':'video/mp2t','Content-Range':'bytes 0-10/100','Accept-Ranges':'bytes'}});
   if(url.pathname.startsWith('/Sessions/'))return new Response(null,{status:204});
   throw Error('Unexpected upstream request');
  }});
 await new Promise(r=>service.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>service.close(r));db.close();rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+service.address().port;
 async function request(path,{email=owner,method='GET',body}={}){return fetch(base+path,{method,headers:{'X-Forwarded-Proto':'https',...(email?{Cookie:'frame_session='+token(email)}:{}),...(method==='GET'?{}:{Origin:base,'Content-Type':'application/json'})},body:body?JSON.stringify(body):undefined,redirect:'manual'});}
 assert.equal((await request('/watch/7',{email:null})).status,303);
 const deniedPage=await request('/watch/7?returnTo=%2F%3Fdirector%3DWajda',{email:viewer});assert.equal(deniedPage.status,403);assert.match(deniedPage.headers.get('content-type'),/text\/html/);const deniedHtml=await deniedPage.text();assert.match(deniedHtml,/not available for your account/);assert.doesNotMatch(deniedHtml,/synology|jellyfin|stream/i);assert.match(deniedHtml,/Back to previous results/);assert.match(deniedHtml,/href="\/\?director=Wajda"/);assert.match(deniedHtml,/history.back\(\)/);assert.match(deniedHtml,/window.close\(\)/);assert.match(deniedPage.headers.get('content-security-policy'),/script-src 'nonce-/);const unsafeReturn=await(await request('/watch/7?returnTo=%2F%2Fevil.example',{email:viewer})).text();assert.match(unsafeReturn,/id="return-to-frame" href="\/"/);assert.ok(!deniedHtml.includes('private-jellyfin-key'));
 const deniedStart=await request('/api/playback/sessions',{email:viewer,method:'POST',body:{fileId:7}});assert.equal(deniedStart.status,403);assert.match(deniedStart.headers.get('content-type'),/application\/json/);assert.match((await deniedStart.json()).error,/not available for your account/);
 assert.equal((await request('/api/playback/history',{email:viewer})).status,403);
 assert.equal((await request('/api/playback/dvds',{email:viewer})).status,403);
 assert.equal((await request('/api/playback/dvds/retry',{email:viewer,method:'POST',body:{fileId:8}})).status,403);
 assert.equal((await request('/api/playback/dvds')).status,200);
 setLevel(viewer,'family');
 assert.equal((await request('/api/playback/history',{email:viewer})).status,403);
 setLevel(other,'admin');assert.equal((await request('/api/playback/history',{email:other})).status,200);setLevel(other,'general');
 assert.equal((await request('/watch/7',{email:viewer})).status,200);
 const playerHtml=await(await request('/watch/7?returnTo=%2F%3Fdirector%3DOtar%2BIosseliani%26movie%3D151633',{email:viewer})).text();assert.match(playerHtml,/<a href="\/\?director=Otar\+Iosseliani&amp;movie=151633">← Back to Kino Lantern<\/a>/);
 assert.match(await(await request('/watch/7?returnTo=https%3A%2F%2Fevil.example',{email:viewer})).text(),/<a href="\/">← Back to Kino Lantern<\/a>/);
 assert.match(await(await request('/watch/7',{email:viewer})).text(),/<a href="\/">← Back to Kino Lantern<\/a>/);
 let r=await request('/api/playback/sessions',{email:viewer,method:'POST',body:{fileId:7}});assert.equal(r.status,201);
 const s=await r.json();
 assert.equal((await request('/api/playback/sessions/'+s.id+'/progress',{email:other,method:'POST',body:{state:'playing',positionSeconds:10}})).status,403);
 assert.equal((await request('/api/playback/sessions/'+s.id+'/progress',{email:viewer,method:'POST',body:{state:'playing',positionSeconds:10}})).status,200);
 at+=15000;await request('/api/playback/sessions/'+s.id+'/progress',{email:viewer,method:'POST',body:{state:'paused',positionSeconds:25}});
 const logged=await(await request('/api/playback/history?email=viewer')).json();assert.equal(logged.sessions[0].email,viewer);assert.equal(logged.sessions[0].title,'A movie');assert.equal(logged.sessions[0].watchedSeconds,15);assert.equal(logged.sessions[0].positionSeconds,25);assert.ok(!JSON.stringify(logged).includes(token(viewer)));
 const watchedRows=()=>{const read=new DatabaseSync(path,{readOnly:true});try{return read.prepare("SELECT 1 FROM sqlite_master WHERE name='user_watched'").get()?read.prepare('SELECT user_id,movie_id FROM user_watched').all().map(row=>({...row})):[];}finally{read.close();}};
 // Skipping to the credits does not count; ten minutes of real viewing near the end does.
 await request('/api/playback/sessions/'+s.id+'/progress',{email:viewer,method:'POST',body:{state:'playing',positionSeconds:5500}});at+=15000;await request('/api/playback/sessions/'+s.id+'/progress',{email:viewer,method:'POST',body:{state:'playing',positionSeconds:5515}});assert.deepEqual(watchedRows(),[]);
 for(let i=0;i<40;i++){at+=15000;await request('/api/playback/sessions/'+s.id+'/progress',{email:viewer,method:'POST',body:{state:'playing',positionSeconds:5530+i*15}});}
 assert.deepEqual(watchedRows(),[{user_id:viewer,movie_id:1}]);
assert.ok(!JSON.stringify(s).includes('private-jellyfin-key'));assert.ok(!JSON.stringify(s).includes('nas:8096'));
 assert.equal(s.subtitleChoices[0].label,'Subtitle 1 (DVD / image)');assert.equal(s.subtitleChoices[1].label,'English');
 r=await request('/api/playback/sessions',{method:'POST',body:{fileId:7,subtitleStreamIndex:'6'}});assert.equal(r.status,400);
 r=await request('/api/playback/sessions',{method:'POST',body:{fileId:7,subtitleStreamIndex:200}});assert.equal(r.status,422);
 r=await request('/api/playback/sessions',{method:'POST',body:{fileId:7,subtitleStreamIndex:6}});assert.equal(r.status,201);const selected=await r.json();assert.equal(selected.selectedSubtitle,6);
 const selection=JSON.parse(requests.filter(x=>x.url.pathname.endsWith('/PlaybackInfo')).at(-1).options.body);
 assert.equal(selection.SubtitleStreamIndex,6);assert.equal(selection.AlwaysBurnInSubtitleWhenTranscoding,true);assert.equal(selection.EnableDirectPlay,false);assert.equal(selection.EnableDirectStream,false);assert.ok(selection.DeviceProfile.SubtitleProfiles.some(x=>x.Format==='dvdsub'&&x.Method==='Encode'));
 await request('/api/playback/sessions/'+selected.id,{method:'DELETE'});
 assert.deepEqual(s.audioChoices.map(x=>[x.index,x.label]),[[1,'Italian - AC3 - Stereo - Default'],[2,'Voice-over · Russian - AC3 - Stereo']]);assert.equal(s.selectedAudio,1);
 assert.equal(JSON.parse(requests.filter(x=>x.url.pathname.endsWith('/PlaybackInfo'))[0].options.body).AudioStreamIndex,undefined);
 r=await request('/api/playback/sessions',{method:'POST',body:{fileId:7,audioStreamIndex:9}});assert.equal(r.status,422);
 r=await request('/api/playback/sessions',{method:'POST',body:{fileId:7,audioStreamIndex:2}});assert.equal(r.status,201);const dubbed=await r.json();assert.equal(dubbed.selectedAudio,2);
 const audioSelection=JSON.parse(requests.filter(x=>x.url.pathname.endsWith('/PlaybackInfo')).at(-1).options.body);assert.equal(audioSelection.AudioStreamIndex,2);assert.equal(audioSelection.EnableDirectPlay,false);
 await request(dubbed.src);assert.equal(requests.filter(x=>x.url.pathname.endsWith('master.m3u8')).at(-1).url.searchParams.get('AudioStreamIndex'),'2');
 await request('/api/playback/sessions/'+dubbed.id,{method:'DELETE'});
 assert.equal(dvdCalls,0);
 let finish;dvdPending=new Promise(resolve=>{finish=resolve;});
 r=await request('/api/playback/sessions',{method:'POST',body:{fileId:8}});assert.equal(r.status,202);assert.equal((await r.json()).preparing,true);finish();dvdPending=null;
 r=await request('/api/playback/sessions',{method:'POST',body:{fileId:8,subtitleStreamIndex:5}});const dvd=await r.json();assert.equal(r.status,201);assert.equal(dvd.subtitleChoices[0].label,'English (DVD)');assert.equal(dvd.subtitleChoices[0].language,'en');assert.equal(dvdCalls,2);
 dvdNeedsReview=true;
 r=await request('/api/playback/sessions',{method:'POST',body:{fileId:8,subtitleStreamIndex:5}});assert.equal(r.status,422);
 r=await request('/api/playback/sessions',{method:'POST',body:{fileId:8}});assert.equal(r.status,201);assert.match((await r.json()).preparationWarning,/review/);
 assert.equal((await request(s.src,{email:other})).status,403);
 assert.equal((await request(s.src,{email:owner})).status,403);
 let manifest=await (await request(s.src,{email:viewer})).text();assert.ok(!manifest.includes('private-jellyfin-key'));assert.ok(!manifest.includes('nas:8096'));
 const nested=manifest.split('\n').find(x=>x.startsWith('/api/'));
 manifest=await (await request(nested,{email:viewer})).text();const segment=manifest.split('\n').find(x=>x.startsWith('/api/'));
 r=await request(segment,{email:viewer});assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 0-10/100');assert.equal(await r.text(),'video-bytes');
 assert.equal((await request(s.src.replace(/resource\/.+$/,'resource/forged'),{email:viewer})).status,404);
 setLevel(viewer,'general');
 assert.equal((await request(segment,{email:viewer})).status,403);
 external=true;r=await request('/api/playback/sessions',{method:'POST',body:{fileId:7}});assert.equal(r.status,502);
 external=false;r=await request('/api/playback/sessions',{method:'POST',body:{fileId:7}});const expiring=await r.json();
 at+=7*3600000;assert.equal((await request(expiring.src)).status,401);
 assert.ok(requests.every(x=>!x.url.searchParams.has('ApiKey')&&!x.url.searchParams.has('api_key')));
});

test('general members can play only public-domain films, lose access when the mark is removed, and leave one place free',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'frame-public-')),path=join(dir,'movies.sqlite'),db=new DatabaseSync(path);
 db.exec(`CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT); INSERT INTO movies VALUES(1,'Open film'),(2,'Private film');
 CREATE TABLE synology_files(id INTEGER PRIMARY KEY,movie_id INTEGER,relative_path TEXT,public_domain INTEGER NOT NULL DEFAULT 0); INSERT INTO synology_files VALUES(7,1,'A/Open.mkv',1),(8,2,'A/Private.mkv',0);
 CREATE TABLE frame_account_sessions(token_hash TEXT,email TEXT,expires_at INTEGER);CREATE TABLE frame_membership(email TEXT PRIMARY KEY,level TEXT,changed_at INTEGER)`);
 const token=email=>email[0].repeat(43),people=['a@example.com','b@example.com','c@example.com','f@example.com'];
 for(const email of people)db.prepare('INSERT INTO frame_account_sessions VALUES(?,?,?)').run(createHash('sha256').update(token(email)).digest('hex'),email,1e15);
 db.prepare("INSERT INTO frame_membership VALUES('f@example.com','family',0)").run();
 const service=createPlayback({databasePath:path,grantsPath:join(dir,'grants.sqlite'),config:{baseUrl:'http://nas:8096',token:'key',userId:'u',ownerEmail:'owner@example.com',publicOrigin:'https://frame.example',mediaRoot:'/media/movies'},
  fetcher:async input=>{const url=new URL(input);
   if(url.pathname==='/Items')return Response.json({Items:[{Id:'open1',Path:'/media/movies/A/Open.mkv'},{Id:'private1',Path:'/media/movies/A/Private.mkv'}],TotalRecordCount:2});
   if(url.pathname.endsWith('/PlaybackInfo')){const id=url.pathname.split('/')[2];return Response.json({PlaySessionId:'ps',MediaSources:[{Id:'s',Container:'mkv',TranscodingUrl:'/videos/'+id+'/master.m3u8',MediaStreams:[]}]});}
   if(url.pathname.endsWith('.m3u8'))return new Response('#EXTM3U\n');
   return new Response(null,{status:204});}});
 await new Promise(r=>service.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>service.close(r));db.close();rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+service.address().port;
 const request=(route,email,body)=>fetch(base+route,{method:body?'POST':'GET',redirect:'manual',headers:{'X-Forwarded-Proto':'https',Cookie:'frame_session='+token(email),...(body?{Origin:base,'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const play=(email,fileId)=>request('/api/playback/sessions',email,{fileId}),[a,b,c,f]=people;
 assert.equal((await request('/watch/7',a)).status,200);assert.equal((await request('/api/playback/player.js',a)).status,200);
 assert.equal((await request('/watch/8',a)).status,403);assert.equal((await request('/watch/99',a)).status,403);
 for(const fileId of [8,99,'7',{},null])assert.equal((await play(a,fileId)).status,403);
 const first=await play(a,7);assert.equal(first.status,201);const started=await first.json();
 assert.equal((await request(started.src,a)).status,200);assert.equal((await request(started.src,b)).status,403);
 assert.equal((await play(b,7)).status,201);
 const full=await play(c,7);assert.equal(full.status,429);assert.doesNotMatch((await full.json()).error,/synology/i);
 assert.equal((await play(a,7)).status,201);
 assert.equal((await play(f,8)).status,201);
 const again=await (await play(a,7)).json().catch(()=>({}));
 db.exec('UPDATE synology_files SET public_domain=0 WHERE id=7');
 if(again.src)assert.equal((await request(again.src,a)).status,403);
 assert.equal((await request('/watch/7',a)).status,403);assert.equal((await request('/watch/7',f)).status,200);
});
