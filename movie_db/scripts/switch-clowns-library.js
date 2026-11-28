import {readFile,writeFile,realpath,rename,stat} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {win32} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {synologyRoot,synologyPath} from '../core/synology.js';
const statusPath='output/clowns-publish-status.json',execute=promisify(execFile),pause=ms=>new Promise(r=>setTimeout(r,ms));let status;
for(;;){status=JSON.parse(await readFile(statusPath,'utf8'));if(status.state!=='writing-original-audio-first')break;await pause(5000);}
if(status.state!=='awaiting-library-registration')throw Error('MKV publishing did not finish successfully.');
const config=JSON.parse(await readFile('data/playback.json','utf8')),jelly=JSON.parse(await readFile('data/jellyfin.json','utf8'));
const get=async(path,method='GET')=>{const response=await fetch(new URL(path,jelly.baseUrl),{method,headers:{Authorization:`MediaBrowser Client="Frame", Device="Frame server", DeviceId="frame-mkv-switch", Version="1.0", Token="${jelly.apiKey}"`},signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('Jellyfin '+response.status);return response.status===204?null:response.json();};
const db=new DatabaseSync('data/movies.sqlite');db.exec('PRAGMA busy_timeout=5000');const row=db.prepare('select * from synology_files where id=17').get();
if(row.relative_path!==status.originalRelative)throw Error('Registered copy changed; no switch performed.');
const expected=win32.join(win32.dirname(win32.dirname(synologyPath(row.relative_path).path)),'The Clowns (1970).mkv');if(status.destination!==expected)throw Error('Destination changed.');
const {stdout}=await execute(config.dvdPreparation.probePath,['-v','error','-show_format','-show_streams','-of','json',expected],{windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});const info=JSON.parse(stdout),audio=info.streams.filter(s=>s.codec_type==='audio'),subs=info.streams.filter(s=>s.codec_type==='subtitle');
if(Math.abs(Number(info.format.duration)-5512.039)>1||audio[0]?.tags?.language!=='ita'||!subs.some(s=>s.tags?.language==='eng'))throw Error('Final audio, duration or subtitle check failed.');
const dvd=win32.dirname(synologyPath(row.relative_path).path),holding=String.raw`\\192.168.1.14\family share\_FrameMkvWork\17-The Clowns\OriginalDVD`;
const [base,actualDvd,actualHoldingParent]=await Promise.all([realpath(synologyRoot),realpath(dvd),realpath(win32.dirname(holding))]);
if(win32.relative(base,actualDvd)!==win32.dirname(row.relative_path)||win32.basename(actualDvd)!=='VIDEO_TS'||actualHoldingParent.toLowerCase()!==win32.dirname(holding).toLowerCase())throw Error('DVD move containment check failed.');
await writeFile('output/clowns-dvd-before-switch.json',JSON.stringify(row));await rename(actualDvd,holding);
const relative=win32.relative(synologyRoot,expected),bytes=(await stat(expected)).size;
db.prepare('update synology_files set relative_path=?,bytes=?,checked_at=?,note=? where id=17 and relative_path=?').run(relative,bytes,new Date().toISOString(),'MKV: original Italian audio; English and Russian subtitles',row.relative_path);db.close();
await writeFile(statusPath,JSON.stringify({...status,state:'scanning-library',holding,relative}));
await get('Library/Refresh','POST');let found;
for(let n=0;n<60;n++){await pause(5000);const page=await get(`Items?userId=${config.userId}&Recursive=true&IncludeItemTypes=Movie&Fields=Path,MediaSources&Limit=1000`),target=(jelly.mediaRoot+'/'+relative.replaceAll('\\','/')).toLowerCase();found=page.Items.find(item=>[item.Path,...(item.MediaSources||[]).map(s=>s.Path)].some(p=>String(p).toLowerCase()===target));if(found)break;}
if(!found)throw Error('Jellyfin has not discovered the MKV yet. Original DVD is held outside the watched library.');
await writeFile(statusPath,JSON.stringify({...status,state:'ready-for-frame-playback-test',holding,relative,jellyfinId:found.Id,updatedAt:new Date().toISOString()}));console.log('MKV registered in Frame and discovered by Jellyfin. Original DVD temporarily held for final playback check.');
