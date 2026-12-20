import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase,importMovies} from '../core/database.js';
import {createBrowserCatalogue} from '../core/browse.js';
import {ensureRegionalSchema,parseWatchProviders,saveRegionalCheck,readRegionalAccess,normalizeRegion,serviceName} from '../core/regional-access.js';
import {matchesAccess,matchesProviders} from '../public/catalogue.js';

const tmdb={results:{
 US:{link:'https://www.themoviedb.org/movie/1/watch?locale=US',flatrate:[{provider_id:8,provider_name:'Netflix',display_priority:1}]},
 FR:{link:'https://www.themoviedb.org/movie/1/watch?locale=FR',flatrate:[{provider_id:8,provider_name:'Netflix',display_priority:2},{provider_id:1825,provider_name:'HBO Max Amazon Channel',display_priority:5}],
  rent:[{provider_id:2,provider_name:'Apple TV',display_priority:3}]},
 PT:{link:'javascript:alert(1)',flatrate:[{provider_id:8,provider_name:'Netflix Standard with Ads'},{provider_id:9,provider_name:'Netflix'}]}}};

test('TMDB watch providers are kept for the stored countries only, with channels and safe links',()=>{
 const [fr,pt]=parseWatchProviders(tmdb);
 assert.equal(fr.country,'FR');assert.equal(fr.link,'https://www.themoviedb.org/movie/1/watch?locale=FR');
 assert.deepEqual(fr.options.map(o=>[o.accessType,o.providerName]),[['subscription','Netflix'],['channel_subscription','HBO Max Amazon Channel'],['rent','Apple TV']]);
 assert.equal(pt.link,null);
 assert.deepEqual(parseWatchProviders({results:{}}).map(p=>p.options.length),[0,0]);
 assert.equal(serviceName('Netflix Standard with Ads'),'Netflix');assert.equal(serviceName('HBO Max Amazon Channel'),'HBO Max');
 assert.equal(normalizeRegion('fr'),'FR');assert.equal(normalizeRegion('US'),'');assert.equal(normalizeRegion('XX'),'');
});

test('a chosen country changes filters, provider matches, card services and details',()=>{
 const db=openDatabase(':memory:');
 try{
  importMovies(db,{id:'netflix',name:'Netflix US',website:'https://www.netflix.com/'},[1,2,3].map(i=>({providerId:'netflix',providerMovieId:'movie:'+i,title:'Film '+i,year:2000,director:'Someone',country:'France',
   description:'A film.',watchUrl:'https://www.themoviedb.org/movie/'+i+'/watch?locale=US',sourceUrl:'https://www.themoviedb.org/movie/'+i,checkedAt:'2026-12-01T00:00:00.000Z',offers:[{countryCode:'US',accessType:'subscription',url:'https://www.themoviedb.org/movie/'+i+'/watch?locale=US'}]})));
  ensureRegionalSchema(db);
  const ids=db.prepare('SELECT id FROM movies ORDER BY title').all().map(r=>r.id);
  saveRegionalCheck(db,ids[0],parseWatchProviders(tmdb),'2026-12-20T00:00:00.000Z');
  saveRegionalCheck(db,ids[1],parseWatchProviders({results:{}}),'2026-12-20T00:00:00.000Z');
  // ids[2] has not been checked yet.
  const browser=createBrowserCatalogue(db),count=params=>browser.browse(new URLSearchParams(params)).total;
  assert.equal(count({access:'subscription'}),3,'US data unchanged');
  assert.equal(count({access:'subscription',region:'FR'}),1);
  assert.equal(count({access:'available',region:'FR'}),1);
  assert.equal(count({access:'rent',region:'FR'}),1);
  assert.equal(count({access:'available',region:'PT'}),1);
  assert.equal(count({access:'available'}),3);
  assert.equal(count({region:'FR'}),3,'the catalogue itself stays complete');
  assert.equal(count({provider:'netflix',region:'FR'}),1);
  assert.equal(count({provider:'hbo_max',region:'FR'}),1,'HBO Max through an Amazon channel counts as HBO Max');
  assert.equal(count({provider:'netflix'}),3);
  assert.equal(count({access:'available',region:'XX'}),3,'an unknown country falls back to the US');
  const cards=browser.browse(new URLSearchParams({region:'FR'})).movies;
  assert.deepEqual(cards.find(c=>c.id===ids[0]).providers.map(p=>p.name),['Netflix','HBO Max']);
  assert.deepEqual(cards.find(c=>c.id===ids[1]).providers,[]);
  saveRegionalCheck(db,ids[2],parseWatchProviders({results:{FR:{flatrate:[{provider_id:3,provider_name:'JustWatch TV Free'}],rent:[{provider_id:2,provider_name:'Apple TV'}]}}}),'2026-12-20T00:00:00.000Z');
  assert.deepEqual(createBrowserCatalogue(db).browse(new URLSearchParams({region:'FR'})).movies.find(c=>c.id===ids[2]).providers.map(p=>p.name),['Rent or buy']);
  assert.equal(cards[0].regional,undefined);
  assert.deepEqual(browser.browse(new URLSearchParams()).movies[0].providers.map(p=>p.name),['Netflix US']);
  const details=readRegionalAccess(db,[ids[0]]);
  assert.deepEqual(Object.keys(details).sort(),['FR','PT']);
  assert.deepEqual(details.FR.options.map(o=>o.providerName),['Netflix','Apple TV','HBO Max Amazon Channel']);
  assert.deepEqual(details.PT.options.map(o=>o.providerName),['Netflix'],'plans of one service are shown once');
  assert.deepEqual(readRegionalAccess(db,[ids[1]]).FR.options,[]);
  // Saving again replaces the old options rather than adding to them.
  saveRegionalCheck(db,ids[0],parseWatchProviders({results:{FR:{rent:[{provider_id:2,provider_name:'Apple TV'}]}}}),'2026-12-21T00:00:00.000Z');
  assert.deepEqual(readRegionalAccess(db,[ids[0]]).FR.options.map(o=>o.accessType),['rent']);
 }finally{db.close();}
});

test('public-domain films count as free everywhere',()=>{
 assert.ok(matchesAccess({public_domain:true},'free','FR'));
 assert.ok(matchesAccess({public_domain:true},'available','PT'));
 assert.ok(!matchesAccess({public_domain:true},'subscription','PT'));
 assert.ok(!matchesProviders({providers:[{id:'netflix'}]},'netflix','FR'));
 assert.ok(matchesProviders({providers:[{id:'criterion'}]},'criterion','FR'),'other catalogues match as before');
});
