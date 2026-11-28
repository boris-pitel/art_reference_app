import {mkdir,writeFile,stat} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {execFileSync,spawn} from 'node:child_process';
import {resolve,win32} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {synologyPath} from '../core/synology.js';
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),row=db.prepare('select f.relative_path,m.title from synology_files f join movies m on m.id=f.movie_id where f.id=17').get();db.close();
const stage=String.raw`\\192.168.1.14\family share\_FrameMkvWork\17-The Clowns`,profile=resolve('data/tools/mkv/all-tracks.mmcp.xml');
await mkdir(stage,{recursive:true});try{await stat(win32.join(stage,'B1_t00.mkv'));throw Error('Pilot output already exists; inspect before retry.');}catch(e){if(e.code!=='ENOENT')throw e;}
let xml=execFileSync('C:/Windows/System32/tar.exe',['-xOf','data/tools/mkv/makemkv/appdata.tar','default.mmcp.xml'],{encoding:'utf8',windowsHide:true});xml=xml.replaceAll('defaultSelection="$app_DefaultSelectionString"','defaultSelection="+sel:all"');await writeFile(profile,xml);
await writeFile('output/mkv-pilot-status.json',JSON.stringify({state:'converting',title:row.title,startedAt:new Date().toISOString(),stage}));
const child=spawn(resolve('data/tools/mkv/makemkv/makemkvcon64.exe'),['--robot','--noscan','--progress=-stdout','--profile='+profile,'mkv','file:'+synologyPath(row.relative_path).path,'0',stage],{windowsHide:true});
const log=createWriteStream('output/mkv-pilot-conversion.log');child.stdout.on('data',data=>{log.write(data);const lines=String(data).split(/\r?\n/).filter(x=>x.startsWith('MSG:'));for(const line of lines)console.log(line);});child.stderr.pipe(process.stderr);child.on('exit',async code=>{log.end();await writeFile('output/mkv-pilot-status.json',JSON.stringify({state:code===0?'awaiting-verification':'failed',exitCode:code,title:row.title,stage,updatedAt:new Date().toISOString()}));process.exitCode=code;});
