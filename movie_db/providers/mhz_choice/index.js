import {scope} from './parse.js';export {collect} from './collect.js';
export const provider={id:'mhz_choice',name:'MHz Choice',website:'https://watch.mhzchoice.com/nordic-noir'};export const inputFile='data/mhz_choice_movies.json';
export function readExport(payload,{forImport=false}={}){if(payload?.providerId!=='mhz_choice'||payload.scope!==scope||!Array.isArray(payload.records))throw new Error('Invalid MHz Choice export');if(forImport&&(payload.complete!==true||!Array.isArray(payload.errors)||payload.errors.length||payload.expectedTotal!==payload.records.length))throw new Error('Incomplete MHz Choice export');return payload.records;}
export const normalize=row=>({...row,providerId:'mhz_choice',offers:[]});
