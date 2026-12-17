import {syncDirectors} from '../core/directors.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase,importMovies} from '../core/database.js';
import {createBrowserCatalogue} from '../core/browse.js';
test('browse pages preserve filters, semantic order, empty matches and watchlist without full metadata',()=>{
 const db=openDatabase(':memory:');
 try{
 importMovies(db,{id:'test',name:'Test',website:'https://example.com'},Array.from({length:60},(_,i)=>({providerId:'test',providerMovieId:String(i),title:`Film ${String(i).padStart(2,'0')}`,year:2000+i%2,director:i%2?'Roger Vadim':'Other Director',country:i%2?'Sweden / Denmark':'France, Sweden',description:'A secret lighthouse plot',cast:i%2?'Actor Name; Isabelle Huppert':'Actor Name; Isabelle Adjani',genres:i%2?['Drama']:['Documentary'],watchUrl:'https://example.com',sourceUrl:'https://example.com',checkedAt:'2026-10-31T00:00:00Z',offers:[]})));
 const browser=createBrowserCatalogue(db),params=new URLSearchParams(),first=browser.browse(params);
 assert.deepEqual(browser.meta().countries,['Denmark','France','Sweden']);
 assert.equal(browser.browse(new URLSearchParams({country:'Sweden'})).total,60);
 assert.equal(browser.browse(new URLSearchParams({country:'Denmark'})).total,30);
 assert.equal(browser.browse(new URLSearchParams({country:'unknown'})).total,0);
 assert.equal(browser.browse(new URLSearchParams({actor:'Isabelle Huppert'})).total,30);
 assert.equal(browser.browse(new URLSearchParams({actor:'Isabelle',year:'2000'})).total,30);
 assert.equal(browser.eligible(new URLSearchParams({actor:'Isabelle Huppert',provider:'none'})).length,0);
 assert.ok(browser.people('actor','Isabelle').includes('Isabelle Huppert'));
 assert.equal(first.total,60);assert.equal(first.movies.length,48);assert.equal(first.movies[0].description,undefined);assert.equal(first.movies[0].cast_text,undefined);
 params.set('offset','48');const next=browser.browse(params);assert.equal(next.movies.length,12);assert.ok(!first.movies.some(a=>next.movies.some(b=>a.id===b.id)));
 assert.equal(browser.browse(new URLSearchParams({search:'lighthouse'})).total,0);
 assert.equal(browser.browse(new URLSearchParams({search:'Film 0'})).total,10);
 assert.equal(browser.browse(new URLSearchParams({search:'Film 0',exactTitle:'1'})).total,0);
 assert.equal(browser.browse(new URLSearchParams({search:'  FILM 01  ',exactTitle:'1'})).total,1);
 assert.equal(browser.eligible(new URLSearchParams({search:'Film 0',exactTitle:'1'})).length,0);
 assert.equal(browser.browse(new URLSearchParams({exactTitle:'1'})).total,60);
 assert.equal(browser.browse(new URLSearchParams({excludeDocumentaries:'1'})).total,30);
 const ids=[next.movies[2].id,first.movies[1].id];assert.deepEqual(browser.browse(new URLSearchParams({ids:ids.join(',')})).movies.map(m=>m.id),ids);
 assert.equal(browser.browse(new URLSearchParams({ids:''})).total,0);
 assert.equal(browser.browse(new URLSearchParams({list:'to-watch'}),new Set(ids)).total,2);
 assert.equal(browser.browse(new URLSearchParams({list:'to-watch'}),new Set(ids.slice(0,1))).total,1);
 const style=browser.browse(new URLSearchParams({style:'french-new-wave',styleDirectors:'none'}));assert.equal(style.total,0);assert.equal(style.styleCounts.rogervadim,30);assert.deepEqual(Object.keys(style.styleCounts),['rogervadim']);
 assert.deepEqual(browser.people('director','vadim'),['Roger Vadim']);assert.equal(browser.meta().total,60);
 }finally{db.close();}
});


test('director hints prioritize surname prefixes and established catalogue coverage over arbitrary substring matches',()=>{
 const db=openDatabase(':memory:');try{
 const names=['Aaron Schimberg','Abby Ginzberg','Abdiel Colberg','Abe Rosenberg Fishbein','Adam Berg','Adam Finberg','Adam Goldberg','Adam Isenberg','Ingmar Bergman','Ingmar Bergman','Ingmar Bergman','Ingrid Bergman'];
 importMovies(db,{id:'hint',name:'Hint fixture',website:'https://example.com'},names.map((director,i)=>({providerId:'hint',providerMovieId:String(i),title:'Hint film '+i,year:2000+i,director,watchUrl:'https://example.com',sourceUrl:'https://example.com',checkedAt:'2026-11-16T00:00:00Z',offers:[]})));
 const browser=createBrowserCatalogue(db);assert.equal(browser.people('director','berg')[0],'Ingmar Bergman');assert.ok(browser.people('director','berg').includes('Ingrid Bergman'));assert.deepEqual(browser.people('director','Ingmar Bergman'),['Ingmar Bergman']);assert.deepEqual(browser.people('director','zzzznomatch'),[]);
 }finally{db.close();}
});


test('director suggestions do not load the full catalogue, actors, providers or ratings',()=>{
 const db=openDatabase(':memory:');try{
 db.prepare('INSERT INTO movies(title,director) VALUES(?,?)').run('Kanal','Andrzej Wajda');syncDirectors(db);
 const lightweight={prepare(sql){assert.ok(!/cast_text|provider_movies|availability|ratings/i.test(sql),sql);return db.prepare(sql);}};
 const browser=createBrowserCatalogue(lightweight);assert.deepEqual(browser.people('director','Wajda'),['Andrzej Wajda']);
 browser.invalidate();assert.deepEqual(browser.people('director','waj'),['Andrzej Wajda']);
 }finally{db.close();}
});
