const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process'),{DatabaseSync}=require('node:sqlite'),{setTimeout:delay}=require('node:timers/promises');
const folder=path.resolve('data/mac-migration'),statusPath=path.join(folder,'download-publication-status.json'),key=path.resolve('data/mac-trial/ssh/frame-mac');
const publicationLock=new DatabaseSync(path.join(folder,'download-publication-lock.sqlite'));try{publicationLock.exec('BEGIN IMMEDIATE');}catch(error){console.error('Completed-download publication is already running.');process.exit(73);}
const catalogue=new DatabaseSync('data/movies.sqlite',{readOnly:true}),jobsDb=new DatabaseSync('data/downloads.sqlite',{readOnly:true});jobsDb.exec('PRAGMA busy_timeout=5000');catalogue.exec('PRAGMA busy_timeout=30000');
let stopping=false;for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>stopping=true);
function publish(value){return new Promise((resolve,reject)=>{const child=spawn('ssh',['-i',key,'-o','BatchMode=yes','-o','ConnectTimeout=15','dpitel@192.168.1.62','/Users/dpitel/FrameTrial-20261124/runtime/node-v22.23.2-darwin-x64/bin/node','/Users/dpitel/FrameTrial-20261124/app/scripts/receive-windows-download.js'],{windowsHide:true,stdio:['pipe','pipe','pipe']});let out='';child.stdout.on('data',x=>out+=x);child.stderr.on('data',()=>{});const timer=setTimeout(()=>child.kill(),180000);child.on('error',reject);child.on('exit',code=>{clearTimeout(timer);if(code!==0)return reject(Error('Mac publication failed; retained for retry'));try{const line=out.trim().split('\n').at(-1),result=JSON.parse(line);if(!result.published)throw Error();resolve(result);}catch{reject(Error('Invalid Mac publication response'));}});child.stdin.end(JSON.stringify(value));});}
(async()=>{
 await fs.mkdir(folder,{recursive:true});let state={processed:{},errors:{}};try{state=JSON.parse(await fs.readFile(statusPath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 do{
  // A failed scan (for example a busy catalogue during a long rebuild) is logged and retried; it must not end the watcher.
  try{
  for(const {data} of jobsDb.prepare('SELECT data FROM jobs').all()){
   const job=JSON.parse(data);if(job.stage!=='ready'||!job.metadata||!job.registered)continue;
   const file=catalogue.prepare('SELECT relative_path FROM synology_files WHERE movie_id=? AND relative_path=?').get(job.movieId,path.win32.relative(String.raw`\\192.168.1.14\family share\movies`,job.primaryPath));if(!file)continue;
   const value={hash:job.hash,windowsMovieId:job.movieId,relativePath:file.relative_path,metadata:job.metadata},digest=crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');if(state.processed[job.hash]?.digest===digest)continue;
   try{state.processed[job.hash]={digest,...await publish(value)};delete state.errors[job.hash];}catch(e){state.errors[job.hash]={error:e.message,at:new Date().toISOString()};}
   state.updatedAt=new Date().toISOString();state.pid=process.pid;await fs.writeFile(statusPath+'.tmp',JSON.stringify(state,null,2));await fs.rename(statusPath+'.tmp',statusPath);
   if(stopping)break;
  }
  }catch(e){console.error(new Date().toISOString(),'Publication scan failed:',e.message);}
  if(process.argv.includes('--once'))break;
  for(let i=0;i<15&&!stopping;i++)await delay(1000);
 }while(!stopping);
 catalogue.close();jobsDb.close();console.log(JSON.stringify({published:Object.keys(state.processed).length,errors:Object.keys(state.errors).length}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
