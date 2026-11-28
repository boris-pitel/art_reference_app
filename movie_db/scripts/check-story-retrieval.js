// Fixed 30-case local evaluation. Expected IDs are used only after retrieval/ranking.
import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile} from 'node:fs/promises';
import {titleGroups} from '../core/title-groups.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {embed} from '../isearch/model.js';
import {scoreStoryPairs} from '../isearch/story-ranker.js';
const root='data/ai-search-trial-v4-frozen/';
const cases=JSON.parse(await readFile('experiments/search-ai/cases-v4.json','utf8'));
const catalogue=new DatabaseSync(root+'movies.sqlite',{readOnly:true}),index=new DatabaseSync(root+'isearch.sqlite',{readOnly:true});
const movies=catalogue.prepare('SELECT id,title,year,director,country,content_type FROM movies ORDER BY title COLLATE NOCASE,id').all(),groups=titleGroups(catalogue,movies);
for(const movie of movies)movie.workId=groups.workId(movie.id);
const retrieval=createRetrieval(root+'isearch.sqlite.candidates.sqlite'),rows=[];
try{
 for(const item of cases){
  const prepared=JSON.parse(await readFile(root+item.id+'.json','utf8'));
  const expected=new Set(prepared.expectedIds),started=performance.now(),[vector]=await embed([item.query]);
  const found=retrieval.selectPlots(index,item.query,vector,movies,{limit:400});
  const candidates=found.candidates.filter(row=>row.plot.trim()&&!/^Subjects:/i.test(row.plot)).slice(0,200);
  const retrieved=performance.now(),scores=await scoreStoryPairs(item.query,candidates.map(row=>`Title: ${movies.find(movie=>movie.id===row.id)?.title}\nPlot: ${row.plot}`));
  const ranked=candidates.map((row,i)=>({...row,rerankScore:scores[i]})).sort((a,b)=>b.rerankScore-a.rerankScore||b.score-a.score);
  const rank=list=>{const position=list.findIndex(row=>expected.has(row.id)||prepared.expectedIds.some(id=>groups.workId(id)===groups.workId(row.id)));return position<0?null:position+1;};
  const row={id:item.id,title:item.title,cohort:item.cohort||'original',baseline:prepared.baselineRank,plotRank:rank(candidates),rerank:rank(ranked),retrievalMs:Math.round(retrieved-started),rerankMs:Math.round(performance.now()-retrieved),candidates:ranked.length,top:ranked.slice(0,15).map(candidate=>({...candidate,title:movies.find(movie=>movie.id===candidate.id)?.title}))};
  rows.push(row);await writeFile('data/story-retrieval-evaluation.json',JSON.stringify(rows,null,2));
  await writeFile(root+item.id+'.story-candidates.json',JSON.stringify({query:item.query,candidates:ranked},null,2));
  console.log(JSON.stringify({...row,top:undefined}));
 }
}finally{retrieval.close();index.close();catalogue.close();}
