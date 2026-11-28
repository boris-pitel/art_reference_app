import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {openThemeProfiles,validateDraft} from '../isearch/theme-profiles.js';
const proposals=JSON.parse(await readFile('isearch/benchmarks/profile-proposals.json','utf8')),store=openThemeProfiles('data/theme-profiles.sqlite');
try{
 const records=store.all(),prepared=[];
 for(const film of proposals.films){
  const old=records.find(record=>record.movieId===film.id);if(!old)throw new Error('Missing pilot film '+film.id);
  if(old.status==='reviewed')throw new Error('Preserving the owner review of '+old.film.title);
  const items=film.items.map(item=>{const source=old.sources.find(source=>source.text.includes(item.quote));if(!source)throw new Error('Missing source excerpt: '+item.quote);
   return {...item,sourceId:source.id,confidence:'medium'};});
  const profile=validateDraft({summary:film.summary,items,uncertainties:[
   'Editorial interpretation prepared for the similarity benchmark; the catalogue owner has not approved it.',
   'Source excerpts establish described facts or supplied tags, not the centrality of the proposed themes.',
  ]},old.sources);prepared.push({old,profile});
 }
 for(const {old,profile} of prepared){
  if(!process.argv.includes('--apply')){console.log(JSON.stringify({title:old.film.title,proposed:profile}));continue;}
  if(store.get(old.key).revision!==old.revision)throw new Error('Profile changed; no overwrite for '+old.film.title);
  const folder='data/theme-pilot/editorial-review-backups';await mkdir(folder,{recursive:true});
  await writeFile(folder+'/'+old.movieId+'-'+Date.now()+'.json',JSON.stringify(old,null,2));
  const saved=store.saveDraft({key:old.key,film:old.film,sources:old.sources,profile,model:'Editorial proposal for similarity review (unapproved)'});
  console.log(JSON.stringify({title:saved.film.title,status:saved.status,revision:saved.revision}));
 }
}finally{store.close();}
