import test from 'node:test';
import assert from 'node:assert/strict';
import {styles,styleDirectors,matchesStyle,selectedStyleDirectors} from '../public/styles.js';
import {directorKey} from '../public/catalogue.js';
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
test('Georgian cinema lists each director once, with notes, under every catalogue spelling',()=>{
 const style=styles.find(s=>s.id==='georgian-cinema'),names=styleDirectors(style);
 assert.equal(names.length,23);
 assert.equal(new Set(names.map(directorKey)).size,23);
 assert.deepEqual(Object.keys(style.directorNotes),names);
 for(const director of ['Eldar Shengalaia','Aleksandre Koberidze','Salome Jashi','Georgi Daneliya','Sergei Paradjanov','Nikolai Shengelaia','Eldar Shengelaia and Tamaz Meliava','Nana Ekvtimishvili & Simon Groß','Данелия Георгий, Таланкин Игорь','Калатозов Михаил','Сахаров Алексей, Шенгелая Эльдар'])assert.equal(matchesStyle({id:1,director},'georgian-cinema',''),true,director);
 assert.equal(matchesStyle({id:1,director:'Levan Akin'},'georgian-cinema',''),false);
});
