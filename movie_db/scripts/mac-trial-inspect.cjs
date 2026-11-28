const {spawnSync}=require('node:child_process');
const r=spawnSync('ssh',['-i','data/mac-trial/ssh/frame-mac','-o','BatchMode=yes','-o','ConnectTimeout=10','dpitel@192.168.1.62','sh','-s'],{input:'uname -m\nsw_vers\nsysctl -n machdep.cpu.brand_string hw.memsize\ncommand -v node || true\ncommand -v npm || true\ndf -h /\npwd\n',encoding:'utf8',windowsHide:true});
process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');process.exitCode=r.status??1;
