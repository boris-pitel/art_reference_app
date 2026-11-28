const fs=require('fs'),p='//192.168.1.14/family share/movies/Steno; Mario Monicelli/Cops and Robbers (1951)/VIDEO_TS/VTS_01_0.IFO',b=fs.readFileSync(p);
const table=b.readUInt32BE(0xcc)*2048,pgc=table+b.readUInt32BE(table+12),time=[...b.subarray(pgc+4,pgc+8)];const bcd=n=>(n>>4)*10+(n&15);
console.log(JSON.stringify({time,seconds:bcd(time[0])*3600+bcd(time[1])*60+bcd(time[2])+bcd(time[3]&63)/25}));
