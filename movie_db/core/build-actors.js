import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {createActorSearch} from './actor-search.js';
const db=new DatabaseSync(new URL('../data/movies.sqlite',import.meta.url),{readOnly:true});try{const rows=db.prepare('SELECT id,cast_text FROM movies ORDER BY id').all();console.log(createActorSearch(rows,{cachePath:fileURLToPath(new URL('../data/actor-search.json',import.meta.url))}).warm());}finally{db.close();}
