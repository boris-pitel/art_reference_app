// Cleans up what the speech recognition program heard in a song. Pure functions, so they can be tested without it.
const invented=/субтитр|редактор|корректор|dimatorzok|продолжение следует|спасибо за (?:просмотр|внимание)|подписывайтесь|ставьте лайк|аплодисменты|^[^\p{L}]*музыка[^\p{L}]*$|^[^\p{L}]*$/iu;
// Names the program does not know, corrected wherever they appear. Each ending is kept.
const corrections=[
 [/\bт[иеэ]б[иеэ]рд/giu,'Теберд'],[/р[оа][сз]в[уые][нм]ч[оу]р+/giu,'Расвумчорр'],[/бел[аоы][яй]?\s?лака([яюей])/giu,'Белалака$1'],[/аппатит/giu,'апатит'],[/\bвисборг?(?=[ауеы]?(?!\p{L})|ом(?!\p{L}))/giu,'Визбор'],
];
export const isInstrumental=title=>/инструментальн|\(труба\)|музыка титров/i.test(title);
export function correctNames(text){
 for(const [pattern,right] of corrections)text=text.replace(new RegExp(pattern.source.replace('\\b','(?<!\\p{L})'),pattern.flags),(...args)=>right.replace('$1',args[1]&&typeof args[1]==='string'?args[1]:''));
 return text;
}
// One heard line: {from,to} in seconds, the text, and how sure the program was (0 to 1).
export function readLines(output,offset=0){
 return heardLines(output.transcription.map(s=>{
  const sure=(s.tokens??[]).filter(t=>/\p{L}/u.test(t.text)).map(t=>t.p);
  return {from:offset+s.offsets.from/1000,to:offset+s.offsets.to/1000,text:s.text.replace(/\s+/g,' ').trim(),sure:sure.length?sure.reduce((a,b)=>a+b,0)/sure.length:0};
 }));
}
export const heardLines=lines=>lines.filter(l=>!invented.test(l.text));
const key=text=>text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
// Singing gives several letters a second. A line spread over far more time means words were missed around it.
const thin=l=>l.to-l.from>6&&l.text.length/(l.to-l.from)<2;
export function findGaps(lines,length,shortest=7){
 const gaps=[];let covered=0;
 for(const l of [...lines.filter(l=>!thin(l)),{from:length,to:length}]){if(l.from-covered>=shortest)gaps.push({from:Math.max(0,covered-1),to:Math.min(length,l.from+1)});covered=Math.max(covered,l.to);}
 return gaps;
}
// Adds what a second listening found in a gap, unless it is doubtful or only repeats its neighbours.
export function fillGap(lines,gap,found){
 const good=found.filter(l=>l.sure>=0.45&&!thin(l)&&l.text.length>5);if(!good.length)return lines;
 const inside=lines.filter(l=>thin(l)&&l.from>=gap.from-1&&l.from<gap.to),rest=lines.filter(l=>!inside.includes(l));
 const edge=rest.filter(l=>Math.abs(l.from-gap.to)<4||Math.abs(l.to-gap.from)<4).map(l=>key(l.text));
 return [...rest,...good.filter(l=>!edge.some(e=>e.includes(key(l.text))||key(l.text).includes(e)&&l.to>gap.to))].sort((a,b)=>a.from-b.from);
}
// The program sometimes gets stuck on one line; a real chorus rarely repeats it more than three times.
// Everything after the second repeat goes, which leaves a gap that is then listened to again.
export function dropLoops(lines){
 const result=[];
 for(let i=0;i<lines.length;){let end=i+1;while(end<lines.length&&key(lines[end].text)===key(lines[i].text))end++;result.push(...lines.slice(i,end-i>3?i+2:end));i=end;}
 return result;
}
// Now and then the program shouts a whole line in capitals.
const calm=text=>/\p{Lu}{4}/u.test(text)&&!/\p{Ll}/u.test(text)?text.toLowerCase().replace(/\p{L}/u,c=>c.toUpperCase()):text;
export const finalLines=lines=>dropLoops(lines).map(l=>[Math.round(l.from),correctNames(calm(l.text))]);
