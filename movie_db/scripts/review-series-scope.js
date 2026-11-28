import {openDatabase} from '../core/database.js';
import {directorNames} from '../public/catalogue.js';
import {writeFileSync} from 'node:fs';
const db=openDatabase(new URL('../data/movies.sqlite',import.meta.url));
try{
 const savedBefore=db.prepare('SELECT * FROM watchlist ORDER BY movie_id').all();
 db.exec('BEGIN IMMEDIATE');try{
 const scope=db.prepare("UPDATE movies SET director_scope='series_episodes' WHERE content_type='series' AND EXISTS(SELECT 1 FROM provider_movies p WHERE p.movie_id=movies.id AND p.provider_id='prime_video' AND p.provider_movie_id LIKE 'tv:%')").run();
 db.exec("UPDATE provider_movies SET details_status='tmdb_justwatch_us_series_scope_unverified' WHERE provider_id='prime_video' AND provider_movie_id LIKE 'tv:%'");
 db.exec("UPDATE movies SET title='Tatort (Scene of the Crime)' WHERE title='Scene of the Crime' AND year=1970 AND EXISTS(SELECT 1 FROM provider_movies p WHERE p.movie_id=movies.id AND p.provider_id='prime_video' AND p.provider_movie_id='tv:3034')");
 db.exec('COMMIT');console.log(JSON.stringify({seriesMarked:scope.changes}));
 }catch(e){db.exec('ROLLBACK');throw e;}
 const flagged=db.prepare("SELECT id,title,year,director,director_scope FROM movies WHERE content_type='series'").all().map(({director,...r})=>({...r,directorCount:directorNames(director).length})).filter(r=>r.directorCount>=20);
 const report={checkedAt:new Date().toISOString(),purpose:'Review aggregate director credits; a large count is not proof of an incorrect credit.',threshold:20,flagged:flagged.length,records:flagged,tatort:{source:'https://www.themoviedb.org/tv/3034-tatort',scope:'Complete Tatort series, not the specific Prime Tatort: Falke collection',providerEvidence:'User-supplied Prime screenshot identifies Tatort: Falke, 2017, 2 seasons and Neleesha Barthel. This does not verify episode coverage or justify assigning one director to the entire Falke subseries.',separateListing:'https://watch.mhzchoice.com/tatort-falke'}};
 writeFileSync(new URL('../data/series-credit-audit.json',import.meta.url),JSON.stringify(report,null,2));
 if(JSON.stringify(savedBefore)!==JSON.stringify(db.prepare('SELECT * FROM watchlist ORDER BY movie_id').all()))throw new Error('Watchlist changed');
 console.log(JSON.stringify({flagged:flagged.length,tatort:flagged.find(r=>r.title==='Tatort (Scene of the Crime)')}));
}finally{db.close();}
