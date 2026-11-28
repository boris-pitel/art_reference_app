// Local benchmark against cached data; no provider calls or catalogue changes.
import {DatabaseSync} from 'node:sqlite';
import {writeFileSync} from 'node:fs';
import {createBrowserCatalogue} from '../core/browse.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {embed} from '../isearch/model.js';
import {rank} from '../isearch/core.js';

const catalogue=new DatabaseSync('data/movies.sqlite',{readOnly:true});
const browser=createBrowserCatalogue(catalogue),retrieval=createRetrieval('data/isearch.sqlite.candidates.sqlite');
const start=performance.now(),movies=browser.eligible(new URLSearchParams());
console.log(JSON.stringify({catalogueMs:performance.now()-start,movies:movies.length}));
const cases=[
 {q:'red snake'},
 {q:'red snake'},
 {q:'The last man who said that to me was Archie Leach'},
 {q:"They're coming to get you Barbara"},
 {q:'a lonely woman walking along the coast'},
 {q:'a lonely woman walking along the coast',country:'Sweden'},
];
const rows=[];
try{
 for(const filters of cases){
  const started=performance.now(),eligible=filters.country?browser.eligible(new URLSearchParams(filters)):movies;
  const db=new DatabaseSync('data/isearch.sqlite',{readOnly:true});
  try{
   db.exec('BEGIN');
   const meta=Object.fromEntries(db.prepare('SELECT * FROM metadata').all().map(r=>[r.key,r.value]));
   retrieval.sync(db,meta);
   const synced=performance.now(),[vector]=await embed([filters.q]),embedded=performance.now();
   const candidates=retrieval.select(db,filters.q,vector,eligible),selected=performance.now();
   db.exec('COMMIT');
   const result=rank(filters.q,vector,candidates.docs,candidates.movies,150,{interpretation:candidates.interpretation,dialogueCorpus:candidates.dialogueCorpus});
   const row={filters,ms:performance.now()-started,syncMs:synced-started,embedMs:embedded-synced,selectMs:selected-embedded,rankMs:performance.now()-selected,
    matched:result.matched,ids:result.results.map(r=>r.id),scores:result.results.map(r=>r.score),retrieval:candidates.stats};
   rows.push(row);console.log(JSON.stringify({...row,ids:row.ids.slice(0,3),scores:undefined}));
  }finally{db.close();}
 }
 writeFileSync(process.argv[2]||'data/diagnostics/search-pipeline.json',JSON.stringify({createdAt:new Date().toISOString(),rows},null,2));
}finally{retrieval.close();catalogue.close();}
