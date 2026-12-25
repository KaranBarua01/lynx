import {currentLynxOrgRole,currentLynxInsightsSession,currentLynxPreviewOwner,currentLynxCampaignSuperAdmin,type OtpEnv} from '../lynx-otp/gateway.ts'
import type {ManagementRole} from '../../features/prototype/story-sdr-management-model.ts'
import {actorSql} from './call-allocation-api.ts'
import {datedRolesSql,datedLinesSql,periodBinds} from './dated-membership-sql.ts'
import {datedMembership,toDatedRoles,toDatedLines} from '../../features/prototype/dated-membership.ts'
import {ctToday,qboSafe,qboOwnerSql,qboOwnerJoins} from './prototype.ts'
import {meetingOutcomeSql,needsReschedulingSql} from './meeting-outcome-sql.ts'
import {dayRange} from '../../features/prototype/call-insights-model.ts'
import {BILLABLE_SCHEMA,FIRST_BILLABLE_MONTH,MEETING_SHOW_MONTH,classify,dedupe,monthWindow,summarize,toRecord,toWaiting,validMonth,billingDate,datedClientOwner,type CandidateRow,type ClientAssignment,type Contact,type WaitingKind} from '../../features/prototype/billable-qbos-model.ts'

export const BILLABLE_QBOS_PATH='/api/lynx-billable-qbos'
type Row=Record<string,unknown>
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
const fail=(error:string,status=400)=>reply({ok:false,error},status)
const validId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0

const meetingDay="substr(coalesce(nullif(q.meeting_datetime_ct,''),q.actual_date),1,10)"
const current="NOT EXISTS(SELECT 1 FROM qbo_admin_archives ar WHERE ar.record_id=q.id AND ar.restored_at IS NULL)"
/** NDA/RFQ achieved in the month, and Meetings billing in the month whatever their outcome
 * (so meetings still waiting for something can be listed). Explicit columns only: prospect
 * email and phone come from `contactSql`, by role; notes and recordings are never read. */
export const candidateSql=(basis:'meeting'|'achievement'=MEETING_SHOW_MONTH)=>"SELECT x.*,su.display_name sdr_name FROM (SELECT CAST(q.id AS TEXT) id,q.qbo type,q.client_id,"+
 "coalesce(nullif(trim(c.display_name),''),q.account,'Unresolved client') client_name,coalesce(q.company_name,'') company,q.achievement_date,"+
 "CASE WHEN q.qbo='Meeting' THEN "+meetingDay+" END meeting_date,CASE WHEN q.qbo='Meeting' THEN "+meetingOutcomeSql+" END outcome,"+
 "CASE WHEN q.qbo='Meeting' THEN "+needsReschedulingSql+" ELSE 0 END client_absent,"+
 // A Meeting edited into an NDA/RFQ keeps its Meeting journey row (qbo_activity takes Meetings only).
 "CASE WHEN q.qbo<>'Meeting' AND (a.response_id IS NOT NULL OR EXISTS(SELECT 1 FROM qbo_admin_field_overrides o WHERE o.record_id=q.id AND o.field_name='qbo' AND o.active=1)) THEN 1 ELSE 0 END converted,"+
 "q.is_approved,lower(trim(coalesce(q.approved,''))) approved_raw,coalesce(q.prospect_name,'') prospect,coalesce(q.job_title,'') job_title,q.booked_date,"+
 "CASE WHEN q.qbo='Meeting' THEN substr(q.meeting_datetime_ct,12,5) END meeting_time,q.source channel,coalesce(nullif(trim(q.atl),''),'') atl_name,"+qboOwnerSql+" sdr_user_id FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id LEFT JOIN client_registry c ON c.client_id=q.client_id"+qboOwnerJoins+
 " WHERE "+qboSafe+" AND "+current+" AND ((q.qbo IN ('NDA','RFQ') AND q.achievement_date BETWEEN ? AND ?) OR (q.qbo='Meeting' AND "+(basis==='meeting'?meetingDay:'q.achievement_date')+" BETWEEN ? AND ?))) x "+
 "LEFT JOIN user_registry su ON su.user_id=x.sdr_user_id ORDER BY x.id"
/** Prospect email and phone for given QBO IDs; requested only for roles allowed to see them. */
export const contactSql="SELECT CAST(q.id AS TEXT) id,q.prospect_email email,q.phone_number phone FROM qbo_records q WHERE q.id IN (SELECT value FROM json_each(?))"
const viewerNameSql="SELECT i.display_name FROM lynx_otp_sessions s JOIN lynx_otp_identities i USING(public_id) WHERE s.token_hash=?"
export const coeActorSql="SELECT u.user_id FROM lynx_otp_sessions s JOIN lynx_otp_identities i USING(public_id) JOIN user_registry u ON u.slack_member_id=i.slack_member_id JOIN org_people p ON p.member_id=i.slack_member_id "+
 "WHERE s.token_hash=? AND s.revoked_ms IS NULL AND i.active=1 AND i.verified_at_utc IS NOT NULL AND p.active=1 AND p.role=? AND p.team='COE' AND u.operational_active=1 AND u.primary_role_code=? AND u.operational_team='COE'"
/** Every COE or ATL client assignment ever recorded, current or ended. Scoping uses the one in
 * effect on each record's billing day; today's client or employee status never removes history. */
const assignmentHistorySql=(responsibility:'COE'|'ATL')=>"SELECT client_id,user_id,effective_from_utc,effective_to_utc,evidence_status FROM v_client_team_assignment_rows WHERE responsibility='"+responsibility+"'"
export const coeAssignmentHistorySql=assignmentHistorySql('COE')
export const atlAssignmentHistorySql=assignmentHistorySql('ATL')
// A missing COE evidence status never scopes (unchanged COE rule); for ATL rows only CONFLICT_REVIEW
// is excluded, as before.
const toAssignments=(rows:Row[],missingEvidence:string|null):ClientAssignment[]=>rows.map(a=>({clientId:Number(a.client_id),userId:Number(a.user_id),
 from:typeof a.effective_from_utc==='string'?a.effective_from_utc:null,to:typeof a.effective_to_utc==='string'?a.effective_to_utc:null,
 evidence:typeof a.evidence_status==='string'&&a.evidence_status?a.evidence_status:missingEvidence}))
const nameSql="SELECT display_name FROM user_registry WHERE user_id=?"

type Viewer={kind:'sdr'|'atl'|'tl'|'coe'|'coe_lead';role:string}
const viewers:Record<string,Viewer>={sdr:{kind:'sdr',role:'SDR'},atl:{kind:'atl',role:'ATL'},tl:{kind:'tl',role:'TL'},coe:{kind:'coe',role:'COE'},coe_atl:{kind:'coe_lead',role:'COE_ATL'},coe_tl:{kind:'coe_lead',role:'COE_TL'}}
const scopeLabel={sdr:'Your billable QBOs',atl:'Your cluster',tl:'Your department',coe:'Your assigned clients',coe_lead:'All COE-assigned clients'} as const

async function rateLimit(env:Pick<OtpEnv,'LYNX_ALLOCATION_RATE_LIMITER'|'LYNX_OTP_RATE_LIMITER'>,hash:string):Promise<Response|null>{
 const limiter=env.LYNX_ALLOCATION_RATE_LIMITER??env.LYNX_OTP_RATE_LIMITER
 if(!limiter)return fail('Billable QBO rate protection unavailable',503)
 if((await limiter.limit({key:'lynx-billable-qbos:'+hash.slice(0,24)})).success)return null
 return reply({ok:false,error:'Request limit reached. Retry after one minute.',retryAfterSeconds:60},429)
}
/** Stage and reason only; never names, companies or record values. */
function logFailure(stage:string,e:unknown){console.error(JSON.stringify({event:'LYNX_BILLABLE_QBOS_FAILURE',stage,reason:String((e as Error)?.message??e).slice(0,160)}))}

export async function handleBillableQbos(request:Request,env:OtpEnv):Promise<Response>{
 const url=new URL(request.url),params=url.searchParams
 if(url.pathname!==BILLABLE_QBOS_PATH)return fail('Not found',404)
 if(request.headers.get('Sec-Fetch-Site')==='cross-site')return fail('Cross-site request denied',403)
 if(request.method!=='GET')return fail('Method not allowed',405)
 if([...params.keys()].some(k=>!['month','preview','manager'].includes(k)||params.getAll(k).length!==1))return fail('Unexpected billable QBO query')
 let stage='auth'
 try{
  const [role,hash]=await Promise.all([currentLynxOrgRole(request,env),currentLynxInsightsSession(request,env)])
  if(!hash||!role)return fail('Verified LYNX login required',401)
  const preview=params.get('preview'),managerParam=params.get('manager')
  let viewer=viewers[role]
  if(preview!==null){
   // ATL and TL previews name the manager to view as and are owner-only. The COE preview covers every
   // COE-assigned client, takes no manager, and is open to either approved Super Admin (Karan, 23 Dec, decision 9).
   if(preview==='COE'){
    if(managerParam!==null||!await currentLynxCampaignSuperAdmin(request,env))return fail('Verified Super Admin preview required',403)
   }else if(preview!=='ATL'&&preview!=='TL'||!managerParam||!validId(Number(managerParam))||!await currentLynxPreviewOwner(request,env))return fail('Verified owner preview required',403)
   viewer=preview==='COE'?viewers.coe_tl:viewers[preview.toLowerCase()]
  }else if(managerParam!==null||!viewer)return fail('Verified SDR, SDR ATL, SDR TL or COE role required for this view',403)
  if(!env.injcoedb)return fail('QBO data unavailable',503)
  const db=env.injcoedb,today=ctToday(),month=params.get('month')??today.slice(0,7)
  if(!validMonth(month)||month<FIRST_BILLABLE_MONTH||month>today.slice(0,7))return fail('Choose a month from '+FIRST_BILLABLE_MONTH+' up to this month')
  const limited=await rateLimit(env,hash);if(limited)return limited
  const {from,to}=monthWindow(month),coe=viewer.kind==='coe'||viewer.kind==='coe_lead'
  stage='actor'
  const coePreview=preview==='COE'
  const actor=coePreview?{success:true,results:[{user_id:0}] as Row[]}:await (preview?db.prepare('SELECT ? user_id').bind(Number(managerParam)):db.prepare(coe?coeActorSql:actorSql).bind(hash,viewer.role,viewer.role)).all<Row>()
  if(!actor.success||actor.results.length!==1||!coePreview&&!validId(actor.results[0].user_id))return fail('Verified employee required',403)
  const root=actor.results[0].user_id as number
  stage='records'
  const candidates=await db.prepare(candidateSql()).bind(from,to,from,to).all<CandidateRow>()
  if(!candidates.success)return fail('QBO data unavailable',503)
  const rows=dedupe(candidates.results.map(r=>({...r,client_id:r.client_id===null?null:Number(r.client_id),sdr_user_id:r.sdr_user_id===null?null:Number(r.sdr_user_id),client_absent:Number(r.client_absent),converted:Number(r.converted),is_approved:r.is_approved===null?null:Number(r.is_approved)})))
  stage='scope'
  let inScope:(r:CandidateRow)=>boolean
  if(viewer.kind==='sdr')inScope=r=>r.sdr_user_id===root
  else if(coe){
   // The viewer was verified as an active COE employee (or approved Super Admin) above.
   // Records follow the COE assignment in effect on their billing day; records without
   // a client ID stay outside COE scope (no backfill, Karan 26 Dec 2026).
   const history=await db.prepare(coeAssignmentHistorySql).all<Row>()
   if(!history.success)return fail('COE client scope unavailable',503)
   const assignments=toAssignments(history.results,null)
   inScope=r=>{
    if(r.client_id===null)return false
    const owner=datedClientOwner(assignments,r.client_id,billingDate(r)??from)
    return owner!==null&&(viewer.kind==='coe'?owner===root:true)
   }
  }else{
   const days=dayRange(from,to<today?to:today),binds=periodBinds(from,days.at(-1)!)
   const [people,lines,clientAtls]=await db.batch([db.prepare(datedRolesSql).bind(...binds),db.prepare(datedLinesSql).bind(...binds),db.prepare(atlAssignmentHistorySql)])
   if(![people,lines,clientAtls].every(r=>r.success))return fail('Management scope unavailable',503)
   const membership=datedMembership(toDatedRoles(people.results as Row[]),toDatedLines(lines.results as Row[]),['SDR']),role=viewer.role as ManagementRole
   if(!days.some(d=>membership.scopeOn(d,role,root)))return fail('Verified SDR management scope unavailable',403)
   const atlRows=toAssignments(clientAtls.results as Row[],'UNRECORDED')
   // Each record is scoped by the team on its own billing day; an unattributed record follows the
   // client's single ATL on that same day, so a later deactivation or handover never hides it.
   inScope=r=>{
    const day=billingDate(r)??from,s=membership.scopeOn(day>days.at(-1)!?days.at(-1)!:day<from?from:day,role,root)
    if(!s)return false
    if(r.sdr_user_id!==null)return s.sdrs.includes(r.sdr_user_id)
    const atl=r.client_id===null?null:datedClientOwner(atlRows,r.client_id,day)
    return atl!==null&&s.atls.includes(atl)
   }
  }
  const scoped=rows.filter(inScope),billable=scoped.filter(r=>classify(r,today)==='billable')
  stage='details'
  const waitingRows=scoped.map(r=>[r,classify(r,today)] as const).filter((x):x is readonly [CandidateRow,WaitingKind]=>x[1]!==null&&x[1]!=='billable')
  // Email and phone: the SDR's own QBOs, and their ATL and TL; never COE.
  const contacts=new Map<string,Contact>()
  if(!coe&&billable.length+waitingRows.length){
   const r=await db.prepare(contactSql).bind(JSON.stringify([...billable.map(x=>Number(x.id)),...waitingRows.map(([x])=>Number(x.id))])).all<Row>()
   if(r.success)for(const c of r.results)contacts.set(String(c.id),{email:typeof c.email==='string'&&c.email.trim()?c.email.trim():null,phone:typeof c.phone==='string'&&c.phone.trim()?c.phone.trim():null})
  }
  const records=billable.map(r=>toRecord(r,undefined,contacts.get(r.id))).sort((a,b)=>b.billableDate.localeCompare(a.billableDate)||a.client.localeCompare(b.client)||a.id.localeCompare(b.id))
  const waiting=waitingRows.map(([r,kind])=>toWaiting(r,kind,contacts.get(r.id))).sort((a,b)=>a.meetingDate.localeCompare(b.meetingDate)||a.id.localeCompare(b.id))
  const waitingBy=Object.fromEntries((['held','upcoming','approval','rescheduled'] as const).map(k=>[k,waiting.filter(w=>w.kind===k).length]))
  const name=await db.prepare(coePreview?viewerNameSql:nameSql).bind(coePreview?hash:root).first<Row>()
  return reply({ok:true,schema:BILLABLE_SCHEMA,role:coePreview?'COE':viewer.role,preview:preview!==null,root:{id:root,name:typeof name?.display_name==='string'?name.display_name:null},
   month,from,to,today,partialMonth:to>=today,basis:MEETING_SHOW_MONTH,scope:scopeLabel[viewer.kind],
   contactsShown:!coe,awaiting:waiting.length,waitingBy,waiting,records,...summarize(records)})
 }catch(e){logFailure(stage,e);return fail('QBO data unavailable. Nothing was inferred.',503)}
}
