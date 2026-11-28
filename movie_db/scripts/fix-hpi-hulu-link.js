import {DatabaseSync,backup} from 'node:sqlite';
import {readFile,writeFile} from 'node:fs/promises';
const links=JSON.parse(await readFile('providers/hulu/reviewed-links.json','utf8')),entry=links['tv:112738'];
const db=new DatabaseSync('data/movies.sqlite');db.exec('PRAGMA busy_timeout=5000');
try{
 const listing=db.prepare("SELECT * FROM provider_movies WHERE provider_id='hulu' AND provider_movie_id='tv:112738'").get();if(!listing)throw Error('Expected HPI Hulu listing missing');
 const backupPath='data/backups/before-hpi-link-'+Date.now()+'.sqlite';await backup(db,backupPath);
 db.exec('BEGIN IMMEDIATE');try{
  db.prepare('UPDATE provider_movies SET watch_url=? WHERE id=?').run(entry.url,listing.id);
  db.prepare('UPDATE availability SET url=? WHERE provider_movie_id=?').run(entry.url,listing.id);
  db.prepare('UPDATE provider_access_options SET url=? WHERE listing_id=?').run(entry.url,listing.id);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 const result={listingId:listing.id,movieId:listing.movie_id,previousUrl:listing.watch_url,verifiedUrl:entry.url,evidence:entry.evidence,backupPath,updatedAt:new Date().toISOString()};await writeFile('output/hpi-hulu-link-fix.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{db.close();}
