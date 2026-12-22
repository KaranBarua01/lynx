import {daysBetween,type DatedMembership} from './dated-membership.ts'
/** Calendar periods are Chicago reporting dates; date windows remain independent. */
export type Period='today'|'yesterday'|'week'|'month'|'lastMonth'|'custom'|'tomorrow'|'nextWeek'
export type Range={from:string;to:string}
type Row={id:string;[key:string]:string|number|null}
export const dayOffset=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
export function chicagoDay(now=new Date()){const p=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);return ['year','month','day'].map(k=>p.find(v=>v.type===k)?.value||'').join('-')}
export function periodRange(period:Exclude<Period,'custom'>,today:string):Range{
 if(period==='lastMonth'){const end=dayOffset(today.slice(0,7)+'-01',-1);return {from:end.slice(0,7)+'-01',to:end}}
 if(period==='tomorrow'){const d=dayOffset(today,1);return {from:d,to:d}}
 if(period==='nextWeek'){const start=dayOffset(periodRange('week',today).from,7);return {from:start,to:dayOffset(start,6)}}
 if(period==='yesterday'){const d=dayOffset(today,-1);return {from:d,to:d}}
 if(period==='week'){const dow=new Date(today+'T00:00:00Z').getUTCDay();return {from:dayOffset(today,-((dow+6)%7)),to:today}}
 return {from:period==='month'?today.slice(0,7)+'-01':today,to:today}
}
export function validRange(r:Range){const valid=(s:string)=>/^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;return valid(r.from)&&valid(r.to)&&r.from<=r.to&&Date.parse(r.to)-Date.parse(r.from)<=365*86400000}
export const percentage=(a:number,b:number)=>b>0?Math.round(100*a/b):null
export function qboMetrics(rows:Row[],range:Range,today:string,truncated:boolean){
 if(truncated)return null
 const earned=rows.filter(r=>Number(r.qualifying)===1&&typeof r.achievement==='string'&&r.achievement>=range.from&&r.achievement<=range.to)
 const booked=rows.filter(r=>r.type==='Meeting'&&typeof r.booked==='string'&&r.booked>=range.from&&r.booked<=range.to)
 const approved=booked.filter(r=>r.approval==='Approved').length,rejected=booked.filter(r=>r.approval==='Rejected').length,decisionPending=booked.filter(r=>r.approval==='Decision Pending').length
 const meetings=earned.filter(r=>r.type==='Meeting').length,ndas=earned.filter(r=>r.type==='NDA').length,rfqs=earned.filter(r=>r.type==='RFQ').length
 let weekdays=0;for(let d=range.from;d<=range.to&&d<=today;d=dayOffset(d,1)){const w=new Date(d+'T00:00:00Z').getUTCDay();if(w!==0&&w!==6)weekdays++}
 return {total:earned.length,meetings,ndas,rfqs,booked:booked.length,approved,rejected,decisionPending,pending:booked.length-approved-rejected-decisionPending,approvalRate:percentage(approved,approved+rejected),pace:weekdays?earned.length/weekdays:null,weekdays}
}
export function meetingMetrics(rows:Row[],today:string,truncated:boolean){
 if(truncated)return null
 const approved=rows.filter(r=>r.approval==='Approved'),shows=approved.filter(r=>r.outcome==='Show').length,noShows=approved.filter(r=>r.outcome==='No Show').length
 const scheduled=approved.filter(r=>['Pending / other','Rescheduled'].includes(String(r.outcome)))
 return {scheduled:rows.length,approved:approved.length,shows,noShows,confirmed:scheduled.filter(r=>r.confirmation==='Confirmed').length,pendingConfirmation:scheduled.filter(r=>r.confirmation==='Not confirmed').length,confirmationUnknown:scheduled.filter(r=>r.confirmation!=='Confirmed'&&r.confirmation!=='Not confirmed').length,rescheduled:rows.filter(r=>r.outcome==='Rescheduled').length,showRate:percentage(shows,shows+noShows),upcoming:approved.filter(r=>typeof r.meeting_date==='string'&&r.meeting_date>=today&&r.outcome==='Pending / other').length,pending:approved.filter(r=>typeof r.meeting_date==='string'&&r.meeting_date<today&&r.outcome==='Pending / other').length}
}

export const growth=(actual:number,prior:number|null)=>prior===null||prior===0?null:Math.round(1000*(actual-prior)/prior)/10
export function weekdayCount(from:string,to:string){let n=0;for(let d=from;d<=to;d=dayOffset(d,1)){const day=new Date(d+'T00:00:00Z').getUTCDay();if(day!==0&&day!==6)n++}return n}
export function earnedRows(rows:Row[],range:Range){return rows.filter(r=>Number(r.qualifying)===1&&typeof r.achievement==='string'&&r.achievement>=range.from&&r.achievement<=range.to)}
export function streaks(rows:Row[],range:Range){const dates=[...new Set(earnedRows(rows,range).map(r=>String(r.achievement)))].sort();let best=0,run=0,last='';for(const day of dates){run=last&&dayOffset(last,1)===day?run+1:1;best=Math.max(best,run);last=day}return {best,current:last===range.to?run:0}}
export function monthlyProjection(rows:Row[],range:Range,today:string){if(range.from!==today.slice(0,7)+'-01'||range.to!==today)return null;const days=weekdayCount(range.from,today),last=new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7)),0)).toISOString().slice(0,10);return days?Math.round(earnedRows(rows,range).length/days*weekdayCount(range.from,last)*10)/10:null}
export type ClientSummary={client_id:number;client_name:string}
const clientKey=(r:Row)=>r.client_id==null?'unlinked:'+String(r.client||'Unresolved').trim().toLowerCase():String(r.client_id)
export function clientPerformance(rows:Row[],range:Range,assigned:ClientSummary[]=[]){
 const map=new Map<string,{name:string;rows:Row[];assigned:boolean}>()
 for(const c of assigned)map.set(String(c.client_id),{name:c.client_name,rows:[],assigned:true})
 const all=earnedRows(rows,range)
 for(const r of all){const id=clientKey(r),old=map.get(id)||{name:String(r.client||'Unresolved'),rows:[],assigned:false};old.rows.push(r);map.set(id,old)}
 return [...map].map(([id,v])=>({id,client:v.name,assignment:v.assigned?'Currently assigned':id.startsWith('unlinked:')?'Unlinked client ID':'Recorded QBO client',meetings:v.rows.filter(r=>r.type==='Meeting').length,ndas:v.rows.filter(r=>r.type==='NDA').length,rfqs:v.rows.filter(r=>r.type==='RFQ').length,total:v.rows.length,share:percentage(v.rows.length,all.length),last:v.rows.map(r=>String(r.achievement)).sort().at(-1)||null})).sort((a,b)=>b.total-a.total||a.client.localeCompare(b.client))
}
export type Aggregation='daily'|'weekly'|'monthly'
const bucket=(d:string,group:Aggregation)=>group==='monthly'?d.slice(0,7):group==='weekly'?periodRange('week',d).from:d
export function periodPerformance(rows:Row[],range:Range,group:Aggregation,today:string){
 const map=new Map<string,Range>()
 for(let d=range.from;d<=range.to;d=dayOffset(d,1)){const k=bucket(d,group),r=map.get(k);if(r)r.to=d;else map.set(k,{from:d,to:d})}
 return [...map].map(([id,r])=>{const m=qboMetrics(rows,r,today,false)!;return {id,period:group==='daily'?r.from:r.from+' — '+r.to,...m,approval:m.approvalRate}}).reverse()
}
export function evidenceForGroup(rows:Row[],range:Range,key:string,view:'general'|'client',group:Aggregation){
 if(view==='client')return earnedRows(rows,range).filter(r=>clientKey(r)===key)
 const keyFor=(v:unknown)=>typeof v!=='string'||v<range.from||v>range.to?null:bucket(v,group)
 return rows.filter(r=>keyFor(r.achievement)===key||keyFor(r.booked)===key)
}
type Evidence=Record<string,unknown>
export type LeaderboardRow=Row&{name:string;cluster:string;total:number;rank:number}
export function organizationLeaderboard(people:Evidence[],lines:Evidence[],qbos:Evidence[],range:Range,today:string,truncated:boolean,dated?:DatedMembership){
 if(truncated)return null
 if(dated)return datedLeaderboard(dated,qbos,range,today)
 const directory=new Map(people.filter(p=>['SDR','ATL','TL'].includes(String(p.role))).map(p=>[Number(p.user_id),p]))
 const manager=(id:number,relation:string,role:string)=>{const ids=[...new Set(lines.filter(l=>Number(l.user_id)===id&&l.relation_scope===relation).map(l=>Number(l.manager_user_id)))];return ids.length===1&&directory.get(ids[0])?.role===role?ids[0]:null}
 const sdrs=[...directory].filter(([,p])=>p.role==='SDR')
 const by=new Map<number,Row[]>(),seen=new Set<string>();let unassigned=0
 for(const q of qbos){const id=String(q.response_id);if(seen.has(id))continue;seen.add(id);const uid=Number(q.sdr_user_id);if(directory.get(uid)?.role!=='SDR'||!['RECORDED','CURRENT_DIRECTORY'].includes(String(q.sdr_evidence))){if(Number(q.eligible)===1)unassigned++;continue}
 const r:Row={id,client_id:q.client_id==null?null:Number(q.client_id),type:String(q.qbo),achievement:typeof q.achievement_date==='string'?q.achievement_date:null,booked:typeof q.booked_date==='string'?q.booked_date:null,qualifying:Number(q.eligible),approval:String(q.approval)};by.set(uid,[...(by.get(uid)||[]),r])}
 const make=(role:string):LeaderboardRow[]=>{const result=[...directory].filter(([,p])=>p.role===role).map(([id,p])=>{const members=sdrs.filter(([u])=>role==='SDR'?u===id:role==='ATL'?manager(u,'SDR_ATL','ATL')===id:(()=>{const atl=manager(u,'SDR_ATL','ATL');return atl!==null&&manager(atl,'ATL_TL','TL')===id})()).map(([u])=>u),records=members.flatMap(u=>by.get(u)||[]),m=qboMetrics(records,range,today,false)!,parent=role==='SDR'?manager(id,'SDR_ATL','ATL'):role==='ATL'?manager(id,'ATL_TL','TL'):null;return {id:role+'-'+id,name:String(p.display_name),cluster:parent===null?(role==='TL'?'Department':'Unresolved reporting line'):String(directory.get(parent)?.display_name||'Unresolved'),members:members.length,meetings:m.meetings,ndas:m.ndas,rfqs:m.rfqs,total:m.total,pace:m.pace===null?null:Math.round(m.pace*100)/100,approval:m.approvalRate,streak:role==='SDR'?streaks(records,range).best:null,rank:0}}).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name));let rank=0;return result.map((r,i)=>{if(!i||r.total!==result[i-1].total)rank=i+1;return {...r,rank}})}
 const sdr=make('SDR'),atl=make('ATL'),tl=make('TL'),attributed=sdr.reduce((n,r)=>n+r.total,0)
 return {sdr,atl,tl,contributors:sdr.filter(r=>r.total>0).length,active_sdrs:sdr.length,attributed,unassigned,unallocated_atl:attributed-atl.reduce((n,r)=>n+r.total,0),unallocated_tl:attributed-tl.reduce((n,r)=>n+r.total,0)}
}

/** Leaderboard with each QBO credited to the SDR, ATL and TL of its own date. */
function datedLeaderboard(dated:DatedMembership,qbos:Evidence[],range:Range,today:string){
 const days=daysBetween(range.from,range.to<today?range.to:today),roles=['SDR','ATL','TL']
 const holders=new Map<number,{name:string;role:string;lastDay:string}>()
 const members=new Map<string,Set<number>>()
 const add=(key:string,id:number)=>{const set=members.get(key)??new Set<number>();set.add(id);members.set(key,set)}
 for(const day of days)for(const p of dated.on(day).people){
  if(!roles.includes(p.role))continue
  holders.set(p.user_id,{name:p.display_name,role:p.role,lastDay:day})
  if(p.role!=='SDR')continue
  add('SDR-'+p.user_id,p.user_id)
  const atl=dated.managerOn(p.user_id,'SDR_ATL','ATL',day);if(atl===null)continue
  add('ATL-'+atl,p.user_id)
  const tl=dated.managerOn(atl,'ATL_TL','TL',day);if(tl!==null)add('TL-'+tl,p.user_id)
 }
 const by=new Map<string,Row[]>(),seen=new Set<string>();let unassigned=0,attributed=0,toAtl=0,toTl=0
 const push=(key:string,r:Row)=>by.set(key,[...(by.get(key)||[]),r])
 for(const q of qbos){
  const id=String(q.response_id);if(seen.has(id))continue;seen.add(id)
  const uid=Number(q.sdr_user_id),booked=typeof q.booked_date==='string'?q.booked_date:null,achievement=typeof q.achievement_date==='string'?q.achievement_date:null
  const day=(booked??achievement??today).slice(0,10),person=dated.on(day).byId.get(uid)
  if(person?.role!=='SDR'||!['RECORDED','CURRENT_DIRECTORY'].includes(String(q.sdr_evidence))){if(Number(q.eligible)===1)unassigned++;continue}
  const r:Row={id,client_id:q.client_id==null?null:Number(q.client_id),type:String(q.qbo),achievement,booked,qualifying:Number(q.eligible),approval:String(q.approval)}
  push('SDR-'+uid,r)
  const atl=dated.managerOn(uid,'SDR_ATL','ATL',day);if(atl!==null){push('ATL-'+atl,r);const tl=dated.managerOn(atl,'ATL_TL','TL',day);if(tl!==null)push('TL-'+tl,r)}
 }
 const make=(role:string):LeaderboardRow[]=>{
  const result=[...holders].filter(([,p])=>p.role===role).map(([id,p])=>{
   const key=role+'-'+id,records=by.get(key)||[],m=qboMetrics(records,range,today,false)!
   const parent=role==='SDR'?dated.managerOn(id,'SDR_ATL','ATL',p.lastDay):role==='ATL'?dated.managerOn(id,'ATL_TL','TL',p.lastDay):null
   return {id:key,name:p.name,cluster:parent===null?(role==='TL'?'Department':'Unresolved reporting line'):String(holders.get(parent)?.name||'Unresolved'),members:members.get(key)?.size??0,meetings:m.meetings,ndas:m.ndas,rfqs:m.rfqs,total:m.total,pace:m.pace===null?null:Math.round(m.pace*100)/100,approval:m.approvalRate,streak:role==='SDR'?streaks(records,range).best:null,rank:0}
  }).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name))
  let rank=0;return result.map((r,i)=>{if(!i||r.total!==result[i-1].total)rank=i+1;return {...r,rank}})
 }
 const sdr=make('SDR'),atl=make('ATL'),tl=make('TL')
 attributed=sdr.reduce((n,r)=>n+r.total,0);toAtl=atl.reduce((n,r)=>n+r.total,0);toTl=tl.reduce((n,r)=>n+r.total,0)
 return {sdr,atl,tl,contributors:sdr.filter(r=>r.total>0).length,active_sdrs:sdr.length,attributed,unassigned,unallocated_atl:attributed-toAtl,unallocated_tl:attributed-toTl}
}
