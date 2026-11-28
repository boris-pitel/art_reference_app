import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createDvdWorker,createDvdWorkerClient} from '../playback/dvd-worker.js';
test('private DVD worker requires its secret and resolves paths only from registered DVD records',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'frame-dvd-worker-')),databasePath=join(dir,'movies.sqlite'),db=new DatabaseSync(databasePath);
 db.exec("create table movies(id integer,title text);insert into movies values(1,'DVD film');create table synology_files(id integer,movie_id integer,relative_path text);insert into synology_files values(8,1,'Director/Film/VIDEO_TS/VIDEO_TS.IFO');insert into synology_files values(9,1,'Director/Other.mkv');");db.close();
 const workerToken='a'.repeat(64),seen=[],manager={async prepare(row){seen.push(row);return {labels:{4:'English (DVD)'}};},retry(row){seen.push({retry:row.id});},async status(){return [{fileId:8,state:'ready'}];}};
 const server=createDvdWorker({config:{dvdPreparation:{workerToken}},databasePath,manager});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,headers={Authorization:'Bearer '+workerToken,'Content-Type':'application/json'};
 assert.equal((await fetch(base+'/status')).status,403);
 for(const fileId of [999,9])assert.equal((await fetch(base+'/prepare',{method:'POST',headers,body:JSON.stringify({fileId,source:{}})})).status,400);
 const client=createDvdWorkerClient({workerToken,workerPort:server.address().port});const plan=await client.prepare({id:8,relative_path:'forged outside path'},{Id:'source',MediaStreams:[]});assert.equal(plan.labels[4],'English (DVD)');assert.equal(seen[0].relative_path,'Director/Film/VIDEO_TS/VIDEO_TS.IFO');
 client.retry({id:8});await client.prepare({id:8},{Id:'source',MediaStreams:[]});assert.deepEqual(seen[1],{retry:8});assert.equal((await client.status())[0].state,'ready');
});
