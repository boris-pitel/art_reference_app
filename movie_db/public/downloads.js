import {trackFrameActivity} from './activity.js';

const remoteWindows=await fetch('/api/admin/windows-downloads-mode').then(r=>r.ok?r.json():{}).then(d=>d.remoteWindows===true).catch(()=>false);
const $=id=>document.getElementById(id),el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
function api(url,body){
 const request=async()=>{
  const response=await fetch(url,{redirect:'manual',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  if(response.type==='opaqueredirect'){location.href='/downloads';throw new Error('Please sign in again.');}
  const data=await response.json();
  if(remoteWindows&&url==='/api/downloads')data.local=false;
  if(!response.ok)throw new Error(data.error||'Request failed');
  return data;
 };
 return body?trackFrameActivity(request):request();
}
let signature='',enabled=false,anchored=false,refreshSequence=0;
const reviewCards=new Map();
const completedCards=new Map();
const stageLabel={downloading:'Downloading',stopping:'Stopping completed download',identifying:'Identifying the film',review:'Needs your review',moving:'Organizing files',registering:'Adding to Kino Lantern',indexing:'Preparing search and similar films',cleanup:'Finishing import',ready:'Ready to watch',other:'Not a film — nothing to import here. It leaves this list when the torrent is removed.'};
function filmDetails(movie){
 const panel=el('div'),button=el('button','Show film details'),body=el('div');button.type='button';button.setAttribute('aria-expanded','false');body.hidden=true;let loaded=false;
 button.onclick=async()=>{
  if(loaded){body.hidden=!body.hidden;button.textContent=body.hidden?'Show film details':'Hide film details';button.setAttribute('aria-expanded',String(!body.hidden));return;}
  button.disabled=true;button.textContent='Loading film details…';body.hidden=false;body.textContent='';
  try{const {movie:detail}=await api('/api/downloads/details',{tmdbId:movie.id});
   for(const [label,value] of [['Director',detail.director||'Not supplied'],['Year',detail.year||'Not supplied'],['Runtime',detail.runtime?detail.runtime+' minutes':'Not supplied'],['Country',detail.countries.join(', ')||'Not supplied'],['Cast',detail.cast.join(', ')||'Not supplied']])body.append(el('p',label+': '+value));
   body.append(el('p',detail.description||'No plot description supplied.'));loaded=true;button.textContent='Hide film details';button.setAttribute('aria-expanded','true');
  }catch(error){body.textContent=error.message;button.textContent='Retry film details';}finally{button.disabled=false;}
 };
 panel.append(button,body);return panel;
}
async function refresh(){const sequence=++refreshSequence;try{const data=await api('/api/downloads');if(sequence!==refreshSequence)return;enabled=data.enabled;const waiting=data.jobs.filter(j=>j.stage==='review').length;$('state').textContent=waiting?`${waiting} ${waiting===1?'download needs':'downloads need'} your review below. Other downloads continue automatically.`:data.state.message;$('setup').hidden=!data.local;if(!data.configured)$('setup').open=true;$('pause').hidden=!data.configured;$('pause').textContent=enabled?'Pause automatic importing':'Resume automatic importing';
 const key=JSON.stringify(data.jobs);if(key===signature)return;
 signature=key;
 const nodes=[],historyNodes=[],liveReviews=new Set(),liveCompleted=new Set();
 if(!data.jobs.some(job=>job.stage!=='ready'))nodes.push(el('p','No active downloads.'));
 for(const job of [...data.jobs].sort((a,b)=>Number(b.stage==='review')-Number(a.stage==='review'))){
  const manifest=JSON.stringify(job.files),cached=reviewCards.get(job.hash);
  if(job.stage==='ready'){liveCompleted.add(job.hash);const old=completedCards.get(job.hash);if(old?.key===JSON.stringify(job)){historyNodes.push(old.node);continue;}}
  if(job.stage==='review')liveReviews.add(job.hash);
  if(job.stage==='review'&&cached?.manifest===manifest){cached.status.textContent=job.error?'Retrying: '+job.error:stageLabel.review;nodes.push(cached.node);continue;}
  const box=el('article'),title=el('h3',job.name),status=el('p',job.error?'Retrying: '+job.error:job.stage==='downloading'?(job.message||'Waiting for BitTorrent status'):stageLabel[job.stage]||job.stage);box.className='watch-box'+(job.stage==='review'?' download-needs-review':'');box.id='download-'+job.hash;box.style.display='block';box.append(title,status);
  if(job.stage==='downloading')box.append(el('p',((job.progress||0)/10).toFixed(1)+'% complete'));
  if(job.movieId){const a=el('a','View in Kino Lantern');a.href=remoteWindows?'/api/admin/windows-download-movie?id='+job.movieId:'/?movie='+job.movieId;box.append(a);}
  if(job.path)box.append(el('p',job.path));
  if(job.stage==='review'){
   box.append(el('p','The filename did not identify one film with confidence. Enter the title you know; the download stays stopped while you choose.'));
   const form=el('form'),query=el('input'),year=el('input'),director=el('input'),file=el('select'),search=el('button','Search movies'),results=el('div'),message=el('p');
   query.placeholder='For example: The Gold of Naples';query.required=true;query.setAttribute('aria-label','Movie title');year.type='number';year.min='1880';year.max='2100';year.placeholder='Year (optional)';year.setAttribute('aria-label','Movie year');message.setAttribute('role','status');
   file.setAttribute('aria-label','Main video file');for(const f of job.files){const option=el('option',f.name);option.value=f.index;file.append(option);}
   const label=(text,input)=>{const node=el('label',text);node.append(input);return node;};
   search.type='submit';form.append(label('Film title',query),label('Release year (optional)',year));
   director.maxLength=200;
   form.append(label('Director (if missing from the catalog match)',director));
   if(job.files.length>1)form.append(label('Main video file',file));
   form.append(search,results,message);form.onsubmit=async event=>{event.preventDefault();search.disabled=true;results.replaceChildren();message.textContent='Searching…';try{const found=await api('/api/downloads/search',{query:query.value,year:year.value?Number(year.value):null});message.textContent=found.movies.length?'Choose the matching film below.':'No films found. Try its English or original title, or leave the year blank.';for(const movie of found.movies){const row=el('div'),choose=el('button','Import this film');row.className='download-movie-choice';choose.type='button';choose.onclick=async()=>{form.querySelectorAll('button').forEach(b=>b.disabled=true);try{await api('/api/downloads/'+job.hash+'/review',{tmdbId:movie.id,mainFile:Number(file.value),director:director.value.trim()||undefined});message.textContent='Match confirmed. Organizing and adding this film to Kino Lantern…';signature='';await refresh({force:true});}catch(error){message.textContent=error.message;form.querySelectorAll('button').forEach(b=>b.disabled=false);}};row.append(el('strong',`${movie.title} (${movie.year||'year unknown'})`),el('small',movie.originalTitle));row.append(el('p',movie.description||'No plot description supplied.'),filmDetails(movie),choose);results.append(row);}}catch(error){message.textContent=error.message;}finally{search.disabled=false;}};box.append(form);
  }
  if(job.error){const retry=el('button','Retry now');retry.onclick=async()=>{await api('/api/downloads/'+job.hash+'/retry',{});signature='';refresh();};box.append(retry);}
  if(job.stage==='review')reviewCards.set(job.hash,{node:box,status,manifest});
  if(job.stage==='ready'){completedCards.set(job.hash,{node:box,key:JSON.stringify(job)});historyNodes.push(box);}else nodes.push(box);
 }
 // Keep review forms attached: changing progress elsewhere must not erase typed
 // titles, search results, selected editions, focus, or the Import button.
 for(const hash of reviewCards.keys())if(!liveReviews.has(hash))reviewCards.delete(hash);
 for(const hash of completedCards.keys())if(!liveCompleted.has(hash))completedCards.delete(hash);
 function reconcile(parent,children){const desired=new Set(children);for(const node of [...parent.children])if(!desired.has(node))node.remove();children.forEach((node,index)=>{if(parent.children[index]!==node)parent.insertBefore(node,parent.children[index]||null);});}
 reconcile($('jobs'),nodes);reconcile($('imported-jobs'),historyNodes);
 $('import-history').hidden=!historyNodes.length;$('import-history-count').textContent=`Imported history (${historyNodes.length})`;
 if(!anchored&&location.hash){const target=document.getElementById(location.hash.slice(1));if(target){target.scrollIntoView({block:'start'});anchored=true;}}
 }catch(error){$('state').textContent=error.message;}}
$('connect').onsubmit=async event=>{event.preventDefault();const form=new FormData(event.target);$('connection').textContent='Checking BitTorrent…';try{await api('/api/downloads/config',{port:Number(form.get('port')),username:form.get('username'),password:form.get('password')});event.target.elements.password.value='';$('connection').textContent='Connected. Automatic importing is running.';await refresh();}catch(error){$('connection').textContent=error.message;}};
$('pause').onclick=async()=>{await api(enabled?'/api/downloads/pause':'/api/downloads/resume',{});refresh();};refresh();setInterval(refresh,5000);

// Each music tab appears only for the people who can open it.
for(const [id,address] of [['tab-songs','/api/songs'],['tab-classical','/api/classical']])fetch(address).then(response=>{if(response.ok)document.getElementById(id).hidden=false;}).catch(()=>{});
