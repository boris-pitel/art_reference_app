const fs=require('node:fs');
const s=JSON.parse(fs.readFileSync('data/subtitles/opensubtitles/catalogue-import-supervisor-status.json'));
if(s.pid!==2332||s.state!=='waiting-for-quota')throw Error('Importer state changed; stop cancelled');
process.kill(2332);
fs.writeFileSync('data/mac-migration/windows-subtitle-stop.json',JSON.stringify({pid:2332,previousState:s.state,stoppedAt:new Date().toISOString()},null,2));
console.log('Stopped quota-waiting subtitle supervisor 2332; download automation unchanged');
