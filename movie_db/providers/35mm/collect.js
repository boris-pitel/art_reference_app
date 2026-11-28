import {mkdir, readFile, writeFile, rename} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {api, categories, fetchCatalogue, parseDetails} from './parse.js';
import {validate} from '../../core/validate.js';
const data = resolve(dirname(fileURLToPath(import.meta.url)), '../../data'), cache = resolve(data, '35mm-cache');
async function save(path, value) { await writeFile(path + '.tmp', JSON.stringify(value, null, 2) + '\n'); await rename(path + '.tmp', path); }
export async function collect(options = []) {
  let limit = null, refresh = false;
  for (let i = 0; i < options.length; i++) {
    if (options[i] === '--refresh') refresh = true;
    else if (options[i] === '--limit') { limit = Number(options[++i]); if (!Number.isInteger(limit) || limit < 1) throw new Error('Invalid --limit'); }
    else throw new Error('Unknown 35mm option ' + options[i]);
  }
  await mkdir(cache, {recursive: true}); let nextRequest = 0, cooldown = 0;
  async function get(url, origin, cached = false) {
    if (!url.startsWith(api)) throw new Error('Unexpected 35mm API URL');
    const path = resolve(cache, createHash('sha256').update(url + '\n' + origin).digest('hex') + '.json');
    if (cached && !refresh) { try { const value = JSON.parse(await readFile(path, 'utf8')); if (Date.now() - Date.parse(value.checkedAt) < 86400000) return value; } catch {} }
    let error;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const start = Math.max(Date.now(), nextRequest, cooldown); nextRequest = start + 300; await delay(Math.max(0, start - Date.now()));
        const response = await fetch(url, {signal: AbortSignal.timeout(45000), headers: {'x-origin-url': origin, 'x-language': 'en-us', 'User-Agent': 'MovieCatalogue/1.0'}});
        if ([429, 503].includes(response.status)) { const h = response.headers.get('retry-after'); const wait = /^\d+$/.test(h || '') ? Number(h) * 1000 : Date.parse(h) - Date.now(); cooldown = Date.now() + Math.max(15000, Number.isFinite(wait) ? wait : 0); }
        if (!response.ok) throw Object.assign(new Error('35mm HTTP ' + response.status), {stop: response.status < 500 && response.status !== 429});
        if (response.url !== url) throw Object.assign(new Error('Unexpected 35mm API redirect'), {stop: true});
        const value = {url, origin, checkedAt: new Date().toISOString(), data: await response.json()};
        await save(path, value); return value;
      } catch (e) { error = e; if (e.stop) break; if (attempt < 3) await delay(Math.max(2000 * 2 ** attempt, cooldown - Date.now())); }
    }
    throw error;
  }
  const catalogue = await fetchCatalogue(async (url, origin) => (await get(url, origin)).data, (category, total, pages) => console.log(`35mm ${category}: ${total} entries across ${pages} pages`));
  await save(resolve(data, '35mm_catalogue.json'), catalogue);
  const selected = limit && limit < catalogue.items.length ? Array.from({length: limit}, (_, i) => catalogue.items[Math.floor(i * (catalogue.items.length - 1) / Math.max(1, limit - 1))]) : catalogue.items;
  const rows = new Array(selected.length), errors = [], excluded = []; let cursor = 0, done = 0;
  async function worker() {
    while (cursor < selected.length) {
      const index = cursor++, item = selected[index];
      try {
        const value = await get(api + 'content', item.url, true);
        // The public category can retain a stale asset after its detail is removed.
        if(value.data?.statusCode===404&&value.data?.culture?.toLowerCase()==='en-us'){
          excluded.push({id:item.id,title:item.title,url:item.url,reason:'Official detail API reports 404; stale catalogue entry requires verification'});
          continue;
        }
        const metadata = value.data.content?.title?.trim() ? null : (await get(api + 'content/Meta', item.url, true)).data;
        const row = parseDetails(value.data, item, value.checkedAt, metadata);
        if (row.excluded) excluded.push(row.excluded); else rows[index] = validate([row], {id: '35mm'})[0];
      }
      catch (error) { errors.push({id: item.id, title: item.title, url: item.url, error: error.message}); console.error(`35mm ${item.id} ${item.title}: ${error.message}`); }
      if (++done % 50 === 0 || done === selected.length) console.log(`35mm details: ${done}/${selected.length}; errors: ${errors.length}; excluded: ${excluded.length}`);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  const records = rows.filter(Boolean); if (records.length) validate(records, {id: '35mm'});
  const complete = !limit && !errors.length && records.length + excluded.length === catalogue.expectedTotal;
  const payload = {providerId: '35mm', scope: categories, complete, expectedTotal: catalogue.expectedTotal, catalogueCheckedAt: catalogue.checkedAt, finishedAt: new Date().toISOString(), records, excluded, errors};
  const output = resolve(data, limit ? '35mm_sample.json' : complete ? '35mm_movies.json' : '35mm_incomplete.json'); await save(output, payload);
  if (complete) {
    const fields = ['providerMovieId', 'title', 'year', 'director', 'country', 'cast', 'genres', 'spokenLanguages', 'subtitles', 'runtimeMinutes', 'description', 'posterUrl', 'watchUrl', 'checkedAt'];
    const quote = value => '"' + String(Array.isArray(value) ? value.join(' / ') : value ?? '').replaceAll('"', '""') + '"';
    await writeFile(resolve(data, '35mm_movies.csv'), [fields.join(','), ...records.map(row => fields.map(f => quote(row[f])).join(','))].join('\r\n') + '\r\n');
  }
  console.log(`Saved ${records.length} records; complete: ${complete}; ${output}`);
  if (errors.length) throw new Error('35mm collection incomplete; cached details retained for retry');
}
