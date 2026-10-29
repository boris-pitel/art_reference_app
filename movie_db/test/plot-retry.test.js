import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {inspectPlot,savePlots} from '../enrichment/omdb.js';
import {candidateTitles,originalTitles,verifyOfficialText,retryOne} from '../enrichment/retry-plots.js';
const row={id:1,provider_id:'test',title:'Film [Original]',year:2001,director:'One Director',content_type:'film',description:'Short.'};
const data={Response:'True',Title:'Original',Year:'2001',Director:'One Director',Type:'movie',imdbID:'tt1234567',Plot:'A much longer plot, confirmed against the film identity.'};
test('aliases are verified without globally accepting year or director mismatches',()=>{
 assert.deepEqual(candidateTitles(row),['Film [Original]','Film','Original']);
 assert.deepEqual(originalTitles({rawSource:{facts:{'Original Title':['Original']}}}),['Original']);
 const aliases={...row,alternateTitles:candidateTitles(row)};
 assert.equal(inspectPlot(aliases,data).status,'matched');
 assert.equal(inspectPlot(aliases,{...data,Year:'2002'}).status,'needs-review');
 assert.equal(inspectPlot(aliases,{...data,Year:'2002'},{acceptedYears:[2002]}).status,'needs-review');
 assert.equal(inspectPlot(aliases,{...data,Year:'2002'},{acceptedYears:[2002],yearEvidence:'https://studio.example/film'}).status,'matched');
 assert.equal(inspectPlot(aliases,{...data,Director:'Other Director'}).status,'needs-review');
 assert.equal(inspectPlot({...aliases,director:'Stanisław Bareja'},{...data,Director:'Stanislaw Bareja'}).status,'matched');
});
test('official evidence is tied to the expected row and page contents',()=>{
 const review={provider:'test',expectedTitle:row.title,expectedYear:2001,expectedDirector:'One Director',official:{terms:['Original','One Director','2001']}};
 assert.ok(verifyOfficialText(row,review,'<h1>Original</h1><p>One Director — 2001</p>'));
 assert.equal(verifyOfficialText({...row,year:2002},review,'Original One Director 2001'),false);
 assert.equal(verifyOfficialText({...row,director:'Other Director'},review,'Original One Director 2001'),false);
 assert.equal(verifyOfficialText(row,review,'Original Other Director 2001'),false);
});
test('retry resolves aliases, searches candidates and preserves identity when plot is absent',async()=>{
 const stamp='2026-10-28T00:00:00Z';let ids=0;
 const adapter={lookup:async(r,o)=>{if(o.imdbId){ids++;return {data,checkedAt:stamp};}return {data:{Response:'False'},checkedAt:stamp};},search:async()=>({data:{Search:[{Title:'Original',Year:'2001',Type:'movie',imdbID:data.imdbID}]}})};
 const result=await retryOne(row,adapter);assert.equal(result.status,'matched');assert.equal(result.imdbId,data.imdbID);assert.ok(ids>0);
 const noPlot={lookup:async()=>({data:{...data,Plot:'N/A'},checkedAt:stamp}),search:async()=>({data:{Search:[]}})};
 const identity=await retryOne(row,noPlot);assert.equal(identity.identityVerified,true);assert.equal(identity.status,'needs-review');
});
test('schema migration preserves existing plots and saves source-only plots and verified IDs independently',()=>{
 const db=new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE movies(id INTEGER PRIMARY KEY,description TEXT); INSERT INTO movies VALUES(1,'Original');
 CREATE TABLE movie_plots(movie_id INTEGER NOT NULL REFERENCES movies(id),source TEXT NOT NULL,imdb_id TEXT NOT NULL,plot TEXT NOT NULL,source_url TEXT NOT NULL,checked_at TEXT NOT NULL,evidence_json TEXT NOT NULL,PRIMARY KEY(movie_id,source));
 INSERT INTO movie_plots VALUES(1,'omdb','tt1234567','Existing plot','https://www.omdbapi.com/','2026-10-28','{}')`);
 const result={row,status:'matched',source:'reviewed_source',sourceUrl:'https://festival.example/film',plot:'Reviewed official-source summary.',checkedAt:'2026-10-28',evidence:{officialSourceVerified:true}};
 try{
  assert.equal(savePlots(db,[result]),1);assert.equal(savePlots(db,[result]),0);
  assert.equal(db.prepare("SELECT plot FROM movie_plots WHERE source='omdb'").get().plot,'Existing plot');
  assert.equal(db.prepare("SELECT imdb_id FROM movie_plots WHERE source='reviewed_source'").get().imdb_id,null);
  assert.equal(db.prepare('SELECT description FROM movies').get().description,'Original');
  assert.equal(db.prepare('SELECT external_id FROM movie_external_ids').get().external_id,'tt1234567');
  assert.throws(()=>savePlots(db,[{...result,identityVerified:true,imdbId:'tt7654321'}]),/Conflicting/);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{db.close();}
});
