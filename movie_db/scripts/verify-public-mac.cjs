const fs=require('node:fs/promises');
(async()=>{const base='https://movies.painterreference.com',cookies=JSON.parse(await fs.readFile('data/mac-migration/migration-check-cookies.json','utf8')),report={at:new Date().toISOString(),tests:[]};
const req=(p,{who='owner',...options}={})=>fetch(new URL(p,base),{...options,redirect:'manual',headers:{...(who?{Cookie:cookies[who]}:{}),...options.headers},signal:AbortSignal.timeout(120000)});
async function status(name,p,expected,options){const r=await req(p,options);report.tests.push({name,status:r.status,expected});if(r.status!==expected)throw Error(name+' returned '+r.status);return r;}
await status('Unsigned catalogue','/api/browse',401,{who:null});await status('Unsigned player','/watch/35',303,{who:null});await status('Other tester cannot manage downloads','/api/downloads',403,{who:'other'});await status('Owner Windows downloads','/api/downloads',200);
const b=await (await status('Owner catalogue','/api/browse',200)).json();report.catalogueKeys=Object.keys(b);
const search=await(await status('Quoted dialogue search','/api/isearch?q='+encodeURIComponent('"Of all the gin joints in all the towns in all the world, she walks into mine"'),200)).json();report.search={count:search.results?.length,first:search.results?.[0]};
let session;const headers={Origin:base,'Content-Type':'application/json'};
try{
 await status('Other tester lacks NAS streaming grant','/api/playback/sessions',403,{who:'other',method:'POST',headers,body:JSON.stringify({fileId:35})});
 const playback=await(await status('Owner starts NAS playback','/api/playback/sessions',201,{method:'POST',headers,body:JSON.stringify({fileId:35})})).json();session=playback.id;
 let url=playback.src,r=await status('Public video manifest',url,200),body=await r.text();if(body.startsWith('#EXTM3U')){
  if(body.includes('#EXT-X-STREAM-INF')){url=body.split('\n').find(x=>x.startsWith('/api/'));body=await(await status('Public stream playlist',url,200)).text();}
  const segment=body.split('\n').find(x=>x.startsWith('/api/'));if(!segment)throw Error('No video segment');const s=await status('Public video segment',segment,200);report.videoBytes=(await s.arrayBuffer()).byteLength;if(!report.videoBytes)throw Error('Empty video segment');
 }
}finally{if(session)await req('/api/playback/sessions/'+session,{method:'DELETE',headers}).catch(()=>{});}
await fs.writeFile('data/mac-migration/public-verification.json',JSON.stringify(report,null,2));console.log(JSON.stringify({tests:report.tests,searchResults:report.search.count,firstSearchResult:report.search.first,videoBytes:report.videoBytes}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
