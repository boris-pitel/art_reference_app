import {readFile,writeFile,rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
const report=JSON.parse(await readFile('output/remaining-mkv-conversion-status.json','utf8')),film=report.films.find(f=>f.id===28),temporary=resolve('output/samson-header-probe-'+randomUUID()+'.mkv'),child=spawn(resolve('data/tools/mkv/mkvtoolnix/mkvtoolnix/mkvmerge.exe'),['-o',temporary,film.outputs[0].file,'+',film.outputs[1].file],{windowsHide:true});let text='';child.stdout.on('data',data=>{text+=data;if(text.includes('Warning:'))child.kill();});child.stderr.on('data',data=>text+=data);const timer=setTimeout(()=>child.kill(),10000);await new Promise((r,j)=>{child.on('error',j);child.on('exit',r);});clearTimeout(timer);await writeFile('output/samson-append-warning.log',text);console.log(text.split(/\r?\n/).filter(l=>/Warning|Error/i.test(l)).join('\n'));await rm(temporary,{force:true});
