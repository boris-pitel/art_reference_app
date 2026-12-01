import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import wordnet from 'wordnet-db';
import {personNameQuery} from './synonyms.js';

let vocabulary;
const cache=new Map();
const functionWords=new Set('about above across after again against almost along already also although always among another anyone anything around because before behind below beneath beside between beyond both cannot could does down during each either else enough even every everyone everything from further having here herself himself however into itself just might more most much must myself neither never nobody nothing once only onto other ourselves outside over perhaps rather same should since some somebody someone something sometimes still such than that their theirs them themselves then there these they this those though through throughout together towards under unless until upon very what whatever when whenever where wherever whether which while whom whose will within without would yourself yourselves'.split(' '));
function dictionary(){
 if(vocabulary)return vocabulary;
 vocabulary=new Map();
 for(const line of readFileSync(join(wordnet.path,'index.sense'),'utf8').split('\n')){
  const [sense,,,count]=line.trim().split(/\s+/),word=sense?.split('%')[0];
  if(word&&/^[a-z]+$/.test(word))vocabulary.set(word,(vocabulary.get(word)||0)+(Number(count)||0));
 }
 return vocabulary;
}
function correction(word){
 if(cache.has(word))return cache.get(word);
 const dict=dictionary();
 const forms=[word,word.endsWith('ies')?word.slice(0,-3)+'y':'',word.endsWith('s')?word.slice(0,-1):'',word.endsWith('es')?word.slice(0,-2):'',word.endsWith('ed')?word.slice(0,-2):'',word.endsWith('ed')?word.slice(0,-1):'',word.endsWith('ing')?word.slice(0,-3):'',word.endsWith('ing')?word.slice(0,-3)+'e':''];
 if(functionWords.has(word)||forms.some(form=>form&&dict.has(form)))return word;
 const candidates=new Map(),add=(value,priority)=>{
  // Prefer common dictionary words. Unused/rare senses are too ambiguous for
  // automatic spelling changes; never replace a known word with another word.
  if(value.length>=4&&(dict.get(value)||0)>0)candidates.set(value,Math.min(priority,candidates.get(value)??Infinity));
 };
 for(let i=0;i<word.length-1;i++)add(word.slice(0,i)+word[i+1]+word[i]+word.slice(i+2),0);
 // Other single-letter edits preserve the outer letters, protecting names and
 // avoiding short-word substitutions such as "tief" -> "tie".
 const anchored=value=>{if(value[0]===word[0]&&value.at(-1)===word.at(-1))add(value,1);};
 for(let i=0;i<word.length;i++){
  anchored(word.slice(0,i)+word.slice(i+1));
  for(const letter of 'abcdefghijklmnopqrstuvwxyz')anchored(word.slice(0,i)+letter+word.slice(i+1));
 }
 for(let i=0;i<=word.length;i++)for(const letter of 'abcdefghijklmnopqrstuvwxyz')anchored(word.slice(0,i)+letter+word.slice(i));
 const ranked=[...candidates].sort((a,b)=>a[1]-b[1]||dict.get(b[0])-dict.get(a[0]));
 const [best,next]=ranked;
 const value=best&&(!next||best[1]<next[1]||dict.get(best[0])>=3*dict.get(next[0]))?best[0]:word;
 if(cache.size>=512)cache.delete(cache.keys().next().value);cache.set(word,value);return value;
}

export function prepareSearchQuery(original){
 const unchanged={query:original,corrections:[]};
 // Quoted dialogue is evidence-sensitive, including an unfinished quote.
 if(/["“”]/u.test(original)||personNameQuery(original))return unchanged;
 const corrections=[];
 const query=original.replace(/\b[A-Za-z]{4,24}\b/g,(token,offset)=>{
  // Preserve capitalized names inside a sentence, acronyms and mixed case.
  if(!/^[a-z]+$/.test(token)&&!(offset===0&&/^[A-Z][a-z]+$/.test(token)))return token;
  const fixed=correction(token.toLowerCase());if(fixed===token.toLowerCase())return token;
  const to=/^[A-Z]/.test(token)?fixed[0].toUpperCase()+fixed.slice(1):fixed;
  corrections.push({from:token,to});return to;
 });
 return {query,corrections};
}
