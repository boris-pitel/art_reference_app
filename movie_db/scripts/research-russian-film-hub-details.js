import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {parseHtml,all,first,text,hasClass} from '../providers/dafilms/html.js';
import {searchText} from '../public/catalogue.js';
const root='output/russian-film-hub';await mkdir(root+'/details',{recursive:true});
const films=JSON.parse(await readFile(root+'/catalogue.json','utf8'));
const catalogue=JSON.parse(await readFile(root+'/frame-candidates.json','utf8'));
const key=s=>searchText(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}]/gu,'').replace(/^the/,'');
let cursor=0,done=0;const rows=[],errors=[];
let lastRequest=0;
async function worker(){for(;;){const index=cursor++;if(index>=films.length)return;const f=films[index],file=root+'/details/'+new URL(f.url).pathname.split('/').filter(Boolean).at(-1)+'.html';
 try{
 let html;try{html=await readFile(file,'utf8');}catch{
  const wait=Math.max(0,lastRequest+1500-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));lastRequest=Date.now();
  const r=await fetch(f.url,{signal:AbortSignal.timeout(25000)});
  if(r.status===429){console.log(JSON.stringify({pausedForRateLimit:true,retryAfter:r.headers.get('retry-after')}));throw Error('RATE_LIMIT_STOP');}
  if(!r.ok)throw Error('HTTP '+r.status);html=await r.text();await writeFile(file,html);
 }
 const doc=parseHtml(html),fields={};
 for(const field of all(doc,n=>hasClass(n,'custom_fields')))fields[text(first(field,n=>hasClass(n,'variante')))]=text(first(field,n=>hasClass(n,'valor')));
 const directors=all(doc,n=>n.attrs.itemprop==='director').map(n=>first(n,x=>x.tag==='meta'&&x.attrs.itemprop==='name')?.attrs.content).filter(Boolean);
 const links=all(doc,n=>n.tag==='tr').map(n=>({href:first(n,x=>x.tag==='a'&&x.attrs.href?.includes('russianfilmhub.com/links/'))?.attrs.href,cells:all(n,x=>x.tag==='td').map(text)})).filter(x=>x.href);
 const originalTitle=fields['Original title']||'',names=new Set([key(f.title),key(originalTitle)]);
 const candidates=catalogue.movies.filter(m=>names.has(key(m.title))&&Math.abs(m.year-f.year)<=1);
 const verified=candidates.filter(m=>directors.some(d=>String(m.director||'').split(/[,;]/).some(md=>key(md)===key(d))));
 const synopsis=text(first(doc,n=>n.attrs.itemprop==='description'));
 rows[index]={...f,originalTitle,directors,links,synopsis,matched:verified.length?verified:candidates,state:verified.length?'title-year-director-match':candidates.length?'title-year-needs-review':'not-found-by-titles'};
 }catch(e){errors.push({...f,error:e.message});if(e.message==='RATE_LIMIT_STOP'){cursor=films.length;break;}}
 done++;if(done%25===0)console.log(JSON.stringify({checked:done,total:films.length,errors:errors.length}));
 }}
await worker();
const result={at:new Date().toISOString(),total:films.length,checked:rows.filter(Boolean).length,errors,counts:{},rows:rows.filter(Boolean)};
for(const r of result.rows)result.counts[r.state]=(result.counts[r.state]||0)+1;
await writeFile(root+'/comparison.json',JSON.stringify(result,null,2));
console.log(JSON.stringify({total:result.total,checked:result.checked,errors:errors.length,counts:result.counts,missingSample:result.rows.filter(r=>r.state==='not-found-by-titles').slice(0,20).map(r=>({title:r.title,year:r.year,directors:r.directors,links:r.links.length}))}));
