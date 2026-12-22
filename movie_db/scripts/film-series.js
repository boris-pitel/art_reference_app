// Records one volume of a film series, films in disc order.
// Usage: node scripts/film-series.js "Series name" 1 "Volume name" "12=Title on disc" "34=Another title" …
import {DatabaseSync} from 'node:sqlite';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setSeriesVolume,readFilmSeries} from '../core/film-series.js';
const [series,number,volume,...films]=process.argv.slice(2);
if(!films.length||films.some(film=>!/^\d+=./.test(film))){console.error('Usage: node scripts/film-series.js "Series name" 1 "Volume name" "12=Title on disc" …');process.exit(1);}
const db=new DatabaseSync(resolve(dirname(fileURLToPath(import.meta.url)),'../data/movies.sqlite'));
db.exec('PRAGMA busy_timeout=15000;PRAGMA foreign_keys=ON');
setSeriesVolume(db,{series,number:Number(number),volume,films:films.map(film=>({id:Number(film.split('=')[0]),title:film.slice(film.indexOf('=')+1)}))});
for(const row of readFilmSeries(db).filter(row=>row.series===series))console.log(row.label,'|',row.position,'|',row.title,'|',db.prepare('SELECT title FROM movies WHERE id=?').get(row.movieId).title);
db.close();
