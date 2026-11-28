import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createIntelligentSearch} from '../isearch/service.js';

test('a timeout cancels the stuck search and queued work, waits for termination, then accepts a fresh search',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-search-reset-')),path=join(folder,'index.sqlite');writeFileSync(path,'fixture');
 const workers=[];let release;
 class FakeWorker extends EventEmitter{unref(){}postMessage(message){this.message=message;if(workers.length>1)queueMicrotask(()=>this.emit('message',{id:message.id,response:{results:[{id:7}]}}));}terminate(){this.terminated=true;return workers.length===1?new Promise(resolve=>{release=resolve;}):Promise.resolve(0);}}
 const service=createIntelligentSearch(path,{requestTimeoutMs:40,workerFactory:()=>{const worker=new FakeWorker();workers.push(worker);return worker;}});
 try{
  const results=await Promise.allSettled([service.search('uncle',[]),service.search('another search',[])]);
  assert.ok(results.every(result=>result.status==='rejected'&&/took too long/.test(result.reason.message)));
  assert.equal(workers[0].terminated,true);await assert.rejects(service.search('retry',[]),/recovering/);assert.equal(workers.length,1);
  release(0);await new Promise(resolve=>setImmediate(resolve));
  const next=await service.search('fresh',[]);assert.equal(next.results[0].id,7);assert.equal(workers.length,2);
  workers[0].emit('message',{id:workers[0].message.id,response:{results:[{id:999}]}});
  assert.equal((await service.search('again',[])).results[0].id,7);
 }finally{service.close();rmSync(folder,{recursive:true,force:true});}
});
