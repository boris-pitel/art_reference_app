import test from 'node:test';
import assert from 'node:assert/strict';
import {documents,filterMovies,interpretQuery,rank} from '../isearch/core.js';
import {synonymMatches,dictionaryStats} from '../isearch/synonyms.js';
test('full WordNet is available locally without transitive sense merging',()=>{
 assert.ok(dictionaryStats().synsets>100000);
 assert.ok(dictionaryStats().terms>140000);
 assert.ok(synonymMatches('automobile','car').some(m=>m.to==='car'));
 assert.deepEqual(synonymMatches('prison','jail'),[]);
});
test('complete synonym title matches outrank plot similarities, while exact titles come first',()=>{
 const candidates=[{id:1,title:'Red Serpent'},{id:2,title:'Other Film'},{id:3,title:'Red Snake'},{id:4,title:'Blue Serpent'}];
 const docs=candidates.map(m=>({movieId:m.id,text:`${m.title}. A red snake appears.`,excerpt:'A red snake appears.',vector:[m.id===2?0.99:0.4,0]}));
 const result=rank('red snake',[1,0],docs,candidates);
 assert.deepEqual(result.results.slice(0,3).map(r=>r.id),[3,1,2]);
 assert.ok(result.results[1].reasons.includes('Title matches using synonyms'));
 assert.equal(result.results.find(r=>r.id===4).reasons.includes('Title matches using synonyms'),false);
 assert.equal(rank('red snake',[1,0],[{...docs[0],vector:[0.2,0]}],candidates).matched,0);
});
test('dictionary matches whole words and phrases in both directions',()=>{
 assert.deepEqual(synonymMatches('a kid with MEMORY LOSS','A child suffers amnesia.'),[{from:'kid',to:'child'},{from:'memory loss',to:'amnesia'}]);
 assert.deepEqual(synonymMatches('kids','child'),[{from:'kids',to:'child'}]);
 assert.deepEqual(synonymMatches('alien','alienation'),[]);
 assert.deepEqual(synonymMatches('ghost','ghost'),[]);
});
test('synonyms boost qualifying results with honest evidence but cannot bypass the similarity floor',()=>{
 const candidates=[{id:10,title:'A'},{id:11,title:'B'}];
 const docs=[{movieId:10,text:'A traveller arrives.',excerpt:'A traveller arrives.',vector:[0.6,0.8]},{movieId:11,text:'An solitary traveller arrives.',excerpt:'An solitary traveller arrives.',vector:[0.6,0.8]}];
 const result=rank('lonely', [1,0],docs,candidates);
 assert.equal(result.results[0].id,11);
 assert.ok(result.results[0].reasons.includes('Synonyms: lonely → solitary'));
 assert.equal(result.results[0].excerpt,'An solitary traveller arrives.');
 assert.equal(rank('lonely',[1,0],[{...docs[1],vector:[0.2,0.98]}],candidates).matched,0);
});
const movies=[{id:1,title:'The Shore',country:'Sweden',year:1980,director:'Agnès Varda',cast_text:'An Actor',genres_json:'["Drama"]',content_type:'film',providers:[{id:'first'}],description:'An isolated woman walks along the coast.'},
 {id:2,title:'Another Film',country:'France',year:1980,genres_json:'["Drama"]',content_type:'film',providers:[{id:'second'}],description:'A similar story.'}];
test('meaning ranking and country preference use separate evidence, never inventing scene details',()=>{
 const docs=movies.map(m=>({movieId:m.id,text:m.description,excerpt:m.description,vector:new Float32Array([1,0])}));
 const result=rank('Swedish film about a woman lonely on the shore',new Float32Array([1,0]),docs,movies);
 assert.equal(result.results[0].id,1);assert.ok(result.results[0].reasons.includes('Production country: Sweden'));
 assert.equal(result.results[0].excerpt,movies[0].description);
 assert.equal(result.results[1].reasons.some(r=>r.includes('Sweden')),false);
 const unrelated=rank('spaceship',new Float32Array([0,1]),docs,movies);assert.equal(unrelated.results.length,0);
});
test('query interpretation recognizes country names and nationality wording',()=>{
 assert.deepEqual(interpretQuery('a Swedish film about a woman',movies).countries,['Sweden']);
 assert.deepEqual(interpretQuery('movies from Sweden about a lonely woman',[]).countries,['Sweden']);
 assert.deepEqual(interpretQuery('a Swedish woman',movies).countries,[]);
 assert.deepEqual(interpretQuery('expats in nazi occupied Morocco',[{country:'Morocco'}]).countries,[]);
 assert.deepEqual(interpretQuery('German officers in Morocco',[{country:'Morocco'}]).countries,[]);
 assert.deepEqual(interpretQuery('a woman on the shore',movies).countries,[]);
});

test('story location does not reward an unrelated production from that country',()=>{
 const candidates=[{id:1,title:'The refugees',country:'United States'},{id:2,title:'An unrelated story',country:'Morocco'}];
 const text='Expatriates gather in Morocco while fleeing the Nazis.';
 const docs=candidates.map(m=>({movieId:m.id,text,excerpt:text,vector:[0.6,0.8]}));
 const results=rank('expatriates in Morocco fleeing Nazis',[1,0],docs,candidates).results;
 assert.equal(results[0].score,results[1].score);
 assert.ok(results.every(r=>!r.reasons.some(reason=>reason.startsWith('Production country:'))));
 assert.deepEqual(filterMovies(candidates,{country:'Morocco'}).map(m=>m.id),[2]);
});

test('connected plot clues can beat a stronger isolated subtitle mention, without using metadata as plot evidence',()=>{
 const candidates=[{id:1,title:'A refuge'},{id:2,title:'A passing reference'},{id:3,title:'Metadata only'}];
 const plot={movieId:1,text:'Expatriates escape Nazis in Morocco.',excerpt:'Expatriates escape Nazis in Morocco.',vector:[0.55,0]};
 const subtitle={movieId:2,text:'I visited Morocco.',excerpt:'I visited Morocco.',source:'subtitle',vector:[0.59,0]};
 const metadata={movieId:3,text:'Expatriates Nazis Morocco. A family quarrel.',excerpt:'A family quarrel.',vector:[0.55,0]};
 const result=rank('expatriates escape Nazis in Morocco',[1,0],[plot,subtitle,metadata],candidates);
 assert.equal(result.results[0].id,1);
 assert.ok(result.results[0].reasons.some(r=>r.startsWith('Plot matches several clues:')));
 assert.ok(!result.results.find(r=>r.id===3).reasons.some(r=>r.startsWith('Plot matches several clues:')));
 const sameFilm=rank('expatriates escape Nazis in Morocco',[1,0],[plot,{...subtitle,movieId:1}],candidates);
 assert.equal(sameFilm.results[0].excerpt,plot.excerpt);
 assert.equal(rank('expatriates escape Nazis in Morocco',[1,0],[{...plot,vector:[0.2,0]}],candidates).matched,0);
});
test('all catalogue filters including actor and To Watch restrict search candidates',()=>{
 assert.deepEqual(filterMovies(movies,{provider:'first',genre:'Drama',director:'Agnes Varda',actor:'An Actor',list:'to-watch'},new Set([1])).map(m=>m.id),[1]);
 assert.deepEqual(filterMovies(movies,{provider:'second',list:'to-watch'},new Set([1])),[]);
 assert.deepEqual(filterMovies(movies,{country:'Sweden',year:'1980',type:'film'}).map(m=>m.id),[1]);
 assert.deepEqual(filterMovies(movies,{actor:'Someone Else'}),[]);
});
test('index documents include extended plots, hash changes and preserve chunk evidence',()=>{
 const plain=documents(movies[0]),extended=documents(movies[0],[{plot:'Her husband is a lighthouse keeper.'}]);
 assert.ok(extended.some(d=>d.excerpt.includes('lighthouse')));assert.notEqual(plain[0].hash,extended[0].hash);
 assert.equal(documents(movies[0])[0].hash,plain[0].hash);
 assert.ok(documents({...movies[0],description:'word '.repeat(300)}).length>1);
});
test('reviewed synopses are embedded independently of the existing plot and each other',()=>{
 const movie=movies[0],base=documents(movie)[0];
 const ru={source:'reviewed-synopsis:ru',plot:'История о собаке.'};
 const en={source:'reviewed-synopsis:en',plot:'A story about a dog.'};
 const [original,russian,english]=documents(movie,[ru,en]);
 assert.deepEqual(original,base);
 assert.equal(russian.excerpt,ru.plot);
 assert.equal(english.excerpt,en.plot);
 assert.ok(!english.text.includes(ru.plot));
});
test('sourced subjects enter semantic text and invalidate only the affected title hash',()=>{const plain=documents(movies[0]);assert.equal(documents({...movies[0],subjects:[]})[0].hash,plain[0].hash);const enriched=documents({...movies[0],subjects:[{id:1,name:'painting',source:'tmdb'},{id:2,name:'artist biography',source:'tmdb'}]});assert.match(enriched[0].text,/Subjects: painting, artist biography/);assert.notEqual(enriched[0].hash,plain[0].hash);assert.equal(enriched[0].excerpt,plain[0].excerpt);});
test('weak subject similarities produce an empty list even with country boosts',()=>{const weak=movies.map(m=>({movieId:m.id,text:m.description,excerpt:m.description,vector:new Float32Array([0.251,Math.sqrt(1-0.251**2)])}));assert.equal(rank('holocaust',new Float32Array([1,0]),weak,movies).results.length,0);assert.equal(rank('holocaust Sweden',new Float32Array([1,0]),weak,movies).results.length,0);const strong=[{...weak[0],vector:new Float32Array([0.6,0.8])}];assert.equal(rank('isolated woman on the coast',new Float32Array([1,0]),strong,movies).results[0].id,1);assert.equal(rank('The Shore',new Float32Array([1,0]),weak,movies).results[0].id,1);});

