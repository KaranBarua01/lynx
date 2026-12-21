/** Separate read-only operational prototype. All verified LYNX roles; never a production permission grant. */
import {currentLynxOrgRole,currentLynxInsightsSession,currentLynxPreviewOwner,type OtpEnv} from '../lynx-otp/gateway.ts'
import type {OperationsPilotEnv} from './private-gateway.ts'
import {readStoryTargets} from './story-targets.ts'
import {projectUniversalMeetingRegister,restrictMeetingRegisterNotes} from './pm-meeting-register.ts'
import {organizationLeaderboard} from '../../features/prototype/story-simple-model.ts'
import {managementScope,type Person,type Line,type ManagementRole} from '../../features/prototype/story-sdr-management-model.ts'
import {datedMembership,toDatedRoles,toDatedLines,daysBetween,scopeRecordsByDate,recordDay,dayEndUtc} from '../../features/prototype/dated-membership.ts'
import {datedRolesSql,datedLinesSql,periodBinds} from './dated-membership-sql.ts'
import {readStoryManagementMeetings,readStoryAtlMeetings,approvedMeetingRegisterSql} from './story-sdr-workbench.ts'
import {authorizeSdrtl} from '../lynx-otp/sdrtl-management.ts'
import {allocationAsOf} from '../../features/prototype/call-allocation-model.ts'
import {resolveStorySelection,validStoryRange,MAX_STORY_DAYS,type StorySelection,type StoryClientScope} from '../../lib/story-reporting-period.ts'
type Env=OtpEnv&OperationsPilotEnv
type Row=Record<string,unknown>
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
const fail=(error:string,status:number)=>reply({ok:false,error},status)
const validDate=(v:string)=>/^[12]\d{3}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
export function ctToday(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)
 const part=(type:string)=>parts.find(x=>x.type===type)?.value||''
 return part('year')+'-'+part('month')+'-'+part('day')
}
const shift=(date:string,days:number)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10)
const rows=async(db:D1Database,sql:string,...args:(string|number)[])=>(await db.prepare(sql).bind(...args).all<Row>()).results||[]
const active="c.operational_active=1 AND lower(trim(c.account_key))<>'test manufacturing'"
const storyClientScope=(scope:StoryClientScope='active')=>scope==='active'?active: (scope==='inactive'?"c.operational_active=0":"c.operational_active IN (0,1)")+" AND lower(trim(c.account_key))<>'test manufacturing' AND c.account_key NOT LIKE 'MERGED:%'"
const qboSafe="q.qbo IN ('Meeting','NDA','RFQ') AND lower(trim(coalesce(q.account,'')))<>'test manufacturing' AND lower(trim(coalesce(q.company_name,'')))<>'test' AND NOT (coalesce(q.refresh_run_id,'')='CHUCK_SLACK' AND coalesce(q.workflow_source_channel_id,'')='C0CGFMA9E4E')"
const approved="q.is_approved=1 AND a.approval_status='APPROVED'"
const dateCt="substr(coalesce(nullif(q.meeting_datetime_ct,''),q.actual_date),1,10)"
const timeCt="time(substr(q.meeting_datetime_ct,12,8))"
const currentOutcome="(a.pm_prospect_showed IN (0,1) AND a.pm_client_showed IN (0,1) AND (q.refresh_run_id='CHUCK_SLACK' OR a.pm_attempt_key='qfr|'||trim(coalesce(q.actual_date,''))||'|'||trim(coalesce(q.meeting_time,''))||'|'||trim(coalesce(q.time_zone,''))))"
const outcome="CASE WHEN coalesce(q.is_cancelled,0)=1 OR lower(trim(coalesce(q.verdict,''))) IN ('cancelled','canceled') OR lower(trim(coalesce(q.canonical_status,''))) IN ('cancelled','canceled') THEN 'Cancelled' WHEN lower(trim(coalesce(q.verdict,'')))='declined' OR lower(trim(coalesce(q.canonical_status,'')))='declined' THEN 'Declined' WHEN "+currentOutcome+" THEN CASE WHEN a.pm_prospect_showed=1 AND a.pm_client_showed=1 THEN 'Show' ELSE 'No Show' END WHEN lower(trim(coalesce(nullif(q.verdict,''),q.canonical_status,''))) IN ('show','showed','attended','completed') THEN 'Show' WHEN lower(trim(coalesce(nullif(q.verdict,''),q.canonical_status,''))) IN ('no show','no-show','noshow') THEN 'No Show' WHEN coalesce(q.is_rescheduled,0)=1 OR lower(coalesce(q.canonical_status,'')) LIKE '%reschedul%' OR lower(coalesce(q.verdict,'')) LIKE '%reschedul%' THEN 'Rescheduled' WHEN coalesce(q.is_cancelled,0)=1 THEN 'Cancelled' ELSE 'Pending / other' END"
const approval="CASE WHEN "+approved+" THEN 'Approved' WHEN a.approval_status='REJECTED' THEN 'Rejected' ELSE 'Pending / unverified' END"
const clientsSql="SELECT c.client_id,coalesce(nullif(trim(c.display_name),''),c.account_key) client_name FROM client_registry c WHERE "+active+" ORDER BY lower(c.account_key)"
const assignmentsSql="SELECT a.client_id,a.responsibility,u.display_name FROM v_client_team_assignment_rows a JOIN client_registry c USING(client_id) JOIN user_registry u USING(user_id) WHERE "+active+" AND a.effective_to_utc IS NULL AND u.operational_active=1 AND a.evidence_status<>'CONFLICT_REVIEW' ORDER BY a.responsibility,u.display_name"
const campaignsSql="SELECT r.client_id,r.campaign_id,r.title,r.status,r.due_date,u.display_name owner,json_extract(r.payload_json,'$.objective') objective,json_extract(r.payload_json,'$.hypothesis') hypothesis,json_extract(r.payload_json,'$.industry') industry,json_extract(r.payload_json,'$.geography') geography FROM campaign_records r JOIN client_registry c USING(client_id) LEFT JOIN user_registry u ON u.user_id=r.owner_user_id WHERE "+active+" AND r.record_type='CAMPAIGN' AND r.status<>'ARCHIVED' AND coalesce(json_extract(r.payload_json,'$.simulation'),0)=0 ORDER BY r.created_at_utc DESC,r.campaign_id"
const tasksSql="SELECT r.client_id,r.campaign_id,r.record_id,r.title,r.status,r.due_date,u.display_name owner,json_extract(r.payload_json,'$.stage') stage,json_extract(r.payload_json,'$.requiresApproval') requires_approval FROM campaign_records r JOIN client_registry c USING(client_id) JOIN campaign_records p ON p.record_id=r.campaign_id AND p.client_id=r.client_id AND p.record_type='CAMPAIGN' LEFT JOIN user_registry u ON u.user_id=r.owner_user_id WHERE "+active+" AND r.record_type='TASK' AND p.status<>'ARCHIVED' AND coalesce(json_extract(p.payload_json,'$.simulation'),0)=0 ORDER BY r.due_date,r.record_id"
const qboSql="SELECT q.client_id,substr(q.achievement_date,1,7) month,COUNT(*) qbos,SUM(q.qbo='Meeting') approved_meetings,SUM(q.qbo='NDA') ndas,SUM(q.qbo='RFQ') rfqs FROM qbo_records q JOIN client_registry c USING(client_id) LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE "+active+" AND "+qboSafe+" AND q.achievement_date BETWEEN ? AND ? AND ((q.record_type='NonMeeting' AND q.qbo IN ('NDA','RFQ')) OR (q.record_type='Meeting' AND q.qbo='Meeting' AND q.is_approved=1)) GROUP BY q.client_id,month ORDER BY month"
const bookingSql="SELECT q.client_id,COUNT(*) booked,SUM(CASE WHEN "+approved+" THEN 1 ELSE 0 END) approved,SUM(CASE WHEN a.approval_status='REJECTED' THEN 1 ELSE 0 END) rejected FROM qbo_records q JOIN client_registry c USING(client_id) LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE "+active+" AND "+qboSafe+" AND q.record_type='Meeting' AND q.qbo='Meeting' AND q.booked_date BETWEEN ? AND ? GROUP BY q.client_id"
const outcomeSql="SELECT q.client_id,"+outcome+" outcome,COUNT(*) n FROM qbo_records q JOIN client_registry c USING(client_id) LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE "+active+" AND "+qboSafe+" AND q.record_type='Meeting' AND q.qbo='Meeting' AND "+approved+" AND "+dateCt+" BETWEEN ? AND ? GROUP BY q.client_id,outcome"
const meetingsSql="SELECT q.id response_id,q.client_id,coalesce(c.display_name,q.account) client_name,q.company_name company,"+dateCt+" date_ct,substr("+timeCt+",1,5) time_ct,coalesce(p.display_name,'Unassigned') pm,"+approval+" approval,"+outcome+" outcome,CASE WHEN "+currentOutcome+" THEN 'PM recorded' ELSE 'Source verdict / status' END outcome_source,CASE WHEN "+currentOutcome+" THEN a.pm_rating ELSE NULL END rating FROM qbo_records q LEFT JOIN client_registry c USING(client_id) LEFT JOIN qbo_activity a ON a.response_id=q.id LEFT JOIN user_registry p ON p.slack_member_id=a.assigned_pm_member_id WHERE "+qboSafe+" AND q.record_type='Meeting' AND q.qbo='Meeting' AND "+dateCt+" BETWEEN ? AND ? ORDER BY date_ct,CASE WHEN "+timeCt+" IS NULL THEN 1 ELSE 0 END,"+timeCt+",q.id LIMIT 2001"
// Employee and team views preserve the distinction between recorded ownership and current-directory matches.
const rolePeopleSql="SELECT user_id,display_name,primary_role_code role,operational_team team FROM user_registry WHERE operational_active=1 AND primary_role_code IN ('SDR','ATL','TL','COE','COE_ATL','COE_TL','PM','APM') ORDER BY lower(display_name),user_id"
const roleLinesSql="SELECT DISTINCT l.user_id,l.manager_user_id,l.relation_scope FROM user_reporting_lines l JOIN user_registry u ON u.user_id=l.user_id AND u.operational_active=1 JOIN user_registry m ON m.user_id=l.manager_user_id AND m.operational_active=1 WHERE l.effective_to_utc IS NULL AND l.evidence_status<>'CONFLICT_REVIEW' ORDER BY l.user_id,l.manager_user_id"
const roleAssignmentsSql=assignmentsSql.replace('SELECT a.client_id,a.responsibility,u.display_name','SELECT a.client_id,a.user_id,a.responsibility,u.display_name')
const roleTasksSql=tasksSql.replace('SELECT r.client_id,r.campaign_id','SELECT r.client_id,r.owner_user_id,r.campaign_id')
const roleMeetingsSql=meetingsSql.replace('SELECT q.id response_id','SELECT p.user_id pm_user_id,q.id response_id')
const ownerConflict="(e.historically_recorded_sdr_user_id IS NOT NULL AND q.workflow_sdr_member_id IS NOT NULL AND (w.user_id IS NULL OR w.user_id<>e.historically_recorded_sdr_user_id))"
// Email-only QBOs of a former SDR: the canonical evidence view matches active SDR emails only.
// A unique email of a now-inactive person who has held an SDR role is theirs; dated scopes
// then credit it only to the team they were in on the record's date.
const formerEmailJoin=" LEFT JOIN (SELECT lower(trim(u.employee_email)) normalized_email,MIN(u.user_id) user_id FROM user_registry u WHERE length(trim(coalesce(u.employee_email,'')))>0 AND coalesce(u.operational_active,0)<>1 AND EXISTS(SELECT 1 FROM user_role_assignments r WHERE r.user_id=u.user_id AND r.role_code='SDR') GROUP BY 1 HAVING COUNT(*)=1) fe ON fe.normalized_email=lower(trim(q.email)) AND e.sdr_evidence='UNRESOLVED_CURRENT_EMAIL' AND NOT EXISTS(SELECT 1 FROM user_registry x WHERE x.operational_active=1 AND lower(trim(x.employee_email))=lower(trim(q.email)))"
export const roleQbosSql="SELECT q.id response_id,q.client_id,coalesce(nullif(c.display_name,''),q.account) client_name,q.company_name company,q.qbo,q.booked_date,q.achievement_date,q.source channel,CASE WHEN q.achievement_date BETWEEN ? AND ? AND ((q.record_type='NonMeeting' AND q.qbo IN ('NDA','RFQ')) OR (q.record_type='Meeting' AND q.qbo='Meeting' AND q.is_approved=1)) THEN 1 ELSE 0 END eligible,"+approval+" approval,coalesce(a.approval_status,'UNVERIFIED') approval_status,CASE WHEN "+ownerConflict+" THEN NULL WHEN e.historically_recorded_sdr_user_id IS NOT NULL THEN e.historically_recorded_sdr_user_id WHEN q.workflow_sdr_member_id IS NOT NULL THEN w.user_id ELSE coalesce(e.current_email_candidate_user_id,fe.user_id) END sdr_user_id,CASE WHEN "+ownerConflict+" THEN 'CONFLICT' WHEN e.historically_recorded_sdr_user_id IS NOT NULL OR w.user_id IS NOT NULL THEN 'RECORDED' WHEN q.workflow_sdr_member_id IS NOT NULL THEN 'UNRESOLVED' WHEN e.current_email_candidate_user_id IS NOT NULL OR fe.user_id IS NOT NULL THEN 'CURRENT_DIRECTORY' ELSE 'UNRESOLVED' END sdr_evidence FROM qbo_records q LEFT JOIN client_registry c USING(client_id) LEFT JOIN v_canonical_qbo_evidence e ON e.response_id=q.id LEFT JOIN user_registry w ON w.slack_member_id=q.workflow_sdr_member_id"+formerEmailJoin+" LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE "+qboSafe+" AND (q.booked_date BETWEEN ? AND ? OR q.achievement_date BETWEEN ? AND ?) ORDER BY coalesce(q.booked_date,q.achievement_date) DESC,q.id DESC LIMIT 4001"
const roleFollowupsSql="SELECT q.id response_id,q.client_id,coalesce(nullif(c.display_name,''),q.account) client_name,q.company_name company,u.user_id owner_user_id,a.next_sdr_followup_due_at_utc due_at FROM qbo_activity a JOIN qbo_records q ON q.id=a.response_id LEFT JOIN client_registry c USING(client_id) JOIN user_registry u ON u.slack_member_id=a.next_sdr_followup_owner_member_id WHERE "+qboSafe+" AND a.next_sdr_followup_status='PENDING' AND a.next_sdr_followup_due_at_utc IS NOT NULL AND u.operational_active=1 ORDER BY a.next_sdr_followup_due_at_utc,q.id LIMIT 1001"
async function roleProjection(request:Request,env:Env,db:D1Database,from:string,to:string,today:string,clients:Row[]){
 const hash=await currentLynxInsightsSession(request,env)
 if(!hash)return fail('Verified LYNX login required',401)
 const viewer=await db.prepare("SELECT u.user_id FROM lynx_otp_sessions s JOIN lynx_otp_identities i USING(public_id) JOIN user_registry u ON u.slack_member_id=i.slack_member_id WHERE s.token_hash=? AND s.revoked_ms IS NULL AND i.active=1 AND u.operational_active=1 LIMIT 1").bind(hash).first<{user_id:number}>()
 const end=shift(today,6),meetingFrom=from<today?from:today,meetingTo=to>end?to:end
 const [current,lines,datedRoles,datedLines,assignments,campaigns,tasks,qbos,followups,meetings,ops]=await Promise.all([
  rows(db,rolePeopleSql),rows(db,roleLinesSql),rows(db,datedRolesSql,...periodBinds(from,to>today?to:today)),rows(db,datedLinesSql,...periodBinds(from,to>today?to:today)),rows(db,roleAssignmentsSql),rows(db,campaignsSql),rows(db,roleTasksSql),
  rows(db,roleQbosSql,from,to,from,to,from,to),rows(db,roleFollowupsSql),rows(db,roleMeetingsSql,meetingFrom,meetingTo),operations(env,db,true)
 ])
 const dated_roles=toDatedRoles(datedRoles),dated_lines=toDatedLines(datedLines),known=new Set(current.map(p=>Number(p.user_id)))
 // Former members appear only through dated history; current pickers keep using active people.
 const people=[...current,...[...new Map(dated_roles.filter(r=>!known.has(r.user_id)).map(r=>[r.user_id,{user_id:r.user_id,display_name:r.display_name,role:r.role,team:r.team,former:true}])).values()]]
 return reply({ok:true,from,to,today,generated_at:new Date().toISOString(),read_only:true,viewer_user_id:viewer?.user_id??null,clients,people,lines,dated_roles,dated_lines,assignments,campaigns,tasks,qbos:qbos.slice(0,4000),followups:followups.slice(0,1000),meetings:meetings.slice(0,2000),qbo_truncated:qbos.length>4000,followup_truncated:followups.length>1000,meeting_truncated:meetings.length>2000,...ops})
}
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null
const str=(v:unknown)=>typeof v==='string'?v:null
const positiveId=(v:unknown)=>{const n=typeof v==='string'&&/^[1-9]\d*$/.test(v)?Number(v):v;return typeof n==='number'&&Number.isSafeInteger(n)&&n>0?n:null}
const records=(v:unknown):Row[]=>{if(!Array.isArray(v)||v.some(x=>!x||typeof x!=='object'||Array.isArray(x)))throw Error('Invalid upstream shape');return v as Row[]}
async function opsRead(env:Env,path:'/api/operations/sheets'|'/api/operations/accounts'|'/api/operations/verifications',key:string){
 if(!env.OPERATIONS_API||!env.OPS_PILOT_SHARED_SECRET||env.OPS_PILOT_SHARED_SECRET.length<32)throw Error('Operations unavailable')
 let offset=0;const all:Row[]=[]
 for(let page=0;page<20;page++){
  const paged=path!=='/api/operations/accounts'
  const res=await env.OPERATIONS_API.fetch(new Request('https://operations.internal'+path+(paged?'?limit=100&offset='+offset:''),{headers:{'X-Lynx-Ops-Internal':env.OPS_PILOT_SHARED_SECRET}}))
  if(!res.ok)throw Error('Operations unavailable')
  const data=await res.json() as Row
  if(data.ok!==true)throw Error('Operations unavailable')
  const batch=records(data[key]);all.push(...batch)
  if(!paged)return all
  const total=number(data.total)
  if(total===null||data.scan_truncated===true||total>2000)throw Error('Operations scan incomplete')
  offset+=batch.length
  if(offset>=total)return all
  if(batch.length===0)throw Error('Operations pagination incomplete')
 }
 throw Error('Operations pagination incomplete')
}
async function operations(env:Env,db:D1Database,includeDelivery:boolean){
 const [books,accounts,verifications]=await Promise.allSettled([
  opsRead(env,'/api/operations/sheets','sheets'),
  includeDelivery?opsRead(env,'/api/operations/accounts','accounts'):Promise.resolve([] as Row[]),
  includeDelivery?opsRead(env,'/api/operations/verifications','verifications'):Promise.resolve([] as Row[])
 ])
 const aliases=includeDelivery?await rows(db,"SELECT normalized_key,client_id FROM v_identity_account_key_evidence WHERE client_id IS NOT NULL"):[]
 const map=new Map(aliases.map(a=>[a.normalized_key,positiveId(a.client_id)]))
 return {
  workbooks:books.status==='fulfilled'?books.value.map(w=>({workbook_id:positiveId(w.canonical_workbook_id),client_id:positiveId(w.client_id),client_name:str(w.client_name),workbook_name:str(w.workbook_name),processed_at:str(w.processed_at),total_rows:number(w.total_leads),sharing_status:str(w.sdr_sharing_status),verification_status:str(w.client_verification_status)})):null,
  delivery:accounts.status==='fulfilled'?accounts.value.map(a=>({client_id:positiveId(a.account_id),client_name:str(a.client_name),next_due:str(a.next_delivery_due_date)})):null,
  verifications:verifications.status==='fulfilled'?verifications.value.map(v=>({client_id:map.get(String(v.client_name??'').trim().toLowerCase())??null,client_name:str(v.client_name),filename:str(v.original_filename),uploaded_at:str(v.uploaded_at_utc),sent_at:str(v.sent_at_utc)})):null
 }
}
export async function handlePrototype(request:Request,env:Env){
 if(request.method!=='GET')return fail('Read-only prototype',405)
 const url=new URL(request.url)
 const targets=url.pathname==='/api/prototype/client-targets'
 if(!targets&&url.pathname!=='/api/prototype/data')return fail('Prototype endpoint not found',404)
 if(request.headers.get('Sec-Fetch-Site')==='cross-site')return fail('Cross-site request denied',403)
 const verifiedRole=await currentLynxOrgRole(request,env)
 if(!verifiedRole)return fail('Verified LYNX login required',401)
 if(!env.injcoedb)return fail('Data source unavailable',503)
 const db=env.injcoedb,today=ctToday(),view=url.searchParams.get('view')||'portfolio'
 if(targets){if([...url.searchParams.keys()].some(k=>k!=='month'))return fail('Unexpected target query',400);const result=await readStoryTargets(db,url.searchParams.get('month')||today.slice(0,7),today);return reply(result.body,result.status)}
 if(!['portfolio','meetings','campaigns','operations','roles','organization','organization-trend','organization-intelligence','pm-story','sdr-management'].includes(view))return fail('Invalid view',400)
 const from=url.searchParams.get('from')||(view==='meetings'?today:shift(today,-89)),to=url.searchParams.get('to')||today
 if(!validDate(from)||!validDate(to)||from>to||Date.parse(to)-Date.parse(from)>(view==='organization-intelligence'&&url.searchParams.has('period')?MAX_STORY_DAYS-1:365)*86400000)return fail('Select a valid reporting date range',400)
 const base={ok:true,from,to,today,generated_at:new Date().toISOString(),read_only:true}
 try{
  if(view==='sdr-management')return await managementProjection(request,env,db,verifiedRole,from,to,today,base)
  if(view==='pm-story'){
   // Shared client-management portfolio pilot. This grants no identity or admin role change.
   if(!['pm','atl','tl'].includes(verifiedRole))return fail('Active client management role required',403)
   if(env.LYNX_PM_WORKSPACE_ENABLED!=='true')return fail('PM workspace unavailable',404)
   const hash=await currentLynxInsightsSession(request,env)
   if(!hash)return fail('Verified LYNX login required',401)
   const actor=await db.prepare("SELECT 1 AS active FROM lynx_otp_sessions s JOIN lynx_otp_identities i USING(public_id) JOIN org_people p ON p.member_id=i.slack_member_id JOIN user_registry u ON u.slack_member_id=i.slack_member_id AND u.operational_active=1 AND u.primary_role_code=p.role WHERE s.token_hash=? AND s.revoked_ms IS NULL AND i.active=1 AND p.active=1 AND p.role=? AND p.team=? LIMIT 1").bind(hash,verifiedRole.toUpperCase(),verifiedRole==='pm'?'APM':'SDR').first<{active:number}>()
   if(actor?.active!==1)return fail('Active client management role required',403)
   if(env.LYNX_OTP_RATE_LIMITER&&!(await env.LYNX_OTP_RATE_LIMITER.limit({key:'lynx-pm-story-read:'+hash.slice(0,24)})).success)return fail('Too many requests',429)
   const params=url.searchParams
   if([...params.keys()].some(k=>!['view','from','to','meetingFrom','meetingTo','clientId'].includes(k)||params.getAll(k).length!==1)||to>today)return fail('Invalid portfolio parameters',400)
   const meetingFrom=params.get('meetingFrom')||from,meetingTo=params.get('meetingTo')||to
   if(!validDate(meetingFrom)||!validDate(meetingTo)||meetingFrom>meetingTo||Date.parse(meetingTo)-Date.parse(meetingFrom)>365*86400000)return fail('Invalid meeting period',400)
   const rawId=params.get('clientId'),id=rawId===null?null:positiveId(rawId)
   if(rawId!==null&&id===null)return fail('Invalid canonical client ID',400)
   const result=await readPmStory(db,from,to,today,meetingFrom,meetingTo,id,env,verifiedRole==='pm')
   if(id!==null&&!result.clients.some(c=>Number(c.client_id)===id))return fail('Active client not found',404)
   return reply({...base,...result})
  }
  if(view==='organization-intelligence'){
   const params=url.searchParams,extended=params.has('period')
   const keys=extended?['view','from','to','period','comparison','scope','compareFrom','compareTo']:['view','from','to']
   if(to>today||!params.has('from')||!params.has('to')||!extended&&Date.parse(to)-Date.parse(from)>30*86400000||[...params.keys()].some(k=>!keys.includes(k)||params.getAll(k).length!==1))return fail('Invalid intelligence reporting period',400)
   const selection=extended?resolveStorySelection(today,{period:params.get('period'),comparison:params.get('comparison'),scope:params.get('scope'),from,to,compareFrom:params.get('compareFrom'),compareTo:params.get('compareTo')}):null
   if(extended&&(!selection||selection.from!==from||selection.to!==to||selection.comparison!=='custom'&&(params.has('compareFrom')||params.has('compareTo'))))return fail('Invalid intelligence reporting selection',400)
   const hash=await currentLynxInsightsSession(request,env)
   if(!hash)return fail('Verified LYNX login required',401)
   if(env.LYNX_OTP_RATE_LIMITER&&!(await env.LYNX_OTP_RATE_LIMITER.limit({key:'lynx-story-intelligence:'+hash.slice(0,24)})).success)return fail('Too many requests',429)
   return reply({...base,...await readOrganizationIntelligence(env,db,from,to,today,selection??undefined)})
  }
  if(view==='organization-trend'){
   if(to>today||!url.searchParams.has('from')||!url.searchParams.has('to')||[...url.searchParams.keys()].some(k=>!['view','from','to'].includes(k)||url.searchParams.getAll(k).length!==1))return fail('Invalid organization trend period',400)
   const hash=await currentLynxInsightsSession(request,env)
   if(!hash)return fail('Verified LYNX login required',401)
   if(env.LYNX_OTP_RATE_LIMITER&&!(await env.LYNX_OTP_RATE_LIMITER.limit({key:'lynx-organization-trend:'+hash.slice(0,24)})).success)return fail('Too many requests',429)
   const daily=await rows(db,"SELECT q.achievement_date day,count(*) total FROM qbo_records q WHERE "+qboSafe+" AND "+organizationEligible+" AND q.achievement_date BETWEEN ? AND ? GROUP BY q.achievement_date ORDER BY q.achievement_date",from,to)
   return reply({...base,daily})
  }
  if(view==='organization'){
   if(to>today||[...url.searchParams.keys()].some(k=>!['view','from','to'].includes(k)||url.searchParams.getAll(k).length!==1))return fail('Invalid organization period',400)
   return reply({...base,...await readOrganizationStory(env,db,from,to,today)})
  }
  const clients=await rows(db,clientsSql)
  if(view==='roles')return await roleProjection(request,env,db,from,to,today,clients)
  if(view==='meetings'){
   const meetings=await rows(db,meetingsSql,from,to)
   return reply({...base,clients,meetings:meetings.slice(0,2000),truncated:meetings.length>2000})
  }
  if(view==='operations')return reply({...base,clients,...await operations(env,db,true)})
  const [assignments,campaigns,tasks]=await Promise.all([rows(db,assignmentsSql),rows(db,campaignsSql),rows(db,tasksSql)])
  if(view==='campaigns')return reply({...base,clients,assignments,campaigns,tasks})
  const [qbos,bookings,outcomes,ops]=await Promise.all([rows(db,qboSql,from,to),rows(db,bookingSql,from,to),rows(db,outcomeSql,from,to),operations(env,db,true)])
  return reply({...base,clients,assignments,campaigns,tasks,qbos,bookings,outcomes,...ops})
 }catch{return fail('Prototype data unavailable; no records changed',503)}
}

const organizationEligible="((q.record_type='NonMeeting' AND q.qbo IN ('NDA','RFQ')) OR (q.record_type='Meeting' AND q.qbo='Meeting' AND q.is_approved=1))"
/** Shared Today Story: active canonical client aggregates only. No prospect,
 * campaign contents, employee identity or private notes in this response.
 * Retired workbook identities remain immutable; only explicit approved merge
 * markers resolve them into the current client reporting group. */
export async function readOrganizationClientAnalysis(db:D1Database,from:string,to:string,priorFrom:string|null,priorTo:string|null,today:string,periodBooks:Row[]|null,scope?:StoryClientScope){
 const scoped=storyClientScope(scope),scopeSql=(sql:string)=>sql.replace(active,scoped)
 const strictRows=async(sql:string,...args:(string|number)[])=>{
  const result=await db.prepare(sql).bind(...args).all<Row>();
  if(!result.success||!Array.isArray(result.results))throw Error('Client analysis source incomplete');
  return result.results;
 };
 const workloadSql="SELECT r.client_id,coalesce(sum(r.record_type='CAMPAIGN' AND r.status='LIVE'),0) live_campaigns,coalesce(sum(r.record_type='TASK' AND r.status='BLOCKED'),0) blocked_tasks,coalesce(sum(r.record_type='TASK' AND r.status NOT IN ('COMPLETED','CANCELLED') AND r.due_date<?),0) overdue_tasks FROM campaign_records r JOIN client_registry c USING(client_id) JOIN campaign_records p ON p.record_id=r.campaign_id AND p.record_type='CAMPAIGN' AND p.client_id=r.client_id WHERE "+active+" AND p.status NOT IN ('ARCHIVED','CLOSED','CANCELLED') AND coalesce(json_extract(p.payload_json,'$.simulation'),0)=0 GROUP BY r.client_id";
 const [clients,current,prior,bookings,outcomes,workload,redirects]=await Promise.all([
  strictRows(scopeSql(clientsSql).replace('SELECT c.client_id,','SELECT c.operational_active,c.client_id,')),strictRows(scopeSql(qboSql),from,to),priorFrom&&priorTo?strictRows(scopeSql(qboSql),priorFrom,priorTo):Promise.resolve([] as Row[]),strictRows(scopeSql(bookingSql),from,to),strictRows(scopeSql(outcomeSql),from,to),strictRows(scopeSql(workloadSql),today),
  periodBooks===null?Promise.resolve([] as Row[]):strictRows("SELECT old.client_id old_id,c.client_id target_id FROM client_registry old JOIN client_registry c ON old.account_key='MERGED:'||old.client_id||':'||c.client_id WHERE old.operational_active=0 AND old.profile_source='owner_approved_duplicate_merge' AND "+scoped+" AND EXISTS(SELECT 1 FROM client_verified_aliases a WHERE a.client_id=c.client_id AND old.display_name=a.source_alias||' (merged into '||c.display_name||')')")
 ]);
 const ids=new Set(clients.map(c=>Number(c.client_id))),redirect=new Map(redirects.map(r=>[Number(r.old_id),Number(r.target_id)]));
 const count=(n:unknown)=>{if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0)throw Error('Invalid client analysis count');return n};
 const sum=(records:Row[],id:number,key:string)=>records.filter(r=>r.client_id===id).reduce((n,r)=>n+count(r[key]),0);
 const booksBy=new Map<number,Row[]>(),seen=new Set<number>();
 let unattributedWorkbooks=0,mergedWorkbooks=0;
 for(const book of periodBooks??[]){
  const bid=positiveId(book.canonical_workbook_id),rawId=positiveId(book.client_id),id=rawId===null?null:ids.has(rawId)?rawId:redirect.get(rawId)??null;
  if(bid!==null&&seen.has(bid))throw Error('Duplicate canonical workbook in reporting source');
  if(bid!==null)seen.add(bid);
  if(id===null||!ids.has(id)||bid===null){unattributedWorkbooks++;continue}
  if(rawId!==id)mergedWorkbooks++;
  const list=booksBy.get(id)||[];list.push(book);booksBy.set(id,list);
 }
 const analysis=clients.map(c=>{
  const id=Number(c.client_id),total=sum(current,id,'qbos'),previous=sum(prior,id,'qbos'),booked=sum(bookings,id,'booked'),approved=sum(bookings,id,'approved'),rejected=sum(bookings,id,'rejected');
  const decided=outcomes.filter(r=>r.client_id===id),outcomeCount=(label:string)=>decided.filter(r=>r.outcome===label).reduce((n,r)=>n+count(r.n),0);
  const shows=outcomeCount('Show'),noShows=outcomeCount('No Show'),books=booksBy.get(id)||[];
  const prepared=books.map(b=>number(b.total_leads));
  return {...(scope?{active:c.operational_active===1}:{}),client_id:id,client_name:String(c.client_name),total,meetings:sum(current,id,'approved_meetings'),ndas:sum(current,id,'ndas'),rfqs:sum(current,id,'rfqs'),previous,booked,approved,rejected,shows,no_shows:noShows,pending_outcomes:outcomeCount('Pending / other'),workbooks:periodBooks===null?null:books.length,prepared_rows:periodBooks===null||prepared.some(n=>n===null||n<0)?null:prepared.reduce<number>((n,v)=>n+(v??0),0),live_campaigns:sum(workload,id,'live_campaigns'),blocked_tasks:sum(workload,id,'blocked_tasks'),overdue_tasks:sum(workload,id,'overdue_tasks')};
 });
 return {rows:analysis,research_available:periodBooks!==null,unattributed_workbooks:periodBooks===null?null:unattributedWorkbooks,merged_workbooks:periodBooks===null?null:mergedWorkbooks};
}
/** Bounded internal evidence scan. Only grouped, non-contact counts leave the server.
 * Reuse the existing QBO owner-conflict and meeting decision rules. */
export async function readOrganizationIntelligence(env:Env,db:D1Database,from:string,to:string,today:string,selection?:StorySelection){
 const length=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1
 if(!validDate(from)||!validDate(to)||from>to||to>today||length<1||length>(selection?MAX_STORY_DAYS:31))throw Error('Invalid intelligence period')
 const strict=async(sql:string,...args:(string|number)[])=>{
  const result=await db.prepare(sql).bind(...args).all<Row>()
  if(!result.success||!Array.isArray(result.results))throw Error('Intelligence source incomplete')
  return result.results
 }
 const books=await opsRead(env,'/api/operations/sheets','sheets').catch(()=>null)
 if(selection?.period==='alltime'){
  // Actual recorded history, not an assumed fixed launch date. Include dated
  // achievement, booking, approved meeting and available workbook cohorts.
  const historySql="SELECT min(day) earliest FROM (SELECT q.achievement_date day FROM qbo_records q WHERE "+qboSafe+" AND "+organizationEligible+" UNION ALL SELECT q.booked_date FROM qbo_records q WHERE "+qboSafe+" AND q.record_type='Meeting' AND q.qbo='Meeting' UNION ALL SELECT "+dateCt+" FROM qbo_records q WHERE "+qboSafe+" AND q.record_type='Meeting' AND q.qbo='Meeting' AND q.is_approved=1) WHERE day<=? AND date(day)=day AND length(day)=10"
  const earliest=(await strict(historySql,today))[0]?.earliest
  const starts=[today,...(typeof earliest==='string'&&validDate(earliest)?[earliest]:[]),...(books??[]).map(b=>String(b.processed_at??'').slice(0,10)).filter(d=>validDate(d)&&d<=today)]
  from=starts.sort()[0]
  if(!validStoryRange(from,to,today))throw Error('All-time source exceeds the bounded reporting window')
 }
 const priorTo=selection?selection.priorTo:shift(from,-1),priorFrom=selection?selection.priorFrom:shift(priorTo!,1-length)
 const pFrom=priorFrom??'9999-12-31',pTo=priorTo??'1000-01-01',scope=selection?.scope,scoped=storyClientScope(scope)
 const owner="CASE WHEN "+ownerConflict+" THEN NULL WHEN e.historically_recorded_sdr_user_id IS NOT NULL THEN e.historically_recorded_sdr_user_id WHEN q.workflow_sdr_member_id IS NOT NULL THEN w.user_id ELSE coalesce(e.current_email_candidate_user_id,fe.user_id) END"
 // Aggregate in D1, before transfer. Distinct fingerprints collapse identical
 // join duplication; conflicting evidence for one response fails closed.
 // Keep daily dates for exact streaks and later visual time buckets.
 const evidenceSql="WITH raw AS (SELECT q.id response_id,q.client_id,q.qbo type,q.record_type,q.achievement_date,q.booked_date,"+dateCt+" meeting_day,CASE WHEN "+organizationEligible+" THEN 1 ELSE 0 END qualifying,"+approval+" approval,"+outcome+" outcome,"+owner+" sdr_user_id,lower(trim(coalesce(q.source,''))) source FROM qbo_records q LEFT JOIN v_canonical_qbo_evidence e ON e.response_id=q.id LEFT JOIN user_registry w ON w.slack_member_id=q.workflow_sdr_member_id"+formerEmailJoin+" LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE "+qboSafe+" AND (q.achievement_date BETWEEN ? AND ? OR q.achievement_date BETWEEN ? AND ? OR (q.record_type='Meeting' AND q.qbo='Meeting' AND (q.booked_date BETWEEN ? AND ? OR q.booked_date BETWEEN ? AND ? OR "+dateCt+" BETWEEN ? AND ? OR "+dateCt+" BETWEEN ? AND ?)))), evidence AS (SELECT DISTINCT * FROM raw), grouped AS (SELECT 'qbo' kind,achievement_date day,sdr_user_id,client_id,type,CASE source WHEN 'email' THEN 'Email' WHEN 'call' THEN 'Call' ELSE 'Other' END channel,count(*) n FROM evidence WHERE qualifying=1 AND (achievement_date BETWEEN ? AND ? OR achievement_date BETWEEN ? AND ?) GROUP BY achievement_date,sdr_user_id,client_id,type,channel UNION ALL SELECT 'booking',booked_date,sdr_user_id,client_id,approval,NULL,count(*) FROM evidence WHERE record_type='Meeting' AND type='Meeting' AND (booked_date BETWEEN ? AND ? OR booked_date BETWEEN ? AND ?) GROUP BY booked_date,sdr_user_id,client_id,approval UNION ALL SELECT 'meeting',meeting_day,sdr_user_id,client_id,CASE outcome WHEN 'No Show' THEN 'No show' WHEN 'Show' THEN 'Show' WHEN 'Rescheduled' THEN 'Rescheduled' WHEN 'Cancelled' THEN 'Cancelled' WHEN 'Declined' THEN 'Declined' ELSE 'Pending' END,NULL,count(*) FROM evidence WHERE record_type='Meeting' AND type='Meeting' AND approval='Approved' AND (meeting_day BETWEEN ? AND ? OR meeting_day BETWEEN ? AND ?) GROUP BY meeting_day,sdr_user_id,client_id,CASE outcome WHEN 'No Show' THEN 'No show' WHEN 'Show' THEN 'Show' WHEN 'Rescheduled' THEN 'Rescheduled' WHEN 'Cancelled' THEN 'Cancelled' WHEN 'Declined' THEN 'Declined' ELSE 'Pending' END) SELECT * FROM grouped UNION ALL SELECT 'conflict',NULL,NULL,NULL,NULL,NULL,count(*) FROM (SELECT response_id FROM evidence GROUP BY response_id HAVING count(*)>1) HAVING count(*)>0 LIMIT 24001"
 const [directory,lines,evidence,lastDates]=await Promise.all([
  strict(rolePeopleSql),strict(roleLinesSql),strict(evidenceSql,from,to,pFrom,pTo,from,to,pFrom,pTo,from,to,pFrom,pTo,from,to,pFrom,pTo,from,to,pFrom,pTo,from,to,pFrom,pTo),
  strict("SELECT q.client_id,max(q.achievement_date) last FROM qbo_records q JOIN client_registry c USING(client_id) WHERE "+scoped+" AND "+qboSafe+" AND "+organizationEligible+" AND q.achievement_date<=? AND q.achievement_date IS NOT NULL GROUP BY q.client_id",to)
 ])
 if(evidence.length>24000)throw Error('Intelligence evidence exceeds safe group budget')
 if(evidence.some(e=>e.kind==='conflict'))throw Error('Conflicting intelligence evidence')
 const periodBooks=books?.filter(w=>{const d=String(w.processed_at??'').slice(0,10);return validDate(d)&&d>=from&&d<=to})??null
 const analysis=await readOrganizationClientAnalysis(db,from,to,priorFrom,priorTo,today,periodBooks,scope)
 void directory;void lines
 // People and clusters follow dated history: an SDR counts on the days they held the role.
 const windowFrom=priorFrom&&priorFrom<from?priorFrom:from
 const [datedRoles,datedLines,clientAtlRows]=await Promise.all([strict(datedRolesSql,...periodBinds(windowFrom,to)),strict(datedLinesSql,...periodBinds(windowFrom,to)),
  strict("SELECT client_id,user_id,effective_from_utc f,effective_to_utc t FROM v_client_team_assignment_rows WHERE responsibility='ATL' AND coalesce(evidence_status,'')<>'CONFLICT_REVIEW' AND (effective_to_utc IS NULL OR effective_to_utc>=?)",dayEndUtc(windowFrom))])
 const dated=datedMembership(toDatedRoles(datedRoles),toDatedLines(datedLines),['SDR'])
 const lastSdrDay=new Map<number,{name:string;day:string}>()
 for(const day of daysBetween(windowFrom,to))for(const p of dated.on(day).people)if(p.role==='SDR')lastSdrDay.set(p.user_id,{name:p.display_name,day})
 const people=[...lastSdrDay].map(([id,p])=>{
  const atl=dated.managerOn(id,'SDR_ATL','ATL',p.day),manager=atl===null?null:dated.on(p.day).byId.get(atl)
  return {id:'s'+id,name:p.name,cluster:manager?String(manager.display_name):'Unresolved reporting line',atl:atl===null?null:'a'+atl}
 }).sort((a,b)=>a.name.localeCompare(b.name))
 // Cluster buttons (Karan, 21 Dec 2026): SDR records carry their SDR's ATL on the record's
 // date; client records carry the client's ATL on that date. 'All clusters' ignores both.
 const clusterNames=new Map<number,string>()
 const sdrAtlCache=new Map<string,string|null>()
 const sdrAtlOn=(id:number,day:string)=>{const k=id+'|'+day;if(!sdrAtlCache.has(k)){const atl=dated.managerOn(id,'SDR_ATL','ATL',day),person=atl===null?null:dated.on(day).byId.get(atl);if(atl!==null&&person)clusterNames.set(atl,String(person.display_name));sdrAtlCache.set(k,atl===null?null:'a'+atl)}return sdrAtlCache.get(k)??null}
 const clientAtlHistory=new Map<number,{atl:number;f:string|null;t:string|null}[]>()
 for(const r of clientAtlRows){const c=Number(r.client_id),u=Number(r.user_id);if(!Number.isSafeInteger(c)||!Number.isSafeInteger(u))continue;const list=clientAtlHistory.get(c)??[];list.push({atl:u,f:typeof r.f==='string'?r.f:null,t:typeof r.t==='string'?r.t:null});clientAtlHistory.set(c,list)}
 for(const list of clientAtlHistory.values()){list.sort((a,b)=>(a.f?Date.parse(a.f):-Infinity)-(b.f?Date.parse(b.f):-Infinity));list[0].f=null}
 const clientAtlOn=(client:number,day:string)=>{const end=dayEndUtc(day),held=[...new Set((clientAtlHistory.get(client)??[]).filter(x=>(!x.f||x.f<end)&&(!x.t||x.t>=end)).map(x=>x.atl))];return held.length===1?'a'+held[0]:null}
 const sdrOn=(id:number,day:string)=>dated.on(day).byId.get(id)?.role==='SDR'
 // Hero facts: latest monthly client targets for the period-end month, and SAGI calls (data from 1 Dec 2026).
 const targetMonth=to.slice(0,7),SAGI_FROM='2026-12-01'
 const [targetRows,callRows]=await Promise.all([
  strict("SELECT client_id,target_qbos FROM story_client_qbo_target_versions v WHERE month=? AND version=(SELECT max(version) FROM story_client_qbo_target_versions x WHERE x.client_id=v.client_id AND x.month=v.month)",targetMonth).catch(()=>null),
  to<SAGI_FROM?Promise.resolve([] as Row[]):strict("SELECT call_date_local day,sdr_user_id,client_id,count(*) n,sum(call_status='completed') connected FROM sagi_call_logs WHERE call_date_local>=? AND (call_date_local BETWEEN ? AND ? OR call_date_local BETWEEN ? AND ?) GROUP BY 1,2,3",SAGI_FROM,from,to,pFrom,pTo).catch(()=>null)
 ])
 const targetBy=new Map((targetRows??[]).filter(t=>typeof t.target_qbos==='number').map(t=>[Number(t.client_id),Number(t.target_qbos)]))
 const clients=analysis.rows.map(c=>({id:'c'+c.client_id,atl:clientAtlOn(Number(c.client_id),to),target:targetBy.get(Number(c.client_id))??null,name:c.client_name,industry:scope?(c.active?'Active client':'Inactive client'):'Canonical client',last:lastDates.find(d=>d.client_id===c.client_id&&typeof d.last==='string'&&validDate(d.last))?.last??null,workbooks:c.workbooks,prepared:c.prepared_rows,live:c.live_campaigns,blocked:c.blocked_tasks,overdue:c.overdue_tasks}))
 const pids=new Set(people.map(p=>p.id)),cids=new Set(clients.map(c=>c.id))
 type CountRow={day:string;person:string|null;client:string|null;type:string;count:number;sdrAtl:string|null;clientAtl:string|null;channel?:string}
 const groups={qbo:[] as CountRow[],booking:[] as CountRow[],meeting:[] as CountRow[]}
 for(const e of evidence){
  const kind=e.kind,day=e.day,count=e.n
  if(kind!=='qbo'&&kind!=='booking'&&kind!=='meeting'||typeof day!=='string'||!validDate(day)||typeof count!=='number'||!Number.isSafeInteger(count)||count<1)throw Error('Invalid grouped intelligence evidence')
  const rawPerson='s'+Number(e.sdr_user_id),rawClient='c'+Number(e.client_id),person=pids.has(rawPerson)&&sdrOn(Number(e.sdr_user_id),day)?rawPerson:null,client=cids.has(rawClient)?rawClient:null
  groups[kind].push({day,person,client,type:String(e.type),count,...(kind==='qbo'?{channel:String(e.channel)}:{}),sdrAtl:person===null?null:sdrAtlOn(Number(e.sdr_user_id),day),clientAtl:client===null?null:clientAtlOn(Number(e.client_id),day)})
 }
 const current=groups.qbo.filter(r=>r.day>=from&&r.day<=to),prior=priorFrom&&priorTo?groups.qbo.filter(r=>r.day>=priorFrom&&r.day<=priorTo):[]
 const meetingsNow=groups.meeting.filter(r=>r.day>=from&&r.day<=to),bookingsNow=groups.booking.filter(r=>r.day>=from&&r.day<=to)
 const count=(list:CountRow[],client:string,kind?:string)=>list.filter(r=>r.client===client&&(!kind||r.type===kind)).reduce((n,r)=>n+r.count,0)
 for(const c of analysis.rows){
  const id='c'+c.client_id
  if(count(current,id)!==c.total||count(prior,id)!==c.previous||count(bookingsNow,id)!==c.booked||count(bookingsNow,id,'Approved')!==c.approved||count(bookingsNow,id,'Rejected')!==c.rejected||count(meetingsNow,id,'Show')!==c.shows||count(meetingsNow,id,'No show')!==c.no_shows)throw Error('Client intelligence evidence does not reconcile')
 }
 const excluded=(list:CountRow[],key:'person'|'client')=>list.filter(r=>r[key]===null).reduce((n,r)=>n+r.count,0)
 // The legacy four-button API remains compatible; explicit portfolio
 // selections filter both SDR and Client lenses identically.
 const included=(list:CountRow[])=>scope?list.filter(r=>r.client!==null):list
 const calls=(callRows??[]).flatMap(c=>{const day=c.day,count=Number(c.n),connected=Number(c.connected)
  if(typeof day!=='string'||!validDate(day)||!Number.isSafeInteger(count)||count<1)return []
  const sdr=Number(c.sdr_user_id),rawPerson='s'+sdr,rawClient='c'+Number(c.client_id),person=pids.has(rawPerson)&&sdrOn(sdr,day)?rawPerson:null,client=cids.has(rawClient)?rawClient:null
  return [{day,person,client,count,connected:Number.isSafeInteger(connected)?connected:0,sdrAtl:person===null?null:sdrAtlOn(sdr,day),clientAtl:client===null?null:clientAtlOn(Number(c.client_id),day)}]})
 const roleNames=new Map(datedRoles.map(r=>[Number(r.user_id),String(r.display_name)]))
 const currentAtls=new Set(dated.on(to).people.filter(p=>p.role==='ATL').map(p=>p.user_id))
 const clusterIds=new Set<number>(currentAtls)
 // A former ATL gets a chip only when records inside the selected dates carry them.
 for(const r of [...groups.qbo,...groups.booking,...groups.meeting])if(r.day>=from&&r.day<=to)for(const tag of [r.sdrAtl,r.clientAtl])if(tag)clusterIds.add(Number(tag.slice(1)))
 const clusters=[...clusterIds].map(id=>({id:'a'+id,name:clusterNames.get(id)??roleNames.get(id)??'ATL '+id,former:!currentAtls.has(id)})).sort((a,b)=>Number(a.former)-Number(b.former)||a.name.localeCompare(b.name))
 return {from,to,intelligence:{people,clients,clusters,calls,callsAvailable:callRows!==null,sagiFrom:SAGI_FROM,targetMonth,targetsAvailable:targetRows!==null,qbos:included(groups.qbo),bookings:included(groups.booking),meetings:included(groups.meeting),researchAvailable:analysis.research_available,unattributedWorkbooks:analysis.unattributed_workbooks,mergedWorkbooks:analysis.merged_workbooks,coverage:{unattributedSdr:excluded(included(current),'person'),unattributedClient:excluded(current,'client'),priorUnattributedSdr:excluded(included(prior),'person'),priorUnattributedClient:excluded(prior,'client')},priorFrom,priorTo,comparison:selection?.comparison??'previous',comparisonFactor:selection?.comparisonFactor??1,scope:scope??'legacy',period:selection?.period??null}}
}
/** Organization briefing with named aggregate production. No underlying QBO rows, prospect details or HR assessments are returned. */
export async function readOrganizationStory(env:Env,db:D1Database,from:string,to:string,today:string){
 const eligible=organizationEligible
 const qboAggregate="SELECT count(*) total,coalesce(sum(q.qbo='Meeting'),0) meetings,coalesce(sum(q.qbo='NDA'),0) ndas,coalesce(sum(q.qbo='RFQ'),0) rfqs FROM qbo_records q WHERE "+qboSafe+" AND "+eligible+" AND q.achievement_date BETWEEN ? AND ?"
 const bookingAggregate="SELECT count(*) booked,coalesce(sum(CASE WHEN "+approved+" THEN 1 ELSE 0 END),0) approved,coalesce(sum(CASE WHEN a.approval_status='REJECTED' THEN 1 ELSE 0 END),0) rejected FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE "+qboSafe+" AND q.record_type='Meeting' AND q.qbo='Meeting' AND q.booked_date BETWEEN ? AND ?"
 const meetingAggregate="SELECT count(*) scheduled,coalesce(sum(CASE WHEN approval='Approved' THEN 1 ELSE 0 END),0) approved,coalesce(sum(CASE WHEN approval='Approved' AND outcome='Show' THEN 1 ELSE 0 END),0) shows,coalesce(sum(CASE WHEN approval='Approved' AND outcome='No Show' THEN 1 ELSE 0 END),0) no_shows,coalesce(sum(CASE WHEN approval='Approved' AND outcome='Pending / other' THEN 1 ELSE 0 END),0) pending,coalesce(sum(CASE WHEN approval='Approved' AND outcome='Pending / other' AND meeting_day>=? THEN 1 ELSE 0 END),0) upcoming FROM (SELECT "+approval+" approval,"+outcome+" outcome,"+dateCt+" meeting_day FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE "+qboSafe+" AND q.record_type='Meeting' AND q.qbo='Meeting' AND "+dateCt+" BETWEEN ? AND ?)"
 const days=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1,previousTo=shift(from,-1),previousFrom=shift(previousTo,1-days)
 const [q,prev,b,m,accounts,campaigns,books,people,lines,evidence,clientCount]=await Promise.all([
  rows(db,qboAggregate,from,to),rows(db,qboAggregate,previousFrom,previousTo),rows(db,bookingAggregate,from,to),rows(db,meetingAggregate,today,from,to),
  rows(db,"SELECT count(*) n FROM client_registry c WHERE "+active),
  rows(db,"SELECT coalesce(sum(r.record_type='CAMPAIGN' AND r.status='LIVE'),0) active_campaigns,coalesce(sum(r.record_type='TASK' AND r.status IN ('PENDING','IN_PROGRESS','BLOCKED') AND r.due_date<?),0) overdue_tasks FROM campaign_records r JOIN client_registry c USING(client_id) JOIN campaign_records p ON p.record_id=r.campaign_id AND p.record_type='CAMPAIGN' WHERE "+active+" AND p.status<>'ARCHIVED' AND coalesce(json_extract(p.payload_json,'$.simulation'),0)=0",today),
  opsRead(env,'/api/operations/sheets','sheets').catch(()=>null),rows(db,rolePeopleSql),rows(db,roleLinesSql),rows(db,roleQbosSql,from,to,from,to,from,to),rows(db,'SELECT count(DISTINCT q.client_id) n FROM qbo_records q WHERE '+qboSafe+' AND '+eligible+' AND q.achievement_date BETWEEN ? AND ?',from,to)
 ])
 const periodBooks=books?.filter(w=>{const day=String(w.processed_at??'').slice(0,10);return validDate(day)&&day>=from&&day<=to})??null
 const prepared=periodBooks?.map(w=>number(w.total_leads))??null
 const [datedRoles,datedLines]=await Promise.all([rows(db,datedRolesSql,...periodBinds(from,to)),rows(db,datedLinesSql,...periodBinds(from,to))])
 const dated=datedMembership(toDatedRoles(datedRoles),toDatedLines(datedLines),['SDR'])
 const leaderboard=organizationLeaderboard(people,lines,evidence.slice(0,4000),{from,to},today,evidence.length>4000,dated)
 const client_analysis=await readOrganizationClientAnalysis(db,from,to,previousFrom,previousTo,today,periodBooks).catch(()=>null);
 return {client_analysis,leaderboard,contributing_clients:clientCount[0]?.n??0,qbos:q[0],prior_qbos:prev[0],previous_from:previousFrom,previous_to:previousTo,bookings:b[0],meetings:m[0],research:periodBooks===null?null:{workbooks:periodBooks.length,prepared_rows:prepared?.every(n=>n!==null)?prepared.reduce((sum,n)=>sum+(n??0),0):null},current:{active_clients:accounts[0]?.n??0,active_campaigns:campaigns[0]?.active_campaigns??0,overdue_tasks:campaigns[0]?.overdue_tasks??0}}
}

/** PM portfolio reads: aggregate independently of register row limits; keep
 * booked, achieved and scheduled cohorts separate. Cancellation reflects
 * the current canonical cancelled flag/status, not an inferred historical event.
 */
const pmOutcome="CASE WHEN coalesce(q.is_cancelled,0)=1 OR lower(trim(coalesce(q.canonical_status,''))) IN ('cancelled','canceled') OR lower(trim(coalesce(q.verdict,''))) IN ('cancelled','canceled') THEN 'Cancelled' ELSE "+outcome+" END"
const pmOutcomesSql=outcomeSql.replace(outcome,pmOutcome)
const universalMeetingSql=meetingsSql.replace(outcome,pmOutcome).replace("coalesce(p.display_name,'Unassigned') pm","CASE WHEN trim(coalesce(a.assigned_pm_member_id,''))='' THEN 'Unassigned' ELSE coalesce(nullif(trim(p.display_name),''),'Unknown AM') END pm").replace("SELECT q.id response_id","SELECT a.version assignment_version,trim(coalesce(q.updated_at,'')) assignment_updated_at,CASE WHEN trim(coalesce(a.assigned_pm_member_id,''))='' THEN 0 ELSE 1 END assigned, q.meeting_datetime_ist _schedule_ist,a.journey_events_json _journey,a.scheduled_actions_json _scheduled_actions_json,(SELECT CASE WHEN count(*)=1 THEN min(s.slack_member_id) END FROM user_registry s WHERE s.operational_active=1 AND s.primary_role_code='SDR' AND ((nullif(trim(q.workflow_sdr_member_id),'') IS NOT NULL AND s.slack_member_id=q.workflow_sdr_member_id) OR (nullif(trim(q.workflow_sdr_member_id),'') IS NULL AND nullif(trim(q.email),'') IS NOT NULL AND lower(trim(s.employee_email))=lower(trim(q.email))))) _owner_member_id,q.actual_date _source_date,q.workflow_last_reschedule_json _last_reschedule,q.is_confirmed _legacy_confirmation,q.prospect_name,q.job_title prospect_title,q.prospect_email,q.atl recorded_atl,q.team_lead recorded_tl,q.email recorded_sdr_email,(SELECT CASE WHEN count(*)=1 THEN min(s.display_name) END FROM user_registry s WHERE (q.workflow_sdr_member_id IS NOT NULL AND s.slack_member_id=q.workflow_sdr_member_id) OR (q.workflow_sdr_member_id IS NULL AND nullif(trim(q.email),'') IS NOT NULL AND lower(trim(s.employee_email))=lower(trim(q.email)) AND s.operational_active=1 AND s.primary_role_code='SDR')) sdr_name,q.sdr_rating,q.tl_rating,q.material,q.commodity_offered,q.specific_part,q.volume,q.urgency,CASE WHEN "+currentOutcome+" THEN a.pm_prospect_showed ELSE NULL END _prospect_showed,CASE WHEN "+currentOutcome+" THEN a.pm_client_showed ELSE NULL END _client_showed,CASE WHEN "+currentOutcome+" THEN substr(a.pm_notes,1,2000) ELSE NULL END pm_notes,q.phone_number contact_number,CASE WHEN lower(trim(coalesce(q.invite_accepted,''))) IN ('true','yes','1') THEN 'Accepted' WHEN lower(trim(coalesce(q.invite_accepted,''))) IN ('false','no','0') THEN 'Not accepted' ELSE 'Not recorded' END invite_confirmation,CASE WHEN coalesce(q.is_confirmed,0)=1 THEN 'Confirmed' ELSE 'Not recorded / unconfirmed' END call_confirmation,coalesce(a.sdr_followup_count,0) followup_count,coalesce(a.reschedule_count,0) reschedule_count,CASE WHEN a.next_sdr_followup_status='PENDING' THEN a.next_sdr_followup_due_at_utc ELSE NULL END next_followup,q.id response_id").replace("WHERE "+qboSafe,"WHERE "+active+" AND "+qboSafe)
const pmCampaignSql=campaignsSql.replace("SELECT r.client_id","SELECT r.created_at_utc created_at,r.updated_at_utc updated_at,r.client_id")
const pmEvidenceSql="SELECT q.id response_id,q.client_id,q.company_name company,q.qbo,q.booked_date,q.achievement_date,"+approval+" approval,CASE WHEN ((q.record_type='NonMeeting' AND q.qbo IN ('NDA','RFQ')) OR (q.record_type='Meeting' AND q.qbo='Meeting' AND q.is_approved=1)) THEN 1 ELSE 0 END eligible FROM qbo_records q JOIN client_registry c USING(client_id) LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE "+active+" AND "+qboSafe+" AND q.client_id=? AND (q.achievement_date BETWEEN ? AND ? OR q.booked_date BETWEEN ? AND ?) ORDER BY coalesce(q.achievement_date,q.booked_date) DESC,q.id DESC LIMIT 4001"
export async function readPmStory(db:D1Database,from:string,to:string,today:string,meetingFrom:string,meetingTo:string,clientId:number|null,env?:Env,includePrivateNotes=false){
 const length=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1,priorTo=shift(from,-1),priorFrom=shift(priorTo,1-length)
 const trendFrom=new Date(Date.UTC(Number(to.slice(0,4)),Number(to.slice(5,7))-6,1)).toISOString().slice(0,10)
 const month=from.slice(0,7)===to.slice(0,7)?to.slice(0,7):null
 const registerSql=universalMeetingSql.replace(" ORDER BY date_ct"," AND "+approvedMeetingRegisterSql+" ORDER BY date_ct")
 const [clients,assignments,campaigns,tasks,qbos,priorQbos,bookings,priorBookings,outcomes,priorOutcomes,trend,meetings,targets,evidence,coverage,research,people,lines]=await Promise.all([
  rows(db,clientsSql),rows(db,roleAssignmentsSql),rows(db,pmCampaignSql),rows(db,tasksSql),
  rows(db,qboSql,from,to),rows(db,qboSql,priorFrom,priorTo),rows(db,bookingSql,from,to),rows(db,bookingSql,priorFrom,priorTo),
  rows(db,pmOutcomesSql,from,to),rows(db,pmOutcomesSql,priorFrom,priorTo),rows(db,qboSql,trendFrom,to),
  rows(db,clientId===null?registerSql:registerSql.replace(" ORDER BY date_ct"," AND q.client_id=? ORDER BY date_ct"),meetingFrom,meetingTo,...(clientId===null?[]:[clientId])),
  month?readStoryTargets(db,month,today):Promise.resolve(null),
  clientId===null?Promise.resolve([] as Row[]):rows(db,pmEvidenceSql,clientId,from,to,from,to),
  rows(db,"SELECT count(*) n FROM qbo_records q LEFT JOIN client_registry c USING(client_id) WHERE "+qboSafe+" AND q.achievement_date BETWEEN ? AND ? AND ((q.record_type='NonMeeting' AND q.qbo IN ('NDA','RFQ')) OR (q.record_type='Meeting' AND q.qbo='Meeting' AND q.is_approved=1)) AND (c.client_id IS NULL OR coalesce(c.operational_active,0)<>1 OR lower(trim(c.account_key))='test manufacturing')",from,to),
  clientId!==null&&env?operations(env,db,false).then(x=>x.workbooks?.filter(w=>w.client_id===clientId)??null).catch(()=>null):Promise.resolve(null),
  rows(db,rolePeopleSql),rows(db,roleLinesSql)
 ])
 const targetBody:Row|undefined=targets?.body
 const targetRows=targets?.status===200&&Array.isArray(targetBody?.clients)?targetBody.clients.filter((t:unknown):t is Row=>!!t&&typeof t==='object'&&!Array.isArray(t)).map(t=>({client_id:t.client_id,target_qbos:t.target_qbos,actual:t.actual,version:t.version})):null
 return {clients,assignments,people,lines,campaigns,tasks,qbos,prior_qbos:priorQbos,bookings,prior_bookings:priorBookings,outcomes,prior_outcomes:priorOutcomes,trend,trend_from:trendFrom,prior_from:priorFrom,prior_to:priorTo,meetings:meetings.slice(0,2000).map(r=>restrictMeetingRegisterNotes(projectUniversalMeetingRegister(r),includePrivateNotes)),meeting_truncated:meetings.length>2000,meeting_from:meetingFrom,meeting_to:meetingTo,targets:targetRows,target_month:month,evidence:evidence.slice(0,4000),evidence_truncated:evidence.length>4000,excluded_qbos:Number(coverage[0]?.n??0),workbooks:research}
}


/** Project only previously authorized management records. The ID list is derived from
 * the server-verified hierarchy/ATL shared register, not browser input. No extra rows
 * become visible, including unlinked or inactive-client historical records. */
export async function readAuthorizedMeetingRegister(db:D1Database,authorized:readonly Row[]){
 const ids=[...new Set(authorized.map(r=>Number(r.id)).filter(id=>Number.isSafeInteger(id)&&id>0))]
 if(!ids.length)return []
 const boundary=universalMeetingSql.indexOf(" WHERE "+active+" AND "+qboSafe)
 if(boundary<0)throw Error("Universal meeting query boundary missing")
 const sql=universalMeetingSql.slice(0,boundary).replace("SELECT ","SELECT CASE WHEN "+approvedMeetingRegisterSql+" THEN 1 ELSE 0 END _register_eligible,")+" WHERE "+qboSafe+" AND q.id IN (SELECT value FROM json_each(?)) AND q.record_type='Meeting' AND q.qbo='Meeting' ORDER BY date_ct,time_ct,q.id"
 const matched=await rows(db,sql,JSON.stringify(ids))
 const allowed=new Set(ids),byId=new Map<number,Row>(),duplicates=new Set<number>(),eligible=new Set<number>()
 for(const row of matched){const id=Number(row.response_id);if(!allowed.has(id))continue;if(byId.has(id))duplicates.add(id);else {const {_register_eligible,...safe}=row;if(Number(_register_eligible)===1)eligible.add(id);byId.set(id,restrictMeetingRegisterNotes(projectUniversalMeetingRegister(safe),false))}}
 // Fail closed rather than silently manufacture missing meeting intelligence or duplicate rows.
 if(duplicates.size||ids.some(id=>!byId.has(id)))throw Error('Universal meeting evidence is incomplete')
 // Approval can change between the scoped read and canonical re-read. Omit revoked rows.
 return ids.filter(id=>eligible.has(id)).map(id=>byId.get(id)!)
}

/** Only the authenticated manager or verified owner may select a management scope.
 * The selected manager is never used as a session, write actor or permission grant. */
/** Control Centre aggregates for the SDR TL tabs (TL department or ATL cluster). Aggregates only:
 * no prospect contact details, recordings or call notes. SDR records are kept only for days the SDR
 * was in the viewer's dated scope and carry that day's ATL, so the page ATL filter can narrow them.
 * SAGI data starts 1 Dec 2026; SuperAGI reports cost_incurred in SuperAGI credits. */
type ControlCtx={from:string;to:string;today:string;priorFrom:string;priorTo:string;role:ManagementRole;rootId:number;dated:ReturnType<typeof datedMembership>;sdrs:number[];clients:number[]}
export const SAGI_DATA_FROM='2026-12-01'
export async function readControlCentre(env:Env,db:D1Database,c:ControlCtx){
 const sagiFrom=c.from<SAGI_DATA_FROM?SAGI_DATA_FROM:c.from,sagiTo=c.to,hasSagi=sagiTo>=SAGI_DATA_FROM
 const sdrJson=JSON.stringify(c.sdrs),clientJson=JSON.stringify(c.clients)
 const inScope=(sdr:number,day:string)=>!!c.dated.scopeOn(day,c.role,c.rootId)?.sdrs.includes(sdr)
 const atlOn=(sdr:number,day:string)=>c.dated.managerOn(sdr,'SDR_ATL','ATL',day)
 const safe=<T,>(p:Promise<T>,fallback:T)=>p.catch(()=>fallback)
 const owner="coalesce(e.historically_recorded_sdr_user_id,w.user_id,e.current_email_candidate_user_id)"
 // Meetings run to the end of the current week so "this week" includes upcoming ones.
 const weekEnd=new Date(Date.parse(c.today+'T00:00:00Z')+((7-new Date(c.today+'T00:00:00Z').getUTCDay())%7)*86400000).toISOString().slice(0,10)
 const [calls,lastCalls,hours,missed,unattributed,dispositions,fresh,allocRows,cfgRows,lastQbo,campaigns,meetings]=await Promise.all([
  hasSagi?safe(rows(db,"SELECT sdr_user_id s,call_date_local d,client_id c,count(*) k,sum(call_status='completed') cn,sum(call_status='completed' AND duration_seconds>=30) cv,sum(CASE WHEN call_status='completed' THEN coalesce(duration_seconds,0) ELSE 0 END) talk,round(sum(CASE WHEN direction='outbound' THEN coalesce(cost_incurred,0) ELSE 0 END),2) cost,sum(direction='outbound') outbound,min(started_at_utc) first FROM sagi_call_logs WHERE call_date_local BETWEEN ? AND ? AND sdr_user_id IN (SELECT value FROM json_each(?)) GROUP BY 1,2,3",sagiFrom,sagiTo,sdrJson),null):Promise.resolve([] as Row[]),
  safe(rows(db,"SELECT sdr_user_id s,max(call_date_local) d FROM sagi_call_logs WHERE call_date_local>=? AND call_date_local<=? AND sdr_user_id IN (SELECT value FROM json_each(?)) GROUP BY 1",SAGI_DATA_FROM,c.today,sdrJson),null),
  hasSagi?safe(rows(db,"SELECT call_hour_local h,CAST(strftime('%w',call_date_local) AS INTEGER) w,sdr_user_id s,count(*) k,sum(call_status='completed') cn FROM sagi_call_logs WHERE call_date_local BETWEEN ? AND ? AND direction='outbound' AND sdr_user_id IN (SELECT value FROM json_each(?)) GROUP BY 1,2,3",sagiFrom,sagiTo,sdrJson),null):Promise.resolve([] as Row[]),
  hasSagi?safe(rows(db,"SELECT client_id c,contact_number n,started_at_utc t FROM sagi_call_logs WHERE direction='inbound' AND coalesce(call_status,'')<>'completed' AND call_date_local BETWEEN ? AND ? AND client_id IN (SELECT value FROM json_each(?)) LIMIT 5000",sagiFrom,sagiTo,clientJson),null):Promise.resolve([] as Row[]),
  hasSagi?safe(rows(db,"SELECT coalesce(nullif(trim(sdr_name),''),'(blank)') name,count(*) k FROM sagi_call_logs WHERE sdr_user_id IS NULL AND call_date_local BETWEEN ? AND ? AND client_id IN (SELECT value FROM json_each(?)) GROUP BY 1 ORDER BY 2 DESC LIMIT 12",sagiFrom,sagiTo,clientJson),null):Promise.resolve([] as Row[]),
  hasSagi?safe(rows(db,"SELECT CASE lower(trim(coalesce(disposition,''))) WHEN '' THEN 'Unknown' WHEN 'no answer' THEN 'No answer' WHEN 'voicemail' THEN 'Voicemail' ELSE disposition END d,count(*) k FROM sagi_call_logs WHERE direction='outbound' AND call_date_local BETWEEN ? AND ? AND sdr_user_id IN (SELECT value FROM json_each(?)) GROUP BY 1 ORDER BY 2 DESC LIMIT 8",sagiFrom,sagiTo,sdrJson),null):Promise.resolve([] as Row[]),
  safe(rows(db,"SELECT max(last_success_at_utc) last_sync,max(last_attempt_at_utc) last_attempt,sum(status='success') ok,sum(status='running') running,sum(consecutive_failures>0) failing,count(*) workspaces FROM sagi_sync_state"),null),
  safe(rows(db,"SELECT id client_id,atl_id,target_calls,current_allocation,allocation_history FROM sdr_call_allocation WHERE id IN (SELECT value FROM json_each(?))",clientJson),null),
  safe(rows(db,"SELECT default_sdr_capacity,sdr_capacity FROM sdr_call_allocation WHERE id=0"),null),
  rows(db,"SELECT q.client_id,max(q.achievement_date) last FROM qbo_records q WHERE "+qboSafe+" AND "+organizationEligible+" AND q.achievement_date<=? AND q.client_id IN (SELECT value FROM json_each(?)) GROUP BY q.client_id",c.today,clientJson),
  safe(rows(db,"SELECT r.client_id,sum(r.record_type='TASK' AND r.status IN ('PENDING','IN_PROGRESS','BLOCKED')) pending,sum(r.record_type='TASK' AND r.status IN ('PENDING','IN_PROGRESS','BLOCKED') AND r.due_date<?) overdue,sum(r.record_type='CAMPAIGN' AND r.status='LIVE') live FROM campaign_records r JOIN campaign_records p ON p.record_id=r.campaign_id AND p.record_type='CAMPAIGN' WHERE p.status<>'ARCHIVED' AND coalesce(json_extract(p.payload_json,'$.simulation'),0)=0 AND r.client_id IN (SELECT value FROM json_each(?)) GROUP BY r.client_id",c.today,clientJson),null),
  rows(db,"SELECT "+dateCt+" day,q.client_id,"+owner+" sdr_user_id,"+outcome+" outcome,q.is_confirmed confirmed,q.booked_date booked,q.tl_rating tl_rating,a.pm_rating am_rating,a.scheduled_actions_json actions FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id LEFT JOIN v_canonical_qbo_evidence e ON e.response_id=q.id LEFT JOIN user_registry w ON w.slack_member_id=q.workflow_sdr_member_id WHERE "+qboSafe+" AND q.record_type='Meeting' AND q.qbo='Meeting' AND "+approved+" AND "+dateCt+" BETWEEN ? AND ?",c.priorFrom<c.from?c.priorFrom:c.from,weekEnd>c.to?weekEnd:c.to)
 ])
 // Callbacks: an outbound call to the same number within 24 hours. Two date-indexed reads; numbers never leave the server.
 const missedNumbers=[...new Set((missed??[]).map(r=>String(r.n??'')).filter(n=>n.length>0))]
 const callbacks=missedNumbers.length?await safe(rows(db,"SELECT contact_number n,started_at_utc t FROM sagi_call_logs WHERE direction='outbound' AND call_date_local BETWEEN ? AND ? AND contact_number IN (SELECT value FROM json_each(?))",sagiFrom,shift(sagiTo,1),JSON.stringify(missedNumbers)),null):[]
 const outboundBy=new Map<string,string[]>()
 for(const r of callbacks??[]){const n=String(r.n);const list=outboundBy.get(n)??[];list.push(String(r.t));outboundBy.set(n,list)}
 const missedByClient=new Map<number,{missed:number;calledBack:number}>()
 for(const r of missed??[]){const c=Number(r.c),t=String(r.t??''),end=new Date(Date.parse(t)+86400000).toISOString(),x=missedByClient.get(c)??{missed:0,calledBack:0};x.missed++;if(callbacks!==null&&(outboundBy.get(String(r.n??''))??[]).some(o=>o>t&&o<end))x.calledBack++;missedByClient.set(c,x)}
 const keepSdr=(sdr:number,day:string)=>Number.isSafeInteger(sdr)&&sdr>0&&inScope(sdr,day)
 const callRows=(calls??[]).filter(r=>typeof r.d==='string'&&keepSdr(Number(r.s),r.d)).map(r=>({sdr:Number(r.s),day:String(r.d),client:r.c==null?null:Number(r.c),atl:atlOn(Number(r.s),String(r.d)),calls:Number(r.k),connected:Number(r.cn),conversations:Number(r.cv),talk:Number(r.talk),cost:Number(r.cost),outbound:Number(r.outbound),first:typeof r.first==='string'?r.first:null}))
 // Planned calls per SDR and client per weekday, from the allocation as it stood that day.
 const days=hasSagi?daysBetween(sagiFrom,sagiTo).filter(d=>{const w=new Date(d+'T00:00:00Z').getUTCDay();return w!==0&&w!==6}):[]
 const planned:{sdr:number;client:number;day:string;calls:number;atl:number|null}[]=[]
 const todayPlan:{sdr:number;client:number;calls:number}[]=[]
 for(const a of allocRows??[]){
  let history:unknown[]=[];try{const h=JSON.parse(String(a.allocation_history??'[]'));if(Array.isArray(h))history=h}catch{history=[]}
  let current:Record<string,number>={};try{const x=JSON.parse(String(a.current_allocation??'{}'));if(x&&typeof x==='object')current=x}catch{current={}}
  const state={atlId:a.atl_id==null?null:Number(a.atl_id),target:a.target_calls==null?null:Number(a.target_calls),alloc:current}
  const client=Number(a.client_id)
  for(const day of days){const asOf=allocationAsOf(history as {at:string}[],state,dayEndUtc(day));for(const [sdr,n] of Object.entries(asOf?.alloc??{})){const id=Number(sdr);if(keepSdr(id,day)&&Number(n)>0)planned.push({sdr:id,client,day,calls:Number(n),atl:atlOn(id,day)})}}
  for(const [sdr,n] of Object.entries(current))if(Number(n)>0)todayPlan.push({sdr:Number(sdr),client,calls:Number(n)})
 }
 const cfg=cfgRows?.[0]
 let caps:Record<string,number>={};try{const x=JSON.parse(String(cfg?.sdr_capacity??'{}'));if(x&&typeof x==='object')caps=x}catch{caps={}}
 const meetingRows=meetings.flatMap(m=>{const day=String(m.day??''),sdr=Number(m.sdr_user_id);if(!validDate(day)||!keepSdr(sdr,day))return []
  let tasks:{task_status?:string}[]=[];try{const x=JSON.parse(String(m.actions??'[]'));if(Array.isArray(x))tasks=x.map(t=>t&&typeof t==='object'&&'data' in t?(t as {data:{task_status?:string}}).data:{})}catch{tasks=[]}
  const lead=typeof m.booked==='string'&&validDate(m.booked)?Math.round((Date.parse(day)-Date.parse(m.booked))/86400000):null
  return [{day,sdr,atl:atlOn(sdr,day),client:m.client_id==null?null:Number(m.client_id),outcome:String(m.outcome),confirmed:Number(m.confirmed)===1,lead:lead!==null&&lead>=0&&lead<=180?lead:null,tasksDone:tasks.filter(t=>t.task_status==='COMPLETED').length,tasksSkipped:tasks.filter(t=>t.task_status==='SKIPPED').length,tasksPlanned:tasks.filter(t=>t.task_status==='PLANNED').length,tlRating:typeof m.tl_rating==='number'?m.tl_rating:null,amRating:typeof m.am_rating==='number'?m.am_rating:null}]})
 const books=await opsRead(env,'/api/operations/sheets','sheets').catch(()=>null)
 const periodBooks=books?.filter(w=>{const d=String(w.processed_at??'').slice(0,10);return validDate(d)&&d>=c.from&&d<=c.to})??null
 const analysis=await readOrganizationClientAnalysis(db,c.from,c.to,null,null,c.today,periodBooks,'active').catch(()=>null)
 const coe=new Map((analysis?.rows??[]).map(r=>[Number(r.client_id),{workbooks:r.workbooks,prepared:r.prepared_rows}]))
 return {sagiFrom:SAGI_DATA_FROM,costUnit:'SuperAGI credits',callsAvailable:calls!==null,calls:callRows,
  lastCall:Object.fromEntries((lastCalls??[]).map(r=>[String(r.s),String(r.d)])),
  hours:(hours??[]).filter(r=>c.sdrs.includes(Number(r.s))).map(r=>({hour:Number(r.h),weekday:Number(r.w),sdr:Number(r.s),atl:atlOn(Number(r.s),sagiTo),calls:Number(r.k),connected:Number(r.cn)})),
  missedInbound:callbacks===null?[]:[...missedByClient.entries()].map(([client,x])=>({client,...x})),
  unattributed:(unattributed??[]).map(r=>({name:String(r.name),calls:Number(r.k)})),
  dispositions:(dispositions??[]).map(r=>({name:String(r.d),calls:Number(r.k)})),
  freshness:fresh?.[0]??null,
  planTargets:Object.fromEntries((allocRows??[]).map(a=>[String(a.client_id),a.target_calls==null?null:Number(a.target_calls)])),
  plansAvailable:allocRows!==null,planned,todayPlan,defaultCapacity:cfg?.default_sdr_capacity==null?null:Number(cfg.default_sdr_capacity),capacity:caps,
  clientTargets:Object.fromEntries((allocRows??[]).map(a=>[String(a.client_id),a.target_calls==null?null:Number(a.target_calls)])),
  lastQbo:Object.fromEntries(lastQbo.map(r=>[String(r.client_id),String(r.last)])),
  campaigns:Object.fromEntries((campaigns??[]).map(r=>[String(r.client_id),{pending:Number(r.pending),overdue:Number(r.overdue),live:Number(r.live)}])),
  coeAvailable:analysis!==null&&analysis.research_available!==false,coe:Object.fromEntries([...coe].map(([id,v])=>[String(id),v])),unmappedWorkbooks:analysis?.unattributed_workbooks??null,
  meetings:meetingRows}
}
async function managementProjection(request:Request,env:Env,db:D1Database,verifiedRole:string,from:string,to:string,today:string,base:Row){
 const params=new URL(request.url).searchParams
 if(to>today||[...params.keys()].some(k=>!['view','from','to','meetingFrom','meetingTo','preview','manager','ownerManage','control'].includes(k)||params.getAll(k).length!==1))return fail('Invalid management parameters',400)
 const mf=params.get('meetingFrom')||today,mt=params.get('meetingTo')||today
 if(!validDate(mf)||!validDate(mt)||mf>mt||Date.parse(mt)-Date.parse(mf)>365*86400000)return fail('Invalid meeting period',400)
 const preview=params.get('preview'),selected=params.get('manager'),ownerMode=params.get('ownerManage')
 if(ownerMode!==null&&(ownerMode!=='1'||preview!=='TL'))return fail('Invalid live owner management mode',400)
 const ownerManagement=ownerMode==='1'
 const controlRequested=params.get('control')
 if(controlRequested!==null&&controlRequested!=='1')return fail('Invalid control parameter',400)
 if(preview!==null&&preview!=='ATL'&&preview!=='TL'||preview===null&&selected!==null||selected!==null&&positiveId(selected)===null)return fail('Invalid preview selection',400)
 if(preview===null&&!['atl','tl'].includes(verifiedRole))return fail('Active SDR manager required',403)
 if(preview!==null&&!await currentLynxPreviewOwner(request,env))return fail('Verified Super Admin required for preview',403)
 const hash=await currentLynxInsightsSession(request,env)
 if(!hash)return fail('Verified LYNX login required',401)
 if(env.LYNX_OTP_RATE_LIMITER&&!(await env.LYNX_OTP_RATE_LIMITER.limit({key:'lynx-sdr-management:'+hash.slice(0,24)})).success)return fail('Too many requests',429)
 const directorySql="SELECT u.user_id,u.display_name,u.primary_role_code role,u.slack_member_id FROM user_registry u JOIN org_people p ON p.member_id=u.slack_member_id AND p.active=1 AND p.team='SDR' AND p.role=u.primary_role_code WHERE u.operational_active=1 AND u.operational_team='SDR' AND u.primary_role_code IN ('SDR','ATL','TL') ORDER BY lower(u.display_name),u.user_id"
 const priorTo=shift(from,-1),priorFrom=shift(priorTo,-Math.round((Date.parse(to)-Date.parse(from))/86400000))
 const windowFrom=[priorFrom,mf,today].sort()[0],windowTo=[to,mt,today].sort()[2]
 const [directory,lines,datedRoles,datedLines]=await Promise.all([rows(db,directorySql),rows(db,roleLinesSql),
  rows(db,datedRolesSql,...periodBinds(windowFrom,windowTo)),rows(db,datedLinesSql,...periodBinds(windowFrom,windowTo))])
 const people:Person[]=directory.map(r=>({user_id:Number(r.user_id),display_name:String(r.display_name),role:String(r.role)}))
 // Current team: authorization, rosters and edit controls. Dated team: which records count, on their own dates.
 const dated=datedMembership(toDatedRoles(datedRoles),toDatedLines(datedLines),['SDR'])
 const hierarchy:Line[]=lines.map(r=>({user_id:Number(r.user_id),manager_user_id:Number(r.manager_user_id),relation_scope:String(r.relation_scope)}))
 const role=(preview??verifiedRole.toUpperCase()) as ManagementRole
 const managers=preview===null?[]:people.filter(p=>p.role===role)
 let root:number|null,delegated=false
 if(preview!==null)root=selected===null?managers[0]?.user_id??null:positiveId(selected)
 else {
  const actor=await db.prepare("SELECT u.user_id,i.public_id,i.slack_member_id FROM lynx_otp_sessions s JOIN lynx_otp_identities i USING(public_id) JOIN user_registry u ON u.slack_member_id=i.slack_member_id JOIN org_people p ON p.member_id=i.slack_member_id WHERE s.token_hash=? AND s.revoked_ms IS NULL AND i.active=1 AND i.verified_at_utc IS NOT NULL AND p.active=1 AND p.role=? AND p.team='SDR' AND u.operational_active=1 AND u.primary_role_code=? AND u.operational_team='SDR' LIMIT 1").bind(hash,role,role).first<{user_id:number;public_id:string;slack_member_id:string}>()
  root=actor?.user_id??null
  if(actor&&role==='TL')delegated=!!await authorizeSdrtl(db,actor.public_id,actor.slack_member_id,!!await currentLynxPreviewOwner(request,env))
 }
 const scope=root===null?null:managementScope(people,hierarchy,role,root)
 if(!scope)return fail('Active verified manager not found',preview!==null?404:403)
 const rootId=root as number,ids=new Set(scope.ids),sdrIds=new Set(scope.sdrs),atlIds=new Set(scope.atls)
 const periodDays=[...new Set([...daysBetween(priorFrom,to),...daysBetween(mf,mt),today])].sort()
 const periodScope=dated.scopeForDays(periodDays,role,rootId)
 const periodSdrs=[...new Set([...scope.sdrs,...periodScope?.sdrs??[]])],periodAtls=[...new Set([...scope.atls,...periodScope?.atls??[]])]
 const periodPeople=dated.peopleForDays(periodDays)
 const former:Person[]=periodPeople.filter(p=>!people.some(x=>x.user_id===p.user_id)).map(p=>({user_id:p.user_id,display_name:p.display_name,role:p.role,former:true}))
 const everyone=[...people,...former]
 const memberIds=[...new Set([...directory.filter(p=>sdrIds.has(Number(p.user_id))).map(p=>String(p.slack_member_id)),...periodPeople.filter(p=>periodSdrs.includes(p.user_id)&&p.slack_member_id).map(p=>String(p.slack_member_id))])]
 const sharedMeetings=role==='ATL'
 const meetingAtlBySdr:Record<string,number>=sharedMeetings?Object.assign({},...people.filter(p=>p.role==='ATL').map(p=>managementScope(people,hierarchy,'ATL',p.user_id)?.sdrAtl??{})):scope.sdrAtl
 const query=roleQbosSql.replace(" ORDER BY coalesce(q.booked_date,q.achievement_date) DESC,q.id DESC LIMIT 4001","")
 const scopedQuery="SELECT * FROM ("+query+") WHERE sdr_user_id IN (SELECT value FROM json_each(?)) AND sdr_evidence IN ('RECORDED','CURRENT_DIRECTORY') ORDER BY coalesce(booked_date,achievement_date) DESC,response_id DESC LIMIT 4001"
 const byDate=<T extends Row>(list:T[])=>scopeRecordsByDate(list,dated,role,rootId,today)
 const getQbos=async(a:string,b:string)=>{const list=await rows(db,scopedQuery,a,b,a,b,a,b,JSON.stringify(periodSdrs));return list.length>4000?list:byDate(list)}
 const datedAtl=(r:Row)=>{const id=Number(r.sdr_user_id),day=recordDay(r)??today;return Number.isSafeInteger(id)?dated.managerOn(id,'SDR_ATL','ATL',day):null}
 const month=to.slice(0,7),controlRead=role==='TL'&&(preview!==null||delegated)
 // The department delegate's native control centre already includes all active accounts.
 // Only the sole verified TL may see unallocated accounts in this scoped grid.
 const departmentAccounts=controlRead&&people.filter(p=>p.role==='TL').length===1
 // Department members and clients that were deactivated, for reactivation from the People and Clients tabs.
 const rootMemberRaw=directory.find(p=>Number(p.user_id)===rootId)?.slack_member_id,rootMember=typeof rootMemberRaw==="string"&&rootMemberRaw?rootMemberRaw:null
 const departmentAtls="SELECT member_id FROM org_people WHERE team='SDR' AND role='ATL' AND manager_member_id=?"
 const departmentSdrs="SELECT member_id FROM org_people WHERE team='SDR' AND role='SDR' AND manager_member_id IN ("+departmentAtls+")"
 const [qbos,prior,meetingData,performanceMeetings,assignments,clients,targets,staffPlans,clientPlans,orgPeople,orgAccounts,inactivePeople,inactiveAccounts]=await Promise.all([
  getQbos(from,to),getQbos(priorFrom,priorTo),
  sharedMeetings?readStoryAtlMeetings(db,env,mf,mt):readStoryManagementMeetings(db,env,memberIds,mf,mt).then(m=>({...m,meetings:byDate(m.meetings)})),
  !sharedMeetings&&mf===from&&mt===to?Promise.resolve(null):readStoryManagementMeetings(db,env,memberIds,from,to).then(m=>({...m,meetings:byDate(m.meetings)})),
  rows(db,roleAssignmentsSql),rows(db,clientsSql),
  readStoryTargets(db,month,today),
  rows(db,'SELECT user_id,account_capacity,risk_level,review_due_date,plan_version'+(controlRead?',joining_date,manager_notes':'')+' FROM "SDRTL-Team-Management" WHERE active=1').catch(()=>null),
  rows(db,'SELECT client_id,priority,risk_level,outreach_mode,review_due_date,plan_version FROM "SDRTL-Client-Overview" WHERE active=1').catch(()=>null),
  controlRead?rows(db,"SELECT u.user_id,p.member_id,p.name,p.email,p.role,p.manager_member_id,p.updated_at FROM org_people p JOIN user_registry u ON u.slack_member_id=p.member_id AND u.operational_active=1 WHERE p.active=1 AND p.team='SDR' AND p.role=u.primary_role_code AND p.role IN ('SDR','ATL','TL')").catch(()=>null):Promise.resolve(null),
  controlRead?rows(db,"SELECT c.client_id,c.account_key,m.sdr_member_id,m.atl_member_id,m.updated_at,EXISTS(SELECT 1 FROM v_client_team_assignment_rows x WHERE x.client_id=c.client_id AND x.responsibility IN ('ATL','SDR') AND x.effective_to_utc IS NULL AND x.evidence_status='CONFLICT_REVIEW') canonical_conflict FROM client_registry c JOIN account_team_mapping m ON m.account=c.account_key AND m.active=1 WHERE "+active).catch(()=>null):Promise.resolve(null),
  controlRead&&rootMember?rows(db,"SELECT u.user_id,p.member_id,p.name,p.email,p.role,p.manager_member_id,p.updated_at FROM org_people p LEFT JOIN user_registry u ON u.slack_member_id=p.member_id WHERE p.active=0 AND p.team='SDR' AND ((p.role='ATL' AND p.manager_member_id=?) OR (p.role='SDR' AND p.manager_member_id IN ("+departmentAtls+"))) ORDER BY p.name LIMIT 300",rootMember,rootMember).catch(()=>null):Promise.resolve(null),
  controlRead&&rootMember?rows(db,"SELECT c.client_id,m.account account_key,m.sdr_member_id,m.atl_member_id,m.updated_at FROM account_team_mapping m LEFT JOIN client_registry c ON c.account_key=m.account WHERE m.active=0 AND (m.atl_member_id IN ("+departmentAtls+") OR m.sdr_member_id IN ("+departmentSdrs+")) ORDER BY m.account LIMIT 300",rootMember,rootMember).catch(()=>null):Promise.resolve(null)
 ])
 if(qbos.length>4000||prior.length>4000)return fail('Management evidence exceeds coverage limit; narrow the period',422)
 const unique=(list:Row[])=>[...new Map(list.map(q=>[String(q.response_id),q])).values()]
 const current=unique(qbos),previous=unique(prior)
 const scopedAssignments=assignments.filter(a=>(a.responsibility==='ATL'&&atlIds.has(Number(a.user_id)))||(a.responsibility==='SDR'&&sdrIds.has(Number(a.user_id))))
 const assignedIds=new Set(scopedAssignments.map(a=>Number(a.client_id)))
 const clientIds=new Set([...assignedIds,...current.map(r=>Number(r.client_id)),...previous.map(r=>Number(r.client_id)),...(sharedMeetings?performanceMeetings?.meetings??[]:meetingData.meetings).map(r=>Number(r.client_id))].filter(id=>Number.isSafeInteger(id)&&id>0))
 if(departmentAccounts)for(const client of clients)clientIds.add(Number(client.client_id))
 const visibleActiveIds=new Set(clients.filter(c=>clientIds.has(Number(c.client_id))).map(c=>Number(c.client_id)))
 const editableClientIds=departmentAccounts?visibleActiveIds:assignedIds
 const targetBody=targets.body as Row
 const targetRows=targets.status===200&&Array.isArray(targetBody.clients)?(targetBody.clients as Row[]).filter(r=>(controlRead?editableClientIds:assignedIds).has(Number(r.client_id))).map(r=>({client_id:r.client_id,target_qbos:r.target_qbos,actual:r.actual,version:r.version})):null
 const planStaff=staffPlans?.filter(r=>ids.has(Number(r.user_id)))??null
 const planClients=clientPlans?.filter(r=>(controlRead?editableClientIds:assignedIds).has(Number(r.client_id)))??null
 const controls=controlRead?{people:orgPeople?.filter(r=>ids.has(Number(r.user_id)))??null,accounts:orgAccounts?.filter(r=>editableClientIds.has(Number(r.client_id)))??null,inactive_people:inactivePeople,inactive_accounts:inactiveAccounts}:null
 const actualMeetings=performanceMeetings??meetingData
 // Separate execution directory/clients; never widen cluster analytics or QBO production.
 const scopedRows:Row[]=sharedMeetings?meetingData.meetings.map(r=>{const atlId=datedAtl(r)??meetingAtlBySdr[String(r.sdr_user_id)]??r.atl_user_id;return {...r,atl_user_id:atlId??null,atl:everyone.find(p=>p.user_id===Number(atlId)&&p.role==='ATL')?.display_name??r.atl}}):meetingData.meetings
 const meetingRegister=await readAuthorizedMeetingRegister(db,scopedRows)
 const intelligenceById=new Map(meetingRegister.map(r=>[String(r.response_id),r]))
 const sharedRows:Row[]=scopedRows.filter(r=>intelligenceById.has(String(r.id))).map(r=>{const canonical=intelligenceById.get(String(r.id));if(!canonical)throw Error('Missing authorized meeting');return {...canonical,id:String(r.id),sdr_user_id:r.sdr_user_id??null,atl_user_id:r.atl_user_id??null,sdr:r.sdr??null,atl:r.atl??null,client:canonical.client_name??r.client,meeting_date:canonical.date_ct??r.meeting_date,meeting_time:canonical.time_ct??r.meeting_time}})
 const responseIds=new Set([...ids,...periodSdrs,...periodAtls])
 const meetingPeople=sharedMeetings?everyone.filter(p=>p.role==='ATL'||p.role==='SDR'):everyone.filter(p=>responseIds.has(p.user_id))
 const meetingClients=sharedMeetings?[...new Map(sharedRows.filter(r=>Number.isSafeInteger(Number(r.client_id))&&Number(r.client_id)>0).map(r=>[Number(r.client_id),{client_id:Number(r.client_id),client_name:String(r.client??'Unresolved client')}])).values()].sort((a,b)=>a.client_name.localeCompare(b.client_name)):clients.filter(c=>clientIds.has(Number(c.client_id)))
 const metricMeetings=actualMeetings.meetings.map(r=>({id:r.id,sdr_user_id:r.sdr_user_id,atl_user_id:r.atl_user_id??datedAtl(r),client_id:r.client_id,approval:r.approval,outcome:r.outcome,meeting_date:r.meeting_date,overdue:r.overdue,followup_exhausted:r.followup_exhausted}))
 const control=controlRequested==='1'?await readControlCentre(env,db,{from,to,today,priorFrom,priorTo,role:role as ManagementRole,rootId,dated,sdrs:periodSdrs,clients:[...visibleActiveIds]}):undefined
 return reply({...base,...(control?{control}:{}),role,preview:preview!==null,owner_management:ownerManagement,root:people.find(p=>p.user_id===rootId),managers,people:everyone.filter(p=>responseIds.has(p.user_id)),scope:{...scope,atls:periodAtls,sdrs:periodSdrs,ids:[...responseIds],sdrAtl:{...periodScope?.sdrAtl,...scope.sdrAtl}},assignments:scopedAssignments,clients:clients.filter(c=>clientIds.has(Number(c.client_id))),qbos:current,prior:previous,prior_from:priorFrom,prior_to:priorTo,meetingFrom:mf,meetingTo:mt,...meetingData,meetings:sharedRows,meeting_people:meetingPeople,meeting_clients:meetingClients,meeting_sdr_atl:{...periodScope?.sdrAtl,...meetingAtlBySdr},performance_meetings:metricMeetings,performance_meeting_truncated:actualMeetings.meeting_truncated,target_month:month,targets:targetRows,staff_plans:planStaff,client_plans:planClients,controls})
}

/** Allocation workload performance reuses the canonical Story evidence projection. */
export async function readAllocationPerformanceEvidence(db:D1Database,env:OtpEnv,sdrIds:number[],memberIds:string[],from:string,to:string){
 if(!sdrIds.length)return {qbos:[] as Row[],meetings:[] as Row[]}
 const query=roleQbosSql.replace(" ORDER BY coalesce(q.booked_date,q.achievement_date) DESC,q.id DESC LIMIT 4001","")
 const scoped="SELECT * FROM ("+query+") WHERE sdr_user_id IN (SELECT value FROM json_each(?)) AND sdr_evidence IN ('RECORDED','CURRENT_DIRECTORY') ORDER BY coalesce(booked_date,achievement_date) DESC,response_id DESC LIMIT 4001"
 const [qbos,meetings]=await Promise.all([rows(db,scoped,from,to,from,to,from,to,JSON.stringify(sdrIds)),readStoryManagementMeetings(db,env,memberIds,from,to)])
 if(qbos.length>4000||meetings.meeting_truncated)throw Error('Allocation performance coverage exceeded. Narrow the date range.')
 return {qbos:[...new Map(qbos.map(q=>[String(q.response_id),q])).values()],meetings:[...new Map(meetings.meetings.map(m=>[String(m.id),m])).values()]}
}
