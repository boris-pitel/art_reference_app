import {DatabaseSync} from 'node:sqlite';
import {ensureApprovals} from '../../core/account-approvals.js';
// Gives fixture accounts the owner's approval before the app starts.
export function approveAccounts(path,...emails){
 const db=new DatabaseSync(path);
 try{ensureApprovals(db);for(const email of emails)db.prepare("INSERT OR REPLACE INTO frame_account_approvals VALUES(?,'approved',0,0)").run(email);}finally{db.close();}
}
