import test from 'node:test';
import assert from 'node:assert/strict';
import {movieGenres,genreName,directorIndex,directorNames,displayDirectors,matchesDirector,actorNames,actorIndex,displayActors,matchesActor} from '../public/catalogue.js';
test('actor filters group typography, preserve suffixes, and use cast rather than director or plot',()=>{
 const rows=[{cast_text:'Catherine Deneuve, Gérard Depardieu, Robert Downey Jr.'},{cast_text:'Gerard Depardieu; Catherine Deneuve'},{cast_text:null,director:'Catherine Deneuve',description:'Catherine Deneuve'}];
 const index=actorIndex(rows);
 assert.equal(index.size,3);
 assert.deepEqual(actorNames(rows[0]),['Catherine Deneuve','Gérard Depardieu','Robert Downey Jr.']);
 assert.deepEqual(displayActors(rows[1],index),['Gérard Depardieu','Catherine Deneuve']);
 assert.ok(matchesActor(rows[0],'gerard',index));
 assert.ok(matchesActor(rows[1],'Gérard Depardieu',index));
 assert.equal(matchesActor(rows[2],'Catherine Deneuve',index),false);
 assert.equal(matchesActor(rows[0],'Robert Downey Sr.',index),false);
});
test('genre variants share labels while distinct subgenres remain separate',()=>{
 assert.deepEqual(movieGenres({genres_json:JSON.stringify(['Erotic','erotica','Erótico','Erotic Horror'])}),['Erotic','Erotic Horror']);
 assert.deepEqual(movieGenres({genres_json:JSON.stringify(['sci_fi','Sci-Fi','Ficção Científica','Science Fiction'])}),['Science Fiction']);
 assert.deepEqual(movieGenres({genres_json:JSON.stringify(['Independent, Drama','drama','Comédia','Comedy','three'])}),['Independent','Drama','Comedy']);
 assert.equal(genreName('Film noir'),'Film Noir');
 assert.equal(genreName('Nordic Noir'),'Nordic Noir');
 for(const value of ['erotica','sci_fi','spiritual','Faith and Spirituality','Coming of Age','LGBTQ+'])assert.equal(genreName(genreName(value)),genreName(value));
});
test('director suggestions unify typography and split joint credits without fuzzy person matching',()=>{
 const rows=[{director:'Agnés Varda'},{director:'Agnès Varda'},{director:'D.A. Pennebaker'},{director:'Shirley Clarke, D. A. Pennebaker'},{director:'Joel & Ethan Coen'},{director:'John Smith'},{director:'Jon Smith'}];
 const index=directorIndex(rows);
 assert.equal([...index.values()].filter(n=>n==='Agnès Varda').length,1);
 assert.deepEqual(displayDirectors(rows[1],index),['Agnès Varda']);
 assert.ok(matchesDirector(rows[3],'D.A. Pennebaker',index));
 assert.ok(matchesDirector(rows[4],'Ethan Coen',index));
 assert.ok(matchesDirector(rows[0],'Agnes',index));
 assert.equal(matchesDirector(rows[6],'John Smith',index),false);
 assert.deepEqual(directorNames('Richard Leacock, Noel E. Parmentel Jr.'),['Richard Leacock','Noel E. Parmentel Jr.']);
 assert.deepEqual(directorNames('Jan Gogola, ml.'),['Jan Gogola, ml.']);
 assert.deepEqual(directorNames('Alice Rohrwacher, JR'),['Alice Rohrwacher','JR']);
 assert.deepEqual(directorNames('Carlos Saura, Carlos Saura'),['Carlos Saura']);
});
