import {normalize,words,dot} from './core.js';
import {searchDialogueEvidence} from './dialogue.js';

export function dialogueCorpus(cache,query){
 const frequency=new Map(),find=cache.prepare('SELECT films FROM subtitle_df WHERE term=?');
 for(const term of words(query))frequency.set(term,find.get(term)?.films||0);
 return {filmCount:Number(cache.prepare("SELECT value FROM metadata WHERE key='subtitleFilms'").get()?.value||0),frequency};
}
export function selectSubtitleEvidence(query,vector,docs,{corpus=null,limit=3}={}){
 const terms=words(query),dialogue=searchDialogueEvidence(query,terms,docs,normalize,corpus);
 return docs.filter(doc=>doc.source==='subtitle').map(doc=>{
  const evidence=dialogue.get(doc),text=` ${normalize(doc.excerpt)} `;
  const lexical=terms.reduce((score,term)=>score+(text.includes(` ${term} `)?1:0),0)/Math.max(1,terms.length);
  return {doc,evidence,semantic:dot(vector,doc.vector),lexical};
 }).sort((a,b)=>Number(!!b.evidence)-Number(!!a.evidence)||(b.evidence?.bonus||0)-(a.evidence?.bonus||0)||(b.semantic+0.1*b.lexical)-(a.semantic+0.1*a.lexical)||(a.doc.startMs||0)-(b.doc.startMs||0))
  .slice(0,limit).map(({doc,evidence})=>{
   let text=doc.excerpt;
   if(text.length>1100){
    // Keep the actual remembered line in the excerpt even when it occurs near
    // the end of an unusually long passage.
    const phrase=evidence?.phrase;
    const pattern=phrase?new RegExp(phrase.split(' ').map(word=>word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('[^\\p{L}\\p{N}]+'),'iu'):null;
    const location=pattern?.exec(text)?.index??0,start=Math.max(0,location-100);
    text=(start?'…':'')+text.slice(start,start+1090)+(start+1090<text.length?'…':'');
   }
   return {...doc,excerpt:text,...(evidence?{dialogueReason:evidence.reason}:{})};
  });
}
