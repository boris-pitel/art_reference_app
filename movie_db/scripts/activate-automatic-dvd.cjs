const fs=require('node:fs'),{execFileSync}=require('node:child_process'),path=require('node:path');
const root=path.resolve(__dirname,'..'),report=value=>fs.writeFileSync(path.join(root,'output/automatic-dvd-activation.json'),JSON.stringify({...value,at:new Date().toISOString()}));
(async()=>{try{
const ports=execFileSync('C:/Windows/System32/netstat.exe',['-ano','-p','tcp'],{encoding:'utf8',windowsHide:true,timeout:15000});if(!ports.split(/\r?\n/).some(line=>/^\s*TCP\s+127\.0\.0\.1:4319\s+\S+\s+LISTENING\s+79784\s*$/.test(line)))throw Error('Playback process changed; nothing stopped.');
const response=await fetch('http://127.0.0.1:4319/watch/24');if(response.status!==200||!(await response.text()).includes('Cops and Robbers'))throw Error('Playback service was not recognized.');
const file=path.join(root,'data/playback.json'),old=fs.readFileSync(file,'utf8'),config=JSON.parse(old),probe=JSON.parse(fs.readFileSync(path.join(root,'data/tools/dvd-probe/provenance.json'),'utf8'));try{fs.writeFileSync(path.join(root,'data/playback-before-automatic-dvd.json'),old,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;}
config.dvdPreparation={enabled:true,cacheRoot:'\\\\192.168.1.14\\docker\\frame-jellyfin\\cache\\concat',probePath:probe.executable};fs.writeFileSync(file,JSON.stringify(config,null,2));
process.kill(79784);report({state:'restarting'});
for(let n=0;n<40;n++){await new Promise(r=>setTimeout(r,750));try{const r=await fetch('http://127.0.0.1:4319/api/playback/dvds');if(r.ok&&(await r.json()).enabled){report({state:'ready'});console.log('Automatic DVD preparation is live.');return;}}catch{}}
throw Error('Playback supervisor needs inspection.');
}catch(error){report({state:'error',error:error.message});console.error(error.message);process.exitCode=1;}})();
