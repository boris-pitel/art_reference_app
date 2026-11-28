export function catalogueId(item){if(!['movie','tv'].includes(item?.type)||!Number.isSafeInteger(item.id)||item.id<1)throw Error('Invalid provider catalogue identity');return item.type+':'+item.id;}
export function compareCatalogueIds(previous,current){
 const map=items=>{const result=new Map();for(const item of items){const key=catalogueId(item);if(result.has(key))throw Error('Duplicate provider catalogue identity');result.set(key,item);}return result;};
 const old=map(previous),fresh=map(current);
 return {added:[...fresh].filter(([key])=>!old.has(key)).map(([,item])=>item),missing:[...old].filter(([key])=>!fresh.has(key)).map(([,item])=>item),unchanged:[...fresh.keys()].filter(key=>old.has(key)).length};
}
