/** Who should record a meeting's outcome, and what CHUCK's reminder did about it.
 * Read-only mirror of CHUCK's outcomeReminderRules.js over the same stored state: the
 * assignment and its journey event in qbo_activity, the client-level PM allocation, and the
 * reminder receipts in qbo_records.workflow_delivery_json. Raw receipts never leave here. */
type Row=Record<string,unknown>
const clean=(v:unknown)=>String(v??'').trim()
const obj=(v:unknown):Row=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:{}
const parse=(v:unknown):unknown=>{try{return typeof v==='string'?JSON.parse(v):v}catch{return null}}
const instant=(v:unknown)=>{const n=Date.parse(clean(v));return Number.isFinite(n)?n:0}

/** Same person as CHUCK_OUTCOME_FALLBACK_MEMBER_ID in CHUCK's wrangler.jsonc (Baruch). */
export const OUTCOME_FALLBACK_MEMBER='U0BFWF3T0H5'
const RECEIPT_PREFIX='OUTCOME_REMINDER_'
/** Active PM/APM of the AM team: the people who may record outcomes. */
export const eligibleAmSql=(alias:string)=>`${alias}.operational_active=1 AND ${alias}.operational_team='APM' AND ${alias}.primary_role_code IN ('PM','APM')`
/** The client's own PM allocation. Older APM allocations do not count (Karan, 27 Dec 2026). */
export const clientAmSql=(select:string,clientId:string)=>`SELECT ${select} FROM client_team_assignments t JOIN user_registry u ON u.user_id=t.pm_id WHERE t.client_id=${clientId} AND ${eligibleAmSql('u')} AND coalesce(json_extract(t.current_assignment,'$.PM.evidence_status'),'')<>'CONFLICT_REVIEW'`

export type ReminderStatus='Sent'|'In the daily list'|'Sending'|'Retrying'|'Failed'|'Not sent'|'Not required'
export type Responsibility={responsibleAm:string;source:'Meeting override'|'Client AM'|'Awaiting assignment'|'Not assigned';
 awaitingAssignment:boolean;reminder:ReminderStatus;reminderFailed:boolean;lastNotifiedAt:string}
export type ResponsibilityInput={assignedId:unknown;assignedName:unknown;assignedEligible:boolean;clientAm:unknown;fallbackAm:unknown;
 pending:boolean;delivery:unknown;journey:unknown}

const journeyData=(journey:unknown)=>{const v=parse(journey);return (Array.isArray(v)?v:[]).map(e=>obj(obj(e).data))}
/** The receipt of the current attempt: the newest one that no later reschedule replaced. */
function currentReceipt(delivery:unknown,journey:unknown):Row|null{
 const moved=Math.max(0,...journeyData(journey).filter(e=>e.event_type==='RESCHEDULED').map(e=>instant(e.happened_at_utc)))
 const receipts=Object.entries(obj(parse(delivery))).filter(([key])=>key.startsWith(RECEIPT_PREFIX)).map(([,v])=>obj(v))
  .filter(r=>r.state!=='RESCHEDULED'&&instant(r.first_attempt_at??r.at)>moved)
 return receipts.reduce<Row|null>((last,r)=>!last||instant(r.first_attempt_at??r.at)>=instant(last.first_attempt_at??last.at)?r:last,null)
}
export function meetingResponsibility(x:ResponsibilityInput):Responsibility{
 const assigned=clean(x.assignedId),receipt=currentReceipt(x.delivery,x.journey),status=clean(receipt?.status)
 const reminder:ReminderStatus=status==='SENT'?'Sent':status==='SKIPPED'?'In the daily list':!x.pending?'Not required':
  status==='CLAIMED'?'Sending':status==='RETRY_PENDING'||status==='RECONCILE'?'Retrying':status==='NEEDS_REVIEW'?'Failed':'Not sent'
 const facts={reminder,reminderFailed:reminder==='Retrying'||reminder==='Failed',
  lastNotifiedAt:status==='SENT'?clean(receipt?.sent_at):status==='SKIPPED'?clean(receipt?.at):''}
 // A finished meeting keeps showing who it was assigned to, even if that person has since left.
 if(assigned&&(x.assignedEligible||!x.pending))return {...facts,responsibleAm:clean(x.assignedName)||'Unknown AM',source:'Meeting override',awaitingAssignment:false}
 if(!assigned&&clean(x.clientAm))return {...facts,responsibleAm:clean(x.clientAm),source:'Client AM',awaitingAssignment:false}
 if(!x.pending)return {...facts,responsibleAm:'Unassigned',source:'Not assigned',awaitingAssignment:false}
 return {...facts,responsibleAm:clean(x.fallbackAm)||'Unassigned',source:'Awaiting assignment',awaitingAssignment:true}
}
/** The assignment that put the current AM on this meeting, if it was made by hand. */
export function lastAssignment(journey:unknown,assignedId:unknown):{actorId:string;at:string;via:'Slack'|'LYNX'}|null{
 const id=clean(assignedId)
 if(!id)return null
 const e=journeyData(journey).filter(d=>d.event_type==='PM_ASSIGNED'&&clean(obj(d.new).assigned_pm_member_id)===id).at(-1)
 return e?{actorId:clean(e.actor_member_id),at:clean(e.happened_at_utc),via:e.source==='SLACK_NOTIFY_AM'?'Slack':'LYNX'}:null
}
/** Columns the shared register reads for the rules above; `q`, `a` and `p` are its aliases. */
export const registerResponsibilitySql=`trim(coalesce(a.assigned_pm_member_id,'')) _am_id,p.display_name _am_name,CASE WHEN ${eligibleAmSql('p')} THEN 1 ELSE 0 END _am_ok,(${clientAmSql('u.display_name','q.client_id')}) _client_am,(SELECT f.display_name FROM user_registry f WHERE f.slack_member_id='${OUTCOME_FALLBACK_MEMBER}' AND ${eligibleAmSql('f')}) _fallback_am,CASE WHEN instr(coalesce(q.workflow_delivery_json,''),'${RECEIPT_PREFIX}')>0 THEN q.workflow_delivery_json END _delivery`
export function projectRegisterResponsibility(row:Row,journey:unknown,pending:boolean){
 const r=meetingResponsibility({assignedId:row._am_id,assignedName:row._am_name,assignedEligible:row._am_ok===1,clientAm:row._client_am,
  fallbackAm:row._fallback_am,pending,delivery:row._delivery,journey})
 return {responsible_am:r.responsibleAm,responsibility_source:r.source,awaiting_am:r.awaitingAssignment?1:0,
  outcome_reminder:r.reminder,reminder_failed:r.reminderFailed?1:0,last_reminder_at:r.lastNotifiedAt||null}
}
