// Snapshots remain in this tab; browser history contains only opaque entry IDs.
export function createViewHistory({history,location,events,capture,restore,onChange=()=>{},onMissing=()=>location.reload(),limit=60}){
 const session=String(Date.now())+'-'+Math.random().toString(36).slice(2),views=new Map();let sequence=0,current={session,key:0,depth:0};
 const save=()=>{views.set(current.key,capture());if(views.size>limit)views.delete(views.keys().next().value);};
 const replace=()=>history.replaceState({...history.state,frameView:current},'',location.href);
 history.scrollRestoration='manual';replace();
 events.addEventListener('popstate',event=>{
  const target=event.state?.frameView;
  if(target?.session===session&&target.key===current.key){onChange(current.depth>0);return;}
  if(!target||target.session!==session||!views.has(target.key)){onMissing();return;}
  const snapshot=views.get(target.key);save();current=target;restore(snapshot);onChange(current.depth>0);
 });
 return {push(){save();current={session,key:++sequence,depth:current.depth+1};history.pushState({...history.state,frameView:current},'',location.href);onChange(true);},back(){if(!current.depth)return false;history.back();return true;},get canGoBack(){return current.depth>0;}};
}
