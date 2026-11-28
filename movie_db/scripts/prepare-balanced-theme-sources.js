import {DatabaseSync} from 'node:sqlite';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {titleGroups} from '../core/title-groups.js';
const manifest=JSON.parse(await readFile('isearch/benchmarks/balanced-theme-films.json','utf8'));
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),movies=db.prepare('SELECT id,title,year,director FROM movies').all(),groups=titleGroups(db,movies),pack=[];
try{
 for(const selected of manifest){
  const matches=db.prepare("SELECT movie_id FROM movie_external_ids WHERE source='tmdb' AND external_id=?").all(selected.externalId),works=new Set(matches.map(row=>groups.workId(row.movie_id)));
  if(works.size!==1)throw new Error('Unresolved or conflicting work identity for '+selected.title);
  const id=[...works][0],film=movies.find(movie=>movie.id===id),sources=[];
  if(film.year!==selected.year)throw new Error('Changed catalogue year for '+selected.title);
  for(const member of groups.members(id)){
   const description=db.prepare('SELECT description FROM movies WHERE id=?').get(member).description,provider=db.prepare('SELECT source_url FROM provider_movies WHERE movie_id=? LIMIT 1').get(member);
   if(description)sources.push({id:'description-'+member,text:description,url:provider?.source_url||null});
   for(const plot of db.prepare('SELECT source,plot,source_url FROM movie_plots WHERE movie_id=?').all(member))sources.push({id:plot.source+'-'+member,text:plot.plot,url:plot.source_url});
   for(const row of db.prepare('SELECT source,keywords_json,source_url FROM movie_subjects WHERE movie_id=?').all(member))for(const tag of JSON.parse(row.keywords_json))sources.push({id:row.source+'-tag-'+member+'-'+tag.id,text:tag.name,url:row.source_url});
  }
  const seen=new Set();pack.push({film,stratum:selected.stratum,split:selected.split,sources:sources.filter(source=>{if(seen.has(source.text))return false;seen.add(source.text);return true;})});
 }
 await mkdir('data/similarity-experiment',{recursive:true});await writeFile('data/similarity-experiment/source-pack.json',JSON.stringify(pack,null,2));
 console.log(JSON.stringify({films:pack.length,source:'existing verified catalogue metadata',networkRequests:0}));
}finally{db.close();}
