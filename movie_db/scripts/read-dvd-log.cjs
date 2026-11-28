const fs=require('fs'),d='//192.168.1.14/docker/frame-jellyfin/config/log';
const files=fs.readdirSync(d).filter(n=>n.startsWith('FFmpeg.Transcode')&&n.includes('e32aab')).map(n=>({n,t:fs.statSync(d+'/'+n).mtimeMs})).sort((a,b)=>b.t-a.t);
console.log(files.slice(0,3).map(x=>x.n));
console.log(fs.readFileSync(d+'/'+files[0].n,'utf8').split(/\r?\n/).filter(l=>/Error|error|Invalid|matches no|frame=|^Input|^  Stream|^\/usr/.test(l)).slice(-12).join('\n'));
