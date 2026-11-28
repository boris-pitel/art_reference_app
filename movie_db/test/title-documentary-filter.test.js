import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesTitle,isDocumentary} from '../public/catalogue.js';
import {filterMovies} from '../isearch/core.js';
const rows=[{id:1,title:'Café Society',director:'Painter Director',description:'The life of an artist.',genres_json:'["Comedy","Drama"]'},
 {id:2,title:'Portrait',description:'The life of an artist.',genres_json:'["Biographical Documentary","Drama"]'},
 {id:3,title:'A Story',genres_json:'["Docudrama"]'},
 {id:4,title:'Unknown Type',genres_json:null}];
test('regular search matches titles with case/accent normalization, never plot, director or genre',()=>{assert.equal(matchesTitle(rows[0],'CAFE'),true);for(const term of ['painter','artist','comedy'])assert.equal(matchesTitle(rows[0],term),false);assert.deepEqual(filterMovies(rows,{search:'artist'}),[]);assert.deepEqual(filterMovies(rows,{search:'portrait'}).map(m=>m.id),[2]);});
test('documentary exclusion handles mixed and documentary subgenres and preserves unknown genres',()=>{assert.equal(isDocumentary(rows[1]),true);assert.equal(isDocumentary({genres_json:'["Music Documentary"]'}),true);assert.equal(isDocumentary(rows[2]),false);assert.deepEqual(filterMovies(rows,{excludeDocumentaries:'1'}).map(m=>m.id),[1,3,4]);assert.deepEqual(filterMovies(rows,{excludeDocumentaries:'0'}).map(m=>m.id),[1,2,3,4]);assert.deepEqual(filterMovies(rows,{excludeDocumentaries:'1',search:'portrait'}),[]);assert.deepEqual(filterMovies(rows,{excludeDocumentaries:'1',genre:'Drama'}).map(m=>m.id),[1]);});
