/** V2 campaign-cycle scheduling contract.
 * Pure deterministic planning; no DB, Slack, R2 or clock side effects.
 * Legacy campaigns do not acquire this contract implicitly.
 * Dates are IST business dates; timestamps are UTC. One day = two slots.
 */
import {dateShift,istParts,numericId,validDate} from './campaign-core.ts';

export const SCHEDULE_VERSION=2;
export const DEFAULT_CONTACT_BENCHMARK=350;
export const DEFAULT_EFFORT_SLOTS=2;
export const WEEK_CAPACITY_SLOTS=10;
export const MAX_CYCLE_WEEKS=26;
export const MAX_OWNER_CYCLES=200;
export type Slot={date:string;half:0|1};
export type DeliveryStatus='PENDING'|'IN_PROGRESS'|'BLOCKED'|'COMPLETED'|'CANCELLED';
export type WorkbookReceipt={
 workbookId:number;mappingRecordId:string;sourceCreatedAtUtc:string;
 submittedAtUtc:string;preparedRows:number;actorId:number;
 strategyVersion?:number;verification?:{status:'VERIFIED'|'REJECTED';actorId:number;assignedReviewerId:number|null;atUtc:string;reason:string};
};
export type Delivery={
 id:string;week:number;releaseDate:string;effortSlots:number;status:DeliveryStatus;
 originalStart:Slot|null;originalDue:Slot|null;forecastStart:Slot|null;forecastDue:Slot|null;
 actualCompletedAtUtc:string|null;reason:string|null;submissions:WorkbookReceipt[];
};
export type Review={
 id:string;dependsOn:string;originalDue:string;forecastDue:string;
 status:'PENDING'|'COMPLETED'|'CANCELLED';actualCompletedAtUtc:string|null;actualLaunchDue?:string;decision?:string;reason?:string;briefVersion?:number;
};
export type Cycle={
 version:2;policy?:'FIXED_WEEKLY';campaignId:string;cycleNumber:number;clientId:number;
 coeId:number|null;atlId:number|null;pmId:number|null;
 createdAtUtc:string;startDate:string;durationWeeks:number;
 plannedLaunchDate?:string;actualLaunchDate?:string;
 strategyVersion:number;priority:'NORMAL'|'URGENT';
 state:'ACTIVE'|'PAUSED'|'COMPLETED'|'CANCELLED';
 contactBenchmark:number;deliveries:Delivery[];reviews:Review[];
};
export type CycleInput={
 campaignId:string;cycleNumber:number;clientId:number;coeId:number|null;atlId:number|null;pmId:number|null;
 createdAtUtc:string;startDate:string;durationWeeks:number;strategyVersion:number;plannedLaunchDate?:string;
 priority?:'NORMAL'|'URGENT';contactBenchmark?:number;effortSlots?:number;
 reviews?:{key:string;week:number;due:string}[];
};
const requireRule=(ok:unknown,message:string)=>{if(!ok)throw Error(message)};
const whole=(n:number,min:number,max:number)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const stamp=(s:string)=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s)&&Number.isFinite(Date.parse(s));
export function isBusinessDay(date:string){
 requireRule(validDate(date),'Invalid business date');
 const day=new Date(date+'T00:00:00Z').getUTCDay();
 return day!==0&&day!==6;
}
export function businessDate(date:string){
 requireRule(validDate(date),'Invalid business date');
 let d=date;while(!isBusinessDay(d))d=dateShift(d,1);return d;
}
/** Positive and negative offsets count only Mon-Fri. Offset zero normalizes forward. */
export function shiftBusiness(date:string,days:number){
 requireRule(whole(days,-3660,3660),'Invalid business-day offset');
 let d=businessDate(date);const dir=days<0?-1:1;
 for(let left=Math.abs(days);left>0;){d=dateShift(d,dir);if(isBusinessDay(d))left--}
 return d;
}
export function businessDifference(from:string,to:string):number{
 requireRule(validDate(from)&&validDate(to),'Invalid date difference');
 if(from===to)return 0;
 if(from>to)return -businessDifference(to,from);
 let d=from,n=0;
 while(d<to){d=dateShift(d,1);if(isBusinessDay(d))n++;requireRule(n<=3660,'Schedule horizon exceeded')}
 return n;
}
export function localDate(utc:string){
 requireRule(stamp(utc),'Invalid UTC timestamp');
 const p=istParts(new Date(utc));return [p.year,String(p.month).padStart(2,'0'),String(p.day).padStart(2,'0')].join('-');
}
const cycleId=(c:Pick<Cycle,'campaignId'|'cycleNumber'>)=>c.campaignId+':CYCLE:'+String(c.cycleNumber).padStart(4,'0');
export function cycleRecordId(c:Pick<Cycle,'campaignId'|'cycleNumber'>){
 return c.cycleNumber===1?c.campaignId:c.campaignId+':DOCUMENT:SCHEDULE_CYCLE:'+String(c.cycleNumber).padStart(4,'0');
}
const later=(a:string,b:string)=>a>b?a:b;
const slotKey=(s:Slot)=>s.date+':'+s.half;
const nextSlot=(s:Slot):Slot=>s.half===0?{date:s.date,half:1}:{date:shiftBusiness(s.date,1),half:0};
function monday(date:string){let d=businessDate(date);while(new Date(d+'T00:00:00Z').getUTCDay()!==1)d=dateShift(d,-1);return d}
export function createCycle(input:CycleInput):Cycle{
 requireRule(/^\d+-\d{2}-\d{2}-\d{4}(?:-\d{2})?$/.test(input.campaignId)&&input.campaignId.startsWith(input.clientId+'-'),'Invalid campaign identity');
 requireRule(numericId(input.clientId)&&(input.pmId===null||numericId(input.pmId))&&(input.coeId===null||numericId(input.coeId))&&(input.atlId===null||numericId(input.atlId)),'Invalid frozen team');
 requireRule(stamp(input.createdAtUtc)&&validDate(input.startDate)&&whole(input.cycleNumber,1,9999)&&whole(input.durationWeeks,1,MAX_CYCLE_WEEKS)&&whole(input.strategyVersion,0,1000000),'Invalid cycle');
 requireRule(input.priority===undefined||input.priority==='NORMAL'||input.priority==='URGENT','Invalid priority');
 const effort=input.effortSlots??DEFAULT_EFFORT_SLOTS,benchmark=input.contactBenchmark??DEFAULT_CONTACT_BENCHMARK;
 requireRule(whole(effort,1,10)&&whole(benchmark,1,100000),'Invalid capacity policy');
 requireRule(input.plannedLaunchDate===undefined||validDate(input.plannedLaunchDate),'Invalid planned launch');
 const start=businessDate(input.startDate),id=cycleId(input);
 const deliveries:Delivery[]=Array.from({length:input.durationWeeks},(_,i)=>({
  id:id+':SHEET:'+String(i+1).padStart(2,'0'),week:i+1,releaseDate:shiftBusiness(start,i*5),
  effortSlots:effort,status:'PENDING',originalStart:null,originalDue:null,forecastStart:null,forecastDue:null,
  actualCompletedAtUtc:null,reason:null,submissions:[],
 }));
 const reviews=(input.reviews||[]).map(r=>{
  requireRule(/^[A-Z0-9_-]{1,32}$/.test(r.key)&&whole(r.week,1,input.durationWeeks)&&validDate(r.due),'Invalid review dependency');
  const due=businessDate(r.due);
  requireRule(due>=deliveries[r.week-1].releaseDate,'Review precedes delivery release');
  return {id:id+':REVIEW:'+r.key,dependsOn:deliveries[r.week-1].id,originalDue:due,forecastDue:due,status:'PENDING' as const,actualCompletedAtUtc:null};
 });
 requireRule(reviews.length<=10&&new Set(reviews.map(r=>r.id)).size===reviews.length,'Duplicate or excessive review milestones');
 return {version:2,campaignId:input.campaignId,cycleNumber:input.cycleNumber,clientId:input.clientId,
  coeId:input.coeId,atlId:input.atlId,pmId:input.pmId,createdAtUtc:input.createdAtUtc,startDate:start,
  durationWeeks:input.durationWeeks,...(input.plannedLaunchDate?{plannedLaunchDate:businessDate(input.plannedLaunchDate)}:{}),strategyVersion:input.strategyVersion,priority:input.priority??'NORMAL',
  state:'ACTIVE',contactBenchmark:benchmark,deliveries,reviews};
}
/** Extension inherits strategy and frozen team. No completed prerequisite is cloned. */
export function extendCycle(previous:Cycle,input:{createdAtUtc:string;startDate:string;durationWeeks:number;strategyVersion?:number;reviews?:CycleInput['reviews']}):Cycle{
 const earliest=shiftBusiness(previous.startDate,previous.durationWeeks*5);
 requireRule(validDate(input.startDate)&&businessDate(input.startDate)>=earliest,'Extension overlaps an existing cycle');
 return createCycle({campaignId:previous.campaignId,cycleNumber:previous.cycleNumber+1,clientId:previous.clientId,
  coeId:previous.coeId,atlId:previous.atlId,pmId:previous.pmId,createdAtUtc:input.createdAtUtc,startDate:input.startDate,
  durationWeeks:input.durationWeeks,strategyVersion:input.strategyVersion??previous.strategyVersion,
  contactBenchmark:previous.contactBenchmark,effortSlots:previous.deliveries[0]?.effortSlots??DEFAULT_EFFORT_SLOTS,
  priority:previous.priority,reviews:input.reviews});
}
type Job={cycle:Cycle;delivery:Delivery};
export type CapacityAlert={ownerId:number;weekOf:string;requiredSlots:number;availableSlots:number};
export type PlanningResult={cycles:Cycle[];capacityAlerts:CapacityAlert[];unassigned:string[];atRisk:string[]};
const priority=(j:Job)=>j.delivery.status==='IN_PROGRESS'?0:j.cycle.priority==='URGENT'?1:2;
const order=(a:Job,b:Job)=>priority(a)-priority(b)||Date.parse(a.cycle.createdAtUtc)-Date.parse(b.cycle.createdAtUtc)||a.cycle.campaignId.localeCompare(b.cycle.campaignId)||a.cycle.cycleNumber-b.cycle.cycleNumber||a.delivery.week-b.delivery.week;
function findFit(start:Slot,effort:number,occupied:Set<string>):Slot[]{
 let cursor=start;
 for(let attempt=0;attempt<8000;attempt++){
  if(effort>=2&&cursor.half===1){cursor=nextSlot(cursor);continue}
  const span:Slot[]=[];let p=cursor;
  for(let n=0;n<effort;n++){span.push(p);p=nextSlot(p)}
  if(span.every(s=>!occupied.has(slotKey(s))))return span;
  cursor=nextSlot(cursor);
 }
 throw Error('Schedule horizon exhausted');
}
export function planCycles(source:readonly Cycle[],today:string):PlanningResult{
 requireRule(validDate(today),'Invalid planning date');
 requireRule(new Set(source.map(cycleId)).size===source.length,'Duplicate campaign cycle');
 const cycles=structuredClone(source) as Cycle[],floor=businessDate(today);
 const jobs=new Map<number,Job[]>(),capacityAlerts:CapacityAlert[]=[],unassigned:string[]=[],atRisk:string[]=[];
 const completedToday=new Set<number>();
 for(const c of cycles){
  requireRule(c.version===2,'Legacy or unknown schedule version');
  if(c.policy==='FIXED_WEEKLY'){for(const d of c.deliveries)if(!['COMPLETED','CANCELLED'].includes(d.status)&&d.forecastDue&&d.forecastDue.date<today)atRisk.push(d.id);continue}
  for(const d of c.deliveries){
   if(c.coeId!==null&&d.status==='COMPLETED'&&d.actualCompletedAtUtc&&localDate(d.actualCompletedAtUtc)===floor)completedToday.add(c.coeId);
   if(c.state!=='ACTIVE'||d.status==='COMPLETED'||d.status==='CANCELLED')continue;
   if(c.coeId===null){unassigned.push(d.id);d.forecastStart=null;d.forecastDue=null;continue}
   const list=jobs.get(c.coeId)||[];list.push({cycle:c,delivery:d});jobs.set(c.coeId,list);
  }
 }
 for(const [owner,list] of jobs){
  requireRule(new Set(list.map(j=>cycleId(j.cycle))).size<=MAX_OWNER_CYCLES,'Owner schedule too large; no partial calculation');
  const occupied=new Set<string>(),weekly=new Map<string,number>();
  if(completedToday.has(owner)){occupied.add(floor+':0');occupied.add(floor+':1')}
  for(const j of list){
   const week=monday(later(floor,j.delivery.releaseDate));
   weekly.set(week,(weekly.get(week)||0)+j.delivery.effortSlots);
  }
  for(const [weekOf,requiredSlots] of weekly){
   const days=weekOf===monday(floor)?5-businessDifference(weekOf,floor):5;
   const availableSlots=Math.max(0,days*2-(weekOf===monday(floor)&&completedToday.has(owner)?2:0));
   if(requiredSlots>availableSlots)capacityAlerts.push({ownerId:owner,weekOf,requiredSlots,availableSlots});
  }
  let cursor:Slot={date:floor,half:0};
  const remaining=list.slice();
  while(remaining.length){
   let eligible=remaining.filter(j=>j.delivery.releaseDate<=cursor.date);
   if(!eligible.length){
    cursor={date:remaining.map(j=>j.delivery.releaseDate).sort()[0],half:0};eligible=remaining.filter(j=>j.delivery.releaseDate<=cursor.date);
   }
   eligible.sort(order);
   const j=eligible[0],d=j.delivery;
   const span=findFit(cursor,d.effortSlots,occupied);
   // If the next free slot falls in a later date, re-evaluate newly released urgent work first.
   if(span[0].date>cursor.date){cursor=span[0];continue}
   remaining.splice(remaining.indexOf(j),1);
   span.forEach(s=>occupied.add(slotKey(s)));
   const start=span[0],due=span[span.length-1];
   if(!d.originalStart)d.originalStart={...start};
   if(!d.originalDue)d.originalDue={...due};
   if(d.status!=='IN_PROGRESS'||!d.forecastStart)d.forecastStart={...start};
   d.forecastDue={...due};
   if(d.status==='BLOCKED'||due.date>d.originalDue.date||due.date>shiftBusiness(d.releaseDate,4))atRisk.push(d.id);
   cursor=nextSlot(due);
  }
 }
 for(const c of cycles)if(c.state==='ACTIVE'&&c.policy!=='FIXED_WEEKLY')for(const r of c.reviews){
  if(r.status!=='PENDING')continue;
  const d=c.deliveries.find(x=>x.id===r.dependsOn);
  if(!d||!d.originalDue)continue;
  const actual=d.actualCompletedAtUtc?localDate(d.actualCompletedAtUtc):d.forecastDue?.date;
  if(!actual)continue;
  const shift=businessDifference(d.originalDue.date,actual);
  const launch=c.cycleNumber===1?projectedLaunchDate(c):null;
  const launchReview=launch?shiftBusiness(launch,r.id.endsWith(':REVIEW:REVIEW-01')?14:21):null;
  r.forecastDue=later(businessDate(actual),r.actualLaunchDue??launchReview??shiftBusiness(r.originalDue,shift));
 }
 return {cycles,capacityAlerts,unassigned,atRisk};
}
/** Preserve the existing seven-business-day first-list-to-launch dependency,
 * while the explicit actual launch anchor supersedes provisional forecasts. */
export function projectedLaunchDate(c:Cycle):string|null{
 if(c.policy==='FIXED_WEEKLY')return c.actualLaunchDate??c.plannedLaunchDate??c.startDate;
 if(c.actualLaunchDate)return businessDate(c.actualLaunchDate);
 if(!c.plannedLaunchDate)return null;
 const first=c.deliveries[0],due=first?.actualCompletedAtUtc?businessDate(localDate(first.actualCompletedAtUtc)):first?.forecastDue?.date;
 if(!first?.originalDue||!due)return null;
 return later(shiftBusiness(c.plannedLaunchDate,businessDifference(first.originalDue.date,due)),shiftBusiness(due,7));
}
export function projectedTaskDates(c:Cycle):Record<string,string|null>{
 const first=c.deliveries[0],due=first?.actualCompletedAtUtc?businessDate(localDate(first.actualCompletedAtUtc)):first?.forecastDue?.date;
 const launch=projectedLaunchDate(c);
 const dates:Record<string,string|null>={'LIST-01':first?.forecastDue?.date??null,'LIST-02':c.policy==='FIXED_WEEKLY'?(first?.forecastDue?.date??null):due?shiftBusiness(due,2):null};
 if(c.plannedLaunchDate){dates['PREP-01']=launch?(c.policy==='FIXED_WEEKLY'?launch:shiftBusiness(launch,-2)):null;dates['LAUNCH-01']=launch}
 for(const r of c.reviews)if(r.id.endsWith(':REVIEW:REVIEW-01')||r.id.endsWith(':REVIEW:REVIEW-02'))dates[r.id.endsWith(':REVIEW:REVIEW-01')?'REVIEW-01':'REVIEW-02']=r.forecastDue;
 return dates;
}
export function preparedRows(d:Delivery){return d.submissions.reduce((n,s)=>n+s.preparedRows,0)}
export function delayWorkingDays(d:Delivery){
 return d.originalDue&&d.actualCompletedAtUtc?Math.max(0,businessDifference(d.originalDue.date,localDate(d.actualCompletedAtUtc))):null;
}
/** Caller must reverify a canonical same-client Cleaner mapping, source timestamp,
 * permission, and mapping uniqueness in the committed DB transaction.
 * A receipt is frozen evidence, not an assertion of unique contacts. */
export function submitWorkbook(source:Cycle,id:string,receipt:WorkbookReceipt,complete:boolean,reason=''):Cycle{
 requireRule(source.state==='ACTIVE','Cycle is not active');
 requireRule(numericId(receipt.workbookId)&&numericId(receipt.actorId)&&typeof receipt.mappingRecordId==='string'&&receipt.mappingRecordId.startsWith(source.campaignId+':METRIC:')&&whole(receipt.preparedRows,1,1000000),'Invalid canonical workbook receipt');
 requireRule(stamp(receipt.sourceCreatedAtUtc)&&stamp(receipt.submittedAtUtc)&&Date.parse(receipt.submittedAtUtc)>=Date.parse(receipt.sourceCreatedAtUtc),'Invalid source timestamp');
 requireRule(typeof reason==='string'&&reason.length<=1000,'Invalid delivery reason');
 const c=structuredClone(source),d=c.deliveries.find(x=>x.id===id);
 if(!d||d.status==='CANCELLED')throw Error('Delivery unavailable');
 requireRule(d.submissions.length<64,'Delivery receipt limit reached');
 requireRule(!c.deliveries.some(x=>x.submissions.some(s=>s.workbookId===receipt.workbookId||s.mappingRecordId===receipt.mappingRecordId)),'Workbook is already attributed to this cycle');
 requireRule(d.status!=='BLOCKED','Resolve blocked delivery before submitting');
 requireRule(!d.actualCompletedAtUtc||Date.parse(receipt.submittedAtUtc)>=Date.parse(d.actualCompletedAtUtc),'Additional receipt precedes recorded completion');
 d.submissions.push({...receipt});
 if(d.status!=='COMPLETED'&&complete){
  requireRule(!!d.originalDue,'A committed schedule is required before completion');
  requireRule(preparedRows(d)>=c.contactBenchmark||reason.trim().length>=3,'Explain delivery below the contact benchmark');
  d.status='COMPLETED';d.actualCompletedAtUtc=receipt.submittedAtUtc;d.reason=reason.trim()||null;
 }else if(d.status!=='COMPLETED'){d.status='IN_PROGRESS'}
 // An additional workbook is a new receipt, never a rewrite of completion.
 return c;
}


/** One calendar-week commitment per sheet. Keep the existing cycle storage
 * format and stable delivery IDs; capacity forecasts are not a write policy. */
export function createWeeklyCycle(input:Omit<CycleInput,'reviews'>):Cycle{
 const c=createCycle({...input,reviews:[]});
 c.policy='FIXED_WEEKLY';c.startDate=input.startDate;c.plannedLaunchDate=input.plannedLaunchDate;
 for(const d of c.deliveries){
  d.releaseDate=dateShift(c.startDate,(d.week-1)*7);
  d.originalStart={date:d.releaseDate,half:0};d.forecastStart={...d.originalStart};
  d.originalDue={date:dateShift(d.releaseDate,6),half:1};d.forecastDue={...d.originalDue};
 }
 const keys=c.cycleNumber===1?[['REVIEW-01',14],['REVIEW-02',21]] as const:[['EXTENSION',c.durationWeeks*7]] as const;
 c.reviews=keys.map(([key,offset])=>({id:cycleId(c)+':REVIEW:'+key,dependsOn:'',originalDue:dateShift(c.startDate,offset),forecastDue:dateShift(c.startDate,offset),status:'PENDING',actualCompletedAtUtc:null}));
 return c;
}
export function anchorWeeklyLaunch(source:Cycle,date:string):Cycle{
 requireRule(source.policy==='FIXED_WEEKLY'&&source.cycleNumber===1&&validDate(date)&&!source.actualLaunchDate,'Invalid or repeated campaign start');
 const c=structuredClone(source);c.actualLaunchDate=date;c.startDate=date;
 for(const d of c.deliveries)if(d.status!=='COMPLETED'&&d.status!=='CANCELLED'){
  d.releaseDate=dateShift(date,(d.week-1)*7);d.forecastStart={date:d.releaseDate,half:0};d.forecastDue={date:dateShift(d.releaseDate,6),half:1};
 }
 for(const r of c.reviews)if(r.status==='PENDING'){r.actualLaunchDue=dateShift(date,r.id.endsWith('REVIEW-01')?14:21);r.forecastDue=r.actualLaunchDue}
 return c;
}
export function appendWeeklyWorkbook(source:Cycle,id:string,receipt:WorkbookReceipt):Cycle{
 requireRule(source.policy==='FIXED_WEEKLY'&&source.state==='ACTIVE','Weekly cycle unavailable');
 requireRule(numericId(receipt.workbookId)&&numericId(receipt.actorId)&&whole(receipt.preparedRows,1,1000000)&&receipt.mappingRecordId.startsWith(source.campaignId+':METRIC:'),'Invalid workbook receipt');
 requireRule(stamp(receipt.sourceCreatedAtUtc)&&stamp(receipt.submittedAtUtc)&&Date.parse(receipt.submittedAtUtc)>=Date.parse(receipt.sourceCreatedAtUtc),'Invalid source timestamp');
 const c=structuredClone(source),d=c.deliveries.find(d=>d.id===id);
 requireRule(d&&d.status!=='CANCELLED','Delivery unavailable');if(!d)throw Error('Delivery unavailable');
 requireRule(d.submissions.length<64&&!c.deliveries.some(x=>x.submissions.some(r=>r.workbookId===receipt.workbookId||r.mappingRecordId===receipt.mappingRecordId)),'Duplicate workbook or receipt limit');
 d.submissions.push({...receipt});
 if(d.status!=='COMPLETED'){d.status='COMPLETED';d.actualCompletedAtUtc=receipt.submittedAtUtc;d.reason=null}
 return c;
}
export function verifyWeeklyWorkbook(source:Cycle,deliveryId:string,mappingRecordId:string,verification:NonNullable<WorkbookReceipt['verification']>):Cycle{
 requireRule(source.policy==='FIXED_WEEKLY'&&source.state==='ACTIVE','Weekly cycle unavailable');
 const c=structuredClone(source),d=c.deliveries.find(x=>x.id===deliveryId),r=d?.submissions.find(x=>x.mappingRecordId===mappingRecordId);
 requireRule(d?.status==='COMPLETED'&&r&&numericId(verification.actorId)&&stamp(verification.atUtc)&&['VERIFIED','REJECTED'].includes(verification.status),'Invalid workbook verification');
 if(!r)throw Error('Workbook receipt unavailable');
 r.verification={...verification};
 return c;
}
