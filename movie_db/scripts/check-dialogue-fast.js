import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile} from 'node:fs/promises';
import {titleGroups} from '../core/title-groups.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {embed} from '../isearch/model.js';
import {rank} from '../isearch/core.js';
const root='data/ai-search-trial-v4-frozen/';
const db=new DatabaseSync(root+'isearch.sqlite',{readOnly:true}),catalogue=new DatabaseSync(root+'movies.sqlite',{readOnly:true});
const movies=catalogue.prepare('SELECT id,title,year,director,country,content_type FROM movies').all(),groups=titleGroups(catalogue,movies);
for(const movie of movies)movie.workId=groups.workId(movie.id);
const retrieval=createRetrieval(root+'isearch.sqlite.candidates.sqlite'),results=[];
try{
 for(const test of [{id:'his-girl-friday-dialogue'},{id:'living-dead-dialogue'},{id:'living-dead-dialogue',query:'There comes one of them now'}]){
  const {id}=test,prepared=JSON.parse(await readFile(root+id+'.json','utf8')),query='"'+(test.query||prepared.query)+'"',started=performance.now(),[vector]=await embed([query]);
  const selected=retrieval.selectDialogue(db,query,movies),response=rank(query,vector,selected.docs,selected.movies,150,{interpretation:selected.interpretation,dialogueCorpus:selected.dialogueCorpus});
  const expected=new Set(prepared.expectedIds.map(id=>groups.workId(id))),i=response.results.findIndex(row=>expected.has(groups.workId(row.id)));
  results.push({id,query,rank:i<0?null:i+1,totalMs:Math.round(performance.now()-started),retrievalMs:selected.stats.ms,top:response.results.slice(0,3)});
 }
 await writeFile('data/ai-search-fast/dialogue.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
}finally{retrieval.close();db.close();catalogue.close();}
