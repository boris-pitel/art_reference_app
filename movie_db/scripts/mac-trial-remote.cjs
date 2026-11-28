const fs=require('node:fs');const {spawnSync}=require('node:child_process');
const input=fs.readFileSync(process.argv[2],'utf8');
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','sh','-s'],{input,encoding:'utf8',windowsHide:true,maxBuffer:4*1024*1024});
process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exitCode=r.status??1;
