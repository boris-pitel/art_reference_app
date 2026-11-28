import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createBrowserCatalogue} from '../core/browse.js';
import {isDocumentary} from '../public/catalogue.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {embed} from '../isearch/model.js';
import {subjectSets,rankSimilar} from '../isearch/similar.js';
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),browser=createBrowserCatalogue(db),groups=browser.groups(),index=new DatabaseSync('data/isearch.sqlite',{readOnly:true}),retrieval=createRetrieval('data/isearch.sqlite.candidates.sqlite');
const cases=JSON.parse(readFileSync('isearch/benchmarks/similarity.json','utf8')).cases,rows=[];
try{
 for(const item of cases){
  const movie=db.prepare('SELECT * FROM movies WHERE id=?').get(groups.workId(item.id)),seed={...movie,workId:groups.workId(item.id),memberIds:groups.members(item.id),similarityMode:'focus',focus:item.focus};
  const eligible=browser.eligible(new URLSearchParams()).filter(candidate=>groups.workId(candidate.id)!==seed.workId&&(candidate.content_type??'film')===(seed.content_type??'film')&&isDocumentary(candidate)===isDocumentary(seed)),start=performance.now();
  const [vector]=await embed([item.focus]),plots=retrieval.relatedPlots(index,seed,eligible,vector),subjects=subjectSets(db,[...seed.memberIds,...plots.docs.map(doc=>doc.movieId)]);
  const result=rankSimilar(seed,vector,plots.docs,eligible,subjects),row={...item,ms:Math.round(performance.now()-start),basis:{...result.basis,focus:true},results:result.results.map(result=>({...result,...db.prepare('SELECT title,year FROM movies WHERE id=?').get(result.id)}))};
  rows.push(row);console.log(JSON.stringify({...row,results:row.results.slice(0,12).map(({excerpt,...result})=>result)}));
 }
 mkdirSync('output/similarity-review',{recursive:true});writeFileSync('output/similarity-review/focus-experiment.json',JSON.stringify(rows,null,2));
}finally{retrieval.close();index.close();db.close();}
