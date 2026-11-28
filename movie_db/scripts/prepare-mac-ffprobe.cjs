const fs=require('node:fs/promises'),path=require('node:path'),{execFileSync}=require('node:child_process'),crypto=require('node:crypto');
(async()=>{const dir=path.resolve('data/mac-migration/ffprobe'),home=path.join(dir,'gnupg');await fs.mkdir(home,{recursive:true});
for(const [name,url] of [['ffprobe-9.1.zip','https://evermeet.cx/ffmpeg/ffprobe-9.1.zip'],['ffprobe-9.1.zip.sig','https://evermeet.cx/ffmpeg/ffprobe-9.1.zip.sig'],['signer.asc','https://evermeet.cx/ffmpeg/0x1A660874.asc']]){if(process.argv.includes('--reuse-downloads')){await fs.stat(path.join(dir,name));continue;}const r=await fetch(url,{signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error(name+' HTTP '+r.status);await fs.writeFile(path.join(dir,name),Buffer.from(await r.arrayBuffer()));}
const gpg='C:/Program Files/Git/usr/bin/gpg.exe',args=['--homedir',home,'--batch'];
// Git's GPG may import the public key but report a missing agent afterward.
// The mandatory detached-signature and exact signer checks below decide trust.
try{execFileSync(gpg,[...args,'--import',path.join(dir,'signer.asc')],{stdio:'pipe',windowsHide:true});}catch{}
const verified=execFileSync(gpg,[...args,'--status-fd','1','--verify',path.join(dir,'ffprobe-9.1.zip.sig'),path.join(dir,'ffprobe-9.1.zip')],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true});
const expected='20F6EA3E0CFD6B4C53447A73476C4B611A660874';
if(!verified.split('\n').some(line=>{const fields=line.trim().split(/\s+/);return fields[0]==='[GNUPG:]'&&fields[1]==='VALIDSIG'&&(fields[2]===expected||fields.at(-1)===expected);}))throw Error('Unexpected ffprobe signing identity');
const sha256=crypto.createHash('sha256').update(await fs.readFile(path.join(dir,'ffprobe-9.1.zip'))).digest('hex');await fs.writeFile(path.join(dir,'verified.json'),JSON.stringify({source:'https://evermeet.cx/ffmpeg/',sha256,signer:'20F6EA3E0CFD6B4C53447A73476C4B611A660874',verifiedAt:new Date().toISOString()},null,2));console.log(JSON.stringify({verified:true,sha256}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
