// Keeps the compact vector snapshot in step with the search index.
// Index updates come from many scripts (downloads, Synology imports, subtitle imports). Rebuilding the
// multi-gigabyte snapshot inside a search request can outlast the request timeout, so the request is
// cancelled before the snapshot is saved and every later search starts over. Instead, Frame notices a
// stale snapshot and rebuilds it in a separate process that has no request timeout.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {MODEL_KEY} from './core.js';
import {vectorSnapshotKey} from './retrieval.js';
import {readVectorSnapshotKey} from './vector-snapshot.js';

const BUILD_SCRIPT=fileURLToPath(new URL('../scripts/build-isearch-retrieval.js',import.meta.url));

// The key the snapshot will carry once the candidate cache has synced with this index.
export function expectedSnapshotKey(indexPath){
 if(!existsSync(indexPath))return null;
 let db;
 try{
  db=new DatabaseSync(indexPath,{readOnly:true});
  const meta=Object.fromEntries(db.prepare('SELECT key,value FROM metadata').all().map(row=>[row.key,row.value]));
  if(meta.ready!=='true'||meta.model!==MODEL_KEY)return null;
  return vectorSnapshotKey({model:meta.model,plotGeneration:meta.builtAt||'',subtitleGeneration:meta.subtitlesBuiltAt||'',subtitleModel:meta.subtitleModel||''});
 }catch{return null;}
 finally{db?.close();}
}

export function createSnapshotKeeper(indexPath,{
 intervalMs=5*60_000,
 retryAfterMs=30*60_000,
 now=Date.now,
 snapshotPath=indexPath+'.candidates.sqlite.vectors',
 rebuild=()=>new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['--no-warnings',BUILD_SCRIPT,indexPath],{stdio:['ignore','ignore','pipe']});
  let error='';child.stderr.on('data',chunk=>{error=(error+chunk).slice(-2000);});
  child.on('error',reject);
  child.on('exit',code=>code===0?resolve():reject(new Error(error.trim()||`exit code ${code}`)));
 }),
 log=console
}={}){
 let running=null,timer=null,failed=null;
 async function check(){
  if(running)return running;
  const expected=expectedSnapshotKey(indexPath);
  if(!expected||readVectorSnapshotKey(snapshotPath)===expected)return false;
  // After a failure, wait before retrying the same generation; a new index update retries at once.
  if(failed?.key===expected&&now()-failed.at<retryAfterMs)return false;
  running=(async()=>{
   const started=Date.now();
   try{await rebuild();failed=null;log.log?.(`Search snapshot rebuilt in ${Math.round((Date.now()-started)/1000)}s.`);return true;}
   catch(error){failed={key:expected,at:now()};log.error?.('Search snapshot rebuild failed:',error.message);return false;}
   finally{running=null;}
  })();
  return running;
 }
 return {
  check,
  start(){if(!timer){check();timer=setInterval(check,intervalMs);timer.unref();}return this;},
  close(){clearInterval(timer);timer=null;}
 };
}
