import {DatabaseSync,backup} from 'node:sqlite';
import {readFile,writeFile,mkdir,unlink,readdir,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createOpenSubtitlesClient,rankSubtitles} from './opensubtitles-client.js';
import {parseSubtitles,subtitleMeetsCoverage} from './parse.js';
import {matchSubtitleMovies,saveSubtitleTrack} from './store.js';
import {embed} from '../isearch/model.js';
import {styles,styleMatcher} from '../public/styles.js';

const root=fileURLToPath(new URL('..',import.meta.url)),folder=resolve(root,'data/subtitles/opensubtitles');
const styleOnly=process.argv.includes('--styles'),expansion=styleOnly||process.argv.includes('--expand');
const limit=styleOnly?null:Number(process.argv[2]||20);
if(!styleOnly&&(!Number.isSafeInteger(limit)||limit<1||limit>(expansion?500:20)))throw new Error('Use 1–20 films for a trial, or up to 500 total with --expand');
const credentials=JSON.parse(await readFile(resolve(root,'data/subtitles/opensubtitles.credentials.json'),'utf8'));
const client=createOpenSubtitlesClient(credentials);await mkdir(folder,{recursive:true});
const catalogue=new DatabaseSync(resolve(root,'data/movies.sqlite'),{readOnly:true});
const index=new DatabaseSync(resolve(root,'data/isearch.sqlite'));index.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
const summaryPath=resolve(folder,styleOnly?'style-summary.json':expansion?'expansion-summary.json':'import-summary.json');
const summary={startedAt:new Date().toISOString(),requested:limit,films:[],skipped:[]};
const report=async()=>{
  const temp=`${summaryPath}.${process.pid}.tmp`;
  await writeFile(temp,JSON.stringify(summary,null,2));
  await rename(temp,summaryPath);
};
async function loadSubtitle(fileId){
  const path=resolve(folder,`${fileId}.srt`);
  try{return {raw:await readFile(path,'utf8')};}catch(error){if(error.code!=='ENOENT')throw error;}
  // Reuse the first manually verified quota request rather than consuming it twice.
  const previousPath=resolve(folder,'4440067-download.json');
  let previous;
  if(fileId===4440067){try{previous=JSON.parse(await readFile(previousPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}}
  const {text:raw,quota}=previous
    ?{text:await client.downloadLink(previous.link),quota:{remaining:previous.remaining,requests:previous.requests,resetTime:previous.reset_time_utc}}
    :await client.download(fileId);
  const temp=`${path}.${process.pid}.tmp`;
  await writeFile(temp,raw,'utf8');
  await rename(temp,path);
  if(previous)await unlink(previousPath);
  return {raw,quota};
}
async function* subtitleCandidates(film){
  for(let page=1;;page++){
    const search=await client.search(film,{page});
    yield* rankSubtitles(search.data,film);
    if(styleOnly&&Number.isInteger(film.tmdbReleaseYear)&&film.tmdbReleaseYear!==film.year){
      yield* rankSubtitles(search.data,{...film,year:film.tmdbReleaseYear});
    }
    if(!styleOnly||page>=Number(search.total_pages||1)||!search.data?.length)return;
  }
}
try{
  if(expansion){
    try{
      const previous=JSON.parse(await readFile(summaryPath,'utf8'));
      summary.films=previous.films;
      summary.skipped=previous.skipped;
    }catch(error){if(error.code!=='ENOENT')throw error;}
  }
  const backupPrefix=styleOnly?'before-opensubtitles-styles-':expansion?'before-opensubtitles-expansion-':'before-opensubtitles-';
  const backupPattern=new RegExp(`^${backupPrefix}\\d+\\.sqlite$`);
  const previousBackup=(await readdir(resolve(root,'data/backups'))).filter(name=>backupPattern.test(name)).sort()[0];
  const backupPath=resolve(root,'data/backups',previousBackup||`${backupPrefix}${Date.now()}.sqlite`);
  if(!previousBackup)await backup(index,backupPath);console.log('Pre-import search index backup available.');
  const savedFilm=`EXISTS(SELECT 1 FROM user_watchlist w WHERE w.movie_id=m.id AND w.user_id='borispitel1@gmail.com')`;
  const selection=expansion?`(m.runtime_minutes>=60 OR ${savedFilm})`:`(m.id IN (2063,18259) OR ${savedFilm} OR
    m.title IN ('Casablanca','The Third Man','Rear Window','Vertigo','Citizen Kane','The Apartment','Some Like It Hot','The Godfather'))`;
  const providerOrder=expansion?`(SELECT count(DISTINCT provider_id) FROM provider_movies WHERE movie_id=m.id) DESC,` : '';
  const styleMatch='matches_import_style(m.director,m.year,m.director_scope)';
  const styleOrder=expansion&&!styleOnly?`${styleMatch} DESC,`:'';
  if(expansion){
    const matchers=styles.map(style=>styleMatcher(style.id));
    catalogue.function('matches_import_style',{deterministic:true},(director,year,director_scope)=>
      Number(matchers.some(matches=>matches({director,year,director_scope}))));
  }
  const rows=catalogue.prepare(`SELECT m.id,m.title,m.year,m.duration_seconds,m.runtime_minutes,x.external_id AS tmdbId,
    CASE WHEN json_valid(x.evidence_json) THEN
      CASE WHEN json_extract(x.evidence_json,'$.catalogYear')=m.year THEN json_extract(x.evidence_json,'$.tmdbReleaseYear') END
    END AS tmdbReleaseYear
    FROM movies m
    JOIN movie_external_ids x ON x.movie_id=m.id AND x.source='tmdb'
    WHERE m.content_type='film' AND m.year BETWEEN 1888 AND 2026 AND x.external_id LIKE 'movie:%' AND ${styleOnly?styleMatch:selection}
    ORDER BY ${styleOrder} CASE WHEN m.id IN (2063,18259) THEN 0 WHEN ${savedFilm} THEN 1 ELSE 2 END,${providerOrder} m.title,m.id`).all();
  const covered=new Set();
  if(expansion){
    const filmId=catalogue.prepare("SELECT external_id FROM movie_external_ids WHERE source='tmdb' AND movie_id=?");
    for(const row of index.prepare("SELECT DISTINCT movie_id FROM subtitle_tracks WHERE source_key LIKE 'opensubtitles:%'").iterate()){
      const match=filmId.get(row.movie_id);
      if(match)covered.add(match.external_id);
    }
    summary.coveredFilms=covered.size;
    await report();
    console.log(JSON.stringify({coveredFilms:covered.size,target:limit}));
  }
  const seen=new Set(expansion?summary.skipped.map(film=>film.tmdbId):[]);
  if(styleOnly){
    const pendingFilms=new Set(rows.filter(film=>!covered.has(film.tmdbId)&&!seen.has(film.tmdbId)).map(film=>film.tmdbId)).size;
    console.log(JSON.stringify({pendingStyleFilms:pendingFilms,alreadyImported:summary.films.length}));
  }
  for(const film of rows){
    if(limit!==null&&(expansion?covered.size:summary.films.length)>=limit)break;
    if(expansion&&client.remaining===0){summary.stopReason='Download quota exhausted';break;}
    if(covered.has(film.tmdbId)||seen.has(film.tmdbId))continue;seen.add(film.tmdbId);
    const matches=matchSubtitleMovies(catalogue,film);
    const durationSeconds=styleOnly?(film.duration_seconds||film.runtime_minutes*60):undefined;
    const attemptedFiles=new Set();
    let chosen,cues,quota,lastRejected;
    for await(const candidate of subtitleCandidates(film)){
      const fileId=candidate.attributes.files[0].file_id;
      if(attemptedFiles.has(fileId))continue;
      attemptedFiles.add(fileId);
      let download;
      try{download=await loadSubtitle(fileId);}catch(error){
        if(!expansion||error.code!=='SUBTITLE_FILE_UNAVAILABLE')throw error;
        console.log(JSON.stringify({unavailable:film.title,fileId,reason:error.message}));
        continue;
      }
      quota=download.quota;
      if(quota){
        summary.quota=quota;
        if(expansion)console.log(JSON.stringify({downloaded:film.title,remaining:quota.remaining,resetTime:quota.resetTime}));
      }
      try{
        cues=parseSubtitles(download.raw);
        if(!subtitleMeetsCoverage(cues,durationSeconds))throw new Error('Subtitle appears incomplete');
      }catch(error){
        if(!expansion)throw error;
        lastRejected={fileId,reason:error.message};
        if(styleOnly)continue;
        break;
      }
      chosen=candidate;
      break;
    }
    if(!chosen){
      const reason=attemptedFiles.size?'Matching subtitle files are unavailable':'No full English non-machine subtitle with matching verified ID and year';
      summary.skipped.push({title:film.title,year:film.year,tmdbId:film.tmdbId,reason,...lastRejected});await report();continue;
    }
    const a=chosen.attributes,fileId=a.files[0].file_id;
    const track={key:`opensubtitles:${chosen.id}:${fileId}`,language:'en',quality:'human',sourceUrl:a.url,
      termsUrl:'https://opensubtitles.tawk.help/article/terms-of-service'};
    const saved=await saveSubtitleTrack(index,matches,track,cues,texts=>embed(texts),{replaceAutomatic:true});
    const entry={title:film.title,year:film.year,tmdbId:film.tmdbId,subtitleId:chosen.id,fileId,release:a.release,fromTrusted:a.from_trusted,sourceUrl:a.url,cues:cues.length,...saved,...(quota?{quota}:{})};
    if(expansion){covered.add(film.tmdbId);summary.coveredFilms=covered.size;}
    summary.films.push(entry);await report();console.log(JSON.stringify({...entry,coveredFilms:summary.coveredFilms}));
  }
  summary.finishedAt=new Date().toISOString();await report();console.log(JSON.stringify({finished:true,films:summary.films.length,coveredFilms:summary.coveredFilms,skipped:summary.skipped.length,stopReason:summary.stopReason}));
}catch(error){
  if(expansion&&[406,429].includes(error.status)){
    summary.stopReason=error.message;summary.finishedAt=new Date().toISOString();await report();console.log(JSON.stringify({coveredFilms:summary.coveredFilms,stopReason:summary.stopReason}));
  }else{summary.error=error.message;await report();throw error;}
}
finally{index.close();catalogue.close();}
