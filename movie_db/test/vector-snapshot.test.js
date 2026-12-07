import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readVectorSnapshot,writeVectorSnapshot} from '../isearch/vector-snapshot.js';

const state={dimensions:3,maxMovieId:9,totalMovies:2,
 vectors:Int8Array.from([1,-2,3,4,5,-6,7,8,9]),ids:Uint32Array.from([1,2,3]),movieIds:Uint32Array.from([4,9,4]),
 sourceRows:Float64Array.from([10,11,12]),subtitles:Uint8Array.from([0,1,1]),scales:Float64Array.from([.5,.25,.125])};

test('vector snapshots round-trip when reads, writes and hashing are split into chunks',()=>{
 const dir=mkdtempSync(join(tmpdir(),'frame-snapshot-'));
 try{
  const path=join(dir,'vectors');
  // Odd tiny chunks exercise the same loop that keeps real snapshots under Node's 2 GiB I/O limit.
  writeVectorSnapshot(path,'k1',state,{chunkBytes:7});
  for(const chunkBytes of [5,1<<30]){
   const loaded=readVectorSnapshot(path,'k1',{chunkBytes});
   assert.ok(loaded);
   for(const name of ['vectors','ids','movieIds','sourceRows','subtitles','scales'])assert.deepEqual([...loaded[name]],[...state[name]],name);
   assert.deepEqual([loaded.dimensions,loaded.maxMovieId,loaded.totalMovies],[3,9,2]);
  }
  assert.equal(readVectorSnapshot(path,'other-generation'),null);
  const bytes=readFileSync(path);bytes[bytes.length-1]^=1;writeFileSync(path,bytes);
  assert.equal(readVectorSnapshot(path,'k1',{chunkBytes:5}),null);
  assert.equal(readVectorSnapshot(join(dir,'missing'),'k1'),null);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
