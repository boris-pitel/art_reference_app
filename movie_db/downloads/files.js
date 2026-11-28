import {win32} from 'node:path';
import {stat,realpath,lstat,mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {synologyRoot} from '../core/synology.js';
export const incomingRoot=win32.join(synologyRoot,'_Incoming');
export const inside=(root,path)=>{const rel=win32.relative(root,path);return rel!==''&&rel!=='..'&&!rel.startsWith('..\\')&&!win32.isAbsolute(rel);};
export function relativeFile(value){if(typeof value!=='string'||!value||win32.isAbsolute(value)||/[\x00-\x1f<>:"|?*]/.test(value)||value.split(/[\\/]/).some(p=>!p||p==='.'||p==='..'||/[. ]$/.test(p)))throw new Error('Unsafe torrent filename.');return value.replaceAll('/','\\');}
export function canonicalDownloadPath(value,{root=synologyRoot}={}){
 if(typeof value!=='string')throw new Error('This BitTorrent version did not provide a download location.');
 const mapped=String.raw`M:\movies`;
 const full=value.toLowerCase()===mapped.toLowerCase()?root:inside(mapped,value)?win32.join(root,win32.relative(mapped,value)):value;
 if(!win32.isAbsolute(full))throw new Error('BitTorrent download location is not absolute.');return win32.normalize(full).replace(/\\+$/,'');
}
export const videoFile=name=>/\.(?:mkv|mp4|avi|mov|m4v|webm|mpg|mpeg|ts|m2ts)$/i.test(name)||/(?:^|[\\/])VIDEO_TS\.IFO$/i.test(name);
export function safeFolder(value){const text=String(value).normalize('NFC').replace(/[\x00-\x1f<>:"/\\|?*]/g,' ').replace(/\s+/g,' ').replace(/[. ]+$/,'').trim().slice(0,140);if(!text||/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(text))throw new Error('Movie metadata cannot form a safe folder name.');return text;}
export async function locateFiles(torrent,files,{root=synologyRoot,incoming=incomingRoot}={}){
 const directory=canonicalDownloadPath(torrent.directory,{root});if(directory.toLowerCase()!==incoming.toLowerCase()&&!inside(incoming,directory))return null;
 const selected=files.filter(f=>f.priority>0);if(!selected.length||selected.some(f=>f.downloaded!==f.size))throw new Error('Selected torrent files have not finished downloading.');
 const base=await realpath(incoming),library=await realpath(root),result=[];if(!inside(library,base))throw new Error('_Incoming resolves outside the movie library.');
 for(const file of selected){const name=relativeFile(file.name);if(/\.(?:exe|com|bat|cmd|ps1|msi|scr|lnk)$/i.test(name))throw new Error('This download contains a program; manual review outside the importer is required.');
  const candidate=selected.length===1&&win32.basename(directory).toLowerCase()===win32.basename(name).toLowerCase()?directory:win32.join(directory,name);
  const actual=await realpath(candidate);if(!inside(base,actual))throw new Error('Torrent file resolves outside _Incoming.');
  const info=await stat(actual);if(!info.isFile()||info.size!==file.size)throw new Error('Downloaded file size does not match BitTorrent.');
  result.push({...file,source:actual,relative:win32.relative(base,actual)});
 }
 return result;
}
export async function moveFiles(job,metadata,checkpoint,{root=synologyRoot,incoming=incomingRoot}={}){
 const base=await realpath(root),from=await realpath(incoming);
 if(!job.destination){const director=safeFolder(metadata.director),title=safeFolder(`${metadata.title} (${metadata.year})`);const parent=win32.join(base,director);
  if(!inside(base,parent))throw new Error('Invalid director destination.');await mkdir(parent,{recursive:true});if(!inside(base,await realpath(parent)))throw new Error('Director folder resolves outside the library.');
  let target=win32.join(parent,title);try{await lstat(target);target=win32.join(parent,title+' ['+job.hash.slice(0,8)+']');}catch(error){if(error.code!=='ENOENT')throw error;}
  // A private reservation prevents overwriting another edition or interrupted job.
  try{await mkdir(target);await writeFile(win32.join(target,'.frame-import.json'),JSON.stringify({hash:job.hash}),{flag:'wx'});}catch(error){if(error.code!=='EEXIST'||JSON.parse(await readFile(win32.join(target,'.frame-import.json'),'utf8')).hash!==job.hash)throw error;}
  job.destination=target;await checkpoint(job);
 }
 const target=await realpath(job.destination);if(!inside(base,target)||inside(from,target)||JSON.parse(await readFile(win32.join(target,'.frame-import.json'),'utf8')).hash!==job.hash)throw new Error('Destination reservation does not belong to this import.');
 const main=job.files.find(f=>f.index===job.mainFile),mainName=relativeFile(main.name),dvdFolder=win32.dirname(mainName);
 const flatDvd=win32.basename(mainName).toUpperCase()==='VIDEO_TS.IFO'&&win32.basename(dvdFolder).toUpperCase()!=='VIDEO_TS';
 for(const file of job.files){
  const name=relativeFile(file.name);
  // Some DVD releases omit VIDEO_TS. Restore the standard directory while
  // retaining every title set, menu, backup, and sidecar, with journaled moves.
  const organized=flatDvd&&win32.dirname(name).toLowerCase()===dvdFolder.toLowerCase()&&/^(?:VIDEO_TS|VTS_\d{2}_\d+)\.(?:IFO|BUP|VOB)$/i.test(win32.basename(name))?win32.join(dvdFolder,'VIDEO_TS',win32.basename(name)):name;
  const dest=win32.join(target,organized);if(!inside(target,dest))throw new Error('Invalid destination filename.');
  await mkdir(win32.dirname(dest),{recursive:true});if(!inside(base,await realpath(win32.dirname(dest))))throw new Error('Destination resolves outside the library.');
  let sourceExists=true,destinationExists=true;try{await lstat(file.source);}catch(e){if(e.code==='ENOENT')sourceExists=false;else throw e;}try{await lstat(dest);}catch(e){if(e.code==='ENOENT')destinationExists=false;else throw e;}
  if(sourceExists){const actual=await realpath(file.source);if(!inside(from,actual)||!inside(base,actual))throw new Error('Source no longer resolves inside _Incoming.');if(destinationExists)throw new Error('Destination collision; no files were overwritten.');await rename(actual,dest);}
  else if(!destinationExists)throw new Error('Import file is missing from both locations.');
  const actual=await realpath(dest),info=await stat(actual);if(!inside(target,actual)||!info.isFile()||info.size!==file.size)throw new Error('Moved file failed verification.');
  file.destination=actual;file.moved=true;await checkpoint(job);
 }
 return job.files.find(f=>f.index===job.mainFile).destination;
}
