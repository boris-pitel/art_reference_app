import test from 'node:test';
import assert from 'node:assert/strict';
import {provider} from '../providers/hbo_max/index.js';
import {parsePrime} from '../providers/prime_video/parse.js';
const services=[{id:1899,name:'HBO Max'}],options={target:provider,subscriptions:new Set([1899])};
const fixture={id:42,title:'Fixture',name:'Fixture',release_date:'2020-01-01',first_air_date:'2020-01-01',keywords:{keywords:[],results:[]},'watch/providers':{results:{US:{link:'https://www.themoviedb.org/movie/42/watch?locale=US',flatrate:[{provider_id:1899},{provider_id:1825}]}}}};
test('HBO Max films and series receive explicit US HBO Max subscription evidence',()=>{
 for(const type of ['movie','tv']){const row=parsePrime(fixture,type,services,'2026-11-24T00:00:00Z',options);assert.equal(row.providerId,'hbo_max');assert.equal(row.providerMovieId,type+':42');assert.equal(row.accessOptions.length,1);assert.equal(row.accessOptions[0].externalProviderId,'1899');assert.equal(row.offers[0].accessType,'subscription');}
});
test('other services and rent-only offers cannot manufacture HBO Max availability',()=>{
 const item=structuredClone(fixture);item['watch/providers'].results.US.flatrate=[{provider_id:1825}];item['watch/providers'].results.US.rent=[{provider_id:1899}];assert.equal(parsePrime(item,'movie',services,'2026-11-24T00:00:00Z',options).excluded,true);
});
