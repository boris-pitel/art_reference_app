import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {host,sitemapUrl,parseSitemap,parseTitle} from './parse.js';
import {validate} from '../../core/validate.js';
import {csv} from '../../core/csv.js';
const data=new URL('../../data/',import.meta.url),cache=new URL('britbox-cache/',data);
async function save(path,value){await writeFile(new URL(path.href+'.tmp'),JSON.stringify(value,null,2));await rename(new URL(path.href+'.tmp'),path);}
export async function collect(options=[]){
 let limit=null,refresh=false;for(let i=0;i<options.length;i++){if(options[i]==='--limit'){limit=Number(options[++i]);if(!Number.isInteger(limit)||limit<1)throw new Error('Invalid limit');}else if(options[i]==='--refresh')refresh=true;else throw new Error('Unknown BritBox option '+options[i]);}
 await mkdir(cache,{recursive:true});let next=0;
 async function get(url,cached=true){
  if(new URL(url).origin!==host)throw new Error('Unexpected source host');const path=new URL(createHash('sha256').update(url).digest('hex')+'.json',cache);
  if(cached&&!refresh)try{const v=JSON.parse(await readFile(path,'utf8'));if(v.url===url&&Date.now()-Date.parse(v.checkedAt)<7*86400000)return v;}catch{}
  for(let attempt=0;attempt<4;attempt++){const start=Math.max(Date.now(),next);next=start+350;await delay(Math.max(0,start-Date.now()));try{
   const response=await fetch(url,{signal:AbortSignal.timeout(45000)});if([404,410].includes(response.status))return {url,status:response.status,html:'',checkedAt:new Date().toISOString()};
   if(!response.ok){if(response.status===429)next=Math.max(next,Date.now()+30000);throw new Error('HTTP '+response.status);}if(new URL(response.url).pathname!==new URL(url).pathname)throw new Error('Unexpected regional/title redirect: '+response.url);
   const value={url,status:response.status,html:await response.text(),checkedAt:new Date().toISOString()};await save(path,value);return value;
  }catch(error){if(attempt===3)throw error;await delay(2000*(attempt+1));}}
 }
 const source=await get(sitemapUrl,false),urls=parseSitemap(source.html),selected=limit?urls.slice(0,limit):urls;await save(new URL('britbox_catalogue.json',data),{sourceUrl:sitemapUrl,checkedAt:source.checkedAt,urls});console.log('BritBox US sitemap: '+urls.length+' film/series pages');
 const records=[],excluded=[],duplicates=[],errors=[];let cursor=0,done=0;
 async function worker(){while(cursor<selected.length){const url=selected[cursor++];try{const value=await get(url);if([404,410].includes(value.status)){excluded.push({url,reason:'HTTP '+value.status});continue;}records.push(validate([parseTitle(value.html,url,value.checkedAt)],{id:'britbox'})[0]);}catch(e){errors.push({url,error:e.message});console.error(url+': '+e.message);}finally{if(++done%50===0||done===selected.length)console.log('BritBox details '+done+'/'+selected.length+'; errors '+errors.length);}}}
 await Promise.all([worker(),worker(),worker()]);const byId=new Map();for(const row of records){if(byId.has(row.providerMovieId))duplicates.push({url:row.sourceUrl,providerMovieId:row.providerMovieId,reason:'Same numeric title ID'});else byId.set(row.providerMovieId,row);}records.splice(0,records.length,...[...byId.values()].sort((a,b)=>a.title.localeCompare(b.title)));
 const complete=!limit&&!errors.length&&records.length+excluded.length+duplicates.length===urls.length,payload={providerId:'britbox',scope:'official-us-sitemap',expectedTotal:urls.length,complete,finishedAt:new Date().toISOString(),records,excluded,duplicates,errors};await save(new URL(limit?'britbox_sample.json':complete?'britbox_movies.json':'britbox_incomplete.json',data),payload);if(complete)await writeFile(new URL('britbox_movies.csv',data),csv(records));console.log('Saved '+records.length+' titles; complete: '+complete);if(errors.length)throw new Error('BritBox incomplete; inspect errors before importing');
}
