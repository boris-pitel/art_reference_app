import {readFile, writeFile, rename, readdir} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inventory, normalizeSnapshot, scope} from './parse.js';
import {validate} from '../../core/validate.js';
const data = resolve(dirname(fileURLToPath(import.meta.url)), '../../data');
export async function collect(options = []) {
  if (options.length) throw new Error('Filmin collection uses saved browser snapshots; no options expected');
  const root = resolve(data, 'filmin_pt'), catalogue = JSON.parse(await readFile(resolve(root, 'catalogue.json'), 'utf8'));
  const items = inventory(catalogue), records = [], errors = [];
  const indexed = new Map();
  for (const name of await readdir(resolve(root, 'indexed'))) {
    if (!name.endsWith('.json')) continue;
    for (const row of JSON.parse(await readFile(resolve(root, 'indexed', name), 'utf8'))) indexed.set(row.item.url, row);
  }
  const failures = JSON.parse(await readFile(resolve(root, 'indexed-unresolved.json'), 'utf8'));
  const unresolved = new Set(failures.urls);
  for (const item of items) {
    let snapshot = null;
    try { snapshot = JSON.parse(await readFile(resolve(root, 'details', encodeURIComponent(new URL(item.url).pathname) + '.json'), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    snapshot ||= indexed.get(item.url);
    const evidence = !snapshot && unresolved.has(item.url) ? {checkedAt: failures.checkedAt, reason: failures.reason} : null;
    try { records.push(validate([normalizeSnapshot(item, snapshot, evidence)], {id: 'filmin_pt'})[0]); }
    catch (error) { errors.push({url: item.url, title: item.title, error: error.message}); }
  }
  const payload = {providerId: 'filmin_pt', scope, complete: !errors.length && records.length === items.length, expectedTotal: items.length, catalogueCheckedAt: catalogue.checkedAt, finishedAt: new Date().toISOString(), records, errors};
  payload.detailCoverage = records.reduce((counts, row) => { counts[row.detailsStatus] = (counts[row.detailsStatus] || 0) + 1; return counts; }, {});
  payload.detailFailures = records.filter(row => row.detailsStatus === 'catalogue_only').map(row => ({url: row.sourceUrl, reason: row.rawSource.fallbackEvidence.reason}));
  const path = resolve(data, payload.complete ? 'filmin_pt_movies.json' : 'filmin_pt_incomplete.json');
  await writeFile(path + '.tmp', JSON.stringify(payload, null, 2) + '\n'); await rename(path + '.tmp', path);
  if (payload.complete) {
    const fields = ['providerMovieId','title','year','director','country','cast','genres','spokenLanguages','subtitles','runtimeMinutes','description','posterUrl','watchUrl','checkedAt'];
    const quote = value => '"' + String(Array.isArray(value) ? value.join(' / ') : value ?? '').replaceAll('"', '""') + '"';
    await writeFile(resolve(data, 'filmin_pt_movies.csv'), [fields.join(','), ...records.map(r => fields.map(f => quote(r[f])).join(','))].join('\r\n') + '\r\n');
  }
  console.log(`Filmin Portugal: ${records.length}/${items.length} validated; ${errors.length} errors; ${path}`);
  if (errors.length) throw new Error('Filmin export incomplete; finish browser detail collection');
}
