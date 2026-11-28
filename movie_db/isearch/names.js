import {uniqueWorks} from '../core/title-groups.js';
const normalized=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function nameMention(text,person){const target=' '+normalized(text)+' ';return person.aliases.find(alias=>target.includes(' '+alias+' '))||null;}
function excerpt(text,alias){
 text=String(text||'');if(text.length<=320)return text;
 const match=new RegExp('(?<![\\p{L}\\p{N}])'+alias.split(' ').join('[^\\p{L}\\p{N}]+')+'(?![\\p{L}\\p{N}])','iu').exec(text);
 const start=Math.max(0,(match?.index||0)-70);return (start?'…':'')+text.slice(start,start+310)+(start+310<text.length?'…':'');
}
export function rankNameQuery(query,docs,movies,limit,interpretation){
 const byId=new Map(movies.map(movie=>[movie.id,movie])),best=new Map(),person=interpretation.person;
 for(const doc of docs){
  const movie=byId.get(doc.movieId);if(!movie||doc.source==='subtitle')continue;
  const title=nameMention(movie.title,person),body=!/^Subjects:/i.test(doc.excerpt||'')&&nameMention(doc.excerpt,person),metadata=nameMention(doc.text,person);
  if(!title&&!body&&!metadata)continue;
  const score=title?4:body?3:2,previous=best.get(movie.workId??movie.id);
  const result={id:movie.id,score,reasons:[title?'Name in the title':body?'Name in the indexed description':'Name in indexed credits or subjects'],excerpt:excerpt(doc.excerpt,title||body||metadata),nameMatch:title||body||metadata};
  if(!previous||result.score>previous.score)best.set(movie.workId??movie.id,result);
 }
 const results=[...best.values()].sort((a,b)=>b.score-a.score||byId.get(a.id).title.localeCompare(byId.get(b.id).title)||a.id-b.id);
 const distinct=uniqueWorks(results,id=>byId.get(id).workId??id);
 return {results:distinct.slice(0,limit),matched:distinct.length,interpretation};
}
