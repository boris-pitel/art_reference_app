import test from 'node:test';
import assert from 'node:assert/strict';
import {correctNames,dropLoops,fillGap,finalLines,findGaps,isInstrumental,readLines} from '../core/song-text.js';
const line=(from,to,text,sure=0.9)=>({from,to,text,sure});

test('heard lines keep Russian words and lose invented credits',()=>{
 const seg=(from,to,text,p=0.8)=>({offsets:{from,to},text,tokens:[{text:'сло',p},{text:'во',p}]});
 const lines=readLines({transcription:[seg(0,4000,'  Синий   лес '),seg(4000,5000,'Редактор субтитров А.Семкин'),seg(5000,6000,' [Музыка]'),seg(6000,7000,' ♪♪')]},10);
 assert.deepEqual(lines.map(l=>[l.from,l.to,l.text]),[[10,14,'Синий лес']]);assert.ok(Math.abs(lines[0].sure-0.8)<1e-9);
});
test('names the program mishears are corrected with their endings',()=>{
 assert.equal(correctNames('Тиберда, Тиберда'),'Теберда, Теберда');assert.equal(correctNames('На плато Росвунчор, плато Развумчор'),'На плато Расвумчорр, плато Расвумчорр');
 assert.equal(correctNames('Синеватая бела лакая и синеватое белолакая'),'Синеватая Белалакая и синеватое Белалакая');assert.equal(correctNames('белая палатка'),'белая палатка');
});
test('a missed opening is found and filled, and doubtful or repeated lines are not added',()=>{
 const lines=[line(0,21,'Короткая строка'),line(30,36,'Припев начинается здесь сразу'),line(36,44,'Вторая строка припева звучит')];
 const [gap,...others]=findGaps(lines,46);assert.deepEqual([gap,others],[{from:0,to:31},[]]);
 const found=[line(2,8,'Первая строка куплета на месте'),line(8,14,'Вторая строка куплета на месте'),line(14,20,'Что-то совсем неясное',0.2),line(29,35,'Припев начинается здесь сразу')];
 assert.deepEqual(fillGap(lines,gap,found).map(l=>l.from),[2,8,30,36]);
 assert.deepEqual(fillGap(lines,gap,[]),lines);
});
test('a stuck line is cut short and instrumental tracks are recognised',()=>{
 assert.equal(dropLoops(Array.from({length:9},(_,i)=>line(i,i+1,'Одно и то же'))).length,2);assert.equal(dropLoops(Array.from({length:3},(_,i)=>line(i,i+1,'Припев'))).length,3);
 assert.deepEqual(finalLines([line(1.6,3,'Тиберда')]),[[2,'Теберда']]);
 assert.ok(isInstrumental('Хибины (инструментальная композиция)'));assert.ok(!isInstrumental('Хибины'));
});
test('capitals are calmed and the author keeps his name',()=>{
 const text=t=>finalLines([{from:0,to:3,text:t,sure:1}])[0][1];
 assert.equal(text('ТИХИЙ ВЕЧЕР, ДОМ'),'Тихий вечер, дом');assert.equal(text('Едет в МГУ'),'Едет в МГУ');
 assert.equal(text('Юрий Висборг и песни Висбора'),'Юрий Визбор и песни Визбора');assert.equal(text('город Висборген'),'город Висборген');
});
