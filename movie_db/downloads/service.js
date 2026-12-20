import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {resolve} from 'node:path';
import {loadEnvFile} from 'node:process';
import {openDownloads} from './store.js';
import {createBitTorrent} from './bittorrent.js';
import {createMovieMatcher} from './matching.js';
import {videoFile,incomingRoot} from './files.js';
export function createDownloadService({dataPath,databasePath,indexPath,appRoot,allowWorker=true}){
 const configPath=resolve(dataPath,'download-automation.json'),store=openDownloads(resolve(dataPath,'downloads.sqlite'));let worker,matcher;
 const config=()=>{try{return JSON.parse(readFileSync(configPath,'utf8'));}catch{return null;}};
 const saveConfig=value=>{writeFileSync(configPath+'.tmp',JSON.stringify(value),{mode:0o600});renameSync(configPath+'.tmp',configPath);};
 function start(){if(worker||!allowWorker||!config()?.enabled)return;
  worker=new Worker(new URL('./worker.js',import.meta.url),{workerData:{dataPath,databasePath,indexPath,configPath,appRoot}});worker.unref();
  worker.on('error',()=>{store.state({state:'waiting',message:'Import worker stopped; it will restart automatically.'});});worker.on('exit',()=>{worker=null;});
 }
 const restart=setInterval(start,15000);restart.unref();start();
 function movieMatcher(){if(!matcher){try{loadEnvFile(appRoot+'/.env');}catch{}matcher=createMovieMatcher(dataPath,{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY});}return matcher;}
 const bad=(message,statusCode=400)=>Object.assign(new Error(message),{statusCode});
 return {status(){const current=config();return {configured:!!current,enabled:!!current?.enabled,port:current?.port||8080,state:store.state(),jobs:store.all().filter(j=>j.stage!=='absent').map(j=>({hash:j.hash,name:j.name,stage:j.stage,progress:j.progress,error:j.error,message:j.message,movieId:j.movieId,path:j.primaryPath,query:j.name,files:(j.files||[]).filter(f=>videoFile(f.name)).map(f=>({index:f.index,name:f.name})),updatedAt:j.updatedAt}))};},
  async configure(value){const next={enabled:value.enabled!==false,port:Number(value.port),username:value.username,password:value.password};if(!Number.isInteger(next.port)||next.port<1024||next.port>65535||typeof next.username!=='string'||!next.username.trim()||typeof next.password!=='string'||!next.password||next.password.length>1000)throw bad('Enter the local BitTorrent port, username and password.');
   // Validate the real client before enabling the unattended worker. No secrets in responses/logs.
   const client=createBitTorrent(next);let defaultFolder=false;
   try{await client.list();defaultFolder=await client.incomingFolder(incomingRoot);}catch(error){throw bad(error.message,422);}
   saveConfig(next);start();return {connected:true,defaultFolder};
  },pause(){const current=config();if(!current)throw bad('Connect BitTorrent first.');saveConfig({...current,enabled:false});return {enabled:false};},
  resume(){const current=config();if(!current)throw bad('Connect BitTorrent first.');saveConfig({...current,enabled:true});start();return {enabled:true};},
  async search(query,year){if(typeof query!=='string'||!query.trim()||query.length>200)throw bad('Enter a movie title.');if(year!=null&&(!Number.isInteger(year)||year<1880||year>2100))throw bad('Invalid year.');return {movies:await movieMatcher().search(query,year)};},
  async preview(id){if(!Number.isSafeInteger(id)||id<1)throw bad('Select a valid movie.');return {movie:await movieMatcher().preview(id)};},
  review(hash,choice){
   const job=store.get(hash);if(!job||job.stage!=='review'||job.destination)throw bad('This download is not waiting for identification.');
   const {tmdbId,mainFile,director}=choice??{};
   if(!Number.isSafeInteger(tmdbId)||tmdbId<1||!job.files?.some(f=>f.index===mainFile&&videoFile(f.name)))throw bad('Select the movie and its main video file.');
   if(director!==undefined&&(typeof director!=='string'||director.length>200||/[\x00-\x1f\x7f]/.test(director)))throw bad('Enter a director name of up to 200 characters.');
   job.choice={tmdbId,mainFile,director:director?.trim()||undefined};job.stage='identifying';job.error=null;job.retryAt=0;store.put(job);return {queued:true};
  },
  retry(hash){const job=store.get(hash);if(!job||job.stage==='ready')throw bad('No failed import to retry.');job.retryAt=0;job.error=null;store.put(job);return {queued:true};},
  async close(){clearInterval(restart);if(worker)await worker.terminate();store.close();}
 };
}
