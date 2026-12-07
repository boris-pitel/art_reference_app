import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {MODEL_KEY} from '../isearch/core.js';
import {createSnapshotKeeper,expectedSnapshotKey} from '../isearch/snapshot-keeper.js';
import {writeVectorSnapshot} from '../isearch/vector-snapshot.js';

const empty={dimensions:0,maxMovieId:0,totalMovies:0,vectors:new Int8Array(),ids:new Uint32Array(),movieIds:new Uint32Array(),
 sourceRows:new Float64Array(),subtitles:new Uint8Array(),scales:new Float64Array()};

function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'frame-keeper-')),indexPath=join(dir,'isearch.sqlite');
 const db=new DatabaseSync(indexPath);db.exec('CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT)');
 const put=db.prepare('INSERT OR REPLACE INTO metadata VALUES(?,?)');
 for(const [key,value] of Object.entries({ready:'true',model:MODEL_KEY,builtAt:'plots-1',subtitlesBuiltAt:'subs-1',subtitleModel:MODEL_KEY}))put.run(key,value);
 return {dir,indexPath,snapshotPath:indexPath+'.candidates.sqlite.vectors',update:(key,value)=>put.run(key,value),close:()=>{db.close();rmSync(dir,{recursive:true,force:true});}};
}

test('the snapshot keeper rebuilds only when the snapshot is behind the index',async()=>{
 const f=fixture();
 try{
  let rebuilds=0;
  const keeper=createSnapshotKeeper(f.indexPath,{log:{},rebuild:async()=>{rebuilds++;writeVectorSnapshot(f.snapshotPath,expectedSnapshotKey(f.indexPath),empty);}});
  assert.equal(await keeper.check(),true,'missing snapshot is rebuilt');
  assert.equal(await keeper.check(),false,'fresh snapshot is left alone');
  f.update('subtitlesBuiltAt','subs-2');
  assert.equal(await keeper.check(),true,'a subtitle index update triggers a rebuild');
  f.update('builtAt','plots-2');
  const [first,second]=await Promise.all([keeper.check(),keeper.check()]);
  assert.deepEqual([first,second,rebuilds],[true,true,3],'concurrent checks share one rebuild');
  f.update('ready','false');
  assert.equal(await keeper.check(),false,'an index that is being prepared is not snapshotted');
 }finally{f.close();}
});

test('the snapshot keeper waits before retrying a failed rebuild of the same index generation',async()=>{
 const f=fixture();
 try{
  let clock=0,attempts=0;const errors=[];
  const keeper=createSnapshotKeeper(f.indexPath,{now:()=>clock,retryAfterMs:1000,log:{error:(...args)=>errors.push(args.join(' '))},
   rebuild:async()=>{attempts++;throw new Error('database is locked');}});
  assert.equal(await keeper.check(),false);
  assert.equal(await keeper.check(),false);
  assert.equal(attempts,1,'no immediate retry');
  f.update('builtAt','plots-2');
  await keeper.check();
  assert.equal(attempts,2,'a new index generation retries at once');
  clock=1000;await keeper.check();
  assert.equal(attempts,3,'the same generation retries after the wait');
  assert.match(errors[0],/database is locked/);
 }finally{f.close();}
});
