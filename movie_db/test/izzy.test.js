import test from 'node:test';
import assert from 'node:assert/strict';
import {host, scope, traverse, collectionFilm, parseDetails} from '../providers/izzy/parse.js';
import {readExport} from '../providers/izzy/index.js';
const card = (id, total = 1) => `<swiper-slide data-card="video_${id}" data-catalog--card-analytics-content-id-value="${id}" data-catalog--card-analytics-content-type-value="video" data-catalog--card-analytics-result-set-size-value="${total}"><a class="card-title" href="/programs/film-${id}">Film</a><span class="badge-item">01:20:03</span></swiper-slide>`;
test('IZZY catalogue totals reconcile and cross-category pagination redirects are rejected', async () => {
  const url = host + '/catalog/search?category_id=1';
  assert.equal((await traverse(url, async () => card(1))).items.length, 1);
  await assert.rejects(traverse(url, async () => card(1, 2)), /Incomplete/);
  await assert.rejects(traverse(url, async () => card(1) + '<turbo-frame src="/catalog/search?category_id=2&amp;page=2"></turbo-frame>'), /scope/);
});
test('IZZY resolves a unique full-film child and never selects an unrelated interview', () => {
  const wrapper = {id: '8', key: 'collection_8', title: 'Film', url: host + '/programs/film', categories: scope};
  const html = '<div data-program-id="8"><div class="content-item"><img src="https://cdn.example/images/programs/11/photo.jpg"><p class="content-item-title">Film</p></div><div class="content-item"><img src="https://cdn.example/images/programs/12/photo.jpg"><p class="content-item-title">Interview</p></div></div>';
  const records = [{id: '11', type: 'video', title: 'Film'}, {id: '12', type: 'video', title: 'Interview'}];
  assert.equal(collectionFilm(html, wrapper, records).id, '11');
  const fallback = collectionFilm(html, {...wrapper, type: 'collection'}, []);
  assert.equal(fallback.id, '11'); assert.equal(fallback.detailId, '8');
  assert.match(collectionFilm(html, {...wrapper, title: 'Other'}, records).excluded.reason, /uniquely/);
  assert.throws(() => collectionFilm(html, {...wrapper, id: '9'}, records), /identity/);
  const multipart = html.replace('>Film</p>', '>Film - Part 1</p>').replace('>Interview</p>', '>Film - Part 2</p>');
  assert.equal(collectionFilm(multipart, wrapper, []).multipart, true);
});
test('IZZY uses production credits rather than catalogue upload dates and preserves missing country', () => {
  const html = '<div data-program-id="11"><ds-modal id="more-details-modal"><div class="flex w-full"><div>Released</div><div>June 2026</div></div><div class="flex w-full"><div>Duration</div><div>01:20:03</div></div><div class="flex w-full"><div>Subtitles</div><div>English, Hebrew</div></div></ds-modal><div id="program_about"><h1>Film</h1><div data-program-details-modal-target="description"><p>Synopsis.</p><p><strong>Director:</strong> A Director<br><strong>Cast:</strong> An Actor<br><strong>Release Year:</strong> 2023</p></div></div></div>';
  const item = {id: '11', title: 'Film', url: host + '/programs/film', posterUrl: 'https://example.com/film.jpg'};
  const row = parseDetails(html, item, '2026-10-27T00:00:00Z');
  assert.equal(row.year, 2023); assert.equal(row.director, 'A Director'); assert.equal(row.cast, 'An Actor'); assert.equal(row.durationSeconds, 4803);
  assert.equal(row.country, null); assert.equal(row.spokenLanguages, null); assert.equal(row.subtitles, 'English, Hebrew'); assert.deepEqual(row.offers, []); assert.equal(row.posterUrl, item.posterUrl);
  assert.equal(parseDetails(html.replace('<strong>Release Year:</strong> 2023', ''), item, '').year, null);
  assert.equal(parseDetails(html.replace('data-program-details-modal-target="description"', 'data-area="about-description"'), item, '').year, 2023);
  assert.throws(() => parseDetails(html, {...item, id: '12'}, ''), /identity/);
});
test('IZZY trial, failed and unreconciled exports cannot be imported', () => {
  const payload = {providerId: 'izzy', scope, complete: true, expectedTotal: 1, records: [{}], excluded: [], collectionReview: [], errors: []};
  assert.equal(readExport(payload, {forImport: true}).length, 1);
  for (const patch of [{complete: false}, {expectedTotal: 2}, {errors: [{}]}, {collectionReview: [{}]}]) assert.throws(() => readExport({...payload, ...patch}, {forImport: true}), /incomplete/);
});
