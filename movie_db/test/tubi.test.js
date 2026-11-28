import test from 'node:test';import assert from 'node:assert/strict';
import {chooseTubiMatch} from '../providers/tubi/match.js';
import {parseTubi,provider} from '../providers/tubi/parse.js';import {validate} from '../core/validate.js';
const fixture=()=>({id:123,title:'A film',original_title:'Фильм',original_language:'ru',release_date:'1979-01-01',runtime:44,credits:{crew:[{name:'Director',job:'Director'}],cast:[]},keywords:{keywords:[]},'watch/providers':{results:{US:{link:'https://www.themoviedb.org/movie/123/watch?locale=US',ads:[{provider_id:73}]}}}});
test('Tubi imports Russian films with ads without requiring subtitles or a minimum feature runtime',()=>{const row=validate([parseTubi(fixture(),'2026-11-28T14:00:00Z')],provider)[0];assert.equal(row.runtimeMinutes,44);assert.equal(row.offers[0].accessType,'ads');assert.equal(row.subtitles,null);assert.equal(row.providerMovieId,'movie:123');});
test('Tubi requires per-title US availability and preserves verified direct watch links',()=>{const movie=fixture();delete movie['watch/providers'].results.US;assert.equal(parseTubi(movie,'now').excluded,true);const other=fixture();other.original_language='en';assert.equal(parseTubi(other,'now').excluded,true);assert.equal(parseTubi(fixture(),'now',{directUrl:'https://tubitv.com/movies/99/a-film'}).watchUrl,'https://tubitv.com/movies/99/a-film');assert.throws(()=>parseTubi(fixture(),'now',{directUrl:'https://evil.example/movie/99'}));});
test('Tubi matching prefers verified identities and does not merge unrelated same-title films',()=>{
 const row=parseTubi(fixture(),'now'),base={id:1,title:'A film',year:1979,director:'Other Director',content_type:'film'};
 assert.equal(chooseTubiMatch(row,[{...base,externalId:'movie:123'}]).movieId,1);
 assert.equal(chooseTubiMatch(row,[base]).review,true);
 assert.equal(chooseTubiMatch(row,[{...base,content_type:'series'}]).newTitle,true);
 assert.equal(chooseTubiMatch(row,[{...base,year:null}]).review,true);
 assert.equal(chooseTubiMatch(row,[{...base,director:'Director',runtime_minutes:44,country:null}]).movieId,1);
});
