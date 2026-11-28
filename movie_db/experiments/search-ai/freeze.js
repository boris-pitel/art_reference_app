// Local-only SQLite snapshots. No catalogue or index database is uploaded.
import {DatabaseSync,backup} from 'node:sqlite';
import {mkdir,rename,writeFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRetrieval} from '../../isearch/retrieval.js';
const root=resolve(process.env.FRAME_TRIAL_DIR||'data/ai-search-trial-v4-frozen');
await mkdir(root,{recursive:true});
for(const name of ['isearch.sqlite','isearch.sqlite.candidates.sqlite']){
 const target=resolve(root,name);let exists=false;try{exists=(await stat(target)).size>0;}catch(error){if(error.code!=='ENOENT')throw error;}
 if(exists){console.log('Existing snapshot: '+name);continue;}
 const source=new DatabaseSync(resolve('data',name),{readOnly:true});
 try{
  // Pin a WAL read snapshot: otherwise each importer commit can restart a
  // multi-gigabyte online backup before it has finished copying.
  source.exec('BEGIN');source.prepare('SELECT count(*) n FROM sqlite_master').get();
  console.log('Copying consistent local snapshot: '+name);
  await backup(source,target+'.tmp',{rate:2000});source.exec('COMMIT');await rename(target+'.tmp',target);
 }finally{source.close();}
}
const catalogue=new DatabaseSync(resolve(root,'movies.sqlite'));
try{
 catalogue.prepare('ATTACH DATABASE ? AS live').run(resolve('data/movies.sqlite'));
 catalogue.exec('BEGIN');
 for(const table of ['movies','movie_plots','movie_external_ids'])catalogue.exec(`CREATE TABLE IF NOT EXISTS ${table} AS SELECT * FROM live.${table}`);
 catalogue.exec('CREATE INDEX IF NOT EXISTS trial_movie_id ON movies(id);CREATE INDEX IF NOT EXISTS trial_plot_movie ON movie_plots(movie_id);CREATE INDEX IF NOT EXISTS trial_identity_movie ON movie_external_ids(movie_id,source);COMMIT;DETACH DATABASE live');
}finally{catalogue.close();}
const index=new DatabaseSync(resolve(root,'isearch.sqlite'),{readOnly:true}),retrieval=createRetrieval(resolve(root,'isearch.sqlite.candidates.sqlite'));
try{
 const metadata=Object.fromEntries(index.prepare('SELECT key,value FROM metadata').all().map(row=>[row.key,row.value]));
 retrieval.sync(index,metadata);
 await writeFile(resolve(root,'frozen.json'),JSON.stringify({createdAt:new Date().toISOString(),snapshot:metadata,localOnly:true},null,2));
 console.log('Frozen retrieval cache synchronized.');
}finally{retrieval.close();index.close();}
