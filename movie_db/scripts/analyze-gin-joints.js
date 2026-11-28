import {DatabaseSync} from 'node:sqlite';
import {writeFile} from 'node:fs/promises';
import {createRetrieval} from '../isearch/retrieval.js';
import {embed} from '../isearch/model.js';
import {rank,normalize,dot} from '../isearch/core.js';
import {searchDialogueEvidence} from '../isearch/dialogue.js';
const cat=new DatabaseSync('data/movies.sqlite',{readOnly:true}),index=new DatabaseSync('data/isearch.sqlite',{readOnly:true});
const movies=cat.prepare('SELECT id,title,year,country,director,content_type,genres_json FROM movies').all(),byId=new Map(movies.map(m=>[m.id,m]));
const retrieval=createRetrieval('data/isearch.sqlite.candidates.sqlite'),report=[];
try{
 for(const query of ['"of all gin joints in the world she had to walk in into mine"','"of all the gin joints in all the towns in all the world she walks into mine"']){
  const [vector]=await embed([query]),found=retrieval.selectDialogue(index,query,movies),evidence=searchDialogueEvidence(query,found.interpretation.terms,found.docs,normalize,found.dialogueCorpus);
  const {results}=rank(query,vector,found.docs,found.movies,30,{interpretation:found.interpretation,dialogueCorpus:found.dialogueCorpus});
  const details=results.map(r=>{const docs=found.docs.filter(d=>d.movieId===r.id&&evidence.has(d)).map(d=>({startMs:d.startMs,endMs:d.endMs,excerpt:d.excerpt,text:d.text,semantic:dot(vector,d.vector),dialogue:evidence.get(d)}));return {...r,movie:byId.get(r.id),passages:docs};});
  report.push({query,terms:found.interpretation.terms,stats:found.stats,frequency:Object.fromEntries(found.dialogueCorpus.frequency),results:details});
 }
 await writeFile('output/gin-joints-analysis.json',JSON.stringify(report,null,2));
 console.log(JSON.stringify(report.map(r=>({...r,results:r.results.map(x=>({title:x.movie.title,year:x.movie.year,id:x.id,score:x.score,reasons:x.reasons,passages:x.passages.map(p=>({startMs:p.startMs,semantic:p.semantic,bonus:p.dialogue.bonus,reason:p.dialogue.reason,excerpt:p.excerpt}))}))})),null,2));
}finally{retrieval.close();index.close();cat.close();}
