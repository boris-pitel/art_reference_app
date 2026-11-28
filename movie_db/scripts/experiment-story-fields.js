import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createBrowserCatalogue} from '../core/browse.js';
import {isDocumentary} from '../public/catalogue.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {subjectSets,plotReference} from '../isearch/similar.js';
import {rankStoryFields as rankSimilar} from './similarity-experiments/rank-story.js';
import {openPlotVectors} from './similarity-experiments/plot-vectors.js';
import {storyFeatures} from './similarity-experiments/story-rerank.js';
import {dot} from '../isearch/core.js';
import {openStorySubjects} from './similarity-experiments/story-subjects.js';
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),index=new DatabaseSync('data/isearch.sqlite',{readOnly:true});
const browser=createBrowserCatalogue(db),groups=browser.groups(),retrieval=createRetrieval('data/isearch.sqlite.candidates.sqlite'),cache=openPlotVectors('data/similarity-plots.sqlite');
const subjectIndex=openStorySubjects('data/similarity-plots.sqlite');
const cases=JSON.parse(readFileSync('isearch/benchmarks/similarity.json','utf8')).cases,rows=[];
try{
 for(const item of cases){
  const movie=db.prepare('SELECT * FROM movies WHERE id=?').get(groups.workId(item.id)),seed={...movie,workId:groups.workId(item.id),memberIds:groups.members(item.id)},start=performance.now();
  const eligible=browser.eligible(new URLSearchParams()).filter(candidate=>groups.workId(candidate.id)!==seed.workId&&(candidate.content_type??'film')===(seed.content_type??'film')&&isDocumentary(candidate)===isDocumentary(seed));
  const sourceSubjects=subjectSets(db,seed.memberIds),reference=plotReference(index,seed,sourceSubjects);
  const {values:[p,s]}=await cache.vectors([reference.plotText,...(reference.subjectText?[reference.subjectText]:[])]);
  const passages=new Map();for(const vector of [p,s].filter(Boolean))for(const doc of retrieval.relatedPlots(index,seed,eligible,vector).docs)passages.set(doc.movieId+'|'+doc.excerpt,doc);
  for(const doc of subjectIndex.related(db,index,eligible,[...sourceSubjects.values()].flatMap(tags=>[...tags.values()])))passages.set(doc.movieId+'|'+doc.excerpt,doc);
  const docs=[...passages.values()],subjects=subjectSets(db,[...seed.memberIds,...docs.map(doc=>doc.movieId)]),features=await storyFeatures(reference,docs,eligible,subjects,cache);
  const result=rankSimilar(seed,features.vector,features.docs,eligible,subjects,{subjectSimilarities:features.subjectSimilarities});
  const tracked=new Set(item.comparisons.flatMap(pair=>[pair.preferred,pair.other]).map(id=>groups.workId(id)));
  const diagnostics=features.docs.filter(doc=>tracked.has(groups.workId(doc.movieId))).map(doc=>({id:doc.movieId,plotSimilarity:dot(features.vector,doc.vector),subjectSimilarity:features.subjectSimilarities.get(doc.movieId)}));
  const row={...item,ms:Math.round(performance.now()-start),stats:features.stats,diagnostics,results:result.results.map(result=>({...result,...db.prepare('SELECT title,year FROM movies WHERE id=?').get(result.id)}))};rows.push(row);
  console.log(JSON.stringify({...row,results:row.results.slice(0,10).map(({excerpt,...result})=>result)}));
 }
 mkdirSync('output/similarity-review',{recursive:true});writeFileSync('output/similarity-review/story-fields-experiment.json',JSON.stringify(rows,null,2));
}finally{subjectIndex.close();cache.close();retrieval.close();db.close();index.close();}
