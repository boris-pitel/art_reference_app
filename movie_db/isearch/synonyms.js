import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import wordnet from 'wordnet-db';
const normalize = value => String(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
let dictionary;
export function dictionaryStats() { load(); return {...dictionary.stats}; }
function load() {
 if (dictionary) return dictionary;
 const entries=new Map(),people=new Map(),otherSenses=new Set(); let synsets=0;
 for (const pos of ['noun','verb','adj','adv']) {
  for (const line of readFileSync(join(wordnet.path,`data.${pos}`),'utf8').split(/\r?\n/)) {
   if (!/^\d{8} /.test(line)) continue;
   const fields=line.split('|')[0].trim().split(/\s+/), count=parseInt(fields[3],16), group=[],raw=[];
   for(let i=0;i<count;i++){raw.push(fields[4+i*2]);group.push(normalize(fields[4+i*2].replace(/\([a-z]+\)$/,'')));}
   const named=pos==='noun'&&fields[1]==='18'&&raw.some(term=>/\p{Lu}/u.test(term));
   for(const term of group){if(named){if(!people.has(term))people.set(term,new Set());for(const alias of group)people.get(term).add(alias);}else otherSenses.add(term);}
   synsets++;
   for(const term of group) { if(!entries.has(term)) entries.set(term,new Set()); for(const other of group) entries.get(term).add(other); }
  }
 }
 dictionary={entries,people,otherSenses,stats:{source:'WordNet',version:wordnet.version,synsets,terms:entries.size}};
 return dictionary;
}
function alternatives(term) {
 const {entries}=load(), result=new Set([term]);
 const forms=[term];
 // Regular plural inflections only when the resulting lemma exists in WordNet.
 if(term.endsWith('ies')) forms.push(term.slice(0,-3)+'y');
 if(term.endsWith('es')) forms.push(term.slice(0,-2));
 if(term.endsWith('s')&&!term.endsWith('ss')) forms.push(term.slice(0,-1));
 for(const form of forms) for(const other of entries.get(form)||[]) result.add(other);
 return [...result];
}
const cache=new Map();
function prepare(query) {
 const key=normalize(query); if(cache.has(key)) return cache.get(key);
 const tokens=key.split(' ').filter(Boolean), units=[];
 for(let i=0;i<tokens.length;) {
  let end=tokens.length;
  while(end>i+1&&!load().entries.has(tokens.slice(i,end).join(' '))) end--;
  const from=tokens.slice(i,end).join(' '); units.push({from,terms:alternatives(from)}); i=end;
 }
 const prepared={units,title:new RegExp(`^(?:${units.map(unit=>`(?:${unit.terms.join('|')})`).join(' ')})$`,'u')};
 if(cache.size>=128)cache.delete(cache.keys().next().value);
 cache.set(key,prepared);return prepared;
}
export function synonymTitleMatches(query,title) {
 return prepare(query).title.test(normalize(title));
}
export function synonymTitlePattern(query){return prepare(query).title;}
// Only a whole, unambiguous proper-person name triggers this route. A common
// word such as "brown" or "paris" keeps its normal descriptive search meaning.
export function personNameQuery(query){
 if(/["“”]/u.test(query))return null;
 const key=normalize(query),{people,otherSenses}=load();
 return people.has(key)&&!otherSenses.has(key)?{name:query.trim(),aliases:[...people.get(key)]}:null;
}
export function synonymMatches(query,text) {
 const target=` ${normalize(text)} `;
 return prepare(query).units.flatMap(({from,terms})=>{
  if(target.includes(` ${from} `))return [];
  const to=terms.find(term=>term!==from&&target.includes(` ${term} `));
  return to?[{from,to}]:[];
 });
}
