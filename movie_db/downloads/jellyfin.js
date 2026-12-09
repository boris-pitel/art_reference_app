import {readFile} from 'node:fs/promises';
import {win32,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Jellyfin scans the library only every 12 hours and its real-time monitor misses files written over the network
// share, so a fresh import could not be played until the next scan. After an import is registered, Frame tells
// Jellyfin about the new folder. Uses the PC's admin key in data/jellyfin.json; without it, nothing is sent.
const defaultConfig=resolve(dirname(fileURLToPath(import.meta.url)),'..','data','jellyfin.json');

export function jellyfinFolder(job,{root,mediaRoot}){
 const relative=win32.relative(root,job.destination);
 if(!relative||relative.startsWith('..')||win32.isAbsolute(relative))throw new Error('Import folder is outside the library.');
 return mediaRoot.replace(/\/+$/,'')+'/'+relative.split(/[\\/]/).join('/');
}

export async function notifyJellyfin(job,{root,configPath=defaultConfig,fetcher=fetch}={}){
 let config;
 try{config=JSON.parse(await readFile(configPath,'utf8'));}catch(error){if(error.code==='ENOENT')return {status:'skipped',reason:'No Jellyfin admin configuration on this computer.'};throw error;}
 if(config.enabled===false||!config.apiKey||!config.baseUrl)return {status:'skipped',reason:'Jellyfin notifications are not configured.'};
 const path=jellyfinFolder(job,{root,mediaRoot:config.mediaRoot||'/media/movies'});
 const response=await fetcher(new URL('Library/Media/Updated',config.baseUrl),{method:'POST',signal:AbortSignal.timeout(20000),
  headers:{'Content-Type':'application/json',Authorization:`MediaBrowser Client="Frame", Device="Frame downloads", DeviceId="frame-downloads", Version="1.0", Token="${config.apiKey}"`},
  body:JSON.stringify({Updates:[{Path:path,UpdateType:'Created'}]})});
 if(!response.ok)throw new Error(`Jellyfin did not accept the new folder (HTTP ${response.status}).`);
 return {status:'notified',path};
}
