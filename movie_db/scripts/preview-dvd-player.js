import {readFileSync} from 'node:fs';
import {createPlayback} from '../playback/service.js';
const config={...JSON.parse(readFileSync('data/playback.json','utf8')),enableImageSubtitles:true};
const app=createPlayback({config});
app.listen(4320,'127.0.0.1',()=>console.log('DVD subtitle preview on loopback port 4320'));
