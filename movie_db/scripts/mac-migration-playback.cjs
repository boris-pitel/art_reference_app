const fs=require('node:fs/promises'),path=require('node:path');
const {spawn}=require('node:child_process');const {DatabaseSync,backup}=require('node:sqlite');
const root='/Users/dpitel/FrameTrial-20261124',target='dpitel@192.168.1.62',key=path.resolve('data/mac-trial/ssh/frame-mac'),stage=path.resolve('data/mac-migration');
function run(command,args,input){return new Promise((resolve,reject)=>{const p=spawn(command,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('error',reject);p.on('exit',code=>code===0?resolve(out):reject(Error(command+' failed: '+err.slice(-1500))));p.stdin.end(input);});}
const ssh=s=>run('ssh',['-i',key,'-o','BatchMode=yes',target,'sh','-s'],s),scp=(a,b)=>run('scp',['-i',key,'-o','BatchMode=yes',a,target+':'+b]);
(async()=>{await fs.mkdir(stage,{recursive:true});
const playback=JSON.parse(await fs.readFile('data/playback.json','utf8'));playback.dvdPreparation={enabled:false};
await fs.writeFile(path.join(stage,'playback.json'),JSON.stringify(playback));
await run('tar',['-cf',path.join(stage,'code.tar'),'server.js','core','public','isearch','enrichment','downloads','learning','playback','providers']);await scp(path.join(stage,'code.tar'),root+'/migration-code.tar');
await ssh(`set -eu\ncd '${root}/app'\ntar -xf ../migration-code.tar\nmkdir -p '../migration-backup'\ncp data/movies.sqlite ../migration-backup/movies-before-migration.sqlite\n`);
for(const n of ['movies.sqlite','playback-grants.sqlite']){const d=new DatabaseSync('data/'+n,{readOnly:true});try{await backup(d,path.join(stage,n));}finally{d.close();}await scp(path.join(stage,n),root+'/app/data/'+n+'.migration');}
await scp(path.join(stage,'playback.json'),root+'/app/data/playback.json.migration');
await scp(path.resolve('data/frame-auth.json'),root+'/app/data/frame-auth.json.migration');
const launcher="import {createApp} from './server.js';\nconst server=createApp(undefined,{downloadWorker:false,playbackEnabled:true});\nserver.listen(4318,'127.0.0.1',()=>console.log('Frame migration candidate on 4318'));\n";
await fs.writeFile(path.join(stage,'start-migration.mjs'),launcher);await scp(path.join(stage,'start-migration.mjs'),root+'/app/start-migration.mjs');
const output=await ssh(`set -eu
cd '${root}/app'
# Stop only the recorded local Mac trial before replacing its database snapshot.
if test -f ../frame.pid; then
 trial_pid=$(cat ../frame.pid)
 case "$trial_pid" in ''|*[!0-9]*) exit 1;; esac
 if ps -p "$trial_pid" -o command= | grep -q 'start-mac-trial.mjs'; then kill "$trial_pid"; sleep 2; fi
fi
mv data/movies.sqlite.migration data/movies.sqlite
mv data/playback-grants.sqlite.migration data/playback-grants.sqlite
mv data/playback.json.migration data/playback.json
mv data/frame-auth.json.migration data/frame-auth.json
chmod 600 data/playback.json data/frame-auth.json data/playback-grants.sqlite
nohup '../runtime/node-v22.23.2-darwin-x64/bin/node' playback/service.js > ../playback.log 2>&1 < /dev/null &
echo $! > ../playback.pid
nohup '../runtime/node-v22.23.2-darwin-x64/bin/node' start-migration.mjs > ../migration.log 2>&1 < /dev/null &
echo $! > ../migration.pid
nohup '../runtime/node-v22.23.2-darwin-x64/bin/node' start-mac-trial.mjs > ../frame.log 2>&1 < /dev/null &
echo $! > ../frame.pid
sleep 3
curl -fsS http://127.0.0.1:4318/api/auth/config
`);
await fs.writeFile(path.join(stage,'playback-setup-status.json'),JSON.stringify({prepared:true,at:new Date().toISOString(),root,candidatePort:4318,playbackPort:4319,dvdPreparation:false}));console.log(output);
})().catch(e=>{console.error(e.message);process.exitCode=1;});
