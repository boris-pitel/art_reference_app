// Caps paid OpenAI requests per person and UTC day. A feature with a limit of its own counts in a table of its own.
export function createAiUsage(db,{ownerEmail='',now=Date.now,dailyLimit=512,ownerDailyLimit=512,table='frame_ai_usage',refusal=limit=>`You have used today’s ${limit} AI requests. Please try again tomorrow.`}={}){
 if(!/^[a-z_]+$/.test(table))throw Error('Invalid table');
 db.exec('CREATE TABLE IF NOT EXISTS '+table+'(email TEXT NOT NULL,day TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(email,day))');
 const take=db.prepare('INSERT INTO '+table+' VALUES(?,?,1) ON CONFLICT(email,day) DO UPDATE SET count=count+1 WHERE count<?');
 return {
  left(email){const row=db.prepare('SELECT count FROM '+table+' WHERE email=? AND day=?').get(email,new Date(now()).toISOString().slice(0,10));return Math.max(0,(email===ownerEmail?ownerDailyLimit:dailyLimit)-(row?.count??0));},
  // Counts first, so parallel requests cannot pass the limit. A request refused as busy costs nothing and is given back.
  async spend(email,request){
   const day=new Date(now()).toISOString().slice(0,10),limit=email===ownerEmail?ownerDailyLimit:dailyLimit;
   db.prepare('DELETE FROM '+table+' WHERE day<?').run(new Date(now()-90*86400000).toISOString().slice(0,10));
   if(!take.run(email,day,limit).changes)throw Object.assign(Error(refusal(limit)),{statusCode:429});
   try{return await request();}
   catch(error){if(error.statusCode===429)db.prepare('UPDATE '+table+' SET count=count-1 WHERE email=? AND day=?').run(email,day);throw error;}
  },
 };
}
