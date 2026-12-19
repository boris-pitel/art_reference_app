// Registers finished Internet Archive downloads (data/internet-archive/batch-N.json; results in attached-N.json) with their existing
// catalogue entries on the live Mac server, through its loopback-only owner endpoint.
// Usage: node scripts/attach-internet-archive.mjs <batch>
import fs from 'node:fs';import {spawnSync} from 'node:child_process';
const batch=Number(process.argv[2]),statePath=new URL(`../data/internet-archive/batch-${batch}.json`,import.meta.url);
const state=JSON.parse(fs.readFileSync(statePath,'utf8')),attachedPath=new URL(`../data/internet-archive/attached-${batch}.json`,import.meta.url);
const attached=fs.existsSync(attachedPath)?JSON.parse(fs.readFileSync(attachedPath,'utf8')):{};
const key=new URL('../data/mac-trial/ssh/frame-mac',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
const mark=(movieId,fileId)=>{const r=spawnSync('ssh',['-i',key,'-o','BatchMode=yes','dpitel@192.168.1.62',`curl -s -m 30 -X PUT -H "Content-Type: application/json" --data-binary @- http://127.0.0.1:4318/api/movies/${Number(movieId)}/synology/${Number(fileId)}`],{input:'{"publicDomain":true}',encoding:'utf8'});try{return JSON.parse(r.stdout).files?.find(f=>f.id===fileId);}catch{return null;}};
let ok=0,failed=0;
for(const [movieId,s] of Object.entries(state)){
  if(s.status!=='done'||attached[movieId]?.publicDomain)continue;
  const r=spawnSync('ssh',['-i',key,'-o','BatchMode=yes','dpitel@192.168.1.62',`curl -s -m 30 -X POST -H "Content-Type: application/json" --data-binary @- http://127.0.0.1:4318/api/movies/${Number(movieId)}/synology`],{input:JSON.stringify({relativePath:s.relativePath}),encoding:'utf8'});
  let j;try{j=JSON.parse(r.stdout);}catch{j={error:(r.stdout||r.stderr||'no response').slice(0,200)};}
  let f=j.files?.find(f=>f.relativePath===s.relativePath);
  // These films are in the US public domain, so every member may watch them.
  if(f&&!f.publicDomain)f=mark(movieId,f.id)??f;
  if(f){attached[movieId]={fileId:f.id,relativePath:s.relativePath,publicDomain:!!f.publicDomain};ok++;if(!f.publicDomain)console.log('NOT MARKED',movieId);}else{attached[movieId]={error:j.error||'not attached'};failed++;console.log('FAILED',movieId,s.relativePath,attached[movieId].error);}
  fs.writeFileSync(attachedPath,JSON.stringify(attached,null,1));
}
console.log('attached',ok,'failed',failed);
