import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogueSection,rememberLibraryParams,restoreLibraryParams} from '../public/library-state.js';

test('library tabs restore their own filters and AI clue without overriding direct links', () => {
  const entries = new Map();
  const storage = { getItem: key => entries.get(key), setItem: (key, value) => entries.set(key, value) };
  const account = 'viewer@example.test';
  const tabs = [
    ['description', 'view=description', 'view=description&isearch=hot+brick&country=Poland&maxResults=42'],
    ['catalog-plot', 'view=catalog-plot', 'view=catalog-plot&isearch=police+dog'],
    ['browse', '', 'director=Wajda&provider=criterion'],
    ['to-watch', 'list=to-watch', 'list=to-watch&genre=Drama'],
    ['recommendations', 'list=recommendations', 'list=recommendations&year=1976'],
    ['learning', '', 'q=portraits&level=beginner'],
    ['classical', '', 'q=Bach&category=violin'],
  ];
  for (const [section, , query] of tabs) rememberLibraryParams(account, section, new URLSearchParams(query), storage);
  for (const [section, entry, query] of tabs) {
    const restored = restoreLibraryParams(account, section, new URLSearchParams(entry), storage);
    assert.equal(restored.toString(), query);
  }
  const direct = new URLSearchParams('view=description&isearch=another+clue');
  assert.equal(restoreLibraryParams(account, 'description', direct, storage), direct);
  const movie = new URLSearchParams('movie=7493');
  assert.equal(restoreLibraryParams(account, 'browse', movie, storage), movie);
  assert.equal(restoreLibraryParams('other@example.test', 'description', new URLSearchParams('view=description'), storage).get('isearch'), null);
  assert.equal(catalogueSection(direct), 'description');
  assert.equal(catalogueSection(new URLSearchParams('isearch=legacy+clue')), 'catalog-plot');
});
