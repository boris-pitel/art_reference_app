export {collect} from './collect.js';
export const provider={id:'bfi_classics',name:'BFI Player Classics (US)',website:'https://www.bfiplayerclassics.com/'};
export const inputFile='data/bfi_classics_movies.json';
export function readExport(p,{forImport=false}={}){
 if(p?.providerId!=='bfi_classics'||!Array.isArray(p.records))throw new Error('Invalid Classics export');
 if(forImport&&(!p.complete||p.errors?.length||p.expectedTotal!==p.records.length))throw new Error('Classics export incomplete');return p.records;
}
export function normalize(row){return {...row,providerId:'bfi_classics',offers:[]};}
