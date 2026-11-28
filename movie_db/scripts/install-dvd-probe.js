import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
const root=resolve('data/tools/dvd-probe');await mkdir(root,{recursive:true});
const source='https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip';
const hashResponse=await fetch(source+'.sha256');if(!hashResponse.ok)throw Error('Cannot read vendor checksum');
const expected=(await hashResponse.text()).match(/\b[a-f0-9]{64}\b/i)?.[0].toLowerCase();if(!expected)throw Error('Invalid vendor checksum');
const archive=resolve(root,'ffmpeg-9.1-essentials_build.zip');
let bytes;try{bytes=await readFile(archive);}catch{}
if(!bytes||createHash('sha256').update(bytes).digest('hex')!==expected){
 const r=await fetch(source,{signal:AbortSignal.timeout(180000)});if(!r.ok)throw Error('Cannot download probe tool');
 console.log('Downloading the vendor archive…');await pipeline(Readable.fromWeb(r.body),createWriteStream(archive+'.part'));
 bytes=await readFile(archive+'.part');if(createHash('sha256').update(bytes).digest('hex')!==expected)throw Error('Probe checksum mismatch');await rename(archive+'.part',archive);
}
const listing=execFileSync('C:/Windows/System32/tar.exe',['-tf',archive],{encoding:'utf8',windowsHide:true});
const entries=listing.split(/\r?\n/).filter(x=>/^[\w.-]+\/(?:bin\/ffprobe\.exe|LICENSE)$/.test(x));
if(entries.filter(x=>x.endsWith('/bin/ffprobe.exe')).length!==1)throw Error('Unexpected probe archive layout');
execFileSync('C:/Windows/System32/tar.exe',['-xf',archive,'-C',root,...entries],{windowsHide:true});
const executable=resolve(root,entries.find(x=>x.endsWith('/bin/ffprobe.exe')));
await writeFile(resolve(root,'provenance.json'),JSON.stringify({source,sha256:expected,executable,installedAt:new Date().toISOString()},null,2));
console.log(execFileSync(executable,['-version'],{encoding:'utf8',windowsHide:true}).split('\n')[0]);
