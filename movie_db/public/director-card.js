// A short description that appears while the pointer rests on a director's name.
export function setupDirectorCard({fetcher=(...args)=>fetch(...args),doc=document,openDelay=350,closeDelay=250}={}){
 const selector='[data-director-bio]',loaded=new Map();
 let current=null,openTimer,closeTimer;
 const node=(tag,text,className)=>{const item=doc.createElement(tag);if(text!=null)item.textContent=text;if(className)item.className=className;return item;};
 const card=node('div',null,'director-card');card.id='director-card';card.setAttribute('role','tooltip');card.setAttribute('popover','manual');card.hidden=true;
 doc.body.append(card);

 function load(target){
  const request='/api/director-bio?'+new URLSearchParams({name:target.dataset.directorBio,...(target.dataset.directorMovie?{movie:target.dataset.directorMovie}:{})});
  if(!loaded.has(request)){
   const result=fetcher(request).then(async response=>{const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'');return data;});
   loaded.set(request,result);result.catch(()=>loaded.delete(request));
  }
  return loaded.get(request);
 }
 function place(){
  if(!current)return;
  // A name that wraps has several boxes; the first one is where it starts.
  const at=current.getClientRects()[0];if(!at)return close();
  const gap=8,width=card.offsetWidth,height=card.offsetHeight,{clientWidth,clientHeight}=doc.documentElement;
  const below=at.bottom+gap,fits=below+height<=clientHeight-gap;
  card.style.left=Math.max(gap,Math.min(at.left,clientWidth-width-gap))+'px';
  card.style.top=Math.max(gap,fits||at.top<clientHeight-at.bottom?Math.min(below,clientHeight-height-gap):at.top-gap-height)+'px';
 }
 function show(target,data){
  const parts=[node('strong',data.name||target.dataset.directorBio)];
  if(data.facts)parts.push(node('p',data.facts,'director-card-facts'));
  parts.push(node('p',data.text||data.message||(data.titles?.length?'No biography found. Films in Kino Lantern include '+data.titles.join(', ')+'.':'No biography found for this director.'),'director-card-text'));
  if(data.text&&data.source&&/^https:\/\//.test(data.sourceUrl??'')){const link=node('a','From '+data.source+' ↗','director-card-source');link.href=data.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';parts.push(link);}
  card.replaceChildren(...parts);place();
 }
 async function open(target){
  if(!target.isConnected)return;
  close();current=target;
  // Inside an open details window only its own content can be pointed at, so the card moves there.
  (target.closest('dialog')??doc.body).append(card);
  card.hidden=false;card.showPopover?.();target.setAttribute('aria-describedby',card.id);
  show(target,{message:'Looking up this director…'});
  let data;try{data=await load(target);}catch(error){data={message:error.message||'The description could not be loaded right now.'};}
  if(current===target)show(target,data);
 }
 function close(){
  clearTimeout(openTimer);clearTimeout(closeTimer);if(!current)return;
  current.removeAttribute('aria-describedby');current=null;
  if(card.isConnected)card.hidePopover?.();card.hidden=true;
 }
 const closeSoon=()=>{clearTimeout(openTimer);clearTimeout(closeTimer);closeTimer=setTimeout(close,closeDelay);};
 const openSoon=target=>{clearTimeout(closeTimer);clearTimeout(openTimer);if(target!==current)openTimer=setTimeout(()=>open(target),openDelay);};
 doc.addEventListener('pointerover',event=>{
  if(event.pointerType==='touch')return;
  const target=event.target.closest?.(selector);
  if(target)openSoon(target);else if(card.contains(event.target))clearTimeout(closeTimer);else closeSoon();
 });
 doc.documentElement.addEventListener('pointerleave',closeSoon);
 doc.addEventListener('focusin',event=>{const target=event.target.closest?.(selector);if(target&&target.matches(':focus-visible'))openSoon(target);else if(!card.contains(event.target))closeSoon();});
 doc.addEventListener('click',event=>{if(!card.contains(event.target))close();},true);
 doc.addEventListener('keydown',event=>{if(event.key==='Escape'&&current){event.preventDefault();event.stopPropagation();close();}},true);
 // Scrolling moves the name away from the card.
 doc.addEventListener('scroll',event=>{if(event.target!==card)close();},true);
 return {close};
}
