// Keeps the Windows Frame server (port 4318) running for Downloads. Started hidden at Windows sign-in by
// scripts/start-downloads-server.vbs. It starts Frame when nothing answers on 4318 and restarts it after a crash.
// A server that is running but slow is never stopped, so a film import in progress is not interrupted.
const {spawn}=require('node:child_process');
const {appendFileSync,mkdirSync}=require('node:fs');
const net=require('node:net');
const {resolve}=require('node:path');

const root=resolve(__dirname,'..'),output=resolve(root,'output');
try{mkdirSync(output,{recursive:true});}catch{}
const PORT=4318,CHECK_MS=15000,PUBLIC_ORIGIN='https://movies.painterreference.com';
const log=message=>{try{appendFileSync(resolve(output,'windows-downloads-supervisor.log'),`${new Date().toISOString()} ${message}\n`);}catch{}};
let child=null,failures=0,restartDelay=5000,starting=false;

// Drain child output even if Windows temporarily denies access to a log file.
// No child inherits a file handle that could outlive the supervisor.
function captureLog(stream,filename){
 const path=resolve(output,filename);
 let unavailable=false;
 stream.on('data',chunk=>{
  try{appendFileSync(path,chunk);unavailable=false;}
  catch(error){
   if(!unavailable)log(`Could not write ${filename}: ${error.code||error.message}`);
   unavailable=true;
  }
 });
}

function portOpen(){
 return new Promise(done=>{const socket=net.connect({host:'127.0.0.1',port:PORT});const finish=open=>{socket.destroy();done(open);};
  socket.setTimeout(3000,()=>finish(false));socket.once('connect',()=>finish(true));socket.once('error',()=>finish(false));});
}
async function healthy(){
 try{const response=await fetch(`http://127.0.0.1:${PORT}/downloads`,{signal:AbortSignal.timeout(10000),redirect:'manual'});return response.status<500;}catch{return false;}
}
function start(){
 if(child||starting)return;starting=true;
 child=spawn(process.execPath,['server.js'],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,PUBLIC_ORIGIN}});
 captureLog(child.stdout,'windows-downloads-server.log');
 captureLog(child.stderr,'windows-downloads-server-error.log');
 log(`Frame server started PID ${child.pid}`);starting=false;
 const started=Date.now();
 child.once('error',error=>{log(`Frame server could not start: ${error.message}`);child=null;});
 child.once('exit',code=>{
  log(`Frame server PID ${child?.pid} exited ${code}`);child=null;
  restartDelay=Date.now()-started>120000?5000:Math.min(restartDelay*2,120000);
  setTimeout(check,restartDelay);
 });
}
async function check(){
 if(child)return;
 if(await healthy()){failures=0;return;}
 if(await portOpen()){if(++failures%20===1)log('Port 4318 is in use but Frame is not answering; leaving it running.');return;}
 start();
}

// The completed-download publisher sends imports to the Mac. It holds its own lock, so launching it while it
// already runs is harmless (the new copy exits 73); launching it every minute restarts it if it ever stops.
let publisher=null;
function ensurePublisher(){
 if(publisher)return;
 publisher=spawn(process.execPath,['scripts/publish-windows-downloads.cjs'],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
 captureLog(publisher.stdout,'download-publication.log');
 captureLog(publisher.stderr,'download-publication.log');
 const pid=publisher.pid;
 publisher.once('error',error=>{log(`Download publisher could not start: ${error.message}`);publisher=null;});
 publisher.once('exit',code=>{publisher=null;if(code!==73)log(`Download publisher PID ${pid} exited ${code}`);});
}

// One supervisor per signed-in user: a second copy exits.
const lock=net.createServer().once('error',()=>process.exit(0)).listen('\\\\.\\pipe\\frame-windows-downloads-supervisor',()=>{
 log('Supervisor started');check();setInterval(check,CHECK_MS);ensurePublisher();setInterval(ensurePublisher,60000);
});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{lock.close();process.exit(0);});
