import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogueLinks,collectionLinks,parseFilm} from '../providers/henri/parse.js';
import {readExport} from '../providers/henri/index.js';
const url='https://www.cinematheque.fr/henri/film/123-test-1961/';
const page='<article><h1>Test</h1><div class=realisateurs>Otar Iosseliani</div><div>URSS (Géorgie) / 1961 / 47:18</div><div class=synopsis><p>A couple moves home.</p></div><p>Selon la volonté du réalisateur, le seul dialogue du film n\'est pas sous-titré.</p></article><iframe src="https://player.vimeo.com/video/123"></iframe>';
test('HENRI parses official player, production metadata, exact runtime and untranslated dialogue',()=>{
 const row=parseFilm(page,url,'2026-10-31T00:00:00Z');assert.equal(row.director,'Otar Iosseliani');assert.equal(row.country,'Soviet Union / Georgia');assert.equal(row.durationSeconds,2838);assert.equal(row.description,'A couple moves home.');assert.match(row.subtitles,/None/);assert.deepEqual(row.offers,[]);
 assert.equal(parseFilm(page.replace('47:18','47:18 / Sous-titres anglais (English subtitles in option)'),url,'2026-10-31T00:00:00Z').subtitles,'English');
 assert.throws(()=>parseFilm(page,url.replace('1961','1962'),'2026-10-31T00:00:00Z'),/year mismatch/);
 assert.throws(()=>parseFilm(page,url,'2026-10-31T00:00:00Z',{unavailable:true}),/unavailable/);
 assert.throws(()=>parseFilm(page.replace('<iframe','<other'),url,'2026-10-31T00:00:00Z'),/Incomplete/);
});
test('HENRI collection traversal is scoped and reconciles partial-provider exports',()=>{
 const html='<h2 id=otar-iosseliani>Otar</h2><a href="film/123-test-1961/"><img src="https://example.com/poster">Test</a><h2 id=other>Other</h2><a href=film/999-other-1999/>Other</a>';
 assert.equal(collectionLinks(html).length,1);assert.throws(()=>collectionLinks(''),/not found/);
 assert.throws(()=>readExport({providerId:'henri',scope:'collection:otar-iosseliani',complete:true,discovered:2,movies:[{}],excluded:[]}),/Incomplete/);
 assert.equal(readExport({providerId:'henri',scope:'collection:otar-iosseliani',complete:true,discovered:1,movies:[{}],excluded:[]}).length,1);
});

test('full HENRI discovery deduplicates collections and preserves explicit unavailable markers',()=>{
 const html='<a href="film/123-test-1961/">Test</a><a href="film/123-test-1961/">Test</a><a href="film/456-other-1964/">Other<div>Film indisponible</div></a>';
 const links=catalogueLinks(html);assert.equal(links.length,2);assert.equal(links[1].unavailable,true);
 assert.throws(()=>catalogueLinks('<a href="film/123-test-1961/">Test</a><a href="film/123-test-1961/">Film indisponible</a>'),/Conflicting/);
 const noCountry=page.replace('URSS (Géorgie) / 1961 / 47:18','1961 / 0:07');const row=parseFilm(noCountry,url,'2026-10-31T00:00:00Z');assert.equal(row.country,null);assert.equal(row.durationSeconds,7);assert.equal(row.runtimeMinutes,1);
 const range=page.replace('1961 / 47:18','1961-1964 / 1:47:18');assert.equal(parseFilm(range,url,'2026-10-31T00:00:00Z').durationSeconds,6438);
 assert.equal(readExport({providerId:'henri',scope:'catalogue',complete:true,discovered:2,movies:[{}],excluded:[{}]}).length,1);
});
