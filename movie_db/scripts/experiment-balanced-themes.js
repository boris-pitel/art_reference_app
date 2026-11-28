import {DatabaseSync} from 'node:sqlite';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {MODEL_KEY} from '../isearch/core.js';
import {openPlotVectors} from './similarity-experiments/plot-vectors.js';
import {buildDataset,validateDataset} from './similarity-experiments/balanced-dataset.js';
import {fitMean,alignThemes,cosine,metrics,chooseConfiguration} from './similarity-experiments/theme-alignment.js';
const folder='output/balanced-theme-experiment';await mkdir(folder,{recursive:true});
const config=JSON.parse(await readFile('isearch/benchmarks/balanced-theme-evaluation.json','utf8'));
const pack=JSON.parse(await readFile('data/similarity-experiment/source-pack.json','utf8'));
const reviews=JSON.parse(await readFile('data/similarity-review/user-reviews.json','utf8'));
const live=new DatabaseSync('data/theme-profiles.sqlite',{readOnly:true});
const liveRows=()=>live.prepare('SELECT * FROM profiles ORDER BY movie_key').all();
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const original=liveRows(),liveHash=hash(original),profiles=buildDataset(pack,original,reviews);validateDataset(profiles,config);
const experimentHash=hash({profiles,config,model:MODEL_KEY});
const scorerHash=hash(await readFile('scripts/similarity-experiments/theme-alignment.js','utf8'));
// Persist the split, hypotheses and exact profiles before looking at any scores.
await writeFile(folder+'/preregistered.json',JSON.stringify({experimentHash,scorerHash,model:MODEL_KEY,config,profiles},null,2));
const byId=new Map(profiles.map(profile=>[profile.film.id,profile])),cache=openPlotVectors('data/similarity-experiment/vectors.sqlite');
const labelTexts=[...new Set(profiles.flatMap(profile=>profile.themes.map(theme=>theme.label)))],vectors=new Map(),whole=new Map();
try{
 const start=performance.now(),embedded=await cache.vectors(labelTexts);labelTexts.forEach((label,i)=>vectors.set(label,embedded.values[i]));
 const development=profiles.filter(profile=>profile.split==='development'),mean=fitMean(development,vectors);
 for(const profile of profiles){const central='Central themes: '+profile.themes.filter(theme=>theme.role==='central').map(theme=>theme.label).join('; ')+'.',support=profile.themes.filter(theme=>theme.role==='supporting').map(theme=>theme.label).join('; ');
  const values=await cache.vectors([central,...(support?['Supporting themes: '+support+'.']:[])]);whole.set(profile.film.id,{central:values.values[0],supporting:values.values[1]});}
 const preparedMs=Math.round(performance.now()-start);
 function predict(pair,setting){
  if(setting.method==='profile-average'){
   const a=whole.get(pair.a),b=whole.get(pair.b);let score=cosine(a.central,b.central);
   if(a.supporting&&b.supporting)score=.85*score+.15*cosine(a.supporting,b.supporting);
   return {accepted:score>=setting.threshold,score,matches:[]};
  }
  return alignThemes(byId.get(pair.a),byId.get(pair.b),vectors,{threshold:setting.threshold,coverage:setting.coverage,mean:setting.method==='centered-theme-alignment'?mean:null});
 }
 const candidates=[];
 for(const [method,thresholds] of Object.entries(config.thresholds))for(const threshold of thresholds)for(const coverage of method==='profile-average'?[0]:config.coverage){
  const setting={method,threshold,coverage,complexity:['profile-average','theme-alignment','centered-theme-alignment'].indexOf(method)};
  candidates.push({...setting,metrics:metrics(config.development,pair=>predict(pair,setting))});}
 const selected=chooseConfiguration(candidates);
 if(!selected)throw new Error('No setting preserves both owner-positive judgments');
 // Freeze the choice using development data. Only now evaluate reserved labels.
 await writeFile(folder+'/selected-configuration.json',JSON.stringify({experimentHash,...selected},null,2));
 const heldOut=metrics(config.heldOut,pair=>predict(pair,selected)),baselineSetting={method:'profile-average',threshold:.25,coverage:0};
 const baseline={development:metrics(config.development,pair=>predict(pair,baselineSetting)),heldOut:metrics(config.heldOut,pair=>predict(pair,baselineSetting))};
 const gates={ownerPositives:selected.metrics.ownerKept===selected.metrics.ownerTotal,
  heldOutPositives:heldOut.positiveRetention>=config.gates.heldOutPositiveRetention,
  heldOutNegatives:heldOut.negativeRejection>=config.gates.heldOutNegativeRejection};
 const rankingStarted=performance.now();
 const recommendations=profiles.map(source=>({id:source.film.id,title:source.film.title,
  before:profiles.filter(target=>target!==source).map(target=>({id:target.film.id,title:target.film.title,...predict({a:source.film.id,b:target.film.id},baselineSetting)})).filter(item=>item.accepted).sort((a,b)=>b.score-a.score||a.id-b.id),
  after:profiles.filter(target=>target!==source).map(target=>({id:target.film.id,title:target.film.title,...predict({a:source.film.id,b:target.film.id},selected)})).filter(item=>item.accepted).sort((a,b)=>b.score-a.score||a.id-b.id),
 }));
 const rankingMs=Math.round((performance.now()-rankingStarted)*100)/100;
 const bestByMethod=Object.keys(config.thresholds).map(method=>chooseConfiguration(candidates.filter(candidate=>candidate.method===method))).filter(Boolean);
 const ablations=bestByMethod.map(setting=>({...setting,heldOut:metrics(config.heldOut,pair=>predict(pair,setting))}));
 if(hash(liveRows())!==liveHash)throw new Error('Live profile data changed during experiment; results require a new snapshot');
 const result={experimentHash,scorerHash,generatedAt:new Date().toISOString(),model:MODEL_KEY,preparedMs,rankingMs,
  status:Object.values(gates).every(Boolean)?'passes-small-editorial-checks-not-ready-for-rollout':'fails-proposed-checks-no-rollout',
  liveProfilesUnchanged:true,profiles:profiles.map(({sources,...profile})=>profile),selected,heldOut,baseline,gates,ablations,recommendations,
  limitations:['Only two positive judgments come from the owner; all other pair labels are contestable editorial hypotheses.',
   'Profiles were manually proposed from stored sources. This does not validate automatic theme extraction.',
   'Exact source quotations verify text provenance, not the correctness or centrality of an interpretation.',
   'The 10-film reserved split is small and shares one editorial author with the development set.',
   'Scores are similarity signals, not probabilities. No live ranking or profile was changed.']};
 await writeFile(folder+'/results.json',JSON.stringify(result,null,2));
 await writeFile(folder+'/rejections.json',JSON.stringify({development:selected.metrics.details.filter(pair=>!pair.accepted),heldOut:heldOut.details.filter(pair=>!pair.accepted)},null,2));
 const title=id=>byId.get(id).film.title,summary=metric=>`${metric.tp}/${metric.tp+metric.fn} related pairs kept; ${metric.tn}/${metric.tn+metric.fp} negative pairs rejected`;
 const liveBefore=JSON.parse(await readFile(folder+'/live-before.json','utf8'));
 const lines=['# Balanced theme-matching experiment','',`Status: **${result.status}**. Live profiles and ranking are unchanged.`, '',
  'Thirty sourced profiles: six each from identity, family, livelihood, war and contrast sampling strata. Twenty films were used for development and ten reserved. Stratum names, film titles, directors and years do not enter alignment scoring.','',
  `**Profiles:** ${profiles.filter(profile=>profile.status==='owner-reviewed').length} owner-reviewed profiles and ${profiles.filter(profile=>profile.status!=='owner-reviewed').length} editorial drafts (see preregistered.json for exact sources). Owner feedback on the Persona–Autumn Sonata connection informs the development-only Persona proposal.`,'',
  '## Frozen selection','',`${selected.method}; threshold ${selected.threshold}; minimum weighted coverage ${selected.coverage}. Chosen using development labels only.`, '',
  '- Owner-positive judgments retained: '+selected.metrics.ownerKept+'/'+selected.metrics.ownerTotal+'.',
  '- Development: '+summary(selected.metrics)+'.',
  '- Reserved-film check: '+summary(heldOut)+'.',
  '- Old whole-profile method at 0.25, same 30 profiles: '+summary(baseline.heldOut)+'.','',
  '## Ablation checks','', '| Method (development-selected setting) | Development | Reserved films |','| --- | --- | --- |',
  ...ablations.map(item=>`| ${item.method} (${item.threshold}, coverage ${item.coverage}) | ${summary(item.metrics)} | ${summary(item.heldOut)} |`),'',
  'The old-method comparison uses the same curated 30-profile data. This controls for better inputs and pool balance; it does not establish catalogue-wide improvement.',''];
 lines.push('## Current live app (separate 21-film pool)','', '| Source | Returned candidates | First five |','| --- | --- | --- |',
  ...liveBefore.snapshots.map(row=>`| ${row.seed.title} | ${row.results.length} of ${row.pilotFilms-1} | ${row.results.slice(0,5).map(item=>item.title).join('; ')} |`),'');
 for(const id of [2248,459]){const row=recommendations.find(row=>row.id===id);lines.push('## '+row.title,'',
  `Old method on the same 30-film set: ${row.before.length} accepted. Experiment: ${row.after.length} accepted.`, '',
  '| Rank | Old method | Experiment | Why the experiment accepted it |','| --- | --- | --- | --- |',
  ...Array.from({length:Math.max(5,Math.min(10,row.after.length))},(_,i)=>{const after=row.after[i],evidence=after?.matches.slice(0,2).map(match=>`${match.left} ↔ ${match.right}`).join('; ')|| (after?'Whole-profile similarity only':'No qualifying candidate');
   return `| ${i+1} | ${row.before[i]?.title||'—'} | ${after?.title||'—'} | ${evidence} |`;}),'');}
 lines.push('## Failed expectations on reserved films','',...heldOut.details.filter(pair=>pair.accepted!==pair.related).map(pair=>`- ${title(pair.a)} / ${title(pair.b)}: expected ${pair.related?'related':'not close on the intended concerns'}; ${pair.accepted?'accepted':'rejected'}. ${pair.reason}`),'',
  '## Interpretation','',
  'Theme-by-theme alignment separated the two example lists and rejected the nominated unrelated pairs, but failed the reserved positive-retention gate. The simpler calibrated whole-profile control retained more of the reserved positives. Its reserved results must not now be used to select it retroactively: that would leak the check set into tuning. The current evidence does not justify replacing live ranking.', '',
  'Some misses reflect different wording for a related concern, such as economic dispossession versus insecure paid work. Short label embeddings did not consistently bridge those formulations. The fixed-cutoff approach can therefore reject plausible relationships along with weak ones. These missed connections are editorial hypotheses, not additional owner approvals.','',
  `Timing for this run: ${preparedMs} ms preparing cached/local embeddings; ${rankingMs} ms scoring the before/after lists for all 30 sources. This is an offline experiment, not measured end-to-end web latency.`, '',
  '## Scope and limitations','',...result.limitations.map(text=>'- '+text),'',
  'This is a test of rejection and specific concern alignment on a small manually curated set. Passing it would warrant another independent test, not a full catalogue rollout.','');
 await writeFile(folder+'/report.md',lines.join('\n'));
 console.log(JSON.stringify({status:result.status,selected:{method:selected.method,threshold:selected.threshold,coverage:selected.coverage},development:summary(selected.metrics),heldOut:summary(heldOut),gates,
  lists:recommendations.filter(row=>[2248,459,27259].includes(row.id)).map(row=>({title:row.title,before:row.before.length,after:row.after.map(item=>item.title)})),liveProfilesUnchanged:true,preparedMs}));
}finally{cache.close();live.close();}
