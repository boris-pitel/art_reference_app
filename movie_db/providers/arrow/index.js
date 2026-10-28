import {scope} from './parse.js';
export {collect} from './collect.js';
export const provider={id:'arrow',name:'ARROW',website:'https://www.arrowvideochannel.com/stream-now'};
export const inputFile='data/arrow_movies.json';
export function readExport(payload,{forImport=false}={}){
 if(payload?.providerId!=='arrow'||payload.scope!==scope||!Array.isArray(payload.records))throw new Error('Invalid ARROW export');
 if(forImport&&(payload.complete!==true||!Array.isArray(payload.errors)||payload.errors.length||!Array.isArray(payload.excluded)||!Number.isInteger(payload.detailExcluded)||payload.excluded.filter(x=>x.detailExclusion).length!==payload.detailExcluded||payload.sourceVideoCount!==payload.records.length+payload.detailExcluded||payload.expectedTotal!==payload.records.length))throw new Error('Incomplete ARROW export');
 return payload.records;
}
export const normalize=row=>({...row,providerId:'arrow',offers:[]});
