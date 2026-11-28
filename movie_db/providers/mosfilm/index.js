export {collect} from './collect.js';
export const provider={id:'mosfilm',name:'Mosfilm',website:'https://www.mosfilm.ru/cinema/'};
export const inputFile='data/mosfilm_movies.json';
export function readExport(payload,{forImport=false}={}){if(payload?.providerId!=='mosfilm'||payload.scope!=='published-players'||!Array.isArray(payload.records))throw new Error('Invalid Mosfilm export');if(forImport&&(!payload.complete||payload.errors?.length||payload.records.length+(payload.excluded?.length||0)!==payload.expectedTotal||new Set(payload.records.map(r=>r.providerMovieId)).size!==payload.records.length))throw new Error('Mosfilm export incomplete');return payload.records;}
export const normalize=row=>({...row,providerId:'mosfilm',offers:[]});
