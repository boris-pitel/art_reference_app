import {readFile,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve} from 'node:path';
const execute=promisify(execFile),report=JSON.parse(await readFile('output/remaining-mkv-conversion-status.json','utf8')),film=report.films.find(f=>f.id===28),state=JSON.parse(await readFile('output/mkv-publish-28.json','utf8')),parts=film.partOutputs;
const hashes=async(file,time)=>{const {stdout}=await execute(resolve('data/tools/dvd-probe/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'),['-v','error','-ss',String(time),'-i',file,'-map','0:v:0','-frames:v','30','-f','framemd5','-'],{windowsHide:true,timeout:60000,maxBuffer:1024*1024});return stdout.split(/\r?\n/).filter(l=>l&&!l.startsWith('#')).map(l=>l.split(',').at(-1).trim());};
const [original,joined]=await Promise.all([hashes(parts[1].file,90),hashes(state.destination,parts[0].duration+90)]),common=original.filter(h=>joined.includes(h)).length;
await writeFile('output/samson-joined-pixel-check.json',JSON.stringify({frames:original.length,matchingDecodedFrames:common,checkedSecondPartAt:90,passed:common>=25}));if(common<25)throw Error('Second-part decoded frames differ; review append warning.');console.log('Samson second-part video matches the source: '+common+'/30 decoded frames.');
