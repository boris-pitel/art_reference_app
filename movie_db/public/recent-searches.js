export function createRecentSearches(storage){
 let scope='',memory={title:[],isearch:[]};
 const key=kind=>'frame.recent-searches.v1:'+scope+':'+kind;
 const identity=text=>text.trim().replace(/\s+/g,' ').toLocaleLowerCase();
 function read(kind){
  if(!scope)return [];
  try{const saved=JSON.parse(storage.getItem(key(kind))||'[]');if(Array.isArray(saved))memory[kind]=saved.filter(x=>typeof x==='string'&&x.trim()&&x.length<=600).slice(0,12);}catch{}
  return [...(memory[kind]||[])];
 }
 function write(kind,values){memory[kind]=values;try{storage.setItem(key(kind),JSON.stringify(values));}catch{}}
 return {
  setScope(value){scope=String(value||'').trim().toLowerCase();memory={title:[],isearch:[]};},
  list:read,
  remember(kind,value){const text=String(value||'').trim();if(!scope||!text||text.length>600)return;write(kind,[text,...read(kind).filter(x=>identity(x)!==identity(text))].slice(0,12));},
  clear(kind){if(scope)write(kind,[]);}
 };
}

export function setupRecentSearches({titleInput,intelligentInput,onTitle,onIntelligent,storage}){
 if(!storage){try{storage=window.localStorage;}catch{storage={getItem(){return null;},setItem(){}};}}
 const store=createRecentSearches(storage),menus=new Map();
 function add(kind,input,select){
  const menu=document.createElement('details');menu.className='recent-searches';
  const summary=document.createElement('summary');summary.textContent='Recent searches';
  summary.setAttribute('aria-label',kind==='title'?'Recent title searches':'Recent I-searches');
  const panel=document.createElement('div');panel.className='recent-search-panel';
  menu.append(summary,panel);
  if(kind==='title')input.closest('.title-search').append(menu);
  else input.closest('.intelligent-input').insertAdjacentElement('afterend',menu);
  function draw(){
   panel.replaceChildren();const entries=store.list(kind);
   if(!entries.length){const empty=document.createElement('p');empty.textContent='No recent searches yet.';panel.append(empty);return;}
   const list=document.createElement('ol');
   for(const text of entries){const item=document.createElement('li'),button=document.createElement('button');button.type='button';button.textContent=text;button.onclick=()=>{input.value=text;menu.open=false;input.focus();select();};item.append(button);list.append(item);}
   const clear=document.createElement('button');clear.type='button';clear.className='text-button';clear.textContent='Clear history';clear.onclick=()=>{store.clear(kind);draw();};panel.append(list,clear);
  }
  menu.addEventListener('toggle',()=>{if(menu.open)draw();});
  menu.addEventListener('keydown',event=>{if(event.key==='Escape'){menu.open=false;summary.focus();event.stopPropagation();}});
  menus.set(kind,{menu,draw});
 }
 add('title',titleInput,onTitle);add('isearch',intelligentInput,onIntelligent);
 let timer;
 titleInput.addEventListener('input',()=>{clearTimeout(timer);});
 titleInput.addEventListener('change',()=>{clearTimeout(timer);store.remember('title',titleInput.value);});
 titleInput.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){clearTimeout(timer);store.remember('title',titleInput.value);}});
 return {
  setScope(value){store.setScope(value);for(const {menu,draw}of menus.values()){menu.open=false;draw();}},
  recentNames(kind){return store.list(kind);},
  rememberName(kind,value){store.remember(kind,value);},
  rememberTitle(value){clearTimeout(timer);timer=setTimeout(()=>{if(titleInput.value.trim()===value.trim())store.remember('title',value);},1200);},
  rememberIntelligent(value){store.remember('isearch',value);}
 };
}
