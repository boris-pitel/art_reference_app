import test from 'node:test';
import assert from 'node:assert/strict';
import { searchText, compareMovies, countryName } from '../public/catalogue.js';
test('search covers nested details, numbers, providers and accents', () => {
  const text = searchText({title:'Movie',year:1975,cast:'Marisa Berenson',description:'A trickster in high society',genres:['Historical'],languages:['Français'],providers:[{name:'Criterion Channel'}],missing:null});
  for (const word of ['berenson','trickster','historical','francais','criterion','1975']) assert.ok(text.includes(searchText(word)),word);
  assert.equal(text.includes('no-match'),false);
});
test('release years and check dates sort independently with unknown values last', () => {
  const rows=[{title:'Old',year:1924,checked_at:'2026-10-27T12:00:00Z'},{title:'New',year:2024,checked_at:'2026-10-26T12:00:00Z'},{title:'Unknown',year:null,checked_at:null}];
  for(const [order,first] of [['newest','New'],['oldest','Old'],['checked-newest','Old'],['checked-oldest','New']]) {
    const sorted=[...rows].sort((a,b)=>compareMovies(a,b,order));
    assert.equal(sorted[0].title,first); assert.equal(sorted.at(-1).title,'Unknown');
  }
});
test('country filtering groups missing and explicit unknown values without changing known countries',()=>{
 for(const value of [null,undefined,'','  ','unknown',' Unknown '])assert.equal(countryName(value),'unknown');
 assert.equal(countryName('France / Italy'),'France / Italy');
});
