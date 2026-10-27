import {scope} from './parse.js';
export {collect} from './collect.js';
export const provider = {id: 'filmin_pt', name: 'Filmin Portugal', website: 'https://www.filmin.pt/catalogo'};
export const inputFile = 'data/filmin_pt_movies.json';
export function readExport(payload, {forImport = false} = {}) {
  if (payload?.providerId !== 'filmin_pt' || JSON.stringify(payload.scope) !== JSON.stringify(scope) || !Array.isArray(payload.records)) throw new Error('Invalid Filmin Portugal export');
  if (forImport && (payload.complete !== true || !Array.isArray(payload.errors) || payload.errors.length || payload.expectedTotal !== payload.records.length)) throw new Error('Filmin Portugal export incomplete');
  return payload.records;
}
export const normalize = row => ({...row, providerId: 'filmin_pt', offers: []});
