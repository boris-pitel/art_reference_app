// Caps paid OpenAI requests per person and UTC day.
export function createAiUsage(db,{ownerEmail='',now=Date.now,dailyLimit=512,ownerDailyLimit=512}={}){
 db.exec('CREATE TABLE IF NOT EXISTS frame_ai_usage(email TEXT NOT NULL,day TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(email,day))');
 const take=db.prepare('INSERT INTO frame_ai_usage VALUES(?,?,1) ON CONFLICT(email,day) DO UPDATE SET count=count+1 WHERE count<?');
 return {
  // Counts first, so parallel requests cannot pass the limit. A request refused as busy costs nothing and is given back.
  async spend(email,request){
   const day=new Date(now()).toISOString().slice(0,10),limit=email===ownerEmail?ownerDailyLimit:dailyLimit;
   db.prepare('DELETE FROM frame_ai_usage WHERE day<?').run(new Date(now()-90*86400000).toISOString().slice(0,10));
   if(!take.run(email,day,limit).changes)throw Object.assign(Error(`You have used today’s ${limit} AI requests. Please try again tomorrow.`),{statusCode:429});
   try{return await request();}
   catch(error){if(error.statusCode===429)db.prepare('UPDATE frame_ai_usage SET count=count-1 WHERE email=? AND day=?').run(email,day);throw error;}
  },
 };
}
