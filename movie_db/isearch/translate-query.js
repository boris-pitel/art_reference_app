// Plot search understands English only (its language model was trained on English), so a description
// written in another script is translated into English before searching. Quoted dialogue is left alone,
// because it must match subtitle text word for word.
import {quotedDialogue} from './dialogue.js';

const foreignScript=/[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Georgian}\p{Script=Armenian}\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Devanagari}]/u;

export function needsTranslation(query){
 return foreignScript.test(query)&&!quotedDialogue(query).length;
}

export function translationPayload(query){
 return {
  model:'gpt-6.1-terra',store:false,reasoning:{effort:'none'},temperature:0,max_output_tokens:400,
  instructions:'Translate the user\'s description of a film or series into natural English for a plot search. Keep its meaning and details; do not add facts or guess the title. Write person names and film titles in their usual English spelling. If it mentions where a film was made, say so plainly, for example "Italian film". Reply with the translation only.',
  input:query,
 };
}

export function createQueryTranslator({apiKey=process.env.OPENAI_API_KEY,request=fetch,limit=500}={}){
 if(!apiKey?.trim())return null;
 const cache=new Map();
 const remember=(query,text)=>{cache.delete(query);cache.set(query,text);if(cache.size>limit)cache.delete(cache.keys().next().value);return text;};
 return {
  cached:query=>cache.get(query),
  async translate(query){
   if(cache.has(query))return cache.get(query);
   const response=await request('https://api.openai.com/v1/responses',{method:'POST',
    headers:{Authorization:'Bearer '+apiKey.trim(),'Content-Type':'application/json'},
    signal:AbortSignal.timeout(15000),body:JSON.stringify(translationPayload(query))});
   if(!response.ok)throw new Error('Translation request failed');
   const data=await response.json();
   const text=data.output?.flatMap(item=>item.content??[]).find(part=>part.type==='output_text')?.text?.trim();
   if(data.status!=='completed'||!text)throw new Error('No complete translation');
   return remember(query,text.replace(/\s+/g,' ').slice(0,600));
  },
 };
}
