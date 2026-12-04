import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { indexMovies } from '../../isearch/update-movies.js';
import { prepareRetrieval } from '../../scripts/build-isearch-retrieval.js';

const databasePath = fileURLToPath(new URL('../../data/movies.sqlite', import.meta.url));
const indexPath = fileURLToPath(new URL('../../data/isearch.sqlite', import.meta.url));

export async function indexNetflixPlots({ required = false } = {}) {
  if (!existsSync(indexPath)) {
    const message = 'Netflix catalogue saved. Build the local I-search index to make its plots searchable.';
    if (required) throw new Error(message);
    console.log(message);
    return { pending: true };
  }
  const db = new DatabaseSync(databasePath, { readOnly: true });
  let ids;
  try {
    db.exec('PRAGMA busy_timeout=10000');
    ids = db.prepare(`SELECT DISTINCT m.id FROM provider_movies p JOIN movies m ON m.id=p.movie_id
      WHERE p.provider_id='netflix' AND trim(m.description)<>'' ORDER BY m.id`).all().map(row => row.id);
  } finally {
    db.close();
  }
  if (!ids.length) return { titles: 0, indexed: 0, removed: 0 };
  const result = await indexMovies({ databasePath, indexPath, movieIds: ids, onProgress(done,total) {
    if(done===total||done%256===0) console.log(`Embedded ${done}/${total} Netflix plot passages.`);
  } });
  console.log(JSON.stringify(result));
  // Also recover an interrupted cache build when all catalogue plots already match.
  const retrieval = prepareRetrieval(indexPath);
  return { ...result, retrieval };
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  console.log(JSON.stringify(await indexNetflixPlots({ required: true })));
}
