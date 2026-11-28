import {DatabaseSync} from 'node:sqlite';
import {writeFile} from 'node:fs/promises';
import {titleGroups} from '../core/title-groups.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {embed} from '../isearch/model.js';
import {rank} from '../isearch/core.js';
const catalogue=new DatabaseSync('data/movies.sqlite',{readOnly:true}),index=new DatabaseSync('data/isearch.sqlite',{readOnly:true});
const movies=catalogue.prepare('SELECT id,title,year,director,country FROM movies').all(),groups=titleGroups(catalogue,movies),byId=new Map(movies.map(movie=>[movie.id,movie]));
for(const movie of movies)movie.workId=groups.workId(movie.id);
const retrieval=createRetrieval('data/isearch.sqlite.candidates.sqlite'),results=[];
try{
 const metadata=Object.fromEntries(index.prepare('SELECT key,value FROM metadata').all().map(row=>[row.key,row.value]));retrieval.syncPlots(index,metadata);
 for(const query of ['uncle','uncle']){
  const started=performance.now();console.log('Searching plot index for '+query);const [vector]=await embed([query]),embedded=performance.now();
  const selected=retrieval.selectTopic(index,query,vector,movies),response=rank(query,vector,selected.docs,selected.movies,150,{interpretation:selected.interpretation});
  const row={query,totalMs:Math.round(performance.now()-started),embedMs:Math.round(embedded-started),retrieval:selected.stats,matched:response.matched,top:response.results.slice(0,10).map(row=>({...row,title:byId.get(row.id).title}))};
  results.push(row);console.log(JSON.stringify(row));await writeFile('output/uncle-topic-search.json',JSON.stringify(results,null,2));
 }
}finally{retrieval.close();index.close();catalogue.close();}
