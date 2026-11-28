export {collect} from './collect.js';
export const provider={id:'britbox',name:'BritBox US',website:'https://www.britbox.com/us/'};
export const inputFile='data/britbox_movies.json';
export function readExport(payload,{forImport=false}={}){if(payload?.providerId!=='britbox'||payload.scope!=='official-us-sitemap'||!Array.isArray(payload.records))throw new Error('Invalid BritBox export');if(forImport&&(!payload.complete||payload.errors?.length||payload.records.length+(payload.excluded?.length||0)+(payload.duplicates?.length||0)!==payload.expectedTotal||new Set(payload.records.map(r=>r.providerMovieId)).size!==payload.records.length))throw new Error('BritBox export incomplete');return payload.records;}
export const normalize=row=>({...row,providerId:'britbox',offers:[]});
