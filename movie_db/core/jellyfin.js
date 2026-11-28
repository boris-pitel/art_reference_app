import {readFileSync} from 'node:fs';

// Match the actual edition on disk, never a title guessed by Jellyfin metadata.
function mediaKey(value,root){
 if(typeof value!=='string'||/[\x00-\x1f]/.test(value))return null;
 const path=value.replaceAll('\\','/').normalize('NFC').replace(/\/+$/,'');
 if(path.split('/').some(part=>part==='.'||part==='..'))return null;
 const base=root.replace(/\/+$/,'');
 if(!path.toLowerCase().startsWith(base.toLowerCase()+'/'))return null;
 return path.slice(base.length+1).replace(/\/VIDEO_TS\/VIDEO_TS\.IFO$/i,'').replace(/\/VIDEO_TS$/i,'').toLowerCase();
}
export function matchJellyfinFiles(files,items,{baseUrl,serverId,mediaRoot='/media/movies'}){
 const origin=new URL(baseUrl);
 if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.search||origin.hash)throw Error('Invalid Jellyfin URL');
 if(!/^[a-zA-Z0-9-]{1,80}$/.test(serverId))throw Error('Invalid Jellyfin server ID');
 const candidates=new Map();
 for(const item of items){
  if(!/^[a-zA-Z0-9-]{1,80}$/.test(item.Id||''))continue;
  for(const path of [item.Path,...(item.MediaSources||[]).map(source=>source.Path)]){
   const key=mediaKey(path,mediaRoot);if(!key)continue;
   if(!candidates.has(key))candidates.set(key,new Set());candidates.get(key).add(item.Id);
  }
 }
 const links=[];
 for(const file of files){
  const key=mediaKey(mediaRoot+'/'+file.relativePath,mediaRoot),ids=candidates.get(key);
  if(!ids||ids.size!==1)continue;
  const url=new URL('web/',origin.href.replace(/\/$/,'')+'/');
  url.hash='/details?'+new URLSearchParams({id:[...ids][0],serverId});
  links.push({fileId:file.id,url:url.href});
 }
 return links;
}

export function createJellyfin({configPath,config:injected,fetcher=fetch,now=Date.now,cacheMs=60000}={}){
 let cache=null,pending=null,retryAt=0;
 function config(){
  let value;try{value=injected||JSON.parse(readFileSync(configPath,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw Error('Jellyfin configuration needs attention.');}
  if(value.enabled===false)return null;
  const url=new URL(value.baseUrl);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||!/^\/[a-zA-Z0-9/_-]*$/.test(url.pathname))throw Error('Jellyfin configuration needs attention.');
  if(!/^[a-zA-Z0-9_-]{16,256}$/.test(value.apiKey||''))throw Error('Jellyfin configuration needs attention.');
  return {...value,baseUrl:url.href};
 }
 async function load(c){
  const request=async(path,params={})=>{
   const url=new URL(path,c.baseUrl.replace(/\/$/,'')+'/');url.search=new URLSearchParams(params);
   const response=await fetcher(url,{redirect:'error',headers:{Accept:'application/json',Authorization:`MediaBrowser Client="Frame", Device="Frame server", DeviceId="frame-synology", Version="1.0", Token="${c.apiKey}"`},signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw Error('Jellyfin is unavailable.');return response.json();
  };
  const info=await request('System/Info');
  if(!/^[a-zA-Z0-9-]{1,80}$/.test(info.Id||''))throw Error('Invalid server response');
  const items=[];
  for(let start=0;start<20000;){
   const page=await request('Items',{Recursive:'true',IncludeItemTypes:'Movie',Fields:'Path,MediaSources',StartIndex:String(start),Limit:'200'});
   if(!Array.isArray(page.Items))throw Error('Invalid library response');items.push(...page.Items);start+=page.Items.length;
   if(!page.Items.length||start>=page.TotalRecordCount||page.Items.length<200)break;
   if(start>=20000)throw Error('Library is too large');
  }
  return {key:JSON.stringify(c),at:now(),items,settings:{baseUrl:c.baseUrl,serverId:info.Id,mediaRoot:c.mediaRoot||'/media/movies'}};
 }
 return {async links(files){
  let c;try{c=config();}catch{return {enabled:true,available:false,links:[],message:'Jellyfin configuration needs attention.'};}
  if(!c)return {enabled:false,links:[]};
  const key=JSON.stringify(c);
  try{
   if(!cache||cache.key!==key||now()-cache.at>=cacheMs){
    if(now()<retryAt)throw Error('Waiting to retry');
    if(!pending)pending=load(c).then(result=>(cache=result)).catch(()=>{retryAt=now()+15000;throw Error('Jellyfin is unavailable.');}).finally(()=>{pending=null;});
    await pending;
   }
   if(cache.key!==key)throw Error('Configuration changed');
   return {enabled:true,available:true,links:matchJellyfinFiles(files,cache.items,cache.settings)};
  }catch{return {enabled:true,available:false,links:[],message:'Jellyfin is unavailable. Please try again shortly.'};}
 }};
}
