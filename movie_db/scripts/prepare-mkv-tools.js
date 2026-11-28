import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const folder=resolve('data/tools/mkv');await mkdir(folder,{recursive:true});
for(const [name,url,hash] of [['7zr.exe','https://github.com/ip7z/7zip/releases/download/26.06/7zr.exe'],['7zip.exe','https://github.com/ip7z/7zip/releases/download/26.06/7z2606-x64.exe'],['makemkv.exe','https://www.makemkv.com/download/Setup_MakeMKV_v2.0.0.exe','f4e609bd34042a95b82a37d036d099a96e4480ff43d2bbb0bee009757bd74b72']]){
 const target=join(folder,name);let bytes;try{bytes=await readFile(target);}catch{const r=await fetch(url,{signal:AbortSignal.timeout(180000)});if(!r.ok)throw Error(name+' download '+r.status);bytes=Buffer.from(await r.arrayBuffer());await writeFile(target,bytes);}if(hash&&createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Vendor checksum mismatch');console.log(name+' verified/downloaded');}
console.log(execFileSync(join(folder,'7zr.exe'),['x',join(folder,'7zip.exe'),'-o'+join(folder,'7zip'),'-y'],{encoding:'utf8',windowsHide:true,timeout:30000}).slice(-400));
console.log(execFileSync(join(folder,'7zip/7z.exe'),['x',join(folder,'makemkv.exe'),'-o'+join(folder,'makemkv'),'-y'],{encoding:'utf8',windowsHide:true,timeout:30000}).slice(-400));
