import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile);
export async function collect(){
 for(const name of ['collect.ps1','enrich.ps1']){
  const result=await run('pwsh',['-NoProfile','-File',fileURLToPath(new URL(name,import.meta.url))],{windowsHide:true,maxBuffer:8*1024*1024});
  if(result.stdout)process.stdout.write(result.stdout);
 }
}
