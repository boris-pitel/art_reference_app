import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDailyBudget} from '../enrichment/request-budget.js';
import {selectBatch,fingerprint} from '../enrichment/bulk-plots.js';
import {createOmdb} from '../enrichment/omdb.js';
test('persistent budget includes earlier reserve, survives restart and releases after 24 hours',()=>{
 const dir=mkdtempSync(join(tmpdir(),'omdb-budget-'));let time=1000;
 try{const path=join(dir,'usage.json'),options={limit:3,priorReserve:1,now:()=>time};
  createDailyBudget(path,options).consume();const budget=createDailyBudget(path,options);assert.equal(budget.snapshot().remaining,1);budget.consume();
  assert.throws(()=>budget.consume(),error=>error.code==='DAILY_BUDGET');assert.equal(budget.snapshot().remaining,0);
  time+=24*60*60*1000+1;assert.equal(budget.snapshot().remaining,3);budget.consume();assert.equal(budget.snapshot().remaining,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('cached OMDb responses do not consume the persistent request budget',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'omdb-budget-cache-'));let consumed=0;
 try{const adapter=createOmdb(dir,'test-key',async()=>({ok:true,json:async()=>({Response:'False',Error:'Movie not found!'})}),{dailyBudget:{consume(){consumed++;},snapshot(){return {};}}});
  const row={title:'Film',year:2000};await adapter.lookup(row);await adapter.lookup(row);assert.equal(consumed,1);assert.equal(adapter.requests,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('bulk selection skips unchanged attempted titles and shares batches across providers',()=>{
 const rows=[{id:1,title:'A',provider_id:'a'},{id:2,title:'B',provider_id:'a'},{id:3,title:'C',provider_id:'b'}];
 assert.deepEqual(selectBatch(rows,{},2).map(r=>r.id),[1,3]);
 assert.deepEqual(selectBatch(rows,{[fingerprint(rows[0])]:{status:'needs-review'}},2).map(r=>r.id),[2,3]);
 assert.notEqual(fingerprint(rows[0]),fingerprint({...rows[0],description:'Updated'}));
});
