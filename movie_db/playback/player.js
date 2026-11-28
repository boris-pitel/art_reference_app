const main=document.querySelector('main'),video=document.querySelector('video'),status=document.querySelector('#status');
let session=null,hls=null,currentMode='auto';
const subtitleSelect=document.querySelector('#subtitles');
async function request(path,options){const r=await fetch(path,options);const data=await r.json();if(!r.ok)throw Error(data.error||'Playback is unavailable.');return data;}
async function stop(){if(!session)return;const id=session.id;session=null;try{await fetch(`/api/playback/sessions/${id}`,{method:'DELETE',headers:{'Content-Type':'application/json'},keepalive:true});}catch{}}
async function start(mode='auto',subtitleStreamIndex=Number(subtitleSelect.value),resume=false){
 const position=resume?video.currentTime:0,wasPlaying=resume&&!video.paused;currentMode=mode;
 subtitleSelect.disabled=true;
 document.querySelector('#compatible').disabled=true;status.textContent='Preparing your movie…';
 try{
  hls?.destroy();hls=null;video.pause();video.removeAttribute('src');video.load();await stop();video.querySelectorAll('track').forEach(t=>t.remove());
  let prepared;
  do{prepared=await request('/api/playback/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fileId:Number(main.dataset.fileId),mode,subtitleStreamIndex})});
   if(prepared.preparing){status.textContent=prepared.message;await new Promise(resolve=>setTimeout(resolve,1500));}
  }while(prepared.preparing);
  session=prepared;
  subtitleSelect.replaceChildren(new Option('Off','-1'));
  for(const choice of session.subtitleChoices||[])subtitleSelect.add(new Option(choice.label,String(choice.index)));
  subtitleSelect.value=String(session.selectedSubtitle??-1);
  subtitleSelect.parentElement.hidden=!(session.subtitleChoices||[]).length;
  for(const item of session.subtitles){const t=document.createElement('track');t.kind='subtitles';t.label=item.label;t.srclang=item.language;t.src=item.src;video.append(t);}
  if(session.type==='direct'||video.canPlayType('application/vnd.apple.mpegurl'))video.src=session.src;
  else if(window.Hls?.isSupported()){
   hls=new Hls({maxBufferLength:30,maxMaxBufferLength:60,backBufferLength:30});hls.loadSource(session.src);hls.attachMedia(video);
   hls.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal)status.textContent='The movie could not be played. Try compatible playback, or ask the owner to check the movie server.';});
  }else throw Error('This browser cannot play this edition. Try Safari or a current version of Chrome.');
  if(resume)video.addEventListener('loadedmetadata',()=>{if(position>0)video.currentTime=position;if(wasPlaying)video.play().catch(()=>{});},{once:true});
  status.textContent=session.preparationWarning||(subtitleStreamIndex>=0?'Subtitles selected. Press Play to watch.':'Press Play to watch. Select subtitles above, or use the player controls for full screen.');
 }catch(e){status.textContent=e.message;}finally{document.querySelector('#compatible').disabled=false;subtitleSelect.disabled=false;}
}
video.addEventListener('error',()=>{status.textContent='This video format could not be played. Try compatible playback.';});
video.addEventListener('ended',stop);window.addEventListener('pagehide',stop);document.querySelector('#compatible').onclick=()=>start('compatible',Number(subtitleSelect.value),true);
subtitleSelect.onchange=()=>start(currentMode,Number(subtitleSelect.value),true);
if(main.dataset.owner==='true'){
 document.querySelector('#access').hidden=false;
 const message=document.querySelector('#grant-status');
 async function grants(){const data=await request('/api/playback/grants');const list=document.querySelector('#grants');list.replaceChildren();for(const row of data.grants){const li=document.createElement('li'),label=document.createElement('span'),button=document.createElement('button');label.textContent=row.email;button.textContent='Revoke streaming';button.onclick=async()=>{try{await request('/api/playback/grants',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:row.email})});await grants();message.textContent='Streaming access revoked.';}catch(e){message.textContent=e.message;}};li.append(label,button);list.append(li);}}
 document.querySelector('#grant-form').onsubmit=async e=>{e.preventDefault();try{await request('/api/playback/grants',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:document.querySelector('#email').value})});await grants();message.textContent='Streaming access enabled.';}catch(e){message.textContent=e.message;}};
 grants().catch(e=>{message.textContent=e.message;});
}
start();
