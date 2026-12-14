// Short director descriptions for the hover card. The person is identified through a film
// they directed (TMDB credits), never by name alone, because different directors share names.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseEnv} from 'node:util';
import {directorKey,directorNames} from '../public/catalogue.js';

const day=86400000,foundTtl=180*day,missingTtl=30*day,provisionalTtl=day/24;
const fail=(message,statusCode)=>Object.assign(new Error(message),{statusCode});

// Wikipedia opens with "Name (native spelling, pronunciation, dates) was …"; the card shows the dates on their own line.
export function withoutFirstBrackets(text){
 const start=text.indexOf('(');
 const firstVerb=text.search(/\s(?:is|was|were|are)\s/);
 if(start<0||start>160||(firstVerb>=0&&firstVerb<start))return text;
 let depth=0;
 for(let i=start;i<text.length;i++){
  if(text[i]==='(')depth++;
  else if(text[i]===')'&&--depth===0)return (text.slice(0,start).trimEnd()+text.slice(i+1)).replace(/\s+([,.;])/g,'$1');
 }
 return text;
}
export function shortDescription(value,{target=650,hardLimit=900}={}){
 const text=withoutFirstBrackets(String(value??'').replace(/\s+/g,' ').trim());
 if(!text)return '';
 const sentences=[];
 for(const {segment} of new Intl.Segmenter('en',{granularity:'sentence'}).segment(text)){
  const last=sentences.at(-1);
  // "Cecil B. DeMille" and "Robert Downey Jr. appears" are not sentence ends.
  if(last&&/(?:^|[\s.(])(?:\p{Lu}|Jr|Sr|St|Dr|Mr|Mrs|Ms|vs|No|c)\.\s*$/u.test(last))sentences[sentences.length-1]+=segment;
  else sentences.push(segment);
 }
 let result='';
 for(const sentence of sentences){if(result&&(result+sentence).trim().length>target)break;result+=sentence;}
 result=result.trim();
 return result.length<=hardLimit?result:result.slice(0,target).replace(/\s+\S*$/,'')+'…';
}

export function createDirectorBios(db,{apiKey,token,appRoot,fetcher=fetch,now=Date.now,maxActive=4}={}){
 db.exec(`CREATE TABLE IF NOT EXISTS director_bios(person_id INTEGER PRIMARY KEY,bio_json TEXT NOT NULL,checked_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS director_bio_people(lookup_key TEXT PRIMARY KEY,person_id INTEGER,checked_at INTEGER NOT NULL)`);
 let local={};
 if(apiKey===undefined&&token===undefined&&appRoot)try{local=parseEnv(readFileSync(resolve(appRoot,'.env'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
 if(apiKey===undefined&&token===undefined){token=process.env.TMDB_READ_ACCESS_TOKEN||local.TMDB_READ_ACCESS_TOKEN;apiKey=process.env.TMDB_API_KEY||local.TMDB_API_KEY;}
 const pending=new Map(),pausedUntil=new Map();let active=0;

 async function json(url,headers={}){
  // Wikimedia allows few anonymous requests a minute and says how long to wait; nothing is sent to it until then.
  const host=new URL(url).hostname;
  if(now()<(pausedUntil.get(host)??0))throw fail('Descriptions are busy right now. Try again in a minute.',503);
  let response;
  try{response=await fetcher(url,{headers,signal:AbortSignal.timeout(8000)});}catch{throw fail('The description could not be loaded right now.',502);}
  if(response.status===404)return null;
  if(response.status===429){const seconds=Number(response.headers.get('retry-after'));pausedUntil.set(host,now()+1000*Math.min(600,Math.max(1,seconds||60)));throw fail('Descriptions are busy right now. Try again in a minute.',503);}
  if(!response.ok)throw fail('The description could not be loaded right now.',502);
  try{return await response.json();}catch{throw fail('The description could not be loaded right now.',502);}
 }
 function tmdb(path,params={}){
  const url=new URL('https://api.themoviedb.org/3'+path);url.search=new URLSearchParams({language:'en-US',...params});
  if(!token)url.searchParams.set('api_key',apiKey);
  return json(url,token?{Authorization:'Bearer '+token}:{});
 }
 function wiki(host,params){
  const url=new URL(`https://${host}/w/api.php`);url.search=new URLSearchParams({action:'query',format:'json',formatversion:'2',...params});
  return json(url,{'User-Agent':'MovieCatalogue/1.0'});
 }

 async function personInFilm(externalId,key){
  const [type,id]=externalId.split(':');if(!['movie','tv'].includes(type)||!/^[1-9]\d*$/.test(id))return [];
  const credits=await tmdb(`/${type}/${id}/${type==='tv'?'aggregate_credits':'credits'}`);
  return [...new Set((credits?.crew??[]).filter(person=>Number.isSafeInteger(person.id)&&(person.job==='Director'||person.jobs?.some(job=>job.job==='Director'))&&[person.name,person.original_name].some(name=>name&&directorKey(name)===key)).map(person=>person.id))];
 }
 async function findPerson(director,movieId){
  const own=movieId&&db.prepare("SELECT e.external_id FROM movie_external_ids e JOIN movie_directors md ON md.movie_id=e.movie_id WHERE e.source='tmdb' AND e.movie_id=? AND md.director_id=?").get(movieId,director.id);
  if(own){const people=await personInFilm(own.external_id,director.name_key);if(people.length)return people.length===1?people[0]:null;}
  // Without a match in this film, use the director's other films, and only if they all name the same person.
  const films=db.prepare("SELECT DISTINCT e.external_id FROM movie_directors md JOIN movie_external_ids e ON e.movie_id=md.movie_id AND e.source='tmdb' WHERE md.director_id=? ORDER BY md.movie_id LIMIT 5").all(director.id).filter(film=>film.external_id!==own?.external_id);
  const people=new Set((await Promise.all(films.map(film=>personInFilm(film.external_id,director.name_key)))).flat());
  return people.size===1?[...people][0]:null;
 }
 const summary=async title=>(await wiki('en.wikipedia.org',{prop:'extracts|pageprops',ppprop:'wikibase_item',exintro:'1',explaintext:'1',redirects:'1',titles:title}))?.query?.pages?.[0];
 const fromArticle=page=>page?.extract?{text:shortDescription(page.extract),source:'Wikipedia',sourceUrl:'https://en.wikipedia.org/wiki/'+encodeURIComponent(page.title.replaceAll(' ','_'))}:null;
 async function wikipedia(wikidataId,name){
  if(!/^Q\d+$/.test(wikidataId??''))return null;
  // The article usually has the person's plain name. Its Wikidata number proves it is the same person.
  if(name){const page=await summary(name);if(page?.pageprops?.wikibase_item===wikidataId)return fromArticle(page);}
  const item=await wiki('www.wikidata.org',{action:'wbgetentities',ids:wikidataId,props:'sitelinks',sitefilter:'enwiki'});
  const title=item?.entities?.[wikidataId]?.sitelinks?.enwiki?.title;if(!title)return null;
  return fromArticle(await summary(title));
 }
 async function describe(personId){
  const person=await tmdb('/person/'+personId,{append_to_response:'external_ids'});if(!person)return {};
  const fromTmdb={text:shortDescription(person.biography),source:'TMDB',sourceUrl:'https://www.themoviedb.org/person/'+personId};
  // Wikipedia is preferred; its very short stubs lose to a fuller TMDB biography.
  let article=null,provisional=false;
  try{article=await wikipedia(person.external_ids?.wikidata_id,person.name);}catch(error){if(!fromTmdb.text)throw error;provisional=true;}
  const best=article&&(article.text.length>=160||article.text.length>=fromTmdb.text.length)?article:fromTmdb;
  const year=value=>/^\d{4}/.exec(value??'')?.[0];
  const born=year(person.birthday),died=year(person.deathday);
  const facts=[born&&died?`${born}–${died}`:born?`Born ${born}`:died?`Died ${died}`:null,person.place_of_birth?.trim()||null].filter(Boolean).join(' · ');
  return {...(best.text?best:{}),...(facts?{facts}:{}),...(provisional?{provisional}:{})};
 }

 async function load(director,movieId){
  const lookupKey=`${director.name_key}:${movieId||''}`;
  const known=db.prepare('SELECT person_id,checked_at FROM director_bio_people WHERE lookup_key=?').get(lookupKey);
  let personId=known?.person_id??null;
  if(!known||now()-known.checked_at>(personId?foundTtl:missingTtl)){
   personId=await findPerson(director,movieId);
   db.prepare('INSERT INTO director_bio_people VALUES(?,?,?) ON CONFLICT(lookup_key) DO UPDATE SET person_id=excluded.person_id,checked_at=excluded.checked_at').run(lookupKey,personId,now());
  }
  if(!personId)return {};
  const stored=db.prepare('SELECT bio_json,checked_at FROM director_bios WHERE person_id=?').get(personId),bio=stored&&JSON.parse(stored.bio_json);
  if(bio&&now()-stored.checked_at<=(bio.provisional?provisionalTtl:bio.text?foundTtl:missingTtl))return bio;
  try{
   const fresh=await describe(personId);
   db.prepare('INSERT INTO director_bios VALUES(?,?,?) ON CONFLICT(person_id) DO UPDATE SET bio_json=excluded.bio_json,checked_at=excluded.checked_at').run(personId,JSON.stringify(fresh),now());
   return fresh;
  }catch(error){if(bio?.text)return bio;throw error;}
 }
 return {
  async get(name,movieId=null,{listed=()=>true}={}){
   const key=directorKey(directorNames(name)[0]??name);
   const director=key&&db.prepare('SELECT id,name,name_key,movie_count FROM directors WHERE name_key=?').get(key);
   if(!director)throw fail('Director not found',404);
   const answer={name:director.name};
   if(!token&&!apiKey)return answer;
   // Only a film that credits this director helps to identify them.
   if(movieId&&!db.prepare('SELECT 1 FROM movie_directors WHERE movie_id=? AND director_id=?').get(movieId,director.id))movieId=null;
   const id=director.id+':'+(movieId||'');
   if(!pending.has(id)){
    if(active>=maxActive)throw fail('Kino Lantern is busy looking up other directors. Try again in a moment.',503);
    active++;pending.set(id,load(director,movieId).finally(()=>{active--;pending.delete(id);}));
   }
   const {provisional,...bio}=await pending.get(id);
   if(bio.text)return {...answer,...bio};
   const titles=db.prepare('SELECT m.id,m.title,MAX(m.year) year FROM movie_directors md JOIN movies m ON m.id=md.movie_id WHERE md.director_id=? GROUP BY m.title ORDER BY year DESC,m.title').all(director.id).filter(film=>listed(film.id)).slice(0,5);
   return {...answer,...bio,titles:titles.map(film=>film.year?`${film.title} (${film.year})`:film.title)};
  },
 };
}
