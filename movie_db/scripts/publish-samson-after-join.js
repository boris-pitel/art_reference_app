import {readFile,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execute=promisify(execFile);for(;;){const state=JSON.parse(await readFile('output/samson-join-status.json','utf8'));if(state.state==='verified-awaiting-library-switch')break;if(state.state==='failed')throw Error('Samson join needs review.');await new Promise(r=>setTimeout(r,5000));}
const result=await execute(process.execPath,['scripts/publish-verified-dvd-mkv.js','28'],{windowsHide:true,timeout:3600000,maxBuffer:2*1024*1024});console.log(result.stdout);await writeFile('output/samson-publish-workflow.json',JSON.stringify({state:'live-verified-awaiting-final-cleanup',at:new Date().toISOString()}));
