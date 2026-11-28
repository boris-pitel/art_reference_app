// Offline candidate preparation. No expected answer is exported to the ranker.
import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {titleGroups} from '../../core/title-groups.js';
import {createRetrieval} from '../../isearch/retrieval.js';
import {embed} from '../../isearch/model.js';
import {hash} from './evidence.js';
const source='data/ai-search-trial-v4-frozen/',destination='data/ai-search-fast/';
await mkdir(destination,{recursive:true});
const cases=JSON.parse(await readFile('experiments/search-ai/cases-v4.json','utf8'));
const catalogue=new DatabaseSync(source+'movies.sqlite',{readOnly:true}),index=new DatabaseSync(source+'isearch.sqlite',{readOnly:true});
const movies=catalogue.prepare('SELECT id,title,year,director,country,content_type FROM movies ORDER BY id').all(),byId=new Map(movies.map(row=>[row.id,row]));
const groups=titleGroups(catalogue,movies);for(const movie of movies)movie.workId=groups.workId(movie.id);
const retrieval=createRetrieval(source+'isearch.sqlite.candidates.sqlite'),input=[],audit=[];
try{
 for(const item of cases){
  const original=JSON.parse(await readFile(source+item.id+'.json','utf8')),started=performance.now(),[vector]=await embed([item.query]);
  const plots=retrieval.selectPlots(index,item.query,vector,movies),pool=new Map();
  // The old pool is protected independently of the new plot budget.
  for(const row of original.candidates)pool.set(groups.workId(row.id),{...row,plot:row.plot.slice(0,2400),route:'baseline'});
  for(const row of plots.candidates){
   const work=groups.workId(row.id);if(pool.has(work))continue;
   const movie=byId.get(row.id);pool.set(work,{id:row.id,title:movie.title,year:movie.year,director:movie.director,plot:row.plot.slice(0,2400),route:row.route});
  }
  const candidates=[...pool.values()].map(({id,title,year,director,plot,route})=>({id,title,year,director,plot,route}));
  input.push({id:item.id,query:item.query,candidates});
  const expectedWorks=new Set(original.expectedIds.map(id=>groups.workId(id)));
  audit.push({id:item.id,expectedIds:original.expectedIds,expectedWorks:[...expectedWorks],baselineRank:original.baselineRank,baselineMs:original.baselineMs,candidates:candidates.length,recalled:candidates.some(row=>expectedWorks.has(groups.workId(row.id))),retrievalMs:Math.round(performance.now()-started)});
  console.log(JSON.stringify(audit.at(-1)));
 }
 await writeFile(destination+'input.json',JSON.stringify(input));
 await writeFile(destination+'audit.json',JSON.stringify({inputHash:hash(input),cases:audit},null,2));
}finally{retrieval.close();index.close();catalogue.close();}
