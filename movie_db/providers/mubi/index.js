export { collect } from './collect.js';
export const provider={id:'mubi',name:'MUBI',website:'https://mubi.com/'};
export const inputFile='data/mubi_movies.json';
export function readExport(payload,{forImport=false}={}){
  if(payload?.providerId!=='mubi'||payload.region!=='US'||!Array.isArray(payload.records))throw new Error('Invalid MUBI US export');
  if(forImport&&(!payload.complete||payload.errors?.length||payload.records.length!==payload.expectedTotal||payload.records.length+payload.excluded.length!==payload.catalogueTotal))throw new Error('MUBI export incomplete; finish collection before import');
  return payload.records;
}
export function normalize(row){return {...row,providerId:'mubi'};}
