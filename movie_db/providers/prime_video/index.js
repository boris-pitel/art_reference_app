export {provider} from './parse.js';
export {collect} from './collect.js';
export const inputFile='data/prime_video_movies.json';
export function readExport(payload,{forImport=false}={}){if(payload?.providerId!=='prime_video'||payload.scope!=='tmdb-us-amazon-dated'||!Array.isArray(payload.records))throw new Error('Invalid Prime Video export');if(forImport&&(!payload.complete||payload.errors?.length||payload.records.length+payload.excluded.length!==payload.expectedTotal||new Set(payload.records.map(r=>r.providerMovieId)).size!==payload.records.length))throw new Error('Prime Video export incomplete');return payload.records;}
export const normalize=row=>({...row,directorScope:row.contentType==='series'?'series_episodes':'work',detailsStatus:row.contentType==='series'?'tmdb_justwatch_us_series_scope_unverified':row.detailsStatus});
