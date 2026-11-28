// Experimental field weighting; not used by Frame's live search.
import {dot,MIN_SEMANTIC_SIMILARITY} from '../../isearch/core.js';
import {directorNames,directorKey,movieGenres} from '../../public/catalogue.js';
export function rankStoryFields(seed,vector,docs,movies,subjects,{limit=24,subjectSimilarities=null}={}){
 const excluded=new Set(seed.memberIds||[seed.id]),byId=new Map(movies.map(m=>[m.id,m]));
 const sourceSubjects=new Map((seed.memberIds||[seed.id]).flatMap(id=>[...(subjects.get(id)||[])]));
 const seedGenres=new Set(movieGenres(seed)),directors=new Set(directorNames(seed.director).map(directorKey));
 const workSubjects=new Map();
 for(const movie of movies){const tags=subjects.get(movie.id);if(!tags?.size)continue;const work=movie.workId??movie.id;
  if(!workSubjects.has(work))workSubjects.set(work,new Map());for(const [key,name] of tags)workSubjects.get(work).set(key,name);}
 const best=new Map();
 for(const doc of docs){
  const movie=byId.get(doc.movieId);
  if(!movie||excluded.has(movie.id)||(movie.workId??movie.id)===(seed.workId??seed.id))continue;
  const semantic=dot(vector,doc.vector);
  const topic=subjectSimilarities?.get(movie.id);
  if(semantic<MIN_SEMANTIC_SIMILARITY&&!(topic>=.55&&semantic>=.20))continue;
  const targetSubjects=workSubjects.get(movie.workId??movie.id)||new Map();
  const shared=[...sourceSubjects].filter(([key])=>targetSubjects.has(key)).map(([,name])=>name);
  const subjectScore=sourceSubjects.size+targetSubjects.size?2*shared.length/(sourceSubjects.size+targetSubjects.size):0;
  const genres=movieGenres(movie).filter(g=>seedGenres.has(g));
  const sameDirector=directorNames(movie.director).some(name=>directors.has(directorKey(name)));
  const score=subjectSimilarities?
   .65*semantic+.25*Math.max(0,topic??0)+.05*subjectScore+.03*Number(genres.length>0)+.02*Number(sameDirector):
   .80*semantic+.15*subjectScore+.03*Number(genres.length>0)+.02*Number(sameDirector);
  const reasons=[seed.similarityMode==='focus'?'Related to your chosen connection':subjectSimilarities?'Related plot descriptions':'Related plot and thematic descriptions'];
  if(topic!==undefined&&topic>=.55)reasons.push('Related sourced subjects');
  if(subjectSimilarities&&topic===undefined)reasons.push('Subject data unavailable; plot comparison only');
  if(shared.length)reasons.push('Shared subjects: '+shared.slice(0,5).join(', '));
  if(genres.length)reasons.push('Shared genres: '+genres.join(', '));
  if(sameDirector)reasons.push('Same director');
  const result={id:movie.id,score,reasons,excerpt:doc.excerpt.slice(0,320),source:'plot',sharedSubjects:shared};
  const work=movie.workId??movie.id;
  if(!best.has(work)||best.get(work).score<score)best.set(work,result);
 }
 const results=[...best.values()].sort((a,b)=>b.score-a.score||a.id-b.id);
 return {results:results.slice(0,limit),matched:results.length,
  basis:{plot:true,subjects:sourceSubjects.size>0,visualStyle:false,dialogue:false,...(seed.similarityMode==='focus'?{focus:true}:{} )}};
}
