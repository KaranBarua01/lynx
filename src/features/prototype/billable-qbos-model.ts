/** Billable QBOs (Karan, 23 Dec 2026): every NDA and RFQ, and every Meeting whose
 * outcome is Show under the 22 Dec meeting-outcome rule. A Meeting that later became
 * an NDA or RFQ carries its new type on the same record, so it bills once, as that type.
 * Karan, 10:50 PM IST 23 Dec: every Show, NDA and RFQ is its own billable QBO, with no
 * de-duplication by company or prospect. These are the QBOs incentives are paid on
 * (Karan, 10:53 PM IST), so every total is the plain sum of the rows returned with it.
 * Pure projection shared by the API and the page; never sees prospect contact fields. */
export const BILLABLE_SCHEMA=1
/** Karan, 10:44 PM IST 23 Dec 2026: a Meeting Show bills in the month the meeting
 * happened. 'achievement' bills it in the month it was booked instead. */
export const MEETING_SHOW_MONTH:'meeting'|'achievement'='meeting'
export const FIRST_BILLABLE_MONTH='2024-11'
export type BillableType='Meeting'|'NDA'|'RFQ'
/** One row from the candidate query: NDA/RFQ achieved in the month, or a Meeting whose
 * billing date (per `MEETING_SHOW_MONTH`) falls in the month, whatever its outcome. */
export type CandidateRow={id:string;type:string;client_id:number|null;client_name:string;company:string;achievement_date:string|null;meeting_date:string|null;outcome:string|null;client_absent:number;converted:number;is_approved:number|null;sdr_user_id:number|null;sdr_name:string|null;
 prospect?:string|null;job_title?:string|null;booked_date?:string|null;meeting_time?:string|null;channel?:string|null;approved_raw?:string|null;atl_name?:string|null}
/** Prospect email and phone: only for the SDR's own QBOs and their ATL and TL, read separately by ID. */
export type Contact={email:string|null;phone:string|null}
/** QBO and prospect details shown on both tables. */
export type QboDetails={prospect:string;jobTitle:string;email:string|null;phone:string|null;bookedDate:string|null;meetingTime:string|null;channel:string;approval:'Approved'|'Rejected'|'Pending';atl:string}
export type BillableRecord={id:string;type:BillableType;clientId:number|null;client:string;company:string;sdrId:number|null;sdr:string|null;billableDate:string;meetingDate:string|null;achievementDate:string|null;converted:boolean;clientAbsent:boolean;reason:string}&QboDetails
/** What a Meeting this month is still waiting for before it can bill; never billed until then. */
export type WaitingKind='held'|'upcoming'|'approval'|'rescheduled'
export type WaitingQbo={id:string;clientId:number|null;client:string;company:string;sdrId:number|null;sdr:string|null;meetingDate:string;kind:WaitingKind;waitingFor:string}&QboDetails
export const WAITING_LABELS:Record<WaitingKind,string>={held:'Meeting held, outcome not recorded',upcoming:'Meeting coming up',approval:'Awaiting ATL/TL approval',rescheduled:'Rescheduled'}
export type Counts={meetings:number;ndas:number;rfqs:number;total:number}
export type BillableSummary={totals:Counts;byClient:(Counts&{key:string;clientId:number|null;client:string})[];bySdr:(Counts&{key:string;sdrId:number|null;sdr:string})[]}

export const validMonth=(m:string|null|undefined):m is string=>!!m&&/^\d{4}-(0[1-9]|1[0-2])$/.test(m)
export function monthWindow(month:string){
 const [y,m]=month.split('-').map(Number),last=new Date(Date.UTC(y,m,0)).getUTCDate()
 return {from:month+'-01',to:month+'-'+String(last).padStart(2,'0')}
}
export const shiftMonth=(month:string,n:number)=>{const [y,m]=month.split('-').map(Number),d=new Date(Date.UTC(y,m-1+n,1));return d.toISOString().slice(0,7)}

/** The date a record bills on, by type and the chosen Meeting basis. */
export function billingDate(r:Pick<CandidateRow,'type'|'achievement_date'|'meeting_date'>,basis=MEETING_SHOW_MONTH){
 return r.type==='Meeting'&&basis==='meeting'?r.meeting_date:r.achievement_date
}
/** 'billable', what a Meeting is still waiting for, or null when it cannot bill
 * (No Show, cancelled, declined or rejected). */
export function classify(r:CandidateRow,today:string):'billable'|WaitingKind|null{
 if(r.type==='NDA'||r.type==='RFQ')return 'billable'
 if(r.type!=='Meeting')return null
 if(r.outcome==='Show')return 'billable'
 if(r.outcome==='No Show'||r.outcome==='Cancelled'||r.outcome==='Declined'||approvalOf(r)==='Rejected')return null
 if(r.outcome==='Rescheduled')return 'rescheduled'
 if(r.is_approved!==1)return 'approval'
 return r.meeting_date&&r.meeting_date<=today?'held':'upcoming'
}
export const approvalOf=(r:Pick<CandidateRow,'is_approved'|'approved_raw'>):QboDetails['approval']=>r.is_approved===1?'Approved':['no','rejected'].includes(String(r.approved_raw??'').trim().toLowerCase())?'Rejected':'Pending'
const reasonDay=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'})
const asDay=(d:string|null)=>d?reasonDay.format(new Date(d+'T12:00:00Z')):'an unrecorded date'
/** Why a record is billable, in words, from the same fields that decide it. */
export function billableReason(r:Pick<CandidateRow,'type'|'achievement_date'|'meeting_date'|'converted'|'client_absent'>,basis=MEETING_SHOW_MONTH){
 if(r.type==='Meeting')return 'Prospect showed at the meeting on '+asDay(r.meeting_date)+(r.client_absent===1?' (client absent)':'')+(basis==='achievement'?'; billed by achievement date '+asDay(r.achievement_date):'')
 return r.type+' achieved on '+asDay(r.achievement_date)+(r.converted===1?', changed from a Meeting':'')
}
const channelOf=(c:string|null|undefined)=>{const v=String(c??'').trim().toLowerCase();return v==='call'?'Call':v==='email'?'Email':v?String(c).trim():'Not recorded'}
export function details(r:CandidateRow,contact?:Contact):QboDetails{
 return {prospect:r.prospect??'',jobTitle:r.job_title??'',email:contact?.email??null,phone:contact?.phone??null,bookedDate:r.booked_date??null,meetingTime:r.meeting_time??null,channel:channelOf(r.channel),approval:approvalOf(r),atl:r.atl_name??''}
}
export function waitingFor(kind:WaitingKind,r:Pick<CandidateRow,'meeting_date'>){
 const when=asDay(r.meeting_date)
 return {held:'Meeting held on '+when+'; waiting for the PM to record Show or No Show',upcoming:'Meeting on '+when+'; waiting for it to happen',approval:'Waiting for ATL/TL approval; meeting on '+when,rescheduled:'Rescheduled; waiting for the new meeting (last date '+when+')'}[kind]
}
export function toWaiting(r:CandidateRow,kind:WaitingKind,contact?:Contact):WaitingQbo{
 return {id:r.id,clientId:r.client_id,client:r.client_name,company:r.company,sdrId:r.sdr_user_id,sdr:r.sdr_user_id===null?null:r.sdr_name,meetingDate:r.meeting_date??'',kind,waitingFor:waitingFor(kind,r),...details(r,contact)}
}
export function toRecord(r:CandidateRow,basis=MEETING_SHOW_MONTH,contact?:Contact):BillableRecord{
 return {id:r.id,type:r.type as BillableType,clientId:r.client_id,client:r.client_name,company:r.company,sdrId:r.sdr_user_id,sdr:r.sdr_user_id===null?null:r.sdr_name,
  billableDate:billingDate(r,basis)??'',meetingDate:r.meeting_date,achievementDate:r.achievement_date,converted:r.converted===1,clientAbsent:r.type==='Meeting'&&r.client_absent===1,reason:billableReason(r,basis),...details(r,contact)}
}

const zero=():Counts=>({meetings:0,ndas:0,rfqs:0,total:0})
const add=(c:Counts,r:BillableRecord)=>{c.total++;if(r.type==='Meeting')c.meetings++;else if(r.type==='NDA')c.ndas++;else c.rfqs++}
export function summarize(records:BillableRecord[]):BillableSummary{
 const totals=zero(),clients=new Map<string,Counts&{key:string;clientId:number|null;client:string}>(),sdrs=new Map<string,Counts&{key:string;sdrId:number|null;sdr:string}>()
 for(const r of records){
  add(totals,r)
  const ck=r.clientId===null?'n:'+r.client:'c'+r.clientId,c=clients.get(ck)??{...zero(),key:ck,clientId:r.clientId,client:r.client};clients.set(ck,c);add(c,r)
  const sk=r.sdrId===null?'unattributed':'s'+r.sdrId,s=sdrs.get(sk)??{...zero(),key:sk,sdrId:r.sdrId,sdr:r.sdr??'Unattributed'};sdrs.set(sk,s);add(s,r)
 }
 const order=<T extends Counts&{key:string}>(m:Map<string,T>,name:(x:T)=>string)=>[...m.values()].sort((a,b)=>b.total-a.total||name(a).localeCompare(name(b)))
 return {totals,byClient:order(clients,c=>c.client),bySdr:order(sdrs,s=>s.sdr)}
}
/** One client assignment row (COE or ATL), with its recorded effective dates (UTC timestamps or null). */
export type ClientAssignment={clientId:number;userId:number;from:string|null;to:string|null;evidence:string|null}
/** Who held a client responsibility (COE or ATL) on a CT business day: the single
 * non-conflicting assignment in effect that day, or null. History follows the assignment
 * that applied on the record's own date (Karan, 26 Dec 2026), so a later
 * deactivation or handover never moves or hides earlier billable QBOs. A row
 * with no start date has applied since before any recorded history. */
export function datedClientOwner(rows:readonly ClientAssignment[],clientId:number,day:string):number|null{
 const owners=new Set<number>()
 for(const a of rows){
  if(a.clientId!==clientId||(a.evidence??'CONFLICT_REVIEW')==='CONFLICT_REVIEW')continue
  if(a.from&&a.from.slice(0,10)>day||a.to&&a.to.slice(0,10)<=day)continue
  owners.add(a.userId)
 }
 return owners.size===1?[...owners][0]:null
}
/** Candidate rows can repeat when ownership evidence joins twice; a record with
 * conflicting owners is kept once, unattributed, never credited by guesswork. */
export function dedupe(rows:CandidateRow[]):CandidateRow[]{
 const byId=new Map<string,CandidateRow>()
 for(const r of rows){const prev=byId.get(r.id);byId.set(r.id,prev&&prev.sdr_user_id!==r.sdr_user_id?{...prev,sdr_user_id:null,sdr_name:null}:prev??r)}
 return [...byId.values()]
}
