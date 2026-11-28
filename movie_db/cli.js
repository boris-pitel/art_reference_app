import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { providers } from './providers/index.js';
import { openDatabase, importMovies } from './core/database.js';
import { validate } from './core/validate.js';
import { enrich } from './enrichment/run.js';

const root = dirname(fileURLToPath(import.meta.url));
try {
  const [command, providerId, ...options] = process.argv.slice(2);
  if (!['collect', 'validate', 'import', 'enrich'].includes(command) || !providerId) throw new Error('Usage: node cli.js collect|validate|import|enrich PROVIDER [options]');
  function option(name, fallback) {
    const index = options.indexOf(name);
    if (index < 0) return fallback;
    if (!options[index + 1] || options[index + 1].startsWith('--')) throw new Error(`Missing value for ${name}`);
    return resolve(options[index + 1]);
  }
  const adapter = providers[providerId];
  const canonical = options.includes('--canonical');
  if (providerId === 'netflix' && ['validate', 'import'].includes(command)) {
    throw new Error('Use node cli.js collect netflix [--apply] to check availability and exclude existing films');
  }
  if (!adapter && !canonical && !(command==='enrich'&&providerId==='all')) throw new Error(`Unknown provider: ${providerId}`);
  if (command === 'enrich') { await enrich(providerId,options,root); }
  else if (command === 'collect') {
    if (!adapter) throw new Error('Collection requires a registered provider adapter');
    if (adapter.collect) { await adapter.collect(options); }
    else {
    for (const script of ['collect.ps1', 'enrich.ps1']) {
      const result = spawnSync('pwsh', ['-NoProfile', '-File', resolve(root, 'providers', providerId, script)], { stdio: 'inherit' });
      if (result.error || result.status !== 0) throw result.error || new Error(`${script} failed`);
    }
    }
  } else {
    const input = option('--input', adapter ? resolve(root, adapter.inputFile) : null);
    if (!input) throw new Error('--input is required for an unregistered canonical provider');
    const raw = JSON.parse(readFileSync(input, 'utf8').replace(/^\uFEFF/, ''));
    const provider = adapter?.provider || { id: providerId, name: providerId, website: '' };
    const records = !canonical && adapter.readExport ? adapter.readExport(raw, { forImport: command === 'import' }) : raw;
    const rows = canonical ? records : records.map(adapter.normalize);
    validate(rows, provider);
    if (command === 'validate') console.log(`Valid: ${rows.length} ${providerId} records`);
    else {
      const path = option('--db', resolve(root, 'data/movies.sqlite'));
      mkdirSync(dirname(path), { recursive: true });
      const db = openDatabase(path);
      try { console.log(JSON.stringify({ database: path, ...importMovies(db, provider, rows, adapter?.importOptions?.(db)) }, null, 2)); }
      finally { db.close(); }
    }
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
