import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createTitleGroupCache } from '../core/title-groups.js';
import { normalize } from '../isearch/core.js';

const root = new URL('../', import.meta.url);
const fixtures = JSON.parse(await readFile(new URL('experiments/search-ai/cases.json', root), 'utf8'));
const cases = [
  { id: 'mukhtar-en', query: 'russian movie about police dog', movieId: 12453, clues: [['police dog', 'police service dog', 'police canine']] },
  { id: 'mukhtar-ru', query: 'советский фильм про милицейскую собаку', movieId: 12453, clues: [['милицейскую собаку', 'милицейская собака', 'милицейской собаки', 'милицейский питомник']] },
  { ...fixtures.find(item => item.id === 'kanal-memory'), clues: [['sewer', 'sewers', 'sewage system', 'sewer system', 'канализация'], ['warsaw', 'варшава', 'варшавы', 'варшаве']] },
  { ...fixtures.find(item => item.id === 'bicycle-thieves-story'), clues: [['bicycle', 'bike'], ['stolen', 'steals', 'stole', 'theft']] },
  { id: 'coastal-mystery', query: 'a quiet mystery set on the coast' },
  { id: 'melancholy-mood', query: 'melancholy' },
];
const base = process.argv[2] ?? 'http://127.0.0.1:4320';
const requested = process.argv[3];
if (requested && !cases.some(({ id }) => id === requested)) throw new Error('Unknown benchmark case: ' + requested);
const catalogue = new DatabaseSync(fileURLToPath(new URL('data/movies.sqlite', root)), { readOnly: true });
const index = new DatabaseSync(fileURLToPath(new URL('data/isearch.sqlite', root)), { readOnly: true });
catalogue.exec('PRAGMA busy_timeout=5000');
index.exec('PRAGMA busy_timeout=5000');
const { workId } = createTitleGroupCache(catalogue)();
const title = catalogue.prepare('SELECT title FROM movies WHERE id=?');
const plots = index.prepare('SELECT excerpt FROM documents WHERE movie_id=?');

function supportChecker(clues) {
  const groups = clues.map(alternatives => alternatives.map(phrase => ` ${normalize(phrase)} `));
  return ({ id }) => plots.all(id).some(({ excerpt }) => {
    const passage = ` ${normalize(excerpt)} `;
    return groups.every(alternatives => alternatives.some(phrase => passage.includes(phrase)));
  });
}

function summarize(rows, supports, movieId) {
  const top = rows.slice(0, 5);
  return {
    count: rows.length,
    ...(movieId ? { targetRank: (rows.findIndex(({ id }) => workId(id) === workId(movieId)) + 1) || null } : {}),
    top: top.map(({ id }) => title.get(id)?.title ?? id),
    ...(supports ? { supportedInTopFive: top.filter(supports).length } : {}),
  };
}

try {
  for (const item of cases.filter(({ id }) => !requested || id === requested)) {
    const start = performance.now();
    const url = new URL('/api/isearch', base);
    url.searchParams.set('q', item.query);
    let response = await fetch(url, { signal: AbortSignal.timeout(90000) });
    if (response.status === 503) {
      await response.arrayBuffer();
      await delay(6000);
      response = await fetch(url, { signal: AbortSignal.timeout(90000) });
    }
    const data = await response.json();
    if (!response.ok) {
      console.log(JSON.stringify({ id: item.id, status: response.status, error: data.error }));
      process.exitCode = 1;
      continue;
    }
    const searchMs = Math.round(performance.now() - start);
    const baseline = data.results;
    const rerankStart = performance.now();
    const supports = item.clues ? supportChecker(item.clues) : null;
    const main = supports ? baseline.filter(supports) : baseline;
    const evidenceMs = Math.round(performance.now() - rerankStart);
    console.log(JSON.stringify({
      id: item.id, query: item.query, searchMs, evidenceMs,
      baseline: summarize(baseline, supports, item.movieId),
      main: summarize(main, supports, item.movieId),
      showMore: baseline.length - main.length,
    }));
  }
} finally {
  index.close();
  catalogue.close();
}
