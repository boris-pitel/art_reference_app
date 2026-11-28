import {mkdir, readFile, writeFile, rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {catalogueUrl, parseCatalogue, parseFilm, provider} from './parse.js';
import {validate} from '../../core/validate.js';
import {enrichRecords} from './enrich.js';

export async function collect(options = []) {
  if (options.some(option => !['--cached','--enrich'].includes(option))) throw new Error('Supported Azbyka options are --cached and --enrich');
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const cache = resolve(root, 'data/azbyka');
  await mkdir(cache, {recursive:true});
  const cached = options.includes('--cached');
  const checkedAt = cached ? JSON.parse(await readFile(resolve(root, 'data/azbyka_movies.json'), 'utf8')).checkedAt : new Date().toISOString();
  async function get(url, file) {
    const path = resolve(cache, file);
    if (cached) return readFile(path, 'utf8');
    const response = await fetch(url, {signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw new Error('Azbyka HTTP ' + response.status);
    const html = await response.text();
    await writeFile(path, html);
    return html;
  }
  const queue = [catalogueUrl], pages = new Set(), items = new Map();
  while (queue.length) {
    const url = queue.shift();
    if (pages.has(url)) continue;
    pages.add(url);
    const parsed = parseCatalogue(await get(url, 'catalogue-' + (url.match(/page\/(\d+)/)?.[1] || '1') + '.html'));
    for (const item of parsed.items) items.set(item.url, item);
    queue.push(...parsed.pages.filter(page => !pages.has(page)));
    if (pages.size > 100) throw new Error('Unexpected Azbyka pagination');
  }
  const records = [], excluded = [], errors = [], links = [...items.values()];
  let cursor = 0;
  await Promise.all(Array.from({length:4}, async () => {
    while (cursor < links.length) {
      const item = links[cursor++];
      try {
        const slug = new URL(item.url).pathname.split('/').filter(Boolean).at(-1);
        const row = parseFilm(await get(item.url, slug + '.html'), item.url, checkedAt);
        if (row.excluded) excluded.push(row);
        else records.push(validate([row], provider)[0]);
      } catch (error) { errors.push({...item, error:error.message}); }
    }
  }));
  records.sort((a,b) => a.title.localeCompare(b.title));
  const identityReview = options.includes('--enrich') ? await enrichRecords(records, root) : [];
  const payload = {providerId:provider.id, scope:'feature-film-category', complete:!errors.length,
    checkedAt, expectedTotal:items.size, pages:pages.size, records, excluded, errors, identityReview};
  const output = resolve(root, 'data/azbyka_movies.json');
  await writeFile(output + '.tmp', JSON.stringify(payload, null, 2));
  await rename(output + '.tmp', output);
  console.log(JSON.stringify({records:records.length, excluded, errors, identityReview}, null, 2));
  if (errors.length) throw new Error('Azbyka collection has unresolved errors');
  return payload;
}
