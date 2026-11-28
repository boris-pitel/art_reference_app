import test from 'node:test';
import assert from 'node:assert/strict';
import {alignThemes,fitMean,specificTheme,metrics,chooseConfiguration} from '../scripts/similarity-experiments/theme-alignment.js';
import {buildDataset,validateDataset} from '../scripts/similarity-experiments/balanced-dataset.js';
const theme=(label,role='central')=>({label,role});
const profile=(...themes)=>({themes});

test('theme alignment rejects unrelated concerns and support-only overlap without padding a result list',()=>{
 const a=profile(theme('Economic hardship'),theme('Public performance','supporting')),
  b=profile(theme('Fractured identity'),theme('Public performance','supporting'));
 const vectors=new Map([['Economic hardship',[1,0,0]],['Fractured identity',[0,1,0]],['Public performance',[0,0,1]]]);
 assert.equal(alignThemes(a,b,vectors,{threshold:.8,coverage:.2}).accepted,false);
 assert.equal(alignThemes(a,a,vectors,{threshold:.8,coverage:.2}).accepted,true);
});

test('one concern cannot inflate coverage by matching multiple source labels or duplicate target labels',()=>{
 const source=profile(theme('Precarious paid employment'),theme('Threatened economic livelihood')),
  target=profile(theme('Insecure paid work'),theme('Insecure paid work'));
 const vectors=new Map(source.themes.concat(target.themes).map(item=>[item.label,[1,0]]));
 const result=alignThemes(source,target,vectors,{threshold:.8,coverage:.75});
 assert.equal(result.matches.length,1);assert.equal(result.coverageA,.5);assert.equal(result.coverageB,1);assert.equal(result.accepted,false);
});

test('generic labels and context details cannot qualify as a specific shared concern',()=>{
 assert.equal(specificTheme(theme('Human relationships')),false);
 assert.equal(specificTheme(theme('Identity')),false);
 assert.equal(specificTheme(theme('Emotional isolation')),true);
 const source=profile(theme('A wartime railway','context'));
 assert.equal(alignThemes(source,source,new Map(),{threshold:.5,coverage:.1}).accepted,false);
});

test('specific supporting-to-central connections can qualify without treating all supporting details as central',()=>{
 const source=profile(theme('Unstable personal identity'),theme('Conflict between two women','supporting')),
  target=profile(theme('Confrontation between two women'));
 const vectors=new Map([['Unstable personal identity',[1,0]],['Conflict between two women',[0,1]],['Confrontation between two women',[0,1]]]);
 const result=alignThemes(source,target,vectors,{threshold:.8,coverage:.2});
 assert.equal(result.accepted,true);assert.equal(result.matches[0].leftRole,'supporting');assert.equal(result.matches[0].rightRole,'central');
});

test('configuration selection protects owner positives and is based on development metrics, not reserved outcomes',()=>{
 const labels=[{a:1,b:2,related:true,authority:'owner'},{a:1,b:3,related:false,authority:'editorial hypothesis'}];
 const good=metrics(labels,pair=>({accepted:pair.b===2,score:.8})),bad=metrics(labels,()=>({accepted:false,score:.1}));
 const selected=chooseConfiguration([
  {method:'preserves owner',threshold:.5,coverage:.2,complexity:2,metrics:good,heldOut:{balancedAccuracy:0}},
  {method:'loses owner',threshold:.8,coverage:.2,complexity:1,metrics:bad,heldOut:{balancedAccuracy:1}},
 ]);
 assert.equal(selected.method,'preserves owner');assert.equal(chooseConfiguration([{metrics:bad}]),null);
});

test('background centering uses only supplied development themes',()=>{
 const development=[profile(theme('Economic insecurity'))],heldOut=profile(theme('A giant shark'));
 const vectors=new Map([['Economic insecurity',[1,0]],['A giant shark',[0,1]]]);
 const before=fitMean(development,vectors);vectors.set(heldOut.themes[0].label,[-100,100]);
 assert.deepEqual(fitMean(development,vectors),before);
});

test('dataset integrity rejects unsupported evidence and a reserved film in calibration labels',()=>{
 const profiles=Array.from({length:30},(_,i)=>({film:{id:i+1,title:'Fixture '+i},stratum:'stratum'+Math.floor(i/6),split:i%6<4?'development':'held-out',
  sources:[{id:'S1',text:'A specifically documented concern.'}],themes:[{label:'A specific concern',role:'central',evidence:[{sourceId:'S1',quote:'documented concern'}]}]}));
 const config={development:[{a:1,b:2}],heldOut:[{a:5,b:1}]};assert.equal(validateDataset(profiles,config),true);
 assert.throws(()=>validateDataset(profiles,{...config,development:[{a:1,b:5}]}),/leakage/);
 const broken=structuredClone(profiles);broken[0].themes[0].evidence[0].quote='Invented source evidence';
 assert.throws(()=>validateDataset(broken,config),/Unsupported/);
});

test('owner-reviewed theme profiles are preserved rather than replaced by new editorial proposals',()=>{
 const sources=[{id:'owner',text:'Memory, regret and emotional isolation.'}],approved={items:[{label:'Emotional isolation',role:'central',sourceId:'owner',quote:'emotional isolation'}]};
 const data=buildDataset([{film:{id:3121,title:'Wild Strawberries'},sources:[]}],[{movie_id:3121,source_hash:'same',reviewed_hash:'same',reviewed_json:JSON.stringify(approved),sources_json:JSON.stringify(sources)}],{recommendationReviews:[]});
 assert.equal(data[0].status,'owner-reviewed');assert.equal(data[0].themes[0].label,'Emotional isolation');assert.deepEqual(data[0].sources,sources);
});
