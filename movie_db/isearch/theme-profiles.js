import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {normalize} from './core.js';

export const PROFILE_MODEL='Qwen2.5-3B-Instruct-Q4_K_M (local llama.cpp b12110)';
export const profileSchema={type:'object',additionalProperties:false,required:['summary','items','uncertainties'],properties:{
 summary:{type:'string',maxLength:400},
 items:{type:'array',minItems:3,maxItems:9,items:{type:'object',additionalProperties:false,
  required:['label','role','confidence','sourceId','quote'],properties:{label:{type:'string',maxLength:90},
   role:{type:'string',enum:['central','supporting','context']},confidence:{type:'string',enum:['high','medium','low']},
   sourceId:{type:'string',maxLength:40},quote:{type:'string',maxLength:220}}}},
 uncertainties:{type:'array',maxItems:3,items:{type:'string',maxLength:180}}}};
const compact=text=>String(text||'').normalize('NFKC').replace(/\s+/g,' ').trim();
export function profileKey(db,id){
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_external_ids'").get())return 'catalogue:'+id;
 return db.prepare("SELECT external_id FROM movie_external_ids WHERE movie_id=? AND source='tmdb'").get(id)?.external_id||'catalogue:'+id;
}
export function validateDraft(value,sources){
 if(!value||typeof value.summary!=='string'||!value.summary.trim()||value.summary.length>400||!Array.isArray(value.items)||value.items.length>9||
  (value.uncertainties!==undefined&&!Array.isArray(value.uncertainties)))throw new Error('Invalid theme profile');
 const byId=new Map(sources.map(source=>[source.id,compact(source.text)])),seen=new Set(),items=[],rejected=[];
 for(const item of value.items){
  if(!item||typeof item.label!=='string'||!item.label.trim()||item.label.length>90||!['central','supporting','context'].includes(item.role)||!['high','medium','low'].includes(item.confidence))throw new Error('Invalid theme item');
  const quote=compact(item.quote),key=normalize(item.label);
  if(!byId.has(item.sourceId)||quote.length<4||quote.length>220||!byId.get(item.sourceId).includes(quote)){
   rejected.push(item.label);continue;
  }
  if(seen.has(key))continue;seen.add(key);
  items.push({...item,label:item.label.trim(),quote,id:createHash('sha256').update(key+'|'+item.sourceId+'|'+quote).digest('hex').slice(0,16)});
 }
 if(!items.some(item=>item.role==='central'))throw new Error('No central theme has valid source evidence');
 return {summary:value.summary.trim(),items,uncertainties:[...(value.uncertainties||[]).filter(s=>typeof s==='string').slice(0,3),
  ...(rejected.length?['Unsupported evidence was removed for: '+rejected.join(', ')]:[])]};
}
export function openThemeProfiles(path){
 const db=new DatabaseSync(path);db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS profiles(movie_key TEXT PRIMARY KEY,movie_id INTEGER NOT NULL,film_json TEXT NOT NULL,
 source_hash TEXT NOT NULL,sources_json TEXT NOT NULL,draft_json TEXT NOT NULL,model TEXT NOT NULL,generated_at TEXT NOT NULL,
 reviewed_json TEXT,reviewed_hash TEXT,reviewed_by TEXT,reviewed_at TEXT,revision INTEGER NOT NULL DEFAULT 1)`);
 const decode=row=>row?{key:row.movie_key,movieId:row.movie_id,film:JSON.parse(row.film_json),sourceHash:row.source_hash,
  sources:JSON.parse(row.sources_json),draft:JSON.parse(row.draft_json),profile:JSON.parse(row.reviewed_json&&row.reviewed_hash===row.source_hash?row.reviewed_json:row.draft_json),
  status:row.reviewed_json&&row.reviewed_hash===row.source_hash?'reviewed':'draft',model:row.model,generatedAt:row.generated_at,
  reviewedBy:row.reviewed_by,reviewedAt:row.reviewed_at,revision:row.revision}:null;
 return {get(key){return decode(db.prepare('SELECT * FROM profiles WHERE movie_key=?').get(key));},
  all(){return db.prepare('SELECT * FROM profiles').all().map(decode);},
  saveDraft({key,film,sources,profile,model=PROFILE_MODEL}){
   const draft=validateDraft(profile,sources),hash=createHash('sha256').update(JSON.stringify(sources)).digest('hex');
   db.prepare(`INSERT INTO profiles(movie_key,movie_id,film_json,source_hash,sources_json,draft_json,model,generated_at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(movie_key) DO UPDATE SET movie_id=excluded.movie_id,film_json=excluded.film_json,source_hash=excluded.source_hash,
    sources_json=excluded.sources_json,draft_json=excluded.draft_json,model=excluded.model,generated_at=excluded.generated_at,revision=profiles.revision+1`)
    .run(key,film.id,JSON.stringify(film),hash,JSON.stringify(sources),JSON.stringify(draft),model,new Date().toISOString());
   return this.get(key);
  },
  review(key,review,email){
   if(!review||typeof review!=='object')throw Object.assign(new Error('Invalid profile review'),{statusCode:400});
   const {revision,items,summary}=review;
   const current=this.get(key);if(!current)throw Object.assign(new Error('Theme profile not found'),{statusCode:404});
   if(revision!==current.revision)throw Object.assign(new Error('This profile changed. Reload it before saving.'),{statusCode:409});
   if(summary!==undefined&&(typeof summary!=='string'||!summary.trim()||summary.length>400))throw Object.assign(new Error('Invalid profile summary'),{statusCode:400});
   if(!Array.isArray(items)||items.length!==current.profile.items.length)throw Object.assign(new Error('Invalid profile review'),{statusCode:400});
   const byId=new Map(current.profile.items.map(item=>[item.id,item])),seen=new Set();
   const reviewed=items.map(item=>{
    if(!byId.has(item.id)||seen.has(item.id)||!['central','supporting','context','omit'].includes(item.role)||typeof item.label!=='string'||!item.label.trim()||item.label.length>90)
     throw Object.assign(new Error('Invalid reviewed theme'),{statusCode:400});
    seen.add(item.id);return {...byId.get(item.id),label:item.label.trim(),role:item.role};
   });
   if(!reviewed.some(item=>item.role==='central'))throw Object.assign(new Error('Keep at least one central theme.'),{statusCode:400});
   const changed=db.prepare(`UPDATE profiles SET reviewed_json=?,reviewed_hash=source_hash,reviewed_by=?,reviewed_at=?,revision=revision+1 WHERE movie_key=? AND revision=?`)
    .run(JSON.stringify({...current.profile,summary:summary?.trim()||current.profile.summary,items:reviewed}),email,new Date().toISOString(),key,revision).changes;
   if(!changed)throw Object.assign(new Error('This profile changed. Reload it before saving.'),{statusCode:409});
   return this.get(key);
  },close(){db.close();}};
}

export function themeText(record,role='central'){
 const labels=record.profile.items.filter(item=>item.role===role).map(item=>item.label);
 return labels.length?(role==='central'?'Central themes: ':'Supporting themes: ')+labels.join('; ')+'.':'';
}

export function rankThemeProfiles(seed,source,records,movies,vectors){
 const byWork=new Map();
 for(const movie of movies){const work=movie.workId??movie.id;if(!byWork.has(work)||movie.id===work)byWork.set(work,movie);}
 const query=vectors.get(source.key),results=[];
 for(const record of records){
  if(record.key===source.key)continue;
  const movie=byWork.get(record.movieId);if(!movie)continue;
  const vector=vectors.get(record.key);if(!query||!vector)continue;
  const left=query.central||query,right=vector.central||vector;
  let central=0;for(let i=0;i<left.length;i++)central+=left[i]*right[i];
  let score=central;
  if(query.supporting&&vector.supporting){let supporting=0;
   for(let i=0;i<query.supporting.length;i++)supporting+=query.supporting[i]*vector.supporting[i];score=.85*central+.15*supporting;}
  if(score<.25)continue;
  const labels=record.profile.items.filter(item=>item.role==='central').map(item=>item.label);
  results.push({id:movie.id,score,reasons:['Central themes: '+labels.join('; '),
   record.status==='reviewed'?'Human-reviewed profile':record.model?.startsWith('Editorial proposal')?'Unreviewed editorial proposal':'Unreviewed local AI proposal'],excerpt:record.profile.summary,
   source:'local-theme-profile',profileStatus:record.status});
 }
 results.sort((a,b)=>b.score-a.score||a.id-b.id);
 return {results:results.slice(0,24),matched:results.length,pilotFilms:records.length,
  sourceProfileStatus:source.status,basis:{themes:true,plot:false,visualStyle:false,dialogue:false,localOnly:true}};
}
