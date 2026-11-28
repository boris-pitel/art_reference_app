import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../core/database.js';
import {createCategories} from '../core/categories.js';
test('categories store each work once across alternate listings and remove every old listing of that work',()=>{
 const db=openDatabase(':memory:');for(const id of [1,2,3])db.prepare('INSERT INTO movies(id,title) VALUES(?,?)').run(id,'Film '+id);
 const categories=createCategories(db),groups={workId:id=>id===2?1:id,members:id=>id===1||id===2?[1,2]:[3]},category=categories.create('owner','Bond');
 assert.deepEqual(categories.add('owner',category.id,[1,2,3],groups),{added:2,total:2});
 assert.equal(categories.list('owner',groups)[0].count,2);
 categories.remove('owner',category.id,[2],groups);assert.deepEqual(categories.ids('owner',category.id),[3]);
 assert.throws(()=>categories.ids('other',category.id),{statusCode:404});
 db.close();
});
