const element=(tag,text,className)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(className)node.className=className;return node;};

export default function synologySection(movie,{fetcher=fetch,onChanged=()=>{}}={}){
 const section=element('section',null,'home-copy-section'),files=element('div'),management=element('div');
 let canEdit=false,items=movie.synologyFiles||[],playback=null;
 section.append(files,management);
 async function request(url,options){const response=await fetcher(url,options),data=await response.json();if(!response.ok)throw new Error(data.error||'Unable to update Synology');return data;}
 function showFiles(){
  files.replaceChildren();
  for(const file of items){
   const box=element('div',null,'watch-box home-copy-watch'),info=element('div'),actions=element('div',null,'home-copy-actions');
   info.append(element('strong','Synology'),element('p','On your home network · Watch in Infuse on Apple TV: family share → movies.'));
   if(file.format==='dvd')info.append(element('p','DVD edition'));
   if(file.publicDomain)info.append(element('p','Public domain · Every member can watch this film.'));
   if(file.note)info.append(element('p',file.note));
   const path=element('input');path.readOnly=true;path.value=file.path;path.setAttribute('aria-label','Synology file path');path.className='home-copy-path';path.onclick=()=>path.select();
   info.append(path,element('p',`On a computer, paste this path into File Explorer and open the video in VLC or your media player. Verified ${new Date(file.checkedAt).toLocaleDateString()}; Synology must be connected.`));
   if(canEdit){
   const copy=element('button','Copy file path','watch-link');copy.type='button';
   copy.onclick=async()=>{try{await navigator.clipboard.writeText(file.path);copy.textContent='Copied';}catch{path.focus();path.select();copy.textContent='Select and copy the path';}};actions.append(copy);
   }
   const browserLink=playback?.links?.find(link=>link.fileId===file.id);
   if(browserLink){
    const play=element('a','Watch in browser','watch-link');play.href=playback.frame?browserLink.url+'?returnTo='+encodeURIComponent(location.pathname+location.search+location.hash):browserLink.url;play.target='_blank';play.rel='noopener noreferrer';
    play.title=playback.frame?'Watch this movie with your Kino Lantern account':'Open this movie in Jellyfin on your home network';actions.prepend(play);
    info.append(element('p',playback.frame?'Watch directly in Kino Lantern.':'Watch in your browser with Jellyfin on your home network. Sign in to Jellyfin if asked, then press Play.'));
   }else if(playback?.enabled){
    info.append(element('p',playback.available?'Browser playback is waiting for this copy to appear in Jellyfin.':playback.message));
   }
   if(canEdit&&/Win/i.test(navigator.userAgentData?.platform||navigator.platform||'')){
    const play=element('a','Play in VLC','watch-link');play.href=`frame-vlc://play/${file.id}`;
    play.title='Open this Synology copy in VLC on this Windows computer';actions.prepend(play);
    info.append(element('p','Play in VLC opens on this computer. Requires the VLC helper and access to your home Synology. Allow the browser’s Open prompt if asked.'));
   }
   if(canEdit){const share=element('button',file.publicDomain?'Stop sharing with everyone':'Public domain: let everyone watch','text-button');share.type='button';share.onclick=async()=>{
    share.disabled=true;try{const data=await request(`/api/movies/${movie.id}/synology/${file.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({publicDomain:!file.publicDomain})});items=data.files;showFiles();onChanged();}catch(error){share.disabled=false;share.textContent=error.message;}
   };actions.append(share);}
   if(canEdit){const remove=element('button','Remove from Kino Lantern','text-button');remove.type='button';remove.onclick=async()=>{
    remove.disabled=true;try{const data=await request(`/api/movies/${movie.id}/synology/${file.id}`,{method:'DELETE',headers:{'Content-Type':'application/json'}});items=data.files;showFiles();onChanged();}catch(error){remove.disabled=false;remove.textContent=error.message;}
   };actions.append(remove);}
   box.append(info,actions);files.append(box);
  }
 }
 showFiles();
 async function refreshPlayback(){
  try{playback=await request(`/api/movies/${movie.id}/jellyfin`);showFiles();}catch{/* NAS playback must not prevent viewing the movie details. */}
 }
 if(items.length)refreshPlayback();
 request('/api/synology').then(config=>{
  canEdit=config.canEdit;showFiles();if(!canEdit)return;
  const details=element('details',null,'home-copy-manage'),summary=element('summary','Add a Synology copy'),form=element('form'),label=element('label','Video filename inside your movies folder'),input=element('input'),button=element('button','Add to ways to watch','watch-link'),status=element('p');
  input.type='text';input.required=true;input.maxLength=1500;input.placeholder='Example: Les fruits de la passion.mkv';input.setAttribute('aria-label','Synology video filename');
  label.append(input);status.setAttribute('role','status');button.type='submit';
  form.append(element('p',config.root),label,button,status,element('p','Attaches the file to this movie. Removing it from Kino Lantern leaves the video on Synology.'));
  form.onsubmit=async event=>{event.preventDefault();button.disabled=true;status.textContent='Checking the video on Synology…';
   try{const data=await request(`/api/movies/${movie.id}/synology`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({relativePath:input.value})});items=data.files;showFiles();refreshPlayback();status.textContent='Synology copy added.';input.value='';onChanged();}catch(error){status.textContent=error.message;}finally{button.disabled=false;}
  };details.append(summary,form);management.append(details);
 }).catch(()=>{/* Existing files remain visible when management is unavailable. */});
 return section;
}
