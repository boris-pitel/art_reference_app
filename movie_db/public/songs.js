import {searchAlbums,starts,classicalWorks,filterWorks,filterChoices,namesPerson,noteKey,otherRecordings} from './song-search.js';
import {getLibraryAccount,rememberPlace,recallPlace} from './library-state.js';
const $=id=>document.getElementById(id),sound=$('audio'),picture=$('picture'),status=$('songs-status');
// The Classical music page is this same page with its own library and words. Only songs have texts.
const classical=location.pathname==='/classical',address=classical?'/api/classical':'/api/songs',section=classical?'Classical music':'Songs',one=classical?'piece':'song';
// Songs are arranged by performer, classical music by composer. Its albums say who plays.
// A performer's collection of many composers has no composer of its own: it stands under the performer, and each piece names its composer.
const kind=classical?'composer':'performer',owner=album=>album[kind]||album.performer;
// A movement is named together with its work wherever it stands alone.
const pieceName=track=>(track.composer?track.composer+': ':'')+(track.work||track.title);
const fullTitle=track=>pieceName(track)+(track.work?`: ${track.title}`:'');
// An album shared by several players ("Horowitz; Gilels") names for each piece only the one who plays it.
const shared=(album,track)=>classical&&!!track.with&&album.performer.includes(';');
const makers=album=>[album.composer,album.performer].filter(Boolean).join(' · ');
// Classical works are grouped by form, in this order. The forms are named by core/classical-forms.js and album.json.
const forms=['Symphonies','Orchestral works','Concertos and solos with orchestra','Chamber music','Violin sonatas and partitas','Cello sonatas','Piano sonatas','Violin pieces','Piano pieces','Operas','Choral works','Songs'];
const formOf=track=>track.form||'Other recordings',lastName=name=>name.split(' ').at(-1).replace(/^\p{Ll}+[’']/u,''),formRank=form=>forms.includes(form)?forms.indexOf(form):form==='Other recordings'?forms.length+1:forms.length;
const byForm=(a,b)=>formRank(a)-formRank(b)||a.localeCompare(b);
// The pieces of a disc as they are shown and played: one form after another, inside each in the disc's own order.
const arranged=album=>classical?[...album.tracks].sort((a,b)=>byForm(formOf(a),formOf(b))):album.tracks;
// Whichever of the two is in use: the sound player, or the one with a picture for a filmed concert.
let audio=sound;
let albums=[],texts={},corrected={},textsReady=false,queue=[],position=-1,startAt=0,editing=null;
const clock=seconds=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
function element(tag,text,className){const node=document.createElement(tag);if(text)node.textContent=text;if(className)node.className=className;return node;}
const current=()=>queue[position];

// Lights up the line being sung, if the text of the playing song is open.
function follow(){
 const lines=[...document.querySelectorAll('.song-text')].find(n=>n.dataset.url===current()?.track.url)?.querySelectorAll('[data-second]');if(!lines)return;
 let now=null;for(const line of lines)if(Number(line.dataset.second)<=audio.currentTime+0.5)now=line;
 for(const line of lines)line.classList.toggle('sung',line===now);
}
for(const player of [sound,picture])player.ontimeupdate=()=>{follow();followPoem();};
// The words of a classical song: the poem in English, with the German beside it on request. They open under the song
// being played and follow the singer. A listener who closes them keeps them closed; both choices are remembered here.
let poems={poems:{},songs:{}};
const remembered={get:name=>{try{return localStorage.getItem(name);}catch{return null;}},set:(name,value)=>{try{localStorage.setItem(name,value);}catch{}}};
const sungOf=(album,track)=>poems.songs[album.id+'/'+track.number];
function poemBox(album,track){
 const {poem,at}=sungOf(album,track),{poet,lines}=poems.poems[poem],box=element('div','','poem'),bar=element('p','','text-note'),german=element('button','','text-action');box.dataset.url=track.url;
 const show=()=>{const on=remembered.get('poem-german')==='on';box.classList.toggle('with-german',on);german.textContent=on?'Hide the German':'Show the German';};
 german.type='button';german.onclick=()=>{const on=remembered.get('poem-german')==='on'?'off':'on';remembered.set('poem-german',on);document.querySelectorAll('.poem').forEach(b=>b.dispatchEvent(new Event('german')));};box.addEventListener('german',show);show();
 bar.append(`Poem by ${poet}. English by AI, line by line. Press a line to hear it. `,german);box.append(bar);
 for(const [i,[de,en,stanza]] of lines.entries()){
  const row=element('button','',stanza?'poem-line stanza':'poem-line'),original=element('span',de,'german'),second=at.find(([,line])=>line===i)?.[0];
  original.lang='de';row.append(element('span',en),original);row.type='button';row.dataset.line=i;if(second===undefined)row.disabled=true;else row.onclick=()=>playFrom(album,track,second);box.append(row);
 }
 return box;
}
// A line can be sung more than once, so the light may return to an earlier one.
function followPoem(){
 const now=current();if(!classical||!now)return;const box=[...document.querySelectorAll('.poem')].find(b=>b.dataset.url===now.track.url);if(!box)return;
 const sung=sungOf(now.album,now.track).at.findLast(([second])=>second<=audio.currentTime+0.3),before=box.querySelector('.sung'),line=sung?box.querySelector(`[data-line="${sung[1]}"]`):null;if(line===before)return;
 const seen=before?inView(before):inView(box.firstChild);before?.classList.remove('sung');before?.removeAttribute('aria-current');if(!line)return;line.classList.add('sung');line.setAttribute('aria-current','true');
 // The page follows the singer only while the reader is looking at the words.
 if(seen&&!inView(line))line.scrollIntoView({block:'center'});
}
function poemToggle(item,album,track){
 const toggle=element('button','Words','text-toggle');toggle.type='button';toggle.setAttribute('aria-label',`Words of ${track.title}`);toggle.setAttribute('aria-expanded','false');
 item.openPoem=open=>{const box=item.querySelector('.poem');if(open&&!box)item.append(poemBox(album,track));if(!open)box?.remove();toggle.setAttribute('aria-expanded',String(open));};
 toggle.onclick=()=>{const open=!item.querySelector('.poem');item.byPlaying=false;item.openPoem(open);if(current()?.track.url===track.url){remembered.set('poem-words',open?'on':'off');followPoem();}};item.append(toggle);
}
// Opens the words under the song being played, and closes those that only an earlier song had opened.
function openPoems(){
 const url=current()?.track.url,playing=[...document.querySelectorAll('.song')].filter(b=>b.dataset.url===url&&b.parentElement.openPoem).map(b=>b.parentElement)[0];
 for(const item of document.querySelectorAll('.album-songs li'))if(item.byPlaying&&item!==playing){item.byPlaying=false;item.openPoem(false);}
 if(playing&&remembered.get('poem-words')!=='off'&&!playing.querySelector('.poem')){playing.byPlaying=true;playing.openPoem(true);}
 followPoem();
}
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
// The works listed as one line, with their movements. The work being played opens to show them, so the mark can move from one to the next.
const works=new WeakMap();
function mark(){
 const url=current()?.track.url,before=document.querySelector('.song[aria-current]'),seen=before&&inView(before);
 for(const item of document.querySelectorAll('.album-songs li')){
  const work=works.get(item);if(!work)continue;
  const playing=work.movements.some(t=>t.url===url),open=item.querySelector('.movements');item.classList.toggle('playing',playing);
  if(playing&&!open){const list=element('ol','','movements');list.append(...work.movements.map((t,i)=>songRow(work.album,t,{number:i+1,start:starter(work.album,t,[t])})));item.append(list);}
  if(!playing)open?.remove();
 }
 let now=null;for(const button of document.querySelectorAll('.song'))if(button.dataset.url===url&&!works.has(button.parentElement)){button.setAttribute('aria-current','true');now??=button;}else button.removeAttribute('aria-current');
 if(classical)openPoems();
 // The page follows the music only while the reader is looking at it, and never far.
 if(classical&&seen&&now&&now!==before&&!editing&&!inView(now)&&Math.abs(now.getBoundingClientRect().top-innerHeight/2)<innerHeight*1.5)now.scrollIntoView({block:'center'});
}
function inView(node){const {top,bottom}=node.getBoundingClientRect();return top>=0&&bottom<=($('player').hidden?innerHeight:$('player').getBoundingClientRect().top);}
function usePlayer(player){
 if(player!==audio){audio.pause();audio.removeAttribute('src');audio.load();audio=player;}
 sound.hidden=audio!==sound;$('picture-box').hidden=audio!==picture;$('player').classList.toggle('with-picture',audio===picture);
}
$('picture-size').onclick=()=>{const small=$('picture-box').classList.toggle('small');$('picture-size').textContent=small?'Bigger picture':'Smaller picture';};
// Music taken up again after another tab starts where it stopped, and only if it was playing.
async function play(at,again){
 position=at;startAt=again?.time??0;const {album,track}=current();
 $('player').hidden=false;$('now-title').textContent=fullTitle(track);$('now-album').textContent=`${shared(album,track)?[album.composer,track.with].filter(Boolean).join(' · '):makers(album)+(track.with?', '+track.with:'')} · ${album.title}`;$('now-album').href='#'+album.id;
 $('previous').disabled=at===0;$('next').disabled=at===queue.length-1;status.textContent='';mark();
 usePlayer(track.video?picture:sound);audio.src=track.url;
 if(startAt)audio.addEventListener('loadedmetadata',()=>{if(current()?.track===track&&startAt)audio.currentTime=startAt;startAt=0;},{once:true});
 if('mediaSession' in navigator)navigator.mediaSession.metadata=new MediaMetadata({title:fullTitle(track),artist:makers(album),album:album.title,artwork:album.cover?[{src:album.cover}]:[]});
 if(again&&!again.on)return;
 try{await audio.play();}catch(error){if(error.name==='NotAllowedError')status.textContent='Press play in the player below to start.';}
}
// The whole album plays on from the chosen song, even when a search shows only part of it. A list by title plays on in its own order.
function listen(album,track,songs){const whole=albums.find(a=>a.id===album.id);queue=songs??arranged(whole).map(t=>({album:whole,track:t}));play(queue.findIndex(q=>q.track.url===track.url));}
// A piece chosen among search results opens its disc, with the piece that plays marked there. Back returns to the results.
// The piece already playing is not started again.
function starter(album,track,movements){
 if(!classical||!seeking())return ()=>listen(album,track);
 return ()=>{if(!movements.some(t=>t.url===current()?.track.url))listen(album,track);else if(audio.paused)audio.play().catch(()=>{});opening=toPlaying=true;location.hash='#'+album.id;};
}
function showPlaying(){const row=document.querySelector('.song[aria-current]');if(!row)return;if(!inView(row))row.scrollIntoView({block:'center'});row.focus({preventScroll:true});}
const step=by=>{const at=position+by;if(at>=0&&at<queue.length)play(at);};
$('previous').onclick=()=>step(-1);$('next').onclick=()=>step(1);for(const player of [sound,picture])player.onended=()=>step(1);
// Space or P pauses and resumes. event.code is the key's position, so P also works with a Russian layout.
document.addEventListener('keydown',event=>{
 if((event.code!=='Space'&&event.code!=='KeyP')||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey||!audio.currentSrc)return;
 if(event.target.closest?.('input,textarea,select,[contenteditable]'))return;
 event.preventDefault();event.stopPropagation();if(event.repeat)return;
 if(audio.paused)audio.play().catch(()=>{});else audio.pause();
},true);
// Some browsers press a focused button when Space is released; Enter still presses it.
document.addEventListener('keyup',event=>{if(event.code==='Space'&&audio.currentSrc&&event.target.closest?.('button,audio,video'))event.preventDefault();},true);
for(const player of [sound,picture])player.onerror=()=>{if(player===audio)status.textContent=`“${current()?.track.title}” could not be played. Please try again.`;};
if('mediaSession' in navigator){navigator.mediaSession.setActionHandler('previoustrack',()=>step(-1));navigator.mediaSession.setActionHandler('nexttrack',()=>step(1));}

// The section has three levels: the performers (or composers), one performer (albums, or all the songs by title), one album.
const plural=(n,word)=>`${n} ${word}${n===1?'':'s'}`,albumsOf=name=>albums.filter(a=>owner(a)===name);
const performerLink=(name,songs)=>`#${kind}/`+encodeURIComponent(name)+(songs?'/songs':'');
function cover(album){if(!album.cover)return element('div','','no-cover');const image=element('img');image.src=album.cover;image.alt='';image.loading='lazy';return image;}
function card(href,album,title,facts){const link=element('a','','cover-card');link.href=href;link.append(cover(album),element('strong',title),element('small',facts));return link;}
function covers(list,named){
 const grid=element('div','','covers');for(const album of list)grid.append(card('#'+album.id,album,album.title,[named&&owner(album),classical&&owner(album)!==album.performer&&album.performer,album.disc&&'CD '+album.disc,album.years||album.year].filter(Boolean).join(' · ')));return grid;
}
function amount(list){
 const minutes=Math.round(list.reduce((sum,a)=>sum+a.tracks.reduce((all,t)=>all+t.seconds,0),0)/60);
 return [list.length>1&&plural(list.length,'album'),plural(list.reduce((sum,a)=>sum+starts(a).length,0),one),minutes<120?minutes+' min':Math.round(minutes/60)+' hours'].filter(Boolean).join(' · ');
}
function performers(){
 const surname=name=>name.split(' ').at(-1),grid=element('div','','covers performers');
 for(const name of [...new Set(albums.map(owner))].sort((a,b)=>surname(a).localeCompare(surname(b),'ru'))){
  grid.append(ownerCard(name));
 }
 return [grid];
}
// With a single album there is nothing to choose, so it opens at once.
function ownerCard(name){const list=albumsOf(name);return card(list.length>1?performerLink(name):'#'+list[0].id,list[0],name,amount(list));}
function performerPage(name,bySong){
 const list=albumsOf(name),head=element('header','','performer-head'),tabs=element('nav','','song-tabs');tabs.setAttribute('aria-label','Show');
 for(const [label,songs] of [['Albums',false],[`All ${one}s`,true]]){const link=element('a',label);link.href=performerLink(name,songs);if(songs===bySong)link.setAttribute('aria-current','page');tabs.append(link);}
 head.append(element('h1',name),element('p',amount(list),'facts'),tabs);
 if(bySong)return [head,...(classical?formIndex(classicalWorks(list)):songIndex(list))];
 return [head,covers(list)];
}
// One line for a whole work. A work plays on into the rest of its album.
function workRow({album,track},title,everywhere){
 const movements=album.tracks.filter(t=>t===track||t.work&&t.work===track.work&&t.composer===track.composer);
 const row=songRow(album,track,{title,start:starter(album,track,movements),notes:[shared(album,track)?track.with:[(everywhere||owner(album)!==album.performer)&&album.performer,track.with&&'with '+track.with].filter(Boolean).join(' '),album.disc&&'CD '+album.disc,album.title].filter(Boolean).join(' · '),seconds:movements.reduce((sum,t)=>sum+t.seconds,0)});
 if(movements.length>1)works.set(row,{album,movements});return row;
}
// Works by form, with the forms to jump to. Inside a form they go by number, so that Sonata No. 2 comes before No. 10;
// several composers go by last name first, and a long form also names each composer above the works.
function formIndex(list,everywhere){
 const plain=text=>text.replace(/^[^\p{L}\p{N}]+/u,''),compare=new Intl.Collator('en',{numeric:true}).compare,many=everywhere&&!wanted.composer||new Set(list.map(w=>w.composer)).size>1;
 const groups=new Map();for(const work of list){if(!groups.has(work.form))groups.set(work.form,[]);groups.get(work.form).push(work);}
 const bar=element('nav','','letters forms'),box=element('div','','album-songs');bar.setAttribute('aria-label','Jump to a form');
 for(const form of [...groups.keys()].sort(byForm)){
  const found=groups.get(form).sort((a,b)=>compare(lastName(a.composer),lastName(b.composer))||compare(a.composer,b.composer)||compare(plain(a.track.work||a.track.title),plain(b.track.work||b.track.title)));
  const heading=element('h2',form,'letter'),jump=element('button',form);jump.type='button';jump.onclick=()=>heading.scrollIntoView();bar.append(jump);heading.append(element('small',String(found.length)));box.append(heading);
  const named=many&&found.length>60;let rows=null,composer='';
  for(const work of found){
   if(named&&work.composer!==composer){composer=work.composer;box.append(element('h3',composer));rows=null;}
   if(!rows){rows=element('ol');box.append(rows);}
   rows.append(workRow(work,(many&&!named?work.composer+': ':'')+(work.track.work||work.track.title),everywhere));
  }
 }
 return [...(groups.size>1?[bar]:[]),box];
}
// All the songs of a performer by title, with letters to jump to.
function songIndex(list){
 const plain=title=>title.replace(/^[^\p{L}\p{N}]+/u,'').toUpperCase().replaceAll('Ё','Е'),letter=title=>{const first=plain(title)[0]??'#';return /\p{L}/u.test(first)?first:'#';};
 const songs=list.flatMap(album=>album.tracks.map(track=>({album,track}))).sort((a,b)=>plain(a.track.title).localeCompare(plain(b.track.title),'ru'));
 const bar=element('nav','','letters'),box=element('div','','album-songs');bar.setAttribute('aria-label','Jump to a letter');let last='',rows;
 for(const song of songs){
  const first=letter(song.track.title);
  if(first!==last){last=first;const heading=element('h2',first,'letter'),jump=element('button',first);jump.type='button';jump.onclick=()=>heading.scrollIntoView();bar.append(jump);rows=element('ol');box.append(heading,rows);}
  rows.append(songRow(song.album,song.track,{notes:song.album.title,start:()=>listen(song.album,song.track,songs)}));
 }
 return [bar,box];
}
function credits(track,album){
 const same=track.words&&track.words===track.music;
 return [!track.work&&track.composer,track.with&&(shared(album,track)?'':'with ')+track.with,track.detail,same?'words and music: '+track.words:[track.words&&'words: '+track.words,track.music&&'music: '+track.music].filter(Boolean).join(' · '),track.year].filter(Boolean).join(' · ');
}
function songRow(album,track,{number,title=track.title,seconds=track.seconds,notes=credits(track,album),start=()=>listen(album,track)}={}){
 const button=element('button','','song'),name=element('span',title),written=texts[album.id+'/'+track.number],item=element('li');
 if(track.video)name.append(element('small','Video','video-mark'));
 if(notes)name.append(element('small',notes));
 if(track.heard)name.append(element('small','… '+track.heard+' …','heard'));
 button.type='button';button.dataset.url=track.url;if(number)button.append(element('span',String(number),'number'));else button.classList.add('unnumbered');
 button.append(name,element('span',clock(seconds),'length'));button.onclick=start;item.append(button);
 // A movement shows no card of its own: its work does.
 if(!track.work||title!==track.title)addNote(item,button,album,track);
 if(classical&&sungOf(album,track))poemToggle(item,album,track);
 if(textsReady){
  const toggle=element('button',written?'Text':'No text','text-toggle');toggle.type='button';toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label',`Text of ${track.title}`);
  toggle.onclick=()=>{const box=item.querySelector('.song-text');if(box){if(box.querySelector('.text-rows')&&!mayLeave())return;box.remove();}else item.append(textBox(album,track));toggle.setAttribute('aria-expanded',String(!box));};
  item.append(toggle);
 }
 return item;
}
// An album on its own page, or in search results: smaller there, with only the songs that were found.
function albumBox(album,found){
 const box=element('article','',found?'album found':'album'),body=element('div'),list=element('ol'),whole=albums.find(a=>a.id===album.id),title=element(found?'h2':'h1',found?'':album.title);
 if(found){const link=element('a',album.title);link.href='#'+album.id;title.append(link);}
 body.append(element('p',found?makers(album):album.performer,'performer'),title);
 if(!found){
  body.append(element('p',[album.collection,album.disc&&'CD '+album.disc,album.years||album.year,album.publisher,amount([whole])].filter(Boolean).join(' · '),'facts'));
  if(album.note)body.append(element('p',album.note,'facts'));
 }
 // A disc with several forms names each one above its works, and the pieces are counted as they are shown.
 const order=arranged(whole),several=!found&&classical&&new Set(order.map(formOf)).size>1;let form='';
 let work='';for(const track of arranged(album)){if(several&&formOf(track)!==form){form=formOf(track);work='';list.append(element('li',form,'form'));}const above=track.work?pieceName(track):'';if(above!==work){work=above;if(work){const head=element('li','','work'),name=element('span',work);head.append(name);addNote(head,name,album,track);list.append(head);}}list.append(songRow(album,track,{number:classical?order.findIndex(t=>t.url===track.url)+1:track.number}));}
 body.append(list);box.append(cover(album),body);return box;
}
// A short text about a classical piece, in one card shared by all of them. It opens when the mouse rests on the piece,
// and by the small "i" beside it, which is also the way on a phone or with the keyboard.
let notes={articles:{},pieces:{}},noteTimer=0,noteFor=null,notePinned=false;
const noteCard=element('div','','note-card');noteCard.id='note-card';noteCard.hidden=true;noteCard.setAttribute('role','region');noteCard.setAttribute('aria-label','About this piece');
// Every classical piece has the card, because "Dig deeper" also helps where there is no short text.
function closeNote(){clearTimeout(noteTimer);if(!noteFor)return;noteFor.button.setAttribute('aria-expanded','false');noteCard.hidden=true;noteFor=null;notePinned=false;}
function openNote(button,row,found,pinned,album,track){
 if(noteFor?.button!==button){
  closeNote();noteCard.replaceChildren();
  if(found){
   const {article,about}=found,{text,url}=notes.articles[article],link=element('a','Read more on Wikipedia'),foot=element('p','','note-source');link.href=url;link.target='_blank';link.rel='noopener noreferrer';foot.append(link,' · text under CC BY-SA 4.0');
   noteCard.append(element('p',{piece:'About this piece',set:'About the whole set or work it belongs to',composer:'About the composer'}[about],'note-kind'),element('strong',article),element('p',text),foot);
  }else noteCard.append(element('strong',track.work||track.title));
  const more=element('button','Dig deeper','deeper-button');more.type='button';more.onclick=()=>{closeNote();openDeeper(album,track,button);};noteCard.append(more);
  button.parentElement.append(noteCard);noteCard.hidden=false;noteFor={button};button.setAttribute('aria-expanded','true');
  // Below the piece, or above it where there is no room.
  const at=row.getBoundingClientRect(),floor=$('player').hidden?innerHeight:$('player').getBoundingClientRect().top,left=Math.max(12,Math.min(at.left+24,innerWidth-noteCard.offsetWidth-12)),high=noteCard.offsetHeight;
  noteCard.style.left=left+'px';noteCard.style.top=(at.bottom+high+8<=floor?at.bottom+2:Math.max(8,at.top-high-2))+'px';
 }
 notePinned=pinned;
}
function addNote(item,row,album,track){
 if(!classical)return;const known=notes.pieces[noteKey(album,track)],found=known&&notes.articles[known.article]?known:null;
 const button=element('button','i','note-button');button.type='button';button.setAttribute('aria-label','About '+(track.work||track.title));button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','note-card');
 button.onclick=()=>noteFor?.button===button&&notePinned?closeNote():openNote(button,row,found,true,album,track);
 // The card stays while the mouse is on the piece or on the card itself.
 const enter=event=>{if(event.pointerType!=='mouse')return;clearTimeout(noteTimer);if(noteFor?.button!==button&&!notePinned)noteTimer=setTimeout(()=>openNote(button,row,found,false,album,track),500);};
 const leave=event=>{if(event.pointerType!=='mouse')return;clearTimeout(noteTimer);if(noteFor&&!notePinned)noteTimer=setTimeout(closeNote,300);};
 for(const part of new Set([row,button])){part.addEventListener('pointerenter',enter);part.addEventListener('pointerleave',leave);}
 item.append(button);
}
noteCard.addEventListener('pointerenter',()=>clearTimeout(noteTimer));noteCard.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse'&&!notePinned)noteTimer=setTimeout(closeNote,300);});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&noteFor){const {button}=noteFor,inside=noteCard.contains(document.activeElement);closeNote();if(inside)button.focus();}});
document.addEventListener('pointerdown',event=>{if(noteFor&&!noteCard.contains(event.target)&&event.target!==noteFor.button)closeNote();});
addEventListener('scroll',closeNote,{passive:true});addEventListener('resize',closeNote);
// "Dig deeper": a panel beside the list where AI searches the web about one piece and names its sources. The music goes on.
const deeper=element('aside','','deeper');deeper.hidden=true;deeper.setAttribute('role','dialog');deeper.setAttribute('aria-labelledby','deeper-title');
const questionsOf=new Map();let deeperFor=null;
function closeDeeper(){if(!deeperFor)return;const {opener}=deeperFor;deeperFor=null;deeper.hidden=true;document.body.classList.remove('digging');if(opener.isConnected)opener.focus({preventScroll:true});}
async function deeperCall(piece,body){
 const response=await fetch('/api/classical/deeper'+(body?'':'?piece='+encodeURIComponent(piece)),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({piece,...body})}:{});
 const reply=await response.json().catch(()=>null);if(!response.ok||!reply)throw Error(reply?.error??'Dig deeper is not available right now. Please try again later.');return reply;
}
// Only text and links to the pages found: nothing the answer contains can act on this page.
function answerBox({blocks,sources,cost}){
 const box=element('div','','deeper-answer'),outside=(link,url)=>{if(/^https?:\/\//.test(url))link.href=url;link.target='_blank';link.rel='noopener noreferrer';return link;};
 for(const {heading,parts} of blocks){
  if(heading){box.append(element('h3',heading));continue;}
  const line=element('p');for(const part of parts){if(typeof part!=='number'){line.append(part);continue;}const source=sources[part-1];if(!source)continue;const mark=outside(element('a',String(part),'source-mark'),source.url);mark.title=source.title;mark.setAttribute('aria-label','Source '+part+': '+source.title);line.append('\u2060',mark);}
  box.append(line);
 }
 if(sources.length){const list=element('ol','','deeper-sources');for(const {url,title,site} of sources){const row=element('li');row.append(outside(element('a',title),url),element('small',site));list.append(row);}box.append(element('h4','Sources'),list);}
 if(cost!==undefined)box.append(element('p',`This search cost ${(cost*100).toFixed(1)}¢ (only you see this)`,'deeper-fact'));
 return box;
}
function openDeeper(album,track,opener){
 const key=noteKey(album,track),here={opener,key};deeperFor=here;worksOf??=classicalWorks(albums);
 const composer=track.composer||album.composer||'',name=track.work||track.title,close=element('button','×','deeper-close'),head=element('header'),title=element('h2',name),about=element('section'),thread=element('section'),status=element('p','','deeper-status'),fact=element('p','','deeper-fact');
 close.type='button';close.setAttribute('aria-label','Close');close.onclick=closeDeeper;title.id='deeper-title';title.tabIndex=-1;head.append(element('p','Dig deeper'+(composer?' · '+composer:''),'note-kind'),title,close);status.setAttribute('role','status');
 const form=element('form','','deeper-ask'),label=element('label','Ask your own question about this piece'),input=element('textarea'),send=element('button','Ask');input.id='deeper-question';input.rows=2;input.maxLength=300;label.htmlFor=input.id;send.type='submit';form.append(label,input,send);
 const mine=questionsOf.get(key)??[];questionsOf.set(key,mine);const showMine=()=>thread.replaceChildren(...mine.flatMap(({question,result})=>[element('p',question,'deeper-question'),answerBox(result)]));showMine();
 const current=()=>deeperFor===here;let saved=null,state={configured:true,canRefresh:false,left:null};
 const buttons=busy=>{for(const b of deeper.querySelectorAll('button:not(.deeper-close)'))b.disabled=busy;};
 const showFact=()=>{fact.textContent='AI wrote these answers from the web pages it names. It can make mistakes, so check the sources when it matters.'+(state.left===null?'':` You have ${state.left===1?'1 search':state.left+' searches'} left today.`);};
 const showAbout=()=>{
  about.replaceChildren();if(saved)about.append(answerBox(saved));
  if(!saved||state.canRefresh){const go=element('button',saved?'Search again':'Tell me about this piece',saved?'text-action':'deeper-button');go.type='button';go.onclick=()=>run({refresh:!!saved},reply=>{saved=reply.result;showAbout();});about.append(go);}
  showFact();
 };
 async function run(body,done){
  buttons(true);status.className='deeper-status busy';status.textContent='Searching the web. This usually takes 5 to 20 seconds…';
  try{const reply=await deeperCall(key,body);state=reply;status.textContent='';done(reply);showFact();return true;}
  catch(error){status.textContent=error.message;return false;}
  finally{status.className='deeper-status';buttons(false);}
 }
 form.onsubmit=async event=>{event.preventDefault();const question=input.value.trim();if(!question){input.focus();return;}
  if(await run({question},reply=>{mine.push({question,result:reply.result});showMine();})){input.value='';if(current())thread.lastElementChild.previousElementSibling.scrollIntoView({block:'start'});}
 };
 input.onkeydown=event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();if(!send.disabled)form.requestSubmit();}};
 const others=otherRecordings(worksOf,{composer,album,track}),more=element('section');
 if(others.length){const list=element('ul','','deeper-recordings');for(const w of others){const row=element('li'),link=element('a',w.artists.join(', '));link.href='#'+w.album.id;link.onclick=()=>{if(innerWidth<=640)closeDeeper();};row.append(link,element('small',[w.album.disc&&'CD '+w.album.disc,w.album.title].filter(Boolean).join(' · ')));list.append(row);}more.append(element('h3','Other recordings you have'),list);}
 deeper.replaceChildren(head,about,thread,status,form,more,fact);deeper.hidden=false;deeper.scrollTop=0;document.body.classList.add('digging');title.focus({preventScroll:true});
 deeperCall(key).then(reply=>{state=reply;saved=reply.result;if(!reply.configured){status.textContent='Dig deeper is not set up here yet.';form.hidden=true;showFact();return;}showAbout();},error=>{status.textContent=error.message;});
}
document.body.append(deeper);new ResizeObserver(()=>{deeper.style.bottom=($('player').hidden?0:$('player').offsetHeight)+'px';}).observe($('player'));
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&deeperFor&&!noteFor)closeDeeper();},true);
function crumbs(steps){
 $('crumbs').hidden=!steps.length;
 $('crumbs').replaceChildren(...steps.flatMap(([label,href],i)=>{const step=element(href?'a':'span',label);if(href)step.href=href;else step.setAttribute('aria-current','page');return i?[element('span','/','slash'),step]:[step];}));
}
// Classical music is searched by words and by three filters, inside the collection being looked at or everywhere.
// What is looked for is kept in the address, after a question mark, so that Back returns to it.
const kinds=[['composer','Composer'],['artist','Artist'],['genre','Genre']],wanted={composer:'',artist:'',genre:''};
let worksOf=null;
const seeking=()=>!!$('song-search').value.trim()||kinds.some(([kind])=>wanted[kind]);
const spot=()=>location.hash.split('?')[0];
function readSearch(){const asked=new URLSearchParams(location.hash.split('?')[1]??'');$('song-search').value=asked.get('q')??'';for(const [kind] of kinds)wanted[kind]=asked.get(kind)??'';}
function keepSearch(){
 const asked=new URLSearchParams();if($('song-search').value.trim())asked.set('q',$('song-search').value.trim());for(const [kind] of kinds)if(wanted[kind])asked.set(kind,wanted[kind]);
 // One disc is too small to search in: its whole collection is searched.
 const album=albums.find(a=>'#'+a.id===spot()),page=album&&String(asked)?performerLink(owner(album)):spot(),next=(page||'#')+(String(asked)?'?'+asked:'');
 if(next===(location.hash||'#'))return;
 history[location.hash.includes('?')?'replaceState':'pushState'](null,'',next);place=location.hash;
}
const ensemble=/Orchestra|Quartet|Trio|Choir|Chorus|Cappella|Symphony|Philharmonic/;
const listed=name=>{const last=name.split(' ').at(-1),first=name.slice(0,-last.length).trim();return ensemble.test(name)||!first?name:last+', '+first;};
function filterBar(works){
 const choices=filterChoices(works,{query:$('song-search').value,...wanted}),bar=$('music-filters'),order=new Intl.Collator('en').compare;
 const focused=bar.contains(document.activeElement)?document.activeElement.id:'';bar.replaceChildren();
 for(const [kind,label] of kinds){
  const found=choices[kind];if(wanted[kind]&&!found.has(wanted[kind]))found.set(wanted[kind],0);if(found.size<2&&!wanted[kind])continue;
  const pill=element('label',label,'filter-pill'),select=element('select');select.id='filter-'+kind;select.append(new Option('All',''));pill.classList.toggle('is-active',!!wanted[kind]);
  const option=name=>new Option(`${kind==='genre'?name:listed(name)} (${found.get(name)})`,name),byName=(a,b)=>order(lastName(a),lastName(b))||order(a,b);
  const all=[...found.keys()],groups=all.filter(name=>kind==='artist'&&ensemble.test(name)).sort(order),people=all.filter(name=>!groups.includes(name)).sort(kind==='genre'?byForm:byName);
  if(groups.length&&people.length)for(const [title,names] of [['Musicians',people],['Orchestras and ensembles',groups]]){const set=element('optgroup');set.label=title;set.append(...names.map(option));select.append(set);}
  else select.append(...[...people,...groups].map(option));
  select.value=wanted[kind];select.onchange=()=>{wanted[kind]=select.value;search();};pill.append(select);bar.append(pill);
 }
 if(kinds.some(([kind])=>wanted[kind])){const clear=element('button','Clear filters','text-button');clear.type='button';clear.onclick=()=>{for(const [kind] of kinds)wanted[kind]='';search();$('song-search').focus();};bar.append(clear);}
 bar.hidden=!bar.children.length;if(focused)$(focused)?.focus();
}
function search(){keepSearch();show();}
function showClassical(){
 closeNote();
 const at=spot(),album=albums.find(a=>'#'+a.id===at),named=/^#composer\/([^/]+)(\/songs)?$/.exec(at);let name=null;
 if(named)try{name=decodeURIComponent(named[1]);}catch{}if(name&&!albumsOf(name).length)name=null;
 const scope=album?owner(album):name,looking=seeking(),home=!album&&!name;let content,problem='';
 worksOf??=classicalWorks(albums);const works=scope?worksOf.filter(w=>owner(w.album)===scope):worksOf;
 $('search-label').textContent=scope?'Search in '+scope:'Search all classical music';
 if(album&&!looking){$('music-filters').replaceChildren();$('music-filters').hidden=true;}else filterBar(works);
 if(looking){
  const query=$('song-search').value,found=filterWorks(works,{query,...wanted}),line=element('p','','found');
  line.append(element('span',found.length?plural(found.length,one):'Nothing found'),scope?' in '+scope:'');
  if(scope){const all=element('a','Search all classical music');all.href='#?'+(location.hash.split('?')[1]??'');line.append(' · ',all);}
  // A composer or a player with a page of their own comes first, and discs named after the words come last.
  const asks=text=>!!query.trim()&&searchAlbums([{performer:text,title:'',tracks:[]}],query).length>0,plainSearch=!kinds.some(([kind])=>wanted[kind]);
  const pages=scope||!plainSearch?[]:[...new Set(albums.map(owner))].filter(name=>namesPerson(name,query)),discs=plainSearch?(scope?albumsOf(scope):albums).filter(a=>asks(a.title)):[];
  content=[line];
  if(pages.length){const grid=element('div','','covers performers');grid.append(...pages.map(ownerCard));content.push(grid);}
  if(found.length)content.push(...formIndex(found,!scope));
  if(discs.length)content.push(element('h2','Discs','letter discs'),covers(discs,!scope));
 }else if(album)content=[albumBox(album)];
 else if(name)content=performerPage(name,!!named[2]);
 else{content=performers();if(!albums.length)problem='There is no classical music here yet.';}
 $('page-title').hidden=!home;
 crumbs(home?[]:[[section,'#'],...(album?[...(albumsOf(owner(album)).length>1?[[owner(album),performerLink(owner(album))]]:[]),[album.title]]:[[name,looking?performerLink(name):undefined]])]);
 document.title='Kino Lantern — '+(home?section:album?.title??name);
 $('albums').replaceChildren(...content);status.textContent=problem;mark();
}
function show(){
 if(classical)return showClassical();
 const query=$('song-search').value.trim(),album=albums.find(a=>'#'+a.id===location.hash);
 let name=null,bySong=false;
 const wanted=/^#(?:performer|composer)\/([^/]+)(\/songs)?$/.exec(location.hash);
 if(wanted){try{name=decodeURIComponent(wanted[1]);}catch{}bySong=!!wanted[2];if(!albumsOf(name).length)name=null;}
 const home=!album&&!name;let content,problem='';
 if(query){const found=searchAlbums(albums,query,texts);
  // An album whose own name or performer was found comes back unchanged, and is shown as a cover to open.
  const named=found.filter(a=>albums.includes(a));content=[...(named.length?[covers(named,true)]:[]),...found.filter(a=>!albums.includes(a)).map(a=>albumBox(a,true))];if(!found.length)problem=`No ${one}s found.`;}
 else if(album)content=[albumBox(album)];
 else if(name)content=performerPage(name,bySong);
 else{content=performers();if(!albums.length)problem=classical?'There is no classical music here yet.':'There are no songs yet.';}
 $('page-title').hidden=!query&&!home;
 crumbs(query||home?[]:[[section,'#'],...(album?[...(albumsOf(owner(album)).length>1?[[owner(album),performerLink(owner(album))]]:[]),[album.title]]:[[name]])]);
 document.title='Kino Lantern — '+(query||home?section:album?.title??name);
 $('albums').replaceChildren(...content);status.textContent=problem;mark();
}
let asked='',place=location.hash,opening=false,toPlaying=false;
let typing=0;
$('song-search').oninput=()=>{if(classical){clearTimeout(typing);typing=setTimeout(search,150);return;}if(!mayLeave()){$('song-search').value=asked;return;}asked=$('song-search').value;show();};
// A page opened from a link starts at its top; going back returns to where it was left.
const left=new Map();history.scrollRestoration='manual';
addEventListener('scroll',()=>{if(location.hash===place&&!asked)left.set(place,scrollY);},{passive:true});
function open(top){clearTimeout(typing);asked='';if(classical)readSearch();else $('song-search').value='';show();scrollTo(0,top);}
document.addEventListener('click',event=>{
 const link=event.target.closest?.('a[href^="#"]');if(!link||event.ctrlKey||event.metaKey||event.shiftKey)return;
 if(link.hash===location.hash){event.preventDefault();if(asked&&mayLeave())open(0);}else opening=true;
});
addEventListener('hashchange',()=>{
 const fresh=opening,reveal=toPlaying;opening=toPlaying=false;
 if(location.hash===place)return;if(!mayLeave()){location.hash=place;return;}place=location.hash;open(fresh?0:left.get(place)??0);if(reveal)showPlaying();});
// Another tab is another page. What was open here, where on the page, and the music with its place are kept for the
// return, for as long as this browser window stays open. Each account has its own.
const shelf=classical?'classical':'songs',reader=getLibraryAccount();let account='',returning=null,moved=false;
const openTexts=()=>[...document.querySelectorAll('.album-songs li,.album li')].filter(item=>item.querySelector(':scope>.song-text')||item.querySelector(':scope>.poem')&&!item.byPlaying).map(item=>item.querySelector('.song').dataset.url);
function keepPlace(){
 if(!account||!albums.length)return;const now=current();
 rememberPlace(account,shelf,{hash:location.hash,query:classical?'':$('song-search').value,top:Math.round(scrollY),open:openTexts(),
  music:now?{queue:queue.map(q=>q.track.url),url:now.track.url,time:startAt||audio.currentTime||0,on:!audio.paused&&!audio.ended}:null});
}
addEventListener('pagehide',keepPlace);document.addEventListener('visibilitychange',()=>{if(document.hidden)keepPlace();});
for(const kind of ['wheel','touchmove','keydown','pointerdown'])addEventListener(kind,()=>{moved=true;},{passive:true,capture:true});
// The words arrive after the page. The boxes that were open are opened again, and the page returns to its place unless the reader has moved it.
function settle(){
 if(!returning)return;
 for(const url of returning.open??[]){const item=[...document.querySelectorAll('.song')].find(b=>b.dataset.url===url)?.parentElement,toggle=item?.querySelector(':scope>.text-toggle');if(toggle?.getAttribute('aria-expanded')==='false')toggle.click();}
 if(!moved)scrollTo(0,returning.top);
}
function takeUpMusic({queue:urls,url,time,on}){
 const known=new Map(albums.flatMap(album=>album.tracks.map(track=>[track.url,{album,track}])));queue=urls.map(u=>known.get(u)).filter(Boolean);
 const at=queue.findIndex(q=>q.track.url===url);if(at>=0)play(at,{time,on});else queue=[];
}
// The tab of the page one is on leads to its beginning, and the music goes on.
document.addEventListener('click',event=>{
 const link=event.target.closest?.('.library-nav a[aria-current]');if(!link||event.ctrlKey||event.metaKey||event.shiftKey||event.button)return;
 event.preventDefault();if(!mayLeave())return;if(location.hash){opening=true;location.hash='';}else open(0);
});
try{
 const knownNotes=classical?fetch(address+'/notes').then(r=>r.ok?r.json():notes).catch(()=>notes):null;
 const response=await fetch(address);if(!response.ok)throw Error();
 albums=(await response.json()).albums;account=await reader;const saved=recallPlace(account,shelf);
 // An address that names a place of its own is followed as it is.
 if(saved&&(!location.hash||location.hash===saved.hash)){returning=saved;if(saved.hash&&!location.hash)history.replaceState(null,'',saved.hash);place=location.hash;if(!classical)$('song-search').value=asked=saved.query??'';}
 if(classical){readSearch();notes=await knownNotes;}show();
 if(returning){scrollTo(0,returning.top);if(returning.music)takeUpMusic(returning.music);}
 // The texts are larger, so the page does not wait for them.
 if(classical)fetch(address+'/poems').then(r=>r.ok?r.json():null).then(found=>{if(found&&Object.keys(found.songs).length){poems=found;show();settle();}}).catch(()=>{});
 if(!classical)fetch('/api/songs/texts').then(r=>r.ok?r.json():null).then(found=>{if(found){({texts,corrected}=found);textsReady=true;if($('song-search').value.trim()||location.hash)show();settle();}}).catch(()=>{});
}catch{status.textContent=`The ${classical?'music':'songs'} could not be loaded. Please reload the page.`;}
