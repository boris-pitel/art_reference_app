import test from 'node:test';
import assert from 'node:assert/strict';
import {provider} from '../providers/hulu/index.js';
import {parsePrime} from '../providers/prime_video/parse.js';
const services=[{id:15,name:'Hulu'}],options={target:provider,subscriptions:new Set([15])};
const fixture={id:42,title:'Fixture',name:'Fixture',release_date:'2020-01-01',first_air_date:'2020-01-01',keywords:{keywords:[],results:[]},'watch/providers':{results:{US:{link:'https://www.themoviedb.org/movie/42/watch?locale=US',flatrate:[{provider_id:15},{provider_id:1899}]}}}};
test('Hulu films and series receive explicit US Hulu subscription evidence',()=>{
 for(const type of ['movie','tv']){const row=parsePrime(fixture,type,services,'2026-11-24T00:00:00Z',options);assert.equal(row.providerId,'hulu');assert.equal(row.providerMovieId,type+':42');assert.equal(row.accessOptions.length,1);assert.equal(row.accessOptions[0].externalProviderId,'15');assert.equal(row.offers[0].accessType,'subscription');}
});
test('other services and rent-only offers cannot manufacture Hulu availability',()=>{
 const item=structuredClone(fixture);item['watch/providers'].results.US.flatrate=[{provider_id:1899}];item['watch/providers'].results.US.rent=[{provider_id:15}];assert.equal(parsePrime(item,'movie',services,'2026-11-24T00:00:00Z',options).excluded,true);
});
