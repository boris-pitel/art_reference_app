import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from '../core/database.js';
import {createBrowserCatalogue} from '../core/browse.js';
import {directorKey} from '../public/catalogue.js';
import {ensureDirectors,syncDirectors,directorMovieIds,directorSuggestions,russianDirectorMovieIds} from '../core/directors.js';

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

test('a director typed in Russian is found under Russian and English credits',()=>{
 const db=openDatabase(':memory:');try{
  const add=db.prepare('INSERT INTO movies(id,title,director) VALUES(?,?,?)');
  [[1,'Mirror','Andrei Tarkovsky'],[2,'Зеркало','Тарковский Андрей'],[3,'Heart','Rustam Khamdamov; Inessa Kiseleva'],[4,'Reports','Vasily Shukshin'],[5,'Fanny','Ingmar Bergman'],[6,'Poems','Arseny Tarkovsky']].forEach(row=>add.run(...row));
  const browser=createBrowserCatalogue(db),find=director=>browser.browse(new URLSearchParams({director})).movies.map(movie=>movie.id).sort();
  assert.deepEqual(find('Тарковский'),[1,2,6]);
  assert.deepEqual(find('Тарковский Андрей'),[1,2]);
  assert.deepEqual(find('Андрей Тарковский').includes(1),true);
  assert.deepEqual(find('Хамдамов'),[3]);
  assert.deepEqual(find('киселёва'),[3]);
  assert.deepEqual(find('шукшин'),[4]);
  assert.deepEqual(find('Andrei Tarkovsky'),[1]);
  assert.deepEqual(find('Bergman'),[5]);
  assert.equal(russianDirectorMovieIds(db,'Bergman').size,0);
  assert.ok(directorSuggestions(db,'Шукш').includes('Vasily Shukshin'));
 }finally{db.close();}
});

test('Mosfilm\'s Рязанов Эльдар and Eldar Ryazanov are one director, shown in English',()=>{
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT,year INTEGER,director TEXT);INSERT INTO movies VALUES(1,'Гараж',1979,'Рязанов Эльдар'),(2,'Служебный роман',1977,'Рязанов Эльдар'),(3,'Beware of the Car!',1966,'Eldar Ryazanov')");
 ensureDirectors(db);syncDirectors(db);
 const people=db.prepare('SELECT name,movie_count FROM directors WHERE movie_count>0').all().map(p=>({...p}));
 assert.deepEqual(people,[{name:'Eldar Ryazanov',movie_count:3}]);
 for(const typed of ['Рязанов','Эльдар Рязанов','Рязанов Эльдар','Ryazanov','Riazanov'])assert.deepEqual(directorSuggestions(db,typed),['Eldar Ryazanov'],typed);
 db.close();
});
