const fs=require('fs');
const original=fs.readFileSync('output/cops-dvd-concat-before.txt','utf8');
const ids=[0x1bf,0x1e0,0x80,0x81,0x82,0x20,0x24,0x25,0x21,0x22];
const header='ffconcat version 1.0\n'+ids.map(id=>'stream\nexact_stream_id 0x'+id.toString(16)+'\n').join('');
const files=original.replace(/^(file .+)$/gm,'$1\noption analyzeduration 200000000\noption probesize 100000000');
fs.writeFileSync('output/dvd-repair/e32aab58a64520deaa1a0e5eb026f123.concat',header+files);
