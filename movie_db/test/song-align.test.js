import test from 'node:test';
import assert from 'node:assert/strict';
import {quietCuts,timeText} from '../core/song-align.js';
import {createHearing,linesOf} from '../core/openai-hearing.js';

const pieces=[{from:0,to:10,text:'Синий лес стоит за тихою рекой'},{from:10,to:20,text:'Белый пароход плывет к себе домой'}];
test('the whole text gives the words and the pieces give the times',()=>{
 const lines=timeText('Синий лес стоит за тихою рекою, белый пароход плывёт к себе — домой.',pieces);
 assert.deepEqual(lines.map(l=>[Math.round(l.from),l.text]),[[0,'Синий лес стоит за тихою рекою,'],[10,'белый пароход плывёт к себе — домой.']]);
});
test('a stretch the whole text skipped comes from the pieces, and invented text is left out',()=>{
 assert.equal(timeText('Синий лес стоит за тихою рекой.',pieces).at(-1).text,'Белый пароход плывет к себе домой');
 const invented=Array(80).fill('выдуманное').join(' ');
 assert.ok(!timeText('Синий лес стоит за тихою рекой '+invented+' Белый пароход плывет к себе домой',pieces).some(l=>/выдуманное/.test(l.text)));
 assert.deepEqual(timeText('Песня без слов, название песни',[{from:0,to:9,text:''}]),[]);
});
test('dots, stray English and a repeated hint are left out',()=>{
 const noisy=[pieces[0],{from:10,to:20,text:'the one you listen to … … Белый пароход плывет к себе домой'}],text=timeText('Синий лес стоит за тихою рекой … … …',noisy).map(l=>l.text).join(' ');
 assert.equal(text,'Синий лес стоит за тихою рекой Белый пароход плывет к себе домой');
 assert.ok(!linesOf({wholes:[{from:0,to:20,text:'Песня. Автор, «Лес». Синий лес стоит за тихою рекой'}],pieces},'Песня. Автор, «Лес».').some(l=>/Автор/.test(l.text)));
});
test('sound is cut at its quietest moments and nothing is lost',()=>{
 const pcm=Buffer.alloc(16000*2*30);for(let i=0;i<pcm.length/2;i++){const s=i/16000;pcm.writeInt16LE(s>8&&s<8.5||s>17&&s<17.5?0:i%2?9000:-9000,i*2);}
 const cuts=quietCuts(pcm);assert.equal(cuts[0],0);assert.equal(cuts.at(-1),30);assert.ok(cuts[1]>=8&&cuts[1]<=8.5&&cuts[2]>=17&&cuts[2]<=17.5);
});
test('a busy service is asked again, a refusal stops, the cost is counted and the key is not shown',async()=>{
 const reply=(status,body)=>({ok:status<300,status,text:async()=>JSON.stringify(body)}),sound=Buffer.alloc(16000*2*4);let calls=0;
 const busy=createHearing({key:'secret-key',pause:async()=>{},fetch:async()=>++calls===1?reply(503,{}):reply(200,{text:'Синий лес стоит за тихою рекой',usage:{seconds:4}})});
 const {lines}=await busy.hear(sound,'Песня.');assert.equal(lines.length,1);assert.equal(calls,3);assert.ok(Math.abs(busy.spent()-8*0.0045/60)<1e-9);
 const refused=createHearing({key:'secret-key',pause:async()=>{},fetch:async()=>reply(429,{error:'insufficient_quota secret-key'})});
 await assert.rejects(refused.hear(sound),e=>e.stop===true&&!e.message.includes('secret-key'));
});
