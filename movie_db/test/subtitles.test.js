import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {parseSubtitles,subtitleChunks,subtitleMeetsCoverage} from '../subtitles/parse.js';
import {saveSubtitleTrack,readSubtitleDocuments,matchSubtitleMovies} from '../subtitles/store.js';
import {rank,MODEL_KEY} from '../isearch/core.js';

test('SRT and WebVTT retain cue timing, remove formatting and reject unusable input',()=>{
  const raw='\uFEFF1\r\n00:00:01,200 --> 00:00:03,400\r\n<i>Bring</i> the violin &amp; piano.\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nThe concert begins.';
  const cues=parseSubtitles(raw);assert.deepEqual(cues[0],{startMs:1200,endMs:3400,text:'Bring the violin & piano.'});assert.equal(cues.length,2);
  const vtt='WEBVTT\n\nNOTE ignore this\nextra\n\ncue-1\n00:01.200 --> 00:03.400 align:start\n<v Narrator>Bring the violin &amp; piano.</v>\n\nSTYLE\n::cue{color:red;}';
  assert.deepEqual(parseSubtitles(vtt),[cues[0]]);
  assert.deepEqual(parseSubtitles('00:00:21,36 --> 00:00:21,97\nA line.'),[{startMs:21360,endMs:21970,text:'A line.'}]);
  assert.deepEqual(parseSubtitles('00:00:21,36 --> 00:00:21,36\nAn instant.'),[{startMs:21360,endMs:21360,text:'An instant.'}]);
  assert.equal(parseSubtitles(raw+'\r\n\r\n'+raw.replace(/^\uFEFF/,''))[0].text,cues[0].text);
  assert.equal(parseSubtitles(raw+'\r\n\r\n'+raw.replace(/^\uFEFF/,'')).length,2);
  assert.throws(()=>parseSubtitles('A synopsis is not subtitles'),/No timed/);
  assert.throws(()=>parseSubtitles('00:00:05,000 --> 00:00:02,000\nWrong'),/ends before/);
  assert.throws(()=>parseSubtitles('00:65:00,000 --> 00:66:00,000\nWrong'),/timestamp/);
  assert.throws(()=>parseSubtitles('x'.repeat(2000001)),/2 MB/);
});

test('subtitle coverage can accept short films without accepting their opening fragments',()=>{
  const cues=Array.from({length:30},(_,i)=>({endMs:(i+1)*12000}));
  assert.equal(subtitleMeetsCoverage(cues,600),true);
  assert.equal(subtitleMeetsCoverage(cues.slice(0,12),600),false);
  assert.equal(subtitleMeetsCoverage(cues,5400),false);
  assert.equal(subtitleMeetsCoverage(cues),false);
});

test('overlapping chunks cover the whole film, including its final dialogue and very long cues',()=>{
  const cues=Array.from({length:300},(_,i)=>({startMs:i*1000,endMs:i*1000+900,text:`spoken${i}`}));
  const chunks=subtitleChunks(cues);assert.equal(chunks.length,4);assert.equal(chunks[0].startMs,0);assert.equal(chunks.at(-1).endMs,299900);
  const all=new Set(chunks.flatMap(chunk=>chunk.text.split(' ')));assert.equal(all.size,300);assert.match(chunks[1].text,/spoken75/);
  const long=subtitleChunks([{startMs:0,endMs:1000,text:Array.from({length:1800},(_,i)=>'word'+i).join(' ')}]);assert.ok(long.length>16);assert.match(long.at(-1).text,/word1799/);
  const separated=subtitleChunks([{startMs:0,endMs:1000,text:'Opening dialogue.'},{startMs:900000,endMs:901000,text:'Later scene.'}]);assert.equal(separated.length,2);assert.equal(separated[0].endMs,1000);assert.equal(separated[1].startMs,900000);
});

test('subtitle imports preserve plot index, are idempotent and replace a track atomically',async()=>{
  const db=new DatabaseSync(':memory:');
  const movies=[{id:1,title:'Fixture',year:1940},{id:2,title:'Fixture',year:1940}];
  const track={key:'fixture:1',language:'en',quality:'automatic',sourceUrl:'https://example.com/film',licenseUrl:'https://creativecommons.org/publicdomain/mark/1.0/'};
  const cues=parseSubtitles('1\n00:00:01,000 --> 00:00:05,000\nBring the silver violin to the lighthouse.');
  try{
    db.exec("CREATE TABLE documents(movie_id INTEGER,text TEXT);INSERT INTO documents VALUES(1,'Original plot');CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT);INSERT INTO metadata VALUES('ready','true')");
    const embed=async texts=>texts.map(()=>Float32Array.from([0.7,0.7]));
    const first=await saveSubtitleTrack(db,movies,track,cues,embed);assert.equal(first.chunks,2);assert.equal(readSubtitleDocuments(db).length,2);
    const second=await saveSubtitleTrack(db,movies,track,cues,()=>{throw new Error('Should not re-embed');});assert.equal(second.unchanged,true);
    const embedded={key:'synology:11:3',language:'en',quality:'human',sourceUrl:'https://movies.painterreference.com/?movie=1'};
    await assert.rejects(saveSubtitleTrack(db,movies,embedded,cues,embed),/Invalid subtitle provenance/);
    await saveSubtitleTrack(db,[movies[0]],embedded,cues,embed);
    assert.equal(db.prepare("SELECT license_url FROM subtitle_tracks WHERE source_key='synology:11:3'").get().license_url,'');
    db.exec("DELETE FROM subtitle_tracks WHERE source_key='synology:11:3'; DELETE FROM subtitle_documents WHERE source_key='synology:11:3'");
    assert.equal(db.prepare('SELECT text FROM documents').get().text,'Original plot');assert.equal(db.prepare("SELECT value FROM metadata WHERE key='ready'").get().value,'true');
    const changed=[...cues,{startMs:6000,endMs:9000,text:'The final sentence.'}];
    await assert.rejects(saveSubtitleTrack(db,movies,track,changed,async()=>{throw new Error('Model failed');}),/Model failed/);
    assert.doesNotMatch(readSubtitleDocuments(db)[0].excerpt,/final sentence/);
    db.exec("CREATE TRIGGER fail_insert BEFORE INSERT ON subtitle_documents WHEN NEW.movie_id=2 BEGIN SELECT RAISE(ABORT,'write failed'); END");
    await assert.rejects(saveSubtitleTrack(db,movies,track,changed,embed),/write failed/);assert.doesNotMatch(readSubtitleDocuments(db)[0].excerpt,/final sentence/);
    db.exec('DROP TRIGGER fail_insert');
    await saveSubtitleTrack(db,movies,track,changed,embed);assert.match(readSubtitleDocuments(db)[0].excerpt,/final sentence/);assert.equal(readSubtitleDocuments(db).length,2);
    await saveSubtitleTrack(db,movies,{key:'human:1',language:'en',quality:'human',sourceUrl:'https://example.com/human',termsUrl:'https://example.com/terms'},changed,embed,{replaceAutomatic:true});
    assert.equal(db.prepare("SELECT count(*) n FROM subtitle_tracks WHERE quality='automatic'").get().n,0);assert.equal(readSubtitleDocuments(db).length,2);assert.ok(readSubtitleDocuments(db).every(doc=>doc.quality==='human'));
    db.prepare("UPDATE metadata SET value=? WHERE key='subtitleModel'").run('old-model');assert.deepEqual(readSubtitleDocuments(db),[]);
  }finally{db.close();}
});

test('subtitle matching requires verified identity, exact year and film type',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec("CREATE TABLE movies(id INTEGER,title TEXT,year INTEGER,content_type TEXT);CREATE TABLE movie_external_ids(movie_id INTEGER,source TEXT,external_id TEXT);INSERT INTO movies VALUES(1,'Fixture',1940,'film'),(2,'Fixture',1990,'film'),(3,'Fixture',1940,'series');INSERT INTO movie_external_ids VALUES(1,'tmdb','movie:10'),(2,'tmdb','movie:11'),(3,'tmdb','movie:10')");
    assert.deepEqual(matchSubtitleMovies(db,{title:'Fixture',year:1940,tmdbId:'movie:10'}).map(m=>m.id),[1]);
    assert.throws(()=>matchSubtitleMovies(db,{title:'Fixture',year:1990,tmdbId:'movie:10'}),/No verified/);
    assert.throws(()=>matchSubtitleMovies(db,{title:'Unknown',year:1940,tmdbId:'movie:10'}),/No verified/);
  }finally{db.close();}
});

test('dialogue phrases outrank plot similarity with sourced timing, while filters and weak topic thresholds hold',()=>{
  const movies=[{id:1,title:'A Film'},{id:2,title:'Other Film'}];
  const quote={movieId:1,source:'subtitle',quality:'automatic',language:'en',startMs:61000,endMs:90000,sourceUrl:'https://example.com/film',text:'Bring the silver violin to the lighthouse.',excerpt:'Bring the silver violin to the lighthouse.',vector:[0.2,0]};
  const plots=[{movieId:1,text:'A violinist.',excerpt:'A violinist.',vector:[0.9,0]},{movieId:2,text:'A lighthouse.',excerpt:'A lighthouse.',vector:[0.99,0]}];
  const result=rank('Bring the silver violin to the lighthouse',[1,0],[...plots,quote],movies);
  assert.equal(result.results[0].id,1);assert.equal(result.results[0].source,'subtitle');assert.ok(result.results[0].reasons.includes('Exact dialogue match'));
  assert.ok(result.results[0].reasons.some(reason=>reason.includes('automatic transcript')&&reason.includes('0:01:01')));
  assert.equal(result.results[0].sourceUrl,quote.sourceUrl);
  assert.equal(rank('Bring the silver violin to the lighthouse',[1,0],[quote],[movies[1]]).matched,0);
  assert.equal(rank('unrelated spaceship topic',[1,0],[quote],movies).matched,0);
  assert.equal(rank('violin',[1,0],[quote],movies).matched,0);
  const long={...quote,excerpt:'irrelevant '.repeat(40)+quote.excerpt+' ending '.repeat(50)};
  assert.match(rank('Bring the silver violin to the lighthouse',[1,0],[long],movies).results[0].excerpt,/Bring the silver violin/);
  assert.equal(MODEL_KEY.includes('MiniLM'),true);
});
