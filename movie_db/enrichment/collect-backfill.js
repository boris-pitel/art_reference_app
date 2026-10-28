// Collect explicit public archive memberships and refresh missing descriptions.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {parseDetails as dafilms} from '../providers/dafilms/parse.js';
import {parseDetails as criterion} from '../providers/criterion/parse.js';
import {parseHtml,all,text} from '../providers/dafilms/html.js';
await mkdir('data/backfill/pages',{recursive:true});
async function get(url){const path=`data/backfill/pages/${createHash('sha256').update(url).digest('hex')}.json`;try{return JSON.parse(await readFile(path,'utf8'));}catch{}const response=await fetch(url,{signal:AbortSignal.timeout(25000)});const result={url,status:response.status,html:await response.text(),checkedAt:new Date().toISOString()};await writeFile(path,JSON.stringify(result));if(!response.ok)throw new Error(`HTTP ${response.status}`);return result;}
const genres=['animation','comedy','coming-of-age','crime','documentary','drama','experimental','family','horror','musical','road_movie','romance','short','silent','thriller','war'];
const memberships=new Map(),errors=[];
for(const slug of genres){const url=`https://klassiki.online/genre/${slug}/`;try{let next=url;const seen=new Set();while(next&&!seen.has(next)){seen.add(next);const page=await get(next),doc=parseHtml(page.html);const heading=all(doc,n=>n.tag==='h1').map(text).join(' ');if(!/^Genre\s*:/i.test(heading))throw new Error('Missing genre archive heading');
 for(const a of all(doc,n=>n.tag==='a'&&/^https:\/\/klassiki\.online\/film\/[^/]+\/$/.test(n.attrs.href??''))){const path=new URL(a.attrs.href).pathname.replace('/film/','').replace(/\/$/,'');const item=memberships.get(path)??{watchPath:`/${path}`,genres:[],pages:[],sourceUrl:url};const label=heading.replace(/^(Genre|Archives)\s*:?\s*/i,'').replace(/\s*Archives$/i,'').trim();if(!item.genres.includes(label))item.genres.push(label);if(!item.pages.includes(next))item.pages.push(next);memberships.set(path,item);}
 next=all(doc,n=>n.tag==='a'&&(n.attrs.rel==='next'||/next page/i.test(n.attrs['aria-label']??'')))[0]?.attrs.href??null;}
 console.log(slug,memberships.size);}catch(e){errors.push({url,error:e.message});}}
await writeFile('data/backfill/klassiki-genres.json',JSON.stringify([...memberships.values()],null,2));
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true});const rows=db.prepare("SELECT m.*,p.provider_id,p.provider_movie_id,p.source_url FROM movies m JOIN provider_movies p ON p.movie_id=m.id WHERE m.description IS NULL OR TRIM(m.description)=''").all();db.close();
const refreshed=[];const catalogue=JSON.parse(await readFile('data/criterion_catalogue.json','utf8'));const items=catalogue.items??catalogue.records??[];
for(const row of rows){try{if(!['criterion','dafilms'].includes(row.provider_id))throw new Error('Source requires API-specific refresh');let url=row.source_url;let item={id:row.provider_movie_id,url,title:row.title};if(row.provider_id==='criterion'){item=items.find(i=>i.mediaid===row.provider_movie_id);if(!item)throw new Error('Catalogue identity unavailable');url=item.url??item.link??row.source_url;if(url.endsWith('/all-films'))throw new Error('Detail URL unavailable');}
 const page=await get(url);const record=(row.provider_id==='dafilms'?dafilms:criterion)(page.html,item,page.checkedAt);if(!record.description)throw new Error('Official detail page still contains no description');refreshed.push({row,status:'matched',values:{description:record.description},sourceId:row.provider_movie_id,sourceUrl:url,evidence:{checkedAt:page.checkedAt,method:'provider detail parser with identity validation'}});
 }catch(e){errors.push({provider:row.provider_id,id:row.id,title:row.title,url:row.source_url,error:e.message});}}
await writeFile('data/backfill/refreshed-plots.json',JSON.stringify(refreshed,null,2));await writeFile('data/backfill/collection-errors.json',JSON.stringify(errors,null,2));console.log({archives:memberships.size,plots:refreshed.length,errors:errors.length});
