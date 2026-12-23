import {searchAlbums} from './song-search.js';
const $=id=>document.getElementById(id),audio=$('audio'),status=$('songs-status');
let albums=[],texts={},corrected={},textsReady=false,queue=[],position=-1,editing=null;
const clock=seconds=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
function element(tag,text,className){const node=document.createElement(tag);if(text)node.textContent=text;if(className)node.className=className;return node;}
const current=()=>queue[position];

// Lights up the line being sung, if the text of the playing song is open.
function follow(){
 const lines=[...document.querySelectorAll('.song-text')].find(n=>n.dataset.url===current()?.track.url)?.querySelectorAll('[data-second]');if(!lines)return;
 let now=null;for(const line of lines)if(Number(line.dataset.second)<=audio.currentTime+0.5)now=line;
 for(const line of lines)line.classList.toggle('sung',line===now);
}
audio.ontimeupdate=follow;
// Plays the song from one line, so that it can be compared with what was sung.
function playFrom(album,track,second){
 if(current()?.track.url!==track.url)listen(album,track);
 const go=()=>{audio.currentTime=second;audio.play().catch(()=>{});};
 if(audio.readyState>0)go();else audio.addEventListener('loadedmetadata',go,{once:true});
}
function fillText(box,album,track){
 const id=album.id+'/'+track.number,lines=texts[id]??[],note=element('p',corrected[id]?'Corrected by you.':lines.length?'Written down by a computer. It may contain mistakes.':'There is no text yet.','text-note');
 const edit=element('button',lines.length?'Correct':'Write the text','text-action');edit.type='button';
 edit.onclick=()=>{if(mayLeave())editText(box,album,track);};note.append(' ',edit);box.replaceChildren(note);
 for(const [second,line] of lines){const row=element('p',line);row.lang='ru';row.dataset.second=second;box.append(row);}
 follow();
}
function textBox(album,track){const box=element('div','','song-text');box.dataset.url=track.url;fillText(box,album,track);return box;}
// Asks before unsaved corrections would be lost.
function mayLeave(){
 if(!editing)return true;
 if(editing.changed()&&!confirm(`Leave the text of “${editing.title}” without saving your corrections?`))return false;
 editing.close();return true;
}
addEventListener('beforeunload',event=>{if(editing?.changed())event.preventDefault();});
// A line's box grows, so that a long line wraps and all of it can be seen.
function grow(input){input.style.height='auto';input.style.height=input.scrollHeight+input.offsetHeight-input.clientHeight+'px';}
function editText(box,album,track){
 const id=album.id+'/'+track.number,rows=element('div','','text-rows'),message=element('p','','text-note'),bar=element('div','','text-bar');message.setAttribute('role','status');
 const read=()=>[...rows.children].map(row=>[Number(row.dataset.second),row.querySelector('textarea').value.trim()]).filter(([,line])=>line);
 function addRow(second,line,after){
  const row=element('div','','text-row'),at=element('button',clock(second),'text-second'),input=element('textarea');
  row.dataset.second=second;at.type='button';at.setAttribute('aria-label',`Play from ${clock(second)}`);at.onclick=()=>playFrom(album,track,second);
  input.rows=1;input.value=line;input.lang='ru';input.maxLength=500;input.setAttribute('aria-label',`Line at ${clock(second)}`);
  input.onkeydown=event=>{
   if(event.isComposing)return;
   const next=event.key==='ArrowDown'?row.nextElementSibling:event.key==='ArrowUp'?row.previousElementSibling:null;
   // In a wrapped line the arrows first move inside it, and leave it from its edge.
   if(next&&!event.shiftKey){const caret=input.selectionStart;setTimeout(()=>{if(input.selectionStart===caret)next.querySelector('textarea').focus();});}
   // Enter splits the line at the cursor, or starts a new one after it.
   if(event.key==='Enter'){event.preventDefault();const cut=input.selectionStart,rest=input.value.slice(cut).trim();input.value=input.value.slice(0,cut).trimEnd();const added=addRow(second,rest,row);grow(input);added.focus();added.setSelectionRange(0,0);}
   // Backspace at the beginning joins the line to the one before it.
   if(event.key==='Backspace'&&!input.selectionStart&&!input.selectionEnd&&row.previousElementSibling){event.preventDefault();const before=row.previousElementSibling.querySelector('textarea'),end=before.value.length;before.value=[before.value,input.value].filter(Boolean).join(' ');grow(before);row.remove();before.focus();before.setSelectionRange(end,end);}
  };
  // A text copied from elsewhere arrives as several lines.
  input.onpaste=event=>{
   const lines=event.clipboardData.getData('text').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);if(!/[\r\n]/.test(event.clipboardData.getData('text')))return;
   event.preventDefault();input.setRangeText(lines[0]??'',input.selectionStart,input.selectionEnd,'end');grow(input);let last=row;
   for(const text of lines.slice(1))last=addRow(second,text,last).parentElement;last.querySelector('textarea').focus();
  };
  input.oninput=()=>{
   // Some phone keyboards put in a line break instead of reporting Enter.
   if(input.value.includes('\n')){const [first,...more]=input.value.split('\n');input.value=first.trimEnd();const added=addRow(second,more.join(' ').trim(),row);added.focus();added.setSelectionRange(0,0);}
   grow(input);
  };
  row.append(at,input);if(after)after.after(row);else rows.append(row);if(row.isConnected)grow(input);return input;
 }
 for(const [second,line] of texts[id]??[])addRow(second,line);if(!rows.children.length)addRow(0,'');
 const before=JSON.stringify(read()),close=()=>{editing=null;fillText(box,album,track);};
 editing={title:track.title,changed:()=>JSON.stringify(read())!==before,close};
 async function send(method,body){
  for(const button of bar.children)button.disabled=true;message.textContent='Saving…';
  try{
   const reply=await fetch(track.url+'/text',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),result=await reply.json().catch(()=>({}));
   if(!reply.ok)throw Error(result.error||'The text could not be saved. Please try again.');
   if(result.lines.length||result.corrected)texts[id]=result.lines;else delete texts[id];
   if(result.corrected)corrected[id]={heard:result.heard};else delete corrected[id];
   close();
  }catch(error){message.textContent=error instanceof TypeError?'The text could not be saved. Check your connection and try again.':error.message;for(const button of bar.children)button.disabled=false;}
 }
 const action=(label,run)=>{const button=element('button',label,'text-action');button.type='button';button.onclick=run;bar.append(button);};
 action('Save',()=>editing.changed()?send('PUT',{lines:read()}):close());action('Cancel',()=>mayLeave());
 if(corrected[id]?.heard)action('Return to the computer’s text',()=>{if(confirm('Drop your corrections to this song and return to the computer’s text?'))send('DELETE',{});});
 box.replaceChildren(element('p','Press a time to hear that line. Enter splits a line, and an emptied line is removed.','text-note'),bar,rows);bar.append(message);
 let width=0;new ResizeObserver(()=>{if(rows.clientWidth===width)return;width=rows.clientWidth;rows.querySelectorAll('textarea').forEach(grow);}).observe(rows);
 rows.querySelector('textarea').focus({preventScroll:true});follow();
}
function mark(){for(const button of document.querySelectorAll('.song'))if(button.dataset.url===current()?.track.url)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');}
async function play(at){
 position=at;const {album,track}=current();
 $('player').hidden=false;$('now-title').textContent=track.title;$('now-album').textContent=`${album.performer}${track.with?', '+track.with:''} · ${album.title}`;
 $('previous').disabled=at===0;$('next').disabled=at===queue.length-1;status.textContent='';mark();
 audio.src=track.url;
 if('mediaSession' in navigator)navigator.mediaSession.metadata=new MediaMetadata({title:track.title,artist:album.performer,album:album.title,artwork:album.cover?[{src:album.cover}]:[]});
 try{await audio.play();}catch(error){if(error.name==='NotAllowedError')status.textContent='Press play in the player below to start.';}
}
// The whole album plays on from the chosen song, even when a search shows only part of it.
function listen(album,track){const whole=albums.find(a=>a.id===album.id);queue=whole.tracks.map(t=>({album:whole,track:t}));play(queue.findIndex(q=>q.track.url===track.url));}
const step=by=>{const at=position+by;if(at>=0&&at<queue.length)play(at);};
$('previous').onclick=()=>step(-1);$('next').onclick=()=>step(1);audio.onended=()=>step(1);
// Space or P pauses and resumes. event.code is the key's position, so P also works with a Russian layout.
document.addEventListener('keydown',event=>{
 if((event.code!=='Space'&&event.code!=='KeyP')||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey||!audio.currentSrc)return;
 if(event.target.closest?.('input,textarea,select,[contenteditable]'))return;
 event.preventDefault();event.stopPropagation();if(event.repeat)return;
 if(audio.paused)audio.play().catch(()=>{});else audio.pause();
},true);
// Some browsers press a focused button when Space is released; Enter still presses it.
document.addEventListener('keyup',event=>{if(event.code==='Space'&&audio.currentSrc&&event.target.closest?.('button,audio'))event.preventDefault();},true);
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
 const found=query.trim()?searchAlbums(albums,query,texts):[opened];
 $('albums').replaceChildren(...found.map(album=>{
  const box=element('article','','album'),body=element('div'),list=element('ol');
  if(album.cover){const image=element('img');image.src=album.cover;image.alt='';box.append(image);}else box.append(element('div','','no-cover'));
  const whole=albums.find(a=>a.id===album.id),minutes=Math.round(whole.tracks.reduce((sum,t)=>sum+t.seconds,0)/60);
  body.append(element('p',album.performer,'performer'),element('h2',album.title),element('p',[album.collection,album.disc&&'CD '+album.disc,album.years||album.year,album.publisher,`${whole.tracks.length} tracks`,`${minutes} min`].filter(Boolean).join(' · '),'facts'));
  if(album.note)body.append(element('p',album.note,'facts'));
  for(const track of album.tracks){
   const button=element('button','','song'),name=element('span',track.title),notes=credits(track);
   if(notes)name.append(element('small',notes));
   if(track.heard)name.append(element('small','… '+track.heard+' …','heard'));
   button.type='button';button.dataset.url=track.url;button.append(element('span',String(track.number),'number'),name,element('span',clock(track.seconds),'length'));
   button.onclick=()=>listen(album,track);
   const item=element('li'),written=texts[album.id+'/'+track.number];item.append(button);
   if(textsReady){
    const toggle=element('button',written?'Text':'No text','text-toggle');toggle.type='button';toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label',`Text of ${track.title}`);
    toggle.onclick=()=>{const box=item.querySelector('.song-text');if(box){if(box.querySelector('.text-rows')&&!mayLeave())return;box.remove();}else item.append(textBox(album,track));toggle.setAttribute('aria-expanded',String(!box));};
    item.append(toggle);
   }
   list.append(item);
  }
  body.append(list);box.append(body);return box;
 }));
 status.textContent=found.length?'':'No songs found.';mark();
}
let asked='',place=location.hash;
$('song-search').oninput=()=>{if(!mayLeave()){$('song-search').value=asked;return;}asked=$('song-search').value;show();};
addEventListener('hashchange',()=>{
 if(location.hash===place)return;if(!mayLeave()){location.hash=place;return;}place=location.hash;asked='';$('song-search').value='';show();scrollTo(0,0);});
try{
 const response=await fetch('/api/songs');if(!response.ok)throw Error();
 albums=(await response.json()).albums;show();
 // The texts are larger, so the page does not wait for them.
 fetch('/api/songs/texts').then(r=>r.ok?r.json():null).then(found=>{if(found){({texts,corrected}=found);textsReady=true;if($('song-search').value.trim()||location.hash)show();}}).catch(()=>{});
}catch{status.textContent='The songs could not be loaded. Please reload the page.';}
