import {spawn} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {superviseImport} from './import-recovery.js';

const root=fileURLToPath(new URL('..',import.meta.url));
const folder=resolve(root,'data/subtitles/opensubtitles');
const statusPath=resolve(folder,'catalogue-import-status.json');
const supervisorPath=resolve(folder,'catalogue-import-supervisor-status.json');
let stopping=false,child;
function stop(){
 stopping=true;
 // IPC allows a graceful stop on Windows as well as Linux. The worker finishes
 // its current film and publishes its staged tracks before exiting.
 if(child?.connected)child.send({type:'stop-import'},()=>{});
}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
async function readStatus(){
 try{return JSON.parse(await readFile(statusPath,'utf8'));}
 catch(error){if(error.code==='ENOENT'||error instanceof SyntaxError)return null;throw error;}
}
async function writeStatus(status){
 const value={pid:process.pid,updatedAt:new Date().toISOString(),...status};
 await writeFile(supervisorPath+'.tmp',JSON.stringify(value,null,2));
 await rename(supervisorPath+'.tmp',supervisorPath);
 console.log(JSON.stringify(value));
}
async function wait(ms){
 const end=Date.now()+ms;
 while(!stopping&&Date.now()<end)await delay(Math.min(1000,end-Date.now()));
}
function run(){
 return new Promise((resolveRun,reject)=>{
  child=spawn(process.execPath,[resolve(root,'subtitles/import-catalogue.js')],{cwd:root,windowsHide:true,stdio:['inherit','inherit','inherit','ipc']});
  const current=child;
  current.once('spawn',()=>{if(stopping)stop();});
  current.once('error',reject);
  current.once('exit',(code,signal)=>{child=null;resolveRun({pid:current.pid,code,signal});});
 });
}
// A second supervisor must not repeatedly spawn workers against the same files.
const lock=new DatabaseSync(resolve(folder,'catalogue-import-supervisor-lock.sqlite'));
try{
 lock.exec('BEGIN IMMEDIATE');
 const state=await superviseImport({run,readStatus,writeStatus,wait,stopping:()=>stopping});
 if(state==='action-required')process.exitCode=1;
}catch(error){
 console.error(error.errcode===5?'A subtitle import supervisor is already running.':error.message);
 process.exitCode=1;
}finally{lock.close();}
