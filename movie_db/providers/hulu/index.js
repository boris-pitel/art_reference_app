import {refresh} from '../netflix/refresh.js';
import {readFileSync} from 'node:fs';
const reviewedLinks=JSON.parse(readFileSync(new URL('./reviewed-links.json',import.meta.url),'utf8'));
export const provider={id:'hulu',name:'Hulu US',website:'https://www.hulu.com/'};
export function reviewRow(row){
 const verified=reviewedLinks[row.providerMovieId];if(!verified)return row;
 const url=new URL(verified.url);if(url.origin!=='https://www.hulu.com'||!url.pathname.startsWith('/series/'))throw Error('Invalid reviewed Hulu link');
 return {...row,watchUrl:verified.url,offers:row.offers.map(o=>({...o,url:verified.url})),accessOptions:(row.accessOptions||[]).map(o=>({...o,url:verified.url}))};
}
export async function collect(options=[]){
 if(options.length)throw Error('Hulu collection takes no options; it scans US availability and imports verified additions.');
 return refresh({provider,serviceIds:[15],reviewRow});
}
