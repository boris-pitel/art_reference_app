import {styleMatcher} from '../public/styles.js';
import {createHash} from 'node:crypto';
import {synonymMatches,synonymTitleMatches,personNameQuery} from './synonyms.js';
import {rankNameQuery} from './names.js';
import {quotedDialogue,searchDialogueEvidence} from './dialogue.js';
import {uniqueWorks} from '../core/title-groups.js';
import {matchingPhrases} from './phrases.js';
import {matchesAccess,matchesTitle,isDocumentary,matchesLength,matchesProviders,searchText,movieGenres,directorIndex,actorIndex,matchesDirector,matchesActor,countryName,matchesCountry,matchesSpokenLanguage} from '../public/catalogue.js';
export const MODEL='Xenova/all-MiniLM-L6-v2';
export const REVISION='751bff37182d3f1213fa05d7196b954e230abad9';
export const MODEL_KEY=`${MODEL}@${REVISION}:q8:mean-normalized:v1`;
export const normalize=value=>searchText(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const stop=new Set('a an the on in at of to and or with from for is are was about find movie film films show me i want something where who'.split(' '));
export const words=value=>[...new Set(normalize(value).split(' ').filter(w=>w.length>1&&!stop.has(w)))];
export function documents(movie,plots=[]){
 const separate=plots.filter(p=>p.source?.startsWith('reviewed-synopsis:'));
 const body=[movie.description,...plots.filter(p=>!separate.includes(p)).map(p=>p.plot)].filter(Boolean).join('\n');
 const chunks=[];
 for(const passage of [body,...separate.map(p=>p.plot)]){
  const tokens=passage.replace(/\s+/g,' ').trim().split(' ');
  if(!tokens[0])continue;
  for(let i=0;i<tokens.length&&chunks.length<16;i+=85)chunks.push(tokens.slice(i,i+110).join(' '));
 }
 if(!chunks.length)chunks.push('');
 const metadata=[`Title: ${movie.title}`,movie.year,`Type: ${movie.content_type??'film'}`,movie.country,`Genres: ${movieGenres(movie).join(', ')}`,movie.director,`Cast: ${(movie.cast_text??'').slice(0,450)}`].filter(Boolean).join('. ');
 const subjects=[...new Set((movie.subjects||[]).map(s=>typeof s==='string'?s:s.name).filter(Boolean))];
 const subjectText=subjects.length?`Subjects: ${subjects.slice(0,40).join(', ').slice(0,1200)}.\n`:'';
 return chunks.map((chunk,part)=>{const text=`${subjectText}${chunk}\n${metadata}`;return {movieId:movie.id,part,text,excerpt:chunk||subjectText.trim(),hash:createHash('sha256').update(MODEL_KEY+text).digest('hex')};});
}
const nationalities={russian:'Russia',soviet:'Soviet Union',swedish:'Sweden',danish:'Denmark',norwegian:'Norway',finnish:'Finland',icelandic:'Iceland',french:'France',japanese:'Japan',israeli:'Israel',portuguese:'Portugal',italian:'Italy',german:'Germany',british:'United Kingdom',american:'United States',polish:'Poland',korean:'South Korea',spanish:'Spain',czech:'Czech Republic'};
export function interpretQuery(query,movies){
 const person=personNameQuery(query);
 if(person)return {countries:[],terms:words(query),dialogue:false,person};
 const countries=[...new Set([...Object.values(nationalities),...movies.flatMap(m=>String(m.country??'').split(/\s*(?:\/|,)\s*/))].filter(c=>c&&c.toLowerCase()!=='unknown'))];
 const normalized=normalize(query),matches=new Set();
 // Geography in a remembered story is not evidence of production origin.
 // Reserve this preference for explicit wording such as "Polish film" or
 // "movies from Poland". The separate Country filter remains a hard filter.
 const productionWord='(?:films?|movies?|cinema|productions?)';
 const asksOrigin=label=>new RegExp(`(?:^| )${label} ${productionWord}(?: |$)|(?:^| )${productionWord} (?:from|made in|produced in) ${label}(?: |$)`,'u').test(normalized);
 for(const country of countries)if(asksOrigin(normalize(country)))matches.add(country);
 for(const [word,country] of Object.entries(nationalities))if(asksOrigin(word))matches.add(country);
 if(asksOrigin('russian'))matches.add('Soviet Union');
 return {countries:[...matches],terms:words(query),dialogue:quotedDialogue(query).length>0};
}
export function filterMovies(movies,filters={},saved=new Set(),indexes={}){
 const directors=filters.director?(indexes.directors??directorIndex(movies)):null,actors=filters.actor?(indexes.actors??actorIndex(movies)):null,matchesSelectedStyle=styleMatcher(filters.style,filters.styleDirectors);
 return movies.filter(m=>matchesAccess(m,filters.access,filters.region)&&matchesSelectedStyle(m)&&(!filters.list||saved.has(m.id))&&matchesProviders(m,filters.provider,filters.region)&&(!['1','true',true].includes(filters.excludeDocumentaries)||!isDocumentary(m))&&(!filters.type||(m.content_type??'film')===filters.type)&&matchesLength(m,filters.length)&&(!filters.genre||(filters.genre==='unknown'?!movieGenres(m).length:movieGenres(m).includes(filters.genre)))&&matchesCountry(m,filters.country)&&matchesSpokenLanguage(m,filters.language)&&(!filters.year||String(m.year)===filters.year)&&(!filters.director||matchesDirector(m,filters.director,directors))&&(!filters.actor||matchesActor(m,filters.actor,actors))&&(!filters.search||matchesTitle(m,filters.search,['1','true',true].includes(filters.exactTitle))));
}
export function dot(a,b){let n=0;for(let i=0;i<a.length;i++)n+=a[i]*b[i];return n;}
export const MIN_SEMANTIC_SIMILARITY=0.32;
const timecode=ms=>{const seconds=Math.floor(ms/1000);return `${Math.floor(seconds/3600)}:${String(Math.floor(seconds/60)%60).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;};
function passageEvidence(query,terms,doc,phrases=[]){
 const haystack=` ${normalize(doc.text)} `;
 const matched=terms.filter(term=>haystack.includes(` ${term} `));
 const synonyms=synonymMatches(query,doc.text);
 const coverage=Math.min(1,(matched.length+synonyms.length)/Math.max(1,terms.length));
 // Only the plot body can support a connected story description. Cast,
 // subject tags and production metadata must not manufacture this evidence.
 const body=` ${normalize(doc.excerpt||'')} `;
 const bodyTerms=new Set(terms.filter(term=>body.includes(` ${term} `)));
 if(doc.source!=='subtitle')for(const match of synonymMatches(query,doc.excerpt||'')){
  for(const term of terms)if(` ${match.from} `.includes(` ${term} `))bodyTerms.add(term);
 }
 const bodyCoverage=bodyTerms.size/Math.max(1,terms.length);
 const plotBonus=doc.source!=='subtitle'&&terms.length>=3&&bodyTerms.size>=2&&bodyCoverage>=0.4?0.18*bodyCoverage*bodyCoverage:0;
 const phraseMatches=matchingPhrases(/^Subjects:/i.test(doc.excerpt||'')?'':doc.excerpt,phrases);
 const phraseBonus=phraseMatches.some(phrase=>phrase.split(' ').length>=3)?0.14:0;
 return {terms:matched,synonyms,coverage,plotBonus,phraseBonus,phraseMatches,bodyTerms:[...bodyTerms]};
}
export function rank(query,vector,docs,movies,limit=150,options={}){
 const interpreted=options.interpretation||interpretQuery(query,movies),byMovie=new Map(movies.map(m=>[m.id,m])),best=new Map(),normalizedQuery=normalize(query);
 if(interpreted.person)return rankNameQuery(query,docs,movies,limit,interpreted);
 const explicitDialogue=quotedDialogue(query).length>0;
 const dialogue=searchDialogueEvidence(query,interpreted.terms,docs,normalize,options.dialogueCorpus);
 for(const doc of docs){if(!byMovie.has(doc.movieId))continue;const semantic=dot(vector,doc.vector),existing=best.get(doc.movieId);
  if(explicitDialogue&&!dialogue.has(doc))continue;
  if(semantic<MIN_SEMANTIC_SIMILARITY&&normalizedQuery!==normalize(byMovie.get(doc.movieId).title)&&!dialogue.has(doc))continue;
  const evidence=passageEvidence(query,interpreted.terms,doc,options.phrases);
  const dialogueMatch=dialogue.get(doc),evidenceScore=semantic+0.10*evidence.coverage+evidence.plotBonus+evidence.phraseBonus+(dialogueMatch?.bonus||0);
  if(!existing||evidenceScore>existing.evidenceScore)best.set(doc.movieId,{semantic,doc,dialogueMatch,evidenceScore,evidence});}
 const results=[];
 for(const [id,{semantic,doc,dialogueMatch,evidence}] of best){const movie=byMovie.get(id),titleMatch=normalizedQuery===normalize(movie.title);
  if(semantic<MIN_SEMANTIC_SIMILARITY&&!titleMatch&&!dialogueMatch)continue;
  const synonymTitleMatch=!titleMatch&&synonymTitleMatches(query,movie.title);
  const {terms,synonyms,coverage,plotBonus,phraseBonus,phraseMatches,bodyTerms}=evidence;
  const countries=String(movie.country??'').split(/\s*(?:\/|,)\s*/);
  const countryMatches=interpreted.countries.filter(country=>countries.some(c=>normalize(c)===normalize(country)));
  const score=semantic+0.10*coverage+plotBonus+phraseBonus+0.12*Number(!!countryMatches.length)+2*Number(titleMatch)+1*Number(synonymTitleMatch)+(dialogueMatch?.bonus||0);
  // Topic boosts retain the similarity floor; a literal dialogue phrase is direct evidence.
  if(semantic<MIN_SEMANTIC_SIMILARITY&&!titleMatch&&!dialogueMatch)continue;
  const reasons=[];if(countryMatches.length)reasons.push(`Production country: ${countryMatches.join(', ')}`);if(titleMatch)reasons.push('Exact title match');
  if(synonymTitleMatch)reasons.push('Title matches using synonyms');
  if(terms.length)reasons.push(`Matching words: ${terms.slice(0,5).join(', ')}`);
  if(synonyms.length)reasons.push(`Synonyms: ${synonyms.slice(0,5).map(({from,to})=>`${from} → ${to}`).join(', ')}`);
  if(plotBonus)reasons.push(`Plot matches several clues: ${bodyTerms.slice(0,5).join(', ')}`);
  if(phraseMatches.length)reasons.push(`Matching phrase: ${phraseMatches[0]}`);
  if(dialogueMatch)reasons.push(dialogueMatch.reason);
  if(doc.source==='subtitle')reasons.push(`English subtitles${doc.quality==='automatic'?' (automatic transcript)':''} · ${timecode(doc.startMs)}–${timecode(doc.endMs)}`);
  let excerpt=doc.excerpt;
  const anchor=dialogueMatch?.phrase||phraseMatches[0];
  if(anchor&&excerpt.length>320){const phrase=new RegExp(`(?<![\\p{L}\\p{N}])${anchor.split(' ').join('[^\\p{L}\\p{N}]+')}(?![\\p{L}\\p{N}])`,'iu').exec(excerpt);const start=Math.max(0,(phrase?.index||0)-60);excerpt=(start?'…':'')+doc.excerpt.slice(start,start+315)+'…';}
  results.push({id,score,reasons,excerpt:excerpt.length>320?excerpt.slice(0,317)+'…':excerpt,
    ...(doc.source==='subtitle'?{source:'subtitle',sourceUrl:doc.sourceUrl,language:doc.language,startMs:doc.startMs,endMs:doc.endMs,quality:doc.quality}:{})});
 }
 results.sort((a,b)=>b.score-a.score||byMovie.get(a.id).title.localeCompare(byMovie.get(b.id).title));
 const distinct=uniqueWorks(results,id=>byMovie.get(id).workId??id);
 return {results:distinct.slice(0,limit),interpretation:interpreted,matched:distinct.length};
}
