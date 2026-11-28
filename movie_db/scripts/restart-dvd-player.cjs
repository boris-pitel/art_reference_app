const fs=require('node:fs'),{execFileSync}=require('node:child_process'),http=require('node:http'),path=require('node:path');
const root=path.resolve(__dirname,'..'),status=path.join(root,'output/dvd-player-restart-status.json');
const report=value=>fs.writeFileSync(status,JSON.stringify({...value,at:new Date().toISOString()}));
const page=()=>new Promise((resolve,reject)=>{const req=http.get('http://127.0.0.1:4319/watch/24',r=>{let text='';r.on('data',b=>text+=b);r.on('end',()=>resolve(r.statusCode===200&&text.includes('Cops and Robbers')));});req.setTimeout(3000,()=>req.destroy(Error('timeout')));req.on('error',reject);});
(async()=>{try{
 report({state:'checking'});
 const ports=execFileSync('C:/Windows/System32/netstat.exe',['-ano','-p','tcp'],{encoding:'utf8',windowsHide:true,timeout:15000});
 if(!ports.split(/\r?\n/).some(line=>/^\s*TCP\s+127\.0\.0\.1:4319\s+\S+\s+LISTENING\s+12056\s*$/.test(line)))throw Error('Playback listener identity changed; nothing stopped.');
 if(!await page())throw Error('Frame playback was not recognized.');
 const file=path.join(root,'data/playback.json'),config=JSON.parse(fs.readFileSync(file,'utf8'));config.enableImageSubtitles=true;config.subtitleLabels={...config.subtitleLabels,24:{...config.subtitleLabels?.[24],8:'English (DVD)'}};fs.writeFileSync(file,JSON.stringify(config,null,2));
 process.kill(12056);report({state:'restarting'});
 for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,750));try{if(await page()){report({state:'ready'});return;}}catch{}}
 throw Error('Playback supervisor needs inspection.');
}catch(error){report({state:'error',error:error.message});process.exitCode=1;}})();
