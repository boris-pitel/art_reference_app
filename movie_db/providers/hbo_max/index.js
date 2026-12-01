import {refresh} from '../netflix/refresh.js';
export const provider={id:'hbo_max',name:'HBO Max US',website:'https://www.hbomax.com/'};
export async function collect(options=[]){
 if(options.length)throw Error('HBO Max collection takes no options; it scans US subscription films and series.');
 return refresh({provider,serviceIds:[1899]});
}
