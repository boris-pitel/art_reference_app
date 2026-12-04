import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTitleGroupCache, uniqueWorks } from '../core/title-groups.js';
import { checkPlotCandidates, plotCheckCandidates, prioritizeSupported } from '../isearch/clue-reranking.js';
import { createIntelligentSearch } from '../isearch/service.js';

const cases = [
  { id: 'melancholia', title: 'Melancholia', year: 2011, hint: 'movie about a planet approaching our Earth with catastrophic consequences' },
  { id: 'some-like-it-hot', title: 'Some Like It Hot', year: 1959, hint: 'about group of men running from mafia, they dressed as women and started a jazz band' },
  { id: 'do-the-right-thing', title: 'Do the Right Thing', year: 1989, hint: 'about very hot day in brooklyn where conflict between local pizza owner and group of young black people grows into riot' },
];
const models = ['gpt-6-luna', 'gpt-6.1-terra'];
const apiKey = process.env.OPENAI_API_KEY?.trim();
const dryRun = process.argv.includes('--dry-run');
const requested = process.argv.slice(2).find(arg => !arg.startsWith('--'));
if (requested && !cases.some(item => item.id === requested)) throw new Error('Unknown benchmark case: ' + requested);
if (!dryRun && !apiKey) {
  console.error('Set OPENAI_API_KEY in this terminal before running the comparison.');
  process.exitCode = 1;
} else {
  const data = fileURLToPath(new URL('../data/', import.meta.url));
  const databasePath = resolve(data, 'movies.sqlite');
  const db = new DatabaseSync(databasePath, { readOnly: true });
  const search = createIntelligentSearch(resolve(data, 'isearch.sqlite'), { cataloguePath: databasePath });
  try {
    db.exec('PRAGMA busy_timeout=5000');
    const { workId } = createTitleGroupCache(db)();
    const movies = db.prepare('SELECT id,title,year,country FROM movies ORDER BY id').all();
    const byId = new Map(movies.map(movie => [movie.id, movie]));
    for (const item of cases.filter(item => !requested || item.id === requested)) {
      let candidates, targets;
      try {
        targets = new Set(movies.filter(movie => movie.title === item.title && movie.year === item.year).map(movie => workId(movie.id)));
        if (!targets.size) throw new Error('Expected film is missing from the local catalog');
        const result = await search.search(item.hint, movies.map(movie => ({ ...movie, workId: workId(movie.id) })), { plotClues: true });
        ({ candidates } = plotCheckCandidates(db, uniqueWorks(result.results, workId), result.plotClues ?? [], workId));
        const targetCandidate = candidates.some(row => targets.has(workId(row.id)));
        console.log(JSON.stringify({ id: item.id, checked: candidates.length, targetCandidate }));
      } catch (error) {
        console.log(JSON.stringify({ id: item.id, error: error.message }));
        process.exitCode = 1;
        continue;
      }
      if (dryRun) continue;
      for (const model of models) {
        const started = performance.now();
        try {
          const { support, unchecked } = await checkPlotCandidates(item.hint, candidates, { apiKey, model });
          const ranked = prioritizeSupported(candidates, support).filter(row => support.has(row.id));
          const rank = ranked.findIndex(row => targets.has(workId(row.id))) + 1;
          const top = ranked.slice(0, 8).map(({ id }) => ({
            title: byId.get(id).title, year: byId.get(id).year, strength: support.get(id) === 2 ? 'full' : 'partial',
          }));
          console.log(JSON.stringify({ id: item.id, model, rank: rank || null, checked: candidates.length - unchecked, unchecked, supported: ranked.length,
            full: [...support.values()].filter(score => score === 2).length,
            ms: Math.round(performance.now() - started), top }));
        } catch (error) {
          console.log(JSON.stringify({ id: item.id, model, error: error.message }));
          process.exitCode = 1;
        }
      }
    }
  } finally {
    search.close();
    db.close();
  }
}
