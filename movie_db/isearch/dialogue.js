// Dialogue is often remembered with a small wording change. Keep this evidence
// separate from topic similarity, and require ordered words or rare phrases.
export function quotedDialogue(query){
  return [...String(query).matchAll(/"([^"\n]+)"|“([^”\n]+)”/gu)]
    .map(match=>(match[1]||match[2]).trim()).filter(value=>/[\p{L}\p{N}]/u.test(value));
}
export function searchDialogueEvidence(query,terms,docs,normalize,corpus=null){
  const quotes=quotedDialogue(query);
  if(!quotes.length)return dialogueEvidence(normalize(query),terms,docs,normalize,corpus);
  const matches=quotes.map(quote=>{
    const text=normalize(quote),tokens=new Set(text.split(' '));
    return dialogueEvidence(text,terms.filter(term=>tokens.has(term)),docs,normalize,corpus,true);
  });
  // Each quoted fragment must have subtitle evidence in the same passage.
  return new Map([...matches[0]].filter(([doc])=>matches.every(match=>match.has(doc))));
}
function oneEditWindow(query,text){
  const m=query.length;
  for(let start=0;start<text.length;start++)for(const length of [m,m-1,m+1]){
    if(length<1||start+length>text.length)continue;
    let i=0,j=0,edits=0;
    while(i<m&&j<length){
      if(query[i]===text[start+j]){i++;j++;continue;}
      if(++edits>1)break;
      if(length<m)i++;else if(length>m)j++;else{i++;j++;}
    }
    if(edits<=1&&edits+(m-i)+(length-j)<=1)return start;
  }
  return -1;
}
export function dialogueEvidence(normalizedQuery,terms,docs,normalize,corpus=null,explicit=false){
  const result=new Map(),queryTokens=normalizedQuery.split(' ');
  if(!terms.length||(!explicit&&terms.length<3))return result;
  const passages=[],films=new Set(),frequency=new Map(terms.map(term=>[term,new Set()]));
  for(const doc of docs){
    if(doc.source!=='subtitle')continue;
    const text=normalize(doc.excerpt),tokens=text.split(' '),set=new Set(tokens);
    passages.push({doc,text,tokens,set});films.add(doc.movieId);
    for(const term of terms)if(set.has(term))frequency.get(term).add(doc.movieId);
  }
  const filmCount=corpus?.filmCount??films.size;
  const termCount=term=>corpus?(corpus.frequency.get(term)||0):frequency.get(term).size;
  const weights=new Map(terms.map(term=>[term,Math.log((filmCount+1)/(termCount(term)+0.5))+1]));
  const totalWeight=[...weights.values()].reduce((a,b)=>a+b,0);
  const rare=terms.filter(term=>termCount(term)>0&&termCount(term)<=Math.max(1,Math.floor(filmCount*0.1)));
  for(const {doc,text,tokens,set} of passages){
    const exact=` ${text} `.includes(` ${normalizedQuery} `);
    if(exact){result.set(doc,{bonus:1.25,reason:'Exact dialogue match',phrase:normalizedQuery});continue;}
    // Articles carry no identifying information, but preserve the order of all
    // other words. This is a close wording match, never an exact quotation.
    if(explicit&&terms.length>=2){
      const withoutThe=value=>value.split(' ').filter(word=>word!=='the').join(' ');
      if(` ${withoutThe(text)} `.includes(` ${withoutThe(normalizedQuery)} `)){
        result.set(doc,{bonus:1,reason:'Close dialogue match',phrase:terms[0]});continue;
      }
    }
    if(terms.length<3)continue;
    if(queryTokens.length<6)continue;
    const matched=terms.filter(term=>set.has(term));
    if(matched.length<3)continue;
    if(matched.length>=terms.length-1){const start=oneEditWindow(queryTokens,tokens);if(start>=0){result.set(doc,{bonus:1,reason:'Close dialogue match',phrase:tokens.slice(start,start+queryTokens.length).join(' ')});continue;}}
    // Rare words anchor remembered dialogue even when clauses change order.
    // Multiple adjacent word pairs must also occur, preventing a bag-of-words
    // topic match from bypassing the normal semantic threshold.
    if(filmCount<5||rare.filter(term=>set.has(term)).length<2)continue;
    const coverage=matched.reduce((n,term)=>n+weights.get(term),0)/totalWeight;
    const pairs=queryTokens.slice(0,-1).map((word,i)=>`${word} ${queryTokens[i+1]}`);
    const matchedPairs=new Set(pairs.filter(pair=>` ${text} `.includes(` ${pair} `)));
    if(coverage>=0.75&&matchedPairs.size>=3){
      const anchor=rare.find(term=>set.has(term));result.set(doc,{bonus:0.85,reason:'Distinctive dialogue wording match',phrase:anchor});
    }
  }
  return result;
}
