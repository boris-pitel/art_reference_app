import {readFile,writeFile,stat} from 'node:fs/promises';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {win32,resolve} from 'node:path';
const execute=promisify(execFile),report=JSON.parse(await readFile('output/remaining-mkv-conversion-status.json','utf8')),film=report.films.find(f=>f.id===28);if(film.state!=='parts-awaiting-join-review'||film.outputs.length!==2)throw Error('Samson parts are not verified.');
for(const [i,part] of film.outputs.entries()){const second=i===0?part.duration-8:8;await execute(resolve('data/tools/dvd-probe/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'),['-v','error','-ss',String(second),'-i',part.file,'-frames:v','1','-update','1','-y','output/samson-boundary-'+i+'.jpg'],{windowsHide:true,timeout:60000,maxBuffer:1024*1024});}
console.log('Samson boundary preview frames extracted.');
