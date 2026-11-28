export {collect} from './collect.js';
export const provider={id:'henri',name:'HENRI — Cinémathèque française',website:'https://www.cinematheque.fr/henri/'};
export const inputFile='data/henri_movies.json';
export const normalize=row=>row;
export function readExport(raw){if(raw.providerId!=='henri'||!['catalogue','collection:otar-iosseliani'].includes(raw.scope)||raw.complete!==true||!Array.isArray(raw.movies)||!Array.isArray(raw.excluded)||raw.discovered!==raw.movies.length+raw.excluded.length)throw new Error('Incomplete HENRI collection export');return raw.movies;}
