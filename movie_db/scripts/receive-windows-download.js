import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDatabase} from '../core/database.js';
import {importSynologyMetadata} from '../core/synology-import.js';
import {attachSynologyFile} from '../core/synology.js';
import {indexMovies} from '../isearch/update-movies.js';
process.chdir(fileURLToPath(new URL('..',import.meta.url)));
let input='',bytes=0;for await(const chunk of process.stdin){bytes+=chunk.length;if(bytes>2*1024*1024)throw Error('Publication too large');input+=chunk;}
const value=JSON.parse(input);
if(!/^[A-F0-9]{40}$/.test(value.hash)||!Number.isSafeInteger(value.windowsMovieId)||!value.metadata?.item||!value.relativePath)throw Error('Invalid completed-download publication');
const databasePath=resolve('data/movies.sqlite'),indexPath=resolve('data/isearch.sqlite'),db=openDatabase(databasePath);
try{
 db.exec('CREATE TABLE IF NOT EXISTS windows_download_publications(windows_movie_id INTEGER PRIMARY KEY,movie_id INTEGER NOT NULL REFERENCES movies(id),hash TEXT NOT NULL,updated_at TEXT NOT NULL)');
 const imported=importSynologyMetadata(db,value.metadata.expected,value.metadata.item,value.metadata.checkedAt);
 const existing=db.prepare('SELECT movie_id FROM synology_files WHERE relative_path=?').get(value.relativePath);
 if(existing&&existing.movie_id!==imported.movieId){
  const identity=db.prepare("SELECT 1 FROM movie_external_ids WHERE movie_id=? AND source='tmdb' AND external_id=?").get(existing.movie_id,'movie:'+value.metadata.item.id);
  if(!identity)throw Error('Published NAS path conflicts with another movie');imported.movieId=existing.movie_id;imported.created=false;
 }
 if(!existing)await attachSynologyFile(db,imported.movieId,value.relativePath,{root:process.env.FRAME_SYNOLOGY_ROOT||'/Volumes/family share/movies'});
 db.prepare('INSERT INTO windows_download_publications VALUES(?,?,?,?) ON CONFLICT(windows_movie_id) DO UPDATE SET movie_id=excluded.movie_id,hash=excluded.hash,updated_at=excluded.updated_at').run(value.windowsMovieId,imported.movieId,value.hash,new Date().toISOString());
 if(imported.created)await indexMovies({databasePath,indexPath,movieIds:[imported.movieId]});
 console.log(JSON.stringify({published:true,windowsMovieId:value.windowsMovieId,movieId:imported.movieId,created:imported.created}));
}finally{db.close();}
