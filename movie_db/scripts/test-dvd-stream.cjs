const fs=require('fs');
(async()=>{const base='http://127.0.0.1:4320',headers={Origin:base,'Content-Type':'application/json'};let s;
try{
 const r=await fetch(base+'/api/playback/sessions',{method:'POST',headers,body:JSON.stringify({fileId:24,subtitleStreamIndex:8})});s=await r.json();console.log('session',r.status,s.selectedSubtitle);
 if(!s.src)throw Error(s.error||'No stream');
 const master=await(await fetch(base+s.src)).text(),child=master.split('\n').find(x=>x.startsWith('/api/'));
 const manifest=await(await fetch(base+child)).text(),segments=manifest.split('\n').filter(x=>x.startsWith('/api/'));
 for(const index of [0,20,240]){const r=await fetch(base+segments[index],{signal:AbortSignal.timeout(50000)});console.log(JSON.stringify({segment:index,status:r.status,bytes:(await r.arrayBuffer()).byteLength}));if(r.status!==200)break;}
}finally{if(s?.id)await fetch(base+'/api/playback/sessions/'+s.id,{method:'DELETE',headers});}})().catch(e=>{console.error(e.message);process.exitCode=1});
