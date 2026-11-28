import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fetchCatalogue, parseDetails, catalogueOnly } from './parse.js';
import { validate } from '../../core/validate.js';

const data = resolve(dirname(fileURLToPath(import.meta.url)), '../../data');
async function save(path, value) {
  await writeFile(path + '.tmp', JSON.stringify(value, null, 2) + '\n');
  await rename(path + '.tmp', path);
}
export async function request(url, asJson = false) {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(45000), headers: { 'User-Agent': 'MovieCatalogue/1.0 (local personal catalogue)' } });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status} for ${url}`);
        error.status = response.status;
        error.retry = response.status === 429 || response.status >= 500;
        error.retryAfter = Math.min(60000, (Number(response.headers.get('retry-after')) || 0) * 1000);
        throw error;
      }
      if (response.url.includes('/geo-block')) throw Object.assign(new Error('Criterion region block'), { retry: false });
      const text = await response.text();
      if (/not currently available in your location|<title>Geo Block/i.test(text)) throw Object.assign(new Error('Criterion region block'), { retry: false });
      return asJson ? JSON.parse(text) : text;
    } catch (error) {
      last = error;
      if (error.retry === false || attempt === 3) break;
      await delay(Math.max(error.retryAfter || 0, 1000 * 2 ** attempt));
    }
  }
  throw last;
}

export async function collect(options = []) {
  const allowed = new Set(['--limit', '--refresh']);
  let limit = null, refresh = false;
  for (let index = 0; index < options.length; index++) {
    const flag = options[index];
    if (!allowed.has(flag)) throw new Error(`Unknown collection option: ${flag}`);
    if (flag === '--refresh') refresh = true;
    if (flag === '--limit') { limit = Number(options[++index]); if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit must be a positive integer'); }
  }
  await mkdir(resolve(data, 'criterion-cache'), { recursive: true });
  const startedAt = new Date().toISOString();
  const { items, total } = await fetchCatalogue(async key => {
    const params = new URLSearchParams({ page_limit: '60' });
    if (key != null) params.set('pagination_key', key);
    const page = await request(`https://www.criterionchannel.com/api/all-films/results?${params}`, true);
    await delay(150);
    return page;
  }, (count, expected) => console.log(`Catalogue: ${count}/${expected}`));
  await save(resolve(data, 'criterion_catalogue.json'), { checkedAt: startedAt, total, items });
  // Spread a small trial across the catalogue rather than testing only adjacent titles.
  const selected = limit && limit < items.length ? Array.from({ length: limit }, (_, index) => items[Math.floor(index * (items.length - 1) / Math.max(1, limit - 1))]) : items;
  const records = new Array(selected.length), errors = [];
  let cursor = 0, done = 0, fatal = false;
  async function worker() {
    while (cursor < selected.length && !fatal) {
      const index = cursor++, item = selected[index], path = resolve(data, 'criterion-cache', item.mediaid + '.json');
      try {
        let cached;
        if (!refresh) { try { cached = JSON.parse(await readFile(path, 'utf8')); } catch {} }
        if (cached && Date.now() - Date.parse(cached.checkedAt) < 24 * 60 * 60 * 1000 && cached.providerMovieId === item.mediaid) {
          records[index] = { ...cached, rawSource: { ...cached.rawSource, catalogue: item } };
        } else {
          const route = item.contentType === 'series' ? 'series' : 'films';
          let record;
          try {
            const html = await request(`https://www.criterionchannel.com/${route}/${encodeURIComponent(item.mediaid)}`);
            record = parseDetails(html, item, new Date().toISOString());
          } catch (error) {
            if (error.status !== 404) throw error;
            record = catalogueOnly(item, new Date().toISOString());
          }
          validate([record], { id: 'criterion' });
          await save(path, record); records[index] = record;
          await delay(200);
        }
      } catch (error) {
        errors.push({ mediaid: item.mediaid, title: item.title, error: error.message });
        console.error(`Detail failed: ${item.mediaid} (${item.title}): ${error.message}`);
        if (/region block/.test(error.message)) fatal = true;
      }
      done++;
      if (done % 50 === 0 || done === selected.length) console.log(`Details: ${done}/${selected.length}; errors: ${errors.length}`);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  const valid = records.filter(Boolean);
  if (valid.length) validate(valid, { id: 'criterion' });
  const payload = { providerId: 'criterion', sourceUrl: 'https://www.criterionchannel.com/all-films', market: 'observed-default',
    startedAt, finishedAt: new Date().toISOString(), expectedTotal: total, catalogueCount: items.length,
    complete: !limit && errors.length === 0 && valid.length === total,
    detailCount: valid.filter(row => row.detailsStatus === 'ok').length,
    catalogueOnlyCount: valid.filter(row => row.detailsStatus.startsWith('catalogue_only')).length,
    records: valid, errors };
  const output = resolve(data, limit ? 'criterion_sample.json' : payload.complete ? 'criterion_movies.json' : 'criterion_incomplete.json');
  await save(output, payload);
  if (payload.complete) {
    const headers = ['providerMovieId','title','year','director','country','runtimeMinutes','durationSeconds','genres','spokenLanguages','subtitles','cast','description','posterUrl','watchUrl','sourceUrl','detailsStatus','checkedAt'];
    const csv = [headers.join(','), ...valid.map(row => headers.map(field => '"' + String(Array.isArray(row[field]) ? row[field].join(' / ') : row[field] ?? '').replaceAll('"','""') + '"').join(','))].join('\r\n') + '\r\n';
    await writeFile(resolve(data, 'criterion_movies.csv'), csv);
  }
  console.log(`Saved ${valid.length} records to ${output}; complete: ${payload.complete}`);
  if (errors.length) throw new Error(`${errors.length} details failed; checkpoints saved. Run again to resume. See ${output}`);
}
