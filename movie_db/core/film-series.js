// Film series: films published together under one name, such as the numbered volumes of a DVD series.
// Each row places one film in a volume, at its position on the disc, with the title printed there.
import {searchText} from '../public/catalogue.js';
import {romanizeRussian} from './directors.js';

const clean=(value,name)=>{const text=String(value??'').normalize('NFC').trim().replace(/\s+/g,' ');if(!text||text.length>150||/[\x00-\x1f]/.test(text))throw Error(`Invalid ${name}`);return text;};
export const volumeLabel=row=>`${row.series}. ${row.volume}`;
const exists=db=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='film_series'").get();

export function ensureFilmSeriesSchema(db){
 db.exec(`CREATE TABLE IF NOT EXISTS film_series(movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,series TEXT NOT NULL,volume_number INTEGER NOT NULL,volume TEXT NOT NULL,position INTEGER NOT NULL,title TEXT NOT NULL,PRIMARY KEY(series,volume_number,movie_id))`);
}
// Replaces one volume, so running it again with a corrected list is safe.
export function setSeriesVolume(db,{series,number,volume,films}){
 series=clean(series,'series name');volume=clean(volume,'volume name');
 if(!Number.isSafeInteger(number)||number<1)throw Error('Invalid volume number');
 films=(films??[]).map(film=>({id:film.id,title:clean(film.title,'film title')}));
 if(!films.length||new Set(films.map(film=>film.id)).size!==films.length)throw Error('List each film once');
 for(const {id} of films)if(!db.prepare('SELECT 1 FROM movies WHERE id=?').get(id))throw Error(`Film ${id} not found`);
 ensureFilmSeriesSchema(db);db.exec('BEGIN IMMEDIATE');
 try{
  db.prepare('DELETE FROM film_series WHERE series=? AND volume_number=?').run(series,number);
  const insert=db.prepare('INSERT INTO film_series(movie_id,series,volume_number,volume,position,title) VALUES(?,?,?,?,?,?)');
  films.forEach((film,index)=>insert.run(film.id,series,number,volume,index+1,film.title));db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function readFilmSeries(db,ids=null){
 if(!exists(db))return [];
 const sql='SELECT movie_id movieId,series,volume_number number,volume,position,title FROM film_series',order=' ORDER BY series,volume_number,position';
 return (ids?db.prepare(sql+' WHERE movie_id IN (SELECT value FROM json_each(?))'+order).all(JSON.stringify(ids)):db.prepare(sql+order).all()).map(row=>({...row,label:volumeLabel(row)}));
}
// The menu lists each series once, with its volumes in order.
export function seriesMenu(rows){
 const menu=new Map();
 for(const row of rows){if(!menu.has(row.series))menu.set(row.series,new Set());menu.get(row.series).add(row.label);}
 return [...menu].map(([name,volumes])=>({name,volumes:[...volumes]}));
}
// A filter value is either a whole series or one volume's full label.
export const seriesRows=(rows,value)=>rows.filter(row=>row.series===value||row.label===value);
// Title search also finds films by their title on the disc, or by the name of their series or volume.
// A volume is often named after one of its films, so a film's own title comes first.
export function seriesSearchRows(rows,query,exact=false){
 const wanted=searchText(query).trim();if(wanted.length<3)return [];
 // "pervye filmy" finds Первые фильмы too.
 const matches=name=>[searchText(name).trim(),romanizeRussian(searchText(name)).trim()].some(text=>exact?text===wanted:text.includes(wanted));
 const titled=rows.filter(row=>matches(row.title));
 return titled.length?titled:rows.filter(row=>matches(row.series)||matches(row.label));
}
