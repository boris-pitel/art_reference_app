import {scope} from './parse.js';
export {collect} from './collect.js';
export const provider = {id: 'izzy', name: 'IZZY TV', website: 'https://streamisrael.tv/catalog'};
export const inputFile = 'data/izzy_movies.json';
export function readExport(payload, {forImport = false} = {}) {
  if (payload?.providerId !== 'izzy' || JSON.stringify(payload.scope) !== JSON.stringify(scope) || !Array.isArray(payload.records)) throw new Error('Invalid IZZY film export');
  if (forImport && (payload.complete !== true || !Array.isArray(payload.errors) || payload.errors.length || !Array.isArray(payload.excluded) || !Array.isArray(payload.collectionReview) || payload.collectionReview.length || payload.expectedTotal !== payload.records.length + payload.excluded.length)) throw new Error('IZZY export incomplete');
  return payload.records;
}
export const normalize = row => ({...row, providerId: 'izzy', offers: []});
