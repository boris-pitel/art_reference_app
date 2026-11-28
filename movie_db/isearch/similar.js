import {dot,normalize,MIN_SEMANTIC_SIMILARITY} from './core.js';
import {directorNames,directorKey,movieGenres} from '../public/catalogue.js';

export function subjectSets(db,ids){
 const result=new Map();
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_subjects'").get())return result;
 for(const row of db.prepare('SELECT movie_id,keywords_json FROM movie_subjects WHERE movie_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(ids))){
  if(!result.has(row.movie_id))result.set(row.movie_id,new Map());
  for(const item of JSON.parse(row.keywords_json))if(item.name?.trim())result.get(row.movie_id).set(normalize(item.name),item.name.trim());
 }
 return result;
}

export function plotReference(db,seed,subjects){
 const plots=[],seen=new Set(),get=db.prepare('SELECT excerpt FROM documents WHERE movie_id=? ORDER BY part LIMIT 2');
 const covers=(text,fragment)=>(' '+text+' ').includes(' '+fragment+' ');
 for(const id of [seed.id,...(seed.memberIds||[]).filter(id=>id!==seed.id)])for(const {excerpt} of get.all(id)){
  const key=normalize(excerpt||'');if(!key||seen.has(key)||[...seen].some(text=>covers(text,key)))continue;
  // A provider's combined plot often already contains a second listing's synopsis.
  // Repeating it would overweight the same nurse/occupation/location details.
  for(let i=plots.length-1;i>=0;i--)if(covers(key,normalize(plots[i]))){seen.delete(normalize(plots[i]));plots.splice(i,1);}
  seen.add(key);plots.push(excerpt);
 }
 if(!plots.length)throw Object.assign(new Error('This film needs an indexed plot before similar films can be found.'),{code:'NO_PLOT'});
 const tags=[...new Set((seed.memberIds||[seed.id]).flatMap(id=>[...(subjects.get(id)||new Map()).values()]))];
 // Excerpts omit the title/director/cast metadata appended to search documents.
 const plotText=plots.join('\n').slice(0,4000),subjectText=tags.length?'Subjects: '+tags.join(', '):'';
 return {text:plotText+(subjectText?'\n'+subjectText:''),plotText,subjectText,passages:plots.length};
}

// Plot meaning dominates. Subject overlap, genre and director provide small,
// explicit contributions; no claim about visual style is inferred from dialogue.
export function rankSimilar(seed,vector,docs,movies,subjects,{limit=24}={}){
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
  if(semantic<MIN_SEMANTIC_SIMILARITY)continue;
  const targetSubjects=workSubjects.get(movie.workId??movie.id)||new Map();
  const shared=[...sourceSubjects].filter(([key])=>targetSubjects.has(key)).map(([,name])=>name);
  const subjectScore=sourceSubjects.size+targetSubjects.size?2*shared.length/(sourceSubjects.size+targetSubjects.size):0;
  const genres=movieGenres(movie).filter(g=>seedGenres.has(g));
  const sameDirector=directorNames(movie.director).some(name=>directors.has(directorKey(name)));
  const score=.80*semantic+.15*subjectScore+.03*Number(genres.length>0)+.02*Number(sameDirector);
  const reasons=['Related plot and thematic descriptions'];
  if(shared.length)reasons.push('Shared subjects: '+shared.slice(0,5).join(', '));
  if(genres.length)reasons.push('Shared genres: '+genres.join(', '));
  if(sameDirector)reasons.push('Same director');
  const result={id:movie.id,score,reasons,excerpt:doc.excerpt.slice(0,320),source:'plot',sharedSubjects:shared};
  const work=movie.workId??movie.id;
  if(!best.has(work)||best.get(work).score<score)best.set(work,result);
 }
 const results=[...best.values()].sort((a,b)=>b.score-a.score||a.id-b.id);
 return {results:results.slice(0,limit),matched:results.length,
  basis:{plot:true,subjects:sourceSubjects.size>0,visualStyle:false,dialogue:false}};
}
