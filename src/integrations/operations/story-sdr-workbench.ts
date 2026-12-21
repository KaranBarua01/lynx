/** Story-only SDR register. Exact current verified SDR identity; never trusts
 * a role explorer selection or accepts an actor from the browser. */
import {getPmMeeting} from '../lynx-otp/pm-workspace.ts'
import {chicagoDay,dayOffset} from '../../features/prototype/story-simple-model.ts'
import {datedMembership,toDatedRoles,toDatedLines,recordDay} from '../../features/prototype/dated-membership.ts'
import {datedRolesSql,datedLinesSql,periodBinds} from './dated-membership-sql.ts'
import type {OtpEnv} from '../lynx-otp/gateway.ts'
type Row=Record<string,unknown>
const clean=(x:unknown)=>String(x??'').trim()
const fail=(status:number,error:string)=>({status,body:{ok:false,error}})
const ok=(body:Row)=>({status:200,body:{ok:true,...body}})
const date=(x:string)=>/^20\d{2}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x
const idPattern=/^[1-9]\d{0,14}$/
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const currentOutcome="(a.pm_prospect_showed IN (0,1) AND a.pm_client_showed IN (0,1) AND (q.refresh_run_id='CHUCK_SLACK' OR a.pm_attempt_key='qfr|'||trim(coalesce(q.actual_date,''))||'|'||trim(coalesce(q.meeting_time,''))||'|'||trim(coalesce(q.time_zone,''))))"
const outcome="CASE WHEN coalesce(q.is_cancelled,0)=1 OR lower(trim(coalesce(q.verdict,''))) IN ('cancelled','canceled') OR lower(trim(coalesce(q.canonical_status,''))) IN ('cancelled','canceled') THEN 'Cancelled' WHEN lower(trim(coalesce(q.verdict,'')))='declined' OR lower(trim(coalesce(q.canonical_status,'')))='declined' THEN 'Declined' WHEN "+currentOutcome+" THEN CASE WHEN a.pm_prospect_showed=1 AND a.pm_client_showed=1 THEN 'Show' ELSE 'No Show' END WHEN lower(trim(coalesce(nullif(q.verdict,''),q.canonical_status,''))) IN ('show','showed','attended','completed') THEN 'Show' WHEN lower(trim(coalesce(nullif(q.verdict,''),q.canonical_status,''))) IN ('no show','no-show','noshow') THEN 'No Show' WHEN coalesce(q.is_cancelled,0)=1 THEN 'Cancelled' WHEN coalesce(q.is_rescheduled,0)=1 OR lower(coalesce(q.canonical_status,'')) LIKE '%reschedul%' THEN 'Rescheduled' ELSE 'Pending / other' END"
const meetingDate="substr(coalesce(nullif(q.meeting_datetime_ct,''),q.actual_date),1,10)"
const approved="q.is_approved=1 AND a.approval_status='APPROVED'"
// Register visibility requires the canonical yes flag and consistent workflow approval.
// Keep intake, SDR submission evidence and write authorization unchanged.
export const approvedMeetingRegisterSql="lower(trim(coalesce(q.approved,'')))='yes' AND "+approved
const scope=" FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id AND a.qbo_type='Meeting' LEFT JOIN client_registry c ON c.client_id=q.client_id LEFT JOIN org_people pm ON pm.member_id=a.assigned_pm_member_id LEFT JOIN v_canonical_qbo_evidence e ON e.response_id=q.id JOIN org_people p ON p.member_id=? AND p.active=1 AND p.role='SDR' AND p.team='SDR' JOIN user_registry u ON u.slack_member_id=p.member_id AND u.operational_active=1 AND u.primary_role_code='SDR' AND u.operational_team='SDR' JOIN sdr_reporting_mapping m ON m.sdr_member_id=p.member_id AND m.active=1 WHERE q.qbo IN ('Meeting','NDA','RFQ') AND lower(trim(coalesce(q.account,'')))<>'test manufacturing' AND lower(trim(coalesce(q.company_name,'')))<>'test' AND NOT (coalesce(q.refresh_run_id,'')='CHUCK_SLACK' AND (coalesce(q.workflow_source_channel_id,'')=? OR ?='')) AND (e.historically_recorded_sdr_user_id IS NULL OR e.historically_recorded_sdr_user_id=u.user_id) AND (q.workflow_sdr_member_id=p.member_id OR (coalesce(q.workflow_sdr_member_id,'')='' AND coalesce(q.refresh_run_id,'')<>'CHUCK_SLACK' AND trim(coalesce(p.email,''))<>'' AND lower(trim(q.email))=lower(trim(p.email)) AND lower(trim(m.sdr_email))=lower(trim(p.email))))"
const fields="CASE WHEN ((q.record_type='NonMeeting' AND q.qbo IN ('NDA','RFQ')) OR (q.record_type='Meeting' AND q.qbo='Meeting' AND q.is_approved=1)) THEN 1 ELSE 0 END qualifying,CAST(q.id AS TEXT) id,q.client_id,coalesce(nullif(c.display_name,''),q.account,'Unresolved client') client,q.company_name company,q.prospect_name prospect,q.qbo type,q.booked_date booked,q.achievement_date achievement,CASE WHEN q.qbo='Meeting' THEN "+meetingDate+" END meeting_date,CASE WHEN q.qbo='Meeting' THEN substr(q.meeting_datetime_ct,12,5) END meeting_time,CASE WHEN q.qbo<>'Meeting' THEN 'Not applicable' WHEN "+approved+" THEN 'Approved' WHEN a.approval_status='REJECTED' THEN 'Rejected' ELSE 'Pending / unverified' END approval,CASE WHEN q.qbo='Meeting' THEN "+outcome+" END outcome,coalesce(pm.name,'Unassigned') pm,q.client_invited invited,q.invite_accepted invite,CASE WHEN q.is_confirmed=1 OR lower(trim(coalesce(q.invite_accepted,'')))='true' THEN 'Confirmed' WHEN lower(trim(coalesce(q.invite_accepted,'')))='false' THEN 'Not confirmed' ELSE 'Not recorded' END confirmation,CASE WHEN a.next_sdr_followup_status='PENDING' THEN a.next_sdr_followup_due_at_utc ELSE NULL END next_followup,coalesce(a.sdr_followup_count,0) followups,CASE WHEN "+approved+" AND ("+outcome+")<>'Show' THEN 1 ELSE 0 END reschedulable,CASE WHEN q.workflow_sdr_member_id=p.member_id THEN 'Recorded owner' ELSE 'Verified email mapping' END owner_evidence"
// Contact details are only returned on the actor's own meeting rows.
const ownContactFields=",p.name sdr,u.user_id sdr_user_id,1 is_own,q.phone_number contact_number,q.prospect_email prospect_email,q.job_title job_title,q.actual_date local_date,q.meeting_time local_time,q.time_zone meeting_zone,q.meeting_datetime_ist meeting_ist"
/** Read-only task indicators. CHUCK rechecks the actual pending task at submit.
 * IST timestamps in qbo_records are local wall time, with no stored offset. */
export function storyFollowupIndicator(row:Row,actor:string,now=Date.now()){
 const {_schedule_ist,_scheduled_actions_json,...visible}=row
 const unknown={...visible,last_followup:null,followup_state:'Not recorded',next_followup:null,due_today:0,overdue:0,upcoming_callback:0,call_confirmed:0,awaiting_confirmation:0,followup_exhausted:0,followup_unknown:1}
 if(row.approval!=='Approved'||!['Pending / other','Rescheduled'].includes(clean(row.outcome)))return {...unknown,followup_state:'Closed / unapproved',followup_unknown:0}
 const wall=clean(_schedule_ist)
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(wall))return unknown
 const epoch=Date.parse(wall+'+05:30')
 if(!Number.isFinite(epoch))return unknown
 if(epoch<=now)return {...unknown,followup_state:'Meeting date passed',followup_unknown:0}
 const key=new Date(epoch).toISOString()
 let raw:unknown;try{raw=JSON.parse(clean(_scheduled_actions_json)||'[]')}catch{return unknown}
 if(!Array.isArray(raw))return unknown
 const tasks=raw.flatMap(v=>v&&typeof v==='object'&&v.data&&typeof v.data==='object'?[v.data as Row]:[])
 const recent=tasks.filter(t=>t.schedule_key===key&&t.task_status==='COMPLETED'&&t.call_result&&t.completed_at_utc).sort((a,b)=>clean(b.completed_at_utc).localeCompare(clean(a.completed_at_utc)))[0]
 const result=clean(recent?.call_result)
 const callConfirmed=result==='CONFIRMED',exhausted=Number(row.followups||0)>=5
 const candidates=tasks.filter(t=>t.schedule_key===key&&t.assigned_member_id===actor&&t.contact_target==='PROSPECT'&&t.contact_method==='CALL'&&t.task_status==='PLANNED'&&Number.isFinite(Date.parse(clean(t.due_at_utc)))&&(t.followup_stage==='CALLBACK'?result==='CALLBACK_REQUESTED':['D1','D2','H1','H2','ATL_APPROVAL'].includes(clean(t.followup_stage))&&(!result||result==='NO_ANSWER'))).sort((a,b)=>clean(a.due_at_utc).localeCompare(clean(b.due_at_utc))||clean(a.task_id).localeCompare(clean(b.task_id)))
 const selected=!exhausted?(candidates.filter(t=>Date.parse(clean(t.due_at_utc))<=now).at(-1)||candidates[0]):null
 const due=selected?Date.parse(clean(selected.due_at_utc)):null
 const istDay=(ms:number)=>new Date(ms+19800000).toISOString().slice(0,10)
 const state=callConfirmed?'Call confirmed':exhausted?'Escalate to ATL/TL':selected?(due!==null&&due<now?'Overdue':istDay(due!)===istDay(now)?'Due today':'Upcoming'):result==='CANCELLED'?'Cancelled':result==='DECLINED'?'Declined':result==='RESCHEDULE_REQUESTED'?'Reschedule requested':'No pending task'
 return {...visible,last_followup:result||null,followup_state:state,next_followup:selected?clean(selected.due_at_utc):null,due_today:due!==null&&istDay(due)===istDay(now)?1:0,overdue:due!==null&&due<now?1:0,upcoming_callback:selected?.followup_stage==='CALLBACK'&&due!==null&&due>=now?1:0,call_confirmed:callConfirmed?1:0,awaiting_confirmation:!callConfirmed&&!['DECLINED','RESCHEDULE_REQUESTED','CANCELLED'].includes(result)?1:0,followup_exhausted:exhausted&&!callConfirmed?1:0,followup_unknown:0}
}
const binds=(env:OtpEnv,actor:string)=>[actor,env.LYNX_PM_TEST_CHANNEL_ID||'',env.LYNX_PM_TEST_CHANNEL_ID||'']
export async function readStorySdrRegister(db:D1Database,env:OtpEnv,actor:string,from:string,to:string,meetingTo:string,meetingFrom=from,analytics=false){
 if(!date(from)||!date(to)||!date(meetingFrom)||!date(meetingTo)||from>to||meetingFrom>meetingTo||Date.parse(to)-Date.parse(from)>365*86400000||Date.parse(meetingTo)-Date.parse(meetingFrom)>365*86400000)return fail(400,'Invalid register dates; choose a bounded period.')
 const q=await db.prepare('SELECT '+fields+scope+' AND (q.booked_date BETWEEN ? AND ? OR q.achievement_date BETWEEN ? AND ?) ORDER BY coalesce(q.booked_date,q.achievement_date) DESC,q.id DESC LIMIT 4001').bind(...binds(env,actor),from,to,from,to).all<Row>()
 const m=await db.prepare('SELECT '+fields+ownContactFields+',q.meeting_datetime_ist _schedule_ist,a.scheduled_actions_json _scheduled_actions_json'+scope+" AND q.qbo='Meeting' AND q.record_type='Meeting' AND "+meetingDate+' BETWEEN ? AND ? ORDER BY '+meetingDate+',q.meeting_datetime_ct,q.id LIMIT 4001').bind(...binds(env,actor),meetingFrom,meetingTo).all<Row>()
 const qbos=q.results||[],meetings=m.results||[]
 const days=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1,priorTo=dayOffset(from,-1),priorFrom=dayOffset(priorTo,1-days),today=chicagoDay()
 const prior=await db.prepare("SELECT count(DISTINCT q.id) total"+scope+" AND ((q.record_type='NonMeeting' AND q.qbo IN ('NDA','RFQ')) OR (q.record_type='Meeting' AND q.qbo='Meeting' AND q.is_approved=1)) AND q.achievement_date BETWEEN ? AND ?").bind(...binds(env,actor),priorFrom,priorTo).all<Row>()
 const priorDaily=analytics?await (async()=>db.prepare("SELECT q.achievement_date day,count(DISTINCT q.id) total"+scope+" AND ((q.record_type='NonMeeting' AND q.qbo IN ('NDA','RFQ')) OR (q.record_type='Meeting' AND q.qbo='Meeting' AND q.is_approved=1)) AND q.achievement_date BETWEEN ? AND ? GROUP BY q.achievement_date ORDER BY q.achievement_date").bind(...binds(env,actor),priorFrom,priorTo).all<Row>())().catch(()=>null):null
 const assigned=await Promise.resolve().then(()=>db.prepare("SELECT DISTINCT c.client_id,coalesce(nullif(c.display_name,''),c.account_key) client_name FROM v_client_team_assignment_rows a JOIN client_registry c USING(client_id) JOIN user_registry u USING(user_id) WHERE u.slack_member_id=? AND u.operational_active=1 AND u.primary_role_code='SDR' AND a.responsibility='SDR' AND a.effective_to_utc IS NULL AND a.evidence_status<>'CONFLICT_REVIEW' AND c.operational_active=1 ORDER BY client_name").bind(actor).all<Row>()).catch(()=>null)
 const summary=await db.prepare('SELECT '+meetingDate+' day,count(DISTINCT q.id) total'+scope+" AND q.qbo='Meeting' AND q.record_type='Meeting' AND "+approved+" AND ("+outcome+") IN ('Pending / other','Rescheduled') AND "+meetingDate+' BETWEEN ? AND ? GROUP BY '+meetingDate).bind(...binds(env,actor),today,dayOffset(today,29)).all<Row>()
 return ok({...(analytics?{prior_daily:priorDaily?.results?.map(r=>({day:r.day,total:r.total}))??null}:{}),prior_total:typeof prior.results?.[0]?.total==='number'?prior.results[0].total:null,prior_from:priorFrom,prior_to:priorTo,assigned_clients:assigned?.results??null,schedule_summary:summary.results??null,qbos:qbos.slice(0,4000),meetings:meetings.slice(0,4000).map(r=>storyFollowupIndicator(r,actor)),qbo_truncated:qbos.length>4000,meeting_truncated:meetings.length>4000,canReschedule:env.LYNX_PM_WORKSPACE_ENABLED==='true'&&env.LYNX_PM_WORKSPACE_WRITES_ENABLED==='true',from,to,meetingFrom,meetingTo})
}
export async function readStorySdrMeeting(db:D1Database,env:OtpEnv,actor:string,id:string,includeJourney=true,delegated=false){
 if(!idPattern.test(id))return fail(400,'Invalid Response ID')
 let delegation:unknown=null,delegatedFollowup:unknown=null
 if(delegated){
  if(!includeJourney||env.LYNX_PM_WORKSPACE_ENABLED!=='true'||env.LYNX_PM_WORKSPACE_WRITES_ENABLED!=='true')return fail(403,'ATL follow-up is not enabled')
  const check=await callStoryFollowup(env,'sdr-followup-detail',{id,actor})
  if(check.status!==200)return check
  delegation=(check.body as Row).delegation
  if(!delegation||typeof delegation!=='object'||Array.isArray(delegation)||typeof (delegation as Row).ownerName!=='string')return fail(403,'Verified ATL delegation unavailable')
  delegatedFollowup=(check.body as Row).followup??null
 }else{
  const owned=await db.prepare('SELECT q.id'+scope+" AND q.id=? AND q.qbo='Meeting' AND q.record_type='Meeting' LIMIT 1").bind(...binds(env,actor),id).first<Row>()
  if(!owned)return fail(404,'Meeting unavailable in your verified SDR scope')
 }
 const result=await getPmMeeting(db,id,env)
 if(result.status!==200)return result
 const m=(result.body as Row).meeting as Row|undefined
 if(!m)return fail(503,'Meeting detail unavailable')
 const fields=['id','account','company','prospect','prospectEmail','prospectPhone','origin','meetingDateLocal','meetingTimeLocal','meetingTimezone','meetingDateCt','meetingTimeCt','rescheduleAllowed','activityVersion','masterUpdatedAt','status','approval','viktorIntelligence']
 if(!includeJourney)return ok({meeting:Object.fromEntries(fields.map(k=>[k,m[k]]))})
 const body=result.body as Row
 // Whitelist journey evidence; do not expose PM private notes or arbitrary event payloads.
 const allowed=new Set(['SUBMITTED','APPROVED','QFR_APPROVAL_SYNC','RESCHEDULED','QFR_SCHEDULE_OBSERVED','RESCHEDULE_IDENTITY_REQUEST','RESCHEDULE_IDENTITY_APPROVED','RESCHEDULE_IDENTITY_REJECTED','SDR_FOLLOWUP_UPDATE','SDR_FOLLOWUP_LIMIT_REACHED','INVITE_ACCEPTANCE_UPDATED','PM_ASSIGNED','VIKTOR_MEETING_UPDATE','VIKTOR_SDR_DISCREPANCY','VIKTOR_SDR_DISCREPANCY_RESOLVED'])
 const schedule=(v:unknown)=>{if(!v||typeof v!=='object'||Array.isArray(v))return '';const x=v as Row;return ['meeting_datetime_ct','meeting_datetime_ist','actual_date','meeting_time','time_zone','source_date','source_time','source_timezone','date','time','timezone','ct','ist'].flatMap(k=>typeof x[k]==='string'?[String(x[k])]:[]).join(' · ').slice(0,350)}
 const timeline=Array.isArray(body.timeline)?body.timeline.filter((x:Row)=>allowed.has(clean(x.type))).map((x:Row)=>({id:clean(x.eventId),type:clean(x.type),at:clean(x.at),actor:clean(x.actor),status:clean(x.status),notes:x.type==='SDR_FOLLOWUP_UPDATE'||x.type==='VIKTOR_MEETING_UPDATE'?clean(x.notes):'',from:schedule(x.from),to:schedule(x.to)})):[]
 const followups=Array.isArray(body.followups)?body.followups.map((x:Row)=>({number:Number(x.number),at:clean(x.at),status:clean(x.status),notes:clean(x.notes),actor:clean(x.actor)})):[]
 let followup:unknown=delegatedFollowup,followupError=''
 if(delegated){ /* verified before detail read */ }
 else if(env.LYNX_PM_WORKSPACE_ENABLED==='true'&&env.LYNX_PM_WORKSPACE_WRITES_ENABLED==='true'){
  const check=await callStoryFollowup(env,'sdr-followup-detail',{id,actor})
  if(check.status===200)followup=(check.body as Row).followup??null
  else followupError=clean((check.body as Row).error)
 }else followupError='Meeting updates are not enabled'
 return ok({meeting:{...Object.fromEntries(fields.map(k=>[k,m[k]])),...(delegated?{rescheduleAllowed:false}:{})},timeline,followups,followup,followupError,...(delegated?{delegation}:{})})

}
export async function submitStorySdrReschedule(db:D1Database,env:OtpEnv,actor:string,raw:unknown){
 if(env.LYNX_PM_WORKSPACE_ENABLED!=='true'||env.LYNX_PM_WORKSPACE_WRITES_ENABLED!=='true')return fail(403,'Meeting updates are not enabled')
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail(400,'Invalid reschedule form')
 const x=raw as Row,keys=['id','expectedVersion','expectedUpdatedAt','requestId','newDate','newClock','newAmpm','newZone','prospectName','prospectEmail']
 if(Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k))||typeof x.id!=='string'||!idPattern.test(x.id)||typeof x.requestId!=='string'||!uuid.test(x.requestId)||!Number.isSafeInteger(x.expectedVersion)||Number(x.expectedVersion)<1||typeof x.expectedUpdatedAt!=='string'||x.expectedUpdatedAt.length<1||x.expectedUpdatedAt.length>=80||typeof x.newDate!=='string'||!date(x.newDate)||typeof x.newClock!=='string'||!/^(?:1[0-2]|[1-9]):[0-5]\d$/.test(x.newClock)||!['AM','PM'].includes(clean(x.newAmpm))||!['America/New_York','America/Chicago','America/Denver','America/Los_Angeles','America/Phoenix','Asia/Kolkata'].includes(clean(x.newZone))||typeof x.prospectName!=='string'||!x.prospectName.trim()||x.prospectName.length>250||typeof x.prospectEmail!=='string'||x.prospectEmail.length>254||!/^\S+@\S+\.\S+$/.test(x.prospectEmail.trim()))return fail(400,'Complete the original CHUCK reschedule form')
 const detail=await readStorySdrMeeting(db,env,actor,x.id,false)
 if(detail.status!==200)return detail
 const m=(detail.body as Row).meeting as Row|undefined
 if(!m||m.rescheduleAllowed!==true)return fail(403,'This meeting is not eligible for rescheduling')
 if(m.activityVersion!==x.expectedVersion||m.masterUpdatedAt!==x.expectedUpdatedAt)return fail(409,'Meeting changed. Reload before saving.')
 if(!env.CHUCK_OTP_DELIVERY||!env.LYNX_ADMIN_BRIDGE_TOKEN)return fail(503,'CHUCK reschedule service unavailable')
 try{
  const r=await env.CHUCK_OTP_DELIVERY.fetch(new Request('https://chuck-automation.internal/internal/lynx-pm/sdr-reschedule',{method:'POST',headers:{authorization:'Bearer '+env.LYNX_ADMIN_BRIDGE_TOKEN,'content-type':'application/json'},body:JSON.stringify({...x,actor})}))
  const body:unknown=await r.json()
  if(!body||typeof body!=='object'||Array.isArray(body))return fail(503,'Unexpected CHUCK response; reload before retrying.')
  const b=body as Row
  if(!r.ok||b.ok!==true||b.saved!==true)return fail(r.status>=400&&r.status<500?r.status:503,clean(b.error).slice(0,220)||'CHUCK rejected reschedule; reload before retrying.')
  return ok({saved:true,already:b.already===true,identityReviewRequired:b.identityReviewRequired===true,meetingCt:clean(b.meetingCt),warning:clean(b.warning)})
 }catch{return fail(503,'CHUCK response unavailable. Reload to confirm the saved meeting before retrying.')}
}

async function callStoryFollowup(env:OtpEnv,action:'sdr-followup-detail'|'sdr-followup',body:Row){
 if(!env.CHUCK_OTP_DELIVERY||!env.LYNX_ADMIN_BRIDGE_TOKEN)return fail(503,'CHUCK follow-up service unavailable')
 try{const r=await env.CHUCK_OTP_DELIVERY.fetch(new Request('https://chuck-automation.internal/internal/lynx-pm/'+action,{method:'POST',headers:{authorization:'Bearer '+env.LYNX_ADMIN_BRIDGE_TOKEN,'content-type':'application/json'},body:JSON.stringify(body)}))
 const x:unknown=await r.json()
 if(!x||typeof x!=='object'||Array.isArray(x))return fail(503,'Unexpected CHUCK response')
 const b=x as Row
 if(!r.ok||b.ok!==true)return fail(r.status>=400&&r.status<500?r.status:503,clean(b.error).slice(0,220)||'CHUCK follow-up unavailable')
 return ok(b)
 }catch{return fail(503,'CHUCK follow-up response unavailable. Reload the meeting before retrying.')}
}
export async function submitStorySdrFollowup(db:D1Database,env:OtpEnv,actor:string,raw:unknown,delegated=false){
 if(env.LYNX_PM_WORKSPACE_ENABLED!=='true'||env.LYNX_PM_WORKSPACE_WRITES_ENABLED!=='true')return fail(403,'Meeting updates are not enabled')
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail(400,'Invalid follow-up form')
 const x=raw as Row,keys=['id','requestId','expectedVersion','expectedUpdatedAt','pendingTaskId','status','notes','callbackChoice','callbackDate','callbackTime']
 if(Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k))||typeof x.id!=='string'||!idPattern.test(x.id)||typeof x.requestId!=='string'||!uuid.test(x.requestId)||!Number.isSafeInteger(x.expectedVersion)||Number(x.expectedVersion)<1||typeof x.expectedUpdatedAt!=='string'||!x.expectedUpdatedAt||x.expectedUpdatedAt.length>=80||typeof x.pendingTaskId!=='string'||!x.pendingTaskId||x.pendingTaskId.length>250||!['CONFIRMED','NO_ANSWER','CALLBACK_REQUESTED','RESCHEDULE_REQUESTED','DECLINED','CANCELLED','OTHER'].includes(clean(x.status))||typeof x.notes!=='string'||x.notes.length>2000||['callbackChoice','callbackDate','callbackTime'].some(k=>typeof x[k]!=='string'||clean(x[k]).length>32))return fail(400,'Complete the original CHUCK follow-up form')
 if(!delegated){
  const owned=await db.prepare('SELECT q.id'+scope+" AND q.id=? AND q.qbo='Meeting' AND q.record_type='Meeting' LIMIT 1").bind(...binds(env,actor),x.id).first<Row>()
  if(!owned)return fail(404,'Meeting unavailable in your verified SDR scope')
 }
 // CHUCK rechecks the active ATL actor and exact original SDR task owner in the mutation CAS.
 return callStoryFollowup(env,'sdr-followup',{...x,actor})
}

/** Manager read projection only. Member IDs come from the verified server-side hierarchy,
 * not from a request parameter. Reuse SDR current-schedule readiness and test exclusions. */
// Owners are taken from the dated member set, so former SDRs' rows are not dropped for being inactive now.
const ownerActive=[" AND p.active=1"," AND u.operational_active=1","JOIN sdr_reporting_mapping m ON m.sdr_member_id=p.member_id AND m.active=1"]
if(ownerActive.some(x=>!scope.includes(x)))throw Error('Story scope changed')
const historyScope=scope.replace(ownerActive[0],'').replace(ownerActive[1],'').replace(ownerActive[2],'LEFT JOIN sdr_reporting_mapping m ON m.sdr_member_id=p.member_id')
export async function readStoryManagementMeetings(db:D1Database,env:OtpEnv,memberIds:string[],from:string,to:string):Promise<{meetings:Row[];meeting_truncated:boolean}>{
 if(!memberIds.length)return {meetings:[],meeting_truncated:false}
 // Members come from the caller's dated team, so former SDRs' meetings are not dropped for being inactive now.
 const teamScope=historyScope.replace('p.member_id=?','p.member_id IN (SELECT value FROM json_each(?))')
 const result=await db.prepare('SELECT '+fields+',q.phone_number contact_number,u.user_id sdr_user_id,p.member_id _owner_member_id,q.meeting_datetime_ist _schedule_ist,a.scheduled_actions_json _scheduled_actions_json'+teamScope+" AND q.qbo='Meeting' AND q.record_type='Meeting' AND "+approvedMeetingRegisterSql+" AND "+meetingDate+' BETWEEN ? AND ? ORDER BY '+meetingDate+',q.meeting_datetime_ct,q.id LIMIT 4001').bind(JSON.stringify(memberIds),env.LYNX_PM_TEST_CHANNEL_ID||'',env.LYNX_PM_TEST_CHANNEL_ID||'',from,to).all<Row>()
 const raw=result.results||[],unique=new Map<string,Row>(),conflicts=new Set<string>()
 for(const r of raw.slice(0,4000)){
  const id=clean(r.id),old=unique.get(id)
  if(old&&old.sdr_user_id!==r.sdr_user_id)conflicts.add(id)
  else unique.set(id,r)
 }
 const meetings=[...unique.values()].filter(r=>!conflicts.has(clean(r.id))).map(r=>{const {_owner_member_id,...safe}=r;return storyFollowupIndicator(safe,clean(_owner_member_id))})
 return {meetings,meeting_truncated:raw.length>4000}
}


/** Company-wide production register, reachable only after the active ATL
 * session/role is verified by managementProjection. No ownership mutation.
 * Missing or inactive SDRs do not hide meetings; unresolved attribution stays visible.
 */
export async function readStoryAtlMeetings(db:D1Database,env:OtpEnv,from:string,to:string):Promise<{meetings:Row[];meeting_truncated:boolean}>{
 const test=env.LYNX_PM_TEST_CHANNEL_ID||''
 const select=fields.replace("CASE WHEN q.workflow_sdr_member_id=p.member_id THEN 'Recorded owner' ELSE 'Verified email mapping' END owner_evidence","CASE WHEN u.user_id IS NULL THEN 'Unresolved' WHEN q.workflow_sdr_member_id=p.member_id OR e.historically_recorded_sdr_user_id=u.user_id THEN 'Recorded owner' ELSE 'Current email candidate' END owner_evidence")
 const shared=" FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id AND a.qbo_type='Meeting' LEFT JOIN client_registry c ON c.client_id=q.client_id LEFT JOIN org_people pm ON pm.member_id=a.assigned_pm_member_id LEFT JOIN v_canonical_qbo_evidence e ON e.response_id=q.id "+
  "LEFT JOIN user_registry w ON w.slack_member_id=q.workflow_sdr_member_id "+
  "LEFT JOIN user_registry u ON u.user_id=CASE WHEN e.sdr_evidence='DUPLICATE_INTAKE_REFERENCE' OR (e.historically_recorded_sdr_user_id IS NOT NULL AND trim(coalesce(q.workflow_sdr_member_id,''))<>'' AND (w.user_id IS NULL OR w.user_id<>e.historically_recorded_sdr_user_id)) THEN NULL WHEN e.historically_recorded_sdr_user_id IS NOT NULL THEN e.historically_recorded_sdr_user_id WHEN trim(coalesce(q.workflow_sdr_member_id,''))<>'' THEN w.user_id ELSE e.current_email_candidate_user_id END "+
  "LEFT JOIN org_people p ON p.member_id=u.slack_member_id LEFT JOIN user_registry recorded_atl ON recorded_atl.slack_member_id=q.workflow_atl_member_id "+
  "WHERE q.qbo='Meeting' AND q.record_type='Meeting' AND lower(trim(coalesce(q.account,'')))<>'test manufacturing' AND lower(trim(coalesce(q.company_name,'')))<>'test' "+
  "AND NOT (coalesce(q.refresh_run_id,'')='CHUCK_SLACK' AND (trim(coalesce(q.workflow_source_channel_id,''))='' OR q.workflow_source_channel_id=? OR ?=''))"
 const result=await db.prepare('SELECT '+select+",q.phone_number contact_number,u.user_id sdr_user_id,coalesce(nullif(p.name,''),nullif(q.email,''),'Unresolved') sdr,recorded_atl.user_id atl_user_id,coalesce(nullif(q.atl,''),'Unresolved') atl,p.member_id _owner_member_id,q.meeting_datetime_ist _schedule_ist,a.scheduled_actions_json _scheduled_actions_json"+shared+' AND '+approvedMeetingRegisterSql+' AND '+meetingDate+' BETWEEN ? AND ? ORDER BY '+meetingDate+',q.meeting_datetime_ct,q.id LIMIT 4001').bind(test,test,from,to).all<Row>()
 const raw=result.results||[]
 const meetings=[...new Map(raw.slice(0,4000).map(r=>[clean(r.id),r])).values()].map(r=>{const {_owner_member_id,...safe}=r;return storyFollowupIndicator(safe,clean(_owner_member_id))})
 return {meetings,meeting_truncated:raw.length>4000}
}

/** Current verified cluster membership. The actor is obtained only from the
 * authenticated gateway session; no manager, employee list or scope is accepted
 * from the browser. Both the canonical relationship and legacy active mapping
 * must agree. Ambiguous, conflicting or inactive relationships fail closed. */
export function storySdrClusterCte(){
 return "WITH verified_cluster_members AS ("+
  "SELECT DISTINCT u.user_id,p.member_id,p.name,manager.user_id atl_id,mp.name atl_name "+
  "FROM user_registry u JOIN org_people p ON p.member_id=u.slack_member_id "+
  "JOIN user_reporting_lines r ON r.user_id=u.user_id AND r.relation_scope='SDR_ATL' AND r.effective_to_utc IS NULL AND r.evidence_status<>'CONFLICT_REVIEW' "+
  "JOIN user_registry manager ON manager.user_id=r.manager_user_id "+
  "JOIN org_people mp ON mp.member_id=manager.slack_member_id "+
  "JOIN sdr_reporting_mapping m ON m.sdr_member_id=p.member_id AND m.active=1 AND m.atl_member_id=mp.member_id "+
  "WHERE u.operational_active=1 AND u.primary_role_code='SDR' AND u.operational_team='SDR' AND p.active=1 AND p.role='SDR' AND p.team='SDR' "+
  "AND manager.operational_active=1 AND manager.primary_role_code='ATL' AND manager.operational_team='SDR' AND mp.active=1 AND mp.role='ATL' AND mp.team='SDR' "+
  "AND NOT EXISTS(SELECT 1 FROM user_reporting_lines conflict WHERE conflict.user_id=u.user_id AND conflict.relation_scope='SDR_ATL' AND conflict.effective_to_utc IS NULL AND (conflict.manager_user_id<>r.manager_user_id OR conflict.evidence_status='CONFLICT_REVIEW' OR conflict.evidence_status IS NULL)) "+
  "AND NOT EXISTS(SELECT 1 FROM sdr_reporting_mapping conflict WHERE conflict.sdr_member_id=p.member_id AND conflict.active=1 AND (conflict.atl_member_id IS NULL OR conflict.atl_member_id<>mp.member_id))"+
  "), viewer AS (SELECT member_id,atl_id,atl_name FROM verified_cluster_members WHERE member_id=?), "+
  "cluster_members AS (SELECT v.* FROM verified_cluster_members v JOIN viewer ON viewer.atl_id=v.atl_id) "
}
/** The viewer stays verified as of today; the member set covers every SDR who has
 * reported to the viewer's ATL, and rows are kept only for the dates they did. */
export function storySdrClusterHistoryCte(){
 const current="cluster_members AS (SELECT v.* FROM verified_cluster_members v JOIN viewer ON viewer.atl_id=v.atl_id) "
 const cte=storySdrClusterCte()
 if(!cte.includes(current))throw Error('Cluster scope changed')
 return cte.replace(current,"cluster_members AS (SELECT DISTINCT u.user_id,u.slack_member_id member_id FROM user_reporting_lines r JOIN viewer ON r.manager_user_id=viewer.atl_id "+
  "JOIN user_registry u ON u.user_id=r.user_id WHERE r.relation_scope='SDR_ATL' AND r.evidence_status<>'CONFLICT_REVIEW' "+
  // Active SDRs must still pass today's canonical+legacy agreement; leavers rely on dated lines.
  "AND (u.user_id IN (SELECT user_id FROM verified_cluster_members) OR coalesce(u.operational_active,0)<>1)) ")
}
const clusterScope=historyScope.replace('p.member_id=?','p.member_id IN (SELECT member_id FROM cluster_members)')+
 " AND (e.sdr_evidence IS NULL OR e.sdr_evidence<>'DUPLICATE_INTAKE_REFERENCE')"+
 " AND (q.workflow_sdr_member_id=p.member_id OR e.historically_recorded_sdr_user_id=u.user_id OR e.current_email_candidate_user_id=u.user_id)"
const clusterOwner="p.member_id=(SELECT member_id FROM viewer)"
const clusterFields=",p.name sdr,u.user_id sdr_user_id,p.member_id _owner_member_id,CASE WHEN "+clusterOwner+" THEN 1 ELSE 0 END is_own,"+
 "CASE WHEN "+clusterOwner+" THEN q.phone_number END contact_number,CASE WHEN "+clusterOwner+" THEN q.prospect_email END prospect_email,"+
 "q.job_title job_title,q.actual_date local_date,q.meeting_time local_time,q.time_zone meeting_zone,q.meeting_datetime_ist meeting_ist"
function projectClusterRows(raw:Row[],now:number):Row[]{
 const rows=new Map<string,Row>(),conflicts=new Set<string>()
 for(const r of raw.slice(0,4000)){
  const id=clean(r.id),prior=rows.get(id)
  if(prior&&prior.sdr_user_id!==r.sdr_user_id)conflicts.add(id)
  else rows.set(id,r)
 }
 return [...rows.values()].filter(r=>!conflicts.has(clean(r.id))).map(r=>{
  const {_owner_member_id,...safe}=r
  const ready:Row=storyFollowupIndicator(safe,clean(_owner_member_id),now)
  // Never return another SDR's direct contact data or write eligibility.
  return r.is_own===1?ready:{...ready,contact_number:null,prospect_email:null,reschedulable:0}
 })
}
/** Separate read-only meeting projection; personal QBO totals and existing
 * owner-only detail and mutation endpoints are deliberately unchanged. */
export async function readStorySdrClusterMeetings(db:D1Database,env:OtpEnv,actor:string,from:string,to:string){
 if(!date(from)||!date(to)||from>to||Date.parse(to)-Date.parse(from)>365*86400000)return fail(400,'Invalid cluster meeting dates; choose a bounded period.')
 const cte=storySdrClusterCte()
 const meta=await db.prepare(cte+"SELECT viewer.atl_id atl_id,viewer.atl_name cluster_name,(SELECT count(DISTINCT user_id) FROM cluster_members) member_count FROM viewer").bind(actor).first<{atl_id:number;cluster_name:string;member_count:number}>()
 if(!meta||meta.member_count<1)return fail(403,'No unique verified ATL cluster is available for your SDR identity.')
 const now=Date.now(),today=chicagoDay(),windowFrom=from<today?from:today,windowTo=[to,dayOffset(today,29)].sort()[1]
 const [datedRoles,datedLines]=await Promise.all([db.prepare(datedRolesSql).bind(...periodBinds(windowFrom,windowTo)).all<Row>(),db.prepare(datedLinesSql).bind(...periodBinds(windowFrom,windowTo)).all<Row>()])
 const dated=datedMembership(toDatedRoles(datedRoles.results||[]),toDatedLines(datedLines.results||[]),['SDR'],{conflictsBlock:true})
 const onDate=(list:Row[])=>list.filter(r=>{const s=dated.scopeOn(recordDay(r)??today,'ATL',Number(meta.atl_id));return !!s&&s.sdrs.includes(Number(r.sdr_user_id))})
 const query=storySdrClusterHistoryCte()+'SELECT '+fields+clusterFields+',q.meeting_datetime_ist _schedule_ist,a.scheduled_actions_json _scheduled_actions_json'+clusterScope+
  " AND q.qbo='Meeting' AND q.record_type='Meeting' AND "+meetingDate+' BETWEEN ? AND ? ORDER BY '+meetingDate+',q.meeting_datetime_ct,q.id LIMIT 4001'
 const read=(a:string,b:string)=>db.prepare(query).bind(...binds(env,actor),a,b).all<Row>()
 const [range,upcoming]=await Promise.all([read(from,to),read(today,dayOffset(today,29))])
 const fetched=range.results||[],fetchedSummary=upcoming.results||[]
 const raw=fetched.length>4000?fetched:onDate(fetched),summaryRaw=fetchedSummary.length>4000?fetchedSummary:onDate(fetchedSummary)
 const counts=new Map<string,number>()
 if(summaryRaw.length<=4000)for(const row of projectClusterRows(summaryRaw,now)){
  if(row.approval==='Approved'&&['Pending / other','Rescheduled'].includes(clean(row.outcome))){
   const day=clean(row.meeting_date);counts.set(day,(counts.get(day)||0)+1)
  }
 }
 return ok({scope:'cluster',cluster_name:meta.cluster_name,member_count:meta.member_count,meetingFrom:from,meetingTo:to,meetings:projectClusterRows(raw,now),meeting_truncated:raw.length>4000,schedule_summary:summaryRaw.length>4000?null:[...counts].sort(([a],[b])=>a.localeCompare(b)).map(([day,total])=>({day,total}))})
}
