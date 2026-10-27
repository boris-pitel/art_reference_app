import test from 'node:test';
import assert from 'node:assert/strict';
import {host, categories, filterOrigin, fetchCatalogue, parseDetails} from '../providers/35mm/parse.js';
import {readExport} from '../providers/35mm/index.js';
const envelope = content => ({statusCode: 200, culture: 'en-US', content});
const model = envelope({listView: {loadItemsEndpoint: 'umbraco/api/search', filters: [{field: 'parentID', type: 4, value: {value: [123, 123]}}]}});
const item = {id: '11', playbackId: 42, category: 'feature-films', url: host + '/en/vod/feature-films/test'};
const detail = () => envelope({alias: 'asset', favoriteModel: {id: 11}, atdId: 42, url: item.url, title: 'Test', country: 'Poland', year: '1978', premier: '1979', duration: 95, recordType: 'Video', cast: [{roleName: 'Director', persons: ['A Director']}, {roleName: 'Music', persons: ['Composer']}, {isCast: true, castItems: [{person: 'Actor'}]}], genre: ['', ' Feature film '], language: {sound: [{shortName: 'pol'}], subtitle: [{shortName: 'EN'}]}});
test('35mm requires category filters and an English response', () => {
  assert.match(filterOrigin(model, 'feature-films'), /parentID.4=123%2C123/);
  assert.throws(() => filterOrigin(envelope({listView: {loadItemsEndpoint: 'umbraco/api/search', filters: []}}), ''), /identity filter/);
  assert.throws(() => filterOrigin({...model, culture: 'pl-pl'}, ''), /English/);
});
test('35mm reconciles category totals and rejects missing pages, duplicate IDs and wrong scope', async () => {
  const get = async (url, origin) => {
    if (url.endsWith('content')) return model;
    const category = new URL(origin).pathname.split('/').at(-1), index = categories.indexOf(category);
    return {pageNumber: 1, pageCount: 1, totalItems: 1, records: [{type: 'Asset', favoriteModel: {id: index + 1}, title: 'Test', url: `/en/vod/${category}/test`}]};
  };
  assert.equal((await fetchCatalogue(get)).items.length, 3);
  await assert.rejects(fetchCatalogue(async (url, origin) => {const x = await get(url, origin); return x.records ? {...x, records: []} : x;}), /Incomplete/);
  await assert.rejects(fetchCatalogue(async (url, origin) => {const x = await get(url, origin); if (x.records) x.records[0].favoriteModel.id = 1; return x;}), /across categories/);
  await assert.rejects(fetchCatalogue(async (url, origin) => {const x = await get(url, origin); return x.records ? {...x, pageNumber: 2} : x;}), /pagination/);
});
test('35mm preserves explicit production metadata, role boundaries, units and unknown rights', () => {
  const row = parseDetails(detail(), item, '2026-10-27T00:00:00Z');
  assert.equal(row.year, 1978); assert.equal(row.runtimeMinutes, 95); assert.equal(row.durationSeconds, null);
  assert.equal(row.director, 'A Director'); assert.equal(row.cast, 'Actor'); assert.deepEqual(row.genres, ['Feature film']);
  assert.deepEqual(row.spokenLanguages, ['Polish']); assert.equal(row.subtitles, 'English'); assert.deepEqual(row.offers, []);
  const missing = detail(); missing.content.language = null; assert.equal(parseDetails(missing, item, '').spokenLanguages, null);
  assert.throws(() => parseDetails(detail(), {...item, id: '12'}, ''), /identity/);
  const wrong = detail(); wrong.content.url = 'https://example.com/en/vod/feature-films/test'; assert.throws(() => parseDetails(wrong, item, ''), /host/);
  const series = detail(); series.content.isSeries = true; series.content.alias = 'series'; assert.match(parseDetails(series, item, '').excluded.reason, /standalone/);
  const blank = detail(); blank.content.title = '';
  const metadata = {seo: {metaTitle: 'Official Title', metaData: [{property: 'og:url', content: item.url}]}};
  assert.equal(parseDetails(blank, item, '', metadata).title, 'Official Title');
  assert.throws(() => parseDetails(blank, item, '', {seo: {metaTitle: 'Wrong'}}), /metadata identity/);
});
test('35mm partial exports cannot be imported and exclusions must reconcile', () => {
  const payload = {providerId: '35mm', scope: categories, complete: true, expectedTotal: 1, records: [{}], excluded: [], errors: []};
  assert.equal(readExport(payload, {forImport: true}).length, 1);
  for (const patch of [{complete: false}, {expectedTotal: 2}, {errors: [{}]}]) assert.throws(() => readExport({...payload, ...patch}, {forImport: true}), /incomplete/);
});
