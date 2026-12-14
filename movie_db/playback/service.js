import {createPlaybackHistory} from './history.js';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomBytes} from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isLocalAccountRequest} from '../core/accounts.js';
import {isSameOriginWrite} from '../core/request-origin.js';
import {matchJellyfinFiles} from '../core/jellyfin.js';
import {createDvdPreparation} from './dvd.js';
import {createDvdWorkerClient} from './dvd-worker.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const digest=value=>createHash('sha256').update(value).digest('hex');
const failure=(message,statusCode=400)=>Object.assign(Error(message),{statusCode});
const opaque=()=>randomBytes(24).toString('base64url');
const guid=value=>String(value).replaceAll('-','').toLowerCase();
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createPlayback({databasePath=resolve(root,'data/movies.sqlite'),configPath=resolve(root,'data/playback.json'),
 grantsPath=resolve(dirname(databasePath),'playback-grants.sqlite'),config:provided,fetcher=fetch,now=Date.now,dvdPreparation:injectedDvdPreparation,dvdWaitMs=1500}={}){
 const config=provided||JSON.parse(readFileSync(configPath,'utf8'));
 const base=new URL(config.baseUrl);
 if(base.protocol!=='http:'||base.username||base.password||!config.token||!config.userId)throw Error('Invalid private playback configuration');
 const dvdPreparation=injectedDvdPreparation||(config.dvdPreparation?.enabled?(config.dvdPreparation.workerToken?createDvdWorkerClient(config.dvdPreparation):createDvdPreparation({mediaRoot:config.dvdPreparation.mediaRoot,jellyfinMediaRoot:config.mediaRoot||'/media/movies',cacheRoot:config.dvdPreparation.cacheRoot,stateRoot:resolve(dirname(databasePath),'dvd-preparation'),probePath:config.dvdPreparation.probePath})):null);
 const db=new DatabaseSync(databasePath,{readOnly:true});db.exec('PRAGMA busy_timeout=1000');
 const grants=new DatabaseSync(grantsPath);grants.exec('PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS streaming_grants(email TEXT PRIMARY KEY,granted_at INTEGER NOT NULL)');
 const playbackHistory=createPlaybackHistory(grants,{now});
 // A film counts as watched once the viewer reaches its last 10% (or its end)
 // after at least 10 minutes of actual viewing, so skipping ahead does not count.
 let catalogue;
 function markWatched(s,progress){
  if(s.markedWatched||!progress)return;
  const reachedEnd=progress.state==='ended'||s.durationSeconds>0&&progress.positionSeconds>=s.durationSeconds*0.9;
  if(!reachedEnd||progress.watchedSeconds<Math.min(600,(s.durationSeconds||600)*0.25))return;
  s.markedWatched=true;
  try{
   if(!catalogue){catalogue=new DatabaseSync(databasePath);catalogue.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS user_watched(user_id TEXT NOT NULL,movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,added_at TEXT NOT NULL,PRIMARY KEY(user_id,movie_id))');}
   catalogue.prepare('INSERT OR IGNORE INTO user_watched(user_id,movie_id,added_at) VALUES(?,?,?)').run(s.email,s.movieId,new Date(now()).toISOString());
  }catch(error){s.markedWatched=false;console.error('Could not mark the film as watched:',error.message);}
 }
 const owner=config.ownerEmail.trim().toLowerCase(),sessions=new Map(),starting=new Set();
 const headers=(device='frame-playback')=>({Authorization:`MediaBrowser Client="Frame", Device="Frame playback", DeviceId="${device}", Version="1.0", Token="${config.token}"`});
 function identify(req){
  const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('frame_session='))?.slice(14);
  if(/^[A-Za-z0-9_-]{43}$/.test(token||'')){
   const key=digest(token),row=db.prepare('SELECT email,expires_at FROM frame_account_sessions WHERE token_hash=?').get(key);
   if(row&&row.expires_at>now())return {email:row.email,key};
  }
  if(isLocalAccountRequest(req))return {email:owner,key:'local-owner'};
  throw failure('Please sign in to Kino Lantern.',401);
 }
 function allowed(user){return user.email===owner||!!grants.prepare('SELECT 1 FROM streaming_grants WHERE email=?').get(user.email);}
 function authorize(req){const user=identify(req);if(!allowed(user))throw failure('The library owner has not enabled movie streaming for this account.',403);return user;}
 async function jsonRequest(path,{method='GET',body,device}={}){
  const r=await fetcher(new URL(path,base),{method,headers:{...headers(device),'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(20000),body:body?JSON.stringify(body):undefined});
  if(!r.ok)throw failure('The movie server is unavailable. Please try again shortly.',502);
  return r.status===204?null:r.json();
 }
 let library=null,libraryAt=0,pending;
 async function items(){
  if(library&&now()-libraryAt<60000)return library;
  if(!pending)pending=(async()=>{
   const rows=[];for(let start=0;start<20000;){const page=await jsonRequest(`Items?userId=${config.userId}&Recursive=true&IncludeItemTypes=Movie&Fields=Path,MediaSources&Limit=200&StartIndex=${start}`);rows.push(...page.Items);start+=page.Items.length;if(!page.Items.length||start>=page.TotalRecordCount)break;}
   library=rows;libraryAt=now();return rows;
  })().finally(()=>{pending=null;});return pending;
 }
 function file(id){const row=db.prepare('SELECT f.id,f.movie_id,f.relative_path,m.title FROM synology_files f JOIN movies m ON m.id=f.movie_id WHERE f.id=?').get(id);if(!row)throw failure('This Synology copy is no longer registered.',404);return row;}
 async function resolveItem(row){
  const links=matchJellyfinFiles([{id:row.id,relativePath:row.relative_path}],await items(),{baseUrl:base.href,serverId:'frame',mediaRoot:config.mediaRoot||'/media/movies'});
  if(links.length!==1)throw failure('This copy is not ready in the movie library. Please ask the owner to check it.',409);
  const id=new URLSearchParams(new URL(links[0].url).hash.split('?')[1]).get('id');
  return id;
 }
 function getSession(req,id){const user=authorize(req),s=sessions.get(id);if(!s||s.key!==user.key||s.expires<=now())throw failure('Playback expired. Open the movie again.',403);s.seen=now();return s;}
 function resource(s,value,parent=base){
  const url=new URL(value,parent);
  const parts=url.pathname.split('/');
  if(url.origin!==base.origin||parts[1]?.toLowerCase()!=='videos'||guid(parts[2])!==guid(s.itemId)||/%|\\|\.\./.test(url.pathname))throw failure('The movie server returned an unsupported stream.',502);
  // Query credentials stay in private server memory and are replaced with a header.
  for(const key of [...url.searchParams.keys()])if(/^(api_?key|token|access_token)$/i.test(key))url.searchParams.delete(key);
  const source=[...url.searchParams].find(([k])=>k.toLowerCase()==='mediasourceid')?.[1];
  if(source&&source!==s.sourceId)throw failure('Unexpected movie edition.',502);
  if(!s.resources.has(url.href)){
   if(s.resources.size>12000)throw failure('The movie contains too many stream resources.',502);
   const id=opaque();s.resources.set(url.href,id);s.urls.set(id,url);
  }
  return `/api/playback/sessions/${s.id}/resource/${s.resources.get(url.href)}`;
 }
 async function stop(s,reason='stopped'){
  if(!sessions.delete(s.id))return;
  playbackHistory.finish(s.historyId,reason);
  for(const controller of s.controllers)controller.abort();
  try{await jsonRequest('Sessions/Playing/Stopped',{method:'POST',device:s.device,body:{ItemId:s.itemId,MediaSourceId:s.sourceId,PlaySessionId:s.playSessionId,PositionTicks:0}});}catch{}
 }
 async function body(req){let n=0,chunks=[];for await(const c of req){n+=c.length;if(n>4096)throw failure('Request is too large.',413);chunks.push(c);}try{return JSON.parse(Buffer.concat(chunks));}catch{throw failure('Invalid playback request.');}}
 // Only same-site paths are accepted as the page to return to after watching.
 const safeReturn=url=>{const requested=new URL(url,'http://local').searchParams.get('returnTo')||'/';return requested.startsWith('/')&&!requested.startsWith('//')&&!requested.includes('\\')?requested:'/';};
 const send=(res,status,data,type='application/json')=>{res.writeHead(status,{'Content-Type':`${type}; charset=utf-8`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(type==='application/json'?JSON.stringify(data):data);};
 const server=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://local');
   if(req.headers['cf-ray']&&url.pathname.startsWith('/api/playback/sessions'))throw failure('Internet movie playback is being prepared. Please try again after the new streaming route is enabled.',503);
   if(!['GET','HEAD','POST','PUT','DELETE'].includes(req.method))throw failure('Method not allowed.',405);
   if(['POST','PUT','DELETE'].includes(req.method)&&!isSameOriginWrite(req.headers,config.publicOrigin))throw failure('Only same-origin playback requests are allowed.',403);
   if(url.pathname==='/api/playback/dvds'&&req.method==='GET'){
    if(identify(req).email!==owner)throw failure('Only the library owner can review DVD preparation.',403);
    return send(res,200,{enabled:!!dvdPreparation,dvds:dvdPreparation?await dvdPreparation.status():[]});
   }
   if(url.pathname==='/api/playback/dvds/retry'&&req.method==='POST'){
    if(identify(req).email!==owner)throw failure('Only the library owner can review DVD preparation.',403);
    if(!dvdPreparation)throw failure('Automatic DVD preparation is not enabled.',409);
    const b=await body(req);if(!Number.isSafeInteger(b.fileId)||b.fileId<1)throw failure('Choose a registered DVD.');
    const row=file(b.fileId);if(!/[/\\]VIDEO_TS[/\\]VIDEO_TS\.IFO$/i.test(row.relative_path))throw failure('Choose a registered DVD.');
    dvdPreparation.retry(row);const id=await resolveItem(row);
    void jsonRequest(`Users/${config.userId}/Items/${id}`).then(item=>dvdPreparation.prepare(row,item.MediaSources?.[0]||{})).catch(()=>{});
    return send(res,202,{queued:true});
   }
   if(url.pathname==='/api/playback/history'&&req.method==='GET'){
    if(identify(req).email!==owner)throw failure('Only the library owner can view playback history.',403);
    return send(res,200,playbackHistory.list({email:url.searchParams.get('email')||'',since:url.searchParams.get('since')||'',before:Number(url.searchParams.get('before')||0)}));
   }
   const progress=/^\/api\/playback\/sessions\/([\w-]+)\/progress$/.exec(url.pathname);
   if(progress&&req.method==='POST'){const s=getSession(req,progress[1]);markWatched(s,playbackHistory.update(s.historyId,await body(req)));return send(res,200,{recorded:true});}
   if(url.pathname==='/api/playback/grants'){
    const user=identify(req);if(user.email!==owner)throw failure('Only the library owner can manage streaming access.',403);
    if(['PUT','DELETE'].includes(req.method)){
     const b=await body(req),email=String(b.email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw failure('Enter a valid account email.');
     if(req.method==='PUT'){
      if(!db.prepare('SELECT 1 FROM frame_account_bindings WHERE email=?').get(email))throw failure('Ask this person to sign in and verify their Kino Lantern account first.',409);
      grants.prepare('INSERT OR REPLACE INTO streaming_grants VALUES(?,?)').run(email,now());
     }else{grants.prepare('DELETE FROM streaming_grants WHERE email=?').run(email);for(const s of sessions.values())if(s.email===email)void stop(s);}
    }else if(req.method!=='GET')throw failure('Method not allowed.',405);
    return send(res,200,{owner,grants:grants.prepare('SELECT email,granted_at FROM streaming_grants ORDER BY email').all()});
   }
   const watch=/^\/watch\/(\d+)$/.exec(url.pathname);
   if(watch){
    const user=authorize(req),row=file(Number(watch[1]));
    if(req.method!=='GET')throw failure('Method not allowed.',405);
    let html=await readFile(resolve(root,'playback/player.html'),'utf8');html=html.replaceAll('{{TITLE}}',escape(row.title)).replace('{{FILE_ID}}',String(row.id)).replace('{{OWNER}}',user.email===owner?'true':'false').replace('{{RETURN}}',escape(safeReturn(req.url)));
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; worker-src blob:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'");
    return send(res,200,html,'text/html');
   }
   if(url.pathname==='/api/playback/player.js'||url.pathname==='/api/playback/hls.js'){
    authorize(req);if(req.method!=='GET')throw failure('Method not allowed.',405);
    return send(res,200,await readFile(url.pathname.endsWith('/hls.js')?resolve(root,'node_modules/hls.js/dist/hls.min.js'):resolve(root,'playback/player.js')),'text/javascript');
   }
   if(url.pathname==='/api/playback/sessions'&&req.method==='POST'){
    const user=authorize(req),b=await body(req);
    if(starting.has(user.key)||sessions.size+starting.size>=(config.maxSessions||3))throw failure('Playback is busy. Please wait a moment and try again.',429);
    starting.add(user.key);
    try{
    if(!Number.isSafeInteger(b.fileId)||b.fileId<1)throw failure('Choose a registered Synology copy.');
    if(!['auto','compatible'].includes(b.mode||'auto'))throw failure('Invalid playback mode.');
    const subtitleIndex=b.subtitleStreamIndex??-1;
    if(!Number.isSafeInteger(subtitleIndex)||subtitleIndex< -1||subtitleIndex>255)throw failure('Choose a valid subtitle track.');
    if(subtitleIndex>=0&&!config.enableImageSubtitles)throw failure('DVD subtitle playback is still being prepared.',422);
    // -1 lets Jellyfin use the file's default audio track; otherwise the chosen track is streamed (the browser plays only one).
    const audioIndex=b.audioStreamIndex??-1;
    if(!Number.isSafeInteger(audioIndex)||audioIndex< -1||audioIndex>255)throw failure('Choose a valid audio track.');
    const previous=[...sessions.values()].filter(s=>s.key===user.key);for(const s of previous)await stop(s);
    if(sessions.size>=(config.maxSessions||3))throw failure('The library is busy. Please try again when another viewer finishes.',429);
    const row=file(b.fileId),itemId=await resolveItem(row),device='frame-'+opaque();
    const profile={Name:'Frame browser',MaxStreamingBitrate:config.maxBitrate||8000000,
     DirectPlayProfiles:b.mode==='compatible'?[]:[{Container:'mp4,m4v,webm',Type:'Video',VideoCodec:'h264,vp8,vp9',AudioCodec:'aac,mp3,opus,vorbis'}],
     TranscodingProfiles:[{Container:'ts',Type:'Video',VideoCodec:'h264',AudioCodec:'aac',Protocol:'hls',Context:'Streaming',MaxAudioChannels:'2',MinSegments:1,SegmentLength:6}],SubtitleProfiles:[{Format:'vtt',Method:'External'},...['dvdsub','pgssub','hdmv_pgs_subtitle','dvbsub','xsub'].map(Format=>({Format,Method:'Encode'}))]};
    const info=await jsonRequest(`Items/${itemId}/PlaybackInfo`,{method:'POST',device,body:{UserId:config.userId,MaxStreamingBitrate:config.maxBitrate||8000000,
     SubtitleStreamIndex:subtitleIndex,AlwaysBurnInSubtitleWhenTranscoding:subtitleIndex>=0,
     ...(audioIndex>=0?{AudioStreamIndex:audioIndex}:{}),
     AllowVideoStreamCopy:subtitleIndex<0,
     EnableDirectPlay:b.mode!=='compatible'&&subtitleIndex<0&&audioIndex<0,EnableDirectStream:subtitleIndex<0,EnableTranscoding:true,DeviceProfile:profile}});
    const source=info.MediaSources?.find(x=>!x.IsRemote&&!x.RequiresOpening);if(!source)throw failure('This edition cannot currently be played in the browser.',422);
    let dvdPlan=null,preparationWarning='';
    if(dvdPreparation&&/[/\\]VIDEO_TS[/\\]VIDEO_TS\.IFO$/i.test(row.relative_path)){
     let timer;try{
      const result=await Promise.race([dvdPreparation.prepare(row,source).then(plan=>({plan})),new Promise(resolve=>{timer=setTimeout(()=>resolve({preparing:true}),dvdWaitMs);})]);
      if(result.preparing)return send(res,202,{preparing:true,message:'Preparing this DVD for the first time…'});
      dvdPlan=result.plan;
     }catch(error){
      preparationWarning='DVD subtitles need a review by the library owner.';
      console.error('DVD preparation needs review for file '+row.id+': '+(error.code||'DVD_REVIEW'));
      if(subtitleIndex>=0)throw failure(preparationWarning,422);
     }finally{clearTimeout(timer);}
    }
    const choices=(source.MediaStreams||[]).filter(x=>x.Type==='Subtitle'&&Number.isSafeInteger(x.Index)).map((x,i)=>({index:x.Index,label:dvdPlan?.labels[x.Index]||config.subtitleLabels?.[row.id]?.[x.Index]||((!x.Language||x.Language==='und')?`Subtitle ${i+1} (${x.IsTextSubtitleStream?'text':'DVD / image'})`:x.DisplayTitle||x.Language),language:dvdPlan?.streams.find(s=>s.index===x.Index)?.language||x.Language||''}));
    if(subtitleIndex>=0&&!choices.some(x=>x.index===subtitleIndex))throw failure('This subtitle track is no longer available.',422);
    const audioStreams=(source.MediaStreams||[]).filter(x=>x.Type==='Audio'&&Number.isSafeInteger(x.Index));
    const audioChoices=audioStreams.map((x,i)=>({index:x.Index,label:[x.Title&&!String(x.DisplayTitle||'').includes(x.Title)?x.Title:'',x.DisplayTitle||((!x.Language||x.Language==='und')?`Audio ${i+1}`:x.Language)].filter(Boolean).join(' · '),language:x.Language||''}));
    if(audioIndex>=0&&!audioChoices.some(x=>x.index===audioIndex))throw failure('This audio track is no longer available.',422);
    const selectedAudio=audioIndex>=0?audioIndex:(source.DefaultAudioStreamIndex??audioStreams.find(x=>x.IsDefault)?.Index??audioStreams[0]?.Index??-1);
    const s={id:opaque(),email:user.email,key:user.key,movieId:row.movie_id,durationSeconds:(source.RunTimeTicks||0)/1e7,itemId,sourceId:source.Id,playSessionId:info.PlaySessionId,device,
     expires:now()+6*3600000,seen:now(),resources:new Map(),urls:new Map(),controllers:new Set()};
    const direct=subtitleIndex<0&&audioIndex<0&&source.SupportsDirectPlay&&['mp4','m4v','webm'].includes(source.Container);
    let stream=direct?`Videos/${itemId}/stream?static=true&mediaSourceId=${encodeURIComponent(source.Id)}`:source.TranscodingUrl;
    if(!stream)throw failure('This edition requires a playback format the browser cannot use.',422);
    if(subtitleIndex>=0){
     // DVD sources may omit the requested index from PlaybackInfo's URL.
     // Carry the validated choice explicitly to Jellyfin's transcoder.
     const target=new URL(stream,base);for(const key of [...target.searchParams.keys()])if(/^(?:subtitlestreamindex|subtitlemethod|allowvideostreamcopy)$/i.test(key))target.searchParams.delete(key);
     target.searchParams.set('SubtitleStreamIndex',String(subtitleIndex));target.searchParams.set('SubtitleMethod','Encode');target.searchParams.set('AllowVideoStreamCopy','false');stream=target.href;
    }
    if(audioIndex>=0&&!direct){
     // Carry the chosen audio track explicitly, as for subtitles, in case PlaybackInfo's URL omits it.
     const target=new URL(stream,base);for(const key of [...target.searchParams.keys()])if(/^audiostreamindex$/i.test(key))target.searchParams.delete(key);
     target.searchParams.set('AudioStreamIndex',String(audioIndex));stream=target.href;
    }
    const src=resource(s,stream),subtitles=(source.MediaStreams||[]).filter(x=>x.Type==='Subtitle'&&x.IsTextSubtitleStream&&x.DeliveryUrl).map(x=>({label:x.DisplayTitle||x.Language||'Subtitles',language:x.Language||'',src:resource(s,x.DeliveryUrl)}));
    s.historyId=playbackHistory.begin(user,row);
    sessions.set(s.id,s);
    try{await jsonRequest('Sessions/Playing',{method:'POST',device,body:{ItemId:itemId,MediaSourceId:source.Id,PlaySessionId:s.playSessionId,PlayMethod:direct?'DirectPlay':'Transcode',CanSeek:true}});}catch{}
    return send(res,201,{id:s.id,src,type:direct?'direct':'hls',subtitles,subtitleChoices:config.enableImageSubtitles?choices:[],selectedSubtitle:subtitleIndex,audioChoices,selectedAudio,preparationWarning,expiresAt:s.expires});
    }finally{starting.delete(user.key);}
   }
   const route=/^\/api\/playback\/sessions\/([\w-]+)(?:\/resource\/([\w-]+))?$/.exec(url.pathname);
   if(route){
    const s=getSession(req,route[1]);
    if(!route[2]&&req.method==='DELETE'){await stop(s);return send(res,200,{stopped:true});}
    if(!route[2]||!['GET','HEAD'].includes(req.method))throw failure('Method not allowed.',405);
    const target=s.urls.get(route[2]);if(!target)throw failure('Unknown stream resource.',404);
    const range=req.headers.range;if(range&&!/^bytes=\d*-\d*$/.test(range))throw failure('Invalid byte range.',416);
    const controller=new AbortController();s.controllers.add(controller);
    const timeout=setTimeout(()=>controller.abort(),30000);
    res.on('close',()=>controller.abort());
    const verify=setInterval(()=>{try{getSession(req,s.id);}catch{controller.abort();}},10000);verify.unref();
    try{
     const upstream=await fetcher(target,{method:req.method,headers:{...headers(s.device),...(range?{Range:range}:{}),'Accept-Encoding':'identity'},redirect:'error',signal:controller.signal});clearTimeout(timeout);
     if(![200,206,416].includes(upstream.status)){await upstream.body?.cancel();throw failure('The movie stream is unavailable. Try compatible playback.',502);}
     if(/\.m3u8$/i.test(target.pathname)&&req.method==='GET'){
      let bytes=0,chunks=[];for await(const chunk of upstream.body){bytes+=chunk.length;if(bytes>2000000)throw failure('Invalid stream manifest.',502);chunks.push(chunk);}
      const text=Buffer.concat(chunks).toString();if(!text.startsWith('#EXTM3U'))throw failure('Invalid stream manifest.',502);
      const rewritten=text.split('\n').map(line=>line.startsWith('#')?line.replace(/URI="([^"]+)"/g,(_,uri)=>`URI="${resource(s,uri,target)}"`):line.trim()?resource(s,line.trim(),target):line).join('\n');
      return send(res,200,rewritten,'application/vnd.apple.mpegurl');
     }
     const outgoing={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
     for(const name of ['content-type','content-length','content-range','accept-ranges','etag','last-modified'])if(upstream.headers.has(name))outgoing[name]=upstream.headers.get(name);
     res.writeHead(upstream.status,outgoing);
     if(req.method==='HEAD')res.end();else await pipeline(Readable.fromWeb(upstream.body),res);
    }finally{clearTimeout(timeout);clearInterval(verify);s.controllers.delete(controller);}
    return;
   }
   throw failure('Not found.',404);
  }catch(error){
   if(res.destroyed)return;
   if(res.headersSent){res.destroy();return;}
   if(error.statusCode===401&&req.url.startsWith('/watch/')){res.writeHead(303,{Location:'/login?next='+encodeURIComponent(req.url),'Cache-Control':'no-store'});return res.end();}
   if(req.method==='GET'&&/^\/watch\/\d+(?:\?|$)/.test(req.url)){
    const denied=error.statusCode===403,title=denied?'Streaming access is not enabled':'Unable to open this movie';
    const message=denied?'Your Kino Lantern account does not have permission to stream the Synology library. Ask the library owner to enable streaming for your account.':error.statusCode?error.message:'Playback is temporarily unavailable. Please try again.';
    const returnTo=safeReturn(req.url),nonce=opaque();
    res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'`);
    return send(res,error.statusCode||502,`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · Kino Lantern</title><style>body{margin:0;background:#111210;color:#eee9df;font:18px system-ui,sans-serif}main{max-width:640px;margin:12vh auto;padding:28px}h1{font:36px Georgia,serif}p{line-height:1.6}a{display:inline-block;margin-top:16px;padding:12px 18px;background:#e9b665;color:#141410;border-radius:6px;text-decoration:none}</style></head><body><main><p>Kino Lantern</p><h1>${escape(title)}</h1><p>${escape(message)}</p><a id="return-to-frame" href="${escape(returnTo)}">Back to previous results</a></main><script nonce="${nonce}">document.querySelector('#return-to-frame').addEventListener('click',function(event){event.preventDefault();if(history.length>1){history.back();return;}window.close();setTimeout(function(){location.assign(document.querySelector('#return-to-frame').href);},150);});</script></body></html>`,'text/html');
   }
   send(res,error.statusCode||502,{error:error.statusCode?error.message:'Playback is temporarily unavailable. Please try again.'});
  }
 });
 const cleanup=setInterval(()=>{for(const s of sessions.values())if(s.expires<=now()||(!s.controllers.size&&now()-s.seen>180000))void stop(s,'expired');},10000);cleanup.unref();
 server.on('close',()=>{clearInterval(cleanup);for(const s of sessions.values())void stop(s);db.close();grants.close();catalogue?.close();});
 return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const server=createPlayback();server.listen(4319,'127.0.0.1',()=>console.log('Frame playback listening on loopback port 4319'));
}
