import {mkdirSync,readFileSync,writeFileSync,renameSync,openSync,closeSync,unlinkSync} from 'node:fs';
import {dirname} from 'node:path';
// A rolling 24-hour window is conservative when the provider's reset timezone is unknown.
export function createDailyBudget(path,{limit=1000,priorReserve=500,now=Date.now}={}){
 const windowMs=24*60*60*1000;
 function read(){try{return JSON.parse(readFileSync(path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw new Error('Cannot read request ledger; refusing an uncounted request');return {events:[{at:now(),count:priorReserve,kind:'prior-usage-reserve'}]};}}
 function active(data){return data.events.filter(e=>e.at>now()-windowMs);}
 return {
  snapshot(){const events=active(read()),accounted=events.reduce((n,e)=>n+e.count,0);return {limit,accounted,remaining:Math.max(0,limit-accounted),window:'rolling-24-hours'};},
  consume(){
   mkdirSync(dirname(path),{recursive:true});let lock;
   try{lock=openSync(path+'.lock','wx');}catch{throw new Error('Request counter is locked by another enrichment process');}
   try{
    const data=read();data.events=active(data);const used=data.events.reduce((n,e)=>n+e.count,0);
    if(used>=limit){const error=new Error('Daily OMDb request budget reached; resume when allowance becomes available');error.code='DAILY_BUDGET';throw error;}
    data.events.push({at:now(),count:1,kind:'request'});
    const temp=path+'.tmp';writeFileSync(temp,JSON.stringify(data));renameSync(temp,path);
   }finally{closeSync(lock);unlinkSync(path+'.lock');}
  }
 };
}
