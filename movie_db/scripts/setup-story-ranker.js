// Download pinned public model weights only. No queries or catalogue data leave.
import {scoreStoryPairs,RANKER_MODEL,RANKER_REVISION} from '../isearch/story-ranker.js';
const scores=await scoreStoryPairs('a knight plays chess against death',['A knight delays death with a chess game.','A commuter loses his train ticket.'],{download:true});
if(scores[0]<=scores[1])throw new Error('Story ranker smoke check failed');
console.log(JSON.stringify({model:RANKER_MODEL,revision:RANKER_REVISION,localCpu:true,smokeCheck:true}));
