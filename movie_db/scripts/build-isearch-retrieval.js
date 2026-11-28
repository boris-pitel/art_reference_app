import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {createRetrieval} from '../isearch/retrieval.js';
import {MODEL_KEY} from '../isearch/core.js';
const path=resolve('data/isearch.sqlite'),db=new DatabaseSync(path,{readOnly:true}),cache=createRetrieval(path+'.candidates.sqlite');
try{
 db.exec('BEGIN');const metadata=Object.fromEntries(db.prepare('SELECT * FROM metadata').all().map(row=>[row.key,row.value]));
 if(metadata.ready!=='true'||metadata.model!==MODEL_KEY)throw new Error('Build the semantic index first');
 console.log('Building compact vectors and full-text candidate index.');
 const start=performance.now(),changed=cache.sync(db,metadata);cache.warmPlots(db);db.exec('COMMIT');cache.warm();console.log(JSON.stringify({ready:true,changed,seconds:Math.round((performance.now()-start)/1000)}));
}finally{db.close();cache.close();}
