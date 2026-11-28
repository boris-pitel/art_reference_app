import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createBrowserCatalogue} from '../core/browse.js';
import {isDocumentary} from '../public/catalogue.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {subjectSets,rankSimilar,plotReference} from '../isearch/similar.js';
import {openPlotVectors,cleanPlotCandidates} from './similarity-experiments/plot-vectors.js';
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),index=new DatabaseSync('data/isearch.sqlite',{readOnly:true});
const browser=createBrowserCatalogue(db),groups=browser.groups(),retrieval=createRetrieval('data/isearch.sqlite.candidates.sqlite'),cache=openPlotVectors('data/similarity-plots.sqlite');
const cases=JSON.parse(readFileSync('isearch/benchmarks/similarity.json','utf8')).cases,rows=[];
try{
 for(const item of cases){
  const movie=db.prepare('SELECT * FROM movies WHERE id=?').get(groups.workId(item.id)),seed={...movie,workId:groups.workId(item.id),memberIds:groups.members(item.id)};
  const eligible=browser.eligible(new URLSearchParams()).filter(candidate=>groups.workId(candidate.id)!==seed.workId&&(candidate.content_type??'film')===(seed.content_type??'film')&&isDocumentary(candidate)===isDocumentary(seed));
  const reference=plotReference(index,seed,subjectSets(db,seed.memberIds)),start=performance.now();
  const {values:[vector]}=await cache.vectors([reference.text]),plots=retrieval.relatedPlots(index,seed,eligible,vector),clean=await cleanPlotCandidates(vector,plots.docs,cache);
  const subjects=subjectSets(db,[...seed.memberIds,...clean.docs.map(doc=>doc.movieId)]);
  const result=rankSimilar(seed,vector,clean.docs,eligible,subjects),title=id=>db.prepare('SELECT title,year FROM movies WHERE id=?').get(id);
  const row={...item,ms:Math.round(performance.now()-start),misses:clean.misses,results:result.results.map(result=>({...result,...title(result.id)}))};rows.push(row);
  console.log(JSON.stringify({...row,results:row.results.slice(0,12).map(({excerpt,...result})=>result)}));
 }
 mkdirSync('output/similarity-review',{recursive:true});writeFileSync('output/similarity-review/symmetric-description-experiment.json',JSON.stringify(rows,null,2));
}finally{cache.close();retrieval.close();db.close();index.close();}
