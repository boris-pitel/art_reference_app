import test from 'node:test';
import assert from 'node:assert/strict';
import {rank,interpretQuery} from '../isearch/core.js';
import {quotedDialogue} from '../isearch/dialogue.js';
const subtitle=(id,excerpt)=>({movieId:id,text:excerpt,excerpt,source:'subtitle',quality:'human',language:'en',sourceUrl:'https://example.com/subtitle',startMs:1000,endMs:5000,vector:[0.1,0]});

test('double quotes require subtitle evidence rather than plot or title similarity',()=>{
 const movies=[{id:1,title:'A film'},{id:2,title:'Other'}];
 const exact=subtitle(1,'There comes one of them now.');
 const plot={movieId:2,text:exact.text,excerpt:exact.text,vector:[1,0]};
 const result=rank('"There comes one of them now"',[1,0],[plot,exact],movies);
 assert.deepEqual(result.results.map(row=>row.id),[1]);assert.equal(result.interpretation.dialogue,true);
 assert.equal(result.results[0].source,'subtitle');assert.equal(result.results[0].startMs,1000);
 assert.equal(rank('"A different remembered line"',[1,0],[plot,exact],movies).matched,0);
 assert.equal(rank('There comes one of them now',[1,0],[plot,exact],movies).matched,2);
});

test('curly quotes, short exact dialogue and small remembered wording errors are supported',()=>{
 const movies=[{id:1,title:'Film'}];
 assert.deepEqual(quotedDialogue('A man says “Good morning”'),['Good morning']);
 assert.equal(rank('“Good morning”',[1,0],[subtitle(1,'Good morning, sir.')],movies).matched,1);
 assert.equal(rank('"They are coming to get you Barbra"',[1,0],[subtitle(1,"They're coming to get you, Barbra.")],movies).matched,1);
 assert.equal(interpretQuery('an actress stops speaking',movies).dialogue,false);
 assert.equal(interpretQuery('a man says "unfinished',movies).dialogue,false);
 assert.equal(rank('"Good morning" "Good night"',[1,0],[subtitle(1,'Good morning, sir.')],movies).matched,0);
});

test('the has no keyword weight and quoted dialogue tolerates omitted articles without losing word order',()=>{
 const movies=[{id:1,title:'Film'}],doc=subtitle(1,'Bring the candle to the window.');
 assert.deepEqual(interpretQuery('the candle by the window',movies).terms,['candle','by','window']);
 const result=rank('"Bring candle to window"',[1,0],[doc],movies);
 assert.equal(result.matched,1);assert.ok(result.results[0].reasons.includes('Close dialogue match'));
 assert.equal(rank('"Window to candle bring"',[1,0],[doc],movies).matched,0);
 assert.equal(rank('"the"',[1,0],[doc],movies).matched,0);
});
test('long dialogue accepts one changed, missing or extra word but not two unrelated changes',()=>{
 const movie={id:1,title:'A film'},doc=subtitle(1,"They're coming to get you, Barbra.");
 const result=rank("They're coming to get you Barbara",[1,0],[doc],[movie]);assert.equal(result.results[0].id,1);assert.ok(result.results[0].reasons.includes('Close dialogue match'));
 for(const phrase of ['They are coming to get you Barbra','They re coming right to get you Barbra','They coming to get you Barbra'])assert.equal(rank(phrase,[1,0],[doc],[movie]).matched,1);
 assert.equal(rank('They never wanted to eat you Barbara',[1,0],[doc],[movie]).matched,0);
 assert.equal(rank('coming get Barbara',[1,0],[doc],[movie]).matched,0);
 assert.equal(rank("They're coming to get you Barbara",[1,0],[doc],[{id:2,title:'Other'}]).matched,0);
});
test('distinctive dialogue anchors tolerate reworded clauses and cannot admit generic topic matches',()=>{
 const movies=Array.from({length:6},(_,i)=>({id:i+1,title:'Film '+i}));
 const common='The last man said that to me. ';const docs=movies.map(m=>subtitle(m.id,common+'You said that to me last week.'));
 docs[0]=subtitle(1,common+'Archie Leach said that to me a week before he cut his throat.');
 const result=rank('The last man who said that to me was Archie Leach',[1,0],docs,movies);
 assert.equal(result.results[0].id,1);assert.ok(result.results[0].reasons.includes('Distinctive dialogue wording match'));assert.equal(result.matched,1);
 assert.equal(rank('The last man in prison with the other man',[1,0],docs,movies).matched,0);
 assert.equal(rank('Archie Leach',[1,0],docs,movies).matched,0);
});
