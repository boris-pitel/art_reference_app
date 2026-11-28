import {openDatabase,importMovies} from '../core/database.js';
import {provider,normalize} from '../providers/mosfilm/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parsePage,parseFilm,sourceUrl} from '../providers/mosfilm/parse.js';
import {readExport} from '../providers/mosfilm/index.js';
import {validate} from '../core/validate.js';
const html=readFileSync(new URL('./fixtures/mosfilm/stalker.html',import.meta.url),'utf8');
const item={id:'stalker',title:'Сталкер',url:'https://www.mosfilm.ru/cinema/films/stalker/'};
const checked='2026-10-29T14:00:00.000Z';
test('Mosfilm online catalogue parses the observed AJAX total and stable identities',()=>{
 const payload=JSON.parse(readFileSync(new URL('./fixtures/mosfilm/page.json',import.meta.url),'utf8')),page=parsePage(payload);
 assert.equal(page.total,664);assert.equal(page.items.length,25);assert.equal(page.more,true);assert.equal(page.items[0].id,'u-samogo-belogo-morya');
 assert.throws(()=>parsePage({...payload,totalResult:''}));assert.throws(()=>parsePage({...payload,content:payload.content+payload.content}),/Duplicate/);assert.throws(()=>sourceUrl('https://evil.example/cinema/films/test/'));
});
test('Mosfilm preserves release year, plot and original credits without mistaking award country for production',()=>{
 const row=validate([parseFilm(html,item,checked)],{id:'mosfilm'})[0];
 assert.equal(row.year,1979);assert.equal(row.runtimeMinutes,163);assert.equal(row.director,'Тарковский Андрей');assert.equal(row.country,null);assert.equal(row.contentType,'film');assert.deepEqual(row.genres,['Science Fiction']);assert.ok(row.description.includes('Зона'));assert.ok(row.posterUrl.includes('/upload/'));assert.equal(row.rawSource.playerUrls.length,4);assert.deepEqual(row.offers,[]);assert.equal(row.subtitles,null);
 const subtitles=html.replace('Жанры:</span>','Субтитры:</span>').replace('>фантастика</span>','>английские, русские</span>');assert.equal(parseFilm(subtitles,item,checked).subtitles,'English, Russian');
 assert.equal(parseFilm(html.replace('По мотивам романа','Телесериал. По мотивам романа'),item,checked).contentType,'series');
 assert.equal(parseFilm(html.replace('По мотивам романа','Двухсерийный фильм. По мотивам романа'),item,checked).contentType,'film');
 assert.throws(()=>parseFilm(html,{...item,title:'Wrong identity'},checked),/mismatch/);
 assert.equal(parseFilm(html.replaceAll('data-tab-src=','data-disabled-src='),item,checked).excluded,true);
 assert.equal(parseFilm(html.replace('Смотреть фильм','Смотреть трейлер'),item,checked).excluded,true);
});
test('Mosfilm only imports reconciled complete exports',()=>{
 const row=parseFilm(html,item,checked),payload={providerId:'mosfilm',scope:'published-players',records:[row],excluded:[],expectedTotal:1,complete:true,errors:[]};
 assert.equal(readExport(payload,{forImport:true}).length,1);
 for(const changed of [{complete:false},{expectedTotal:2},{errors:[{id:'bad'}]},{records:[row,row],expectedTotal:2}])assert.throws(()=>readExport({...payload,...changed},{forImport:true}),/incomplete/);
});


test('Mosfilm reimport updates its listing and preserves Cyrillic metadata',()=>{
 const db=openDatabase(':memory:');try{const row=normalize(parseFilm(html,item,checked));
 assert.equal(importMovies(db,provider,[row]).inserted,1);assert.equal(importMovies(db,provider,[row]).updated,1);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM provider_movies').get().n,1);
 const movie=db.prepare('SELECT * FROM movies').get();assert.equal(movie.title,'Сталкер');assert.equal(movie.country,'unknown');assert.equal(movie.year,1979);assert.deepEqual(JSON.parse(movie.genres_json),['Science Fiction']);
 }finally{db.close();}
});
