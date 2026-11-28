export {collect} from './collect.js';
export const provider={id:'ovid',name:'OVID',website:'https://www.ovid.tv/'};
export const inputFile='data/ovid_movies.json';
export function readExport(payload,{forImport=false}={}){if(payload?.providerId!=='ovid'||payload.scope!=='official-all-films-search'||!Array.isArray(payload.records))throw new Error('Invalid OVID export');if(forImport&&(!payload.complete||payload.errors?.length||payload.records.length+(payload.excluded?.length||0)+(payload.duplicates?.length||0)!==payload.expectedTotal||new Set(payload.records.map(r=>r.providerMovieId)).size!==payload.records.length))throw new Error('OVID export incomplete');return payload.records;}
export const normalize=row=>({...row,providerId:'ovid',offers:[]});
