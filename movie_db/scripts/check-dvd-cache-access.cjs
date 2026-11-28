const fs=require('node:fs/promises'),{win32}=require('node:path'),{randomBytes}=require('node:crypto');
(async()=>{const root=await fs.realpath('//192.168.1.14/docker/frame-jellyfin/cache/concat'),name='.frame-write-check-'+randomBytes(8).toString('hex'),a=win32.join(root,name+'.tmp'),b=win32.join(root,name+'.done');
for(const p of [a,b]){const rel=win32.relative(root,p);if(!rel||rel.startsWith('..')||win32.isAbsolute(rel))throw Error('Invalid test path');}
try{await fs.writeFile(a,'Frame cache permission check',{flag:'wx'});await fs.rename(a,b);console.log('DVD cache create/rename access verified.');}finally{for(const p of [a,b])await fs.unlink(p).catch(e=>{if(e.code!=='ENOENT')throw e;});}})().catch(e=>{console.error(e.code||e.message);process.exitCode=1});
