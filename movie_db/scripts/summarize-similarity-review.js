import {DatabaseSync} from 'node:sqlite';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {titleGroups} from '../core/title-groups.js';
import {plotReference,subjectSets} from '../isearch/similar.js';
const folder='output/similarity-review',before=JSON.parse(await readFile(folder+'/baseline.json','utf8')),after=JSON.parse(await readFile(folder+'/deduplicated-source.json','utf8'));
const db=new DatabaseSync('data/movies.sqlite',{readOnly:true}),index=new DatabaseSync('data/isearch.sqlite',{readOnly:true}),groups=titleGroups(db,db.prepare('SELECT id,title,year,director FROM movies').all());
const themesResponse=await fetch('http://127.0.0.1:4318/api/movies/2248/similar?mode=themes');if(!themesResponse.ok)throw new Error('Theme pilot unavailable');const themes=await themesResponse.json();
const sourceAudit=[],ratings=[];
try{
 const lines=['# Frame similarity review','',
  'Prepared November 13, 2026. Relevance judgments below are **pending your review**. Mechanical tests do not establish that a recommendation is good.','',
  '## Start with Persona','',
  '[Open Persona in the themes pilot](https://movies.painterreference.com/?movie=2248&compare=themes), then click **Find similar films**. The chosen comparison mode now stays selected as you open other films in the same page.','',
  'Persona, 3 Women and Opening Night have unapproved editorial theme proposals. Source quotations and interpretation are separate; you can edit the importance and wording before saving your review. No profile was approved on your behalf.','',
  'The current Persona theme pilot begins with: '+themes.results.slice(0,5).map(result=>result.title).join('; ')+'. This is a demonstration of curated draft profiles, not evidence that automatic theme extraction is solved. Midwives has no theme profile and is outside this pilot.','',
  '## What changed in the live app','',
  'The source reference no longer repeats a synopsis already contained verbatim in another listing. Ranking weights are unchanged. For Persona, Midwives moved from #2 to #8 in Story and plot. This does not make it a strong thematic recommendation. Other results also changed, including regressions: Bicycle Thief (2023) entered the Bicycle Thieves top 24. The tables below retain the actual results.','',
  '## Experiments kept out of live search','',
  '- Plot-only and symmetric descriptions still produced shallow role/location matches.',
  '- Separate subject retrieval found 3 Women, but its semantic ranking remained too low. Retrieval and ranking are distinct problems.',
  '- A local sentence-pair model added substantial latency and did not establish a better thematic comparison. The initial long-reference run also had a truncation defect; it cannot be used to judge the model.',
  '- A broad thematic-focus query did not produce reliable results with the current model.',
  '', 'Experimental models are not loaded by Frame. No film text was sent to an external AI inference service.','',
  '## Five-film worksheet','',
  'For each recommendation, choose **strong**, **reasonable**, or **misleading**, and give one short reason. The proposed pairwise preferences are editorial hypotheses that you can disagree with.',''];
 for(const row of after.cases){
  const old=before.cases.find(item=>item.id===row.id),id=groups.workId(row.id),members=groups.members(id),reference=plotReference(index,{id,memberIds:members},subjectSets(db,members));
  const sources=[];for(const member of members){for(const source of db.prepare('SELECT source_url FROM provider_movies WHERE movie_id=?').all(member))if(/^https?:\/\//.test(source.source_url||''))sources.push(source.source_url);
   for(const source of db.prepare('SELECT source,source_url,plot FROM movie_plots WHERE movie_id=?').all(member))if(/^https?:\/\//.test(source.source_url||''))sources.push(source.source_url);}
  const words=reference.plotText.split(/\s+/).filter(Boolean).length;
  const audit={id,title:row.title,words,passages:reference.passages,subjects:reference.subjectText,sources:[...new Set(sources)]};sourceAudit.push(audit);
  lines.push('### '+row.title+' ('+row.year+')','',
   '[Open film](https://movies.painterreference.com/?movie='+id+')','',
   '**Proposed focus:** '+row.focus,'',
   'Available search reference: '+words+' words in '+reference.passages+' distinct excerpts. These are existing synopses and subject tags, not an approved interpretation of central themes.','',
   '| Rank | Before source deduplication | Current Story and plot | Your judgment / reason |',
   '| --- | --- | --- | --- |',
   ...Array.from({length:5},(_,i)=>'| '+(i+1)+' | '+(old.results[i]?.title||'—').replaceAll('|','/')+' | '+(row.results[i]?.title||'—').replaceAll('|','/')+' | |'),'',
   ...row.comparisons.map(pair=>'- Proposed preference: '+pair.preferredFilm.title+' over '+pair.otherFilm.title+'. '+pair.reason+' Current ranks: '+(pair.preferredRank??'outside top 24')+' / '+(pair.otherRank??'outside top 24')+'.'),'',
   '**Existing sources to inspect:** '+audit.sources.slice(0,3).map((url,i)=>'[Source '+(i+1)+']('+url+')').join(', ')+'.','');
  ratings.push({seed:id,title:row.title,ratings:row.results.slice(0,5).map(result=>({movieId:result.id,title:result.title,judgment:null,reason:''}))});
 }
 lines.push('## Next acceptance step','',
  'Record your judgments for these five films, beginning with Persona. Use those judgments as the acceptance set before promoting a broad ranking change. Short synopses that omit the intended connection need richer sourced descriptions or reviewed theme notes; neither occupations nor generic subject tags can safely substitute for that interpretation.','');
 await mkdir(folder,{recursive:true});await writeFile(folder+'/review.md',lines.join('\n'));
 await writeFile(folder+'/source-audit.json',JSON.stringify(sourceAudit,null,2));
 await writeFile(folder+'/ratings-template.json',JSON.stringify({status:'awaiting-user-review',ratings},null,2));
 await writeFile(folder+'/persona-themes.json',JSON.stringify(themes,null,2));
 console.log(JSON.stringify({review:folder+'/review.md',cases:after.cases.length,personaThemes:themes.results.slice(0,5).map(result=>result.title)}));
}finally{db.close();index.close();}
