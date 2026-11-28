import {readFile,writeFile} from 'node:fs/promises';
import {rankOf} from './evidence.js';
const root='data/ai-search-trial/';
const result=JSON.parse(await readFile(root+'gpu-results.json','utf8'));
const cases=JSON.parse(await readFile(new URL('./cases.json',import.meta.url),'utf8'));
const median=values=>{const sorted=[...values].sort((a,b)=>a-b),n=sorted.length;return n?(sorted[Math.floor((n-1)/2)]+sorted[Math.ceil((n-1)/2)])/2:null;};
const rows=[];
for(const row of result.cases){
 const prepared=JSON.parse(await readFile(root+row.id+'.json','utf8'));
 const expanded=JSON.parse(await readFile(root+row.id+'.expanded.json','utf8'));
 const label=cases.find(item=>item.id===row.id);
 rows.push({id:row.id,title:label.title,cohort:row.cohort||'pilot',priorManualEnrichment:row.priorManualEnrichment,
  baselineRank:row.baselineRank,expandedRank:rankOf(expanded.candidates,prepared.expectedIds),aiRank:row.aiRank,
  inferenceSeconds:row.inferenceMs/1000,wallSeconds:row.wallMs/1000,correctTop1Reason:row.aiRank===1?row.top[0].reason:null});
}
const scores=selected=>({count:selected.length,top1:selected.filter(row=>row.aiRank===1).length,top5:selected.filter(row=>row.aiRank!==null&&row.aiRank<=5).length,baselineTop5:selected.filter(row=>row.baselineRank!==null&&row.baselineRank<=5).length,expandedTop5:selected.filter(row=>row.expandedRank!==null&&row.expandedRank<=5).length,medianModelSeconds:median(selected.map(row=>row.inferenceSeconds)),medianWallSeconds:median(selected.map(row=>row.wallSeconds))});
const summary={protocol:result.protocol,protocolHash:result.protocolHash,model:result.model,digest:result.digest,completed:rows.length,all:scores(rows),heldOut:scores(rows.filter(row=>row.cohort==='held-out')),withoutManualEnrichment:scores(rows.filter(row=>!row.priorManualEnrichment)),rows,limits:['20 positive cases, 5 used for development; not a representative blind benchmark.','Both retrieval and ranking changed; expandedRank measures the retrieval stage separately.','Model reasons can echo mistaken query details or overstate weak matches; inspect before using as explanations.','Pilot cache reuse affects wall time; held-out timings are fresh. Baseline preparation time includes evidence export.']};
await writeFile(root+'summary.json',JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary,null,2));
