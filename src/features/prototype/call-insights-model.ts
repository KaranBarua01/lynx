/** SAGI call insights for SDR ATLs and TLs. Pure projection of minute-level
 * aggregates; never receives prospect contact fields, notes or recordings.
 * `call_date_local`/`call_hour_local` are UTC in storage, so every clock here
 * is derived from `started_at_utc`. The reporting day is the US Central day;
 * clocks are shown in IST (fixed UTC+5:30) with Central time as secondary. */
import {OWN_PHONE_CALL_CREDITS,ownPhoneCalls,type OwnPhoneCallCredit} from './sagi-own-phone-calls.ts'
import {CONVERSATION_OVER_SECONDS,dispositionGroup,type CallOutcome,type PositiveKind} from './sagi-disposition-outcomes.ts'
export {CONVERSATION_OVER_SECONDS}
export const CALL_INSIGHTS_ZONE='America/Chicago'
/** One SDR placing more than this many calls in a single minute is a burst. */
export const BURST_CALLS_PER_MINUTE=5
/** Callers who are not SDRs and are absent from the employee registry. */
export const NON_SDR_CALLERS=['logan roliff']
export const NO_AGENT_CALLER='unassigned'
const IST_OFFSET_MS=19800000

/** Calls started in the slot beginning at `minute_utc` (a minute or a half hour). */
export type MinuteRow={sdr_name:string|null;minute_utc:string;direction:string;workspace_label:string;calls:number;connected:number;conversations:number;talk_seconds:number;talk_unknown:number;status_unknown:number;wrong_numbers?:number;answered?:number;blank?:number;long_not_connected?:number;unclassified?:number;dkey?:string;seconds?:number}
export type MinuteCount={sdr_name:string|null;minute_utc:string;calls:number}
/** Bump when the response shape changes, so a tab opened before a release asks to reload instead of failing. */
export const CALL_INSIGHTS_SCHEMA=2
export type InboundRow={workspace_label:string;calls:number;missed:number}
export type WorkspaceClient={workspace_label:string;client_id:number;client_name:string;atl_id:number|null}
export type Employee={user_id:number;names:string[]}
export type TeamMember={id:number;name:string;atlId:number|null;atlName:string|null}
export type Level='ATL'|'TL'|'SDR'|'CLIENT'
/** `day` is the US Central reporting day of the moment, shown in multi-day ranges. */
export type Clock={ist:string;ct:string;day:string}
/** `connected` and `conversations` follow the disposition rules (sagi-disposition-outcomes.ts);
 * `answered` is SuperAGI's own "completed" status, kept for comparison. */
type Counts={calls:number;connected:number;conversations:number;talkSeconds:number;talkUnknown:number;statusUnknown:number;wrongNumbers:number;answered:number;blank:number;longNotConnected:number;unclassified:number}
export type Positives=Record<PositiveKind,number>
export type DispositionRow={sdr_name:string|null;workspace_label:string;dkey:string;calls:number;b1:number;b2:number;b3:number;b4:number;seconds:number}
export type DispositionInsight={label:string;outcome:CallOutcome;calls:number;bands:[number,number,number,number];seconds:number;sdrs:number}
/** A client is the workspace's mapped `client_registry` row (Karan's rule:
 * workspace_label -> sagi_workspace_mapping.account -> client_registry), else
 * the workspace itself, labelled "Unmapped: <label>". */
export type ClientSplit=Counts&{key:string;clientId:number|null;name:string;sdrs:number;positives:Positives}
export type PeriodDisposition={label:string;outcome:CallOutcome;calls:number;seconds:number}
type PeriodDetail={connected:number;conversations:number;talkSeconds:number;wrongNumbers:number;blank:number;clients:{name:string;calls:number}[];dispositions:PeriodDisposition[]}
type PeriodDetailMissing={connected:null;conversations:null;talkSeconds:null;wrongNumbers:null;blank:null;clients:never[];dispositions:null}
type BusiestWindow=Clock&{fromUtc:string;toUtc:string;calls:number;activeMinutes:number}
/** One SDR's busiest IST clock hour on a single date; ties go to the earliest. */
export type BusiestHour=BusiestWindow&PeriodDetail
/** One SDR's busiest clock minute. Its detail comes from a separate lookup and
 * stays null, never zero, until that is attached or when it is unavailable. */
export type BusiestMinute=BusiestWindow&(PeriodDetail|PeriodDetailMissing)
export type SdrInsight=Counts&{id:number;name:string;atlId:number|null;atlName:string|null;matched:boolean;ownPhoneCalls:number;outbound:number;inbound:number;activeMinutes:number;activeHours:number;activeDays:number;callsPerActiveHour:number|null;busiestMinute:BusiestMinute|null;busiestHour:BusiestHour|null;burstMinutes:number;firstCall:Clock|null;lastCall:Clock|null;clients:ClientSplit[];positives:Positives}
/** `key` orders IST hours of the day across IST midnight (11 AM first, as a US
 * Central day starts at 11:30 AM IST), so one day or a range adds up by hour. */
export type HourInsight={key:number;label:string;calls:number;connected:number;conversations:number;talkSeconds:number}
export type MinuteInsight=Clock&{key:string;calls:number;sdrs:number;burstSdrs:number}
/** Most calls one SDR started in a single minute; never a sum across SDRs. */
export type PeakMinute=Clock&{key:string;calls:number;sdrId:number;sdrName:string}
/** Most calls one SDR started in one IST clock hour of one date. */
export type PeakHour=PeakMinute&{connected:number}
export type GridRow={cells:[number,number][]}
export type DayInsight={day:string;calls:number;ownPhoneCalls:number;connected:number;conversations:number;talkSeconds:number;sdrs:number}
export type CallInsights={
 /** `day` is the first and `to` the last US Central day of the selection. */
 day:string;to:string;days:number;multiDay:boolean;zone:string;window:{fromUtc:string;toUtc:string}
 team:Counts&{positives:Positives;ownPhoneCalls:number;sdrs:number;matchedSdrs:number;activeMinutes:number;peakMinute:PeakMinute|null;peakHour:PeakHour|null;burstMinutes:number;firstCall:Clock|null;lastCall:Clock|null}
 hours:HourInsight[];minutes:MinuteInsight[];daily:DayInsight[];sdrs:SdrInsight[];clients:ClientSplit[];dispositions:DispositionInsight[]
 grid:{hours:{key:number;label:string}[];sdrs:(GridRow&{id:number;name:string})[];clients:(GridRow&{key:string;clientId:number|null;name:string})[]}
 /** ATL (cluster), SDR and client views carry only the selected SDRs' calls;
  * org-wide reconciliation and unattributed figures are null. An SDR view
  * carries no missed inbound, which belongs to client workspaces. */
 level:Level
 reconciliation:{total:number;team:number;otherEmployees:number;unattributed:number;unattributedNames:number;ambiguous:number;noAgent:number;excludedNonSdr:number}|null
 unattributed:Counts|null
 missedInbound:{org:number|null;orgInbound:number|null;team:number|null;workspaces:{workspace:string;clientId:number|null;client:string;missed:number;inbound:number}[];unmappedWorkspaces:number|null}
 truncated:boolean
}

const zero=():Counts=>({calls:0,connected:0,conversations:0,talkSeconds:0,talkUnknown:0,statusUnknown:0,wrongNumbers:0,answered:0,blank:0,longNotConnected:0,unclassified:0})
const noPositives=():Positives=>({meeting:0,presentation:0,interested:0,callback:0,nda_rfq:0})
const add=(c:Counts,r:MinuteRow)=>{c.calls+=r.calls;c.connected+=r.connected;c.conversations+=r.conversations;c.talkSeconds+=r.talk_seconds;c.talkUnknown+=r.talk_unknown;c.statusUnknown+=r.status_unknown;c.wrongNumbers+=r.wrong_numbers??0;c.answered+=r.answered??0;c.blank+=r.blank??0;c.longNotConnected+=r.long_not_connected??0;c.unclassified+=r.unclassified??0}
/** Plain-matching rule (SAGI name review, table A): case, spacing and punctuation
 * only. Apostrophes are dropped; `.`, `-`, `_` and `,` separate words. */
export const normalizeCallerName=(name:string|null|undefined)=>String(name??'').toLowerCase().replace(/[\u2019']/g,'').replace(/[.\-_,]/g,' ').replace(/\s+/g,' ').trim()
const pad=(n:number)=>String(n).padStart(2,'0')
export function validDay(v:string|null|undefined):v is string{
 return !!v&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
}
export const shiftDay=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const chicago=new Intl.DateTimeFormat('en-US',{timeZone:CALL_INSIGHTS_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const chicago12=new Intl.DateTimeFormat('en-US',{timeZone:CALL_INSIGHTS_ZONE,hour:'numeric',minute:'2-digit'})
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
const twelve=(h:number,m:number|null)=>(h%12||12)+(m===null?'':':'+pad(m))+(h<12?' AM':' PM')
const minuteMs=(minuteUtc:string)=>Date.parse(minuteUtc+':00.000Z')
/** `minute_utc` is the stored `YYYY-MM-DDTHH:MM` prefix of `started_at_utc`. */
export function istClock(minuteUtc:string){const d=new Date(minuteMs(minuteUtc)+IST_OFFSET_MS);return twelve(d.getUTCHours(),d.getUTCMinutes())}
export function ctClock(minuteUtc:string){return chicago12.format(new Date(minuteMs(minuteUtc)))}
export const istHourKey=(minuteUtc:string)=>Math.floor((minuteMs(minuteUtc)+IST_OFFSET_MS)/3600000)
export const istHourLabel=(key:number)=>twelve(new Date(key*3600000).getUTCHours(),null)
/** IST hour of the day as an ordering key: 11 AM is 0, 6 PM is 7, 12 AM is 13. */
export const istHourOfDayKey=(minuteUtc:string)=>(new Date(minuteMs(minuteUtc)+IST_OFFSET_MS).getUTCHours()+13)%24
export const hourOfDayLabel=(key:number)=>twelve((key+11)%24,null)
const ctDays=new Map<string,string>()
/** US Central day of a UTC minute; Central offsets are whole hours, so one UTC hour has one Central day. */
export function ctDayOf(minuteUtc:string){const h=minuteUtc.slice(0,13);let d=ctDays.get(h);if(d===undefined){d=chicagoParts(Date.parse(h+':00:00.000Z')).day;ctDays.set(h,d)}return d}
const clockOf=(minuteUtc:string):Clock=>({ist:istClock(minuteUtc),ct:ctClock(minuteUtc),day:ctDayOf(minuteUtc)})
export function dayRange(from:string,to:string){const out:string[]=[];for(let d=from;d<=to;d=shiftDay(d,1))out.push(d);return out}

/** Exact name index over each employee's display name, full name and confirmed
 * SAGI caller name (`user_registry.sagi_caller_name`), normalized by
 * `normalizeCallerName`. A name that resolves to several employees is
 * ambiguous and is never attributed. */
export function employeeNameIndex(employees:Employee[]){
 const index=new Map<string,Set<number>>()
 for(const e of employees)for(const raw of e.names){const n=normalizeCallerName(raw);if(!n)continue;const s=index.get(n)??new Set<number>();s.add(e.user_id);index.set(n,s)}
 return index
}
type Caller={kind:'team';id:number}|{kind:'noAgent'|'excluded'|'ambiguous'|'unmatched'|'other';name:string}
/** One attribution rule for every query: exact normalized name to exactly one employee, then team membership. */
export function callerResolver(employees:Employee[],team:TeamMember[]){
 const index=employeeNameIndex(employees),members=new Set(team.map(m=>m.id)),cache=new Map<string,Caller>()
 return (raw:string|null):Caller=>{
  const name=normalizeCallerName(raw),hit=cache.get(name);if(hit)return hit
  const ids=index.get(name)
  const c:Caller=!name||name===NO_AGENT_CALLER?{kind:'noAgent',name}:NON_SDR_CALLERS.includes(name)?{kind:'excluded',name}:!ids?{kind:'unmatched',name}:ids.size!==1?{kind:'ambiguous',name}:members.has([...ids][0])?{kind:'team',id:[...ids][0]}:{kind:'other',name}
  cache.set(name,c);return c
 }
}
/** Raw SAGI caller names that resolve to a member of the team, for the contacts query. */
export function teamCallerNames(rows:{sdr_name:string|null;workspace_label:string}[],employees:Employee[],team:TeamMember[],workspaceFilter:Set<string>|null=null){
 const resolve=callerResolver(employees,team),out=new Map<string,number>()
 for(const r of rows){if(workspaceFilter&&!workspaceFilter.has(r.workspace_label))continue;const c=resolve(r.sdr_name);if(c.kind==='team'&&r.sdr_name!==null)out.set(r.sdr_name,c.id)}
 return out
}
export function workspaceClients(workspaces:WorkspaceClient[]){
 const map=new Map(workspaces.map(w=>[w.workspace_label,w]))
 return (label:string)=>{const w=map.get(label);return w?{key:'c'+w.client_id,clientId:w.client_id,name:w.client_name}:{key:'w:'+label,clientId:null,name:'Unmapped: '+label}}
}

/** Outcomes, clients and dispositions of a set of aggregated calls. */
function periodDetail(rows:MinuteRow[],clientOf:(label:string)=>{name:string}):PeriodDetail{
 const c=zero(),clients=new Map<string,number>(),used=new Map<string,PeriodDisposition>()
 for(const r of rows){
  add(c,r);const client=clientOf(r.workspace_label).name;clients.set(client,(clients.get(client)??0)+r.calls)
  if(r.dkey===undefined)continue
  const g=dispositionGroup(r.dkey),d=used.get(g.label)??{label:g.label,outcome:g.outcome,calls:0,seconds:0};used.set(g.label,d);d.calls+=r.calls;d.seconds+=r.seconds??0
 }
 return {connected:c.connected,conversations:c.conversations,talkSeconds:c.talkSeconds,wrongNumbers:c.wrongNumbers,blank:c.blank,
  clients:[...clients].map(([name,calls])=>({name,calls})).sort((a,b)=>b.calls-a.calls||a.name.localeCompare(b.name)),
  dispositions:[...used.values()].sort((a,b)=>b.calls-a.calls||a.label.localeCompare(b.label))}
}
const detailMissing:PeriodDetailMissing={connected:null,conversations:null,talkSeconds:null,wrongNumbers:null,blank:null,clients:[],dispositions:null}

/** `minuteCounts` carries per-minute counts when `rows` are half-hour slots; it must
 * already be limited to `workspaceFilter`. Without it, `rows` are per minute. */
export function buildCallInsights({day,to=day,level,rows,minuteCounts,dispositionRows=[],inbound,workspaces,employees,team,teamAtls,workspaceFilter=null,truncated=false,ownPhoneCredits=OWN_PHONE_CALL_CREDITS}:{day:string;to?:string;level:Level;rows:MinuteRow[];minuteCounts?:MinuteCount[];dispositionRows?:DispositionRow[];inbound:InboundRow[];workspaces:WorkspaceClient[];employees:Employee[];team:TeamMember[];teamAtls:number[];workspaceFilter?:Set<string>|null;truncated?:boolean;ownPhoneCredits?:OwnPhoneCallCredit[]}):CallInsights{
 const multiDay=to!==day,cluster=level!=='TL',resolve=callerResolver(employees,team),clientOf=workspaceClients(workspaces)
 const rec={total:0,team:0,otherEmployees:0,unattributed:0,ambiguous:0,noAgent:0,excludedNonSdr:0},unmatchedNames=new Set<string>(),unattributed=zero()
 type Per={counts:Counts;outbound:number;inbound:number;minutes:Map<string,number>;hours:Map<number,number>;clients:Map<string,Counts>;days:Set<string>}
 const per=new Map<number,Per>(),teamCounts=zero(),hours=new Map<number,HourInsight>(),minutes=new Map<string,{calls:number;sdrs:Set<number>}>()
 const daily=new Map<string,{counts:Counts;sdrs:Set<number>}>(),clients=new Map<string,{counts:Counts;sdrs:Set<number>}>(),sdrCells=new Map<number,Map<number,[number,number]>>(),clientCells=new Map<string,Map<number,[number,number]>>()
 const cell=(m:Map<number,[number,number]>,h:number,r:MinuteRow)=>{const c=m.get(h)??[0,0];c[0]+=r.calls;c[1]+=r.connected;m.set(h,c)}
 for(const r of rows){
  if(workspaceFilter&&!workspaceFilter.has(r.workspace_label))continue
  rec.total+=r.calls
  const caller=resolve(r.sdr_name)
  if(caller.kind!=='team'){
   if(caller.kind==='noAgent')rec.noAgent+=r.calls
   else if(caller.kind==='excluded')rec.excludedNonSdr+=r.calls
   else if(caller.kind==='other')rec.otherEmployees+=r.calls
   else{if(caller.kind==='ambiguous')rec.ambiguous+=r.calls;else unmatchedNames.add(caller.name);rec.unattributed+=r.calls;add(unattributed,r)}
   continue
  }
  const id=caller.id
  rec.team+=r.calls;add(teamCounts,r)
  const p=per.get(id)??{counts:zero(),outbound:0,inbound:0,minutes:new Map<string,number>(),hours:new Map<number,number>(),clients:new Map<string,Counts>(),days:new Set<string>()};per.set(id,p)
  add(p.counts,r);if(r.direction==='inbound')p.inbound+=r.calls;else p.outbound+=r.calls
  const absHour=istHourKey(r.minute_utc);p.hours.set(absHour,(p.hours.get(absHour)??0)+r.calls)
  const ctDay=ctDayOf(r.minute_utc);p.days.add(ctDay)
  const dd=daily.get(ctDay)??{counts:zero(),sdrs:new Set<number>()};add(dd.counts,r);dd.sdrs.add(id);daily.set(ctDay,dd)
  const client=clientOf(r.workspace_label),pc=p.clients.get(client.key)??zero();add(pc,r);p.clients.set(client.key,pc)
  const tc=clients.get(client.key)??{counts:zero(),sdrs:new Set<number>()};add(tc.counts,r);tc.sdrs.add(id);clients.set(client.key,tc)
  const hk=istHourOfDayKey(r.minute_utc),hour=hours.get(hk)??{key:hk,label:hourOfDayLabel(hk),calls:0,connected:0,conversations:0,talkSeconds:0};hours.set(hk,hour)
  hour.calls+=r.calls;hour.connected+=r.connected;hour.conversations+=r.conversations;hour.talkSeconds+=r.talk_seconds
  const sc=sdrCells.get(id)??new Map<number,[number,number]>();cell(sc,hk,r);sdrCells.set(id,sc)
  const cc=clientCells.get(client.key)??new Map<number,[number,number]>();cell(cc,hk,r);clientCells.set(client.key,cc)
 }
 for(const r of minuteCounts??rows.filter(r=>!workspaceFilter||workspaceFilter.has(r.workspace_label))){
  const caller=resolve(r.sdr_name),p=caller.kind==='team'?per.get(caller.id):undefined;if(caller.kind!=='team'||!p)continue
  p.minutes.set(r.minute_utc,(p.minutes.get(r.minute_utc)??0)+r.calls)
  const tm=minutes.get(r.minute_utc)??{calls:0,sdrs:new Set<number>()};minutes.set(r.minute_utc,tm);tm.calls+=r.calls;tm.sdrs.add(caller.id)
 }
 const dispositions=new Map<string,{label:string;outcome:CallOutcome;calls:number;bands:[number,number,number,number];seconds:number;sdrs:Set<number>}>()
 const sdrPositives=new Map<number,Positives>(),clientPositives=new Map<string,Positives>(),teamPositives=noPositives()
 for(const r of dispositionRows){
  if(workspaceFilter&&!workspaceFilter.has(r.workspace_label))continue
  const caller=resolve(r.sdr_name);if(caller.kind!=='team')continue
  const g=dispositionGroup(r.dkey),d=dispositions.get(g.label)??{label:g.label,outcome:g.outcome,calls:0,bands:[0,0,0,0] as [number,number,number,number],seconds:0,sdrs:new Set<number>()};dispositions.set(g.label,d)
  d.calls+=r.calls;d.bands[0]+=r.b1;d.bands[1]+=r.b2;d.bands[2]+=r.b3;d.bands[3]+=r.b4;d.seconds+=r.seconds;d.sdrs.add(caller.id)
  if(g.positive){const sp=sdrPositives.get(caller.id)??noPositives();sp[g.positive]+=r.calls;sdrPositives.set(caller.id,sp);const ck=clientOf(r.workspace_label).key,cp=clientPositives.get(ck)??noPositives();cp[g.positive]+=r.calls;clientPositives.set(ck,cp);teamPositives[g.positive]+=r.calls}
 }
 const clientName=(key:string)=>{const label=key.startsWith('w:')?key.slice(2):null;return label!==null?{clientId:null,name:'Unmapped: '+label}:(()=>{const w=workspaces.find(x=>'c'+x.client_id===key)!;return {clientId:w.client_id,name:w.client_name}})()}
 const split=(m:Map<string,Counts>,sdrsOf:(key:string)=>number,positivesOf:(key:string)=>Positives=()=>noPositives()):ClientSplit[]=>[...m.entries()].map(([key,c])=>({...c,key,...clientName(key),sdrs:sdrsOf(key),positives:positivesOf(key)})).sort((a,b)=>b.calls-a.calls||a.name.localeCompare(b.name))
 const selection={from:chicagoDayWindow(day).fromUtc,to:chicagoDayWindow(to).toUtc}
 const busiestHours=new Map<number,{hour:number;rows:MinuteRow[]}>()
 for(const [id,p] of per)busiestHours.set(id,{hour:[...p.hours].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0],rows:[]})
 for(const r of rows){
  if(workspaceFilter&&!workspaceFilter.has(r.workspace_label))continue
  const caller=resolve(r.sdr_name);if(caller.kind!=='team')continue
  const b=busiestHours.get(caller.id)!;if(istHourKey(r.minute_utc)===b.hour)b.rows.push(r)
 }
 const iso=(ms:number)=>new Date(ms).toISOString()
 const busiest=(id:number,minuteCalls:[string,number][]):{busiestMinute:BusiestMinute|null;busiestHour:BusiestHour|null}=>{
  const {hour,rows:hourRows}=busiestHours.get(id)!,start=hour*3600000-IST_OFFSET_MS,end=start+3600000
  const top=[...minuteCalls].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]
  return {
   busiestMinute:top?{...clockOf(top[0]),fromUtc:top[0]+':00.000Z',toUtc:iso(minuteMs(top[0])+60000),calls:top[1],activeMinutes:1,...detailMissing}:null,
   // An IST hour can cross US Central midnight; only the selected days' part is counted.
   busiestHour:{ist:istHourLabel(hour)+' – '+istHourLabel(hour+1),ct:ctClock(iso(start).slice(0,16))+' – '+ctClock(iso(end).slice(0,16)),day:ctDayOf(hourRows.reduce((a,r)=>r.minute_utc<a?r.minute_utc:a,hourRows[0].minute_utc)),
    fromUtc:iso(start)<selection.from?selection.from:iso(start),toUtc:iso(end)>selection.to?selection.to:iso(end),
    calls:hourRows.reduce((n,r)=>n+r.calls,0),activeMinutes:minuteCalls.filter(([m])=>istHourKey(m)===hour).length,...periodDetail(hourRows,clientOf)}
  }
 }
 const sdrs:SdrInsight[]=team.map(m=>{
  const p=per.get(m.id)
  if(!p)return {...zero(),id:m.id,name:m.name,atlId:m.atlId,atlName:m.atlName,matched:false,ownPhoneCalls:0,outbound:0,inbound:0,activeMinutes:0,activeHours:0,activeDays:0,callsPerActiveHour:null,busiestMinute:null,busiestHour:null,burstMinutes:0,firstCall:null,lastCall:null,clients:[],positives:noPositives()}
  const sorted=[...p.minutes.entries()].sort((a,b)=>a[0].localeCompare(b[0]))
  const activeHours=p.hours.size
  const own=level==='CLIENT'?0:[...p.days].reduce((n,d)=>n+ownPhoneCalls(m.id,d,ownPhoneCredits),0)
  return {...p.counts,id:m.id,name:m.name,atlId:m.atlId,atlName:m.atlName,matched:true,ownPhoneCalls:own,outbound:p.outbound+own,inbound:p.inbound,activeMinutes:sorted.length,activeHours,activeDays:p.days.size,callsPerActiveHour:activeHours?Math.round(p.counts.calls/activeHours*10)/10:null,...busiest(m.id,sorted),burstMinutes:sorted.filter(([,n])=>n>BURST_CALLS_PER_MINUTE).length,firstCall:multiDay||!sorted.length?null:clockOf(sorted[0][0]),lastCall:multiDay||!sorted.length?null:clockOf(sorted[sorted.length-1][0]),clients:split(p.clients,()=>1),positives:sdrPositives.get(m.id)??noPositives()}
 }).filter(s=>level!=='CLIENT'||s.matched).sort((a,b)=>b.calls+b.ownPhoneCalls-a.calls-a.ownPhoneCalls||Number(b.matched)-Number(a.matched)||a.name.localeCompare(b.name))
 const minuteList:MinuteInsight[]=[...minutes.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([key,v])=>({key,...clockOf(key),calls:v.calls,sdrs:v.sdrs.size,burstSdrs:[...v.sdrs].filter(id=>(per.get(id)?.minutes.get(key)??0)>BURST_CALLS_PER_MINUTE).length}))
 const hourList=[...hours.values()].sort((a,b)=>a.key-b.key)
 const top=<T extends PeakMinute>(list:T[]):T|null=>[...list].sort((a,b)=>b.calls-a.calls||a.key.localeCompare(b.key)||a.sdrName.localeCompare(b.sdrName))[0]??null
 const peakOf=(s:SdrInsight,p:BusiestMinute|BusiestHour)=>({key:p.fromUtc.slice(0,16),ist:p.ist,ct:p.ct,day:p.day,calls:p.calls,sdrId:s.id,sdrName:s.name})
 const peakMinute=top<PeakMinute>(sdrs.flatMap(s=>s.busiestMinute?[peakOf(s,s.busiestMinute)]:[]))
 const peakHour=top<PeakHour>(sdrs.flatMap(s=>s.busiestHour?[{...peakOf(s,s.busiestHour),connected:s.busiestHour.connected}]:[]))
 const gridHours=hourList.length?Array.from({length:hourList[hourList.length-1].key-hourList[0].key+1},(_,i)=>{const key=hourList[0].key+i;return {key,label:hourOfDayLabel(key)}}):[]
 const cellsOf=(m:Map<number,[number,number]>|undefined)=>gridHours.map(h=>m?.get(h.key)??[0,0] as [number,number])
 const clientList=split(new Map([...clients].map(([k,v])=>[k,v.counts])),key=>clients.get(key)!.sdrs.size,key=>clientPositives.get(key)??noPositives())
 const byWorkspace=new Map(workspaces.map(w=>[w.workspace_label,w])),atls=new Set(teamAtls)
 const teamWorkspaces=level==='SDR'?[]:inbound.flatMap(r=>{
  const w=byWorkspace.get(r.workspace_label),inScope=workspaceFilter?workspaceFilter.has(r.workspace_label):!!w&&w.atl_id!==null&&atls.has(w.atl_id)
  if(!inScope)return []
  const c=clientOf(r.workspace_label);return [{workspace:r.workspace_label,clientId:c.clientId,client:c.name,missed:r.missed,inbound:r.calls}]
 }).sort((a,b)=>b.missed-a.missed||a.client.localeCompare(b.client))
 const firstMinute=multiDay?undefined:minuteList[0]?.key,lastMinute=multiDay?undefined:minuteList.at(-1)?.key
 const ownByDay=(d:string)=>sdrs.reduce((n,s)=>n+(s.matched&&level!=='CLIENT'&&per.get(s.id)?.days.has(d)?ownPhoneCalls(s.id,d,ownPhoneCredits):0),0)
 const dailyList:DayInsight[]=[...daily.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([d,v])=>({day:d,calls:v.counts.calls,ownPhoneCalls:ownByDay(d),connected:v.counts.connected,conversations:v.counts.conversations,talkSeconds:v.counts.talkSeconds,sdrs:v.sdrs.size}))
 return {
  day,to,days:dayRange(day,to).length,multiDay,zone:CALL_INSIGHTS_ZONE,window:{fromUtc:selection.from,toUtc:selection.to},
  team:{...teamCounts,positives:teamPositives,ownPhoneCalls:sdrs.reduce((n,s)=>n+s.ownPhoneCalls,0),sdrs:level==='CLIENT'?sdrs.length:team.length,matchedSdrs:sdrs.filter(s=>s.matched).length,activeMinutes:minuteList.length,peakMinute,peakHour,burstMinutes:sdrs.reduce((n,s)=>n+s.burstMinutes,0),firstCall:firstMinute?clockOf(firstMinute):null,lastCall:lastMinute?clockOf(lastMinute):null},
  hours:hourList,minutes:multiDay?[]:minuteList,daily:dailyList,sdrs,clients:clientList,
  dispositions:[...dispositions.values()].map(d=>({label:d.label,outcome:d.outcome,calls:d.calls,bands:d.bands,seconds:d.seconds,sdrs:d.sdrs.size})).sort((a,b)=>b.calls-a.calls||a.label.localeCompare(b.label)),
  grid:{hours:gridHours,sdrs:sdrs.filter(s=>s.matched).map(s=>({id:s.id,name:s.name,cells:cellsOf(sdrCells.get(s.id))})),clients:clientList.map(c=>({key:c.key,clientId:c.clientId,name:c.name,cells:cellsOf(clientCells.get(c.key))}))},
  level,
  reconciliation:cluster?null:{...rec,unattributedNames:unmatchedNames.size},
  unattributed:cluster?null:unattributed,
  missedInbound:{org:cluster?null:inbound.reduce((n,r)=>n+r.missed,0),orgInbound:cluster?null:inbound.reduce((n,r)=>n+r.calls,0),team:level==='SDR'||!teamAtls.length&&!workspaceFilter?null:teamWorkspaces.reduce((n,r)=>n+r.missed,0),workspaces:teamWorkspaces,unmappedWorkspaces:cluster?null:inbound.filter(r=>r.missed>0&&!byWorkspace.has(r.workspace_label)).length},
  truncated
 }
}

/** `[SDR id, raw SAGI caller name, from, to)` for each SDR's busiest minute. */
export function busiestMinuteWindows(c:CallInsights,callers:Map<string,number>):[number,string,string,string][]{
 const byId=new Map(c.sdrs.map(s=>[s.id,s.busiestMinute]))
 return [...callers].flatMap(([name,id])=>{const p=byId.get(id);return p?[[id,name,p.fromUtc,p.toUtc] as [number,string,string,string]]:[]})
}
/** Adds outcomes, clients and dispositions to each SDR's busiest minute. */
export function withBusiestMinutes(c:CallInsights,rows:(MinuteRow&{sdrId:number})[],workspaces:WorkspaceClient[]):CallInsights{
 const clientOf=workspaceClients(workspaces),byId=new Map<number,MinuteRow[]>()
 for(const r of rows)byId.set(r.sdrId,[...byId.get(r.sdrId)??[],r])
 return {...c,sdrs:c.sdrs.map(s=>{const found=byId.get(s.id);return s.busiestMinute&&found?{...s,busiestMinute:{...s.busiestMinute,...periodDetail(found,clientOf)}}:s})}
}

/** Average per SDR who called in the selection; rates are pooled over the team's
 * SuperAGI calls. Returns no names or per-person figures. */
export function teamAverage(c:CallInsights){
 const active=c.sdrs.filter(s=>s.matched),n=active.length
 if(!n)return null
 const sum=(f:(s:SdrInsight)=>number)=>active.reduce((a,s)=>a+f(s),0),per=(x:number)=>Math.round(x/n*10)/10
 const calls=sum(s=>s.calls),connected=sum(s=>s.connected),conversations=sum(s=>s.conversations),hourly=active.map(s=>s.callsPerActiveHour).filter((x):x is number=>x!==null)
 const positive=(s:SdrInsight)=>Object.values(s.positives).reduce((a,x)=>a+x,0)
 return {sdrs:n,calls:per(calls+sum(s=>s.ownPhoneCalls)),busiestMinuteCalls:per(sum(s=>s.busiestMinute?.calls??0)),busiestHourCalls:per(sum(s=>s.busiestHour?.calls??0)),connected:per(connected),conversations:per(conversations),talkSeconds:Math.round(sum(s=>s.talkSeconds)/n),wrongNumbers:per(sum(s=>s.wrongNumbers)),positives:per(sum(positive)),meetings:per(sum(s=>s.positives.meeting)),connectionRate:calls?Math.round(connected/calls*1000)/10:null,conversationRate:calls?Math.round(conversations/calls*1000)/10:null,blankRate:calls?Math.round(sum(s=>s.blank)/calls*1000)/10:null,callsPerActiveHour:hourly.length?Math.round(hourly.reduce((a,x)=>a+x,0)/hourly.length*10)/10:null}
}
