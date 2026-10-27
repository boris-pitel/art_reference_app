import {mkdir, readFile, writeFile, rename} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {scope, sourceUrl, fetchCatalogue, parseDetails} from './parse.js';
import {validate} from '../../core/validate.js';
const data = resolve(dirname(fileURLToPath(import.meta.url)), '../../data'), cache = resolve(data, 'izzy-cache');
async function save(path, value) { await writeFile(path + '.tmp', JSON.stringify(value, null, 2) + '\n'); await rename(path + '.tmp', path); }
export async function collect(options = []) {
  let limit = null, refresh = false;
  for (let i = 0; i < options.length; i++) {
    if (options[i] === '--refresh') refresh = true;
    else if (options[i] === '--limit') { limit = Number(options[++i]); if (!Number.isInteger(limit) || limit < 1) throw new Error('Invalid --limit'); }
    else throw new Error('Unknown IZZY option ' + options[i]);
  }
  await mkdir(cache, {recursive: true}); let nextRequest = 0, cooldown = 0;
  async function get(url, cached = false) {
    sourceUrl(url);
    const path = resolve(cache, createHash('sha256').update(url).digest('hex') + '.json');
    if (cached && !refresh) { try { const value = JSON.parse(await readFile(path, 'utf8')); if (Date.now() - Date.parse(value.checkedAt) < 86400000) return value; } catch {} }
    let error;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const start = Math.max(Date.now(), nextRequest, cooldown); nextRequest = start + 300; await delay(Math.max(0, start - Date.now()));
        const response = await fetch(url, {signal: AbortSignal.timeout(45000), headers: {'User-Agent': 'MovieCatalogue/1.0'}});
        if ([429, 503].includes(response.status)) { const h = response.headers.get('retry-after'); const wait = /^\d+$/.test(h || '') ? Number(h) * 1000 : Date.parse(h) - Date.now(); cooldown = Date.now() + Math.max(15000, Number.isFinite(wait) ? wait : 0); }
        if (!response.ok) throw Object.assign(new Error('IZZY HTTP ' + response.status), {stop: response.status < 500 && response.status !== 429});
        if (response.url !== url) throw Object.assign(new Error('Unexpected IZZY redirect'), {stop: true});
        const value = {url, checkedAt: new Date().toISOString(), html: await response.text()}; await save(path, value); return value;
      } catch (e) { error = e; if (e.stop) break; if (attempt < 3) await delay(Math.max(2000 * 2 ** attempt, cooldown - Date.now())); }
    }
    throw error;
  }
  const catalogue = await fetchCatalogue(async url => (await get(url)).html, (label, total) => console.log(`IZZY ${label}: ${total} listings`));
  await save(resolve(data, 'izzy_catalogue.json'), catalogue);
  console.log(`IZZY resolved ${catalogue.expectedTotal} unique videos; ${catalogue.excluded.length} collections need review`);
  const selected = limit && limit < catalogue.items.length ? Array.from({length: limit}, (_, i) => catalogue.items[Math.floor(i * (catalogue.items.length - 1) / Math.max(1, limit - 1))]) : catalogue.items;
  const rows = new Array(selected.length), errors = [], excluded = []; let cursor = 0, done = 0;
  async function worker() {
    while (cursor < selected.length) {
      const index = cursor++, item = selected[index];
      try {
        const endpoint = item.type === 'collection' ? '/collection_homepage?playlist_position=sidebar' : '/program_content?playlist_position=sidebar';
        const value = await get(item.url + endpoint, true), row = parseDetails(value.html, item, value.checkedAt);
        if (row.excluded) excluded.push(row.excluded); else rows[index] = validate([row], {id: 'izzy'})[0];
      } catch (error) { errors.push({id: item.id, title: item.title, url: item.url, error: error.message}); console.error(`IZZY ${item.id} ${item.title}: ${error.message}`); }
      if (++done % 50 === 0 || done === selected.length) console.log(`IZZY details: ${done}/${selected.length}; errors: ${errors.length}; excluded: ${excluded.length}`);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  const records = rows.filter(Boolean); if (records.length) validate(records, {id: 'izzy'});
  const complete = !limit && !errors.length && !catalogue.excluded.length && records.length + excluded.length === catalogue.expectedTotal;
  const payload = {providerId: 'izzy', scope, complete, expectedTotal: catalogue.expectedTotal, sourceListingCount: catalogue.sourceListingCount, catalogueCheckedAt: catalogue.checkedAt, finishedAt: new Date().toISOString(), records, excluded, collectionReview: catalogue.excluded, errors};
  const output = resolve(data, limit ? 'izzy_sample.json' : complete ? 'izzy_movies.json' : 'izzy_incomplete.json'); await save(output, payload);
  if (complete) {
    const fields = ['providerMovieId', 'title', 'year', 'director', 'country', 'cast', 'genres', 'spokenLanguages', 'subtitles', 'runtimeMinutes', 'description', 'posterUrl', 'watchUrl', 'checkedAt'];
    const quote = value => '"' + String(Array.isArray(value) ? value.join(' / ') : value ?? '').replaceAll('"', '""') + '"';
    await writeFile(resolve(data, 'izzy_movies.csv'), [fields.join(','), ...records.map(row => fields.map(f => quote(row[f])).join(','))].join('\r\n') + '\r\n');
  }
  console.log(`Saved ${records.length} records; complete: ${complete}; ${output}`);
  if (errors.length) throw new Error('IZZY collection incomplete; cached details retained for retry');
}
