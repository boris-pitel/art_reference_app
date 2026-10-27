export {collect} from './collect.js';
export const provider={id:'dafilms',name:'DAFilms (Americas)',website:'https://americas.dafilms.com/'};
export const inputFile='data/dafilms_movies.json';
export function readExport(payload,{forImport=false}={}){
 if(payload?.providerId!=='dafilms'||payload.scope!=='Americas'||!Array.isArray(payload.records))throw new Error('Invalid DAFilms Americas export');
 if(forImport&&(!payload.complete||payload.errors?.length||payload.expectedTotal!==payload.records.length))throw new Error('DAFilms export incomplete');
 return payload.records;
}
export const normalize=row=>({...row,providerId:'dafilms',offers:[]});
