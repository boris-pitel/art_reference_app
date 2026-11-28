import {readFile,writeFile,mkdir,stat,realpath} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {DatabaseSync} from 'node:sqlite';
import {win32,resolve} from 'node:path';
import {synologyPath} from '../core/synology.js';
const pause=ms=>new Promise(r=>setTimeout(r,ms)),execute=promisify(execFile),config=JSON.parse(await readFile('data/playback.json','utf8')),base=String.raw`\\192.168.1.14\family share\_FrameMkvWork`,report={state:'waiting-for-pilot',films:[]},statusFile='output/remaining-mkv-conversion-status.json';
const save=()=>writeFile(statusFile,JSON.stringify({...report,updatedAt:new Date().toISOString()},null,2));await save();
for(;;){const pilot=JSON.parse(await readFile('output/clowns-publish-status.json','utf8'));if(pilot.state==='live-verified')break;if(pilot.state==='failed')throw Error('Pilot failed; queue stopped.');await pause(5000);}
let films;for(;;){films=JSON.parse(await readFile('output/remaining-mkv-titles.json','utf8'));if(films.length===8&&films.every(f=>f.error||f.titles.length))break;await pause(5000);}
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true});report.state='converting';await save();
const seconds=value=>String(value).split(':').reduce((n,v)=>n*60+Number(v),0);
for(const film of films){const entry={id:film.id,title:film.title,state:'inspecting',outputs:[]};report.films.push(entry);await save();try{
 if(film.error)throw Error('DVD title inspection failed.');
 const row=db.prepare('select relative_path from synology_files where id=?').get(film.id),sorted=[...film.titles].sort((a,b)=>seconds(b.attributes[9])-seconds(a.attributes[9]));
 // Samson is kept as two separately labelled parts until their order and join are reviewed.
 const chosen=film.title==='Samson'?film.titles:sorted.length===1||seconds(sorted[1].attributes[9])<seconds(sorted[0].attributes[9])*.8?[sorted[0]]:[];
 if(!chosen.length)throw Error('Main title remains ambiguous.');
 const folder=win32.join(base,film.id+'-'+film.title.replace(/[<>:"/\\|?*]/g,'_'));await mkdir(folder,{recursive:true});const canonical=await realpath(folder),canonicalBase=await realpath(base),relative=win32.relative(canonicalBase,canonical);if(!relative||relative.startsWith('..')||win32.isAbsolute(relative))throw Error('Staging containment check failed.');
 for(const title of chosen){const filename=title.attributes[27];if(win32.basename(filename)!==filename||!filename.endsWith('.mkv'))throw Error('Invalid output filename.');const file=win32.join(folder,filename);try{await stat(file);throw Error('Output already exists; inspect before retry.');}catch(e){if(e.code!=='ENOENT')throw e;}
 entry.state='converting';entry.currentTitle=title.index;await save();const log=createWriteStream('output/mkv-conversion-'+film.id+'-'+title.index+'.log');
 await new Promise((accept,reject)=>{const child=spawn(resolve('data/tools/mkv/makemkv/makemkvcon64.exe'),['--robot','--noscan','--progress=-stdout','--profile='+resolve('data/tools/mkv/all-tracks.mmcp.xml'),'mkv','file:'+synologyPath(row.relative_path).path,String(title.index),folder],{windowsHide:true});child.stdout.pipe(log);child.stderr.pipe(log,{end:false});child.on('error',reject);child.on('exit',code=>code===0?accept():reject(Error('DVD converter exit '+code)));});
 const {stdout}=await execute(config.dvdPreparation.probePath,['-v','error','-show_format','-show_streams','-of','json',file],{windowsHide:true,timeout:60000,maxBuffer:4*1024*1024}),info=JSON.parse(stdout),duration=Number(info.format.duration);
 if(Math.abs(duration-seconds(title.attributes[9]))>15||!info.streams.some(s=>s.codec_type==='video')||!info.streams.some(s=>s.codec_type==='audio'))throw Error('Duration or audio/video verification failed.');
 const tracks=info.streams.map(s=>({index:s.index,type:s.codec_type,codec:s.codec_name,language:s.tags?.language}));entry.outputs.push({file,duration,tracks,dvdTitle:title.index});entry.state='checking-full-playback';await save();
 await execute(resolve('data/tools/dvd-probe/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'),['-v','error','-xerror','-threads','2','-i',file,'-map','0:v:0','-map','0:a:0','-f','null','-'],{windowsHide:true,timeout:3600000,maxBuffer:4*1024*1024});
 }
 entry.state=film.title==='Samson'?'parts-awaiting-join-review':entry.outputs.every(o=>o.tracks.some(t=>t.type==='subtitle'&&t.language==='eng'))?'verified-awaiting-library-switch':'verified-needs-english-subtitles';console.log(film.title+': '+entry.state);
 }catch(error){entry.state='needs-review';entry.reason=String(error.message).slice(0,300);console.log(film.title+': needs review');}await save();}
db.close();report.state='conversion-pass-complete';await save();
