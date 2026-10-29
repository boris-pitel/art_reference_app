import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectPlot,savePlots,createOmdb} from '../enrichment/omdb.js';
const row={id:1,title:'Example',year:2001,director:'Agnès Varda',content_type:'film',description:'Short.'};
const item={Response:'True',Title:'Example',Year:'2001',Director:'Agnes Varda',Type:'movie',imdbID:'tt1234567',Plot:'A longer verified plot about an isolated person.'};
test('OMDb requires identity evidence and an actual plot improvement',()=>{
 assert.equal(inspectPlot(row,item).status,'matched');
 for(const bad of [{Title:'Another Example'},{Year:'2002'},{Director:'Other Person'},{Type:'series'},{Plot:'N/A'},{imdbID:'Q1'}])assert.equal(inspectPlot(row,{...item,...bad}).status,'needs-review');
 assert.equal(inspectPlot({...row,director:null},item).status,'needs-review');
 assert.equal(inspectPlot({...row,description:'x'.repeat(100)},item).status,'no-improvement');
});
test('OMDb stores separate plots transactionally and never overwrites original descriptions',()=>{
 const db=new DatabaseSync(':memory:');db.exec("PRAGMA foreign_keys=ON; CREATE TABLE movies(id INTEGER PRIMARY KEY,description TEXT); INSERT INTO movies VALUES (1,'Original')");
 const result={row,...inspectPlot(row,item),checkedAt:new Date().toISOString()};
 try{assert.equal(savePlots(db,[result]),1);assert.equal(savePlots(db,[result]),0);assert.equal(db.prepare('SELECT description FROM movies').get().description,'Original');assert.equal(db.prepare('SELECT imdb_id FROM movie_plots').get().imdb_id,item.imdbID);
 assert.throws(()=>savePlots(db,[{...result,imdbId:'invalid'}]));assert.equal(db.prepare('SELECT COUNT(*) n FROM movie_plots').get().n,1);
 }finally{db.close();}
});
test('OMDb cache excludes credentials and avoids repeat network requests',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'omdb-'));let calls=0;
 try{const adapter=createOmdb(folder,'private-test-key',async url=>{calls++;assert.equal(url.searchParams.get('plot'),'full');return {ok:true,json:async()=>item};});
 await adapter.lookup(row);await adapter.lookup(row);assert.equal(calls,1);
 const files=await readdir(folder);assert.equal(files.length,1);assert.equal((await readFile(join(folder,files[0]),'utf8')).includes('private-test-key'),false);
 const bad=createOmdb(join(folder,'errors'),'key',async()=>{throw new Error('url with secret');});await assert.rejects(bad.lookup(row),error=>!error.message.includes('secret'));
 }finally{await rm(folder,{recursive:true,force:true});}
});
