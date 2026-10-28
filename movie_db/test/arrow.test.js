import test from 'node:test';
import assert from 'node:assert/strict';
import {page,traverse,parseFilm,sourceUrl,scope,exclusionReason} from '../providers/arrow/parse.js';
import {readExport} from '../providers/arrow/index.js';
const card=(id,type='video',title='Film')=>`<li data-item-id="${id}" data-item-type="${type}"><a class="browse-item-link" href="/videos/film"><strong>${title}</strong></a><span class="duration-container">1:12:02</span></li>`;
test('ARROW main feature excludes bonus section despite identical card structure',()=>{
 const p=page(`<section class="collection-movie"><section class="movie-container">${card(1)}</section><section>${card(2,'video','Interview')}</section></section>`,sourceUrl('/film'));
 assert.equal(p.items.length,1);assert.equal(p.items[0].durationSeconds,4322);assert.deepEqual(p.extras,[{id:'2',title:'Interview'}]);
});
test('ARROW generic collection-series layout is a playlist, not evidence of a TV series',()=>{
 const p=page(`<section class="collection-series">${card(3,'movie')}</section>`,sourceUrl('/theme'));
 assert.equal(p.series,false);assert.equal(p.items[0].type,'movie');
});
test('ARROW traversal follows pagination and rejects repeats, empty pages and foreign links',async()=>{
 const start=sourceUrl('/theme'),next=start+'?html=1&page=2';
 const p=await traverse(start,async u=>u===start?card(1)+`<a href="/theme?html=1&amp;page=2">More</a>`:card(2));assert.equal(p.items.length,2);
 await assert.rejects(traverse(start,async()=>card(1)+`<a href="${next}">More</a>`),/Duplicate|Repeated/);
 await assert.rejects(traverse(start,async()=>''),/Empty/);assert.throws(()=>sourceUrl('https://other.example/film'),/URL/);
});
test('ARROW production metadata uses explicit roles, exact video identity and runtime',()=>{
 const item={id:'1',title:'Film',url:sourceUrl('/videos/film'),durationSeconds:4322};
 const html=`<meta property="og:url" content="${item.url}"><meta name="description" content="1988 • United States • Directed by Director Name&#10;&#10;Synopsis"><a data-track-content-id="1" data-meta-field-name="casts" data-meta-field-value="Actor">Actor</a>`;
 const r=parseFilm(html,item,'2026-10-28T12:00:00Z');assert.equal(r.year,1988);assert.equal(r.country,'United States');assert.equal(r.director,'Director Name');assert.equal(r.description,'Synopsis');assert.equal(r.cast,'Actor');assert.equal(r.durationSeconds,4322);assert.equal(r.runtimeMinutes,72);assert.deepEqual(r.offers,[]);assert.equal(r.genres,null);
 assert.throws(()=>parseFilm(html,{...item,id:'2'},r.checkedAt),/identity/);
 assert.throws(()=>parseFilm(html,{...item,url:sourceUrl('/wrong')},r.checkedAt),/identity/);
});
test('ARROW trial or count-mismatched exports cannot be imported',()=>{
 const p={providerId:'arrow',scope,records:[{}],complete:true,expectedTotal:1,sourceVideoCount:1,detailExcluded:0,excluded:[],errors:[]};assert.equal(readExport(p,{forImport:true}).length,1);
 assert.throws(()=>readExport({...p,complete:false},{forImport:true}),/Incomplete/);assert.throws(()=>readExport({...p,expectedTotal:2},{forImport:true}),/Incomplete/);
 assert.throws(()=>readExport({...p,sourceVideoCount:2},{forImport:true}),/Incomplete/);
});
test('ARROW excludes explicit supplementary titles and numbered episodes, preserving real film titles',()=>{
 for(const title of ['Film - Original US Trailer','Film (Audio-commentary by Critic)','Interview with star Actor','Show - Episode 2: Story'])assert.ok(exclusionReason({title}));
 for(const title of ['Trailer Park Boys','Battles Without Honor and Humanity: Final Episode','Interview with the Vampire','Introduction'])assert.equal(exclusionReason({title}),null);
});
test('ARROW accepts sparse public video pages only with matching video heading and canonical URL',()=>{
 const item={id:'1',title:'Film',url:sourceUrl('/videos/film'),durationSeconds:4322};
 const html=`<meta property="og:url" content="${item.url}"><meta name="description" content="Synopsis"><h1 class="video-title">Film</h1>`;
 assert.equal(parseFilm(html,item,'2026-10-28T12:00:00Z').detailsStatus,'basic_html');assert.throws(()=>parseFilm(html,{...item,title:'Other'},'2026-10-28T12:00:00Z'),/identity/);
});
