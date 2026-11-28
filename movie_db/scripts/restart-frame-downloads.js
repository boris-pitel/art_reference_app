// One-use, user-run helper for the currently verified Frame instance.
// Refuse to stop another process if the original server has changed.
import {execFileSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const root=fileURLToPath(new URL('..',import.meta.url));
const command="$c=Get-NetTCPConnection -LocalPort 4318 -State Listen -ErrorAction SilentlyContinue; if($c){$p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$c.OwningProcess); [pscustomobject]@{id=$p.ProcessId;command=$p.CommandLine}|ConvertTo-Json -Compress}";
const raw=execFileSync('powershell.exe',['-NoProfile','-Command',command],{encoding:'utf8',windowsHide:true}).trim();
if(raw){const current=JSON.parse(raw);
 if(current.id!==37132||!/^"[^"\r\n]*node\.exe" server\.js$/.test(current.command||''))throw new Error('Frame has changed since this helper was prepared. Nothing was stopped.');
 const response=await fetch('http://127.0.0.1:4318/api/downloads',{signal:AbortSignal.timeout(10000)}),state=await response.json();
 if(!response.ok||typeof state.configured!=='boolean'||!Array.isArray(state.jobs))throw new Error('The existing server was not recognized as Frame. Nothing was stopped.');
 if(state.jobs.some(job=>['moving','registering','indexing','cleanup'].includes(job.stage)))throw new Error('An import is active. Let it finish before restarting. Nothing was stopped.');
 process.kill(current.id);await delay(1500);
}
console.log('Starting Frame with the completed Downloads update. Keep this window open.');
const server=spawn(process.execPath,['server.js'],{cwd:root,stdio:'inherit',windowsHide:true});
server.on('error',error=>{console.error(error.message);process.exitCode=1;});
server.on('exit',code=>{process.exitCode=code||0;});
