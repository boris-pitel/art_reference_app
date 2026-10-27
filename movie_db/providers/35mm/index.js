import {categories} from './parse.js';
export {collect} from './collect.js';
export const provider = {id: '35mm', name: '35mm.online', website: 'https://35mm.online/en'};
export const inputFile = 'data/35mm_movies.json';
export function readExport(payload, {forImport = false} = {}) {
  if (payload?.providerId !== '35mm' || JSON.stringify(payload.scope) !== JSON.stringify(categories) || !Array.isArray(payload.records)) throw new Error('Invalid 35mm film export');
  if (forImport && (payload.complete !== true || !Array.isArray(payload.errors) || payload.errors.length || !Array.isArray(payload.excluded) || payload.expectedTotal !== payload.records.length + payload.excluded.length)) throw new Error('35mm export incomplete');
  return payload.records;
}
export const normalize = row => ({...row, providerId: '35mm', offers: []});
