import {DatabaseSync} from 'node:sqlite';
import {writeFile} from 'node:fs/promises';
import {titleGroups} from '../core/title-groups.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {rank} from '../isearch/core.js';
const catalogue=new DatabaseSync('data/movies.sqlite',{readOnly:true}),index=new DatabaseSync('data/isearch.sqlite',{readOnly:true});
const movies=catalogue.prepare('SELECT id,title,year,director,country FROM movies').all(),byId=new Map(movies.map(movie=>[movie.id,movie])),groups=titleGroups(catalogue,movies);
for(const movie of movies)movie.workId=groups.workId(movie.id);
const retrieval=createRetrieval('data/isearch.sqlite.candidates.sqlite'),results=[];
try{
 for(const query of ['Dostoevsky','Dostoyevsky','Fyodor Dostoevsky']){
  const started=performance.now(),found=retrieval.selectName(index,query,movies),response=rank(query,null,found.docs,found.movies,150,{interpretation:found.interpretation});
  results.push({query,ms:Math.round(performance.now()-started),matched:response.matched,results:response.results.map(row=>({...row,title:byId.get(row.id).title}))});
 }
 await writeFile('output/dostoevsky-name-search.json',JSON.stringify(results,null,2));
 console.log(JSON.stringify(results.map(row=>({...row,results:row.results.map(({id,title,reasons})=>({id,title,reasons}))})),null,2));
}finally{retrieval.close();index.close();catalogue.close();}
