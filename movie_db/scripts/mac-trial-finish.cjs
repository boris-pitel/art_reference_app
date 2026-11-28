const fs=require('node:fs/promises');const {spawn}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const path=require('node:path'),key=path.resolve('data/mac-trial/ssh/frame-mac'),target='dpitel@192.168.1.62',remote='/Users/dpitel/FrameTrial-20261124';
function run(cmd,args,input){return new Promise((resolve,reject)=>{const p=spawn(cmd,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',reject);p.on('exit',c=>c===0?resolve(out):reject(Error(err.slice(-3000)||cmd+' exit '+c)));p.stdin.end(input);});}
(async()=>{const result={running:true,state:'waiting-for-transfer',startedAt:new Date().toISOString()};const save=()=>fs.writeFile('data/mac-trial/verification-status.json',JSON.stringify(result,null,2));await save();
try{
 for(let i=0;i<720;i++){const s=JSON.parse(await fs.readFile('data/mac-trial/status.json','utf8'));if(!s.running){if(s.stage!=='started-awaiting-verification')throw Error(s.error||s.stage);break;}if(i===719)throw Error('Transfer still running after three hours');await delay(15000);}
 result.state='verifying';await save();
 await run('scp',['-i',key,'-o','BatchMode=yes','data/mac-trial/verify-mac.mjs',target+':'+remote+'/app/verify-mac.mjs']);
 const output=await run('ssh',['-i',key,'-o','BatchMode=yes',target,'sh','-s'],`set -eu
cd '${remote}/app'
sleep 3
'${remote}/runtime/node-v22.23.2-darwin-x64/bin/node' verify-mac.mjs
cat > "$HOME/Desktop/Frame Trial.command" <<'START'
#!/bin/sh
cd /Users/dpitel/FrameTrial-20261124/app
if ! /usr/bin/curl -fsS http://127.0.0.1:4320/ > /dev/null; then
 nohup ../runtime/node-v22.23.2-darwin-x64/bin/node start-mac-trial.mjs > ../frame.log 2>&1 < /dev/null &
 sleep 4
fi
open http://127.0.0.1:4320/
START
chmod 700 "$HOME/Desktop/Frame Trial.command"
`);
 await fs.writeFile('data/mac-trial/verification.log',output);
 await run('scp',['-i',key,'-o','BatchMode=yes',target+':'+remote+'/verification.json','data/mac-trial/verification.json']);
 const checks=JSON.parse(await fs.readFile('data/mac-trial/verification.json','utf8'));result.state=checks.tests.every(t=>t.status===200&&!t.error)?'ready':'needs-attention';result.tests=checks.tests;result.titles=checks.titles;result.listings=checks.listings;result.url='http://127.0.0.1:4320';
}catch(e){result.state='failed';result.error=e.message;}
result.running=false;result.finishedAt=new Date().toISOString();await save();console.log(JSON.stringify(result));
})();
