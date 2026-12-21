/** Role views. Team scope follows dated history: each record counts for the team
 * its owner was in on the record's own date (see dated-membership.ts). */
import {datedMembership,daysBetween,type DatedRole,type DatedLine} from './dated-membership.ts'
export const ROLES=[
 {code:'SDR',path:'SDR',title:'SDR',group:'SDR',kind:'individual',subtitle:'My production, booking quality and follow-ups.'},
 {code:'ATL',path:'SDR/ATL',title:'SDR ATL',group:'SDR',kind:'lead',subtitle:'Cluster activity, pending reviews and client coverage.'},
 {code:'TL',path:'SDR/TL',title:'SDR TL',group:'SDR',kind:'lead',subtitle:'ATL clusters, quality and operational exceptions.'},
 {code:'COE',path:'COE',title:'COE',group:'COE',kind:'individual',subtitle:'My assigned accounts, workbooks and delivery.'},
 {code:'COE_ATL',path:'COE/ATL',title:'COE ATL',group:'COE',kind:'lead',subtitle:'Contributor workload, handoffs and upcoming delivery.'},
 {code:'COE_TL',path:'COE/TL',title:'COE TL',group:'COE',kind:'lead',subtitle:'Research coverage, team structure and delivery evidence.'},
 {code:'PM',path:'PM',title:'PM',group:'APM',kind:'individual',subtitle:'Assigned meetings, attendance and owned campaign work.'},
 {code:'APM',path:'APM',title:'APM',group:'APM',kind:'individual',subtitle:'Account ownership, campaign follow-through and delivery context.'}
] as const
export type Role=typeof ROLES[number]
export type Person={user_id:number;display_name:string;role:string;team:string;former?:boolean}
export type Line={user_id:number;manager_user_id:number;relation_scope:string}
export type Assignment={client_id:number;user_id:number;responsibility:string;display_name:string}
export type Qbo={response_id:number;client_id:number|null;client_name:string;company:string|null;qbo:string;booked_date:string|null;achievement_date:string|null;eligible:number;approval:string;approval_status:string;sdr_user_id:number|null;sdr_evidence:'RECORDED'|'CURRENT_DIRECTORY'|'UNRESOLVED'|'CONFLICT'}
export const roleRoute=(path:string)=>ROLES.find(r=>'/prototype/'+r.path.toLowerCase()===path.replace(/\/+$/,'').toLowerCase())
export function currentScope(role:Role,people:Person[],lines:Line[],selected:number|null){
 const roots=people.filter(p=>p.role===role.code&&(selected===null||p.user_id===selected))
 const ids=new Set(roots.map(p=>p.user_id)),byId=new Map(people.map(p=>[p.user_id,p]))
 if(role.kind==='lead'){
  // Use explicit role-specific SDR edges and verified current COE manager edges.
  // Duplicate ORG_MANAGER and dedicated SDR edges do not double-count anyone.
  let changed=true
  while(changed){
   changed=false
   for(const l of lines){
    const u=byId.get(l.user_id),m=byId.get(l.manager_user_id)
    if(!u||!m||u.team!==role.group||m.team!==role.group||!ids.has(m.user_id)||ids.has(u.user_id))continue
    const allowed=role.group==='SDR'?(l.relation_scope==='SDR_ATL'&&u.role==='SDR'&&m.role==='ATL')||(l.relation_scope==='ATL_TL'&&u.role==='ATL'&&m.role==='TL'):l.relation_scope==='ORG_MANAGER'&&((u.role==='COE'&&m.role==='COE_ATL')||(u.role==='COE_ATL'&&m.role==='COE_TL')||(u.role==='COE'&&m.role==='COE_TL'))
    if(allowed){ids.add(u.user_id);changed=true}
   }
  }
 }
 return ids
}
export type Scope=Set<number>&{on?:(id:number,day:string|null)=>boolean}
type DatedInput={people:Person[];lines:Line[];from:string;to:string;dated_roles?:DatedRole[]|null;dated_lines?:DatedLine[]|null}
/** Everyone in the selected scope on any day of the period, plus a per-day test.
 * Without dated rows (older API) this is the current scope. */
export function periodScope(role:Role,d:DatedInput,selected:number|null):Scope{
 const current=currentScope(role,d.people,d.lines,selected)
 if(!d.dated_roles||!d.dated_lines)return current
 const m=datedMembership(d.dated_roles,d.dated_lines),byDay=new Map<string,Set<number>>()
 const idsOn=(day:string)=>{let ids=byDay.get(day);if(!ids){const x=m.on(day);ids=currentScope(role,x.people,x.lines,selected);byDay.set(day,ids)}return ids}
 const union=new Set(current)
 for(const day of daysBetween(d.from,d.to))for(const id of idsOn(day))union.add(id)
 return Object.assign(union,{on:(id:number,day:string|null)=>day?idsOn(day).has(id):union.has(id)})
}
const inScope=(ids:Scope,id:number,day:string|null)=>ids.on?ids.on(id,day):ids.has(id)
export function clientScope(role:Role,ids:Set<number>,assignments:Assignment[]){
 const responsibility=role.group==='COE'?'COE':role.code==='APM'?'APM':role.code==='PM'?'PM':'ATL'
 if(role.code==='SDR')return new Set(assignments.filter(a=>a.responsibility==='SDR'&&ids.has(a.user_id)).map(a=>a.client_id))
 return new Set(assignments.filter(a=>a.responsibility===responsibility&&ids.has(a.user_id)).map(a=>a.client_id))
}
export function production(records:Qbo[],ids:Scope,from:string,to:string){
 const matched=records.filter(r=>r.sdr_user_id!==null&&inScope(ids,r.sdr_user_id,r.booked_date??r.achievement_date)&&(r.sdr_evidence==='RECORDED'||r.sdr_evidence==='CURRENT_DIRECTORY'))
 const earned=matched.filter(r=>r.eligible===1),bookings=matched.filter(r=>r.qbo==='Meeting'&&r.booked_date!==null&&r.booked_date>=from&&r.booked_date<=to)
 const approved=bookings.filter(r=>r.approval==='Approved').length,rejected=bookings.filter(r=>r.approval==='Rejected').length
 return {matched,earned,bookings,recorded:earned.filter(r=>r.sdr_evidence==='RECORDED').length,directory:earned.filter(r=>r.sdr_evidence==='CURRENT_DIRECTORY').length,approved,rejected,pending:bookings.filter(r=>r.approval_status==='PENDING').length,unverified:bookings.filter(r=>r.approval!=='Approved'&&r.approval!=='Rejected'&&r.approval_status!=='PENDING').length,meetings:earned.filter(r=>r.qbo==='Meeting').length,ndas:earned.filter(r=>r.qbo==='NDA').length,rfqs:earned.filter(r=>r.qbo==='RFQ').length}
}
export function choosePerspective(all:Person[],role:Role,viewer:number|null,requested:string|null){
 const people=all.filter(p=>!p.former)
 if(requested==='all')return null
 if(requested&&/^[1-9]\d*$/.test(requested)&&people.some(p=>p.role===role.code&&p.user_id===Number(requested)))return Number(requested)
 return viewer!==null&&people.some(p=>p.role===role.code&&p.user_id===viewer)?viewer:null
}
