export {provider,parseTubi} from './parse.js';
export const inputFile='data/tubi-russian-import/snapshot.json';
export function readExport(payload,{forImport=false}={}){
 if(payload?.providerId!=='tubi'||payload.region!=='US'||payload.originalLanguage!=='ru'||!Array.isArray(payload.records))throw Error('Invalid Tubi Russian-film export');
 if(forImport&&(!payload.complete||payload.errors?.length||payload.records.length+payload.excluded.length!==payload.expectedTotal))throw Error('Incomplete Tubi export');
 return payload.records;
}
export const normalize=row=>row;
export function importOptions(){throw Error('Use node providers/tubi/import-russian.js --apply for reviewed identity matching and a live database backup.');}
