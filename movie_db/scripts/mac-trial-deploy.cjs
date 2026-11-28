const fs=require('node:fs/promises');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {DatabaseSync,backup}=require('node:sqlite');
const stage=path.resolve('data/mac-trial/package'),remote='/Users/dpitel/FrameTrial-20261124';
const key=path.resolve('data/mac-trial/ssh/frame-mac'),target='dpitel@192.168.1.62';
const status={running:true,startedAt:new Date().toISOString(),stage:'starting',remote};
async function save(stageName){status.stage=stageName;status.updatedAt=new Date().toISOString();await fs.writeFile('data/mac-trial/status.json',JSON.stringify(status,null,2));console.log(stageName);}
function run(cmd,args,input){return new Promise((resolve,reject)=>{const child=spawn(cmd,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});let out='',err='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);child.on('error',reject);child.on('exit',code=>code===0?resolve(out):reject(Error(cmd+' failed '+code+': '+err.slice(-3000))));child.stdin.end(input);});}
const ssh=script=>run('ssh',['-i',key,'-o','BatchMode=yes','-o','ConnectTimeout=15',target,'sh','-s'],script);
const scp=(local,destination)=>run('scp',['-i',key,'-o','BatchMode=yes',local,target+':'+destination]);
(async()=>{
 try{
 await fs.mkdir(path.join(stage,'data'),{recursive:true});await save('installing-private-node-runtime');
 await ssh(`set -eu
 test ! -e '${remote}'
 mkdir -p '${remote}/runtime' '${remote}/app/data'
 cd '${remote}/runtime'
 curl -fsSLO https://nodejs.org/dist/v22.23.2/node-v22.23.2-darwin-x64.tar.gz
 curl -fsSLO https://nodejs.org/dist/v22.23.2/SHASUMS256.txt
 grep ' node-v22.23.2-darwin-x64.tar.gz$' SHASUMS256.txt | shasum -a 256 -c -
 tar -xzf node-v22.23.2-darwin-x64.tar.gz
 ./node-v22.23.2-darwin-x64/bin/node --version
 `);
 await save('packing-application-and-local-models');
 await run('tar',['-cf',path.join(stage,'application.tar'),'package.json','package-lock.json','server.js','core','public','isearch','enrichment','downloads','learning','playback','providers','data/isearch-model','data/story-ranker']);
 await scp(path.join(stage,'application.tar'),remote+'/application.tar');
 await save('installing-macos-dependencies');
 await ssh(`set -eu
 cd '${remote}/app'
 tar -xf ../application.tar
 export PATH='${remote}/runtime/node-v22.23.2-darwin-x64/bin':"$PATH"
 npm ci --no-audit --no-fund > ../npm-install.log 2>&1
 `);
 for(const name of ['movies.sqlite','theme-profiles.sqlite','similarity-plots.sqlite','isearch.sqlite','isearch.sqlite.candidates.sqlite']){
  await save('snapshotting-'+name);
  const db=new DatabaseSync(path.resolve('data',name),{readOnly:true});try{db.exec('PRAGMA busy_timeout=10000');await backup(db,path.join(stage,'data',name));}finally{db.close();}
  const size=(await fs.stat(path.join(stage,'data',name))).size;status.transferFile=name;status.transferBytes=size;await save('transferring-'+name);
  await scp(path.join(stage,'data',name),remote+'/app/data/'+name);
 }
 for(const name of ['isearch.sqlite.candidates.sqlite.vectors','isearch.sqlite.candidates.sqlite.vectors.plots']){
  await save('transferring-'+name);await scp(path.resolve('data',name),remote+'/app/data/'+name);
 }
 await save('starting-local-trial');
 const launcher=`import {createApp} from './server.js';\nconst app=createApp(new URL('./data/movies.sqlite',import.meta.url).pathname,{downloadWorker:false,playbackEnabled:false});\napp.listen(4320,'127.0.0.1',()=>console.log('Frame Mac trial: http://127.0.0.1:4320'));\n`;
 await fs.writeFile(path.join(stage,'start-mac-trial.mjs'),launcher);await scp(path.join(stage,'start-mac-trial.mjs'),remote+'/app/start-mac-trial.mjs');
 await ssh(`set -eu
 cd '${remote}/app'
 nohup '${remote}/runtime/node-v22.23.2-darwin-x64/bin/node' start-mac-trial.mjs > ../frame.log 2>&1 < /dev/null &
 echo $! > ../frame.pid
 `);
 status.running=false;status.finishedAt=new Date().toISOString();await save('started-awaiting-verification');
 }catch(e){status.running=false;status.error=e.message;await save('failed');process.exitCode=1;}
})();
