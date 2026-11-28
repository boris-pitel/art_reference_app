import {workerData} from 'node:worker_threads';
import {readFile,mkdir} from 'node:fs/promises';
import {loadEnvFile} from 'node:process';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {openDatabase} from '../core/database.js';
import {ensureSynologySchema} from '../core/synology.js';
import {openDownloads} from './store.js';
import {createBitTorrent} from './bittorrent.js';
import {createMovieMatcher} from './matching.js';
import {createPipeline} from './pipeline.js';
import {incomingRoot} from './files.js';
const {dataPath,databasePath,indexPath,configPath,appRoot}=workerData;
const lock=new DatabaseSync(dataPath+'/downloads-lock.sqlite');lock.exec('PRAGMA busy_timeout=1000');
try{lock.exec('BEGIN IMMEDIATE');}catch{process.exit(0);}
try{loadEnvFile(appRoot+'/.env');}catch{}
const store=openDownloads(dataPath+'/downloads.sqlite'),db=openDatabase(databasePath);ensureSynologySchema(db);
let configKey,pipeline;
for(;;){
 try{const raw=await readFile(configPath,'utf8'),config=JSON.parse(raw);
  if(!config.enabled){store.state({state:'paused',message:'Automatic importing is paused.'});await delay(5000);continue;}
  if(raw!==configKey){const api=createBitTorrent(config),matcher=createMovieMatcher(dataPath,{token:process.env.TMDB_READ_ACCESS_TOKEN,apiKey:process.env.TMDB_API_KEY});
   pipeline=createPipeline({store,api,matcher,db,databasePath,indexPath});configKey=raw;}
  await mkdir(incomingRoot,{recursive:true});
  store.state({state:'running',message:'Checking completed downloads every five seconds.'});
  const result=await pipeline.tick();store.state({state:'running',message:'Waiting for completed downloads.',...result});
 }catch(error){store.state({state:'waiting',message:error.message});}
 await delay(5000);
}
