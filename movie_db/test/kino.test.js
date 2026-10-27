import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSnapshot, parseDetails } from '../providers/kino/parse.js';
import { readExport } from '../providers/kino/index.js';
const item={title:'The Film',summary:'Directed by A Director • Drama • 1980 • France • French with English subtitles',watchUrl:'https://watch.kinofilmcollection.com/the-film',posterUrl:'https://example.com/poster.jpg'};
function snapshot(){return {providerId:'kino',collectedAt:new Date().toISOString(),pages:[{url:'https://kinofilmcollection.com/search',items:[item],pagination:[]}]};}
const html=`<meta name="description" content="${item.summary}\nStarring Actor One\nA synopsis."><meta property="og:url" content="${item.watchUrl}"><meta property="og:image" content="https://example.com/poster.jpg"><div data-item-id="1"><div class="duration-container is-locked">02:30</div><strong>Trailer</strong></div><div data-item-id="2"><div class="duration-container is-locked">1:35:09</div><strong title="The Film">The Film</strong></div>`;
test('Kino browser snapshot rejects incomplete chains, duplicates, stale data and wrong hosts',()=>{
 assert.equal(validateSnapshot(snapshot()).length,1);
 const more=snapshot();more.pages[0].pagination=[{text:'»',url:'https://kinofilmcollection.com/search/?page=2'}];
 assert.throws(()=>validateSnapshot(more),/incomplete/);
 const duplicate=snapshot();duplicate.pages[0].items.push(item);assert.throws(()=>validateSnapshot(duplicate),/Duplicate/);
 assert.throws(()=>validateSnapshot({...snapshot(),collectedAt:'2000-01-01T00:00:00Z'}),/older/);
 const wrong=snapshot();wrong.pages[0].url='https://example.com/search';assert.throws(()=>validateSnapshot(wrong),/page/);
});
test('Kino parses main-film duration rather than trailer and retains explicit subtitle evidence',()=>{
 const row=parseDetails(html,item,item.watchUrl,'2026-10-27T00:00:00Z');
 assert.equal(row.durationSeconds,5709);assert.equal(row.rawSource.mainVideo.id,'2');
 assert.equal(row.year,1980);assert.equal(row.director,'A Director');assert.equal(row.country,'France');
 assert.equal(row.subtitles,'English');assert.equal(row.spokenLanguages,null);assert.equal(row.cast,'Actor One');
 assert.deepEqual(row.offers,[]);assert.equal(row.providerMovieId,'the-film');
});
test('ambiguous or absent film card keeps duration unknown; redirect cannot become film data',()=>{
 const row=parseDetails(html.replace('>The Film</strong>','>Different Film</strong>'),item,item.watchUrl,'2026-10-27T00:00:00Z');
 assert.equal(row.durationSeconds,null);
 assert.throws(()=>parseDetails(html,item,'https://watch.kinofilmcollection.com/browse',''),/redirected/);
 assert.throws(()=>parseDetails(html.replace('og:url','other'),item,item.watchUrl,''),/mismatched/);
});
test('Kino trials cannot be imported as complete catalogues',()=>{
 const payload={providerId:'kino',records:[{}],expectedTotal:1,complete:false,errors:[]};
 assert.throws(()=>readExport(payload,{forImport:true}),/incomplete/);
 assert.equal(readExport({...payload,complete:true},{forImport:true}).length,1);
 assert.throws(()=>readExport({...payload,complete:true,errors:[{}]},{forImport:true}),/incomplete/);
});
