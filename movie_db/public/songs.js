import {searchAlbums} from './song-search.js';
const $=id=>document.getElementById(id),audio=$('audio'),status=$('songs-status');
let albums=[],queue=[],position=-1;
const clock=seconds=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
function element(tag,text,className){const node=document.createElement(tag);if(text)node.textContent=text;if(className)node.className=className;return node;}
const current=()=>queue[position];

function mark(){for(const button of document.querySelectorAll('.song'))if(button.dataset.url===current()?.track.url)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');}
async function play(at){
 position=at;const {album,track}=current();
 $('player').hidden=false;$('now-title').textContent=track.title;$('now-album').textContent=`${album.performer}${track.with?', '+track.with:''} · ${album.title}`;
 $('previous').disabled=at===0;$('next').disabled=at===queue.length-1;status.textContent='';mark();
 audio.src=track.url;
 if('mediaSession' in navigator)navigator.mediaSession.metadata=new MediaMetadata({title:track.title,artist:album.performer,album:album.title,artwork:album.cover?[{src:album.cover}]:[]});
 try{await audio.play();}catch(error){if(error.name==='NotAllowedError')status.textContent='Press play in the player below to start.';}
}
const step=by=>{const at=position+by;if(at>=0&&at<queue.length)play(at);};
$('previous').onclick=()=>step(-1);$('next').onclick=()=>step(1);audio.onended=()=>step(1);
audio.onerror=()=>{status.textContent=`“${current()?.track.title}” could not be played. Please try again.`;};
if('mediaSession' in navigator){navigator.mediaSession.setActionHandler('previoustrack',()=>step(-1));navigator.mediaSession.setActionHandler('nexttrack',()=>step(1));}

function show(){
 const query=$('song-search').value,found=searchAlbums(albums,query);
 $('albums').replaceChildren(...found.map(album=>{
  const box=element('article','','album'),body=element('div'),list=element('ol');
  if(album.cover){const image=element('img');image.src=album.cover;image.alt='';box.append(image);}else box.append(element('div','','no-cover'));
  const whole=albums.find(a=>a.id===album.id),minutes=Math.round(whole.tracks.reduce((sum,t)=>sum+t.seconds,0)/60);
  body.append(element('p',album.performer,'performer'),element('h2',album.title),element('p',[album.year,album.publisher,`${whole.tracks.length} songs`,`${minutes} min`].filter(Boolean).join(' · '),'facts'));
  if(album.note)body.append(element('p',album.note,'facts'));
  for(const track of album.tracks){
   const button=element('button','','song'),name=element('span',track.title),credits=[track.with&&'with '+track.with,track.words&&'words: '+track.words,track.music&&'music: '+track.music].filter(Boolean).join(' · ');
   if(credits)name.append(element('small',credits));
   button.type='button';button.dataset.url=track.url;button.append(element('span',String(track.number),'number'),name,element('span',clock(track.seconds),'length'));
   // The whole album plays on from the chosen song, even when a search shows only part of it.
   button.onclick=()=>{queue=whole.tracks.map(t=>({album:whole,track:t}));play(queue.findIndex(q=>q.track.url===track.url));};
   const item=element('li');item.append(button);list.append(item);
  }
  body.append(list);box.append(body);return box;
 }));
 status.textContent=found.length?'':query.trim()?'No songs found.':'There are no songs yet.';mark();
}
$('song-search').oninput=show;
try{
 const response=await fetch('/api/songs');if(!response.ok)throw Error();
 albums=(await response.json()).albums;show();
}catch{status.textContent='The songs could not be loaded. Please reload the page.';}
