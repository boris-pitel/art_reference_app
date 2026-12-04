import {parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {rank,MODEL_KEY,interpretQuery,normalize} from './core.js';
import {embed} from './model.js';
import {createRetrieval} from './retrieval.js';
import {quotedDialogue} from './dialogue.js';
import {subjectSets,rankSimilar,plotReference} from './similar.js';
import {openThemeProfiles,themeText,rankThemeProfiles} from './theme-profiles.js';
import {prepareSearchQuery} from './query-spelling.js';
let retrieval;
const db=new DatabaseSync(workerData.indexPath,{readOnly:true});
const catalogue=workerData.cataloguePath?new DatabaseSync(workerData.cataloguePath,{readOnly:true}):null;
const themeProfiles=workerData.themeProfilesPath?openThemeProfiles(workerData.themeProfilesPath):null;
const themeVectors=new Map();
db.exec('PRAGMA cache_size=-32768;PRAGMA busy_timeout=5000');
let tail=Promise.resolve();
parentPort.on('message',message=>{tail=tail.then(async()=>{
 const started=performance.now();
 try{const prepared=message.seed?null:prepareSearchQuery(message.query),query=prepared?.query;
 const interpretation=message.seed?null:interpretQuery(query,message.movies);
 const topic=interpretation&&!interpretation.dialogue&&!interpretation.person&&normalize(query).split(' ').length===1;
 let meta,candidates,vector,synced,embedded,plotClues;try{
  db.exec('BEGIN');
  if(message.seed?.similarityMode!=='themes'){
   retrieval??=createRetrieval(workerData.indexPath+'.candidates.sqlite');
   meta=Object.fromEntries(db.prepare('SELECT * FROM metadata').all().map(r=>[r.key,r.value]));
   if(meta.ready!=='true'||meta.model!==MODEL_KEY)throw new Error('Search index is being prepared. Please try again shortly.');
   if(!retrieval.isBuilt())throw new Error('Search candidate index needs preparation. Run npm run index:retrieval.');
   if(topic||interpretation?.person)retrieval.syncPlots(db,meta);else retrieval.sync(db,meta);
  }
  synced=performance.now();
  if(message.seed){
   if(!catalogue)throw new Error('The movie catalogue is unavailable.');
   if(message.seed.similarityMode==='themes'){
    const records=themeProfiles?.all()||[],source=records.find(record=>record.key===message.seed.themeKey);
    if(!source)throw Object.assign(new Error('This film has no local theme profile in the pilot yet.'),{code:'NO_PROFILE'});
    const works=new Set(message.movies.map(movie=>movie.workId??movie.id));
    const selected=records.filter(record=>record.key===source.key||works.has(record.movieId)),vectors=new Map();
    for(const record of selected){const key=record.key+':'+record.revision+':'+themeText(record)+':'+themeText(record,'supporting');
     if(!themeVectors.has(key)){const supporting=themeText(record,'supporting'),values=await embed([themeText(record),...(supporting?[supporting]:[])]);
      if(themeVectors.size>=200)themeVectors.clear();themeVectors.set(key,{central:values[0],supporting:values[1]});}
     vectors.set(record.key,themeVectors.get(key));}
    const response=rankThemeProfiles(message.seed,source,selected,message.movies,vectors);db.exec('COMMIT');
    parentPort.postMessage({id:message.id,response:{...response,retrieval:{totalMs:Math.round(performance.now()-started)}}});return;
   }
   const sourceSubjects=subjectSets(catalogue,message.seed.memberIds);
   const reference=plotReference(db,message.seed,sourceSubjects),[referenceVector]=await embed([reference.text]);
   const plots=retrieval.relatedPlots(db,message.seed,message.movies,referenceVector);
   const chosen=new Set(plots.docs.map(doc=>doc.movieId));
   const works=new Set(message.movies.filter(movie=>chosen.has(movie.id)).map(movie=>movie.workId??movie.id));
   const subjects=subjectSets(catalogue,[...message.seed.memberIds,...message.movies.filter(movie=>works.has(movie.workId??movie.id)).map(movie=>movie.id)]);
   const response=rankSimilar(message.seed,plots.vector,plots.docs,message.movies,subjects);
   db.exec('COMMIT');
   parentPort.postMessage({id:message.id,response:{...response,retrieval:{...plots.stats,totalMs:Math.round(performance.now()-started)}}});
   return;
  }
  const named=interpretation.person;
  if(!named)[vector]=await embed([query]);
  embedded=performance.now();
  candidates=named?retrieval.selectName(db,query,message.movies):topic?retrieval.selectTopic(db,query,vector,message.movies):quotedDialogue(query).length?
   retrieval.selectDialogue(db,query,message.movies):retrieval.select(db,query,vector,message.movies);
  if(message.plotClues&&!interpretation.person&&!interpretation.dialogue)plotClues=retrieval.selectPlotClues(db,query,message.movies);
  db.exec('COMMIT');
 }catch(error){try{db.exec('ROLLBACK');}catch{}throw error;}
 const selected=performance.now();
 const response=rank(query,vector,candidates.docs,candidates.movies,150,{interpretation:candidates.interpretation,dialogueCorpus:candidates.dialogueCorpus,phrases:candidates.phrases});
 if(prepared.corrections.length)Object.assign(response.interpretation,{originalQuery:message.query,searchQuery:query,corrections:prepared.corrections});
 Object.assign(candidates.stats.timings??={}, {syncMs:Math.round(synced-started),embedMs:candidates.interpretation?.person?0:Math.round(embedded-synced),rankMs:Math.round(performance.now()-selected),totalMs:Math.round(performance.now()-started)});
 parentPort.postMessage({id:message.id,response:{...response,plotClues,indexedAt:meta.builtAt,retrieval:candidates.stats}});
 }catch(error){parentPort.postMessage({id:message.id,error:error.errcode===5?'The search index is updating. Please try again in a moment.':error.message,code:error.code});}
 });});
