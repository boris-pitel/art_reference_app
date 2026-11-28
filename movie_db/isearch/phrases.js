const normalize=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const stop=new Set('a an the and or but for from to of in on at with by as is are was were be been being this that these those it its his her their my your our who what which when where how do does did has have had i you he she we they me him them s re t'.split(' '));
export function queryPhrases(query,{limit=16}={}){
 const tokens=normalize(query).split(' ').filter(Boolean),phrases=[];
 // Longer literal clues first. Common conversational fragments are excluded;
 // corpus hit limits below reject phrases that are still too broad.
 for(const size of [3,2])for(let i=0;i+size<=tokens.length;i++){
  const part=tokens.slice(i,i+size);
  if(part.some(word=>stop.has(word)||word.length<3))continue;
  const phrase=part.join(' ');if(!phrases.includes(phrase))phrases.push(phrase);
 }
 return phrases.slice(0,limit);
}
export function matchingPhrases(text,phrases=[]){
 const body=` ${normalize(text)} `;
 return phrases.filter(phrase=>body.includes(` ${phrase} `));
}
