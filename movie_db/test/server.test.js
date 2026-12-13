import {importCourses} from '../learning/store.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import { openDatabase, importMovies } from '../core/database.js';
import { createApp } from '../server.js';
import {savePlots} from '../enrichment/omdb.js';
import {saveTmdb} from '../enrichment/tmdb-store.js';
import {MODEL_KEY,rank} from '../isearch/core.js';
import {rankSimilar} from '../isearch/similar.js';
import {ensureSubtitleSchema,saveSubtitleTrack} from '../subtitles/store.js';

test('read-only HTTP catalogue, details, missing IDs and route boundaries', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'movie-app-'));
  const path = join(folder, 'test.sqlite');
  const searchIndexPath=join(folder,'isearch.sqlite');
  const db = openDatabase(path);
  importMovies(db,{id:'test',name:'Test provider',website:'https://example.com'},[{
    providerId:'test',providerMovieId:'1',title:'Fixture film',year:2024,director:'Director',
    description:'Film description',durationSeconds:65,genres:['Drama','Documentary'],spokenLanguages:['French'],watchUrl:'https://example.com/watch',sourceUrl:'https://example.com',
    checkedAt:'2026-10-27T00:00:00Z',offers:[],accessOptions:[{countryCode:'US',accessType:'rent',externalProviderId:'10',providerName:'Amazon Video',url:'https://example.com/watch'},{countryCode:'US',accessType:'channel_subscription',externalProviderId:'197',providerName:'BritBox Amazon Channel',url:'https://example.com/watch'}]
  }]);
  const movieId=db.prepare('SELECT id FROM movies').get().id;
  savePlots(db,[{row:{id:movieId},status:'matched',imdbId:'tt1234567',plot:'Extended synopsis with a lighthouse.',checkedAt:'2026-10-28T00:00:00Z',evidence:{method:'fixture'}}]);
  saveTmdb(db,[{movieId,status:'matched',sourceId:'movie:9',sourceUrl:'https://www.themoviedb.org/movie/9',evidence:{method:'fixture'},keywords:[{id:6,name:'painting'}],rating:{score:8.123,votes:2517},checkedAt:'2026-10-30T00:00:00Z'}]);
  importCourses(db,{id:'proko',name:'Proko',website:'https://www.proko.com/'},[{providerId:'proko',externalId:'fixture',title:'Drawing Basics',instructors:['Instructor'],levels:['beginner'],captions:['English'],access:'paid',freeLessonCount:2,lessonCount:10,url:'https://www.proko.com/course/drawing-basics',description:'Charcoal portraits',checkedAt:'2026-11-01T12:00:00Z'}]);
  db.close();
  let searched=null;
  let modelInput, identifyInput, identifyBody, failModel=false;
  const app = createApp(path,{searchIndexPath,filmIdentification:{apiKey:'fixture',async request(url,options){
    assert.equal(url,'https://api.openai.com/v1/responses');
    identifyBody=JSON.parse(options.body);
    assert.equal(identifyBody.store,false);identifyInput=JSON.parse(identifyBody.input);
    const guesses=[
      {title:'Fixture film',year:2024,director:'Director',type:'film',reason:'It fits the hint.'},
      {title:'Missing film',year:2024,director:'Director',type:'film',reason:'A second possibility.'},
      {title:'Fixture film',year:2025,director:'director',type:'film',reason:'The year was off by one.'},
      {title:'Fixture film',year:2025,director:'Another Director',type:'film',reason:'A different film.'},
      ...Array.from({length:96},(_,index)=>({title:'Other film '+index,year:2024,director:'Director',type:'film',reason:'Another possibility.'})),
    ];
    const intent=identifyInput.query==='when was born poet Pushkin'?'out_of_scope':'title_search';
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({intent,guesses})}]}]});
  }},pickExplanations:{apiKey:'fixture',async request(url,options){
    assert.equal(url,'https://api.openai.com/v1/responses');
    const body=JSON.parse(options.body);
    assert.equal(body.model,'gpt-6-luna');assert.equal(body.store,false);
    modelInput=JSON.parse(body.input);
    const picks=[{id:failModel?movieId+1:movieId,reason:'A catalog-based explanation.'}];
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({picks})}]}]});
  }},plotMatches:{apiKey:'fixture',async request(url,options){
    const body=JSON.parse(options.body);
    assert.equal(body.model,'gpt-6.1-terra');
    const {candidates}=JSON.parse(body.input);
    assert.deepEqual(candidates,[{id:movieId,passages:['Film description','Extended synopsis with a lighthouse.']}]);
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({matches:[{id:movieId,quote:'synopsis with a lighthouse',strength:'full'}]})}]}]});
  }},intelligentSearch:{async search(query,movies){searched={query,ids:movies.map(m=>m.id)};return {results:movies.map(m=>({id:m.id,score:0.5,reasons:[],excerpt:m.description})),interpretation:{countries:[]}};},close(){}}});
  try {
    app.listen(0,'127.0.0.1'); await once(app,'listening');
    const base = `http://127.0.0.1:${app.address().port}`;
    assert.match((await fetch(base+'/activity.js')).headers.get('content-type'),/text\/javascript/);
    assert.match((await fetch(base+'/activity.css')).headers.get('content-type'),/text\/css/);
    const learning=await(await fetch(base+'/api/learning?q=charcoal')).json();assert.equal(learning.total,1);assert.equal(learning.courses[0].description,undefined);
    const course=await(await fetch(base+'/api/learning/'+learning.courses[0].id)).json();assert.equal(course.description,'Charcoal portraits');assert.equal((await fetch(base+'/api/learning/999999')).status,404);assert.equal((await fetch(base+'/learning')).status,200);
    const meta=await (await fetch(base+'/api/browse/meta')).json();assert.equal(meta.total,1);
    assert.equal(meta.canIdentify,true);
    const previewParams=new URLSearchParams({q:'a story I remember',director:'Director',language:'French',provider:'test',access:'rent'});
    const previewResponse=await fetch(base+'/api/isearch/identify-preview?'+previewParams);
    assert.equal(previewResponse.status,200);
    assert.match(previewResponse.headers.get('content-type'),/text\/html/);
    const previewHtml=await previewResponse.text();
    assert.match(previewHtml,/<h2>Your hint<\/h2><pre>a story I remember<\/pre>/);
    const payload=JSON.parse(previewHtml.match(/<summary>Full request body<\/summary><pre>([\s\S]+?)<\/pre>/)[1]);
    const escaped=await fetch(base+'/api/isearch/identify-preview?q='+encodeURIComponent('<script>no</script>')).then(r=>r.text());
    assert.match(escaped,/<pre>&lt;script&gt;no&lt;\/script&gt;<\/pre>/);
    assert.equal(identifyBody,undefined);
    assert.equal(payload.model,'gpt-6.1-terra');
    assert.equal(payload.temperature,0);
    assert.equal(payload.text.format.schema.properties.guesses.maxItems,20);
    assert.equal((await fetch(base+'/api/isearch?identify=1&preview=1&q=clue',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'}})).status,400);
    assert.equal(identifyBody,undefined);
    assert.deepEqual(JSON.parse(payload.input),{query:'a story I remember',filters:{director:'Director',language:'French'}});
    const identify=async (provider,maxResults)=>{
      const params=new URLSearchParams({identify:'1',q:'a story I remember',director:'Director',language:'French',provider,access:'rent'});
      if(maxResults!==undefined)params.set('maxResults',String(maxResults));
      const response=await fetch(base+'/api/isearch?'+params,{method:'POST',headers:{Origin:base,'Content-Type':'application/json'}});
      assert.equal(response.status,200);
      return (await response.json()).guesses;
    };
    const identified=await identify('test');
    assert.equal(identified.length,20);
    assert.deepEqual(identifyBody,payload);
    assert.deepEqual(identifyInput,{query:'a story I remember',filters:{director:'Director',language:'French'}});
    assert.equal(identified[0].movieId,movieId);assert.equal(identified[0].catalogStatus,'match');
    assert.equal(identified[1].catalogStatus,'unmatched');
    assert.equal(identified[2].movieId,movieId);
    assert.equal(identified[2].year,2024);
    assert.equal(identified[2].catalogStatus,'match');
    assert.equal(identified[3].catalogStatus,'unmatched');
    assert.equal(searched,null);
    const filteredGuess=(await identify('missing'))[0];
    assert.equal(filteredGuess.catalogStatus,'filtered');assert.deepEqual(filteredGuess.excludedBy,['Provider']);
    assert.equal((await identify('test',3)).length,3);
    assert.equal(identifyBody.text.format.schema.properties.guesses.maxItems,3);
    assert.match(identifyBody.instructions,/Return up to 3 plausible titles/);
    assert.equal((await identify('test',99)).length,99);
    assert.equal(identifyBody.text.format.schema.properties.guesses.maxItems,99);
    assert.ok(identifyBody.max_output_tokens>payload.max_output_tokens);
    const invalidLimit=await fetch(base+'/api/isearch?identify=1&q=test&maxResults=100',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'}});
    assert.equal(invalidLimit.status,400);
    assert.equal((await fetch(base+'/api/isearch/identify-preview?q=test&maxResults=0')).status,400);
    const rejected=await fetch(base+'/api/isearch?'+new URLSearchParams({identify:'1',q:'when was born poet Pushkin'}),{method:'POST',headers:{Origin:base,'Content-Type':'application/json'}});
    assert.equal(rejected.status,200);
    assert.deepEqual(await rejected.json(),{guesses:[],outOfScope:true});
    const page=await (await fetch(base+'/api/browse?limit=1')).json();assert.equal(page.movies.length,1);assert.equal(page.total,1);assert.equal(page.movies[0].description,undefined);assert.equal(page.movies[0].subjects,undefined);
    assert.equal((await (await fetch(base+'/api/browse?ids=')).json()).total,0);
    assert.deepEqual((await (await fetch(base+'/api/people?kind=director&q=Dire')).json()).names,['Director']);
    assert.equal((await fetch(base+'/api/people?kind=bad')).status,400);
    const catalogue = await (await fetch(base+'/api/catalogue')).json();
    assert.equal(catalogue.movies.length,1);
    assert.equal(catalogue.movies[0].providers[0].name,'Test provider');
    for (const word of ['description','drama','french','test provider']) assert.ok(catalogue.movies[0].search_text.includes(word));
    assert.equal(catalogue.movies[0].checked_at,'2026-10-27T00:00:00Z');
    const details = await (await fetch(base+'/api/movies/'+catalogue.movies[0].id)).json();
    assert.equal(details.ratings[0].source,'tmdb');assert.equal(details.ratings[0].score,8.123);assert.equal(details.ratings[0].votes,2517);
    assert.deepEqual(page.movies[0].ratings,details.ratings);
    assert.equal(details.description,'Film description');
    assert.equal(details.iSearchSubtitles,null);
    const index=new DatabaseSync(searchIndexPath);
    try{
      ensureSubtitleSchema(index);
      const meta=index.prepare('INSERT INTO metadata VALUES (?,?)');
      meta.run('ready','true');meta.run('model',MODEL_KEY);
      const readDetails=async()=>await (await fetch(base+'/api/movies/'+movieId)).json();
      assert.equal((await readDetails()).iSearchSubtitles,false);
      await saveSubtitleTrack(index,[{id:movieId,title:'Fixture film',year:2024}],
        {key:'fixture',language:'en',quality:'human',sourceUrl:'https://example.com/subtitles',termsUrl:'https://example.com/terms'},
        [{startMs:0,endMs:3000,text:'Example dialogue'}],async texts=>texts.map(()=>[1]));
      assert.equal((await readDetails()).iSearchSubtitles,true);
    }finally{index.close();}
    assert.equal(details.extendedPlots[0].plot,'Extended synopsis with a lighthouse.');
    assert.ok(catalogue.movies[0].search_text.includes('lighthouse'));
    assert.ok(catalogue.movies[0].search_text.includes('painting'));assert.equal(details.subjects[0].name,'painting');assert.equal(details.subjects[0].source,'tmdb');
    const smart=await (await fetch(base+'/api/isearch?q=lonely%20on%20shore&provider=test')).json();
    assert.equal(smart.results[0].id,movieId);assert.deepEqual(searched,{query:'lonely on shore',ids:[movieId]});
    assert.equal(smart.canExplain,true);assert.equal(modelInput,undefined);
    assert.equal(smart.canCheckPlots,true);
    const plotCheck=await fetch(base+'/api/isearch?q=lighthouse&provider=test&plotMatches=1',{
      method:'POST',headers:{Origin:base,'Content-Type':'application/json'}
    });
    assert.equal(plotCheck.status,200);
    assert.deepEqual(await plotCheck.json(),{ids:[movieId],checked:1,additional:[]});
    const explain=(origin=base,provider='test')=>fetch(base+'/api/isearch?q=lonely%20on%20shore&provider='+provider,{
      method:'POST',headers:{Origin:origin,'Content-Type':'application/json'}
    });
    assert.equal((await explain('https://example.org')).status,403);
    assert.deepEqual(await (await explain(base,'missing')).json(),{picks:[]});
    assert.equal(modelInput,undefined);
    assert.deepEqual(await (await explain()).json(),{picks:[{id:movieId,title:'Fixture film',year:2024,reason:'A catalog-based explanation.'}]});
    assert.equal(modelInput.query,'lonely on shore');
    assert.equal(modelInput.movies[0].description,'Film description');
    assert.deepEqual(Object.keys(modelInput.movies[0]),['id','title','year','director','country','genres_json','description']);
    failModel=true;
    assert.equal((await explain()).status,502);
    const titleOnly=await(await fetch(base+'/api/isearch?q=artist&search=lighthouse')).json();assert.equal(titleOnly.results.length,0);
    const noDocumentaries=await(await fetch(base+'/api/isearch?q=artist&excludeDocumentaries=1')).json();assert.equal(noDocumentaries.results.length,0);assert.equal(noDocumentaries.eligible,0);
    const rentable=await(await fetch(base+'/api/isearch?q=artist&access=rent')).json();assert.equal(rentable.eligible,1);const subscription=await(await fetch(base+'/api/isearch?q=artist&access=subscription')).json();assert.equal(subscription.eligible,0);assert.equal(details.access_options.length,2);
    const filtered=await(await fetch(base+'/api/isearch?q=lonely&provider=missing')).json();assert.equal(filtered.results.length,0);
    assert.equal((await fetch(base+'/api/isearch?q=')).status,400);
    assert.equal((await fetch(base+'/api/isearch?q='+ 'x'.repeat(601))).status,400);
    assert.equal(details.duration_seconds,65);
    assert.deepEqual(JSON.parse(details.genres_json),['Drama','Documentary']);
    assert.deepEqual(JSON.parse(details.spoken_languages_json),['French']);
    assert.equal(details.listings[0].offers.length,0);
    assert.equal((await fetch(base+'/api/movies/999')).status,404);
    assert.equal((await fetch(base+'/data/movies.sqlite')).status,404);
    assert.equal((await fetch(base+'/api/catalogue',{method:'POST'})).status,405);
    const home = await fetch(base+'/');
    assert.equal(home.status,200);
    const homeHtml=await home.text();
    assert.match(homeHtml,/Your movie library/);
    assert.match(homeHtml,/id="frame-startup"[^>]+role="status".*Loading your collection/);
    const tabs=[['downloads','/downloads'],['browse','/'],['description','/?view=description'],
      ['to-watch','/?list=to-watch'],['recommendations','/?list=recommendations'],['watched','/?list=watched'],['friends','/friends'],['learning','/learning'],['classical','/classical']];
    for(const [active,path] of tabs){
      const html=path==='/'?homeHtml:await (await fetch(base+path)).text();
      const nav=html.match(/<nav class="library-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
      assert.ok(nav,path+' has library navigation');
      assert.deepEqual([...nav.matchAll(/id="tab-([^"]+)" href="([^"]+)"/g)].map(([,id,href])=>[id,href]),tabs);
      assert.deepEqual([...nav.matchAll(/id="tab-([^"]+)"[^>]+aria-current="page"/g)].map(([,id])=>id),[active]);
    }
    const detailHistory=await fetch(base+'/detail-history.js');assert.equal(detailHistory.status,200);
    const viewHistory=await fetch(base+'/view-history.js');assert.equal(viewHistory.status,200);assert.match(await viewHistory.text(),/createViewHistory/);
    assert.match(detailHistory.headers.get('content-type'),/text\/javascript/);
    assert.match(await detailHistory.text(),/export function createDetailHistory/);
  } finally {
    if (app.listening) await new Promise(resolve => app.close(resolve));
    rmSync(folder,{recursive:true,force:true});
  }
});

test('provider listings share one result and saved title while remakes stay separate', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'movie-groups-'));
  const path = join(folder, 'movies.sqlite');
  const db = openDatabase(path);
  const titles = [
    ['a', 'The Return', 1980, 'Roger Vadim', 'movie:10'],
    ['b', 'Le Retour', 1979, 'Roger Vadim', 'movie:10'],
    ['c', 'The Return', 2005, 'Another Director', 'movie:20'],
    ['d', 'The Return', 1980, 'Roger Vadim', null],
    ['e', 'Another Film', 1980, 'Roger Vadim', 'movie:30'],
    ['f', 'Another Film', 1980, 'Roger Vadim', 'movie:31'],
  ];
  const ids = [];
  for (const [providerId, title, year, director, sourceId] of titles) {
    importMovies(db, {id:providerId, name:providerId, website:'https://example.com'}, [{
      providerId, providerMovieId:'1', title, year, director, genres:providerId==='e'?['Documentary']:['Drama'],contentType:providerId==='f'?'series':'film',
      description:providerId==='c'?'A family returns home and confronts an unresolved disappearance.':null,
      watchUrl:'https://example.com/'+providerId, sourceUrl:'https://example.com/'+providerId,
      checkedAt:'2026-11-01T00:00:00Z', offers:[],
    }]);
    const {movie_id:id}=db.prepare('SELECT movie_id FROM provider_movies WHERE provider_id=?').get(providerId);
    ids.push(id);
    if (sourceId) saveTmdb(db, [{movieId:id,status:'matched',sourceId,
      sourceUrl:'https://www.themoviedb.org/'+sourceId.replace(':','/'),evidence:{method:'fixture'},
      keywords:[],checkedAt:'2026-11-01T00:00:00Z'}]);
  }
  db.close();
  const [original,alias,remake,fallback]=ids;
  const app = createApp(path, {identity:{localEmail:'owner@example.com'},plotMatches:{apiKey:'fixture',async request(url,options){
    const {candidates}=JSON.parse(JSON.parse(options.body).input);
    assert.deepEqual(candidates.map(row=>row.id),[remake]);
    const matches=[{id:remake,quote:'confronts an unresolved disappearance',strength:'full'}];
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({matches})}]}]});
  }},intelligentSearch:{async search(query,movies,{plotClues}={}){
    if(query==='unresolved disappearance')return {results:[{id:alias}],plotClues:plotClues?[
      {id:remake,plot:'A family returns home and confronts an unresolved disappearance.'},
    ]:[]};
    const candidates=[alias,original,remake].map((movieId,index)=>({
      movieId,vector:[1-index*0.1],text:'return',excerpt:'return',
    }));
    return rank(query,[1],candidates,movies,2);
  },async similar(seed,movies){
    assert.equal(seed.id,original);assert.equal(seed.year,1980);
    assert.ok(seed.memberIds.includes(alias));assert.ok(!movies.some(movie=>[original,alias,fallback].includes(movie.id)));
    return rankSimilar(seed,[1],movies.map(movie=>({movieId:movie.id,vector:[.8],excerpt:'Related stored plot'})),movies,new Map());
  }}});
  try {
    app.listen(0,'127.0.0.1'); await once(app,'listening');
    const base = 'http://127.0.0.1:'+app.address().port;
    const get=async route=>(await fetch(base+route)).json();
    const change=async (id,method)=>fetch(base+'/api/watchlist/'+id,{method,headers:{'Content-Type':'application/json'}});
    const first=await get('/api/browse?search=The+Return&exactTitle=1&limit=1');
    const second=await get('/api/browse?search=The+Return&exactTitle=1&limit=1&offset=1');
    assert.equal(first.total,2);
    assert.deepEqual([first.movies[0].id,second.movies[0].id],[original,remake]);
    assert.deepEqual(first.movies[0].providers.map(provider=>provider.id).sort(),['a','b','d']);
    assert.equal((await get('/api/browse?provider=d')).movies[0].id,fallback);
    assert.equal((await get('/api/browse?search=Another+Film&exactTitle=1')).total,2);
    const details=await get('/api/movies/'+alias);
    assert.equal(details.workId,original);
    assert.equal(details.title,'The Return');
    assert.equal(details.year,1980);
    assert.deepEqual(details.listings.map(listing=>listing.provider_id).sort(),['a','b','d']);
    const search=await get('/api/isearch?q=return');
    assert.deepEqual(search.results.map(result=>result.id),[alias,remake]);
    const expanded=await fetch(base+'/api/isearch?q=unresolved+disappearance&plotMatches=1',{
      method:'POST',headers:{Origin:base,'Content-Type':'application/json'}
    });
    assert.equal(expanded.status,200);
    assert.deepEqual(await expanded.json(),{ids:[remake],checked:1,additional:[
      {id:remake,excerpt:'A family returns home and confronts an unresolved disappearance.',reasons:[]},
    ]});
    const rankedCards=await get('/api/browse?'+new URLSearchParams({ids:search.results.map(result=>result.id).join(',')}));
    assert.deepEqual(rankedCards.movies.map(movie=>movie.id),[alias,remake]);
    const plotPage=new URLSearchParams({ids:[alias,remake].join(','),plotFirst:[remake,alias].join(','),sort:'oldest',limit:'1'});
    const plotFirst=await get('/api/browse?'+plotPage);
    plotPage.set('offset','1');
    const moreResults=await get('/api/browse?'+plotPage);
    assert.equal(plotFirst.total,2);
    assert.deepEqual([plotFirst.movies[0].id,moreResults.movies[0].id],[remake,alias]);
    assert.equal(rankedCards.movies[0].title,'The Return');
    assert.equal(rankedCards.movies[0].year,1980);
    assert.deepEqual(rankedCards.movies[0].providers.map(provider=>provider.id).sort(),['a','b','d']);
    const scopedCard=(await get('/api/browse?'+new URLSearchParams({ids:String(alias),provider:'b',year:'1979'}))).movies[0];
    assert.equal(scopedCard.id,alias);
    assert.equal(scopedCard.title,'The Return');
    const similar=await get('/api/movies/'+alias+'/similar');
    assert.deepEqual(similar.seed,{id:original,title:'The Return',year:1980});
    assert.deepEqual(similar.results.map(movie=>movie.id),[remake]);
    assert.equal(similar.results[0].title,'The Return');
    assert.equal(similar.results[0].plot,'A family returns home and confronts an unresolved disappearance.');
    assert.notEqual(similar.results[0].plot,similar.results[0].excerpt);
    assert.equal((await get('/api/movies/'+original+'/similar?mode=themes')).results[0].plot,similar.results[0].plot);
    assert.ok(similar.results[0].reasons.length);assert.equal(similar.basis.visualStyle,false);
    assert.equal((await get('/api/movies/'+original+'/similar?provider=b')).results.length,0);
    assert.equal((await get('/api/movies/'+original+'/similar?year=1980')).results.length,0);
    assert.equal((await fetch(base+'/api/movies/999999/similar')).status,404);
    assert.equal((await change(alias,'PUT')).status,200);
    assert.equal((await change(fallback,'PUT')).status,200);
    assert.deepEqual((await get('/api/watchlist')).items.map(item=>item.movie_id),[original]);
    assert.equal((await get('/api/browse?list=to-watch&provider=b')).movies[0].id,alias);
    assert.equal((await change(fallback,'DELETE')).status,200);
    assert.equal((await get('/api/watchlist')).items.length,0);
  } finally {
    if (app.listening) await new Promise(resolve => app.close(resolve));
    rmSync(folder,{recursive:true,force:true});
  }
});
