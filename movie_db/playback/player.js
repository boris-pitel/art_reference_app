const main=document.querySelector('main'),video=document.querySelector('video'),status=document.querySelector('#status');
let session=null,hls=null,currentMode='auto';
const subtitleSelect=document.querySelector('#subtitles'),audioSelect=document.querySelector('#audio');
// -1 means the file's default audio track (which keeps direct play possible); set once the viewer picks a track.
let chosenAudio=-1;
async function request(path,options){const r=await fetch(path,options);const data=await r.json();if(!r.ok)throw Error(data.error||'Playback is unavailable.');return data;}
let playbackState='paused';
async function reportProgress(keepalive=false){if(!session)return;const position=Number.isFinite(video.currentTime)?video.currentTime:0;try{const r=await fetch(`/api/playback/sessions/${session.id}/progress`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:playbackState,positionSeconds:position}),keepalive});if(r.status===403&&!keepalive)void renew();}catch{}}
// A viewing session ends after six hours, also while paused. Open a new one at the same spot instead of
// stopping silently once the buffered minutes run out. At most once a minute, so a real fault still shows.
let renewing=false,lastRenewal=0;
async function renew(){
 if(renewing||!session)return false;
 if(Date.now()-lastRenewal<60000)return false;
 renewing=true;lastRenewal=Date.now();
 try{await start(currentMode,Number(subtitleSelect.value),true);if(session)status.textContent='Playback continues from where you were.';}finally{renewing=false;}
 return true;
}
for(const [event,state]of [['playing','playing'],['pause','paused'],['waiting','buffering'],['seeking','buffering'],['ended','ended']])video.addEventListener(event,()=>{playbackState=state;void reportProgress();});
const progressTimer=setInterval(()=>{void reportProgress();},15000);
window.addEventListener('pagehide',()=>clearInterval(progressTimer));
async function stop(){if(!session)return;await reportProgress(true);if(!session)return;const id=session.id;session=null;try{await fetch(`/api/playback/sessions/${id}`,{method:'DELETE',headers:{'Content-Type':'application/json'},keepalive:true});}catch{}}
async function start(mode='auto',subtitleStreamIndex=Number(subtitleSelect.value),resume=false){
 const position=resume?video.currentTime:0,wasPlaying=resume&&!video.paused;currentMode=mode;
 subtitleSelect.disabled=true;audioSelect.disabled=true;
 document.querySelector('#compatible').disabled=true;status.textContent='Preparing your movie…';
 try{
  hls?.destroy();hls=null;video.pause();video.removeAttribute('src');video.load();await stop();video.querySelectorAll('track').forEach(t=>t.remove());
  let prepared;
  do{prepared=await request('/api/playback/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fileId:Number(main.dataset.fileId),mode,subtitleStreamIndex,audioStreamIndex:chosenAudio})});
   if(prepared.preparing){status.textContent=prepared.message;await new Promise(resolve=>setTimeout(resolve,1500));}
  }while(prepared.preparing);
  session=prepared;
  subtitleSelect.replaceChildren(new Option('Off','-1'));
  for(const choice of session.subtitleChoices||[])subtitleSelect.add(new Option(choice.label,String(choice.index)));
  subtitleSelect.value=String(session.selectedSubtitle??-1);
  subtitleSelect.parentElement.hidden=!(session.subtitleChoices||[]).length;
  audioSelect.replaceChildren(...(session.audioChoices||[]).map(choice=>new Option(choice.label,String(choice.index))));
  audioSelect.value=String(session.selectedAudio??-1);
  audioSelect.parentElement.hidden=(session.audioChoices||[]).length<2;
  for(const item of session.subtitles){const t=document.createElement('track');t.kind='subtitles';t.label=item.label;t.srclang=item.language;t.src=item.src;video.append(t);}
  // Only Apple browsers play HLS natively and reliably; Android-based TV browsers (Fire TV Silk) claim support but fail, so they use hls.js.
  const nativeHls=video.canPlayType('application/vnd.apple.mpegurl')&&(/Apple/.test(navigator.vendor||'')||!window.Hls?.isSupported());
  if(session.type==='direct'||nativeHls)video.src=session.src;
  else if(window.Hls?.isSupported()){
   hls=new Hls({maxBufferLength:30,maxMaxBufferLength:60,backBufferLength:30});hls.loadSource(session.src);hls.attachMedia(video);
   hls.on(Hls.Events.ERROR,async(_,data)=>{if(!data.fatal)return;if(data.type===Hls.ErrorTypes.NETWORK_ERROR&&await renew())return;status.textContent='The movie could not be played. Try compatible playback, or ask the owner to check the movie server.';});
  }else throw Error('This browser cannot play this edition. Try Safari or a current version of Chrome.');
  if(resume)video.addEventListener('loadedmetadata',()=>{if(position>0)video.currentTime=position;if(wasPlaying)video.play().catch(()=>{});},{once:true});
  status.textContent=session.preparationWarning||(subtitleStreamIndex>=0?'Subtitles selected. Press Play to watch.':'Press Play to watch. Select subtitles above, or use the player controls for full screen.');
 }catch(e){status.textContent=e.message;}finally{document.querySelector('#compatible').disabled=false;subtitleSelect.disabled=false;audioSelect.disabled=false;}
}
video.addEventListener('error',async()=>{if(video.error?.code===MediaError.MEDIA_ERR_NETWORK&&await renew())return;status.textContent='This video format could not be played. Try compatible playback.';});
video.addEventListener('ended',stop);window.addEventListener('pagehide',stop);document.querySelector('#compatible').onclick=()=>start('compatible',Number(subtitleSelect.value),true);
subtitleSelect.onchange=()=>start(currentMode,Number(subtitleSelect.value),true);
audioSelect.onchange=()=>{chosenAudio=Number(audioSelect.value);start(currentMode,Number(subtitleSelect.value),true);};
start();
