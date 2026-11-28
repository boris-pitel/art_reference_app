import {readFile,writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
const report=JSON.parse(await readFile('output/remaining-mkv-conversion-status.json','utf8')),results=[];
for(const id of [48,55]){const film=report.films.find(f=>f.id===id),output=film.outputs[0];if(!output)throw Error('No converted copy to inspect.');const result={id,title:film.title,state:'diagnosing',errors:[],errorCount:0,decodedSeconds:0};results.push(result);await writeFile('output/dvd-source-error-diagnosis.json',JSON.stringify(results,null,2));
const log=createWriteStream('output/dvd-source-errors-'+id+'.log'),child=spawn(resolve('data/tools/dvd-probe/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'),['-v','error','-threads','2','-i',output.file,'-map','0:v:0','-map','0:a:0','-progress','pipe:1','-stats_period','1','-f','null','-'],{windowsHide:true});let pending='';
child.stdout.on('data',data=>{pending+=data;let index;while((index=pending.indexOf('\n'))>=0){const line=pending.slice(0,index).trim();pending=pending.slice(index+1);if(line.startsWith('out_time_us='))result.decodedSeconds=Number(line.slice(12))/1e6;if(line.startsWith('frame='))result.frames=Number(line.slice(6));}});
child.stderr.on('data',data=>{log.write(data);for(const line of String(data).split(/\r?\n/).filter(Boolean)){result.errorCount++;if(result.errors.length<300)result.errors.push({nearSeconds:result.decodedSeconds,message:line});}});
const code=await new Promise((accept,reject)=>{child.on('error',reject);child.on('exit',accept);});log.end();result.exitCode=code;result.expectedSeconds=output.duration;result.state='source-damage-confirmed';result.completedAt=new Date().toISOString();await writeFile('output/dvd-source-error-diagnosis.json',JSON.stringify(results,null,2));console.log(film.title+': decoded '+result.decodedSeconds+' seconds; '+result.errorCount+' decoder warnings/errors');}
