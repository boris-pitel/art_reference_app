import test from 'node:test';
import assert from 'node:assert/strict';
import {pageData,subscriptionLive,normalizeFilm,fetchCatalogue} from '../providers/mubi/parse.js';
import {readExport} from '../providers/mubi/index.js';
const stamp='2026-10-27T12:00:00Z';
const film={id:42,slug:'fixture',title:'Fixture',year:2024,duration:99,directors:[{name:'Director'}],historic_countries:['France'],genres:['Drama'],short_synopsis:'A film',still_url:'https://example.com/art.jpg',consumable:{film_id:42,availability:'live',available_at:'2026-10-01T00:00:00Z',availability_ends_at:'2027-01-01T00:00:00Z',offered:[{type:'catalogue'}],playback_languages:{audio_options:['French'],subtitle_options:['English'],media_options:{duration:5934}}}};
test('MUBI verifies live subscription state, identity and dates rather than trailer presence',()=>{
 assert.equal(subscriptionLive(film,Date.parse(stamp)),true);
 for(const change of [{film_id:99},{availability:'upcoming'},{offered:[{type:'rental'}]},{available_at:'2027-01-01'},{availability_ends_at:'2026-01-01'},{available_at:'bad'}])assert.equal(subscriptionLive({...film,consumable:{...film.consumable,...change}},Date.parse(stamp)),false);
 assert.equal(subscriptionLive({...film,consumable:null,trailer_url:'https://example.com/trailer'},Date.parse(stamp)),false);
});
test('MUBI keeps region-specific playback details and exact duration',()=>{
 const row=normalizeFilm(film,'https://mubi.com/en/browse',stamp);
 assert.equal(row.durationSeconds,5934);assert.equal(row.runtimeMinutes,99);
 assert.deepEqual(row.spokenLanguages,['French']);assert.equal(row.subtitles,'English');
 assert.equal(row.offers[0].countryCode,'US');assert.equal(row.offers[0].accessType,'subscription');
 assert.equal(normalizeFilm({...film,consumable:null},'https://mubi.com/en/browse',stamp).offers.length,0);
 assert.equal(normalizeFilm({...film,consumable:{...film.consumable,availability:'upcoming'}},'https://mubi.com/en/browse',stamp).detailsStatus,'upcoming');
 assert.throws(()=>normalizeFilm({...film,episode:{}},'',stamp),/standalone/);
});
test('MUBI rejects unknown or non-US observed region',()=>{
 const html=country=>`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({props:{initialState:{appState:{httpContext:{'Client-Country':country}}},pageProps:{hello:'world'}}})}</script>`;
 assert.equal(pageData(html('US')).hello,'world');
 assert.throws(()=>pageData(html('CA')),/region/);assert.throws(()=>pageData(html(null)),/region/);
});
test('MUBI catalogue pagination reconciles films and excluded series',async()=>{
 const make=(page,items)=>({url:'https://mubi.com/en/browse?page='+page,checkedAt:stamp,data:{initialSortId:'alphabetical',initialPageNum:page,initialResultsPage:{results:items,meta:{current_page:page,next_page:page===1?2:null,total_count:2,total_pages:2}}}});
 const result=await fetchCatalogue(async page=>make(page,page===1?[film]:[{...film,id:43,episode:{},series:{title:'Series'}}]));
 assert.equal(result.films.length,1);assert.equal(result.excluded.length,1);assert.equal(result.totalEntries,2);
 await assert.rejects(()=>fetchCatalogue(async page=>make(page,[film])),/duplicate/);
});
test('MUBI trial exports and inconsistent totals cannot be imported',()=>{
 const payload={providerId:'mubi',region:'US',records:[{}],excluded:[],expectedTotal:1,catalogueTotal:1,complete:true,errors:[]};
 assert.equal(readExport(payload,{forImport:true}).length,1);
 assert.throws(()=>readExport({...payload,complete:false},{forImport:true}),/incomplete/);
 assert.throws(()=>readExport({...payload,catalogueTotal:2},{forImport:true}),/incomplete/);
});
test('current Browse shape requires verified final route and page metadata',async()=>{
 const make=()=>({url:'https://mubi.com/en/browse?sort=alphabetical&page=1',checkedAt:stamp,data:{sorting:{sort_options:[{id:'alphabetical'}]},initialResultsPage:{results:[film],meta:{current_page:1,next_page:null,total_count:1,total_pages:1}}}});
 assert.equal((await fetchCatalogue(async()=>make())).films.length,1);
 for(const url of ['https://mubi.com/en/browse?sort=popularity&page=1','https://mubi.com/en/browse?sort=alphabetical&page=2'])await assert.rejects(()=>fetchCatalogue(async()=>({...make(),url})),/pagination/);
 await assert.rejects(()=>fetchCatalogue(async()=>{const r=make();r.data.initialResultsPage.meta.current_page=2;return r;}),/pagination/);
});
