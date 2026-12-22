import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../core/database.js';
import {createBrowserCatalogue} from '../core/browse.js';
import {setSeriesVolume,readFilmSeries} from '../core/film-series.js';

function library(){
 const db=openDatabase(':memory:'),add=db.prepare('INSERT INTO movies(id,title,year,director) VALUES(?,?,?,?)');
 [[1,'Violin',1961,'A One'],[2,'Killers',1956,'B Two'],[3,'Highlands',1967,'C Three'],[4,'Alone',1970,'D Four'],[5,'Первые шаги',1971,'E Five']].forEach(row=>add.run(...row));
 setSeriesVolume(db,{series:'Первые фильмы',number:1,volume:'Выпуск 1. Каток',films:[{id:2,title:'Убийцы'},{id:1,title:'Каток'}]});
 setSeriesVolume(db,{series:'Первые фильмы',number:2,volume:'Выпуск 2. Горы',films:[{id:3,title:'В горах моё сердце'}]});
 return db;
}
const ids=result=>result.movies.map(movie=>movie.id);

test('films are listed by series and by volume, in disc order',()=>{
 const db=library();try{
  const browser=createBrowserCatalogue(db),list=query=>ids(browser.browse(new URLSearchParams(query)));
  assert.deepEqual(browser.meta().filmSeries,[{name:'Первые фильмы',volumes:['Первые фильмы. Выпуск 1. Каток','Первые фильмы. Выпуск 2. Горы']}]);
  assert.deepEqual(list({series:'Первые фильмы'}),[2,1,3]);
  assert.deepEqual(list({series:'Первые фильмы. Выпуск 1. Каток'}),[2,1]);
  assert.deepEqual(list({series:'Первые фильмы',sort:'newest'}),[3,1,2]);
  assert.deepEqual(list({series:'Первые фильмы',year:'1961'}),[1]);
  assert.deepEqual(list({series:'Unknown'}),[]);
 }finally{db.close();}
});
test('title search also finds films by series name, together with ordinary title matches',()=>{
 const db=library();try{
  const browser=createBrowserCatalogue(db),list=query=>ids(browser.browse(new URLSearchParams(query))).sort();
  assert.deepEqual(list({search:'первые фильмы'}),[1,2,3]);
  assert.deepEqual(list({search:'первые'}),[1,2,3,5]);
  assert.deepEqual(list({search:'выпуск 2'}),[3]);
  assert.deepEqual(list({search:'первые фильмы',year:'1956'}),[2]);
  assert.deepEqual(list({search:'первые',exactTitle:'1'}),[]);
  assert.deepEqual(list({search:'Первые фильмы',exactTitle:'1'}),[1,2,3]);
  assert.deepEqual(list({search:'пе'}),[5]);
  // The Russian title finds its own film, even when the volume is named after it.
  assert.deepEqual(list({search:'убийцы'}),[2]);
  assert.deepEqual(list({search:'каток'}),[1]);
  assert.deepEqual(list({search:'в горах мое'}),[3]);
  assert.deepEqual(list({search:'killers'}),[2]);
  assert.deepEqual(list({series:'Первые фильмы',director:'Two'}),[2]);
 }finally{db.close();}
});
test('general members see no series, because the discs are part of the home library',()=>{
 const db=library();try{
  db.exec("INSERT INTO providers(id,name,website) VALUES('p','P','https://example.test')");
  db.exec("INSERT INTO provider_movies(movie_id,provider_id,provider_movie_id,watch_url,source_url,checked_at) VALUES(1,'p','1','https://example.test/1','https://example.test/1','2026-01-01')");
  const browser=createBrowserCatalogue(db),options={homeLibrary:false};
  assert.equal(browser.meta(options).filmSeries,undefined);
  assert.equal(browser.browse(new URLSearchParams({search:'первые фильмы'}),undefined,options).total,0);
  assert.deepEqual(ids(browser.browse(new URLSearchParams({series:'Первые фильмы'}),undefined,options)),[]);
 }finally{db.close();}
});
test('result cards name the volume, and a search by series name follows the discs',()=>{
 const db=library();try{
  const browser=createBrowserCatalogue(db),find=(search,options)=>browser.browse(new URLSearchParams({search}),undefined,options);
  assert.deepEqual(ids(find('Первые фильмы')),[2,1,3]);
  assert.deepEqual(ids(find('pervye filmy')),[2,1,3]);
  assert.deepEqual(find('Killers').movies[0].filmSeries,[{series:'Первые фильмы',label:'Первые фильмы. Выпуск 1. Каток',volume:'Выпуск 1. Каток',title:'Убийцы'}]);
  assert.equal(find('Alone').movies[0].filmSeries,undefined);
  db.exec("INSERT INTO providers(id,name,website) VALUES('p','P','https://example.test');INSERT INTO provider_movies(movie_id,provider_id,provider_movie_id,watch_url,source_url,checked_at) VALUES(2,'p','1','https://example.test/1','https://example.test/1','2026-01-01')");browser.invalidate();
  const [member]=find('Killers',{homeLibrary:false}).movies;assert.equal(member.id,2);assert.equal(member.filmSeries,undefined);
 }finally{db.close();}
});
test('a volume can be corrected, and mistakes are refused without changing it',()=>{
 const db=library();try{
  const volume={series:'Первые фильмы',number:1,volume:'Выпуск 1. Каток'},films=(...list)=>list.map(id=>({id,title:'Title '+id}));
  setSeriesVolume(db,{...volume,films:films(1,2,4)});
  assert.deepEqual(readFilmSeries(db).map(row=>[row.number,row.movieId]),[[1,1],[1,2],[1,4],[2,3]]);
  assert.throws(()=>setSeriesVolume(db,{...volume,films:films(1,99)}),/99 not found/);
  assert.throws(()=>setSeriesVolume(db,{...volume,films:films(1,1)}),/once/);
  assert.throws(()=>setSeriesVolume(db,{...volume,number:0,films:films(1)}),/number/);
  assert.equal(readFilmSeries(db).length,4);
 }finally{db.close();}
});
