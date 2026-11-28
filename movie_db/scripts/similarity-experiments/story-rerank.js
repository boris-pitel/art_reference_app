import {dot} from '../../isearch/core.js';

export function storyCandidates(docs,movies,plotVector,subjectVector,{perChannel=80}={}){
 const byId=new Map(movies.map(movie=>[movie.id,movie])),selected=new Set();
 for(const vector of [plotVector,subjectVector].filter(Boolean)){
  const ordered=docs.slice().sort((a,b)=>dot(vector,b.vector)-dot(vector,a.vector)),works=new Set();
  for(const doc of ordered){const movie=byId.get(doc.movieId);if(!movie)continue;const work=movie.workId??movie.id;
   if(works.has(work))continue;works.add(work);selected.add(doc);if(works.size>=perChannel)break;}
 }
 const lexical=docs.filter(doc=>doc.subjectCandidateScore>0).sort((a,b)=>b.subjectCandidateScore-a.subjectCandidateScore),works=new Set();
 for(const doc of lexical){const movie=byId.get(doc.movieId);if(!movie)continue;const work=movie.workId??movie.id;
  if(works.has(work))continue;works.add(work);selected.add(doc);if(works.size>=perChannel)break;}
 return [...selected];
}

export async function storyFeatures(reference,docs,movies,subjects,cache,{perChannel=80}={}){
 const sourceTexts=[reference.plotText,...(reference.subjectText?[reference.subjectText]:[])];
 const source=await cache.vectors(sourceTexts),[plotVector,subjectVector]=source.values;
 const selected=storyCandidates(docs,movies,plotVector,subjectVector,{perChannel});
 const byId=new Map(movies.map(movie=>[movie.id,movie])),workSubjects=new Map();
 for(const movie of movies){const tags=subjects.get(movie.id);if(!tags?.size)continue;const work=movie.workId??movie.id;
  if(!workSubjects.has(work))workSubjects.set(work,new Map());for(const [key,name] of tags)workSubjects.get(work).set(key,name);}
 const texts=[],features=[];
 for(const doc of selected){const movie=byId.get(doc.movieId),tags=workSubjects.get(movie.workId??movie.id);
  const plotIndex=texts.push(doc.excerpt)-1;
  const subjectIndex=subjectVector&&tags?.size?texts.push('Subjects: '+[...tags.values()].slice(0,40).join(', '))-1:null;
  features.push({doc,plotIndex,subjectIndex});}
 const embedded=await cache.vectors(texts),subjectSimilarities=new Map();
 const clean=features.map(({doc,plotIndex,subjectIndex})=>{
  if(subjectIndex!==null)subjectSimilarities.set(doc.movieId,dot(subjectVector,embedded.values[subjectIndex]));
  return {...doc,vector:embedded.values[plotIndex]};});
 return {docs:clean,vector:plotVector,subjectSimilarities,stats:{comparisonPlots:clean.length,newEmbeddings:source.misses+embedded.misses}};
}
