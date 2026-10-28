import test from 'node:test';import assert from 'node:assert/strict';import {classifySupplement} from '../providers/mhz_choice/classification.js';
test('thematic episode cards map to their already represented series without classifying unlabelled videos',()=>{
 const titles=[{id:'1',type:'series',title:'Murder In',url:'https://watch.mhzchoice.com/murder-in'},{id:'2',type:'series',title:'Perfect Murders',url:'https://watch.mhzchoice.com/perfect-murders'}];
 assert.equal(classifySupplement({id:'20',title:"Murder In... Murder at Land's End"},titles).parentSeriesId,'1');assert.equal(classifySupplement({id:'21',title:'Perfect Murders: Master of Crime'},titles).parentSeriesId,'2');assert.equal(classifySupplement({id:'22',title:'A Standalone Documentary'},titles),null);
});
test('reviewed episode classifications require exact source ID, title and represented parent',()=>{
 const item={id:'57145',title:'Academic Crime'},titles=[{id:'2361',type:'series',title:'Don Matteo'}];
 assert.equal(classifySupplement(item,titles).parentSeriesId,'2361');assert.equal(classifySupplement({...item,title:'Another Film'},titles),null);assert.equal(classifySupplement(item,[]),null);
});
