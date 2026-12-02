import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {createPlayback} from '../playback/service.js';
const args=process.argv.slice(2),option=(name,fallback)=>args.includes(name)?Number(args[args.indexOf(name)+1]):fallback;
const fileId=option('--file',0),subtitle=option('--subtitle',-1),count=option('--streams',1),seconds=option('--seconds',120),start=option('--start',0),force=args.includes('--force-video-encode');
if(!Number.isSafeInteger(fileId)||fileId<1||!Number.isSafeInteger(subtitle)||subtitle< -1||subtitle>255||!Number.isInteger(count)||count<1||count>3||!Number.isInteger(seconds)||seconds<12||seconds>180||!Number.isInteger(start)||start<0)throw Error('Use --file ID [--subtitle INDEX] [--streams 1..3] [--seconds 12..180] [--start SECONDS] [--force-video-encode].');
const config=JSON.parse(readFileSync('data/playback.json','utf8')),servers=[],clients=[];
const baseUrl=config.baseUrl.replace(/\/$/,'')+'/',tasks=[],report={at:new Date().toISOString(),fileId,subtitle,streams:count,requestedSeconds:seconds,startSeconds:start,forcedVideoEncode:force,clients:[]};
const percentile=(values,fraction)=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*fraction)-1)]||0;};
async function run(client){let session;const began=performance.now(),request=(path,options={})=>fetch(client.base+path,{...options,signal:AbortSignal.timeout(60000)}),headers={Origin:client.base,'Content-Type':'application/json'};const result={client:client.index,segments:[],errors:[]};
try{
 const response=await request('/api/playback/sessions',{method:'POST',headers,body:JSON.stringify({fileId,subtitleStreamIndex:subtitle})});session=await response.json();if(response.status!==201)throw Error(session.error||'Session HTTP '+response.status);
 let r=await request(session.src),text=await r.text();if(!r.ok)throw Error('Manifest HTTP '+r.status);
 if(text.includes('#EXT-X-STREAM-INF')){const child=text.split('\n').find(l=>l.startsWith('/api/'));if(!child)throw Error('Variant absent');r=await request(child);text=await r.text();if(!r.ok)throw Error('Variant HTTP '+r.status);}
 const lines=text.split('\n');let mediaSeconds=0;for(let i=0;i<lines.length&&mediaSeconds<seconds;i++)if(lines[i].startsWith('#EXTINF:')){const duration=parseFloat(lines[i].slice(8)),src=lines[i+1];if(!Number.isFinite(duration)||!src?.startsWith('/api/'))throw Error('Invalid segment');const at=performance.now(),r=await request(src),bytes=(await r.arrayBuffer()).byteLength;if(!r.ok||bytes<1000)throw Error('Segment HTTP '+r.status);result.segments.push({duration,ms:Math.round(performance.now()-at),bytes});mediaSeconds+=duration;}
 if(mediaSeconds<seconds)throw Error('Too few segments');result.mediaSeconds=Number(mediaSeconds.toFixed(2));
}catch(e){result.errors.push(e.message);}
finally{
 result.wallSeconds=Number(((performance.now()-began)/1000).toFixed(2));result.headroom=result.mediaSeconds?Number((result.mediaSeconds/result.wallSeconds).toFixed(2)):0;result.maxSegmentMs=Math.max(0,...result.segments.map(s=>s.ms));result.p95SegmentMs=percentile(result.segments.map(s=>s.ms),.95);result.lateSegments=result.segments.filter((s,i)=>i>0&&s.ms>s.duration*1000).length;result.bytes=result.segments.reduce((sum,s)=>sum+s.bytes,0);
 if(session?.id)await request('/api/playback/sessions/'+session.id,{method:'DELETE',headers}).catch(()=>{});
 for(const job of client.encodings.values()){const url=new URL('Videos/ActiveEncodings',baseUrl);url.search=new URLSearchParams({DeviceId:job.device,PlaySessionId:job.playSessionId});await fetch(url,{method:'DELETE',headers:{Authorization:job.authorization},signal:AbortSignal.timeout(10000)}).then(r=>r.body?.cancel()).catch(()=>{});}
}
return result;
}
try{
 for(let index=1;index<=count;index++){
  const encodings=new Map();const service=createPlayback({fetcher:async(url,options)=>{
   const pathname=new URL(url).pathname;
   if(pathname.endsWith('/PlaybackInfo')){const body=JSON.parse(options.body);if(force){body.AllowVideoStreamCopy=false;body.EnableDirectPlay=false;body.EnableDirectStream=false;}if(start)body.StartTimeTicks=start*10000000;options={...options,body:JSON.stringify(body)};}
   const response=await fetch(url,options);
   if(pathname.endsWith('/PlaybackInfo')&&response.ok){const body=await response.clone().json(),authorization=options.headers.Authorization,device=/DeviceId="([^"]+)"/.exec(authorization)?.[1];if(device&&body.PlaySessionId)encodings.set(device,{device,playSessionId:body.PlaySessionId,authorization});}
   return response;
  }});servers.push(service);await new Promise(r=>service.listen(0,'127.0.0.1',r));clients.push({index,base:'http://127.0.0.1:'+service.address().port,encodings});
 }
 report.clients=await Promise.all(clients.map(run));report.passed=report.clients.every(c=>!c.errors.length&&c.headroom>=1.25);report.minimumHeadroom=Math.min(...report.clients.map(c=>c.headroom));mkdirSync('output',{recursive:true});const path='output/stream-capacity-'+Date.now()+'.json';writeFileSync(path,JSON.stringify(report,null,2));console.log(JSON.stringify({...report,clients:report.clients.map(({segments,...c})=>({...c,segmentCount:segments.length})),reportPath:path}));
}finally{await Promise.all(servers.map(server=>new Promise(r=>server.close(r))));}
