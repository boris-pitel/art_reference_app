import {fileURLToPath} from 'node:url';
import {openDatabase} from '../core/database.js';
import {ensureSynologySchema,attachSynologyFile} from '../core/synology.js';
const [id,path]=process.argv.slice(2);
if(!/^\d+$/.test(id||'')||!path)throw new Error('Usage: node scripts/add-synology-file.js MOVIE_ID "relative video filename.mkv"');
const db=openDatabase(fileURLToPath(new URL('../data/movies.sqlite',import.meta.url)));
try{ensureSynologySchema(db);console.log(JSON.stringify(await attachSynologyFile(db,Number(id),path),null,2));}finally{db.close();}
