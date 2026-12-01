// Keep the actual view nodes so filters, results and handlers survive Back.
// New requests always get a unique token, even after an older view is restored.
export function createDetailHistory(){
 let sequence=0,request=0;const entries=[];
 return {
  open(snapshot=null){
   if(snapshot)entries.push({...snapshot,request});else entries.length=0;
   return request=++sequence;
  },
  back(){const previous=entries.pop();if(!previous)return null;request=previous.request;return previous;},
  close(){entries.length=0;return request=++sequence;},
  snapshot(){return {entries:[...entries],request};},
  restore(value){entries.splice(0,entries.length,...value.entries);request=value.request;sequence=Math.max(sequence,request);},
  refresh(){return request=++sequence;},
  get canGoBack(){return entries.length>0;},
  get request(){return request;},
 };
}
