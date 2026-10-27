import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFilmRecord,matchFilmRecord} from '../enrichment/bfi-films.js';
const id='cbd6238a-0768-5ce8-8c2f-9d6a42867cb2';
const film={uuid:id,name:'Shiraz',url:`/film/${id}/shiraz`,year:'1928',productionCountries:'India, United Kingdom, Germany',credits:{director:'Franz Osten'},links:{player:'https://player.bfi.org.uk/subscription/film/watch-shiraz-a-romance-of-india-1928-online'}};
const html=f=>`<script type="text/javascript">var initialPageState = ${JSON.stringify({componentState:{film:f}})}</script>`;
test('BFI general film parser uses structured production country and validates record identity',()=>{
 const record=parseFilmRecord(html(film),id);
 assert.equal(record.country,'India / United Kingdom / Germany');assert.equal(record.year,1928);
 assert.deepEqual(record.aliases,['shiraz a romance of india']);
 assert.throws(()=>parseFilmRecord(html({...film,uuid:'other'}),id),/identity/);
 assert.equal(parseFilmRecord(html({...film,productionCountries:null}),id).country,null);
});
test('BFI matching accepts explicit full-title aliases and records missing provider years',()=>{
 const candidate=parseFilmRecord(html(film),id),row={title:'Shiraz: A Romance of India',director:'Franz Osten',year:null};
 const match=matchFilmRecord(row,[candidate]);assert.equal(match.status,'matched');assert.equal(match.evidence.catalogueYear,null);assert.equal(match.evidence.sourceYear,1928);
 for(const change of [{director:'Someone Else'},{year:2025},{title:'Shiraz II'}])assert.equal(matchFilmRecord({...row,...change},[candidate]).status,'needs-review');
 assert.equal(matchFilmRecord(row,[candidate,{...candidate,id:'other'}]).status,'needs-review');
});
