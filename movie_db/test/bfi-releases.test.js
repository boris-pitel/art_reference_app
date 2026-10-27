import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCredits,matchRelease} from '../enrichment/bfi-releases.js';
import {enrichExport} from '../enrichment/core.js';
const body='<p>Shown across the UK</p><h2>Credits</h2><p><span>UK</span> 1921-1923<br/>75min</p><p>Dir Maurice Elvey, George Ridgwell<br/>With Eille Norwood</p><h2>Venues</h2><p>France 2025</p>';
const row={title:'Silent Sherlock: Three Classic Cases',year:2025,director:'Maurice Elvey, George Ridgwell'};
const candidate={id:'release-1',title:row.title,url:'https://www.bfi.org.uk/bfi-film-releases/silent-sherlock-three-classic-cases',publishedAt:'2025-10-24',restoration:true,credits:parseCredits(body)};
test('BFI parses explicit credits countries and original year ranges, excluding venue and prose references',()=>{
 const credits=parseCredits(body);assert.equal(credits.country,'United Kingdom');assert.equal(credits.originalYears,'1921-1923');assert.equal(credits.creditsLines.includes('France 2025'),false);
 assert.equal(parseCredits('<p>UK 1921</p>'),null);
 assert.equal(parseCredits('<h2>Credits</h2><p>Imaginaryland 2000</p>'),null);
 assert.equal(parseCredits('<h2>Credits</h2><p>France/Italy 1965</p>')?.country,'France / Italy');
});
test('BFI restoration matching requires title, directors and corroborating dates; ambiguity stays unresolved',()=>{
 assert.equal(matchRelease(row,[candidate]).status,'matched');
 for(const change of [{title:'Sherlock'},{director:'Someone Else'},{year:1990},{year:null}])assert.equal(matchRelease({...row,...change},[candidate]).status,'needs-review');
 assert.equal(matchRelease(row,[{...candidate,restoration:false}]).status,'needs-review');
 assert.equal(matchRelease(row,[candidate,{...candidate,id:'other'}]).status,'needs-review');
 assert.equal(matchRelease({...row,year:1922},[{...candidate,restoration:false}]).status,'matched');
});
test('generic export enrichment fills only missing fields and retains provenance and streaming data',async()=>{
 const records=[{...row,providerMovieId:'1',country:null,offers:[],rawSource:{catalogue:'original'}},{...row,providerMovieId:'2',country:'France',offers:[]}];
 const adapter={id:'bfi_releases',lookup:async rows=>rows.map(row=>({row,...matchRelease(row,[candidate])}))};
 const result=await enrichExport(records,adapter);
 assert.equal(result.records[0].country,'United Kingdom');assert.equal(result.records[0].year,2025);assert.deepEqual(result.records[0].offers,[]);
 assert.equal(result.records[0].rawSource.catalogue,'original');assert.equal(result.records[0].rawSource.enrichment.bfi_releases.sourceUrl,candidate.url);
 assert.equal(result.records[1].country,'France');assert.equal(records[0].country,null);
});
