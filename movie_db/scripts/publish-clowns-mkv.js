import {readFile,writeFile,stat,realpath} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {win32,resolve} from 'node:path';
import {synologyPath} from '../core/synology.js';
const status=JSON.parse(await readFile('output/mkv-pilot-status.json','utf8'));
if(status.state!=='verified-awaiting-library-switch')throw Error('Pilot has not passed verification.');
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),row=db.prepare('select * from synology_files where id=17').get();db.close();
if(!/\\VIDEO_TS\\VIDEO_TS\.IFO$/i.test(row.relative_path))throw Error('Registered DVD changed.');
const folder=win32.dirname(win32.dirname(synologyPath(row.relative_path).path)),destination=win32.join(folder,'The Clowns (1970).mkv');
try{await stat(destination);throw Error('Destination exists; inspect before retry.');}catch(e){if(e.code!=='ENOENT')throw e;}
await realpath(folder);await writeFile('output/clowns-publish-status.json',JSON.stringify({state:'writing-original-audio-first',destination,originalRelative:row.relative_path}));
const child=spawn(resolve('data/tools/dvd-probe/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'),['-hide_banner','-v','error','-n','-i',status.file,'-map','0:0','-map','0:3','-map','0:1','-map','0:2','-map','0:4','-map','0:5','-c','copy','-disposition:a:0','default','-disposition:a:1','0','-disposition:a:2','0','-disposition:s:0','default','-disposition:s:1','0',destination],{windowsHide:true});
child.stderr.on('data',d=>process.stderr.write(d));child.on('exit',async code=>{await writeFile('output/clowns-publish-status.json',JSON.stringify({state:code===0?'awaiting-library-registration':'failed',exitCode:code,destination,originalRelative:row.relative_path}));process.exitCode=code;});
