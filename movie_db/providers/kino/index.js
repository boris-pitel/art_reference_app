export { collect } from './collect.js';
export const provider = { id: 'kino', name: 'Kino Film Collection', website: 'https://kinofilmcollection.com/' };
export const inputFile = 'data/kino_movies.json';
export function readExport(payload, { forImport = false } = {}) {
  if (payload?.providerId !== 'kino' || !Array.isArray(payload.records)) throw new Error('Invalid Kino export');
  if (forImport && (!payload.complete || payload.errors?.length || payload.expectedTotal !== payload.records.length)) throw new Error('Kino export is incomplete; finish collection before import');
  return payload.records;
}
export function normalize(row) { return { ...row, providerId: 'kino', offers: [] }; }
