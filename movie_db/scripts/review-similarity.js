import {DatabaseSync} from 'node:sqlite';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {titleGroups} from '../core/title-groups.js';
const root=fileURLToPath(new URL('..',import.meta.url));
const benchmark=JSON.parse(await readFile(resolve(root,'isearch/benchmarks/similarity.json'),'utf8'));
const label=process.argv.find(arg=>arg.startsWith('--label='))?.slice(8)||'current';
if(!/^[a-z0-9-]+$/i.test(label))throw new Error('Invalid report label');
const db=new DatabaseSync(resolve(root,'data/movies.sqlite'),{readOnly:true});
const groups=titleGroups(db,db.prepare('SELECT id,title,year,director FROM movies').all());
const rows=[];
try{
 for(const item of benchmark.cases){
  const start=performance.now(),response=await fetch(`http://127.0.0.1:4318/api/movies/${item.id}/similar?mode=story`,{signal:AbortSignal.timeout(65000)}),data=await response.json();
  if(!response.ok)throw new Error(item.title+': '+data.error);
  const title=id=>db.prepare('SELECT title,year FROM movies WHERE id=?').get(id);
  const comparisons=item.comparisons.map(pair=>{const rank=id=>{const index=data.results.findIndex(result=>groups.workId(result.id)===groups.workId(id));return index<0?null:index+1;};
   const preferredRank=rank(pair.preferred),otherRank=rank(pair.other);
   return {...pair,preferredFilm:title(pair.preferred),otherFilm:title(pair.other),preferredRank,otherRank,
    outcome:preferredRank===null&&otherRank===null?'neither in top 24':preferredRank!==null&&(otherRank===null||preferredRank<otherRank)?'proposed preference met':'proposed preference not met'};});
  rows.push({...item,ms:Math.round(performance.now()-start),basis:data.basis,retrieval:data.retrieval,results:data.results.map(({id,title,year,score,reasons,excerpt})=>({id,title,year,score,reasons,excerpt})),comparisons});
  console.log(JSON.stringify({title:item.title,ms:rows.at(-1).ms,top5:data.results.slice(0,5).map(result=>result.title),comparisons}));
 }
 const folder=resolve(root,'output/similarity-review');await mkdir(folder,{recursive:true});
 const report={label,generatedAt:new Date().toISOString(),reviewStatus:benchmark.reviewStatus,cases:rows};
 await writeFile(resolve(folder,label+'.json'),JSON.stringify(report,null,2));
 const lines=['# Film similarity review: '+label,'',benchmark.reviewStatus+'. These comparisons are hypotheses, not approved relevance labels.','',
  'For each film, mark suggestions **strong**, **reasonable**, or **misleading** and explain why. Numerical scores are ranking signals, not probabilities.',''];
 for(const row of rows){lines.push('## '+row.title+' ('+row.year+')','',row.focus,'',
  '| Rank | Recommendation | Your judgment | Reason |','| --- | --- | --- | --- |',
  ...row.results.slice(0,10).map((result,i)=>`| ${i+1} | ${result.title.replaceAll('|','/')} (${result.year}) | | |`),'',
  ...row.comparisons.map(pair=>`- Proposed comparison: **${pair.preferredFilm.title}** (rank ${pair.preferredRank??'outside top 24'}) above **${pair.otherFilm.title}** (rank ${pair.otherRank??'outside top 24'}). ${pair.reason}`),'');}
 await writeFile(resolve(folder,label+'.md'),lines.join('\n'));
}finally{db.close();}
