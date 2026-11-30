const fail=message=>new Error(message);
export function parseTorrent(row){
 if(!Array.isArray(row)||!/^[a-f0-9]{40}$/i.test(row[0])||![1,3,4,8,18].every(i=>Number.isSafeInteger(row[i])&&row[i]>=0)||typeof row[2]!=='string')throw fail('Unrecognized BitTorrent status response.');
 return {hash:row[0].toUpperCase(),status:row[1],name:row[2],size:row[3],progress:row[4],uploadSpeed:row[8],downloadSpeed:Number.isSafeInteger(row[9])&&row[9]>=0?row[9]:0,remaining:row[18],directory:typeof row[26]==='string'?row[26]:null};
}
export const complete=t=>t.progress===1000&&t.remaining===0&&t.size>0&&!(t.status&(2|4|16));
export const stopped=t=>!(t.status&(1|2|4|16|64))&&t.uploadSpeed===0;
export function createBitTorrent({port=8080,username,password},{fetcher=fetch}={}){
 if(!Number.isInteger(port)||port<1024||port>65535||!username||!password)throw fail('Configure the local BitTorrent connection first.');
 const base=`http://127.0.0.1:${port}/gui/`,authorization='Basic '+Buffer.from(username+':'+password).toString('base64');
 let token,cookie;
 async function raw(url){let response;try{response=await fetcher(url,{headers:{Authorization:authorization,...(cookie?{Cookie:cookie}:{})},redirect:'manual',signal:AbortSignal.timeout(10000)});}catch{throw fail('Cannot reach BitTorrent. Check that it is running and Web UI is enabled on the configured port.');}return response;}
 async function authenticate(){const response=await raw(base+'token.html');if(!response.ok)throw fail('BitTorrent rejected the local username/password or IP access setting.');
  cookie=(response.headers.getSetCookie?.()||[]).map(v=>v.split(';')[0]).join('; ');
  token=/<div[^>]+id=["']token["'][^>]*>([a-zA-Z0-9+/_=-]{1,4096})<\/div>/i.exec(await response.text())?.[1];
  if(!token)throw fail('BitTorrent did not provide an API token. Token protection must remain enabled.');
 }
 async function request(params,retry=true){if(!token)await authenticate();const response=await raw(base+'?'+new URLSearchParams({token,...params}));
  if(response.status===403&&retry){token=null;await authenticate();return request(params,false);}
  if(!response.ok)throw fail('BitTorrent API request failed (HTTP '+response.status+').');
  const data=await response.json();if(data.error)throw fail('BitTorrent rejected this operation.');return data;
 }
 const hash=value=>{if(!/^[a-f0-9]{40}$/i.test(value))throw fail('Invalid torrent identity.');return value.toUpperCase();};
 return {async list(){const data=await request({list:'1'});if(!Array.isArray(data.torrents))throw fail('BitTorrent did not return a full torrent list.');return data.torrents.map(parseTorrent);},
  async files(value){const id=hash(value),data=await request({action:'getfiles',hash:id});
   const manifests=data.files;
   const manifest=Array.isArray(manifests)&&typeof manifests[0]==='string'?manifests:Array.isArray(manifests)?manifests.find(m=>Array.isArray(m)&&typeof m[0]==='string'&&m[0].toUpperCase()===id):null;
   if(!manifest||manifest[0].toUpperCase()!==id||!Array.isArray(manifest[1]))throw fail('Unrecognized BitTorrent file manifest.');
   return manifest[1].map((row,index)=>{if(!Array.isArray(row)||typeof row[0]!=='string'||![1,2,3].every(i=>Number.isSafeInteger(row[i])&&row[i]>=0))throw fail('Invalid torrent file progress.');return {name:row[0],size:row[1],downloaded:row[2],priority:row[3],index};});},
  async stop(id){await request({action:'stop',hash:hash(id)});},
  async incomingFolder(path){
   const data=await request({action:'getsettings'}),settings=new Map((data.settings||[]).map(row=>[row[0],row[2]]));
   if(!settings.has('dir_active_download')||!settings.has('dir_active_download_flag'))return false;
   await request({action:'setsetting',s:'dir_active_download',v:path});await request({action:'setsetting',s:'dir_active_download_flag',v:'1'});return true;
  },
  // Removes only the stopped client job; never use removedata.
  async forget(id){await request({action:'remove',hash:hash(id)});}
 };
}
