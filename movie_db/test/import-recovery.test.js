import test from 'node:test';
import assert from 'node:assert/strict';
import {importFailure,recoveryDecision,superviseImport} from '../subtitles/import-recovery.js';

test('recovery distinguishes quota, rate limits, transient failures and errors needing attention',()=>{
 assert.equal(importFailure({status:406}).kind,'quota');
 assert.equal(importFailure({status:429,retryAfterMs:90000}).retryAfterMs,90000);
 for(const error of [{status:503},{status:408},{code:'ECONNRESET'},{errcode:5},new Error('worker stopped')])assert.equal(importFailure(error).retryable,true);
 for(const error of [{status:401},{status:403},{code:'ENOSPC'},{code:'EACCES'},{errcode:11}])assert.equal(importFailure(error).exitCode,78);
 assert.equal(recoveryDecision(null,73,1).state,'already-running');
 assert.equal(recoveryDecision(null,78,1).state,'action-required');
 assert.equal(recoveryDecision({state:'paused'},0,1).state,'paused');
});

test('quota waits for the UTC reset and Retry-After is a minimum delay',()=>{
 const now=Date.parse('2026-11-11T18:00:00Z');
 const quota=recoveryDecision({state:'quota-reached',quota:{resetTime:'2026-11-11T23:59:59Z'}},0,1,now);
 assert.equal(quota.delayMs,Date.parse('2026-11-12T00:00:29Z')-now);
 assert.equal(recoveryDecision({recovery:{kind:'quota'}},0,1,now).delayMs,6*3600000+30000);
 assert.equal(recoveryDecision({recovery:{retryAfterMs:180000}},0,1,now).delayMs,180000);
 assert.equal(recoveryDecision(null,1,7,now).delayMs,900000);
 assert.equal(recoveryDecision(null,1,8,now).action,'stop');
});

function harness(initial,runs){
 let current=initial,index=0,time=Date.parse('2026-11-11T18:00:00Z');
 const waits=[],states=[];
 return {waits,states,get runs(){return index;},
  options:{readStatus:async()=>current,writeStatus:async s=>{states.push(s);},now:()=>time,
   wait:async ms=>{waits.push(ms);time+=ms;},
   run:async()=>{const next=runs[index++];assert.ok(next,'Unexpected worker restart');current=next.status;return {pid:next.pid||100+index,code:next.code??1};}}};
}

test('a crashed worker restarts from the checkpoint, then stops when the queue completes',async()=>{
 const h=harness({totals:{indexed:4}},[
  {status:{pid:101,state:'paused-on-error',totals:{indexed:5}}},
  {code:0,status:{pid:102,state:'queue-complete',totals:{indexed:6}}},
 ]);
 assert.equal(await superviseImport(h.options),'queue-complete');
 assert.equal(h.runs,2);assert.deepEqual(h.waits,[30000]);
});

test('repeated crashes with stale status back off and stop after eight attempts',async()=>{
 const old={pid:999,state:'queue-complete',totals:{indexed:1000}};
 const h=harness(old,Array.from({length:8},()=>({status:old})));
 assert.equal(await superviseImport(h.options),'action-required');
 assert.equal(h.runs,8);assert.deepEqual(h.waits,[30000,60000,120000,240000,480000,900000,900000]);
});

test('new progress resets the consecutive failure count',async()=>{
 const h=harness({totals:{indexed:0}},[
  ...Array.from({length:7},(_,i)=>({status:{pid:101+i,state:'paused-on-error',totals:{indexed:0}}})),
  {status:{pid:108,state:'paused-on-error',totals:{indexed:1}}},
  {code:0,status:{pid:109,state:'queue-complete',totals:{indexed:2}}},
 ]);
 assert.equal(await superviseImport(h.options),'queue-complete');
 assert.equal(h.waits.at(-1),30000);
});

test('a previous quota pause waits before spawning and manual stop prevents a restart',async()=>{
 const h=harness({state:'quota-reached',quota:{resetTime:'2026-11-11T19:00:00Z'}},[]);
 let stopped=false;
 h.options.stopping=()=>stopped;
 h.options.wait=async ms=>{h.waits.push(ms);stopped=true;};
 assert.equal(await superviseImport(h.options),'paused');assert.equal(h.runs,0);assert.deepEqual(h.waits,[3630000]);
});

test('a worker hitting quota waits and resumes rather than exhausting failure retries',async()=>{
 const h=harness(null,[
  {code:0,status:{pid:101,state:'quota-reached',quota:{resetTime:'2026-11-11T19:00:00Z'}}},
  {code:0,status:{pid:102,state:'queue-complete'}},
 ]);
 assert.equal(await superviseImport(h.options),'queue-complete');assert.deepEqual(h.waits,[3630000]);
});
