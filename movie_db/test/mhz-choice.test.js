import test from 'node:test';import assert from 'node:assert/strict';
import {discover,parseDetails,host,scope} from '../providers/mhz_choice/parse.js';import {readExport} from '../providers/mhz_choice/index.js';
const item={id:'1',type:'series',title:'Series',url:host+'/series',collections:[host+'/nordic-noir']};
const html=header=>`<meta property="og:url" content="${item.url}"><meta property="og:image" content="https://example.com/poster.jpg"><meta name="description" content="${header}&#10;Synopsis"><h1 class="collection-title">Series</h1><a data-track-content-id="1"></a><select><option value="${host}/series/season:1">Season 1</option><option value="${host}/series/season:2">Season 2</option></select>`;
test('MHz Choice distinguishes series-level production metadata, languages and seasons from episode runtime',()=>{
 const r=parseDetails(html('MYSTERY | SWEDEN | SCANDINAVIAN CRIME FICTION | SWEDISH WITH ENGLISH SUBTITLES | TV-14 |&#10;2006'),item,'2026-10-28T12:00:00Z');
 assert.equal(r.contentType,'series');assert.equal(r.seasonCount,2);assert.equal(r.country,'Sweden');assert.equal(r.year,2006);assert.deepEqual(r.spokenLanguages,['Swedish']);assert.equal(r.subtitles,'English');assert.ok(r.genres.includes('Nordic Noir'));assert.equal(r.description,'Synopsis');assert.equal(r.durationSeconds,null);assert.equal(r.director,null);assert.deepEqual(r.offers,[]);
 assert.throws(()=>parseDetails(html('MYSTERY | SWEDEN | SWEDISH WITH ENGLISH SUBTITLES | TV-14 | 2006'),{...item,id:'2'},r.checkedAt),/identity/);
});
test('MHz Choice catalogue cannot silently skip empty pages or repeated series',async()=>{
 const card='<li data-item-id="1" data-item-type="series"><a class="browse-item-link" href="/series"><strong>Series</strong></a></li>';
 assert.equal((await discover(async()=>card)).items.length,1);
 await assert.rejects(discover(async()=>''),/Empty/);
 await assert.rejects(discover(async()=>card+'<a href="/nordic-noir?html=1&amp;page=2">Next</a>'),/Duplicate|Repeated/);
});
test('MHz Choice import rejects trial and unreconciled exports',()=>{
 const p={providerId:'mhz_choice',scope,records:[{}],expectedTotal:1,sourceTitleCount:1,detailExcluded:0,excluded:[],duplicates:[],errors:[],complete:true};assert.equal(readExport(p,{forImport:true}).length,1);assert.throws(()=>readExport({...p,complete:false},{forImport:true}),/Incomplete/);assert.throws(()=>readExport({...p,expectedTotal:2},{forImport:true}),/Incomplete/);assert.throws(()=>readExport({...p,sourceTitleCount:2},{forImport:true}),/Incomplete/);
});

test('MHz Choice fills missing country and genre only from explicit official category evidence',()=>{
 const input={...item,collections:[host+'/comedy'],categoryEvidence:[{field:'country',value:'France',url:host+'/france'},{field:'genre',value:'Comedy',url:host+'/comedy'}]};
 const plain=`<meta property="og:url" content="${item.url}"><meta name="description" content="A complete plot without production header."><h1 class="collection-title">Series</h1><a data-track-content-id="1"></a>`;
 const row=parseDetails(plain,input,'2026-10-28T12:00:00Z');assert.equal(row.country,'France');assert.deepEqual(row.genres,['Comedy']);assert.equal(row.description,'A complete plot without production header.');assert.equal(row.rawSource.categoryEnrichment.length,2);assert.ok(!row.genres.includes('Nordic Noir'));
});
