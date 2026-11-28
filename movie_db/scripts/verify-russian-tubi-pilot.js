import {readFile,writeFile} from 'node:fs/promises';
const root='output/russian-film-hub',films=JSON.parse(await readFile(root+'/verified-candidates.json','utf8'));
const rows=films.filter(r=>r.state==='not-found-after-full-check'&&Object.values(r.usOffers||{}).some(v=>Array.isArray(v)&&v.some(p=>p.provider_id===73)));
const checked=[];
let prior=[];try{prior=JSON.parse(await readFile(root+'/tubi-pilot.json','utf8'));}catch{}
for(const row of rows){const watch=row.links.find(l=>l.cells[1]==='Tubi');if(!watch){checked.push({title:row.title,state:'no-source-link'});continue;}
 try{
  let target=prior.find(p=>p.title===row.title)?.url;
  if(!target){const redirect=await fetch(watch.href,{redirect:'manual',signal:AbortSignal.timeout(15000)});target=redirect.headers.get('location');if(!target){checked.push({title:row.title,state:'redirect-unverified',status:redirect.status});continue;}}
  if(!/^https:\/\/tubitv.com\//.test(target))throw Error('Unexpected watch host');
  target=new URL(target).origin+new URL(target).pathname;
  const response=await fetch(target,{signal:AbortSignal.timeout(20000)}),html=await response.text();
  const script=[...html.matchAll(/<script[^>]*>([^]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.startsWith('window.__data='));
  let state;try{state=JSON.parse(script.slice(14).replace(/;\s*$/,'').replace(/:undefined/g,':null'));}catch{throw Error('Could not parse film metadata');}
  const id=new URL(target).pathname.split('/')[2],film=state.video?.byId?.[id]||state.video?.fullContentById?.[id];
  checked.push({title:row.title,original:row.originalTitle,year:row.year,tmdbId:row.tmdbId,url:target,status:response.status,providerTitle:film?.title,language:film?.lang||null,streamResourcesPresent:!!film?.video_resources?.length,playbackTested:false});
 }catch(e){checked.push({title:row.title,error:e.message});}
 await new Promise(r=>setTimeout(r,1500));
}
await writeFile(root+'/tubi-pilot.json',JSON.stringify(checked,null,2));console.log(JSON.stringify(checked));
