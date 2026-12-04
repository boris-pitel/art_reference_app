import { criterionReleaseYear } from './parse.js';
export { collect } from './collect.js';
export const provider = { id: 'criterion', name: 'Criterion Channel', website: 'https://www.criterionchannel.com/' };
export const inputFile = 'data/criterion_movies.json';
export function readExport(payload, { forImport = false } = {}) {
  if (payload?.providerId !== provider.id || !Array.isArray(payload.records)) throw new Error('Invalid Criterion export');
  if (forImport && (!payload.complete || payload.errors?.length || payload.records.length !== payload.expectedTotal)) {
    throw new Error('Criterion export is incomplete. Finish collection before importing.');
  }
  return payload.records;
}
export function normalize(row) { return { ...row, year: criterionReleaseYear(row.providerMovieId, row.year), providerId: provider.id, offers: [] }; }
