import {readFileSync,writeFileSync} from 'node:fs';
import {open,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,win32,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {synologyPath} from '../core/synology.js';
const execute=promisify(execFile),config=JSON.parse(readFileSync('data/playback.json','utf8')),report=JSON.parse(readFileSync('output/flagged-dvd-review.json','utf8')),db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),out=[];
for(const film of report.films){const row=db.prepare('select relative_path from synology_files where id=?').get(film.id),folder=win32.dirname(synologyPath(row.relative_path).path);for(const set of film.sets)for(const part of set.parts.filter(p=>p.seconds>10000)){
 const directory=await mkdtemp(join(tmpdir(),'frame-dvd-pts-'));try{const handle=await open(win32.join(folder,part.name),'r'),size=(await handle.stat()).size,results=[];try{for(const position of [0,Math.max(0,size-4*1024*1024)]){const data=Buffer.alloc(Math.min(size,4*1024*1024)),{bytesRead}=await handle.read(data,0,data.length,position),file=join(directory,'chunk.vob');await writeFile(file,data.subarray(0,bytesRead));const {stdout}=await execute(config.dvdPreparation.probePath,['-v','quiet','-select_streams','v:0','-show_entries','packet=pts_time,duration_time','-of','json',file],{windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});const values=JSON.parse(stdout).packets.filter(p=>Number.isFinite(Number(p.pts_time)));results.push({min:Math.min(...values.map(p=>Number(p.pts_time))),max:Math.max(...values.map(p=>Number(p.pts_time)+Number(p.duration_time||0)))});}}finally{await handle.close();}out.push({id:film.id,title:film.title,part:part.name,reported:part.seconds,chunks:results,seconds:results[1].max-results[0].min});console.log(film.title+' '+part.name+': '+out.at(-1).seconds+' seconds');writeFileSync('output/dvd-timestamp-review.json',JSON.stringify(out,null,2));}finally{if(resolve(directory).startsWith(resolve(tmpdir())))await rm(directory,{recursive:true,force:true});}}}db.close();
