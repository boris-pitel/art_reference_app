import {DatabaseSync} from 'node:sqlite';
import {writeFileSync} from 'node:fs';
import {createBrowserCatalogue} from '../core/browse.js';
import {createIntelligentSearch} from '../isearch/service.js';
import {isDocumentary} from '../public/catalogue.js';
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),browser=createBrowserCatalogue(db),groups=browser.groups();
const id=Number(process.argv[2]||2248),movie=db.prepare('SELECT * FROM movies WHERE id=?').get(groups.workId(id));
if(!movie)throw new Error('Movie not found');
const seed={...movie,workId:groups.workId(id),memberIds:groups.members(id)};
const service=createIntelligentSearch('data/isearch.sqlite',{cataloguePath:'data/movies.sqlite'}),rows=[];
try{
 for(const filters of [{},{country:'Sweden'}]){
  const eligible=browser.eligible(new URLSearchParams(filters)).filter(m=>groups.workId(m.id)!==seed.workId&&
   (m.content_type??'film')===(seed.content_type??'film')&&isDocumentary(m)===isDocumentary(seed));
  const start=performance.now(),result=await service.similar(seed,eligible);
  const row={seed:{id:seed.id,title:seed.title,year:seed.year},filters,ms:Math.round(performance.now()-start),...result,
   results:result.results.map(r=>({...r,...db.prepare('SELECT title,year,director,country FROM movies WHERE id=?').get(groups.workId(r.id))}))};
  rows.push(row);console.log(JSON.stringify({...row,results:row.results.slice(0,12).map(({excerpt,...r})=>r)}));
 }
 writeFileSync('data/diagnostics/similar-'+id+'.json',JSON.stringify(rows,null,2));
}finally{service.close();db.close();}
