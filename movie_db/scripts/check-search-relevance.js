// Read-only catalogue checks against the existing local model and candidate index.
import {DatabaseSync} from 'node:sqlite';
import {writeFile} from 'node:fs/promises';
import {createBrowserCatalogue} from '../core/browse.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {embed} from '../isearch/model.js';
import {rank} from '../isearch/core.js';

const cases=[
 {query:'a group of expats in nazi occupied Morocco',title:'Casablanca',director:'Michael Curtiz'},
 {query:'polish movie about Warsaw uprising. Fighters are hiding in the sewage system',title:'Kanal',aliases:['Sewer'],director:'Andrzej Wajda'},
 {query:'The last man who said that to me was Archie Leach'},
 {query:"They're coming to get you Barbara"},
 {query:'Persona',title:'Persona',director:'Ingmar Bergman'},
];
const catalogue=new DatabaseSync('data/movies.sqlite',{readOnly:true});
const index=new DatabaseSync('data/isearch.sqlite',{readOnly:true});
const retrieval=createRetrieval('data/isearch.sqlite.candidates.sqlite');
try{
 const movies=createBrowserCatalogue(catalogue).eligible(new URLSearchParams());
 const meta=Object.fromEntries(index.prepare('SELECT * FROM metadata').all().map(row=>[row.key,row.value]));
 retrieval.sync(index,meta);
 const report=[];
 for(const item of cases){
  const start=performance.now(),[vector]=await embed([item.query]);
  const found=retrieval.select(index,item.query,vector,movies);
  const ranked=rank(item.query,vector,found.docs,found.movies,150,{interpretation:found.interpretation,dialogueCorpus:found.dialogueCorpus});
  const details=new Map(movies.map(movie=>[movie.id,movie]));
  const results=ranked.results.map(result=>({...result,title:details.get(result.id)?.title,director:details.get(result.id)?.director}));
  const expected=item.title?results.findIndex(result=>[item.title,...(item.aliases||[])].some(title=>result.title.toLowerCase()===title.toLowerCase())&&(!item.director||result.director===item.director)):-1;
  const row={query:item.query,expectedRank:item.title?(expected<0?null:expected+1):undefined,ms:Math.round(performance.now()-start),interpretation:found.interpretation,top:results.slice(0,10)};
  report.push(row);console.log(JSON.stringify({...row,top:row.top.slice(0,3).map(({id,title,score})=>({id,title,score}))}));
 }
 await writeFile(process.argv[2]||'data/search-relevance-check.json',JSON.stringify(report,null,2));
}finally{retrieval.close();index.close();catalogue.close();}
