import {readFile,writeFile,readdir} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {win32,resolve} from 'node:path';
const execute=promisify(execFile),statusPath='output/mkv-pilot-status.json',config=JSON.parse(await readFile('data/playback.json','utf8'));
let status;for(;;){status=JSON.parse(await readFile(statusPath,'utf8'));if(status.state!=='converting')break;await new Promise(r=>setTimeout(r,5000));}
if(status.state!=='awaiting-verification')throw Error('Pilot did not finish conversion successfully.');
try{
 const files=(await readdir(status.stage)).filter(n=>/\.mkv$/i.test(n));if(files.length!==1)throw Error('Unexpected MKV output count.');const file=win32.join(status.stage,files[0]);
 const {stdout}=await execute(config.dvdPreparation.probePath,['-v','error','-show_format','-show_streams','-of','json',file],{windowsHide:true,timeout:60000,maxBuffer:4*1024*1024}),info=JSON.parse(stdout),streams=info.streams;
 if(Math.abs(Number(info.format.duration)-5503)>10)throw Error('Pilot duration does not match the selected DVD title.');
 if(!streams.some(s=>s.codec_type==='video')||!streams.some(s=>s.codec_type==='audio'&&s.tags?.language==='ita')||!streams.some(s=>s.codec_type==='subtitle'&&s.tags?.language==='eng'))throw Error('Original audio or English subtitles are missing.');
 await writeFile(statusPath,JSON.stringify({...status,state:'checking-full-playback',file}));
 const ffmpeg=resolve('data/tools/dvd-probe/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe');
 await execute(ffmpeg,['-v','error','-xerror','-threads','2','-i',file,'-map','0:v:0','-map','0:a:m:language:ita','-f','null','-'],{windowsHide:true,timeout:3600000,maxBuffer:4*1024*1024});
 await writeFile(statusPath,JSON.stringify({...status,state:'verified-awaiting-library-switch',file,duration:Number(info.format.duration),tracks:streams.map(s=>({index:s.index,type:s.codec_type,codec:s.codec_name,language:s.tags?.language})),verifiedAt:new Date().toISOString()}));console.log('Pilot passed duration, language and complete audio/video decoding checks. Original DVD remains intact.');
}catch(error){await writeFile(statusPath,JSON.stringify({...status,state:'verification-failed',reason:String(error.message).slice(0,500)}));process.exitCode=1;}
