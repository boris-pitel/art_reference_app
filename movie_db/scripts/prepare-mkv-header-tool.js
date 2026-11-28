import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const folder=resolve('data/tools/mkv'),url='https://mkvtoolnix.download/windows/releases/104.0/mkvtoolnix-64-bit-104.0.7z',archive=join(folder,'mkvtoolnix-104.0.7z');await mkdir(folder,{recursive:true});let bytes;try{bytes=await readFile(archive);}catch{const r=await fetch(url,{signal:AbortSignal.timeout(180000)});if(!r.ok)throw Error('Vendor download '+r.status);bytes=Buffer.from(await r.arrayBuffer());await writeFile(archive,bytes);}if(createHash('sha256').update(bytes).digest('hex')!=='4d14b615819d2e106893d68114e45f7bbe8092dcb4c7c3599a0c0a52313321a9')throw Error('Vendor checksum mismatch');
execFileSync(join(folder,'7zip/7z.exe'),['x',archive,'-o'+join(folder,'mkvtoolnix'),'-y'],{windowsHide:true});console.log('Official MKVToolNix portable archive verified and extracted.');
