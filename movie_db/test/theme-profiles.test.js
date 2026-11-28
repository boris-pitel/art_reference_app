import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openThemeProfiles,validateDraft,themeText,rankThemeProfiles} from '../isearch/theme-profiles.js';
import {createIntelligentSearch} from '../isearch/service.js';
import {MODEL,REVISION} from '../isearch/core.js';
import {validateNarrativeProposal} from '../isearch/theme-instructions.js';

const sources=[{id:'plot',text:'A nurse and an actress question identity and personal boundaries.',url:'https://example.com/plot'}];
const draft={summary:'A relationship involving identity.',items:[
 {label:'Identity and selfhood',role:'central',confidence:'medium',sourceId:'plot',quote:'question identity and personal boundaries'},
 {label:'Nursing occupation',role:'context',confidence:'high',sourceId:'plot',quote:'A nurse'},
],uncertainties:['Centrality needs human review.']};

test('narrative generation rejects isolated tags, placeholders and unsupported evidence before storage',()=>{
 const evidence=[{id:'S1',text:'A nurse speaks constantly while an actress refuses to speak. Their boundaries become uncertain.'}];
 const proposal={summary:'Identity and communication.',items:[
  {label:'Blurring of personal boundaries',quote:'Their boundaries become uncertain',role:'central'},
  {label:'Silence creating unequal communication',quote:'an actress refuses to speak',role:'central'},
  {label:'Actress withdrawing from speech',quote:'an actress refuses to speak',role:'supporting'},
  {label:'Dependence within a caring relationship',quote:'A nurse speaks constantly',role:'supporting'},
 ].map(item=>({...item,sourceId:'S1',confidence:'medium'}))};
 assert.equal(validateNarrativeProposal(proposal,evidence).items.length,4);
 for(const bad of ['nurse','descriptive thematic phrase']){
  const copy=structuredClone(proposal);copy.items[0].label=bad;
  assert.throws(()=>validateNarrativeProposal(copy,evidence),/isolated tags or placeholders/);
 }
 const invented=structuredClone(proposal);invented.items[0].quote='An invented source passage';
 assert.throws(()=>validateNarrativeProposal(invented,evidence),/unsupported or duplicate/);
});

test('description-grounded relational labels survive review and enter supporting similarity',()=>{
 const evidence=[{id:'description',text:'An actress who will not talk listens as her nurse speaks constantly.'}];
 const value={summary:'Silence and communication.',items:[
  {label:'Silence and unequal communication',role:'central',confidence:'medium',sourceId:'description',quote:'will not talk'},
  {label:'An actress withdrawing from speech',role:'supporting',confidence:'medium',sourceId:'description',quote:'An actress who will not talk'},
 ],uncertainties:[]};
 const validated=validateDraft(value,evidence),record={profile:validated};
 assert.match(themeText(record,'supporting'),/actress withdrawing from speech/);
 assert.match(themeText(record),/unequal communication/);
 const invented=structuredClone(value);invented.items[0].quote='She refuses her fans and fame';
 assert.throws(()=>validateDraft(invented,evidence),/No central theme/);
});

test('draft evidence must occur in the supplied source and confidence never approves a profile',()=>{
 const valid=validateDraft(draft,sources);assert.equal(valid.items.length,2);
 const wrong=structuredClone(draft);wrong.items[0].quote='An invented scene';
 assert.throws(()=>validateDraft(wrong,sources),/No central theme/);
 const partial=structuredClone(draft);partial.items[1].quote='Not in the source';
 const cleaned=validateDraft(partial,sources);assert.equal(cleaned.items.length,1);assert.match(cleaned.uncertainties.at(-1),/Unsupported evidence/);
});

test('local thematic requests succeed while the unrelated plot index is locked or unready',{
 skip:!existsSync(new URL('../data/isearch-model/'+MODEL+'/'+REVISION+'/onnx/model_quantized.onnx',import.meta.url)),
},async()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-themes-worker-')),indexPath=join(folder,'index.sqlite'),profilesPath=join(folder,'profiles.sqlite');
 const index=new DatabaseSync(indexPath);index.exec("CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT);INSERT INTO metadata VALUES('ready','false')");index.close();
 const cataloguePath=join(folder,'catalogue.sqlite'),catalogue=new DatabaseSync(cataloguePath);catalogue.exec('CREATE TABLE movies(id INTEGER)');catalogue.close();
 const store=openThemeProfiles(profilesPath);
 for(const id of [1,2])store.saveDraft({key:'movie:'+id,film:{id,title:'Fixture '+id},sources,profile:draft});store.close();
 const locked=new DatabaseSync(indexPath+'.candidates.sqlite');locked.exec('CREATE TABLE held(value);BEGIN EXCLUSIVE');
 const service=createIntelligentSearch(indexPath,{cataloguePath,themeProfilesPath:profilesPath});
 try{
  const result=await service.similar({id:1,workId:1,memberIds:[1],similarityMode:'themes',themeKey:'movie:1'},[{id:2,title:'Fixture 2',country:'Sweden'}]);
  assert.deepEqual(result.results.map(item=>item.id),[2]);assert.equal(result.basis.localOnly,true);
 }finally{service.close();locked.close();rmSync(folder,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});

test('human review is persistent, revision checked, and becomes stale when source evidence changes',()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-themes-')),path=join(folder,'profiles.sqlite');let store=openThemeProfiles(path);
 try{
  const first=store.saveDraft({key:'movie:1',film:{id:1,title:'Fixture',year:1966},sources,profile:draft});
  assert.equal(first.status,'draft');assert.equal(first.model.includes('local'),true);
  const items=first.profile.items.map(item=>({id:item.id,label:item.label,role:item.role}));
  items[1].role='omit';
  const reviewed=store.review(first.key,{revision:first.revision,items,summary:'A reviewed interpretation.'},'owner@example.com');
  assert.equal(reviewed.status,'reviewed');assert.equal(reviewed.reviewedBy,'owner@example.com');
  assert.equal(reviewed.profile.summary,'A reviewed interpretation.');
  assert.throws(()=>store.review(first.key,{revision:first.revision,items},'owner@example.com'),{statusCode:409});
  assert.throws(()=>store.review(first.key,{revision:reviewed.revision,items:items.map(item=>({...item,role:'omit'}))},'owner@example.com'),{statusCode:400});
  store.close();store=openThemeProfiles(path);assert.equal(store.get(first.key).status,'reviewed');
  const updated=store.saveDraft({key:first.key,film:first.film,sources:[{...sources[0],text:sources[0].text+' New evidence.'}],profile:draft});
  assert.equal(updated.status,'draft');assert.equal(updated.profile.items[1].role,'context');
 }finally{store.close();rmSync(folder,{recursive:true,force:true});}
});

test('central theme similarity carries more weight than a match on supporting themes',()=>{
 const profile=validateDraft(draft,sources),source={key:'source',movieId:1,status:'draft',profile};
 const a={...source,key:'a',movieId:2},b={...source,key:'b',movieId:3};
 const results=rankThemeProfiles({id:1},source,[source,a,b],[{id:2},{id:3}],new Map([
  ['source',{central:[1,0],supporting:[1,0]}],['a',{central:[.9,.435],supporting:[0,1]}],
  ['b',{central:[.3,.95],supporting:[1,0]}],
 ]));
 assert.deepEqual(results.results.map(item=>item.id),[2,3]);
 assert.ok(Math.abs(results.results[0].score-.765)<1e-9);
});

test('theme comparison ignores occupations marked as context and labels unreviewed proposals',()=>{
 const profile=validateDraft(draft,sources),source={key:'movie:1',movieId:1,status:'draft',profile};
 assert.match(themeText(source),/Identity and selfhood/);assert.doesNotMatch(themeText(source),/Nursing/);
 const other={key:'movie:3',movieId:3,status:'reviewed',profile:structuredClone(profile)};
 const job={key:'movie:4',movieId:4,status:'draft',profile:{...profile,items:[{...profile.items[0],label:'Working conditions'}]}};
 const result=rankThemeProfiles({id:1},source,[source,other,job],[{id:3},{id:40,workId:4}],
  new Map([[source.key,[1,0]],[other.key,[.9,.43]],[job.key,[.3,.95]]]));
 assert.deepEqual(result.results.map(item=>item.id),[3,40]);assert.equal(result.sourceProfileStatus,'draft');
 assert.ok(result.results[1].reasons.includes('Unreviewed local AI proposal'));assert.equal(result.basis.localOnly,true);
});
