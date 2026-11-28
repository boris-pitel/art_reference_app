import {DatabaseSync} from 'node:sqlite';
import {spawn} from 'node:child_process';
import {existsSync,appendFileSync,writeFileSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {titleGroups} from '../core/title-groups.js';
import {readSubjects} from '../enrichment/tmdb-store.js';
import {openThemeProfiles,profileKey} from '../isearch/theme-profiles.js';
import {normalize} from '../isearch/core.js';
import {themeInstructions,themeGenerationSchema,themePrompt,validateNarrativeProposal} from '../isearch/theme-instructions.js';

const root=fileURLToPath(new URL('..',import.meta.url)),folder=resolve(root,'data/theme-pilot');await mkdir(folder,{recursive:true});
const catalogue=new DatabaseSync(resolve(root,'data/movies.sqlite'),{readOnly:true});
const store=openThemeProfiles(resolve(root,'data/theme-profiles.sqlite'));
const all=catalogue.prepare('SELECT id,title,year,director FROM movies').all(),groups=titleGroups(catalogue,all);
const wanted=[['Persona',1966],['Cries and Whispers',1972],['3 Women',1977],['Midwives',2023],['The Passion of Anna',1969],
 ['Mulholland Drive',2001],['The Double Life of Véronique',1991],['Through a Glass Darkly',1961],['Repulsion',1965],
 ['Opening Night',1977],['Images',1972],['The Tenant',1976],['Wild Strawberries',1957],['Hour of the Wolf',1968],
 ['Autumn Sonata',1978],['Perfect Blue',1998],['Lost Highway',1997],['The Piano Teacher',2001],['The Servant',1963],['Sisters, or The Balance of Happiness',1979],
 ['The Silence',1963],['The Face of Another',1966],['Woman in the Dunes',1964]];
const limit=Number(process.argv.find(arg=>arg.startsWith('--limit='))?.split('=')[1]||20);
if(!Number.isInteger(limit)||limit<1||limit>30)throw new Error('Invalid pilot limit');
// Keep the output contract for audit. Native free-text grammar enforcement is
// slow in this portable runtime, so validate the completed response instead.
const schemaPath=resolve(folder,'schema.json');
const instructions=themeInstructions;
await writeFile(resolve(folder,'classification-instructions.txt'),instructions);
function generate(promptPath,outputPath){
 return new Promise((resolveRun,reject)=>{
  const gpu=resolve(root,'data/theme-runtime/llama-b6999-cuda/llama-cli.exe');
  const child=spawn(existsSync(gpu)?gpu:resolve(root,'data/theme-runtime/llama-b12110/llama-completion.exe'),[
   '-m',resolve(root,'data/theme-model/qwen2.5-3b-instruct-q4_k_m.gguf'),'-t','4','-tb','4','-c','4096','-b','256','-ub','64','-n','900','-ngl',existsSync(gpu)?'99':'0',
   '--temp','0','--seed','42','--prio','-1','--no-conversation','--no-display-prompt','--simple-io','--no-warmup','-fa','off',
   '--file',promptPath,
  ],{cwd:root,windowsHide:true,env:{...process.env,GGML_CUDA_DISABLE_GRAPHS:'1'},stdio:['ignore','pipe','pipe']});
  writeFileSync(outputPath+'.live','');
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  let output='',errors='',complete=false;
  child.stdout.on('data',chunk=>{output+=chunk;appendFileSync(outputPath+'.live',chunk);
   const begin=output.indexOf('{'),end=output.lastIndexOf('}');
   if(begin>=0&&end>begin)try{const value=JSON.parse(output.slice(begin,end+1));
    if(Array.isArray(value.items)&&value.items.length&&value.items.every(item=>item.label&&item.quote&&item.sourceId&&item.role&&item.confidence)){complete=true;child.kill();}
   }catch{}
   if(output.length>200000)child.kill();
  });
  writeFileSync(outputPath+'.stderr.live','');
  child.stderr.on('data',chunk=>{errors=(errors+chunk).slice(-100000);appendFileSync(outputPath+'.stderr.live',chunk);});
  const timer=setTimeout(()=>{child.kill();reject(new Error('Local analysis exceeded ten minutes'));},600000);
  child.once('error',error=>{clearTimeout(timer);reject(error);});
  child.once('exit',code=>{clearTimeout(timer);code===0||complete?resolveRun({output,errors}):reject(new Error('Local model exited '+code+': '+errors.slice(-1000)));});
 });
}
const statusPath=resolve(folder,'status.json');let completed=0;
try{
 for(const [title,year] of wanted){
  const only=process.argv.find(arg=>arg.startsWith('--title='))?.slice('--title='.length);
  if(only&&normalize(title)!==normalize(only))continue;
  if(completed>=limit)break;
  const found=all.find(movie=>normalize(movie.title)===normalize(title)&&movie.year===year);
  if(!found){console.log(JSON.stringify({title,year,skipped:'not in catalogue'}));continue;}
  const film=all.find(movie=>movie.id===groups.workId(found.id)),key=profileKey(catalogue,film.id);
  if(store.get(key)&&!process.argv.includes('--refresh')){console.log(JSON.stringify({title,status:'already generated'}));continue;}
  const ids=groups.members(film.id),sources=[];
  for(const id of ids){
   const movie=catalogue.prepare('SELECT description FROM movies WHERE id=?').get(id);
   const provider=catalogue.prepare('SELECT source_url FROM provider_movies WHERE movie_id=? LIMIT 1').get(id);
   if(movie.description?.trim())sources.push({id:'description-'+id,text:movie.description.slice(0,3500),url:provider?.source_url||null});
   for(const plot of catalogue.prepare('SELECT source,plot,source_url FROM movie_plots WHERE movie_id=?').all(id))
    if(plot.plot?.trim())sources.push({id:plot.source+'-'+id,text:plot.plot.slice(0,3500),url:plot.source_url});
   for(const subject of readSubjects(catalogue,id).get(id)||[])
    sources.push({id:'subject-'+id+'-'+subject.id,text:subject.name,url:subject.sourceUrl});
  }
  const unique=[];const texts=new Set();for(const source of sources){if(texts.has(source.text))continue;texts.add(source.text);unique.push(source);}
  const selected=unique.slice(0,35).map((source,i)=>({...source,originId:source.id,id:'S'+(i+1)}));
  const descriptions=selected.filter(source=>!source.originId.startsWith('subject-')).map(source=>({...source,text:source.text.slice(0,1600)})).slice(0,2);
  if(!descriptions.length){console.log(JSON.stringify({title,skipped:'no description for grounded interpretation'}));continue;}
  // Narrative evidence encourages relationships rather than literal tag copying.
  const evidence=descriptions;
  await writeFile(schemaPath,JSON.stringify(themeGenerationSchema(evidence)));
  const promptPath=resolve(folder,film.id+'-prompt.json'),outputPath=resolve(folder,film.id+'-output.txt');
  await writeFile(promptPath,themePrompt(film,evidence));
  await writeFile(statusPath,JSON.stringify({pid:process.pid,state:'generating',film,completed,updatedAt:new Date().toISOString()},null,2));
  const start=Date.now(),run=await generate(promptPath,outputPath),generated=run.output;
  await writeFile(outputPath,generated);
  await writeFile(outputPath+'.stdout',generated);
  await writeFile(outputPath+'.stderr',run.errors);
  let profile;
  for(const raw of [generated,run.errors]){
   const text=raw.replace(/\x1b\[[0-9;]*m/g,'');
   const end=text.lastIndexOf('}');
   for(let begin=text.indexOf('{');begin>=0&&begin<end;begin=text.indexOf('{',begin+1)){
    try{const parsed=JSON.parse(text.slice(begin,end+1));if(Array.isArray(parsed.items)){profile=parsed;break;}}catch{}
   }
   if(profile)break;
  }
  if(!profile)throw new Error('Local model returned no complete theme profile');
  profile={summary:('Proposed central themes: '+profile.items.filter(item=>item.role==='central').map(item=>item.label).join('; ')+'.').slice(0,400),
   items:profile.items,
   uncertainties:['Importance is a local AI interpretation of the available description and sourced tags; please review it.']};
  validateNarrativeProposal(profile,evidence);
  const saved=store.saveDraft({key,film,sources:evidence,profile,model:'Qwen2.5-3B-Instruct-Q4_K_M (local llama.cpp b6999 GPU, relational narrative v2)'});completed++;
  console.log(JSON.stringify({film,ms:Date.now()-start,status:saved.status,items:saved.profile.items.map(item=>({label:item.label,role:item.role,confidence:item.confidence}))}));
 }
 await writeFile(statusPath,JSON.stringify({state:'complete',completed,totalProfiles:store.all().length,updatedAt:new Date().toISOString()},null,2));
}catch(error){await writeFile(statusPath,JSON.stringify({state:'error',completed,error:error.message,updatedAt:new Date().toISOString()},null,2));throw error;}
finally{store.close();catalogue.close();}
