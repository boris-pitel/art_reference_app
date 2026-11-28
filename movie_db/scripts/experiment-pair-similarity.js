import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createBrowserCatalogue} from '../core/browse.js';
import {isDocumentary} from '../public/catalogue.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {subjectSets,rankSimilar,plotReference} from '../isearch/similar.js';
import {embed} from '../isearch/model.js';
import {pairScores} from './similarity-experiments/pair-model.js';
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),index=new DatabaseSync('data/isearch.sqlite',{readOnly:true});
const browser=createBrowserCatalogue(db),groups=browser.groups(),retrieval=createRetrieval('data/isearch.sqlite.candidates.sqlite'),cases=JSON.parse(readFileSync('isearch/benchmarks/similarity.json','utf8')).cases,rows=[];
try{
 for(const item of cases){
  const movie=db.prepare('SELECT * FROM movies WHERE id=?').get(groups.workId(item.id)),seed={...movie,workId:groups.workId(item.id),memberIds:groups.members(item.id)};
  const eligible=browser.eligible(new URLSearchParams()).filter(candidate=>groups.workId(candidate.id)!==seed.workId&&(candidate.content_type??'film')===(seed.content_type??'film')&&isDocumentary(candidate)===isDocumentary(seed));
  const sourceSubjects=subjectSets(db,seed.memberIds),reference=plotReference(index,seed,sourceSubjects),[vector]=await embed([reference.text]),plots=retrieval.relatedPlots(index,seed,eligible,vector);
  const subjects=subjectSets(db,[...seed.memberIds,...plots.docs.map(doc=>doc.movieId)]),ranked=rankSimilar(seed,vector,plots.docs,eligible,subjects,{limit:100});
  const candidates=ranked.results,passages=candidates.map(result=>plots.docs.find(doc=>doc.movieId===result.id&&doc.excerpt.startsWith(result.excerpt.slice(0,300)))?.excerpt||result.excerpt),narrative=plotReference(index,seed,new Map()).text,start=performance.now();
  const scores=await pairScores(narrative,passages);
  const result=candidates.map((candidate,i)=>({...candidate,...db.prepare('SELECT title,year FROM movies WHERE id=?').get(candidate.id),pairScore:scores[i],combined:.8*scores[i]+.2*candidate.score})).sort((a,b)=>b.combined-a.combined);
  const row={...item,ms:Math.round(performance.now()-start),results:result};rows.push(row);console.log(JSON.stringify({...row,results:result.slice(0,12).map(({excerpt,...result})=>result)}));
 }
 mkdirSync('output/similarity-review',{recursive:true});writeFileSync('output/similarity-review/balanced-pair-experiment.json',JSON.stringify(rows,null,2));
}finally{retrieval.close();db.close();index.close();}
