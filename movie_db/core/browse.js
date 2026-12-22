import {directorSuggestions,directorMovieIds,correctedDirectorMovieIds,russianDirectorMovieIds} from './directors.js';
import {createActorSearch} from './actor-search.js';
import {literaryMovieIds} from './literary-authors.js';
import {ratingsForWork} from './ratings.js';
import {readSynologyFiles,synologyProvider,publicDomainProvider} from './synology.js';
import {createTitleGroupCache,uniqueWorks,canonicalPresentation} from './title-groups.js';
import {filterMovies} from '../isearch/core.js';
import {readAnthologies,withAnthologyGenre} from './anthologies.js';
import {readFilmSeries,seriesMenu,seriesRows,seriesSearchRows} from './film-series.js';
import {readRegionalAccessTypes,normalizeRegion} from './regional-access.js';
import {usTmdbProviders,searchText,movieGenres,movieSpokenLanguages,directorIndex,actorIndex,directorNames,directorKey,compareMovies,countryName,productionCountries,displayDirectors,providerIds} from '../public/catalogue.js';
import {styles,styleDirectors,styleWorkEligible} from '../public/styles.js';
const styleKeys=new Set(styles.flatMap(styleDirectors).map(directorKey));
// The panel shows only its own directors. Sending everyone's count made each page over 1 MB.
const keysByStyle=new Map(styles.map(style=>[style.id,new Set(styleDirectors(style).map(directorKey))]));
// General members never see the home library, so it does not exist as a provider for them either.
const publicProviders=providers=>providers.filter(provider=>provider.id!==synologyProvider.id);
const withoutHomeLibrary=params=>{
 if(!providerIds(params.get('provider')).includes(synologyProvider.id))return params;
 const next=new URLSearchParams(params),ids=providerIds(params.get('provider')).filter(id=>id!==synologyProvider.id);
 next.set('provider',ids.join(',')||'none');return next;
};
const filterKeys=['style','styleDirectors','search','exactTitle','director','actor','author','list','provider','type','genre','country','language','year','excludeDocumentaries','access','length','region','series'];
const readFilters=params=>{const filters=Object.fromEntries(filterKeys.map(k=>[k,params.get(k)||'']));filters.region=normalizeRegion(filters.region);return filters;};
// Abroad, a card names the services included or free in that country instead of the US catalogues.
function regionalProviders(providers,movies,region){
 // JustWatch's own channels are left off the card; the details list every option.
 const kept=providers.filter(p=>!usTmdbProviders[p.id]),found=movies.map(m=>m.regional?.[region]).filter(Boolean);
 const services=[...new Set(found.flatMap(r=>r.services))].filter(name=>!/^JustWatch\b/i.test(name)).slice(0,3);
 if(!services.length&&found.some(r=>r.types.has('rent')||r.types.has('buy')))services.push('Rent or buy');
 return [...kept,...services.map(name=>({id:'regional',name}))];
}
function directorCounts(movies,workId,allowed){
 const works=new Map();
 for(const movie of movies)for(const key of directorNames(movie.director).map(directorKey)){
  if(allowed&&!allowed.has(key))continue;
  if(!works.has(key))works.set(key,new Set());
  works.get(key).add(workId(movie.id));
 }
 return Object.fromEntries([...works].map(([key,ids])=>[key,ids.size]));
}
function optionSets(movies){
 const genreSet=new Set(),countrySet=new Set(),languageSet=new Set(),yearSet=new Set();
 for(const movie of movies){movieGenres(movie).forEach(g=>genreSet.add(g));productionCountries(movie.country).forEach(country=>countrySet.add(country));movieSpokenLanguages(movie).forEach(language=>languageSet.add(language));if(movie.year)yearSet.add(movie.year);}
 return {genres:[...genreSet].sort((a,b)=>a.localeCompare(b)),countries:[...countrySet].sort(),languages:[...languageSet].sort((a,b)=>a.localeCompare(b)),years:[...yearSet].sort((a,b)=>b-a)};
}
export function createBrowserCatalogue(db,{actorCachePath}={}){
 const workGroups=createTitleGroupCache(db);
 let version=null,snapshot=null,queries=new Map();
 function load(){
  const current=db.prepare('PRAGMA data_version').get().data_version;if(snapshot&&current===version)return snapshot;
  const movies=db.prepare('SELECT id,title,year,director,director_scope,country,cast_text,genres_json,spoken_languages_json,content_type,season_count,poster_url,runtime_minutes,duration_seconds FROM movies ORDER BY title COLLATE NOCASE,id').all(),byId=new Map(movies.map(m=>[m.id,m]));
  const groups=workGroups();
  for(const id of readAnthologies(db).keys()){const movie=byId.get(id);if(movie)withAnthologyGenre(movie);}
  const languagesByWork=new Map();for(const movie of movies){const id=groups.workId(movie.id);if(!languagesByWork.has(id))languagesByWork.set(id,new Set());for(const language of movieSpokenLanguages(movie))languagesByWork.get(id).add(language);}
  for(const movie of movies){
   const workId=groups.workId(movie.id);
   movie.spoken_languages=[...languagesByWork.get(workId)];
   if(workId!==movie.id)movie.workId=workId;
  }
  const providers=db.prepare('SELECT * FROM providers ORDER BY name').all();
  const localFiles=readSynologyFiles(db),homeProvider={id:synologyProvider.id,name:synologyProvider.name};
  if(localFiles.length)providers.push(synologyProvider);
  for(const file of localFiles){const movie=byId.get(file.movieId);if(movie)(movie.providers??=[]).push(homeProvider);}
  const publicFiles=localFiles.filter(file=>file.publicDomain&&byId.has(file.movieId)),publicProvider={id:publicDomainProvider.id,name:publicDomainProvider.name};
  if(publicFiles.length)providers.push(publicDomainProvider);
  for(const id of new Set(publicFiles.map(file=>file.movieId))){const movie=byId.get(id);movie.public_domain=true;movie.providers.push(publicProvider);(movie.access_options??=[]).push({accessType:'free'});}
  for(const row of db.prepare('SELECT p.movie_id,p.checked_at,s.id,s.name FROM provider_movies p JOIN providers s ON s.id=p.provider_id').all()){const movie=byId.get(row.movie_id);if(!movie)continue;(movie.providers??=[]).push({id:row.id,name:row.name});if(!movie.checked_at||row.checked_at>movie.checked_at)movie.checked_at=row.checked_at;}
  let accessSql='SELECT DISTINCT p.movie_id,a.access_type FROM availability a JOIN provider_movies p ON p.id=a.provider_movie_id';
  if(db.prepare("SELECT name FROM sqlite_master WHERE name='provider_access_options'").get())accessSql+=' UNION SELECT DISTINCT p.movie_id,a.access_type FROM provider_access_options a JOIN provider_movies p ON p.id=a.listing_id';
  for(const row of db.prepare(accessSql).all()){const movie=byId.get(row.movie_id);if(movie)(movie.access_options??=[]).push({accessType:row.access_type});}
  for(const [id,regional] of readRegionalAccessTypes(db)){const movie=byId.get(id);if(movie)movie.regional=regional;}
  const styleTotals=directorCounts(movies,groups.workId,styleKeys);
  const listedWorks=new Set([...db.prepare('SELECT DISTINCT movie_id FROM provider_movies').all().map(row=>row.movie_id),...publicFiles.map(file=>file.movieId)].map(groups.workId));
  const publicMovies=movies.filter(movie=>listedWorks.has(groups.workId(movie.id)));
  const series=readFilmSeries(db).filter(row=>byId.has(row.movieId));
  let directors,actors;
  const indexes={get directors(){return directors??=directorIndex(movies);},get actors(){return actors??=actorIndex(movies);}};
  snapshot={movies,byId,groups,indexes,actorSearch:createActorSearch(movies,{cachePath:actorCachePath}),providers,series,meta:{total:groups.total,providers,...optionSets(movies),styleTotals,...(series.length?{filmSeries:seriesMenu(series)}:{})}};
  snapshot.listed=id=>listedWorks.has(groups.workId(id));snapshot.publicMovies=publicMovies;
  let publicMeta;
  snapshot.publicMeta=()=>publicMeta??={...snapshot.meta,filmSeries:undefined,total:listedWorks.size,providers:publicProviders(providers),...optionSets(publicMovies),styleTotals:directorCounts(publicMovies,groups.workId,styleKeys)};
  version=current;queries.clear();return snapshot;
 }
 // homeLibrary is false for general members: films found only in the home library are left out.
 function eligible(params,saved=new Set(),{homeLibrary=true}={}){
  if(!homeLibrary)params=withoutHomeLibrary(params);
  const state=load(),filters=readFilters(params);
  let candidates=homeLibrary?state.movies:state.publicMovies;
  if(params.has('ids')){const ids=new Set(params.get('ids').split(',').filter(Boolean).map(Number));candidates=candidates.filter(m=>ids.has(m.id));}
  const worksOf=rows=>new Set(rows.map(row=>state.groups.workId(row.movieId)));
  if(filters.series){const works=worksOf(homeLibrary?seriesRows(state.series,filters.series):[]);candidates=candidates.filter(m=>works.has(state.groups.workId(m.id)));}
  if(filters.author){const ids=literaryMovieIds(db,filters.author),works=new Set([...ids].map(state.groups.workId));candidates=candidates.filter(m=>works.has(state.groups.workId(m.id)));}
  const russian=filters.director?russianDirectorMovieIds(db,filters.director):new Set();
  if(russian.size){for(const m of filterMovies(candidates,{director:filters.director},saved,state.indexes))russian.add(m.id);candidates=candidates.filter(m=>russian.has(m.id));filters.director='';}
  if(filters.director){const ids=directorMovieIds(db,filters.director)??correctedDirectorMovieIds(db,filters.director);if(ids){candidates=params.has('ids')?candidates.filter(m=>ids.has(m.id)):[...ids].map(id=>state.byId.get(id)).filter(movie=>movie&&(homeLibrary||state.listed(movie.id)));filters.director='';}}
  if(filters.actor){const ids=state.actorSearch.movieIds(filters.actor);candidates=candidates.filter(m=>ids.has(m.id));filters.actor='';}
  if(filters.list)saved=new Set([...saved].flatMap(state.groups.members));
  const found=filterMovies(candidates,filters,saved,state.indexes);
  // Films whose series, not title, carries the searched words. General members are not told about the discs.
  const named=homeLibrary&&filters.search?worksOf(seriesSearchRows(state.series,filters.search,!!filters.exactTitle)):new Set();
  if(!named.size)return found;
  const seen=new Set(found);
  return [...found,...filterMovies(candidates.filter(m=>!seen.has(m)&&named.has(state.groups.workId(m.id))),{...filters,search:''},saved,state.indexes)];
 }
 return {invalidate(){snapshot=null;queries.clear();},invalidateQueries(){queries.clear();},meta({homeLibrary=true}={}){return homeLibrary?load().meta:load().publicMeta();},eligible,groups:workGroups,
  // Cheap check for one film; it does not need the full catalogue.
  listed(id){const members=workGroups().members(id);return !!db.prepare('SELECT 1 FROM provider_movies WHERE movie_id IN (SELECT value FROM json_each(?)) LIMIT 1').get(JSON.stringify(members))||readSynologyFiles(db,members).some(file=>file.publicDomain);},
  browse(params,saved=new Set(),{preserveIdsOrder=true,homeLibrary=true}={}){
   if(!homeLibrary)params=withoutHomeLibrary(params);
   const state=load(),filters=readFilters(params),sort=params.get('sort')||'title';
   const plotFirst=params.has('ids')?params.get('plotFirst'):null;
   const key=JSON.stringify([filters,sort,params.get('ids'),plotFirst,preserveIdsOrder,homeLibrary,filters.list?[...saved].sort((a,b)=>a-b):null]);let result=queries.get(key);
   if(!result){const baseParams=new URLSearchParams(params);baseParams.delete('style');baseParams.delete('styleDirectors');const base=eligible(baseParams,saved,{homeLibrary}).filter(m=>styleWorkEligible(m,filters.style));
    const counts=filters.style?directorCounts(base,state.groups.workId,keysByStyle.get(filters.style)??styleKeys):{};
    let rows=filters.style?filterMovies(base,{style:filters.style,styleDirectors:filters.styleDirectors},saved,state.indexes):base;
    if(preserveIdsOrder&&params.has('ids')&&sort==='title'){const positions=new Map(params.get('ids').split(',').map((id,index)=>[Number(id),index]));rows.sort((a,b)=>positions.get(a.id)-positions.get(b.id));}else rows.sort((a,b)=>compareMovies(a,b,sort)||a.id-b.id);
    const listed=!homeLibrary?[]:filters.series?seriesRows(state.series,filters.series):filters.search?seriesSearchRows(state.series,filters.search,!!filters.exactTitle):[];
    const inSeries=new Set(listed.map(row=>state.groups.workId(row.movieId)));
    if(listed.length&&sort==='title'&&rows.every(row=>inSeries.has(state.groups.workId(row.id)))){
     // One volume after another, in disc order, when every result belongs to the series.
     const positions=new Map(listed.map((row,index)=>[state.groups.workId(row.movieId),index]));
     rows.sort((a,b)=>positions.get(state.groups.workId(a.id))-positions.get(state.groups.workId(b.id)));
    }
    if(plotFirst){
     const positions=new Map(plotFirst.split(',').map((id,index)=>[Number(id),index]));
     rows.sort((a,b)=>(positions.get(a.id)??positions.size)-(positions.get(b.id)??positions.size));
    }
    result={rows:uniqueWorks(rows,state.groups.workId),counts};if(queries.size>=12)queries.delete(queries.keys().next().value);queries.set(key,result);
   }
   const offset=Math.max(0,Number(params.get('offset'))||0),limit=Math.min(96,Math.max(1,Number(params.get('limit'))||48));
   const movies=result.rows.slice(offset,offset+limit).map(row=>{
    const {cast_text,regional,...card}=canonicalPresentation(row,state.byId.get(state.groups.workId(row.id)));
    const providers=new Map(state.groups.members(row.id).flatMap(id=>state.byId.get(id).providers??[]).map(p=>[p.id,p]));
    const shown=homeLibrary?[...providers.values()]:publicProviders([...providers.values()]);
    const members=new Set(state.groups.members(row.id)),filmSeries=homeLibrary?state.series.filter(item=>members.has(item.movieId)).map(({series,label,volume,title})=>({series,label,volume,title})):[];
    return {...card,...(filmSeries.length?{filmSeries}:{}),providers:filters.region?regionalProviders(shown,state.groups.members(row.id).map(id=>state.byId.get(id)),filters.region):shown,director_names:displayDirectors(row,state.indexes.directors),ratings:ratingsForWork(db,state.groups.members(row.id))};
   });
   return {movies,total:result.rows.length,catalogueTotal:homeLibrary?state.groups.total:state.publicMeta().total,offset,limit,styleCounts:result.counts};
  },people(kind,query,{homeLibrary=true}={}){const q=searchText(query).trim();if(!q)return [];
   if(kind!=='actor'&&kind!=='director')throw new Error('Invalid people kind');
   const state=homeLibrary?null:load();
   // A name that appears only in home-library films would lead a general member to an empty page.
   const reachable=(names,idsOf)=>homeLibrary?names:names.filter(name=>[...(idsOf(name)??[])].some(state.listed));
   if(kind==='director')return reachable(directorSuggestions(db,q),name=>directorMovieIds(db,name));
   return reachable(load().actorSearch.hints(q),name=>state.actorSearch.movieIds(name));
  }
 };
}
