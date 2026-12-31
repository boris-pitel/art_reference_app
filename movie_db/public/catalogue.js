export const countryName=value=>value?.trim()&&value.trim().toLowerCase()!=='unknown'?value.trim():'unknown';
export function productionCountries(value){
 const countries=String(value??'').split(/\s*[/,;|]\s*/).map(countryName).filter(c=>c!=='unknown');
 return [...new Set(countries)];
}
export function matchesCountry(movie,query){
 if(!query)return true;
 const countries=productionCountries(movie.country);
 return query.toLowerCase()==='unknown'?!countries.length:countries.some(c=>searchText(c)===searchText(query).trim());
}
export function searchText(value) {
  const flatten = item => item == null ? '' : typeof item === 'object' ? Object.values(item).map(flatten).join(' ') : String(item);
  return flatten(value).normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}
export function compareMovies(a, b, order) {
  const sortTitle = value => value.trimStart().replace(/^the\s+(?=\S)/i, '');
  const title = () => sortTitle(a.title).localeCompare(sortTitle(b.title)) || a.title.localeCompare(b.title);
  if (order === 'title') return title();
  if (order === 'checked-newest' || order === 'checked-oldest') {
    const left = Date.parse(a.checked_at), right = Date.parse(b.checked_at);
    const missing = Number(!Number.isFinite(left)) - Number(!Number.isFinite(right));
    return missing || (Number.isFinite(left) && Number.isFinite(right) ? (order === 'checked-newest' ? right - left : left - right) : 0) || title();
  }
  return (a.year == null) - (b.year == null) || (order === 'newest' ? (b.year || 0) - (a.year || 0) : (a.year || 0) - (b.year || 0)) || title();
}

const genreCache=new WeakMap();
const spokenLanguageCache=new WeakMap();
const languageNames=new Intl.DisplayNames(['en'],{type:'language'});
const languageAliases={russian:'Russian',english:'English',french:'French',german:'German',italian:'Italian',polish:'Polish',japanese:'Japanese',spanish:'Spanish',portuguese:'Portuguese',swedish:'Swedish',ukrainian:'Ukrainian'};
export function spokenLanguageLabel(value){
 const label=String(value??'').trim(),key=label.toLowerCase();
 if(!label||['unknown','und','xx','not listed'].includes(key))return '';
 if(['zxx','no language','no spoken language'].includes(key))return 'No spoken language';
 if(languageAliases[key])return languageAliases[key];
 if(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(label)){try{return languageNames.of(label)||label;}catch{}}
 return label;
}
export function movieSpokenLanguages(movie){
 const source=movie.spoken_languages??movie.spoken_languages_json,cached=spokenLanguageCache.get(movie);if(cached&&cached.source===source)return cached.values;
 let raw=source;if(typeof raw==='string'){try{raw=JSON.parse(raw);}catch{raw=[];}}
 const labels=new Map();if(Array.isArray(raw))for(const value of raw){if(typeof value!=='string')continue;const label=spokenLanguageLabel(value);if(label)labels.set(searchText(label),label);}
 const values=[...labels.values()];spokenLanguageCache.set(movie,{source,values});return values;
}
export function matchesSpokenLanguage(movie,query){
 if(!query)return true;const languages=movieSpokenLanguages(movie);
 return query.toLowerCase()==='unknown'?!languages.length:languages.some(label=>searchText(label)===searchText(spokenLanguageLabel(query)));
}
export function movieGenres(movie) {
 const cached=genreCache.get(movie);if(cached&&cached.source===movie.genres_json)return cached.values;
 let genres=[];try{const values=JSON.parse(movie.genres_json||'[]');if(Array.isArray(values))genres=[...new Set(values.filter(v=>typeof v==='string').flatMap(v=>v.split(',')).map(genreName).filter(Boolean))];}catch{}
 genreCache.set(movie,{source:movie.genres_json,values:genres});return genres;
}
export function matchesTitle(movie, query, exact = false) {
 const title = searchText(movie.title).trim(), text = searchText(query).trim();
 return !text || (exact ? title === text : title.includes(text));
}
// Length ranges for the Browse filter, in minutes: [min exclusive, max inclusive].
export const lengthRanges=[['short','Shorts (up to 40 min)',0,40],['40-75','40–75 min',40,75],['75-100','75–100 min',75,100],['100-130','100–130 min',100,130],['130-180','130–180 min',130,180],['over-180','Over 3 hours',180,Infinity]];
export function movieMinutes(movie){const seconds=Number(movie.duration_seconds),minutes=Number(movie.runtime_minutes);return seconds>0?seconds/60:minutes>0?minutes:null;}
const isShortTagged=movie=>movieGenres(movie).some(genre=>/\bshorts?\b|\bshort.films?\b/i.test(genre));
export function matchesLength(movie,range){
 if(!range)return true;
 const minutes=movieMinutes(movie);
 if(range==='unknown')return minutes==null&&!isShortTagged(movie);
 const match=lengthRanges.find(([id])=>id===range);if(!match)return true;
 // A collection of shorts is feature length even when no runtime is listed.
 if(minutes==null)return range==='short'&&isShortTagged(movie)&&!movieGenres(movie).includes('Anthology');
 return minutes>match[2]&&minutes<=match[3];
}
export const isDocumentary=movie=>movieGenres(movie).some(genre=>/\bdocumentar(?:y|ies)\b/i.test(genre));
// region is a country code (FR, PT) whose ways to watch were checked; empty means the US catalogue data.
// "available" is any way to watch at all. Public-domain films play here for everyone, wherever they are.
export function matchesAccess(movie,value,region=''){
 if(!value)return true;
 if(movie.public_domain&&(value==='free'||value==='available'))return true;
 if(region){const types=movie.regional?.[region]?.types;return !!types&&(value==='available'?types.size>0:types.has(value));}
 return (movie.access_options||[]).some(option=>value==='available'||option.accessType===value);
}

// Display/search normalization only: raw provider metadata remains unchanged.
const genreAliases = {
  'acao':'Action','aventura':'Adventure','animacao':'Animation','animated movie':'Animation','animated series':'Animation',
  'comedia':'Comedy','comedia romantica':'Romantic Comedy','documentario':'Documentary','documentario musical':'Music Documentary',
  'erotica':'Erotic','erotico':'Erotic','fantastico':'Fantasy','ficcao cientifica':'Science Fiction','sci fi':'Science Fiction','sci-fi':'Science Fiction','science fiction':'Science Fiction',
  'cinema classico':'Classics','classic':'Classics','classics':'Classics','guerra':'War','military/war':'War','terror':'Horror',
  'policial':'Crime','infantil':"Children's",'kids and family':'Family',"children's":"Children's",'short films':'Short','shorts':'Short','sport':'Sports',
  'lgbt':'LGBTQ+','lgbtq':'LGBTQ+','lgbtq+':'LGBTQ+','spiritual':'Faith and Spirituality','biopic':'Biography',
  'faith and spirituality':'Faith and Spirituality','coming of age':'Coming of Age','historical':'History','concerto':'Concert','feature film':null,'full length film':null,'film noir':'Film Noir','avant-garde':'Avant-Garde','tv movie':'TV Movie','three':null
};
export function genreName(value) {
  const label=value.trim().replace(/_/g,' ').replace(/\s+/g,' '),key=searchText(label);
  if(Object.hasOwn(genreAliases,key))return genreAliases[key];
  return label.toLowerCase().replace(/(^|[\s/-])\p{L}/gu,letter=>letter.toUpperCase());
}
export const directorWords=value=>searchText(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// Russian and other names reach Frame in different romanizations (Andrey/Andrei, Sergey/Sergei, Aleksei/Alexei,
// Zvyagintsev/Zviagintsev, Tarkovsky/Tarkovski). Director keys ignore these differences so one person stays one director.
// Only known Slavic first names and Slavic surname endings are folded, so Brian/Bryan, Li/Lei or Levi/Levy stay distinct.
const slavicFirstNames=new Map(Object.entries({
 andrei:['andrey','andrii','andriy','andrej'],sergei:['sergey','serhii','serhiy','sergej'],alexei:['alexey','aleksei','aleksey','alexej','aleksej'],
 alexandr:['aleksandr'],dmitri:['dmitry','dmitriy','dmitrii'],yuri:['yury','yuriy','yurii','iouri','jurij'],grigori:['grigory','grigoriy','grigorii'],
 vasili:['vasily','vasiliy','vasilii'],valeri:['valery','valeriy','valerii'],nikolai:['nikolay','mykola'],mikhail:['mihail','mikhael'],
 georgi:['georgy','georgiy','georgii'],anatoli:['anatoly','anatoliy','anatolii'],arkadi:['arkady','arkadiy','arkadii'],
 evgeni:['evgeny','evgeniy','evgenii','yevgeny','yevgeni','yevgeniy'],gennadi:['gennady','gennadiy','gennadii'],vitali:['vitaly','vitaliy','vitalii'],
 ilya:['ilia','ilja'],pyotr:['petr','piotr'],fyodor:['fedor','fiodor'],semyon:['semen','semion'],matvei:['matvey'],timofei:['timofey'],
 yakov:['iakov','jakov'],kirill:['kiril'],maxim:['maksim'],leonid:[],eldar:[],marlen:[],kira:[],larisa:['larissa']}).flatMap(([canonical,variants])=>[[canonical,canonical],...variants.map(variant=>[variant,canonical])]));
const slavicSurname=/(?:ov|ev|yov|in|yn|sky|skiy|skii|skyi|ski|tsky|tskiy|enko|chuk|yuk|uk|vich|ovich|evich|ina|ova|eva|aya)$/;
const romanizedWord=word=>slavicFirstNames.get(word)??(slavicSurname.test(word)&&word.length>4?word.replace(/ks/g,'x').replace(/(?:skiy|skii|skyi|sky)$/,'ski').replace(/([bcdfghjklmnpqrstvwxz])y(?=[aeiou])/g,'$1i'):word);
// Georgian names have no shared spelling rule, so known variants of one person are listed whole.
// Mosfilm gives names in Russian, surname first (Данелия Георгий); Ryazanov is here for that reason too.
const georgianDirectors=new Map(Object.entries({
 eldarshengelaia:['eldarshengalaia','шенгелаяэльдар'],mikhailkalatozov:['калатозовмихаил'],alexandrekoberidze:['aleksandrekoberidze'],georgeovashvili:['giorgiovashvili'],rezochkheidze:['revazchkheidze'],
 nikolozshengelaia:['nikolaishengelaia'],mikheilkobakhidze:['mikhailkobakhidze'],sergeiparajanov:['sergeiparadjanov'],georgidaneliya:['georgidanelia','данелиягеоргии'],eldarriazanov:['рязановэльдар'],
 aleksandrerekhviashvili:['alexandrerekhviashvili','alexanderrekhviashvili','aleksanderrekhviashvili','alexandrrekhviashvili']}).flatMap(([canonical,variants])=>variants.map(variant=>[variant,canonical])));
export const directorKey=value=>{const key=directorWords(value).map(romanizedWord).join('');return georgianDirectors.get(key)??key;};
export const directorTermWords=value=>directorWords(value).map(romanizedWord);
const jointDirectors={
 'Joel & Ethan Coen':['Joel Coen','Ethan Coen'],
 'Jean-Pierre e Luc Dardenne':['Jean-Pierre Dardenne','Luc Dardenne'],
 'Paolo e Vittorio Taviani':['Paolo Taviani','Vittorio Taviani'],
 "Damiano e Fabio D'Innocenzo":["Damiano D'Innocenzo","Fabio D'Innocenzo"],
 'Michael e Peter Spierig':['Michael Spierig','Peter Spierig']
};
export function directorNames(value){
 if(!value||/^(unknown|various)$/i.test(value.trim()))return [];
 if(jointDirectors[value])return jointDirectors[value];
 // Preserve explicit suffixes; punctuation inside a person's name is not a delimiter.
 return [...new Set(value.split(/,\s+(?!(?:Jr\.|Sr\.|ml\.)(?:$|,))|\s+(?:and|&|e)\s+|;\s*/u).map(n=>n.trim().replace(/\s+/g,' ')).filter(Boolean))];
}
function peopleIndex(movies,namesFor,preferred={}){
 const groups=new Map();
 for(const movie of movies)for(const name of namesFor(movie)){
   const key=directorKey(name),variants=groups.get(key)??new Map();variants.set(name,(variants.get(name)??0)+1);groups.set(key,variants);
 }

 const result=new Map();for(const [key,variants] of groups){const ranked=[...variants].sort((a,b)=>b[1]-a[1]||b[0].normalize('NFD').length-b[0].length-(a[0].normalize('NFD').length-a[0].length)||a[0].localeCompare(b[0]));result.set(key,preferred[key]??ranked[0][0]);}return result;
}
export function displayDirectors(movie,index){return movie.director_names??[...new Set(directorNames(movie.director).map(name=>index.get(directorKey(name))??name))];}
export function matchesDirector(movie,query,index){
 const names=displayDirectors(movie,index),key=directorKey(query);
 if(index.has(key))return names.some(name=>directorKey(name)===key);
 return names.some(name=>searchText(name).includes(searchText(query)))||searchText(movie.director).includes(searchText(query));
}

export function directorIndex(movies){return peopleIndex(movies,m=>directorNames(m.director),{'agnesvarda':'Agnès Varda','krzysztofkieslowski':'Krzysztof Kieślowski','hirokazukoreeda':'Hirokazu Kore-eda','dapennebaker':'D. A. Pennebaker','georgidaneliya':'Georgiy Daneliya','eldarriazanov':'Eldar Ryazanov','mikhailkalatozov':'Mikhail Kalatozov'});}
export function actorNames(movie){
 const value=movie.cast_text;
 if(!value||/^(unknown|various)$/i.test(value.trim()))return [];
 return [...new Set(value.split(/,\s+(?!(?:Jr\.|Sr\.)(?:$|,))|;\s*|\n+/u).map(n=>n.trim().replace(/\s+/g,' ')).filter(Boolean))];
}
export function actorIndex(movies){return peopleIndex(movies,actorNames);}
export function displayActors(movie,index){return [...new Set(actorNames(movie).map(name=>index.get(directorKey(name))??name))];}
export function matchesActor(movie,query,index){
 const names=displayActors(movie,index),key=directorKey(query);
 if(index.has(key))return names.some(name=>directorKey(name)===key);
 return names.some(name=>searchText(name).includes(searchText(query))||directorKey(name).includes(key));
}

export function providerIds(value){return [...new Set(String(value||'').split(',').filter(Boolean))];}
// The provider catalogues that came from TMDB's US data. Abroad, each is matched against that country's own
// services instead; Hulu does not exist outside the US.
export const usTmdbProviders={prime_video:/^Amazon(?: Prime)? Video/i,netflix:/^Netflix/i,hbo_max:/^(?:HBO )?Max\b/i,hulu:/^Hulu/i,tubi:/^Tubi/i,kanopy:/^Kanopy/i};
export function matchesProviders(movie,value,region=''){const ids=providerIds(value);if(!ids.length)return true;
 return ids.some(id=>region&&usTmdbProviders[id]?(movie.regional?.[region]?.services||[]).some(name=>usTmdbProviders[id].test(name)):movie.providers?.some(p=>p.id===id));}

export function ratingLabel(rating){
 if(rating?.source!=='tmdb'||!Number.isSafeInteger(rating.votes)||rating.votes<0)return 'Rating unavailable';
 if(rating.score===null&&rating.votes===0)return 'TMDB: Not rated yet';
 if(!Number.isFinite(rating.score)||rating.score<0||rating.score>10||rating.votes===0)return 'Rating unavailable';
 return `TMDB ${rating.score.toFixed(1)}/10 · ${rating.votes.toLocaleString('en-US')} ${rating.votes===1?'vote':'votes'}`;
}
