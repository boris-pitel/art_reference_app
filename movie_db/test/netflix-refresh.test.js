import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseMatch} from '../providers/netflix/refresh.js';
const row={providerMovieId:'movie:42',title:'The Wedding',year:1973,director:'Lütfi Akad',contentType:'film',runtimeMinutes:84,country:'Turkey',description:'Family drama'};
test('verified identity links deterministically when catalogue has duplicate records',()=>assert.equal(chooseMatch(row,[{id:9,externalId:'movie:42'},{id:3,externalId:'movie:42'}]).movieId,3));
test('different directors keep same-title films separate',()=>assert.equal(chooseMatch(row,[{id:1,title:'The Wedding',year:1972,director:'Andrzej Wajda',content_type:'film'}]).newTitle,true));
test('missing directors and conflicting source IDs require review',()=>{
 assert.equal(chooseMatch(row,[{id:1,title:'The Wedding',year:1973,content_type:'film'}]).review,true);
 assert.equal(chooseMatch(row,[{id:1,title:'The Wedding',year:1973,director:'Lütfi Akad',description:row.description,externalId:'movie:99',content_type:'film'}]).review,true);
});
test('matching director plus identical plot accepts a next-year release discrepancy',()=>assert.equal(chooseMatch(row,[{id:1,title:'The Wedding',year:1972,director:'Lütfi Akad',description:row.description,content_type:'film'}]).movieId,1));
test('series title does not merge into a film',()=>assert.equal(chooseMatch({...row,contentType:'series'},[{id:1,title:'The Wedding',year:1973,content_type:'film'}]).newTitle,true));
