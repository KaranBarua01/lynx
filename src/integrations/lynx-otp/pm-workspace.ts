import {atlQboScopeSql} from './atl-qbo-scope.ts'
import {SUPER_ADMIN_OWNER_SLACK_ID} from './superadmin-policy.ts'
import {projectViktorMeetingIntelligence,isViktorTimelineEvent,viktorTimelineNotes} from './viktor-meeting-intelligence.ts'
import {OUTCOME_FALLBACK_MEMBER,clientAmSql,eligibleAmSql,lastAssignment,meetingResponsibility} from '../operations/meeting-responsibility.ts'
import {NEEDS_RESCHEDULING_LABEL} from '../../features/prototype/meeting-outcome-label.ts'
/**
 * PM workspace: live Meeting-only projection of qbo_records + qbo_activity.
 *
 * Never edits Microsoft/QFR-owned qbo_records. CHUCK-owned Meetings use
 * established qbo_records triggers for canonical writes and immutable Journey
 * audit; numeric QFR Meetings write PM events to qbo_activity via CAS.
 * A QFR reschedule is explicitly a request awaiting source confirmation.
 */
const clean=(value:unknown)=>String(value??'').trim()
const dateKey=(value:unknown)=>{
 const text=clean(value)
 if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return ''
 const d=new Date(text+'T12:00:00.000Z')
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===text?text:''
}
const isNumeric=(id:string)=>/^[1-9][0-9]{0,14}$/.test(id)
const isChuck=(id:string)=>/^A[1-9][0-9]*$/.test(id)||/^\d{6}-[1-9]\d*$/.test(id)
const json=(value:unknown,fallback:unknown=[]):any=>{
 try{
  if(typeof value==='string')return JSON.parse(value)
  return value??fallback
 }catch{return fallback}
}
const event=(entry:any)=>entry?.data&&typeof entry.data==='object'?entry.data:null
const yesNo=(value:unknown):boolean|null=>{
 const valueText=clean(value).toLowerCase()
 if(['true','yes','y','1'].includes(valueText))return true
 if(['false','no','n','0'].includes(valueText))return false
 return null
}
const memberId=(value:unknown)=>/^[UW][A-Z0-9]{8,16}$/.test(clean(value))
const eventsFor=(row:any):any[]=>{
 const values=json(row.journey_events_json,[])
 return Array.isArray(values)?values:[]
}
const rowSource=(row:any)=>clean(row.refresh_run_id)==='CHUCK_SLACK'?'CHUCK':'QFR'
const recordApproved=(row:any)=>Number(row.is_approved)===1&&row.approval_status==='APPROVED'
const permittedSource=(row:any,env:{LYNX_PM_TEST_CHANNEL_ID?:string})=>
 rowSource(row)!=='CHUCK'||Boolean(env.LYNX_PM_TEST_CHANNEL_ID&&
  clean(row.workflow_source_channel_id)!==env.LYNX_PM_TEST_CHANNEL_ID&&
  clean(row.workflow_submission_id))
/** PM attendance recorded for the meeting's current attempt (QFR attempts are keyed by schedule). */
const currentAttendance=(row:any)=>{
 const attemptKey=rowSource(row)==='QFR'?['qfr',clean(row.actual_date),clean(row.meeting_time),clean(row.time_zone)].join('|'):null
 const has=row.pm_prospect_showed!==null&&row.pm_prospect_showed!==undefined&&
  row.pm_client_showed!==null&&row.pm_client_showed!==undefined&&(!attemptKey||row.pm_attempt_key===attemptKey)
 return {has,prospect:has&&Number(row.pm_prospect_showed)===1,clientAbsent:has&&Number(row.pm_client_showed)===0}
}
/** A real Show (both attended) is never rescheduled; a 'Show (needs rescheduling)' (prospect present,
 * client absent on the current attempt) and any meeting that is not a Show may be. CHUCK re-checks. */
export const rescheduleEligible=(row:any)=>{
 const a=currentAttendance(row)
 if(a.prospect)return a.clientAbsent
 return Number(row.is_show)!==1&&!/^(show|showed|attended|completed)$/i.test(clean(row.verdict))
}
const writeable=(row:any,env:{LYNX_PM_TEST_CHANNEL_ID?:string})=>
 recordApproved(row)&&permittedSource(row,env)&&
 (isNumeric(clean(row.id))||(rowSource(row)==='CHUCK'&&isChuck(clean(row.id))))
const response=(status:number,error:string)=>({status,body:{ok:false,error}})
const success=(body:Record<string,unknown>)=>({status:200,body:{ok:true,...body}})
const results=<T>(out:D1Result<T>)=>out.results||[]
// Prefer the ATL recorded on the Meeting; if absent, use the verified active
// SDR reporting directory. Never infer ownership without either source.
const atlExpression="COALESCE(NULLIF(TRIM(q.atl),''),"+
 "(SELECT NULLIF(TRIM(m.atl_name),'') FROM sdr_reporting_mapping m "+
 "WHERE m.active=1 AND LOWER(m.sdr_email)=LOWER(q.email) LIMIT 1),'')"
const fields=[
 'q.id','q.account','q.company_name','q.prospect_name','q.prospect_email','q.phone_number',
 'q.client_invited','q.invite_accepted',
 'ia.modified_at AS invite_updated_at','ia.actor_member_id AS invite_update_actor',
 'ia.reason AS invite_update_reason',atlExpression+' AS atl_name',
 'q.email AS sdr_email','q.actual_date','q.meeting_time','q.time_zone',
 'q.meeting_datetime_ct','q.meeting_datetime_ist','q.verdict','q.canonical_status',
 'q.is_approved','q.is_show','q.is_no_show','q.is_cancelled','q.is_rescheduled',
 'q.updated_at','q.refresh_run_id','q.workflow_source_channel_id','q.workflow_submission_id',
 'a.approval_status','a.version AS activity_version','a.assigned_pm_member_id','pm.name AS assigned_pm_name','a.sdr_followup_count',
 'a.sdr_followup_1','a.sdr_followup_2','a.sdr_followup_3',
 'a.sdr_followup_4','a.sdr_followup_5','a.reschedule_count',
 'a.sdr_reschedule_1','a.sdr_reschedule_2','a.sdr_reschedule_3',
 'a.pm_prospect_showed','a.pm_client_showed','a.pm_rating','a.pm_notes',
 'a.pm_update_date_utc','a.pm_attempt_key','a.pm_actor_member_id',
 'a.pm_latest_event_id','a.pm_outcome_history','a.journey_events_json',
 'q.workflow_last_reschedule_json','q.workflow_qfr_source_schedule_json'
].join(',')
// Full scheduled-task JSON is only read for one selected meeting, never for a
// paginated grid of 200 rows. This keeps Worker memory and D1 reads bounded.
const detailFields=fields+',a.scheduled_actions_json,q.client_id,q.workflow_delivery_json'
const from=' FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id AND a.qbo_type=\'Meeting\' '+
 "LEFT JOIN org_people pm ON pm.member_id=a.assigned_pm_member_id "+
 "LEFT JOIN qbo_admin_field_overrides ia ON ia.record_id=q.id AND ia.field_name='invite_accepted' AND ia.active=1 "
const base="q.qbo='Meeting' AND q.record_type='Meeting' "
const dateExpression="SUBSTR(COALESCE(NULLIF(q.meeting_datetime_ct,''),q.actual_date),1,10)"
const safeRecord=(row:any,env:{LYNX_PM_TEST_CHANNEL_ID?:string})=>{
 const journey=eventsFor(row)
 const changes=journey.map(event).filter(Boolean)
 const proposals=changes.filter((x:any)=>x.event_type==='PM_RESCHEDULE_REQUESTED')
 const latest=proposals[proposals.length-1]||null
 const currentCt=clean(row.meeting_datetime_ct).slice(0,10)||clean(row.actual_date)
 const proposal=latest&&dateKey(latest.new?.date) &&
  latest.new?.date!==currentCt?{
   requestedDate:latest.new.date,requestedTimeCt:clean(latest.new?.time_ct),
   reason:clean(latest.reason),requestedAt:clean(latest.happened_at_utc),
   awaitingSourceConfirmation:true
  }:null
 const follows=[1,2,3,4,5].map(i=>json(row['sdr_followup_'+i],null))
  .filter((x:any)=>x&&typeof x==='object')
  .sort((a:any,b:any)=>clean(a.date).localeCompare(clean(b.date)))
 const latestFollowup=follows[follows.length-1]||null
 // A confirmed outcome closes reminders for the current scheduled attempt.
 // A later reschedule starts a new attempt and may require fresh follow-ups.
 const lastRescheduleAt=[
  ...changes.filter((x:any)=>x.event_type==='RESCHEDULED')
   .map((x:any)=>Date.parse(clean(x.happened_at_utc))),
  Date.parse(clean(json(row.workflow_last_reschedule_json,null)?.happened_at_utc))
 ].filter(Number.isFinite).sort((a:number,b:number)=>b-a)[0]||0
 const followupConfirmed=follows.some((x:any)=>
  clean(x.outcome).toUpperCase()==='CONFIRMED'&&
  (!lastRescheduleAt||Date.parse(clean(x.date))>=lastRescheduleAt))
 const lastOpsReschedule=json(row.workflow_last_reschedule_json,null)
 const sourceSchedule=json(row.workflow_qfr_source_schedule_json,null)
 const sourceCt=clean(sourceSchedule?.ct)
 const sourceDiffers=Boolean(rowSource(row)==='QFR'&&
   lastOpsReschedule?.event_type==='RESCHEDULED'&&
   sourceSchedule&&(sourceCt!==clean(row.meeting_datetime_ct)||
    clean(sourceSchedule.time)!==clean(row.meeting_time)||
    clean(sourceSchedule.timezone)!==clean(row.time_zone)))
 const attemptKey=rowSource(row)==='QFR'
  ?['qfr',clean(row.actual_date),clean(row.meeting_time),clean(row.time_zone)].join('|')
  :null
 const hasCurrentOutcome=row.pm_prospect_showed!==null&&row.pm_prospect_showed!==undefined&&
  row.pm_client_showed!==null&&row.pm_client_showed!==undefined&&
  (!attemptKey||row.pm_attempt_key===attemptKey)
 // Show = the prospect attended; with the client absent it reads 'Show (needs rescheduling)' (display only).
 let status=hasCurrentOutcome?(Number(row.pm_prospect_showed)===1?(Number(row.pm_client_showed)===0?NEEDS_RESCHEDULING_LABEL:'Show'):'No Show'):
  clean(row.verdict)||clean(row.canonical_status)||'Pending'
 const cancelled=Number(row.is_cancelled)===1||[row.verdict,row.canonical_status].some(v=>/^(cancelled|canceled)$/i.test(clean(v)))
 const declined=!cancelled&&[row.verdict,row.canonical_status].some(v=>/^declined$/i.test(clean(v)))
 const closed=cancelled||declined
 if(cancelled)status='Cancelled'
 else if(declined)status='Declined'
 else if(proposal)status='Reschedule requested'
 const dispositionEvents=changes.filter((e:any)=>['MEETING_CANCELLED','MEETING_DECLINED','MEETING_CANCELLED_BACKFILL'].includes(e.event_type)&&clean(e.verdict||e.status||e.event_type).toLowerCase().includes(status.toLowerCase())&&Date.parse(clean(e.happened_at_utc||e.recorded_at_utc))>=lastRescheduleAt)
 const disposition=closed?dispositionEvents[dispositionEvents.length-1]:null
 return {
  id:clean(row.id),account:clean(row.account),company:clean(row.company_name),
  atl:clean(row.atl_name),assignedPmMemberId:clean(row.assigned_pm_member_id),
  assignedPmName:clean(row.assigned_pm_member_id)?clean(row.assigned_pm_name)||'Unknown PM':'Unassigned',
  prospect:clean(row.prospect_name),prospectEmail:clean(row.prospect_email),prospectPhone:clean(row.phone_number),sdrEmail:clean(row.sdr_email),
  clientInvited:yesNo(row.client_invited),inviteAccepted:yesNo(row.invite_accepted),
  inviteAcceptedSource:row.invite_updated_at?'LYNX_VERIFIED_UPDATE':'QFR_SOURCE',
  inviteAcceptedUpdatedAt:clean(row.invite_updated_at),
  inviteAcceptedUpdatedBy:'',inviteAcceptedReason:clean(row.invite_update_reason),
  meetingDateLocal:clean(row.actual_date),
  meetingDateCt:currentCt,meetingTimeCt:clean(row.meeting_datetime_ct).slice(11,16),
  meetingTimeLocal:clean(row.meeting_time),meetingTimezone:clean(row.time_zone),
  meetingDatetimeIst:clean(row.meeting_datetime_ist),
  approved:recordApproved(row),approval:clean(row.approval_status)||'UNVERIFIED',
  status,origin:rowSource(row),writable:writeable(row,env)&&!closed,
   pmUpdateRequired:!closed&&!hasCurrentOutcome&&!['show','no show','completed','showed','attended'].includes(status.toLowerCase()),
   dispositionSource:disposition?clean(disposition.source||disposition.source_system):'',
  cancellationAllowed:writeable(row,env)&&!closed&&!row.pm_update_date_utc&&Number(row.is_show)!==1&&Number(row.is_no_show)!==1&&['','rescheduled'].includes(clean(row.verdict).toLowerCase())&&!/^(show|no show|showed|attended|completed)$/i.test(clean(row.canonical_status)),
  rescheduleAllowed:writeable(row,env)&&rescheduleEligible(row),
  sourceSync:{workbookSyncRequired:rowSource(row)==='QFR'&&lastOpsReschedule?.event_type==='RESCHEDULED',
   sourceDiffers,observedAt:clean(sourceSchedule?.observed_at_utc),
   sourceDate:clean(sourceSchedule?.date),sourceTime:clean(sourceSchedule?.time),
   sourceTimezone:clean(sourceSchedule?.timezone)},proposal,
  viktorIntelligence:projectViktorMeetingIntelligence(row,journey),
  followupCount:Number(row.sdr_followup_count||0),followupConfirmed,
  followupResults:follows.map((entry:any,index:number)=>({
   attempt:index+1,status:clean(entry.outcome),at:clean(entry.date)
  })),
  latestFollowup:latestFollowup?{
   at:clean(latestFollowup.date),status:clean(latestFollowup.outcome),
   notes:clean(latestFollowup.notes).slice(0,400)
  }:null,
  rescheduleCount:Number(row.reschedule_count||0),
  pmOutcome:hasCurrentOutcome?{
   prospectShowed:Number(row.pm_prospect_showed)===1,
   clientShowed:Number(row.pm_client_showed)===1,
   rating:row.pm_rating===null?null:Number(row.pm_rating),
   notes:clean(row.pm_notes),at:clean(row.pm_update_date_utc),
   actor:clean(row.pm_actor_member_id)
  }:null,
  activityVersion:Number(row.activity_version||0),masterUpdatedAt:clean(row.updated_at)
 }
}
export type PmWorkspaceEnv={LYNX_PM_TEST_CHANNEL_ID?:string;
 CHUCK_OTP_DELIVERY?:Fetcher;LYNX_ADMIN_BRIDGE_TOKEN?:string}
async function readRow(db:D1Database,id:string,env:PmWorkspaceEnv){
 const row=await db.prepare('SELECT '+detailFields+from+' WHERE '+base+' AND q.id=? LIMIT 1')
  .bind(id).first<Record<string,unknown>>()
 return row&&permittedSource(row,env)?row:null
}
const textSearch=(value:unknown,max=80)=>clean(value).replace(/[%_\\]/g,'').slice(0,max)
const sortColumns:Record<string,string>={
 date:dateExpression,client:"LOWER(q.account)",company:"LOWER(q.company_name)",
 prospect:"LOWER(q.prospect_name)",id:"q.id",followup:"COALESCE(a.sdr_followup_count,0)",
 outcome:"LOWER(COALESCE(q.verdict,q.canonical_status,''))",sdr:"LOWER(q.email)",
 atl:"LOWER("+atlExpression+")"
}
export async function listPmMeetings(db:D1Database,input:{
 from:string;to:string;search?:string;offset?:number;pageSize?:number;
 client?:string;prospect?:string;responseId?:string;atl?:string;assignedPm?:string;followup?:string;
 status?:string;origin?:string;sort?:string;direction?:string
},env:PmWorkspaceEnv={}){
 const start=dateKey(input.from),end=dateKey(input.to)
 if(!start||!end||start>end||
  (Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))>365*86400000)
  return response(400,'Choose a valid Central Time date range of at most 366 calendar days.')
 if([input.search,input.client,input.prospect,input.responseId,input.atl].some(x=>clean(x).length>100))
  return response(400,'A filter is too long.')
 const offset=Math.min(20000,Math.max(0,Math.trunc(Number(input.offset)||0)))
 const allowedSizes=[25,50,100,200]
 const size=Number(input.pageSize||100)
 if(!allowedSizes.includes(size))return response(400,'Choose 25, 50, 100 or 200 rows per page.')
 const assignedPm=clean(input.assignedPm)
 if(assignedPm&&assignedPm!=='__unassigned__'&&!memberId(assignedPm))return response(400,'Invalid assigned PM filter.')
 const origin=clean(input.origin),status=clean(input.status),followup=clean(input.followup)
 const sort=clean(input.sort)||'date',direction=clean(input.direction)||'asc'
 if(!['','CHUCK','QFR'].includes(origin)||!['','show','no_show','rescheduled','pending','declined','cancelled'].includes(status)||
  !['','updated','not_updated'].includes(followup)||!(sort in sortColumns)||
  !['asc','desc'].includes(direction))
  return response(400,'Invalid PM filter or sorting option.')
 let where=base+' AND '+dateExpression+' BETWEEN ? AND ? '
 const args:unknown[]=[start,end]
 if(env.LYNX_PM_TEST_CHANNEL_ID){
  where+="AND (COALESCE(q.refresh_run_id,'')<>'CHUCK_SLACK' OR "+
   "(q.workflow_source_channel_id IS NOT NULL AND q.workflow_submission_id IS NOT NULL "+
   "AND q.workflow_source_channel_id<>?)) "
  args.push(env.LYNX_PM_TEST_CHANNEL_ID)
 }
 const pattern=(needle:unknown,max=80)=>'%'+textSearch(needle,max).toLowerCase()+'%'
 const search=textSearch(input.search,100)
 if(search){
  where+="AND (LOWER(q.id) LIKE ? OR LOWER(COALESCE(q.account,'')) LIKE ? "+
   "OR LOWER(COALESCE(q.company_name,'')) LIKE ? OR LOWER(COALESCE(q.prospect_name,'')) LIKE ?) "
  args.push(...Array(4).fill(pattern(search,100)))
 }
 if(clean(input.client)){
  where+="AND (LOWER(COALESCE(q.account,'')) LIKE ? OR LOWER(COALESCE(q.company_name,'')) LIKE ?) "
  args.push(pattern(input.client),pattern(input.client))
 }
 if(clean(input.prospect)){
  where+="AND (LOWER(COALESCE(q.prospect_name,'')) LIKE ? OR LOWER(COALESCE(q.prospect_email,'')) LIKE ?) "
  args.push(pattern(input.prospect),pattern(input.prospect))
 }
 if(clean(input.responseId)){
  where+="AND LOWER(q.id) LIKE ? "
  args.push(pattern(input.responseId))
 }
 if(clean(input.atl)){
  if(input.atl==='__unassigned__')where+="AND "+atlExpression+"='' "
  else{
   where+="AND LOWER("+atlExpression+")=LOWER(?) "
   args.push(clean(input.atl))
  }
 }
 // Canonical per-meeting assignment, not account owner or name matching.
 // Apply to the shared predicate before COUNT, sorting and pagination.
 if(assignedPm==='__unassigned__')where+="AND COALESCE(TRIM(a.assigned_pm_member_id),'')='' "
 else if(assignedPm){where+="AND a.assigned_pm_member_id=? ";args.push(assignedPm)}
 if(origin){
  where+=origin==='CHUCK'?"AND q.refresh_run_id='CHUCK_SLACK' ":
   "AND COALESCE(q.refresh_run_id,'')<>'CHUCK_SLACK' "
 }
 if(followup){
  where+=followup==='updated'?"AND COALESCE(a.sdr_followup_count,0)>0 ":
   "AND COALESCE(a.sdr_followup_count,0)=0 "
 }
 const outcomeRecorded="(a.pm_prospect_showed IS NOT NULL AND a.pm_client_showed IS NOT NULL)"
 const show="("+outcomeRecorded+" AND a.pm_prospect_showed=1) OR (NOT "+outcomeRecorded+" AND (COALESCE(q.is_show,0)=1 OR LOWER(TRIM(COALESCE(q.verdict,'')))='show'))"
 const noShow="("+outcomeRecorded+" AND a.pm_prospect_showed=0) OR (NOT "+outcomeRecorded+" AND (COALESCE(q.is_no_show,0)=1 OR LOWER(TRIM(COALESCE(q.verdict,''))) IN ('no show','no-show','noshow')))"
 const reschedule="COALESCE(q.is_rescheduled,0)=1 OR LOWER(COALESCE(q.canonical_status,'')) LIKE '%reschedul%' OR LOWER(COALESCE(q.verdict,'')) LIKE '%reschedul%'"
 const cancelledStatus="(COALESCE(q.is_cancelled,0)=1 OR LOWER(TRIM(COALESCE(q.verdict,''))) IN ('cancelled','canceled') OR LOWER(TRIM(COALESCE(q.canonical_status,''))) IN ('cancelled','canceled'))"
 const declinedStatus="(NOT "+cancelledStatus+" AND (LOWER(TRIM(COALESCE(q.verdict,'')))='declined' OR LOWER(TRIM(COALESCE(q.canonical_status,'')))='declined'))"
 if(status==='declined')where+="AND "+declinedStatus+" "
 if(status==='cancelled')where+="AND "+cancelledStatus+" "
 if(['show','no_show','rescheduled','pending'].includes(status))where+="AND NOT "+cancelledStatus+" AND NOT "+declinedStatus+" "
 if(status==='show')where+="AND ("+show+") "
 if(status==='no_show')where+="AND ("+noShow+") "
 if(status==='rescheduled')where+="AND ("+reschedule+") "
 if(status==='pending')where+="AND NOT ("+show+") AND NOT ("+noShow+") AND NOT ("+reschedule+") "
 const count=await db.prepare('SELECT COUNT(*) AS total'+from+' WHERE '+where)
  .bind(...args).first<{total:number}>()
 // Keep the existing CT date filter and sort actual CT clock times before pagination.
 // Missing CT times sort last within a date, even when descending. Response ID
 // remains the deterministic final tie-breaker for simultaneous meetings.
 const dir=direction.toUpperCase()
 const ctTime="TIME(SUBSTR(q.meeting_datetime_ct,12,8))"
 const order=sort==='date'
  ?dateExpression+' '+dir+',CASE WHEN '+ctTime+' IS NULL THEN 1 ELSE 0 END ASC,'+ctTime+' '+dir+',q.id '+dir
  :sortColumns[sort]+' '+dir+',q.id '+dir
 const read=await db.prepare('SELECT '+fields+from+' WHERE '+where+
  ' ORDER BY '+order+' LIMIT ? OFFSET ?').bind(...args,size+1,offset)
  .all<Record<string,unknown>>()
 const all=results(read)
 return success({rows:all.slice(0,size).map(row=>safeRecord(row,env)),
  hasMore:all.length>size,total:Number(count?.total||0),
  from:start,to:end,offset,pageSize:size,nextOffset:offset+size})
}
export async function listPmAtlOptions(db:D1Database,env:PmWorkspaceEnv={}){
 const where=env.LYNX_PM_TEST_CHANNEL_ID?
  " AND (COALESCE(q.refresh_run_id,'')<>'CHUCK_SLACK' OR "+
  "(q.workflow_source_channel_id IS NOT NULL AND q.workflow_submission_id IS NOT NULL "+
  "AND q.workflow_source_channel_id<>?))":""
 const query="SELECT "+atlExpression+" AS atl_name,COUNT(*) AS meetings "+
  "FROM qbo_records q WHERE "+base+where+" GROUP BY "+atlExpression+
  " ORDER BY LOWER(atl_name) ASC LIMIT 80"
 const params=env.LYNX_PM_TEST_CHANNEL_ID?[env.LYNX_PM_TEST_CHANNEL_ID]:[]
 // Read-only filter directory is separate from the permission-gated assignment
 // picker. Include current PMs and historical owners of visible meetings.
 // The nonempty range uses idx_qbo_activity_assigned_pm; load once with ATLs.
 const ownerQuery="WITH owners AS (SELECT member_id FROM org_people WHERE active=1 AND role='PM' AND team='APM' "+
  "UNION SELECT a.assigned_pm_member_id FROM qbo_activity a JOIN qbo_records q ON q.id=a.response_id "+
  "WHERE a.assigned_pm_member_id>'' AND a.qbo_type='Meeting' AND "+base+where+
  ") SELECT o.member_id,pm.name FROM owners o LEFT JOIN org_people pm ON pm.member_id=o.member_id "+
  "ORDER BY LOWER(pm.name),o.member_id"
 const [r,owners]=await Promise.all([
  db.prepare(query).bind(...params).all<{atl_name:string;meetings:number}>(),
  db.prepare(ownerQuery).bind(...params).all<{member_id:string;name:string|null}>()
 ])
 const assignedPmOptions=(owners.results||[]).filter(p=>memberId(p.member_id)).map(p=>({
  value:p.member_id,label:clean(p.name)||'Unknown PM ('+p.member_id+')'
 }))
 // Distinguish genuine duplicate display names without using names as keys.
 const nameCounts=new Map<string,number>()
 for(const p of assignedPmOptions){const key=p.label.toLowerCase();nameCounts.set(key,(nameCounts.get(key)||0)+1)}
 for(const p of assignedPmOptions)if((nameCounts.get(p.label.toLowerCase())||0)>1)p.label+=' ('+p.value+')'
 return success({assignedPmOptions,options:(r.results||[]).map(row=>({
  value:clean(row.atl_name)||'__unassigned__',
  label:clean(row.atl_name)||'Unassigned',
  meetings:Number(row.meetings||0)
 }))})
}
/** Responsible AM and reminder state for one meeting. A failed read hides the block, never the meeting. */
async function readResponsibility(db:D1Database,row:any,pending:boolean){
 const assigned=clean(row.assigned_pm_member_id)
 try{
  const found=results(await db.prepare("SELECT u.slack_member_id member_id,u.display_name name,CASE WHEN "+eligibleAmSql('u')+" THEN 1 ELSE 0 END eligible,0 client "+
   "FROM user_registry u WHERE u.slack_member_id IN (?,?) UNION ALL "+clientAmSql('u.slack_member_id,u.display_name,1,1','?'))
   .bind(assigned,OUTCOME_FALLBACK_MEMBER,row.client_id??null).all<{member_id:string;name:string;eligible:number;client:number}>())
  const person=(id:string)=>found.find(p=>p.client===0&&p.member_id===id)
  const own=person(assigned),fallback=person(OUTCOME_FALLBACK_MEMBER)
  return meetingResponsibility({assignedId:assigned,assignedName:own?.name||row.assigned_pm_name,assignedEligible:own?.eligible===1,
   clientAm:found.find(p=>p.client===1)?.name,fallbackAm:fallback?.eligible===1?fallback.name:'',
   pending,delivery:row.workflow_delivery_json,journey:row.journey_events_json})
 }catch{return null}
}
export async function getPmMeeting(db:D1Database,id:string,env:PmWorkspaceEnv={}){
 if(!/^[A-Za-z0-9][A-Za-z0-9-]{0,24}$/.test(clean(id)))return response(400,'Invalid Response ID.')
 const row=await readRow(db,clean(id),env)
 if(!row)return response(404,'Meeting not found.')
 const meeting=safeRecord(row,env)
 const tasks=json(row.scheduled_actions_json,[])
 const taskList=Array.isArray(tasks)?tasks.map(event).filter(Boolean):[]
 const activePlans=new Set(taskList.filter((x:any)=>x.task_status==='PLANNED')
  .map((x:any)=>clean(x.task_id)).filter(Boolean))
 const history=eventsFor(row).map((x:any)=>({origin:clean(x?.origin),...event(x)}))
  .filter((x:any)=>x.event_type&&
   (x.event_type!=='FOLLOWUP_PLANNED'||
    (!meeting.followupConfirmed&&activePlans.has(clean(x.related_task_id)))))
 const followups=[1,2,3,4,5].map(i=>({
  number:i,record:json((row as any)['sdr_followup_'+i],null)
 })).filter(x=>x.record&&typeof x.record==='object').map(x=>({
  number:x.number,at:clean(x.record.date),status:clean(x.record.outcome),
  notes:clean(x.record.notes),actor:clean(x.record.actor_member_id),
  taskId:clean(x.record.task_id)
 }))
 const attemptByTask=new Map(followups.filter(x=>x.taskId).map(x=>[x.taskId,x.number]))
 const timeline=history.slice(-60).reverse().map((x:any)=>({
   eventId:clean(x.event_id),type:clean(x.event_type),
   at:clean(x.happened_at_utc||x.recorded_at_utc||x.date),
   actor:isViktorTimelineEvent(x)?'Viktor':clean(x.actor_member_id||x.recorded_by_member_id),
   notes:isViktorTimelineEvent(x)?viktorTimelineNotes(x):clean(x.notes||x.reason).slice(0,800),
   from:typeof x.old==='object'?x.old:null,to:typeof x.new==='object'?x.new:null,
   verdict:clean(x.verdict),status:isViktorTimelineEvent(x)?[clean(x.category),clean(x.party),clean(x.status)].filter(Boolean).join(' · '):clean(x.resolution||x.status||x.outcome||x.event_status),
   attempt:attemptByTask.get(clean(x.related_task_id))||null
  }))
 // Resolve member IDs strictly from the live CHUCK directory. One bounded D1
 // lookup serves the full detail view, avoiding per-event queries and clients
 // receiving opaque Slack identifiers as visible actor names.
 const assignment=lastAssignment(row.journey_events_json,row.assigned_pm_member_id)
 const actorIds=[...new Set([assignment?.actorId||'',...timeline.map(x=>x.actor),
  ...followups.map(x=>x.actor),clean(row.pm_actor_member_id),clean(row.invite_update_actor)])]
  .filter(memberId).slice(0,70)
 const names=new Map<string,string>()
 if(actorIds.length){
  const found=await db.prepare('SELECT member_id,name FROM org_people WHERE member_id IN ('+
   actorIds.map(()=>'?').join(',')+') LIMIT 70').bind(...actorIds)
   .all<{member_id:string;name:string}>()
  for(const person of found.results||[]){
   if(memberId(person.member_id)&&clean(person.name))names.set(person.member_id,clean(person.name))
  }
 }
 const displayActor=(value:unknown)=>{
  const id=clean(value)
  if(!id)return ''
  if(memberId(id))return names.get(id)||'Team member'
  if(['CHUCK','CHUCK_SYSTEM','CHUCK_RUNTIME'].includes(id))return 'CHUCK automation'
  return id
 }
 const pmOutcome=meeting.pmOutcome?{...meeting.pmOutcome,
  actor:displayActor(row.pm_actor_member_id)}:null
 const facts=await readResponsibility(db,row,meeting.approved&&meeting.pmUpdateRequired)
 const responsibility=facts?{...facts,assignedBy:displayActor(assignment?.actorId),assignedAt:assignment?.at||'',assignedVia:assignment?.via||''}:null
 return success({meeting:{...meeting,pmOutcome,responsibility,
  inviteAcceptedUpdatedBy:displayActor(row.invite_update_actor)},
  timeline:timeline.map(x=>({...x,actor:displayActor(x.actor)})),
  followups:followups.map(x=>({...x,actor:displayActor(x.actor)}))})
}
/** Scoped ATL/TL and verified owner Invite Accepted update. Preserve imported QFR fields with
 * the existing admin override trigger and append a canonical Journey audit.
 * All three SQL statements run in one D1 transaction; a stale version writes
 * nothing and no API caller can set another Meeting field.
 */
export type InviteAcceptedInput={id?:unknown;expectedVersion?:unknown;
 expectedUpdatedAt?:unknown;requestId?:unknown;accepted?:unknown;reason?:unknown}
export async function updatePmInviteAccepted(db:D1Database,input:InviteAcceptedInput,
 actor:string,role:string,env:PmWorkspaceEnv={},verifiedOwner=false,atlScope?:{testChannel:string}){
 // verifiedOwner is supplied only by the server-side owner-grant gate.
 // Retain the actual employee identity and never impersonate the selected TL.
 if(verifiedOwner&&actor!==SUPER_ADMIN_OWNER_SLACK_ID||(!['atl','tl'].includes(role)&&!verifiedOwner)||!/^[UW][A-Z0-9]{8,16}$/.test(actor))
  return response(403,'Only verified SDR ATL/TL employees or Super Admin can update Invite Accepted.')
 if(!input||typeof input!=='object'||
  Object.keys(input).length!==6||
  ['id','expectedVersion','expectedUpdatedAt','requestId','accepted','reason'].some(k=>!(k in input))||
  !/^[A-Za-z0-9][A-Za-z0-9-]{0,24}$/.test(clean(input.id))||
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clean(input.requestId))||
  !Number.isSafeInteger(input.expectedVersion)||Number(input.expectedVersion)<1||
  typeof input.expectedUpdatedAt!=='string'||input.expectedUpdatedAt.length>80||
  (input.accepted!==true&&input.accepted!==false&&input.accepted!==null)||
  typeof input.reason!=='string'||clean(input.reason).length<3||clean(input.reason).length>240)
  return response(400,'Invalid invitation update. Choose Yes, No, or Not recorded, and provide a short reason.')
 const id=clean(input.id),requestId=clean(input.requestId)
 const row=await readRow(db,id,env)
 if(!row)return response(404,'Meeting not found.')
 const version=Number(input.expectedVersion),eventId='invite-accepted:'+requestId
 if(Number(row.activity_version)!==version||clean(row.updated_at)!==clean(input.expectedUpdatedAt)){
  const previous=await db.prepare("SELECT 1 AS done FROM qbo_activity a,json_each(a.journey_events_json) ev "+
   "WHERE a.response_id=? AND a.qbo_type='Meeting' AND json_extract(ev.value,'$.data.event_id')=? LIMIT 1")
   .bind(id,eventId).first<{done:number}>()
  return previous?.done===1?success({saved:true,already:true,accepted:yesNo(row.invite_accepted)}):
   response(409,'Meeting changed. Refresh before updating invitation acceptance.')
 }
 const oldValue=yesNo(row.invite_accepted),nextValue=input.accepted as boolean|null
 if(oldValue===nextValue)return success({saved:false,already:true,accepted:nextValue})
 const at=new Date().toISOString()
 const value=nextValue===null?null:(nextValue?'true':'false')
 const record={origin:verifiedOwner?'LYNX_SUPER_ADMIN':'LYNX_ATL_TL',data:{
  event_id:eventId,event_type:'INVITE_ACCEPTANCE_UPDATED',request_id:requestId,
  actor_member_id:actor,actor_role:verifiedOwner?'SUPER_ADMIN':role.toUpperCase(),
  ...(verifiedOwner?{actor_org_role:role.toUpperCase()}:{}),happened_at_utc:at,
  field:'invite_accepted',old:oldValue,new:nextValue,
  reason:clean(input.reason),source:verifiedOwner?'LYNX_VERIFIED_SUPER_ADMIN':'LYNX_VERIFIED_ATL_TL'
 }}
 const audit=db.prepare("UPDATE qbo_activity SET "+
  "journey_events_json=json_insert(journey_events_json,'$[#]',json(?)),"+
  "version=version+1,updated_at_utc=? "+
  "WHERE response_id=? AND qbo_type='Meeting' AND version=? "+
  "AND EXISTS(SELECT 1 FROM qbo_records q WHERE q.id=? AND q.qbo='Meeting' "+
  "AND q.record_type='Meeting' AND q.updated_at=?"+(atlScope?" AND "+atlQboScopeSql().replaceAll("qbo_records.","q."):"")+") "+
  "AND NOT EXISTS(SELECT 1 FROM json_each(qbo_activity.journey_events_json) e "+
  "WHERE json_extract(e.value,'$.data.event_id')=?)")
  .bind(JSON.stringify(record),at,id,version,id,clean(input.expectedUpdatedAt),...(atlScope?[actor,atlScope.testChannel,atlScope.testChannel]:[]),eventId)
 const recorded="EXISTS(SELECT 1 FROM qbo_activity a,json_each(a.journey_events_json) ev "+
  "WHERE a.response_id=? AND a.qbo_type='Meeting' AND a.version=? "+
  "AND json_extract(ev.value,'$.data.event_id')=?)"
 const override=db.prepare("INSERT INTO qbo_admin_field_overrides "+
  "(record_id,field_name,value_json,active,actor_member_id,reason,modified_at) "+
  "SELECT ?,'invite_accepted',?,1,?,?,? WHERE "+recorded+" "+
  "ON CONFLICT(record_id,field_name) DO UPDATE SET "+
  "value_json=excluded.value_json,active=1,actor_member_id=excluded.actor_member_id,"+
  "reason=excluded.reason,modified_at=excluded.modified_at")
  .bind(id,JSON.stringify(value),actor,clean(input.reason),at,id,version+1,eventId)
 const master=db.prepare("UPDATE qbo_records SET invite_accepted=?,updated_at=? "+
  "WHERE id=? AND qbo='Meeting' AND record_type='Meeting' AND "+recorded)
  .bind(value,at,id,id,version+1,eventId)
 const [a,o,m]=await db.batch([audit,override,master])
 if(Number(a.meta?.changes)!==1)return response(409,'Meeting changed. Refresh before updating invitation acceptance.')
 if(Number(o.meta?.changes)!==1||Number(m.meta?.changes)!==1)
  throw Error('Invitation override transaction incomplete')
 return success({saved:true,already:false,accepted:nextValue,
  eventId,activityVersion:version+1,updatedAt:at,
  sourceNote:'CHUCK operational override; the external QFR workbook is not edited.'})
}

/** POST delegates to CHUCK's original Slack workflow services. No D1 mutation here. */
export type PmActionInput={id?:unknown;expectedVersion?:unknown;expectedUpdatedAt?:unknown;
 requestId?:unknown;prospectShowed?:unknown;clientShowed?:unknown;rating?:unknown;notes?:unknown;
 newDate?:unknown;newClock?:unknown;newAmpm?:unknown;newZone?:unknown;
 prospectName?:unknown;prospectEmail?:unknown}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const actionKeys={
 cancel:['id','expectedVersion','expectedUpdatedAt','requestId'],
 outcome:['id','expectedVersion','expectedUpdatedAt','requestId','prospectShowed','clientShowed','rating','notes'],
 reschedule:['id','expectedVersion','expectedUpdatedAt','requestId','newDate','newClock','newAmpm','newZone','prospectName','prospectEmail']
}
export async function submitPmAction(db:D1Database,input:PmActionInput,actor:string,
 mode:'outcome'|'reschedule'|'cancel',env:PmWorkspaceEnv={}){
 const allowed=actionKeys[mode]
 if(!input||typeof input!=='object'||Object.keys(input).length!==allowed.length||
  Object.keys(input).some(k=>!allowed.includes(k))||
  !/^[A-Za-z0-9][A-Za-z0-9-]{0,24}$/.test(clean(input.id))||
  !uuid.test(clean(input.requestId))||
  !Number.isSafeInteger(input.expectedVersion)||Number(input.expectedVersion)<1||
  typeof input.expectedUpdatedAt!=='string'||input.expectedUpdatedAt.length>80)
  return response(400,'Invalid PM workflow form.')
 const row=await readRow(db,clean(input.id),env)
 if(!row)return response(404,'Meeting not found.')
 if(!writeable(row,env))return response(403,'Approved production Meeting required.')
 if(mode==='reschedule'&&!rescheduleEligible(row))return response(403,'A Show with both attendees cannot be rescheduled.')
 if(Number(row.activity_version)!==Number(input.expectedVersion)||
  clean(row.updated_at)!==clean(input.expectedUpdatedAt))
  return response(409,'Meeting changed. Refresh before saving.')
 if(!env.CHUCK_OTP_DELIVERY||!env.LYNX_ADMIN_BRIDGE_TOKEN)
  return response(503,'CHUCK meeting workflow service unavailable.')
 const body={...input,actor}
 let responseFromChuck:Response
 try{
  responseFromChuck=await env.CHUCK_OTP_DELIVERY.fetch(new Request(
   'https://chuck-automation.internal/internal/lynx-pm/'+mode,{
    method:'POST',headers:{authorization:'Bearer '+env.LYNX_ADMIN_BRIDGE_TOKEN,
     'content-type':'application/json'},body:JSON.stringify(body)
   }))
 }catch{return response(503,'CHUCK meeting workflow service unavailable. Retry after checking the saved record.')}
 let content:any
 try{content=await responseFromChuck.json()}catch{return response(503,'Unexpected response from CHUCK workflow. Check the saved record.')}
 if(!content||typeof content!=='object')return response(503,'Invalid CHUCK workflow response.')
 if(!responseFromChuck.ok||content.ok!==true)
  return response(responseFromChuck.status>=400&&responseFromChuck.status<500?
   responseFromChuck.status:503,clean(content.error).slice(0,220)||'CHUCK workflow unavailable.')
 return success({saved:true,already:content.already===true,
  ...((mode==='outcome'||mode==='cancel')?{verdict:clean(content.verdict),eventId:clean(content.eventId)}:{
   sourceConfirmed:true,newDate:clean(content.newDate),meetingCt:clean(content.meetingCt),
   identityReviewRequired:content.identityReviewRequired===true,
   warning:clean(content.warning)})})
}

/** Only exact active PM organizational roles are available for new assignments. */
export async function listPmAssignmentOptions(db:D1Database){
 const people=await db.prepare(
  "SELECT member_id,name FROM org_people WHERE active=1 AND role='PM' AND team='APM' ORDER BY LOWER(name),member_id LIMIT 100"
 ).all<{member_id:string;name:string}>()
 return success({options:(people.results||[]).map(person=>({value:person.member_id,label:person.name}))})
}

export type PmAssignmentInput={id?:unknown;expectedVersion?:unknown;expectedUpdatedAt?:unknown;
 requestId?:unknown;assignedPmMemberId?:unknown}
// UI capability only; CHUCK independently checks current ownership and authority.
const PM_REASSIGNERS=new Set(['U0BFWF3T0H5','U0B07Q1JREX'])
export const isPmReassignmentActor=(actor:string)=>PM_REASSIGNERS.has(actor)
/** The gateway supplies the verified active organizational role; CHUCK rechecks it and ownership. */
export async function submitPmAssignment(input:PmAssignmentInput,actor:string,verifiedRole:string,
 env:PmWorkspaceEnv={}){
 const keys=['id','expectedVersion','expectedUpdatedAt','requestId','assignedPmMemberId']
 if(!input||typeof input!=='object'||Object.keys(input).length!==keys.length||
  keys.some(key=>!(key in input))||
  !/^(?:[1-9][0-9]{0,14}|A[1-9][0-9]*|[0-9]{6}-[1-9][0-9]*)$/.test(clean(input.id))||
  !/^[UW][A-Z0-9]{8,16}$/.test(clean(input.assignedPmMemberId))||
  !uuid.test(clean(input.requestId))||
  !Number.isSafeInteger(input.expectedVersion)||Number(input.expectedVersion)<1||
  typeof input.expectedUpdatedAt!=='string'||input.expectedUpdatedAt.length>79)
  return response(400,'Invalid meeting PM assignment form.')
 if(verifiedRole!=='pm'||!memberId(actor))return response(403,'Active PM assignment permission required.')
 if(!env.CHUCK_OTP_DELIVERY?.fetch||!env.LYNX_ADMIN_BRIDGE_TOKEN)
  return response(503,'CHUCK assignment service unavailable.')
 const upstream=await env.CHUCK_OTP_DELIVERY.fetch(new Request(
  'https://chuck-automation.internal/internal/lynx-pm/assign',{
   method:'POST',
   headers:{authorization:'Bearer '+env.LYNX_ADMIN_BRIDGE_TOKEN,'content-type':'application/json'},
   body:JSON.stringify({...input,actor})
  })).catch(()=>null)
 if(!upstream)return response(503,'CHUCK assignment service unreachable; refresh the meeting before retrying.')
 let result:any
 try{result=await upstream.json()}catch{return response(503,'CHUCK assignment response unavailable.')}
 if(!result||result.ok!==true)return response(upstream.status>=400&&upstream.status<500?
  upstream.status:503,clean(result?.error).slice(0,180)||'CHUCK assignment unavailable.')
 return success({saved:result.saved===true,already:result.already===true,
  assignedPmMemberId:clean(result.assignedPmMemberId),assignedPmName:clean(result.assignedPmName),
  notification:clean(result.notification)})
}
