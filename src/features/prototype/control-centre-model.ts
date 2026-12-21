import {CONTROL_THRESHOLDS as T,type AccountPriority,type SdrRisk} from './control-centre-thresholds.ts'
import type {AtlFilter} from './story-sdr-management-model.ts'

export type CallRow={sdr:number;day:string;client:number|null;atl:number|null;calls:number;connected:number;conversations:number;talk:number;cost:number;outbound:number;first:string|null}
export type PlanRow={sdr:number;client:number;day:string;calls:number;atl:number|null}
export type HourRow={hour:number;weekday:number;sdr:number;atl:number|null;calls:number;connected:number}
export type MeetingRow={day:string;sdr:number;atl:number|null;client:number|null;outcome:string;confirmed:boolean;lead:number|null;tasksDone:number;tasksSkipped:number;tasksPlanned:number;tlRating?:number|null;amRating?:number|null}
export type ControlData={sagiFrom:string;costUnit:string;callsAvailable:boolean;calls:CallRow[];lastCall:Record<string,string>;hours:HourRow[];
 missedInbound:{client:number;missed:number;calledBack:number}[];unattributed:{name:string;calls:number}[];dispositions:{name:string;calls:number}[];
 freshness:Record<string,unknown>|null;planTargets?:Record<string,number|null>;plansAvailable:boolean;planned:PlanRow[];todayPlan:{sdr:number;client:number;calls:number}[];defaultCapacity:number|null;capacity:Record<string,number>;
 clientTargets:Record<string,number|null>;lastQbo:Record<string,string>;campaigns:Record<string,{pending:number;overdue:number;live:number}>;
 coeAvailable:boolean;coe:Record<string,{workbooks:number|null;prepared:number|null}>;unmappedWorkbooks:number|null;meetings:MeetingRow[]}

const isWeekday=(day:string)=>{const w=new Date(day+'T00:00:00Z').getUTCDay();return w!==0&&w!==6}
const shift=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
export function weekdaysBetween(from:string,to:string){let n=0;for(let d=from;d<=to;d=shift(d,1))if(isWeekday(d))n++;return n}
export const ratio=(a:number,b:number)=>b>0?a/b:null
export const pct=(a:number,b:number)=>b>0?Math.round(1000*a/b)/10:null

/** Page ATL filter on the Control Centre rows; clients follow the already narrowed client list. */
export function narrowControl(c:ControlData,atl:AtlFilter,clients:Set<number>):ControlData{
 const want=(a:number|null)=>atl===''||(atl==='unassigned'?a===null:a===atl)
 const sdrs=new Set([...c.calls,...c.planned,...c.meetings].filter(r=>want(r.atl)).map(r=>r.sdr))
 return {...c,calls:c.calls.filter(r=>want(r.atl)),planned:c.planned.filter(r=>want(r.atl)),hours:c.hours.filter(r=>want(r.atl)),meetings:c.meetings.filter(r=>want(r.atl)),
  todayPlan:atl===''?c.todayPlan:c.todayPlan.filter(r=>sdrs.has(r.sdr)||clients.has(r.client)),
  missedInbound:atl===''?c.missedInbound:c.missedInbound.filter(r=>clients.has(r.client))}
}

/** Month-to-date projection at weekday pace; null outside a current month-to-date period. */
export function projectMonth(total:number,from:string,to:string,today:string){
 const start=today.slice(0,8)+'01',end=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),0)).toISOString().slice(0,10)
 if(from!==start||to!==today)return null
 const elapsed=weekdaysBetween(start,today),month=weekdaysBetween(start,end)
 return elapsed?Math.round(total/elapsed*month*10)/10:null
}
export function accountPriority(actual:number,target:number|null,projected:number|null):AccountPriority{
 if(target===null)return 'No target'
 if(actual>=target)return 'Achieved'
 if(actual<=T.account.criticalMaxQbos)return 'Critical'
 if(actual/target<T.account.highBelowShare)return 'High'
 if(projected!==null&&projected<target)return 'Watch'
 return 'On track'
}

export type SdrStats={sdr:number;calls:number;connected:number;conversations:number;talk:number;days:number;qbos:number;tlRatings:number[];shows:number;resolved:number}
export function workingDaysSince(day:string|undefined,today:string){if(!day)return Infinity;let n=0;for(let d=shift(day,1);d<=today;d=shift(d,1))if(isWeekday(d))n++;return n}
export function sdrRisks(s:SdrStats,lastCall:string|undefined,today:string):SdrRisk[]{
 const out:SdrRisk[]=[],r=T.sdrRisk
 if(s.calls>0&&s.qbos===0)out.push('noQbos')
 if(s.calls>=r.minCallsForRates&&1000*s.qbos/s.calls<r.lowYieldPer1000)out.push('lowYield')
 if(s.calls>=r.minCallsForRates&&s.connected/s.calls<r.lowConnectShare)out.push('lowConnect')
 if(workingDaysSince(lastCall,today)>r.noRecentCallsWorkingDays)out.push('noRecentCalls')
 if(s.tlRatings.length>=r.minRatedMeetings&&s.tlRatings.reduce((a,b)=>a+b,0)/s.tlRatings.length<r.lowTlRating)out.push('lowRating')
 return out
}
export type Hint={theme:string;tone:'red'|'amber'|'green'|'gray';why:string}
export function coachingHint(s:SdrStats):Hint{
 const c=T.coaching,per=s.calls?1000*s.qbos/s.calls:0,connect=s.calls?s.connected/s.calls:0,engage=s.connected?s.conversations/s.connected:0,f=(n:number)=>Math.round(n*10)/10
 if(s.calls===0)return {theme:'Coverage check',tone:'gray',why:'No SAGI calls in the period; check role, leave or email work first.'}
 if(s.calls>=c.minCalls&&s.qbos===0)return {theme:'Discovery & closing',tone:'red',why:s.conversations.toLocaleString('en-US')+' conversations and no qualifying QBO.'}
 if(s.calls>=c.minCalls&&connect<c.lowConnect)return {theme:'Targeting & data',tone:'red',why:f(connect*100)+'% connected; review lists, timing and dialer.'}
 if(s.calls>=c.minCalls&&s.connected>=c.minConnections&&engage<c.lowEngagement)return {theme:'Opening & engagement',tone:'amber',why:f(engage*100)+'% of connections became 30s+ conversations.'}
 if(s.calls>=c.minCalls&&per<c.discoveryPer1000)return {theme:'Discovery & closing',tone:'red',why:f(per)+' QBOs per 1,000 calls.'}
 if(s.calls>=c.minCalls&&per<c.conversionPer1000)return {theme:'Conversion coaching',tone:'amber',why:f(per)+' QBOs per 1,000 calls.'}
 if(s.resolved>=c.minResolvedMeetings&&s.shows/s.resolved<c.lowShowRate)return {theme:'Meeting commitment',tone:'amber',why:f(100*s.shows/s.resolved)+'% resolved show rate.'}
 if(s.calls<c.minCalls)return {theme:'Limited sample',tone:'gray',why:'Under '+c.minCalls.toLocaleString('en-US')+' calls in the period.'}
 return {theme:'Peer benchmark',tone:'green',why:'Share what works; account and channel mix may differ.'}
}

/** Planned vs actual per SDR × client from the allocation as it stood each weekday; also calls outside any plan. */
/** Outbound calls against the allocation as it stood each weekday; calls on a day with no
 * plan for that SDR and client count as outside the plan, from the client's first recorded plan day. */
export function planVsActual(c:ControlData){
 const pairs=new Map<string,{sdr:number;client:number;planned:number;plannedDays:number;actual:number;outsideCalls:number;outside:boolean}>()
 const get=(sdr:number,client:number)=>{const k=sdr+'|'+client;let x=pairs.get(k);if(!x){x={sdr,client,planned:0,plannedDays:0,actual:0,outsideCalls:0,outside:false};pairs.set(k,x)}return x}
 const planDays=new Set<string>(),firstPlan=new Map<number,string>()
 for(const p of c.planned){const x=get(p.sdr,p.client);x.planned+=p.calls;x.plannedDays++;planDays.add(p.sdr+'|'+p.client+'|'+p.day);if(!firstPlan.has(p.client)||p.day<firstPlan.get(p.client)!)firstPlan.set(p.client,p.day)}
 for(const r of c.calls){const first=r.client===null?undefined:firstPlan.get(r.client);if(r.client===null||r.outbound<=0||first===undefined||r.day<first)continue
  const x=get(r.sdr,r.client);if(planDays.has(r.sdr+'|'+r.client+'|'+r.day))x.actual+=r.outbound;else x.outsideCalls+=r.outbound}
 for(const x of pairs.values())x.outside=x.planned===0&&x.outsideCalls>0
 return [...pairs.values()]
}

export function meetingQuality(rows:MeetingRow[],from:string,to:string){
 const now=rows.filter(r=>r.day>=from&&r.day<=to),count=(o:string)=>now.filter(r=>r.outcome===o).length
 const shows=count('Show'),noShows=count('No Show'),leads=now.map(r=>r.lead).filter((n):n is number=>n!==null).sort((a,b)=>a-b)
 const confirmed=now.filter(r=>r.confirmed&&['Show','No Show'].includes(r.outcome)),unconfirmed=now.filter(r=>!r.confirmed&&['Show','No Show'].includes(r.outcome))
 return {scheduled:now.length,shows,noShows,rescheduled:count('Rescheduled'),cancelled:count('Cancelled'),declined:count('Declined'),pending:now.length-shows-noShows-count('Rescheduled')-count('Cancelled')-count('Declined'),
  showRate:pct(shows,shows+noShows),attendance:pct(shows,now.length),
  confirmedShowRate:pct(confirmed.filter(r=>r.outcome==='Show').length,confirmed.length),unconfirmedShowRate:pct(unconfirmed.filter(r=>r.outcome==='Show').length,unconfirmed.length),confirmedCount:confirmed.length,
  medianLead:leads.length?leads[Math.floor(leads.length/2)]:null,
  leadBuckets:[['0–2 days',(n:number)=>n<=2],['3–7 days',(n:number)=>n>2&&n<=7],['8–14 days',(n:number)=>n>7&&n<=14],['15+ days',(n:number)=>n>14]].map(([label,test])=>({label:label as string,count:leads.filter(test as (n:number)=>boolean).length})),
  tasks:{done:now.reduce((n,r)=>n+r.tasksDone,0),skipped:now.reduce((n,r)=>n+r.tasksSkipped,0),planned:now.reduce((n,r)=>n+r.tasksPlanned,0)}}
}

/** First call today in IST minutes since midnight; null when no call today. */
export function firstCallIstMinutes(rows:CallRow[],sdr:number,today:string){
 const first=rows.filter(r=>r.sdr===sdr&&r.day===today&&r.first).map(r=>Date.parse(r.first!)).sort((a,b)=>a-b)[0]
 if(first===undefined)return null
 const ist=new Date(first+330*60000)
 return ist.getUTCHours()*60+ist.getUTCMinutes()
}
export const istMinutes=(hhmm:string)=>{const [h,m]=hhmm.split(':').map(Number);return h*60+m}
export function nowIstMinutes(now=Date.now()){const ist=new Date(now+330*60000);return ist.getUTCHours()*60+ist.getUTCMinutes()}
