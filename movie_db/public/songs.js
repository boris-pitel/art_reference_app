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

// Every performer, with their albums as covers to open.
function shelves(){
 return [...new Set(albums.map(a=>a.performer))].map(performer=>{
  const list=albums.filter(a=>a.performer===performer);
  const shelf=element('section','','shelf'),grid=element('div','','covers');
  for(const album of list){
   const link=element('a','','cover-card');link.href='#'+album.id;
   if(album.cover){const image=element('img');image.src=album.cover;image.alt='';image.loading='lazy';link.append(image);}else link.append(element('div','','no-cover'));
   link.append(element('strong',album.title),element('small',[album.disc&&'CD '+album.disc,album.years||album.year].filter(Boolean).join(' · ')));grid.append(link);
  }
  shelf.append(element('h2',performer),grid);return shelf;
 });
}
function credits(track){
 const same=track.words&&track.words===track.music;
 return [track.with&&'with '+track.with,track.detail,same?'words and music: '+track.words:[track.words&&'words: '+track.words,track.music&&'music: '+track.music].filter(Boolean).join(' · '),track.year].filter(Boolean).join(' · ');
}
function show(){
 const query=$('song-search').value,opened=albums.find(a=>'#'+a.id===location.hash);
 $('back').hidden=!opened||!!query.trim();
 if(!query.trim()&&!opened){$('albums').replaceChildren(...shelves());status.textContent=albums.length?'':'There are no songs yet.';return;}
 const found=query.trim()?searchAlbums(albums,query):[opened];
 $('albums').replaceChildren(...found.map(album=>{
  const box=element('article','','album'),body=element('div'),list=element('ol');
  if(album.cover){const image=element('img');image.src=album.cover;image.alt='';box.append(image);}else box.append(element('div','','no-cover'));
  const whole=albums.find(a=>a.id===album.id),minutes=Math.round(whole.tracks.reduce((sum,t)=>sum+t.seconds,0)/60);
  body.append(element('p',album.performer,'performer'),element('h2',album.title),element('p',[album.collection,album.disc&&'CD '+album.disc,album.years||album.year,album.publisher,`${whole.tracks.length} tracks`,`${minutes} min`].filter(Boolean).join(' · '),'facts'));
  if(album.note)body.append(element('p',album.note,'facts'));
  for(const track of album.tracks){
   const button=element('button','','song'),name=element('span',track.title),notes=credits(track);
   if(notes)name.append(element('small',notes));
   button.type='button';button.dataset.url=track.url;button.append(element('span',String(track.number),'number'),name,element('span',clock(track.seconds),'length'));
   // The whole album plays on from the chosen song, even when a search shows only part of it.
   button.onclick=()=>{queue=whole.tracks.map(t=>({album:whole,track:t}));play(queue.findIndex(q=>q.track.url===track.url));};
   const item=element('li');item.append(button);list.append(item);
  }
  body.append(list);box.append(body);return box;
 }));
 status.textContent=found.length?'':'No songs found.';mark();
}
$('song-search').oninput=show;
addEventListener('hashchange',()=>{$('song-search').value='';show();scrollTo(0,0);});
try{
 const response=await fetch('/api/songs');if(!response.ok)throw Error();
 albums=(await response.json()).albums;show();
}catch{status.textContent='The songs could not be loaded. Please reload the page.';}
