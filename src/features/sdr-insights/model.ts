/** CHUCK QBO read-model. Mirrors canonical D1 fields; never infers missing decisions. */
export type QboKind = 'Meeting' | 'NDA' | 'RFQ'
export type Approval = 'approved'|'rejected'|'unrecorded'
export type MeetingOutcome = 'show'|'no_show'|'cancelled'|'rescheduled'|'unresolved'
export type StaffMember = {
  id:string; name:string; email:string; atl:string; active:boolean
  teamLead?:string; avatarColor?:string
}
export type QboInsightRecord = {
  id:string; email:string|null; achievement_date:string|null; booked_date?:string|null
  actual_date:string|null; meeting_time?:string|null; time_zone?:string|null
  qbo:QboKind; record_type:'Meeting'|'NonMeeting'; account:string|null
  company_name:string|null; prospect_name:string|null; job_title?:string|null
  approved:string|null; verdict:string|null; event:string|null; needs_rescheduling?:boolean
  call_summary:string|null; call_recording?:string|null; material?:string|null
  volume?:string|null; commodity_offered?:string|null; specific_part?:string|null
  urgency?:string|null; os_update?:string|null; source?:string|null
  sdr_rating?:number|null; tl_rating?:number|null; atl?:string|null
  team_lead?:string|null; client_invited?:string|null; invite_accepted?:string|null
  updated_at?:string|null
}
export type SdrSummary = {
  sdr:StaffMember; total:number; meetings:number; ndas:number; rfqs:number
  approved:number; rejected:number; unrecorded:number
  approvalRate:number|null; show:number; noShow:number; cancelled:number
  rescheduled:number; unresolved:number; showRate:number|null; scheduledFuture:number
  responseIds:string[]; accounts:number; target:null; paceToTarget:null
}
export type InsightsOverview = {
  totalQbo:number; meetings:number; ndas:number; rfqs:number
  approved:number; rejected:number; unrecorded:number
  approvalRate:number|null; showRate:number|null; unattributed:number
  sdrs:SdrSummary[]
}
const clean=(value:unknown)=>String(value??'').trim()
const rate=(a:number,b:number):number|null=>b>0?Math.round(a/b*100):null
const emailKey=(v:unknown)=>clean(v).toLowerCase()
const isMonth=(v:unknown,month:string)=>/^\d{4}-\d{2}-\d{2}$/.test(clean(v)) && clean(v).startsWith(month+'-')
const validMonth=(month:string)=>/^\d{4}-(?:0[1-9]|1[012])$/.test(month)

export function normalizeApproval(value:unknown):Approval {
 const v=clean(value).toLowerCase()
 if(['yes','approved','true','1'].includes(v))return 'approved'
 if(['no','rejected','declined','false','0'].includes(v))return 'rejected'
 return 'unrecorded'
}

/** Event lifecycle takes precedence. Future meetings cannot be treated as completed attendance. */
export function normalizeMeetingOutcome(verdict:unknown,event:unknown,actualDate?:string|null,today?:string):MeetingOutcome {
 const e=clean(event).toLowerCase().replace(/[_-]/g,' ')
 const v=clean(verdict).toLowerCase().replace(/[_-]/g,' ')
 if(/reschedul/.test(e)||/reschedul/.test(v))return 'rescheduled'
 if(['cancelled','canceled'].includes(v)||/cancel/.test(e))return 'cancelled'
 if(actualDate && today && actualDate>today)return 'unresolved'
 if(['show','showed'].includes(v))return 'show'
 if(['no show','noshow'].includes(v))return 'no_show'
 return 'unresolved'
}
export function isEligibleQbo(record:QboInsightRecord):boolean{return record.qbo!=='Meeting'||normalizeApproval(record.approved)==='approved'}
function dedupe(records:readonly QboInsightRecord[]):QboInsightRecord[]{
 const byId=new Map<string,QboInsightRecord>()
 for(const r of records){
  if(!r.id || !['Meeting','NDA','RFQ'].includes(r.qbo))continue
  const prior=byId.get(r.id)
  if(!prior || clean(r.updated_at)>clean(prior.updated_at))byId.set(r.id,r)
 }
 return [...byId.values()]
}
export function monthRecords(records:readonly QboInsightRecord[],month:string):QboInsightRecord[]{
 if(!validMonth(month))throw Error('Invalid YYYY-MM period')
 return dedupe(records).filter(r=>isMonth(r.achievement_date,month))
}
export function recordsForSdr(person:StaffMember,records:readonly QboInsightRecord[],month:string):QboInsightRecord[]{
 const key=emailKey(person.email)
 if(!key)return []
 return monthRecords(records,month).filter(r=>emailKey(r.email)===key)
  .sort((a,b)=>clean(b.achievement_date).localeCompare(clean(a.achievement_date)) ||
   b.id.localeCompare(a.id))
}
function recordBucket(records:readonly QboInsightRecord[],today:string):Omit<SdrSummary,'sdr'|'responseIds'|'accounts'|'target'|'paceToTarget'> {
 let totalEligible=0,meetings=0,ndas=0,rfqs=0,approved=0,rejected=0,unrecorded=0
 let show=0,noShow=0,cancelled=0,rescheduled=0,unresolved=0,scheduledFuture=0
 for(const r of records){
  if(r.qbo==='NDA'){ndas++;totalEligible++}
  if(r.qbo==='RFQ'){rfqs++;totalEligible++}
  if(r.qbo==='Meeting'){
   const approval=normalizeApproval(r.approved)
   if(approval==='approved'){approved++;meetings++;totalEligible++}
   else if(approval==='rejected')rejected++
   else unrecorded++
   if(r.actual_date && r.actual_date>today)scheduledFuture++
   const outcome=normalizeMeetingOutcome(r.verdict,r.event,r.actual_date,today)
   if(outcome==='show')show++
   else if(outcome==='no_show')noShow++
   else if(outcome==='cancelled')cancelled++
   else if(outcome==='rescheduled')rescheduled++
   else unresolved++
  }
 }
 return {
  total:totalEligible,meetings,ndas,rfqs,approved,rejected,unrecorded,
  approvalRate:rate(approved,approved+rejected),
  show,noShow,cancelled,rescheduled,unresolved,scheduledFuture,
  showRate:rate(show,show+noShow)
 }
}
export function summarizeSdr(person:StaffMember,records:readonly QboInsightRecord[],month:string,today:string):SdrSummary{
 const selected=recordsForSdr(person,records,month)
 return {...recordBucket(selected,today),sdr:person,
  responseIds:selected.map(r=>r.id),
  accounts:new Set(selected.map(r=>clean(r.account)).filter(Boolean)).size,
  target:null,paceToTarget:null
 }
}
export function buildInsightsOverview(people:readonly StaffMember[],records:readonly QboInsightRecord[],month:string,today:string):InsightsOverview{
 const selected=monthRecords(records,month)
 const all=recordBucket(selected,today)
 const known=new Set(people.map(p=>emailKey(p.email)).filter(Boolean))
 const sdrs=people.map(p=>summarizeSdr(p,selected,month,today))
  .sort((a,b)=>b.total-a.total || a.sdr.name.localeCompare(b.sdr.name))
 return {
  totalQbo:all.total, meetings:all.meetings,ndas:all.ndas,rfqs:all.rfqs,
  approved:all.approved,rejected:all.rejected,unrecorded:all.unrecorded,
  approvalRate:all.approvalRate,showRate:all.showRate,
  unattributed:selected.filter(r=>isEligibleQbo(r)&&!known.has(emailKey(r.email))).length,
  sdrs
 }
}
export function weeklyTrend(records:readonly QboInsightRecord[],month:string):{label:string;count:number;week:number}[]{
 const selected=monthRecords(records,month)
 const last=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate()
 const weeks=Array.from({length:Math.ceil(last/7)},(_,i)=>({
  label:String(i*7+1).padStart(2,'0')+'–'+String(Math.min((i+1)*7,last)).padStart(2,'0'),
  count:0,week:i+1
 }))
 for(const r of selected.filter(isEligibleQbo)){
  const day=Number(r.achievement_date?.slice(8,10))
  if(day>=1&&day<=last)weeks[Math.min(4,Math.floor((day-1)/7))].count++
 }
 return weeks
}

/** Display only: a Show whose current attempt had the client absent reads 'Show (needs rescheduling)'. */
export const outcomePillText=(kind:string|null,record:{needs_rescheduling?:boolean}):string|undefined=>kind==='show'&&record.needs_rescheduling===true?'Show (needs rescheduling)':undefined
