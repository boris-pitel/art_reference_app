import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {writeFile} from 'node:fs/promises';
import {backup} from 'node:sqlite';
import {openDatabase} from '../core/database.js';
import {normalizeMetadata} from '../core/metadata.js';

export async function repairMetadata(db,providerId){
 const rows=db.prepare('SELECT m.*,p.provider_movie_id,p.source_url FROM movies m JOIN provider_movies p ON p.movie_id=m.id WHERE p.provider_id=?').all(providerId);
 const changes=[];
 for(const row of rows){
  const normalized=normalizeMetadata({providerId,providerMovieId:row.provider_movie_id,title:row.title,year:row.year,director:row.director,sourceUrl:row.source_url});
  for(const change of normalized.rawSource?.metadataCorrections||[])changes.push({movieId:row.id,providerId,providerMovieId:row.provider_movie_id,...change});
 }
 return changes;
}
export function applyRepairs(db,changes){
 let updated=0;db.exec('BEGIN IMMEDIATE');
 try{
  db.exec(`CREATE TABLE IF NOT EXISTS metadata_corrections (
   movie_id INTEGER NOT NULL REFERENCES movies(id),field TEXT NOT NULL,old_value TEXT NOT NULL,new_value TEXT NOT NULL,
   source_url TEXT NOT NULL,reason TEXT NOT NULL,checked_at TEXT NOT NULL,PRIMARY KEY(movie_id,field,old_value,new_value))`);
  for(const change of changes){
   if(!['title','director'].includes(change.field))throw new Error('Unsupported repair field');
   const result=db.prepare(`UPDATE movies SET ${change.field}=? WHERE id=? AND ${change.field}=?`).run(change.to,change.movieId,change.from);
   if(!result.changes)continue;
   db.prepare('INSERT OR REPLACE INTO metadata_corrections VALUES (?,?,?,?,?,?,?)').run(change.movieId,change.field,change.from,change.to,change.sourceUrl,change.reason,new Date().toISOString());updated++;
  }
  db.exec('COMMIT');return updated;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const providerId=process.argv[2];if(!providerId)throw new Error('Usage: node enrichment/repair-metadata.js PROVIDER [--apply]');
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),path=resolve(root,'data/movies.sqlite'),db=openDatabase(path);
 try{
  const changes=await repairMetadata(db,providerId),apply=process.argv.includes('--apply');
  const backupPath=apply&&changes.length?`${path}.pre-metadata-repair-${Date.now()}.sqlite`:null;if(backupPath)await backup(db,backupPath);
  const updated=apply?applyRepairs(db,changes):0;
  const report={providerId,applied:apply,updated,backupPath,changes};
  await writeFile(resolve(root,'data',providerId+'_metadata_repairs.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
 }finally{db.close();}
}
