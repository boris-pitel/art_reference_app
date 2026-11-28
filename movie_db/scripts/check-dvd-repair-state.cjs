const fs=require('fs');
const p='//192.168.1.14/docker/frame-jellyfin/cache/concat/e32aab58a64520deaa1a0e5eb026f123.concat';
const text=fs.readFileSync(p,'utf8');console.log(JSON.stringify({cacheBytes:text.length,explicitStreams:text.includes('exact_stream_id'),probeOptions:text.includes('option analyzeduration')}));
for(const p of ['output/dvd-playback-restart-status.json','output/dvd-playback-restart-direct-status.json','output/dvd-player-restart-status.json'])console.log(p,fs.existsSync(p)?fs.readFileSync(p,'utf8'):'not started');
