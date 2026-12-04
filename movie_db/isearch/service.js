import {Worker} from 'node:worker_threads';
import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {MODEL_KEY} from './core.js';

export function hasIndexedSubtitles(indexPath,movieId){
 if(!existsSync(indexPath))return null;
 let index;
 try{
  index=new DatabaseSync(indexPath,{readOnly:true});
  index.exec('BEGIN');
  const meta=index.prepare('SELECT value FROM metadata WHERE key=?');
  if(meta.get('ready')?.value!=='true'||meta.get('model')?.value!==MODEL_KEY)return null;
  if(meta.get('subtitleModel')?.value!==MODEL_KEY)return false;
  return !!index.prepare('SELECT 1 FROM subtitle_documents WHERE movie_id=? LIMIT 1').get(movieId);
 }catch{
  return null;
 }finally{
  index?.close();
 }
}

export function createIntelligentSearch(indexPath,{cataloguePath,themeProfilesPath,requestTimeoutMs=60000,workerFactory=(...args)=>new Worker(...args)}={}){
 if(!Number.isSafeInteger(requestTimeoutMs)||requestTimeoutMs<1||requestTimeoutMs>60000)throw new Error('Invalid search timeout');
 let worker=null,recovering=null,nextId=0;const pending=new Map();
 function rejectPending(error){for(const job of pending.values()){clearTimeout(job.timer);job.reject(error);}pending.clear();}
 function resetWorker(){const current=worker;worker=null;rejectPending(new Error('That search took too long. Please try again.'));if(current)recovering=Promise.resolve(current.terminate()).catch(()=>{}).finally(()=>{recovering=null;});}
 function request(query,movies,seed,plotClues){
  if(!existsSync(indexPath))return Promise.reject(new Error('Intelligent search needs its local index. Run npm run index:isearch.'));
  if(recovering)return Promise.reject(new Error('Search is recovering from a timeout. Please try again shortly.'));
  if(pending.size>=4)return Promise.reject(new Error('Search is busy. Please try again shortly.'));
  if(!worker){worker=workerFactory(new URL('./worker.js',import.meta.url),{workerData:{indexPath,cataloguePath,themeProfilesPath}});const current=worker;worker.unref();
   worker.on('message',message=>{const job=pending.get(message.id);if(!job)return;clearTimeout(job.timer);pending.delete(message.id);message.error?job.reject(Object.assign(new Error(message.error),{code:message.code})):job.resolve(message.response);});
   const fail=()=>{if(worker!==current)return;for(const job of pending.values()){clearTimeout(job.timer);job.reject(new Error('Local search worker stopped. Try again.'));}pending.clear();worker=null;};worker.on('error',fail);worker.on('exit',fail);
  }
  return new Promise((resolve,reject)=>{const id=++nextId,timer=setTimeout(()=>{if(pending.has(id))resetWorker();},requestTimeoutMs);pending.set(id,{resolve,reject,timer});worker.postMessage({id,query,seed,plotClues,movies:movies.map(({id,title,country,workId,year,director,genres_json})=>({id,title,country,...(workId?{workId}:{}),...(seed?{year,director,genres_json}:{})}))});});
 }
 return {search(query,movies,{plotClues=false}={}){return request(query,movies,null,plotClues);},similar(seed,movies){return request(null,movies,seed);},close(){worker?.terminate();worker=null;for(const job of pending.values()){clearTimeout(job.timer);job.reject(new Error('Server closed'));}pending.clear();}};
}
