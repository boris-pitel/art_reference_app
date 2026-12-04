import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createTitleGroupCache } from '../core/title-groups.js';
import { normalize } from '../isearch/core.js';
import { queryPhrases } from '../isearch/phrases.js';
import { judgePlotClues, prioritizeSupported } from '../isearch/clue-reranking.js';

const root = new URL('../', import.meta.url);
const fixtures = JSON.parse(await readFile(new URL('experiments/search-ai/cases.json', root), 'utf8'));
const cases = [
  { id: 'mukhtar-en', query: 'russian movie about police dog', movieId: 12453, clues: [['police dog', 'police service dog', 'police canine']] },
  { id: 'mukhtar-ru', query: 'советский фильм про милицейскую собаку', movieId: 12453, clues: [['милицейскую собаку', 'милицейская собака', 'милицейской собаки', 'милицейский питомник']] },
  { id: 'melancholia-planet', query: 'movie about a planet approaching our Earth with catastrophic consequences', movieId: 1891,
    clues: [['planet'], ['earth'], ['heading directly toward', 'heading towards', 'approaching', 'collide', 'collision']] },
  { id: 'some-like-it-hot-jazz', query: 'about group of men running from mafia, they dressed as women and started a jazz band', movieId: 22277,
    clues: [['mob', 'mafia', 'gang', 'gangsters'], ['disguise', 'disguised', 'dressed', 'women'], ['band', 'musicians']] },
  { ...fixtures.find(item => item.id === 'kanal-memory'), clues: [['sewer', 'sewers', 'sewage system', 'sewer system', 'канализация'], ['warsaw', 'варшава', 'варшавы', 'варшаве']] },
  { ...fixtures.find(item => item.id === 'bicycle-thieves-story'), clues: [['bicycle', 'bike'], ['stolen', 'steals', 'stole', 'theft']] },
  { ...fixtures.find(item => item.id === 'rear-window-story'), clues: [['photographer'], ['murder', 'killed', 'killing']] },
  { ...fixtures.find(item => item.id === 'citizen-kane-story'), clues: [['rosebud'], ['reporter', 'journalist']] },
  { id: 'coastal-mystery', query: 'a quiet mystery set on the coast' },
  { id: 'melancholy-mood', query: 'melancholy' },
];
const base = process.argv[2] ?? 'http://127.0.0.1:4320';
const useLuna = base === '--luna';
const archived = useLuna || base === '--archived';
const requested = process.argv[3];
if (requested && !cases.some(({ id }) => id === requested)) throw new Error('Unknown benchmark case: ' + requested);
const apiKey = process.env.OPENAI_API_KEY?.trim();
if (useLuna && !apiKey) throw new Error('Set OPENAI_API_KEY in this terminal before running --luna.');
const catalogue = new DatabaseSync(fileURLToPath(new URL('data/movies.sqlite', root)), { readOnly: true });
const index = new DatabaseSync(fileURLToPath(new URL('data/isearch.sqlite', root)), { readOnly: true });
catalogue.exec('PRAGMA busy_timeout=5000');
index.exec('PRAGMA busy_timeout=5000');
const { workId } = createTitleGroupCache(catalogue)();
const title = catalogue.prepare('SELECT title FROM movies WHERE id=?');
const plots = index.prepare('SELECT excerpt FROM documents WHERE movie_id=?');

function supportChecker(clues, passages) {
  const groups = clues.map(alternatives => alternatives.map(phrase => ` ${normalize(phrase)} `));
  return ({ id }) => passages.get(id).some(passage =>
    groups.every(alternatives => alternatives.some(phrase => passage.includes(phrase))));
}

function inferClue(query, baseline, passages) {
  if (baseline.length < 5) return null;
  const candidates = queryPhrases(query).map(phrase => ({
    phrase,
    hits: baseline.filter(supportChecker([[phrase]], passages)).length,
  }));
  // Use the longest literal phrase first and break ties by selectivity.
  // Abstain when no phrase distinguishes a small portion of the results.
  return candidates
    .filter(({ hits }) => hits > 0 && hits <= baseline.length / 5)
    .sort((a, b) => b.phrase.split(' ').length - a.phrase.split(' ').length || a.hits - b.hits)[0] ?? null;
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

async function loadBaseline(item) {
  if (archived) {
    const file = new URL(`data/ai-search-trial-v4-frozen/${item.id}.json`, root);
    const snapshot = JSON.parse(await readFile(file, 'utf8'));
    if (snapshot.query !== item.query) throw new Error('Archived query differs: ' + item.id);
    return { results: snapshot.baselineResults, indexedAt: snapshot.snapshot.builtAt };
  }
  const url = new URL('/api/isearch', base);
  url.searchParams.set('q', item.query);
  let response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (response.status === 503) {
    await response.arrayBuffer();
    await delay(6000);
    response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'HTTP ' + response.status);
  return data;
}

try {
  const selected = cases.filter(({ id }) => requested ? id === requested : !archived || fixtures.some(item => item.id === id));
  for (const item of selected) {
    const start = performance.now();
    let data;
    try {
      data = await loadBaseline(item);
    } catch (error) {
      console.log(JSON.stringify({ id: item.id, error: error.message }));
      process.exitCode = 1;
      continue;
    }
    const searchMs = archived ? null : Math.round(performance.now() - start);
    const baseline = data.results;
    const rerankStart = performance.now();
    const original = new Map(baseline.map(({ id }) => [id, plots.all(id).map(({ excerpt }) => excerpt)]));
    const passages = new Map([...original].map(([id, texts]) => [id, texts.map(text => ` ${normalize(text)} `)]));
    const supports = item.clues ? supportChecker(item.clues, passages) : null;
    const main = supports ? baseline.filter(supports) : baseline;
    const inferred = inferClue(item.query, baseline, passages);
    const automatic = inferred ? baseline.filter(supportChecker([[inferred.phrase]], passages)) : baseline;
    const evidenceMs = Math.round(performance.now() - rerankStart);
    let model;
    if (useLuna) {
      const start = performance.now();
      const candidates = baseline.slice(0, 80).map(({ id }) => ({
        id, passages: original.get(id).filter(Boolean).slice(0, 3).map(passage => passage.slice(0, 700)),
      })).filter(candidate => candidate.passages.length);
      const supported = new Map();
      for (let i = 0; i < candidates.length; i += 20) {
        for (const [id, strength] of await judgePlotClues(item.query, candidates.slice(i, i + 20), { apiKey })) supported.set(id, strength);
      }
      model = {
        checked: candidates.length, supported: supported.size, ms: Math.round(performance.now() - start),
        ...summarize(prioritizeSupported(baseline, supported), supports, item.movieId),
      };
    }
    console.log(JSON.stringify({
      id: item.id, query: item.query, searchMs, evidenceMs,
      ...(archived ? { archivedIndex: data.indexedAt } : {}),
      baseline: summarize(baseline, supports, item.movieId),
      main: summarize(main, supports, item.movieId),
      showMore: baseline.length - main.length,
      inferred,
      automatic: summarize(automatic, supports, item.movieId),
      automaticShowMore: baseline.length - automatic.length,
      ...(model ? { model } : {}),
    }));
  }
} finally {
  index.close();
  catalogue.close();
}
