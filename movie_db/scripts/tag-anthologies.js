// Tags anthology (omnibus) films in the catalogue. Usage: node scripts/tag-anthologies.js [database] [--offline]
// --offline skips Wikidata and keeps only TMDB keywords and Frame's own clues.
import {DatabaseSync} from 'node:sqlite';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tagAnthologies,fetchWikidataAnthologies} from '../core/anthologies.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),offline=args.includes('--offline');
const databasePath=resolve(args.find(arg=>!arg.startsWith('--'))||resolve(root,'data/movies.sqlite'));
let wikidataImdb=new Set();
if(!offline){
 try{wikidataImdb=await fetchWikidataAnthologies();console.log(`Wikidata: ${wikidataImdb.size} anthology films with IMDb IDs`);}
 catch(error){console.error(`Wikidata unavailable (${error.message}); continuing without it.`);}
}
const db=new DatabaseSync(databasePath);db.exec('PRAGMA busy_timeout=30000');
const result=tagAnthologies(db,{wikidataImdb});
console.log(`Tagged ${result.total} anthology films`,result.bySource);
