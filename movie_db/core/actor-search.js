import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs';
import {dirname} from 'node:path';
import {actorNames,actorIndex,directorKey,searchText} from '../public/catalogue.js';
export function createActorSearch(movies,{cachePath}={}){
 let entries=null,byKey=null;const matches=new Map(),suggestions=new Map();
 function load(){
  if(entries)return;
  const hash=createHash('sha256');hash.update('actor-search-v1');for(const movie of [...movies].sort((a,b)=>a.id-b.id))hash.update(JSON.stringify([movie.id,movie.cast_text??null]));const signature=hash.digest('hex');
  let stored;if(cachePath)try{const value=JSON.parse(readFileSync(cachePath,'utf8'));if(value.signature===signature&&Array.isArray(value.entries))stored=value.entries;}catch{}
  if(stored)entries=stored;else{
   const labels=actorIndex(movies),ids=new Map();for(const movie of movies)for(const key of new Set(actorNames(movie).map(directorKey))){if(!ids.has(key))ids.set(key,[]);ids.get(key).push(movie.id);}
   entries=[...labels].map(([key,label])=>({key,label,normalized:searchText(label),ids:ids.get(key)||[]}));
   if(cachePath)try{mkdirSync(dirname(cachePath),{recursive:true});const temporary=cachePath+'.tmp';writeFileSync(temporary,JSON.stringify({signature,entries}));renameSync(temporary,cachePath);}catch{/* Search still works when a cache cannot be written. */}
  }
  byKey=new Map(entries.map(e=>[e.key,e]));
 }
 return {
  movieIds(query){load();const normalized=searchText(query).trim(),key=directorKey(query),cacheKey=normalized+'|'+key;if(matches.has(cacheKey))return matches.get(cacheKey);let ids;
   if(byKey.has(key))ids=new Set(byKey.get(key).ids);else{ids=new Set();if(normalized&&key)for(const entry of entries)if(entry.normalized.includes(normalized)||entry.key.includes(key))for(const id of entry.ids)ids.add(id);}
   if(matches.size>=64)matches.delete(matches.keys().next().value);matches.set(cacheKey,ids);return ids;
  },hints(query){load();const normalized=searchText(query).trim(),key=directorKey(query);if(!normalized||!key)return [];if(suggestions.has(normalized))return suggestions.get(normalized);const result=entries.filter(e=>e.normalized.includes(normalized)||e.key.includes(key)).sort((a,b)=>Number(!a.normalized.startsWith(normalized))-Number(!b.normalized.startsWith(normalized))||a.label.localeCompare(b.label)).slice(0,8).map(e=>e.label);if(suggestions.size>=64)suggestions.delete(suggestions.keys().next().value);suggestions.set(normalized,result);return result;
  },warm(){load();return {actors:entries.length};}
 };
}
