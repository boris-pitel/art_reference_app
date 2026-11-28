import {createApp} from '../server.js';
import {resolve} from 'node:path';
const stage=resolve('data/mac-trial/package/data');
const server=createApp(resolve(stage,'movies.sqlite'),{searchIndexPath:resolve(stage,'isearch.sqlite'),themeProfilesPath:resolve(stage,'theme-profiles.sqlite'),downloadWorker:false,playbackEnabled:false});
server.listen(4322,'127.0.0.1',()=>console.log('Frozen Windows benchmark: 4322'));
