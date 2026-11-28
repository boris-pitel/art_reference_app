export function setupPeopleHints({input,list,fetchMatches,onSelect,normalize,timeoutMs=12000}) {
  let sequence=0,timer,controller,index=-1;
  const status=document.createElement('span');status.className='people-hint-status';status.id=input.id+'-hint-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');input.parentElement.append(status);input.setAttribute('aria-describedby',status.id);
  function close(){list.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');index=-1;}
  function cancel(){clearTimeout(timer);controller?.abort();++sequence;}
  function select(name){cancel();input.value=name;close();status.textContent='';onSelect(name);input.focus();cancel();close();status.textContent='';}
  async function show(){
    cancel();const current=sequence,query=input.value.trim();close();list.replaceChildren();status.textContent='';
    if(!query||!normalize(query))return;
    status.textContent='Looking up names…';controller=new AbortController();const active=controller;const timeout=setTimeout(()=>active.abort(),timeoutMs);
    try{
      const names=await fetchMatches(query,active.signal);if(current!==sequence||document.activeElement!==input)return;
      for(const [i,name] of names.entries()){
        const item=document.createElement('span');item.textContent=name;item.className='director-hint';item.id=input.id+'-hint-'+i;item.setAttribute('role','option');item.setAttribute('aria-selected','false');
        item.onpointerdown=event=>event.preventDefault();item.onmousedown=event=>event.preventDefault();item.onclick=()=>select(name);list.append(item);
      }
      status.textContent=names.length?'':'No matching names. Check the spelling or try a shorter name.';
      list.hidden=!names.length;input.setAttribute('aria-expanded',String(!!names.length));
    }catch(error){if(current!==sequence||document.activeElement!==input)return;status.textContent=active.signal.aborted?'Name lookup took too long. Type again to retry.':'Could not load suggestions. Check your connection and type again to retry.';}
    finally{clearTimeout(timeout);}
  }
  input.addEventListener('input',()=>{cancel();close();list.replaceChildren();status.textContent=normalize(input.value.trim())?'Looking up names…':'';timer=setTimeout(show,180);});
  input.addEventListener('focus',show);
  input.addEventListener('blur',()=>{cancel();close();status.textContent='';});
  input.addEventListener('keydown',event=>{
    if(event.key==='Escape'){if(!list.hidden||status.textContent){event.preventDefault();event.stopPropagation();cancel();close();status.textContent='';}return;}
    if(['ArrowDown','ArrowUp'].includes(event.key)){
      event.preventDefault();if(list.hidden){show();return;}const items=[...list.children];if(!items.length)return;
      index=(index+(event.key==='ArrowDown'?1:index<0?0:-1)+items.length)%items.length;
      items.forEach((item,i)=>item.setAttribute('aria-selected',String(i===index)));input.setAttribute('aria-activedescendant',items[index].id);items[index].scrollIntoView({block:'nearest'});
    }else if(event.key==='Enter'){
      event.preventDefault();if(!list.hidden&&index>=0)select(list.children[index].textContent);else {cancel();close();status.textContent='';onSelect(input.value.trim());}
    }
  });
}
