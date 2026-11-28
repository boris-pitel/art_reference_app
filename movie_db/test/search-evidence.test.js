import test from 'node:test';
import assert from 'node:assert/strict';
import {retainBaselineCandidates} from '../isearch/candidates.js';
import {selectSubtitleEvidence} from '../isearch/evidence.js';
import {queryPhrases} from '../isearch/phrases.js';
import {rank} from '../isearch/core.js';

test('new retrieval routes cannot evict any baseline candidate',()=>{
 const original=Array.from({length:80},(_,i)=>({id:i+1,weight:1/(61+i)}));
 const extras=Array.from({length:100},(_,i)=>({id:i+101,weight:100-i/100}));
 const selected=retainBaselineCandidates([...original,...extras],original.map(row=>row.id),id=>id,{additionalLimit:10});
 assert.equal(selected.length,90);
 assert.ok(original.every(row=>selected.some(candidate=>candidate.id===row.id)));
 assert.ok(selected.some(row=>row.id===70));
 assert.equal(selected.filter(row=>row.id>=101).length,10);
 assert.throws(()=>retainBaselineCandidates(original,[999]));
});

test('candidate retention budgets additional works and deduplicates provider listings',()=>{
 const key=id=>id===2?1:id;
 const rows=retainBaselineCandidates([{id:1,weight:1},{id:2,weight:2},{id:3,weight:10}],[1],key,{additionalLimit:0});
 assert.equal(rows.length,1);assert.equal(key(rows[0].id),1);
});

const subtitle=(excerpt,semantic,startMs=0)=>({movieId:1,source:'subtitle',excerpt,text:excerpt,vector:[semantic,0],startMs,endMs:startMs+1000});
test('an exact remembered line beats more semantic but irrelevant subtitle clips',()=>{
 const query='Bring me the last red candle';
 const match=subtitle('Bring me the last red candle.',0.1,3000);
 const distractors=Array.from({length:5},(_,i)=>subtitle('A man stands near a red car.',0.95-i/100,i*1000));
 const result=selectSubtitleEvidence(query,[1,0],[...distractors,match],{limit:2});
 assert.equal(result[0].dialogueReason,'Exact dialogue match');assert.equal(result[0].startMs,3000);
 assert.ok(result[0].excerpt.includes('last red candle'));
});

test('reworded dialogue uses global rarity and keeps the actual line after cropping',()=>{
 const query='The last man who said that to me was Archie Leach';
 const phrase='Archie Leach said that to me a week before he cut his throat.';
 const match=subtitle('Unrelated scenery. '.repeat(100)+phrase,0.1,1000);
 const corpus={filmCount:1000,frequency:new Map([['last',900],['man',950],['said',900],['that',990],['archie',1],['leach',1]])};
 const result=selectSubtitleEvidence(query,[1,0],[subtitle('A man told a story yesterday.',0.99),match],{corpus,limit:1});
 assert.equal(result[0].dialogueReason,'Distinctive dialogue wording match');
 assert.match(result[0].excerpt,/Archie Leach/);assert.ok(result[0].excerpt.length<=1100);
});

test('literal phrase clues boost supported passages but never bypass the similarity floor',()=>{
 assert.ok(queryPhrases('a man dies from sex change operation his step son cries').includes('sex change operation'));
 const movie={id:1,title:'A film'},doc={movieId:1,text:'A sex change operation affects a family.',excerpt:'A sex change operation affects a family.',vector:[0.4,0]};
 const before=rank('a sex change operation',[1,0],[doc],[movie]);
 const after=rank('a sex change operation',[1,0],[doc],[movie],150,{phrases:['sex change operation']});
 assert.ok(after.results[0].score>before.results[0].score);
 assert.ok(after.results[0].reasons.includes('Matching phrase: sex change operation'));
 assert.equal(rank('a sex change operation',[1,0],[{...doc,vector:[0.2,0]}],[movie],150,{phrases:['sex change operation']}).matched,0);
});
