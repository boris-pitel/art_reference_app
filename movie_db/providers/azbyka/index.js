export {provider} from './parse.js';
export {collect} from './collect.js';
import {existingMovieResolver} from './enrich.js';
export const importOptions = db => ({resolveMovieId:existingMovieResolver(db), preserveMovieMetadata:true});
export const inputFile = 'data/azbyka_movies.json';
export const normalize = row => row;
export function readExport(payload) {
  if (payload.providerId !== 'azbyka' || !payload.complete || payload.errors?.length ||
    !Array.isArray(payload.records) || payload.records.length + payload.excluded.length !== payload.expectedTotal) {
    throw new Error('Incomplete Azbyka export');
  }
  return payload.records;
}
