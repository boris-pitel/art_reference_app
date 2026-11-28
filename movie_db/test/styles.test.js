import test from 'node:test';
import assert from 'node:assert/strict';
import {styles,styleDirectors,matchesStyle,selectedStyleDirectors} from '../public/styles.js';
import {filterMovies} from '../isearch/core.js';
test('style directors support accents, co-directors, subsets and empty selection',()=>{
 const movie={id:1,director:'Eric Rohmer, Jean-Luc Godard',providers:[{id:'criterion'}]};
 assert.equal(matchesStyle(movie,'french-new-wave',''),true);
 assert.equal(matchesStyle(movie,'french-new-wave','ericrohmer'),true);
 assert.equal(matchesStyle(movie,'french-new-wave','agnesvarda'),false);
 assert.equal(matchesStyle(movie,'french-new-wave','none'),false);
 assert.equal(matchesStyle(movie,'','none'),true);
 assert.deepEqual(selectedStyleDirectors('french-new-wave','agnesvarda'),['Agnès Varda']);
 assert.equal(styleDirectors(styles[0]).length,25);
 assert.equal(new Set(styleDirectors(styles[0])).size,25);
 assert.deepEqual(filterMovies([movie],{style:'french-new-wave',styleDirectors:'ericrohmer',provider:'criterion'}),[movie]);
 assert.deepEqual(filterMovies([movie],{style:'french-new-wave',styleDirectors:'none'}),[]);
});
