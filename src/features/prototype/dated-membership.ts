/** Dated team membership shared by every LYNX view that attributes records to
 * people, ATLs and TLs. A person counts in a team for a US Central day when the
 * role assignment and reporting line were in effect at the end of that day; a
 * missing start date means "since before history began". Records are resolved
 * by their own date, so a leaver keeps every earlier day and a mover splits by
 * date. Deactivation closes roles and lines at the exit time, which is what
 * drops a person from the exit day onward. */
import {chicagoDayWindow,shiftDay} from './call-insights-model.ts'
import {managementScope,type ManagementRole,type Person,type Line} from './story-sdr-management-model.ts'

export type DatedRole={user_id:number;display_name:string;role:string;team:string;slack_member_id:string|null;from:string|null;to:string|null}
export type DatedLine={user_id:number;manager_user_id:number;relation_scope:string;from:string|null;to:string|null;conflict?:boolean}
export type DayPerson=Person&{team:string;slack_member_id:string|null}

const DAY=/^\d{4}-\d{2}-\d{2}$/
export const dayEndUtc=(day:string)=>chicagoDayWindow(day).toUtc
const inEffect=(from:string|null,to:string|null,end:string)=>(from===null||from<end)&&(to===null||to>=end)

/** Normalizes D1 rows from datedRolesSql / datedLinesSql. */
export function toDatedRoles(rows:Record<string,unknown>[]):DatedRole[]{
 return rows.map(r=>({user_id:Number(r.user_id),display_name:String(r.display_name??''),role:String(r.role),team:String(r.team??''),
  slack_member_id:typeof r.slack_member_id==='string'?r.slack_member_id:null,from:typeof r.f==='string'?r.f:null,to:typeof r.t==='string'?r.t:null}))
}
export function toDatedLines(rows:Record<string,unknown>[]):DatedLine[]{
 return rows.map(r=>({user_id:Number(r.user_id),manager_user_id:Number(r.manager_user_id),relation_scope:String(r.relation_scope),
  from:typeof r.f==='string'?r.f:null,to:typeof r.t==='string'?r.t:null,conflict:r.evidence_status==='CONFLICT_REVIEW'}))
}

/** The record's own work date: booking first, then achievement/meeting date. */
export function recordDay(r:Record<string,unknown>):string|null{
 for(const key of ['booked_date','booked','achievement_date','achievement','meeting_date','date_ct','call_day']){
  const v=r[key];if(typeof v==='string'&&DAY.test(v.slice(0,10)))return v.slice(0,10)
 }
 return null
}
export function daysBetween(from:string,to:string){
 const days:string[]=[];for(let d=from;d<=to&&days.length<800;d=shiftDay(d,1))days.push(d);return days
}

/** Lines under conflict review never count. With conflictsBlock, a person with one
 * in effect on that day is also left unresolved for that relation (fail closed). */
export function datedMembership(rawRoles:DatedRole[],rawLines:DatedLine[],teams?:readonly string[],{conflictsBlock=false}:{conflictsBlock?:boolean}={}){
 // A person's first recorded role, and first recorded line per relation, also cover the
 // time before LYNX recorded them (registry onboarding often post-dates the real start).
 const roles=openEarliest(rawRoles,r=>String(r.user_id)),lines=openEarliest(rawLines,l=>l.user_id+':'+l.relation_scope+':'+(l.conflict?'c':''))
 const cache=new Map<string,{people:DayPerson[];lines:Line[];byId:Map<number,DayPerson>}>()
 const on=(day:string)=>{
  let hit=cache.get(day);if(hit)return hit
  const end=dayEndUtc(day),byId=new Map<number,DayPerson>()
  for(const r of roles)if((!teams||teams.includes(r.team))&&inEffect(r.from,r.to,end))byId.set(r.user_id,{user_id:r.user_id,display_name:r.display_name,role:r.role,team:r.team,slack_member_id:r.slack_member_id})
  const seen=new Set<string>(),dayLines:Line[]=[]
  for(const l of lines){
   if(!inEffect(l.from,l.to,end))continue
   // An unknown negative manager makes the relation ambiguous, so managementScope leaves it unresolved.
   const manager=l.conflict?(conflictsBlock?-1-l.manager_user_id:null):l.manager_user_id
   if(manager===null)continue
   const k=l.user_id+'>'+manager+':'+l.relation_scope;if(!seen.has(k)){seen.add(k);dayLines.push({user_id:l.user_id,manager_user_id:manager,relation_scope:l.relation_scope})}
  }
  hit={people:[...byId.values()],lines:dayLines,byId};cache.set(day,hit);return hit
 }
 const scopes=new Map<string,ReturnType<typeof managementScope>>()
 const scopeOn=(day:string,role:ManagementRole,root:number)=>{
  const k=day+'|'+role+'|'+root;if(scopes.has(k))return scopes.get(k)!
  const s=managementScope(on(day).people,on(day).lines,role,root);scopes.set(k,s);return s
 }
 /** The unique manager in effect on that day, with the expected role; null when ambiguous. */
 const managerOn=(id:number,relation:string,role:string,day:string)=>{
  const d=on(day),ids=[...new Set(d.lines.filter(l=>l.user_id===id&&l.relation_scope===relation).map(l=>l.manager_user_id))]
  return ids.length===1&&d.byId.get(ids[0])?.role===role?ids[0]:null
 }
 /** Union over the days of a period; sdrAtl keeps each SDR's latest ATL in the period. */
 const scopeForDays=(days:string[],role:ManagementRole,root:number)=>{
  const atls=new Set<number>(),sdrs=new Set<number>(),sdrAtl:Record<string,number>={}
  let any=false
  for(const day of days){const s=scopeOn(day,role,root);if(!s)continue;any=true;s.atls.forEach(a=>atls.add(a));s.sdrs.forEach(x=>sdrs.add(x));Object.assign(sdrAtl,s.sdrAtl)}
  if(!any)return null
  return {atls:[...atls],sdrs:[...sdrs],ids:[...new Set([root,...atls,...sdrs])],sdrAtl}
 }
 /** Everyone who held a role on any of the days, with their latest role in that window. */
 const peopleForDays=(days:string[])=>{const m=new Map<number,DayPerson>();for(const day of days)for(const p of on(day).people)m.set(p.user_id,p);return [...m.values()]}
 const linesForDays=(days:string[])=>{const m=new Map<string,Line>();for(const day of days)for(const l of on(day).lines)m.set(l.user_id+'>'+l.manager_user_id+':'+l.relation_scope,l);return [...m.values()]}
 return {on,scopeOn,managerOn,scopeForDays,peopleForDays,linesForDays}
}
export type DatedMembership=ReturnType<typeof datedMembership>
/** An assignment closed within a day of its start was a correction, not a late record of an
 * earlier start, so it is never backdated (and does not block backdating a later row). */
const correction=(r:{from:string|null;to:string|null})=>r.from!==null&&r.to!==null&&Date.parse(r.to)-Date.parse(r.from)<86400000
function openEarliest<T extends {from:string|null;to:string|null}>(rows:T[],key:(r:T)=>string):T[]{
 const first=new Map<string,T>()
 for(const r of rows){if(correction(r))continue;const k=key(r),seen=first.get(k);if(!seen||seen.from!==null&&(r.from===null||r.from<seen.from))first.set(k,r)}
 const earliest=new Set(first.values())
 return rows.map(r=>earliest.has(r)&&r.from!==null?{...r,from:null}:r)
}

/** Keeps a record when its SDR was in the root's team on the record's own date,
 * and stamps the ATL of that date; records without a date use the fallback day. */
export function scopeRecordsByDate<T extends Record<string,unknown>>(records:T[],m:DatedMembership,role:ManagementRole,root:number,fallbackDay:string,sdrKey='sdr_user_id'){
 const out:(T&{atl_user_id:number|null})[]=[]
 for(const r of records){
  const id=Number(r[sdrKey]),day=recordDay(r)??fallbackDay,s=m.scopeOn(day,role,root)
  if(!s||!Number.isSafeInteger(id)||!s.sdrs.includes(id))continue
  out.push({...r,atl_user_id:s.sdrAtl[id]??null})
 }
 return out
}
