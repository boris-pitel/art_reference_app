// Lets OpenAI write down a song. It is given the plain sound of the song (16-bit, one channel, 16000 a second).
import {quietCuts,timeText} from './song-align.js';
const rate=16000,model='gpt-transcribe',price=0.0045/60,longestWhole=600,atOnce=16;
export function wave(pcm){
 const head=Buffer.alloc(44);head.write('RIFF',0);head.writeUInt32LE(36+pcm.length,4);head.write('WAVEfmt ',8);head.writeUInt32LE(16,16);head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);head.writeUInt32LE(rate,24);head.writeUInt32LE(rate*2,28);head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);head.write('data',36);head.writeUInt32LE(pcm.length,40);
 return Buffer.concat([head,pcm]);
}
// Now and then the service writes the hint down as if it were sung.
export const linesOf=({wholes,pieces},hint='')=>wholes.flatMap(w=>timeText(hint?w.text.replaceAll(hint,' '):w.text,pieces.filter(p=>p.from>=w.from&&p.to<=w.to)));
export function createHearing({key,fetch=globalThis.fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
 let cost=0;
 async function ask(pcm,prompt){
  for(let turn=1;;turn++){
   const form=new FormData();form.append('file',new Blob([wave(pcm)],{type:'audio/wav'}),'song.wav');form.append('model',model);form.append('languages[]','ru');if(prompt)form.append('prompt',prompt);
   let reply,body='';try{reply=await fetch('https://api.openai.com/v1/audio/transcriptions',{method:'POST',headers:{Authorization:'Bearer '+key},body:form,signal:AbortSignal.timeout(120000)});body=await reply.text();}catch(error){if(turn>=4)throw error;}
   if(reply?.ok){const {text,usage}=JSON.parse(body);cost+=(usage?.seconds??Math.ceil(pcm.length/2/rate))*price;return text.trim();}
   const refused=reply&&(reply.status<500&&reply.status!==429||/insufficient_quota/.test(body));
   if(refused||turn>=4)throw Object.assign(Error('OpenAI did not accept the song: '+reply?.status+' '+body.replaceAll(key,'…').slice(0,150)),{stop:refused&&reply.status!==400});
   await pause(turn*turn*2000);
  }
 }
 return {
  spent:()=>cost,
  // The full answers are kept with the lines, so the lines can be made again without paying again.
  async hear(pcm,prompt){
   const cuts=quietCuts(pcm,rate),part=(from,to)=>pcm.subarray(Math.round(from*rate)*2,Math.round(to*rate)*2);
   const pieces=cuts.slice(1).map((to,i)=>({from:cuts[i],to})),wholes=[];
   // Very long recordings are too big for one request.
   for(const piece of pieces){const last=wholes.at(-1);if(last&&piece.to-last.from<=longestWhole)last.to=piece.to;else wholes.push({...piece});}
   const jobs=[...wholes.map(w=>[w,prompt]),...pieces.map(p=>[p])];let next=0;
   await Promise.all(Array.from({length:atOnce},async()=>{while(next<jobs.length){const [job,hint]=jobs[next++];job.text=job.to-job.from<0.2?'':await ask(part(job.from,job.to),hint);}}));
   return {wholes,pieces,lines:linesOf({wholes,pieces},prompt)};
  },
 };
}
