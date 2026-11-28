import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {normalizeProko,reconcileProko} from '../learning/proko.js';
import {ensureLearning,importCourses,browseCourses} from '../learning/store.js';
const source={type:'course',course_type:'course',id:'fixture',title:'Drawing Basics',slug:'drawing-basics',has_premium_content:true,selling:true,published_lessons_count:10,free_lessons_count:3,duration:3600,description:'<style>.bad{}</style><p>Draw <b>portraits</b> with charcoal.</p><script>bad()</script>',owner:{name:'Test Instructor'},skill_levels:[{name:'beginner'}],captions:[{language:'English'}]};
const stamp='2026-11-01T12:00:00Z';
test('Proko preserves mixed free/paid access and cleans markup without executing provider content',()=>{
 const row=normalizeProko(source,{meta:{full:{total:{total:25}}}},stamp);assert.equal(row.access,'paid');assert.equal(row.freeLessonCount,3);assert.equal(row.price,25);assert.equal(row.currency,'USD');assert.equal(row.description,'Draw portraits with charcoal.');assert.deepEqual(row.instructors,['Test Instructor']);assert.deepEqual(row.captions,['English']);
 assert.equal(normalizeProko({...source,has_premium_content:false,published_lessons_count:0,free_lessons_count:0},{meta:{full:{total:{total:50}}}},stamp).access,'paid');
 assert.equal(normalizeProko(source,{meta:{full:{total:{total:0}}}},stamp).access,'free');
 assert.throws(()=>normalizeProko({...source,free_lessons_count:11},null,stamp),/exceeds/);assert.throws(()=>normalizeProko({...source,type:'bundle'},null,stamp),/Invalid/);
});
test('learning import is idempotent, atomic and independent from the movie catalogue',()=>{
 const db=new DatabaseSync(':memory:');try{ensureLearning(db);db.exec('CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT);INSERT INTO movies VALUES (1,\'Existing movie\')');const provider={id:'proko',name:'Proko',website:'https://www.proko.com/'};const row=normalizeProko(source,null,stamp),free=normalizeProko({...source,id:'free',slug:'free',title:'Free Painting',has_premium_content:false,free_lessons_count:10},null,stamp);
 importCourses(db,provider,[row,free]);importCourses(db,provider,[row,free]);assert.equal(db.prepare('SELECT count(*) n FROM learning_courses').get().n,2);assert.equal(db.prepare('SELECT count(*) n FROM movies').get().n,1);
 assert.equal(browseCourses(db,new URLSearchParams({access:'free'})).total,1);assert.equal(browseCourses(db,new URLSearchParams({access:'free-lessons'})).total,2);assert.equal(browseCourses(db,new URLSearchParams({q:'CHARCOAL',level:'beginner'})).total,2);assert.equal(browseCourses(db,new URLSearchParams({instructor:'Absent'})).total,0);
 const first=browseCourses(db,new URLSearchParams({limit:'1'})),second=browseCourses(db,new URLSearchParams({limit:'1',offset:'1'}));assert.notEqual(first.courses[0].id,second.courses[0].id);assert.equal(first.courses[0].description,undefined);
 assert.throws(()=>importCourses(db,provider,[row,{...free,url:'javascript:bad'}]),/Invalid course URL/);assert.equal(db.prepare('SELECT count(*) n FROM learning_courses').get().n,2);
 }finally{db.close();}
});
test('Proko pagination reconciles all product IDs while excluding duplicate bundles',()=>{
 const page={data:[{type:'course',id:'fixture'},{type:'bundle',id:'bundle'}],meta:{paging:{offset_value:0,total_count:2},courses:{data:[source]}}};assert.equal(reconcileProko([page]).courses.length,1);assert.equal(reconcileProko([page]).excluded.length,1);assert.throws(()=>reconcileProko([{...page,meta:{...page.meta,paging:{offset_value:0,total_count:3}}}]),/Incomplete/);assert.throws(()=>reconcileProko([page,page]),/pagination/);
});
