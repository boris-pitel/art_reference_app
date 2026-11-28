// Run under Task Scheduler at system startup. No inbound home/router ports.
import {spawn} from 'node:child_process';
import {readFileSync,appendFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const config=JSON.parse(readFileSync(resolve(root,'data/gateway/connection.json')));
const log=message=>appendFileSync(resolve(root,'output/gateway-supervisor.log'),new Date().toISOString()+' '+message+'\n');
let stopping=false;const children=new Set();
function run(name,command,args){
 if(stopping)return;
 const child=spawn(command,args,{cwd:root,windowsHide:true,stdio:['ignore','ignore','pipe']});children.add(child);
 child.stderr.on('data',data=>{const text=String(data);if(name==='private connection'){
  if(/bad permissions|UNPROTECTED PRIVATE KEY|Bad owner/i.test(text))log('Private connection: key file permissions rejected');
  else if(/Permission denied/.test(text))log('Private connection: key authentication rejected');
  else if(/Host key verification/.test(text))log('Private connection: host key verification rejected');
  else if(/remote port forwarding failed/.test(text))log('Private connection: remote listener already in use');
 }}); // Never log raw stderr: player errors can contain private URLs.
 log(name+' started PID '+child.pid);
 child.on('error',()=>log(name+' could not start'));
 child.on('exit',code=>{children.delete(child);log(name+' exited '+code);if(!stopping)setTimeout(()=>run(name,command,args),5000);});
}
run('playback',process.execPath,['playback/service.js']);
run('private connection','C:/Windows/System32/OpenSSH/ssh.exe',[
 '-NT','-i',resolve(root,'data/gateway/'+(config.keyFile||'tunnel-v2')),'-o','UserKnownHostsFile='+resolve(root,'data/gateway/known_hosts'),
 '-o','StrictHostKeyChecking=yes','-o','ExitOnForwardFailure=yes','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3',
 '-o','ConnectTimeout=15','-o','BatchMode=yes',
 '-R','127.0.0.1:14318:127.0.0.1:4318','-R','127.0.0.1:14319:127.0.0.1:4319',`frametunnel@${config.host}`]);
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopping=true;for(const child of children)child.kill();setTimeout(()=>process.exit(),1000);});
