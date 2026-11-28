const roleWeight={central:1,supporting:.7};
const generic=new Set('human humans personal person people life lives society story stories relationship relationships identity identities conflict conflicts family families theme themes'.split(' '));
const stop=new Set(['a','an','the','of','and','in','on','to','with','between','through','for']);
const tokens=text=>String(text).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(/\s+/).filter(word=>word&&!stop.has(word));
export function specificTheme(theme){const words=tokens(theme.label);return !!roleWeight[theme.role]&&words.length>=2&&words.some(word=>!generic.has(word));}
export function unit(vector){const length=Math.hypot(...vector);return length?Float32Array.from(vector,value=>value/length):Float32Array.from(vector);}
export function cosine(a,b){let value=0;for(let i=0;i<a.length;i++)value+=a[i]*b[i];return value;}
export function fitMean(profiles,vectors){
 const labels=[...new Set(profiles.flatMap(profile=>profile.themes.filter(specificTheme).map(theme=>theme.label)))];
 if(!labels.length)throw new Error('No development themes');const mean=new Float32Array(vectors.get(labels[0]).length);
 for(const label of labels){const vector=vectors.get(label);for(let i=0;i<mean.length;i++)mean[i]+=vector[i]/labels.length;}return mean;
}
function themes(profile,vectors,mean){
 const seen=new Set();return profile.themes.filter(theme=>{const key=tokens(theme.label).join(' ');if(!specificTheme(theme)||seen.has(key))return false;seen.add(key);return true;})
  .map(theme=>{const original=vectors.get(theme.label);if(!original)throw new Error('Missing theme embedding');
   return {...theme,weight:roleWeight[theme.role],vector:mean?unit(original.map((value,i)=>value-mean[i])):original};});
}
export function alignThemes(left,right,vectors,{threshold=.65,coverage=.2,mean=null}={}){
 const a=themes(left,vectors,mean),b=themes(right,vectors,mean),edges=[];
 for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++){
  if(a[i].role!=='central'&&b[j].role!=='central')continue;
  const similarity=cosine(a[i].vector,b[j].vector),strength=similarity*Math.sqrt(a[i].weight*b[j].weight);
  if(similarity>=threshold-.1)edges.push({i,j,similarity,strength});
 }
 edges.sort((x,y)=>y.strength-x.strength||x.i-y.i||x.j-y.j);
 const usedA=new Set(),usedB=new Set(),matches=[];
 for(const edge of edges){if(usedA.has(edge.i)||usedB.has(edge.j))continue;usedA.add(edge.i);usedB.add(edge.j);
  matches.push({left:a[edge.i].label,right:b[edge.j].label,leftRole:a[edge.i].role,rightRole:b[edge.j].role,similarity:edge.similarity,strength:edge.strength});}
 const totalA=a.reduce((n,t)=>n+t.weight,0),totalB=b.reduce((n,t)=>n+t.weight,0);
 const coverageA=totalA?[...usedA].reduce((n,i)=>n+a[i].weight,0)/totalA:0,coverageB=totalB?[...usedB].reduce((n,i)=>n+b[i].weight,0)/totalB:0;
 const strong=matches.some(match=>match.similarity>=threshold),accepted=strong&&Math.min(coverageA,coverageB)>=coverage;
 const score=matches.length?.7*Math.max(...matches.map(match=>match.strength))+.3*Math.sqrt(coverageA*coverageB):0;
 return {accepted,score,coverageA,coverageB,matches};
}
export function metrics(labels,predict){
 let tp=0,fp=0,tn=0,fn=0,ownerTotal=0,ownerKept=0;const details=[];
 for(const pair of labels){const result=predict(pair),accepted=result.accepted;
  if(pair.related){if(accepted)tp++;else fn++;}else if(accepted)fp++;else tn++;
  if(pair.authority==='owner'){ownerTotal++;if(accepted)ownerKept++;}
  details.push({...pair,accepted,score:result.score,matches:result.matches||[]});}
 return {tp,fp,tn,fn,positiveRetention:tp+fn?tp/(tp+fn):0,negativeRejection:tn+fp?tn/(tn+fp):0,
  balancedAccuracy:((tp+fn?tp/(tp+fn):0)+(tn+fp?tn/(tn+fp):0))/2,ownerTotal,ownerKept,details};
}
export function chooseConfiguration(candidates){
 const valid=candidates.filter(candidate=>candidate.metrics.ownerTotal===candidate.metrics.ownerKept);
 valid.sort((a,b)=>b.metrics.balancedAccuracy-a.metrics.balancedAccuracy||a.metrics.fp-b.metrics.fp||a.metrics.fn-b.metrics.fn||a.complexity-b.complexity||b.threshold-a.threshold||b.coverage-a.coverage);
 return valid[0]||null;
}
