import {win32} from 'node:path';
import {realpath,stat} from 'node:fs/promises';
import {synologyPath,synologyRoot} from './synology.js';

export function vlcFileId(uri){
 const match=/^frame-vlc:\/\/play\/([1-9]\d{0,14})\/?$/i.exec(uri||'');
 if(!match||match[0]!==uri||!Number.isSafeInteger(Number(match[1])))throw new Error('Invalid Kino Lantern playback link.');
 return Number(match[1]);
}
export async function vlcTarget(db,id,{root=synologyRoot,canonical=realpath,inspect=stat}={}){
 const row=db.prepare('SELECT relative_path FROM synology_files WHERE id=?').get(id);
 if(!row)throw new Error('This Synology copy is no longer registered in Kino Lantern.');
 const file=synologyPath(row.relative_path,root),[base,target]=await Promise.all([canonical(root),canonical(file.path)]);
 const relative=win32.relative(base,target);
 if(!relative||relative==='..'||relative.startsWith('..\\')||win32.isAbsolute(relative))throw new Error('Playback must stay inside the Synology movies folder.');
 const info=await inspect(target);if(!info.isFile()||info.size<=0)throw new Error('The Synology video is unavailable.');
 return /\\VIDEO_TS\\VIDEO_TS\.IFO$/i.test(target)?'dvd://'+win32.dirname(win32.dirname(target)):target;
}
