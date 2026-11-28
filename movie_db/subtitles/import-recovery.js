export function importFailure(error){
 const status=Number(error.status);
 if(status===406)return {kind:'quota',retryable:true,exitCode:0,resetTime:error.resetTime};
 if(status===429)return {kind:'rate-limit',retryable:true,exitCode:0,retryAfterMs:error.retryAfterMs};
 const permanent=['ENOSPC','EACCES','EPERM','SQLITE_CORRUPT','SQLITE_NOTADB'].includes(error.code)||
  [11,26].includes(error.errcode)||(status>=400&&status<500&&![408,425].includes(status));
 return {kind:permanent?'action-required':'temporary-error',retryable:!permanent,exitCode:permanent?78:1};
}

export function recoveryDecision(status,exitCode,failures,now=Date.now()){
 if(exitCode===73)return {action:'stop',state:'already-running'};
 if(exitCode===78||status?.recovery?.retryable===false)return {action:'stop',state:'action-required'};
 if(status?.state==='queue-complete')return {action:'stop',state:'queue-complete'};
 if(status?.state==='paused')return {action:'stop',state:'paused'};
 if(status?.state==='quota-reached'||status?.recovery?.kind==='quota'){
  const reset=Date.parse(status?.recovery?.resetTime||status?.quota?.resetTime);
  // With no future reset supplied, wait for the next UTC day rather than polling downloads.
  const next=Number.isFinite(reset)&&reset>now?reset:Math.floor(now/86400000)*86400000+86400000;
  return {action:'wait',state:'waiting-for-quota',delayMs:next-now+30000};
 }
 if(failures>=8)return {action:'stop',state:'action-required',reason:'Eight consecutive failures without progress'};
 const backoff=Math.min(900000,30000*2**Math.max(0,failures-1));
 return {action:'wait',state:'retrying',delayMs:Math.max(backoff,Number(status?.recovery?.retryAfterMs)||0)};
}

const progress=status=>Object.values(status?.totals||{}).reduce((sum,value)=>sum+Number(value||0),0);
export async function superviseImport({run,readStatus,writeStatus,wait,stopping=()=>false,now=Date.now}){
 let previous=await readStatus(),failures=0;
 if(previous?.state==='quota-reached'){
  const reset=Date.parse(previous.quota?.resetTime);
  if(reset>now()){
   const decision=recoveryDecision(previous,0,0,now());
   await writeStatus({...decision,failures,nextAttemptAt:new Date(now()+decision.delayMs).toISOString()});
   await wait(decision.delayMs);
  }
 }
 while(!stopping()){
  await writeStatus({state:'starting',failures});
  const result=await run();
  // Ignore a stale status file left by an earlier process that died at startup.
  const candidate=await readStatus(),status=candidate?.pid===result.pid?candidate:null;
  if(stopping())break;
  failures=progress(status)>progress(previous)?1:failures+1;
  const decision=recoveryDecision(status,result.code,failures,now());
  await writeStatus({...decision,failures,workerPid:result.pid,lastExitCode:result.code,
   ...(decision.action==='wait'?{nextAttemptAt:new Date(now()+decision.delayMs).toISOString()}:{}),
   ...(status?.detail?{detail:status.detail}:{})});
  if(decision.action==='stop')return decision.state;
  if(decision.state==='waiting-for-quota')failures=0;
  previous=status||previous;
  await wait(decision.delayMs);
 }
 await writeStatus({state:'paused',failures});return 'paused';
}
