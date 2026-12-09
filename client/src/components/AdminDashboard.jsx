import {useState} from 'react';
import './AdminDashboard.css';
import AdminSecurity from './AdminSecurity.jsx';
import AdminReports from './AdminReports.jsx';
import AdminGroups from './AdminGroups.jsx';
import AdminUsers from './AdminUsers.jsx';
import AdminStatistics from './AdminStatistics.jsx';
const sections=[['Dashboard','Overview','Aggregate database statistics.'],['Users','User Management','Search and manage accounts.'],['Groups','Group Management','Search and moderate groups.'],['Reports','Reports & Moderation','Review submitted reports.'],['Security','Security Logs','Review recorded admin actions.'],['Settings','Admin Settings','Session and security preferences.']];
export default function AdminDashboard({titleId,onClose,onVerify,busy,status,api,accountId,open}){
 const [active,setActive]=useState(0);
 return <div className="mc-admin-layout"><header className="mc-admin-header"><h2 id={titleId}>ManChat Admin</h2><button type="button" onClick={onClose}>Back to chat</button></header><div className="mc-admin-body"><nav aria-label="Admin navigation" className="mc-admin-nav">{sections.map(([name],i)=><button key={name} type="button" aria-current={active===i?'page':undefined} onClick={()=>setActive(i)}>{name}</button>)}</nav><main className="mc-admin-content"><h3>{sections[active][1]}</h3><p>{sections[active][2]}</p>{active===0&&open&&<AdminStatistics api={api} accountId={accountId}/>}{active===1&&open&&<AdminUsers key={accountId} api={api} accountId={accountId}/>}{active===2&&open&&<AdminGroups key={accountId} api={api} accountId={accountId}/>}{active===3&&open&&<AdminReports key={accountId} api={api} accountId={accountId}/>}{active===4&&open&&<AdminSecurity key={accountId} api={api} accountId={accountId}/>}{active===5&&open&&<AdminSecurity key={accountId} api={api} accountId={accountId} settings/>}<div className="mc-admin-panel"><h4>Access verification</h4><p role="status">{status}</p><button type="button" disabled={busy} onClick={onVerify}>Recheck admin access</button></div></main></div></div>;
}
