/** SAGI call insights for SDR ATLs and TLs. Pure projection of minute-level
 * aggregates; never receives prospect contact fields, notes or recordings.
 * `call_date_local`/`call_hour_local` are UTC in storage, so every clock here
 * is derived from `started_at_utc` and converted to America/Chicago. */
export const CALL_INSIGHTS_ZONE='America/Chicago'
export const CONVERSATION_SECONDS=30
/** One SDR placing more than this many calls in a single minute is a burst. */
export const BURST_CALLS_PER_MINUTE=5
/** Callers who are not SDRs and are absent from the employee registry. */
export const NON_SDR_CALLERS=['logan roliff']
export const NO_AGENT_CALLER='unassigned'

export type MinuteRow={sdr_name:string|null;minute_utc:string;direction:string;calls:number;connected:number;conversations:number;talk_seconds:number;talk_unknown:number;status_unknown:number}
export type InboundRow={workspace_label:string;calls:number;missed:number}
export type WorkspaceClient={workspace_label:string;client_id:number;client_name:string;atl_id:number|null}
export type Employee={user_id:number;names:string[]}
export type TeamMember={id:number;name:string;atlId:number|null;atlName:string|null}
type Counts={calls:number;connected:number;conversations:number;talkSeconds:number;talkUnknown:number;statusUnknown:number}
export type SdrInsight=Counts&{id:number;name:string;atlId:number|null;atlName:string|null;matched:boolean;outbound:number;inbound:number;activeMinutes:number;activeHours:number;callsPerActiveHour:number|null;peakMinuteCalls:number|null;peakMinute:string|null;burstMinutes:number;firstCall:string|null;lastCall:string|null}
export type HourInsight={hour:number;calls:number;connected:number;conversations:number;talkSeconds:number}
export type MinuteInsight={minute:string;calls:number;sdrs:number;burstSdrs:number}
export type CallInsights={
 day:string;zone:string;window:{fromUtc:string;toUtc:string}
 team:Counts&{sdrs:number;matchedSdrs:number;activeMinutes:number;peakMinute:MinuteInsight|null;peakHour:HourInsight|null;burstMinutes:number;firstCall:string|null;lastCall:string|null}
 hours:HourInsight[];minutes:MinuteInsight[];sdrs:SdrInsight[]
 /** ATL (cluster) and SDR views carry only the selected SDRs' calls; org-wide
  * reconciliation and unattributed figures are null. An SDR view carries no
  * missed inbound, which belongs to client workspaces, not to one SDR. */
 level:'ATL'|'TL'|'SDR'
 reconciliation:{total:number;team:number;otherEmployees:number;unattributed:number;unattributedNames:number;ambiguous:number;noAgent:number;excludedNonSdr:number}|null
 unattributed:Counts|null
 missedInbound:{org:number|null;orgInbound:number|null;team:number|null;workspaces:{workspace:string;clientId:number;client:string;missed:number;inbound:number}[];unmappedWorkspaces:number|null}
 truncated:boolean
}

const zero=():Counts=>({calls:0,connected:0,conversations:0,talkSeconds:0,talkUnknown:0,statusUnknown:0})
const add=(c:Counts,r:MinuteRow)=>{c.calls+=r.calls;c.connected+=r.connected;c.conversations+=r.conversations;c.talkSeconds+=r.talk_seconds;c.talkUnknown+=r.talk_unknown;c.statusUnknown+=r.status_unknown}
/** Plain-matching rule (SAGI name review, table A): case, spacing and punctuation
 * only. Apostrophes are dropped; `.`, `-`, `_` and `,` separate words. */
export const normalizeCallerName=(name:string|null|undefined)=>String(name??'').toLowerCase().replace(/[\u2019']/g,'').replace(/[.\-_,]/g,' ').replace(/\s+/g,' ').trim()
const pad=(n:number)=>String(n).padStart(2,'0')
export function validDay(v:string|null|undefined):v is string{
 return !!v&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
}
export const shiftDay=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const chicago=new Intl.DateTimeFormat('en-US',{timeZone:CALL_INSIGHTS_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
function chicagoParts(ms:number){
 const p=chicago.formatToParts(new Date(ms)),v=(t:string)=>p.find(x=>x.type===t)?.value??''
 return {day:v('year')+'-'+v('month')+'-'+v('day'),clock:v('hour')+':'+v('minute')}
}
/** Midnight in Chicago is 05:00Z (daylight time) or 06:00Z (standard time). */
function chicagoMidnightUtc(day:string){
 for(const h of [6,5]){const ms=Date.parse(day+'T'+pad(h)+':00:00.000Z'),c=chicagoParts(ms);if(c.day===day&&c.clock==='00:00')return ms}
 throw Error('Unresolvable Chicago midnight')
}
export function chicagoDayWindow(day:string){
 const from=chicagoMidnightUtc(day),to=chicagoMidnightUtc(shiftDay(day,1))
 return {fromUtc:new Date(from).toISOString(),toUtc:new Date(to).toISOString(),utcDates:[...new Set([new Date(from).toISOString().slice(0,10),new Date(to-1).toISOString().slice(0,10)])]}
}
/** `minute_utc` is the stored `YYYY-MM-DDTHH:MM` prefix of `started_at_utc`. */
export function chicagoClock(minuteUtc:string){return chicagoParts(Date.parse(minuteUtc+':00.000Z')).clock}

/** Exact name index over each employee's display name, full name and confirmed
 * SAGI caller name (`user_registry.sagi_caller_name`), normalized by
 * `normalizeCallerName`. A name that resolves to several employees is
 * ambiguous and is never attributed. */
export function employeeNameIndex(employees:Employee[]){
 const index=new Map<string,Set<number>>()
 for(const e of employees)for(const raw of e.names){const n=normalizeCallerName(raw);if(!n)continue;const s=index.get(n)??new Set<number>();s.add(e.user_id);index.set(n,s)}
 return index
}

export function buildCallInsights({day,level,rows,inbound,workspaces,employees,team,teamAtls,truncated=false}:{day:string;level:'ATL'|'TL'|'SDR';rows:MinuteRow[];inbound:InboundRow[];workspaces:WorkspaceClient[];employees:Employee[];team:TeamMember[];teamAtls:number[];truncated?:boolean}):CallInsights{
 const cluster=level!=='TL'
 const index=employeeNameIndex(employees),members=new Map(team.map(m=>[m.id,m])),clock=new Map<string,string>()
 const ct=(m:string)=>{let c=clock.get(m);if(c===undefined){c=chicagoClock(m);clock.set(m,c)}return c}
 const rec={total:0,team:0,otherEmployees:0,unattributed:0,ambiguous:0,noAgent:0,excludedNonSdr:0},unmatchedNames=new Set<string>(),unattributed=zero()
 const per=new Map<number,{counts:Counts;outbound:number;inbound:number;minutes:Map<string,number>}>()
 const teamCounts=zero(),hours=new Map<number,HourInsight>(),minutes=new Map<string,{calls:number;sdrs:Set<number>}>()
 for(const r of rows){
  rec.total+=r.calls
  const name=normalizeCallerName(r.sdr_name)
  if(!name||name===NO_AGENT_CALLER){rec.noAgent+=r.calls;continue}
  if(NON_SDR_CALLERS.includes(name)){rec.excludedNonSdr+=r.calls;continue}
  const ids=index.get(name)
  if(!ids||ids.size!==1){if(ids)rec.ambiguous+=r.calls;else unmatchedNames.add(name);rec.unattributed+=r.calls;add(unattributed,r);continue}
  const id=[...ids][0]
  if(!members.has(id)){rec.otherEmployees+=r.calls;continue}
  rec.team+=r.calls;add(teamCounts,r)
  const p=per.get(id)??{counts:zero(),outbound:0,inbound:0,minutes:new Map<string,number>()};per.set(id,p)
  add(p.counts,r);if(r.direction==='inbound')p.inbound+=r.calls;else p.outbound+=r.calls
  const m=ct(r.minute_utc);p.minutes.set(m,(p.minutes.get(m)??0)+r.calls)
  const h=Number(m.slice(0,2)),hour=hours.get(h)??{hour:h,calls:0,connected:0,conversations:0,talkSeconds:0};hours.set(h,hour)
  hour.calls+=r.calls;hour.connected+=r.connected;hour.conversations+=r.conversations;hour.talkSeconds+=r.talk_seconds
  const tm=minutes.get(m)??{calls:0,sdrs:new Set<number>()};minutes.set(m,tm);tm.calls+=r.calls;tm.sdrs.add(id)
 }
 const sdrs:SdrInsight[]=team.map(m=>{
  const p=per.get(m.id)
  if(!p)return {...zero(),id:m.id,name:m.name,atlId:m.atlId,atlName:m.atlName,matched:false,outbound:0,inbound:0,activeMinutes:0,activeHours:0,callsPerActiveHour:null,peakMinuteCalls:null,peakMinute:null,burstMinutes:0,firstCall:null,lastCall:null}
  const sorted=[...p.minutes.entries()].sort((a,b)=>a[0].localeCompare(b[0])),peak=[...sorted].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]
  const activeHours=new Set(sorted.map(([k])=>k.slice(0,2))).size
  return {...p.counts,id:m.id,name:m.name,atlId:m.atlId,atlName:m.atlName,matched:true,outbound:p.outbound,inbound:p.inbound,activeMinutes:sorted.length,activeHours,callsPerActiveHour:activeHours?Math.round(p.counts.calls/activeHours*10)/10:null,peakMinuteCalls:peak[1],peakMinute:peak[0],burstMinutes:sorted.filter(([,n])=>n>BURST_CALLS_PER_MINUTE).length,firstCall:sorted[0][0],lastCall:sorted[sorted.length-1][0]}
 }).sort((a,b)=>b.calls-a.calls||Number(b.matched)-Number(a.matched)||a.name.localeCompare(b.name))
 const minuteList:MinuteInsight[]=[...minutes.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([minute,v])=>({minute,calls:v.calls,sdrs:v.sdrs.size,burstSdrs:[...v.sdrs].filter(id=>(per.get(id)?.minutes.get(minute)??0)>BURST_CALLS_PER_MINUTE).length}))
 const hourList=[...hours.values()].sort((a,b)=>a.hour-b.hour)
 const peakMinute=[...minuteList].sort((a,b)=>b.calls-a.calls||a.minute.localeCompare(b.minute))[0]??null
 const peakHour=[...hourList].sort((a,b)=>b.calls-a.calls||a.hour-b.hour)[0]??null
 const byWorkspace=new Map(workspaces.map(w=>[w.workspace_label,w])),atls=new Set(teamAtls)
 const teamWorkspaces=inbound.flatMap(r=>{const w=byWorkspace.get(r.workspace_label);return w&&w.atl_id!==null&&atls.has(w.atl_id)?[{workspace:r.workspace_label,clientId:w.client_id,client:w.client_name,missed:r.missed,inbound:r.calls}]:[]}).sort((a,b)=>b.missed-a.missed||a.client.localeCompare(b.client))
 return {
  day,zone:CALL_INSIGHTS_ZONE,window:(({fromUtc,toUtc})=>({fromUtc,toUtc}))(chicagoDayWindow(day)),
  team:{...teamCounts,sdrs:team.length,matchedSdrs:sdrs.filter(s=>s.matched).length,activeMinutes:minuteList.length,peakMinute,peakHour,burstMinutes:sdrs.reduce((n,s)=>n+s.burstMinutes,0),firstCall:minuteList[0]?.minute??null,lastCall:minuteList.at(-1)?.minute??null},
  hours:hourList,minutes:minuteList,sdrs,
  level,
  reconciliation:cluster?null:{...rec,unattributedNames:unmatchedNames.size},
  unattributed:cluster?null:unattributed,
  missedInbound:{org:cluster?null:inbound.reduce((n,r)=>n+r.missed,0),orgInbound:cluster?null:inbound.reduce((n,r)=>n+r.calls,0),team:teamAtls.length?teamWorkspaces.reduce((n,r)=>n+r.missed,0):null,workspaces:teamWorkspaces,unmappedWorkspaces:cluster?null:inbound.filter(r=>r.missed>0&&!byWorkspace.has(r.workspace_label)).length},
  truncated
 }
}
