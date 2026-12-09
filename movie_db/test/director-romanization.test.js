import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {directorKey} from '../public/catalogue.js';
import {ensureDirectors,syncDirectors,directorMovieIds,directorSuggestions} from '../core/directors.js';

test('director keys merge Russian romanizations only',()=>{
 for(const [a,b] of [['Andrey Zvyagintsev','Andrei Zviagintsev'],['Sergey Dvortsevoy','Sergei Dvortsevoy'],['Aleksei German','Alexei German'],
  ['Andrei Tarkovsky','Andrei Tarkovskiy'],['Vasily Rovensky','Vasiliy Rovenskiy'],['Ilya Maksimov','Ilya Maximov'],['Yevgeny Bauer','Evgeni Bauer'],['Yakov Protazanov','Iakov Protazanov']])
  assert.equal(directorKey(a),directorKey(b),`${a} = ${b}`);
 for(const [a,b] of [['Brian Wilson','Bryan Wilson'],['Zhang Li','Zhang Lei'],['Zachary Levi','Zachary Levy'],['Albert H. Kelley','Albert H. Kelly']])
  assert.notEqual(directorKey(a),directorKey(b),`${a} ≠ ${b}`);
});

test('the director index rebuilds once and finds every spelling',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT,director TEXT)');
 const add=db.prepare('INSERT INTO movies VALUES(?,?,?)');
 add.run(1,'Elena','Andrei Zvyagintsev');add.run(2,'Loveless','Andrey Zvyagintsev');add.run(3,'Other','Bryan Wilson');
 ensureDirectors(db);syncDirectors(db);
 assert.deepEqual([...directorMovieIds(db,'Andrey Zvyagintsev')].sort(),[1,2]);
 assert.deepEqual([...directorMovieIds(db,'Andrei Zviagintsev')].sort(),[1,2]);
 assert.equal(directorMovieIds(db,'Brian Wilson'),null);
 assert.equal(directorSuggestions(db,'Andre').length,1);
 assert.equal(directorSuggestions(db,'zvyag').length,1);
 // A pre-version-2 index is rebuilt from the movies table.
 db.exec('UPDATE director_key_state SET version=1');ensureDirectors(db);syncDirectors(db);
 assert.deepEqual([...directorMovieIds(db,'Andrei Zvyagintsev')].sort(),[1,2]);
});
