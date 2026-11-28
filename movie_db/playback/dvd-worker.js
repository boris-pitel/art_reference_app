import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {timingSafeEqual} from 'node:crypto';
import {createDvdPreparation} from './dvd.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function createDvdWorker({config,databasePath=resolve(root,'data/movies.sqlite'),manager:injected}={}){
 const db=new DatabaseSync(databasePath,{readOnly:true}),settings=config.dvdPreparation;
 if(!/^[a-f0-9]{64}$/.test(settings.workerToken||''))throw Error('Invalid private DVD worker configuration');
 const manager=injected||createDvdPreparation({...settings,jellyfinMediaRoot:config.mediaRoot||'/media/movies',stateRoot:resolve(dirname(databasePath),'dvd-preparation')});
 const send=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
 const server=createServer(async(req,res)=>{try{
  const supplied=Buffer.from(String(req.headers.authorization||'')),expected=Buffer.from('Bearer '+settings.workerToken);
  if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return send(res,403,{error:'Private DVD worker only.'});
  if(req.url==='/status'&&req.method==='GET')return send(res,200,{dvds:await manager.status()});
  if(req.method!=='POST'||!['/prepare','/retry'].includes(req.url))return send(res,404,{error:'Not found.'});
  let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>65536)return send(res,413,{error:'Request too large.'});chunks.push(chunk);}
  let body;try{body=JSON.parse(Buffer.concat(chunks));}catch{return send(res,400,{error:'Invalid JSON.'});}
  if(!Number.isSafeInteger(body.fileId))return send(res,400,{error:'Choose a registered DVD.'});
  const row=db.prepare('select f.id,f.movie_id,f.relative_path,m.title from synology_files f join movies m on m.id=f.movie_id where f.id=?').get(body.fileId);
  if(!row||!body.source||!/[/\\]VIDEO_TS[/\\]VIDEO_TS\.IFO$/i.test(row.relative_path))return send(res,400,{error:'Choose a registered DVD.'});
  if(req.url==='/retry')manager.retry(row);
  let timer;try{const value=await Promise.race([manager.prepare(row,body.source).then(plan=>({plan})),new Promise(resolve=>{timer=setTimeout(()=>resolve({preparing:true}),500);})]);return send(res,value.preparing?202:200,value);}finally{clearTimeout(timer);}
 }catch(error){return send(res,422,{error:'DVD preparation needs review.',code:'DVD_REVIEW'});}});
 server.on('close',()=>db.close());return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const config=JSON.parse(readFileSync(resolve(root,'data/playback.json'),'utf8'));
 const server=createDvdWorker({config});server.on('error',error=>{if(error.code==='EADDRINUSE')process.exit(0);console.error('DVD worker could not start.');process.exit(1);});server.listen(4321,'127.0.0.1',()=>console.log('Private DVD preparation worker ready.'));
}

export function createDvdWorkerClient(settings){
 const pending=new Map(),retries=new Set();
 const call=async(path,body)=>{const response=await fetch('http://127.0.0.1:'+(settings.workerPort||4321)+'/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+settings.workerToken,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});const value=await response.json();if(!response.ok)throw Object.assign(Error(value.error),{code:value.code||'DVD_REVIEW'});return value;};
 return {prepare(row,source){const key=JSON.stringify([row.id,source.Id,source.MediaStreams]);if(pending.has(key))return pending.get(key);const task=(async()=>{for(;;){const action=retries.delete(row.id)?'retry':'prepare',result=await call(action,{fileId:row.id,source});if(!result.preparing)return result.plan;await new Promise(resolve=>setTimeout(resolve,1500));}})().finally(()=>pending.delete(key));pending.set(key,task);return task;},retry(row){retries.add(row.id);},async status(){return (await call('status')).dvds;}};
}
