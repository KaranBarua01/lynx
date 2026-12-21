/** Verified current SDR management scope. Never resolve ambiguous reporting lines. */
export type ManagementRole='ATL'|'TL'
export type Person={user_id:number;display_name:string;role:string;former?:boolean}
export type Line={user_id:number;manager_user_id:number;relation_scope:string}
export function managementScope(people:Person[],lines:Line[],role:ManagementRole,root:number){
 const directory=new Map(people.map(p=>[p.user_id,p]))
 const parent=(id:number,relation:string,expected:string)=>{
  const candidates=[...new Set(lines.filter(l=>l.user_id===id&&l.relation_scope===relation).map(l=>l.manager_user_id))]
  return candidates.length===1&&directory.get(candidates[0])?.role===expected?candidates[0]:null
 }
 if(directory.get(root)?.role!==role)return null
 const atls=role==='ATL'?[root]:people.filter(p=>p.role==='ATL'&&parent(p.user_id,'ATL_TL','TL')===root).map(p=>p.user_id)
 const sdrs=people.filter(p=>p.role==='SDR'&&atls.includes(parent(p.user_id,'SDR_ATL','ATL')??-1)).map(p=>p.user_id)
 return {atls,sdrs,ids:[...new Set([root,...atls,...sdrs])],sdrAtl:Object.fromEntries(sdrs.map(id=>[id,parent(id,'SDR_ATL','ATL')!]))}
}

/** Page-level ATL filter: '' is every ATL, 'unassigned' is records with no ATL on their date,
 * otherwise an ATL user id. Narrows an already authorized department payload; never widens it. */
export type AtlFilter=''|'unassigned'|number
export function parseAtlFilter(raw:string|null|undefined):AtlFilter{
 if(raw==='unassigned')return 'unassigned'
 const id=Number(raw)
 return raw&&Number.isSafeInteger(id)&&id>0?id:''
}
type Rec={[key:string]:unknown}
type Scope={atls:number[];sdrs:number[];ids:number[];sdrAtl:Record<string,number>}
type Assigned={client_id:number;user_id:number;responsibility:string}
type Narrowable={people:Person[];scope:Scope;clients:{client_id:number}[];assignments:Assigned[];qbos:Rec[];prior:Rec[];meetings:Rec[];performance_meetings:Rec[];targets:Rec[]|null;client_plans:Rec[]|null;staff_plans:Rec[]|null;root:Person}
/** The record's own dated ATL (stamped by the server), else the SDR's current ATL. */
export function recordAtl(r:Rec,scope:Scope):number|null{
 const stamped=Number(r.atl_user_id)
 if(r.atl_user_id!=null&&Number.isSafeInteger(stamped)&&stamped>0)return stamped
 const current=scope.sdrAtl[String(r.sdr_user_id)]
 return Number.isSafeInteger(current)?current:null
}
export function narrowToAtl<T extends Narrowable>(d:T,filter:AtlFilter):T{
 if(filter==='')return d
 const want=(atl:number|null)=>filter==='unassigned'?atl===null:atl===filter
 const keep=<R extends Rec>(rows:R[]):R[]=>rows.filter(r=>want(recordAtl(r,d.scope)))
 const qbos=keep(d.qbos),meetings=keep(d.meetings),performance=keep(d.performance_meetings)
 const clientAtls=new Map<number,number[]>()
 for(const a of d.assignments)if(a.responsibility==='ATL')clientAtls.set(a.client_id,[...(clientAtls.get(a.client_id)??[]),a.user_id])
 const clientInScope=(id:number)=>{const atls=clientAtls.get(id)??[];return filter==='unassigned'?!atls.length:atls.includes(filter)}
 const recordClients=new Set([...qbos,...meetings,...performance].map(r=>Number(r.client_id)).filter(Number.isSafeInteger))
 const clients=d.clients.filter(c=>clientInScope(c.client_id)||recordClients.has(c.client_id))
 const clientIds=new Set(clients.map(c=>c.client_id))
 const sdrs=d.scope.sdrs.filter(s=>want(d.scope.sdrAtl[String(s)]??null))
 const recordSdrs=new Set([...qbos,...meetings,...performance].map(r=>Number(r.sdr_user_id)).filter(Number.isSafeInteger))
 const people=d.people.filter(p=>p.user_id===d.root.user_id||(p.role==='ATL'?filter!=='unassigned'&&p.user_id===filter:p.role==='SDR'?sdrs.includes(p.user_id)||recordSdrs.has(p.user_id):false))
 const personIds=new Set(people.map(p=>p.user_id))
 const atls=filter==='unassigned'?[]:d.scope.atls.filter(a=>a===filter)
 const sdrAtl=Object.fromEntries(Object.entries(d.scope.sdrAtl).filter(([s])=>sdrs.includes(Number(s))))
 return {...d,people,qbos,meetings,performance_meetings:performance,prior:keep(d.prior),clients,
  assignments:d.assignments.filter(a=>clientIds.has(a.client_id)&&(a.responsibility!=='ATL'||filter!=='unassigned'&&a.user_id===filter)),
  targets:d.targets?.filter(t=>clientIds.has(Number(t.client_id)))??null,client_plans:d.client_plans?.filter(t=>clientIds.has(Number(t.client_id)))??null,
  staff_plans:d.staff_plans?.filter(t=>personIds.has(Number(t.user_id)))??null,
  scope:{atls,sdrs,ids:[...new Set([d.root.user_id,...atls,...sdrs])],sdrAtl}} as T
}
/** ATL choices for a period: today's ATLs, plus a former ATL only when the period's records carry them. */
export function atlFilterOptions(d:{people:Person[];scope:Scope;qbos:Rec[];meetings:Rec[];performance_meetings:Rec[]},nameOf:(id:number)=>string|null){
 const current=new Set(d.people.filter(p=>p.role==='ATL'&&!p.former).map(p=>p.user_id).filter(id=>d.scope.atls.includes(id)))
 const ids=new Set(current)
 for(const r of [...d.qbos,...d.meetings,...d.performance_meetings]){const a=recordAtl(r,d.scope);if(a!==null)ids.add(a)}
 return [...ids].map(id=>({id,name:(nameOf(id)??'ATL '+id)+(current.has(id)?'':' (former)')})).sort((a,b)=>a.name.localeCompare(b.name))
}
/** Who owns an SDR's current actions (overdue follow-ups, escalations, pending reviews):
 * the current ATL of a current SDR; null (the TL) for an inactive SDR. Never a former ATL. */
export function actionAtlOf(d:{people:Person[];scope:{sdrAtl:Record<string,number>}},sdr:number):number|null{
 const current=d.people.some(p=>p.user_id===sdr&&p.role==='SDR'&&!p.former)
 const atl=current?d.scope.sdrAtl[String(sdr)]??null:null
 return atl!==null&&d.people.some(p=>p.user_id===atl&&p.role==='ATL'&&!p.former)?atl:null
}
/** A former person's row stays only when the period carries their own production. */
export const keepFormerRow=(former:boolean,total:number)=>!former||total>0

