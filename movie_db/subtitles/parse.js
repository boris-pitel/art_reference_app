const clean = value => value.replace(/<[^>]*>/g,'').replace(/\{\\[^}]*\}/g,'')
  .replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, entity => {
    const named = {'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' '};
    if (named[entity.toLowerCase()]) return named[entity.toLowerCase()];
    const n=entity[2].toLowerCase()==='x'?parseInt(entity.slice(3),16):parseInt(entity.slice(2),10);
    return n>0&&n<=0x10ffff?String.fromCodePoint(n):' ';
  }).replace(/\s+/g,' ').trim();
function milliseconds(value) {
  const match=/^(?:(\d{1,3}):)?(\d{2}):(\d{2})[,.](\d{1,3})$/.exec(value);
  if(!match || Number(match[2])>59 || Number(match[3])>59) throw new Error('Invalid subtitle timestamp');
  return ((Number(match[1]||0)*60+Number(match[2]))*60+Number(match[3]))*1000+Number(match[4].padEnd(3,'0'));
}
export function parseSubtitles(input) {
  if(typeof input!=='string'||Buffer.byteLength(input)>2_000_000)throw new Error('Subtitle file must be text smaller than 2 MB');
  const blocks=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split(/\n\s*\n/),cues=[],seen=new Set();
  for(const block of blocks){
    const lines=block.trim().split('\n');
    if(/^(WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0]||''))continue;
    const time=lines.findIndex(line=>line.includes('-->'));
    if(time<0)continue;
    const match=/^(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/.exec(lines[time]);
    if(!match)throw new Error('Invalid subtitle cue');
    const startMs=milliseconds(match[1]),endMs=milliseconds(match[2]);
    if(endMs<startMs)throw new Error('Subtitle cue ends before it starts');
    const text=clean(lines.slice(time+1).join(' ')),key=`${startMs}:${endMs}:${text}`;
    if(!text||seen.has(key))continue;
    seen.add(key);cues.push({startMs,endMs,text});
  }
  if(!cues.length)throw new Error('No timed subtitle dialogue found');
  if(cues.length>20000)throw new Error('Too many subtitle cues');
  return cues.sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs);
}

export function subtitleMeetsCoverage(cues,durationSeconds) {
  const scale=durationSeconds>0?Math.min(1,durationSeconds/3600):1;
  return cues.length>=Math.ceil(100*scale) && cues.at(-1).endMs>=20*60000*scale;
}

export function subtitleChunks(cues,{size=100,overlap=25}={}) {
  if(!Number.isInteger(size)||size<2||!Number.isInteger(overlap)||overlap<0||overlap>=size)throw new Error('Invalid subtitle chunk sizes');
  const tokens=cues.flatMap(cue=>cue.text.split(/\s+/).map(text=>({text,startMs:cue.startMs,endMs:cue.endMs}))),chunks=[];
  for(let start=0;start<tokens.length;){
    const limit=Math.min(tokens.length,start+size);let end=limit;
    for(let i=start+1;i<limit;i++){
      if(tokens[i].startMs-tokens[start].startMs>120000||tokens[i].startMs-tokens[i-1].endMs>30000){end=i;break;}
    }
    const window=tokens.slice(start,end);
    chunks.push({part:chunks.length,text:window.map(token=>token.text).join(' '),startMs:window[0].startMs,endMs:Math.max(...window.map(token=>token.endMs))});
    if(end>=tokens.length)break;
    start=end<limit?end:Math.max(start+1,end-overlap);
  }
  return chunks;
}
