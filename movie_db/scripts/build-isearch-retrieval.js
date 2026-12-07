import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRetrieval} from '../isearch/retrieval.js';
import {MODEL_KEY} from '../isearch/core.js';
export function prepareRetrieval(path) {
 const db=new DatabaseSync(path,{readOnly:true});
 let cache;
 try{
  db.exec('BEGIN');const metadata=Object.fromEntries(db.prepare('SELECT * FROM metadata').all().map(row=>[row.key,row.value]));
  if(metadata.ready!=='true'||metadata.model!==MODEL_KEY)throw new Error('Build the semantic index first');
  cache=createRetrieval(path+'.candidates.sqlite');
  console.log('Building compact vectors and full-text candidate index.');
  const start=performance.now(),changed=cache.sync(db,metadata);cache.warmPlots(db);db.exec('COMMIT');cache.warm();
  return {ready:true,changed,seconds:Math.round((performance.now()-start)/1000)};
 }finally{db.close();cache?.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 console.log(JSON.stringify(prepareRetrieval(resolve(process.argv[2]??'data/isearch.sqlite'))));
}
