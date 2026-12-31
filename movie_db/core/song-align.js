// Puts the time to every line of a song's text. The recognition service gives a good text of a whole song but no
// times, so the song is also heard in short pieces: the pieces say when, the whole text says what.
// Pure functions, so they can be tested without the service.
// A dash standing alone stays with the word before it. Dots standing alone mean "not understood" and are left out.
const words=text=>text.replace(/(^|\s)(?:…|\.{3})(?=\s|$)/gu,'$1').replace(/\s+(?=[^\s\p{L}\p{N}]+(?:\s|$))/gu,'\u00a0').split(/[^\S\u00a0]+/).filter(w=>/[\p{L}\p{N}]/u.test(w));
const key=word=>word.toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,'');
function alike(a,b){
 if(a===b)return 1;const longest=Math.max(a.length,b.length);if(longest<4||Math.abs(a.length-b.length)>longest/2)return 0;
 let row=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}
 const same=1-row[b.length]/longest;return same>=0.5?same:0;
}
// Quiet moments to cut at, in seconds. The sound is 16-bit, one channel; a word is seldom cut in half this way.
export function quietCuts(pcm,rate=16000,shortest=5,longest=11){
 const step=Math.round(rate/20),count=Math.floor(pcm.length/2/step),loud=[];
 for(let i=0;i<count;i++){let sum=0;for(let k=0;k<step;k+=2){const v=pcm.readInt16LE((i*step+k)*2);sum+=v*v;}loud.push(Math.log10(1+sum));}
 const smooth=loud.map((_,i)=>{const near=loud.slice(Math.max(0,i-3),i+4);return near.reduce((a,b)=>a+b,0)/near.length;}),cuts=[0];
 while(count-cuts.at(-1)>longest*20){const last=cuts.at(-1);let best=last+shortest*20;for(let i=best;i<=last+longest*20;i++)if(smooth[i]<smooth[best])best=i;cuts.push(best);}
 return [...cuts,count].map(i=>i/20);
}
// The words of the pieces, each with a time guessed from its place in the piece.
const timed=pieces=>pieces.flatMap(({from,to,text})=>{
 const list=words(text),all=list.reduce((n,w)=>n+w.length+1,0);let before=0;
 return list.map(word=>{const at=n=>from+(to-from)*n/all,start=at(before);before+=word.length+1;return {word,key:key(word),from:start,to:at(before)};});
});
// Pairs of matching words, in order, chosen so that as much as possible matches.
function match(a,b){
 const wide=b.length+1,score=new Float32Array((a.length+1)*wide),like=new Float32Array((a.length+1)*wide);
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--){const at=i*wide+j,same=like[at]=alike(a[i].key,b[j].key);score[at]=Math.max(score[at+wide],score[at+1],same?same+score[at+wide+1]:0);}
 const pairs=[];
 for(let i=0,j=0;i<a.length&&j<b.length;){const at=i*wide+j;if(like[at]&&score[at]===Math.fround(like[at]+score[at+wide+1]))pairs.push([i++,j++]);else if(score[at]===score[at+wide])i++;else j++;}
 return pairs;
}
export function timeText(whole,pieces){
 const russian=(whole.match(/\p{Script=Cyrillic}/gu)?.length??0)>whole.length/3;
 const said=words(whole).map(word=>({word,key:key(word)})),heard=timed(pieces);
 if(heard.reduce((n,w)=>n+w.key.length,0)<8)return [];
 const result=[],start=pieces[0].from,end=pieces.at(-1).to;let i=0,j=0;
 for(const [x,y] of [...match(said,heard),[said.length,heard.length]]){
  // In noise a short piece is sometimes taken for English. In a Russian song that is a mistake.
  const text=said.slice(i,x),sound=heard.slice(j,y).filter(w=>!russian||/[\p{Script=Cyrillic}\d]/u.test(w.word));
  // Words only the pieces have: the whole text skipped a stretch. A few extra words are just a different hearing.
  if(sound.length>=4&&text.length<=sound.length/3)result.push(...sound.map(w=>({...w,sure:0.5})));
  else if(text.length){
   const from=sound[0]?.from??result.at(-1)?.to??start,to=sound.at(-1)?.to??heard[y]?.from??end,letters=text.reduce((n,w)=>n+w.key.length,0);
   // Nobody sings forty letters a second: a long text without any sound of its own was made up.
   if(text.length<8||letters/Math.max(to-from,0.1)<40)text.forEach((w,n)=>result.push({...w,from:from+(to-from)*n/text.length,to:from+(to-from)*(n+1)/text.length,sure:0.5}));
  }
  if(x<said.length)result.push({...said[x],from:heard[y].from,to:heard[y].to,sure:1});
  i=x+1;j=y+1;
 }
 return intoLines(result);
}
// Lines end where a sentence or a verse line ends, or where the singer pauses.
function intoLines(list){
 const lines=[],verses=list.filter((w,n)=>/,$/.test(w.word)&&/^\p{Lu}/u.test(list[n+1]?.word??'')).length>=4;let now=[];
 const close=()=>{if(now.length)lines.push({from:now[0].from,to:now.at(-1).to,text:now.map(w=>w.word).join(' ').replaceAll('\u00a0',' '),sure:now.reduce((n,w)=>n+w.sure,0)/now.length});now=[];};
 for(const [n,w] of list.entries()){
  now.push(w);const next=list[n+1],size=now.reduce((s,x)=>s+x.word.length+1,0),verse=next&&/^[«"(]?\p{Lu}/u.test(next.word);
  if(!next||/[.!?…]["»)]*$/.test(w.word)&&size>=12||/[,;:]$/.test(w.word)&&(size>=30||verse&&size>=12)||verses&&verse&&size>=12||size>=75||next.from-w.to>4)close();
 }
 return lines;
}
