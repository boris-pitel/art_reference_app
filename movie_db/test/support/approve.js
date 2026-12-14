import {DatabaseSync} from 'node:sqlite';
import {ensureApprovals} from '../../core/account-approvals.js';
import {ensureMembership} from '../../core/membership.js';
// Gives fixture accounts the owner's approval and a membership level before the app starts.
export function approveAs(path,level,...emails){
 const db=new DatabaseSync(path);
 try{ensureApprovals(db);ensureMembership(db);for(const email of emails){db.prepare("INSERT OR REPLACE INTO frame_account_approvals VALUES(?,'approved',0,0)").run(email);db.prepare('INSERT OR REPLACE INTO frame_membership VALUES(?,?,0)').run(email,level);}}finally{db.close();}
}
export const approveAccounts=(path,...emails)=>approveAs(path,'family',...emails);
