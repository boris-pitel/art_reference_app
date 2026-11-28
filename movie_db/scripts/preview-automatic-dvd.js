import {readFileSync} from 'node:fs';
import {createPlayback} from '../playback/service.js';
const config=JSON.parse(readFileSync('data/playback.json','utf8')),probe=JSON.parse(readFileSync('data/tools/dvd-probe/provenance.json','utf8'));
config.dvdPreparation={enabled:true,cacheRoot:'\\\\192.168.1.14\\docker\\frame-jellyfin\\cache\\concat',probePath:probe.executable};
delete config.subtitleLabels;
createPlayback({config}).listen(4320,'127.0.0.1',()=>console.log('Automatic DVD preview ready on 4320'));
