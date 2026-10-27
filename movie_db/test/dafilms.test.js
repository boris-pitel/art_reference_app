import test from 'node:test';
import assert from 'node:assert/strict';
import {host,parseDetails,fetchCatalogue} from '../providers/dafilms/parse.js';
import {readExport} from '../providers/dafilms/index.js';
const page=(number,id,last=2)=>`<a href="/film/999-promo">Promo</a><ul class="sec-items--list"><li class="sec-items--item__video"><a href="/film/${id}-film"><div class="title">Film ${id}</div></a></li></ul><div class="pagination"><ul><li class="active">${number}</li>${number<last?`<li><a href="/film?oa=1&amp;page=${number+1}">Next</a></li>`:''}<li><a href="/film?oa=1&amp;page=${last}">${last}</a></li></ul></div>`;
test('DAFilms traverses the complete catalogue and excludes promotional film links',async()=>{
 const result=await fetchCatalogue(async url=>new URL(url).searchParams.get('page')==='2'?page(2,12):page(1,11));
 assert.equal(result.pages.length,2);assert.deepEqual(result.items.map(x=>x.id),['11','12']);assert.equal(result.complete,true);
});
test('DAFilms rejects duplicate films and changing pagination',async()=>{
 await assert.rejects(fetchCatalogue(async url=>page(Number(new URL(url).searchParams.get('page')||1),11)),/Duplicate/);
 await assert.rejects(fetchCatalogue(async url=>new URL(url).searchParams.has('page')?page(2,12,3):page(1,11)),/page count changed/);
});
test('DAFilms uses explicit production facts and preserves unknown regional entitlement',()=>{
 const html=`<link rel="canonical" href="${host}/film/11-film"><script type="application/ld+json">{"dateCreated":"2026"}</script><h1 class="detail-h1">Film &amp; Friends</h1><div class="ui-movie-detail"><dl><dt>Direction</dt><dd><ul><li>A Director</li><li>B Director</li></ul></dd><dt>Year</dt><dd>1981</dd><dt>Country</dt><dd><ul><li>France</li><li>Germany</li></ul></dd><dt>Runtime</dt><dd>80 min</dd></dl><div id="synopsis"><p>Full synopsis.</p></div><div class="film-access">Subscribe</div></div>`;
 const result=parseDetails(html,{id:'11'},'2026-10-27T00:00:00Z');
 assert.equal(result.title,'Film & Friends');assert.equal(result.year,1981);assert.equal(result.country,'France / Germany');assert.equal(result.director,'A Director, B Director');assert.equal(result.runtimeMinutes,80);assert.equal(result.spokenLanguages,null);assert.deepEqual(result.offers,[]);
 assert.throws(()=>parseDetails(html,{id:'12'},''),/identity mismatch/);
 assert.throws(()=>parseDetails(html.replaceAll(host,'https://dafilms.com'),{id:'11'},''),/source host/);
 const alternate=html.replace('<h1 class="detail-h1">Film &amp; Friends</h1>','').replace('<dl>','<h2 class="detail-h2 title">Masterclass</h2><dl>');
 assert.equal(parseDetails(alternate,{id:'11'},'').title,'Masterclass');
});
test('DAFilms refuses partial exports at import',()=>{
 const payload={providerId:'dafilms',scope:'Americas',complete:true,expectedTotal:1,records:[{}],errors:[]};
 assert.equal(readExport(payload,{forImport:true}).length,1);
 for(const patch of [{complete:false},{expectedTotal:2},{errors:[{}]}])assert.throws(()=>readExport({...payload,...patch},{forImport:true}),/incomplete/);
});
