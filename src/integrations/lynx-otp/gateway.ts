/**
 * LYNX Slack DM OTP (feature gated). Server-owned employee identity,
 * single-use code, sliding 48-hour idle session (14-day absolute limit) and revocable D1 token.
 *
 * This module only establishes WHO the person is. It deliberately does not
 * grant access to the existing CHUCK Insights/Admin/SAGI private endpoints.
 * Those APIs must separately enforce role AND row-level authorization.
 */
import {getAdminControlSnapshot,getAdminControlAudit} from './admin-control-read.ts'
import {authorizeSdrtl,readSdrtlHistory} from './sdrtl-management.ts'
import {saveStoryTarget} from '../operations/story-targets.ts'
import {readStorySdrRegister,readStorySdrClusterMeetings,readStorySdrMeeting,submitStorySdrReschedule,submitStorySdrFollowup} from '../operations/story-sdr-workbench.ts'
import {readSdrtlDashboardV2,saveSdrtlCellV2,readSdrtlPreferencesV2,saveSdrtlPreferencesV2} from './sdrtl-v2.ts'
import {handleSdrtlQbo,SDRTL_QBO_SUFFIXES} from './sdrtl-qbo-delegated.ts'
import {handleAtlQbo,ATL_QBO_PATH,ATL_QBO_SUFFIXES} from './atl-qbo-delegated.ts'
import {atlOwnsQbo} from './atl-qbo-scope.ts'
import {readChampionshipContext} from './championship-context.ts'
import {readChampionshipDashboardFromChuck} from './championship-dashboard.ts'
import {readPerformanceFromChuck} from './championship-performance.ts'
import {readClient360FromChuck} from './championship-client360.ts'
import {readOpsFromChuck,writeOpsToChuck} from './championship-ops-control.ts'
import {readRaceControlFromChuck,writeRaceControlToChuck} from './championship-race-control.ts'
import {listQboForAdmin,getQboForAdmin,previewQboForAdmin,previewArchiveQboForAdmin,verifiedQboSchema} from './qbo-record-read.ts'
import {applyQboEdit,archiveQbo,restoreQbo,listArchivedQbo,qboAdminWriteReady} from './qbo-record-write.ts'
import {previewAdminChange} from './admin-control-plan.ts'
import {issueQboIntent,readQboIntent} from './qbo-intent.ts'
import {loadQboEditOptions} from './qbo-field-options.ts'
import {issueFullAdminIntent,readFullAdminIntent,type FullInput} from './admin-full-intent.ts'
import {SUPER_ADMIN_OWNER_SLACK_ID,SUPER_ADMIN_SECOND_SLACK_ID} from './superadmin-policy.ts'
import {listPmMeetings,listPmAtlOptions,getPmMeeting,submitPmAction,updatePmInviteAccepted,listPmAssignmentOptions,submitPmAssignment,isPmReassignmentActor} from './pm-workspace.ts'
export {SUPER_ADMIN_OWNER_SLACK_ID,APPROVED_SUPER_ADMIN_SLACK_IDS} from './superadmin-policy.ts'
export type OtpEnv={
 LYNX_SLACK_OTP_ENABLED?:string
 LYNX_CHAMPIONSHIP_IDENTITY_ENABLED?:string
 LYNX_CHAMPIONSHIP_DASHBOARD_ENABLED?:string
 LYNX_CHAMPIONSHIP_PERFORMANCE_ENABLED?:string
 LYNX_CHAMPIONSHIP_CLIENT360_ENABLED?:string
 LYNX_CHAMPIONSHIP_OPS_ENABLED?:string
 LYNX_CHAMPIONSHIP_OPS_WRITES_ENABLED?:string
 LYNX_CHAMPIONSHIP_RACE_CONTROL_ENABLED?:string
 LYNX_CHAMPIONSHIP_CHALLENGE_WRITES_ENABLED?:string
 CHUCK_DATA_ENGINE?:Fetcher
 CHUCK_INSIGHTS_INTERNAL_TOKEN?:string
 LYNX_QBO_ADMIN_WRITES_ENABLED?:string
 LYNX_SDRTL_QBO_WRITES_ENABLED?:string
 LYNX_ATL_QBO_WRITES_ENABLED?:string
 LYNX_SDRTL_ORG_WRITES_ENABLED?:string
 LYNX_SDRTL_ONBOARD_SDR_ENABLED?:string
 LYNX_SDRTL_PLAN_WRITES_ENABLED?:string
 CHUCK_CANONICAL_OPS_READS_ENABLED?:string
 LYNX_ADMIN_FULL_WRITES_ENABLED?:string
 LYNX_PM_WORKSPACE_ENABLED?:string
 LYNX_PM_WORKSPACE_WRITES_ENABLED?:string
 LYNX_PM_TEST_CHANNEL_ID?:string
 LYNX_ADMIN_BRIDGE_TOKEN?:string
 LYNX_OTP_HASH_SECRET?:string
 LYNX_OTP_DISPATCH_TOKEN?:string
 CHUCK_OTP_DELIVERY?:Fetcher
 LYNX_OTP_RATE_LIMITER?:{limit(input:{key:string}):Promise<{success:boolean}>}
 LYNX_ALLOCATION_RATE_LIMITER?:{limit(input:{key:string}):Promise<{success:boolean}>}
 injcoedb?:D1Database
}
type Identity={public_id:string;slack_member_id:string;display_name:string;role:'sdr'|'atl'|'tl'|'coe'|'coe_atl'|'coe_tl'|'apm'|'pm'|'management';active:number}
type SessionRow=Identity&{
 token_hash:string;created_ms:number;idle_expires_ms:number
 absolute_expires_ms:number;last_active_ms:number;revoked_ms:number|null
}
const encoder=new TextEncoder()
// Owner-only administrative overlay. Never an operational HR role.
// Legacy OTP row.role is limited to SDR/ATL/TL/management. Until a
// separately accepted role-schema migration, verified organizational
// COE/APM/PM employees use management as a STORAGE COMPATIBILITY marker.
// Their effective role always comes from an ACTIVE CHUCK org_people row;
// they NEVER inherit the external management viewer's company-wide grant.
// Every active CHUCK employee uses the organizational role. The legacy OTP
// role is only a storage format; it cannot override or upgrade CHUCK.
const effectiveRoleSql="CASE WHEN p.active=1 AND p.role IN "+
 "('SDR','ATL','TL','COE','COE_ATL','COE_TL','APM','PM') "+
 "THEN lower(p.role) ELSE i.role END"
const internalOrgLoginRoles=new Set(['coe','coe_atl','coe_tl','apm','pm'])
const COOKIE='__Host-lynx-otp'
export const OTP_TTL_MS=5*60*1000
export const OTP_IDLE_MS=48*60*60*1000
export const OTP_ABSOLUTE_MS=14*24*60*60*1000
const MAX_SEND_PER_HOUR=5
const RESEND_COOLDOWN_MS=60*1000
const CODE_ATTEMPTS=5
const noCache={
 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
 'Referrer-Policy':'no-referrer','Vary':'Cookie'
}
const reply=(payload:unknown,status=200,headers:Record<string,string>={})=>
 Response.json(payload,{status,headers:{...noCache,...headers}})
const hex=(a:Uint8Array)=>Array.from(a,b=>b.toString(16).padStart(2,'0')).join('')
const base64url=(a:Uint8Array)=>btoa(String.fromCharCode(...a))
 .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const rand=(count:number)=>base64url(crypto.getRandomValues(new Uint8Array(count)))
function randomEightDigits():string{
 // Unbiased secure rejection sampling, including zero-prefixed numbers.
 const limit=Math.floor(4294967296/100000000)*100000000
 let value=0
 do{value=crypto.getRandomValues(new Uint32Array(1))[0]}while(value>=limit)
 return String(value%100000000).padStart(8,'0')
}
async function key(secret:string){
 return crypto.subtle.importKey('raw',encoder.encode(secret),
  {name:'HMAC',hash:'SHA-256'},false,['sign'])
}
async function codeMac(secret:string,id:string,employee:string,otp:string){
 const k=await key(secret)
 return hex(new Uint8Array(await crypto.subtle.sign('HMAC',k,
  encoder.encode(id+':'+employee+':'+otp))))
}
async function sessionHash(token:string){
 return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(token))))
}
function constantEqual(a:string,b:string){
 if(!/^[0-9a-f]{64}$/.test(a)||!/^[0-9a-f]{64}$/.test(b))return false
 let diff=0
 for(let i=0;i<64;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i)
 return diff===0
}
function secureOrigin(request:Request){
 const url=new URL(request.url)
 const origin=request.headers.get('Origin')
 const fetchSite=request.headers.get('Sec-Fetch-Site')
 return url.protocol==='https:'&&origin===url.origin&&
  fetchSite!=='cross-site'&&fetchSite!=='same-site'
}
async function body(request:Request,keys:string[]){
 if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
  throw Error('Bad media type')
 const length=Number(request.headers.get('Content-Length')||0)
 if(length>512)throw Error('Too large')
 const raw=await request.text()
 if(raw.length>512)throw Error('Too large')
 const value:unknown=JSON.parse(raw)
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid JSON')
 const object=value as Record<string,unknown>
 if(Object.keys(object).length!==keys.length||keys.some(k=>!(k in object))||
   Object.keys(object).some(k=>!keys.includes(k)))throw Error('Invalid shape')
 return object
}
function configReady(env:OtpEnv){
 return Boolean(env.injcoedb?.prepare&&env.CHUCK_OTP_DELIVERY?.fetch&&
  env.LYNX_OTP_RATE_LIMITER?.limit&&
  typeof env.LYNX_OTP_HASH_SECRET==='string'&&env.LYNX_OTP_HASH_SECRET.length>=32&&
  typeof env.LYNX_OTP_DISPATCH_TOKEN==='string'&&env.LYNX_OTP_DISPATCH_TOKEN.length>=32)
}
function authCookie(token:string,maxAgeSec:number){
 return COOKIE+'='+token+'; Path=/; Max-Age='+Math.max(0,Math.floor(maxAgeSec))+
  '; HttpOnly; Secure; SameSite=Lax'
}
const clearCookie=()=>COOKIE+'=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'
function rawToken(request:Request):string|null{
 const values=(request.headers.get('Cookie')||'').split(';')
  .map(s=>s.trim()).filter(s=>s.startsWith(COOKIE+'='))
 if(values.length!==1)return null
 const token=values[0].slice(COOKIE.length+1)
 return /^[A-Za-z0-9_-]{43}$/.test(token)?token:null
}
async function session(request:Request,env:OtpEnv,now:number):
 Promise<{row:SessionRow;token:string;hash:string}|null>{
 const token=rawToken(request)
 if(!token||!env.injcoedb)return null
 const hash=await sessionHash(token)
 const row=await env.injcoedb.prepare(
  'SELECT s.*,i.slack_member_id,i.display_name,'+effectiveRoleSql+' AS role,i.active '+
  'FROM lynx_otp_sessions s JOIN lynx_otp_identities i ON i.public_id=s.public_id '+
  'LEFT JOIN org_people p ON p.member_id=i.slack_member_id '+
  'WHERE s.token_hash=? AND s.revoked_ms IS NULL AND i.active=1 '+
  'AND (p.member_id IS NULL OR p.active=1) LIMIT 1'
 ).bind(hash).first<SessionRow>()
 if(row?.role==='management'&&!await grantedManagementRead(env.injcoedb,row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'))return null
 if(!row||!Number.isSafeInteger(row.idle_expires_ms)||
   !Number.isSafeInteger(row.absolute_expires_ms)||row.idle_expires_ms<=now||
   row.absolute_expires_ms<=now)return null
 return {row,token,hash}
}
async function refresh(found:{row:SessionRow;token:string;hash:string},env:OtpEnv,now:number){
 const until=Math.min(now+OTP_IDLE_MS,found.row.absolute_expires_ms)
 const update=await env.injcoedb!.prepare(
  'UPDATE lynx_otp_sessions SET last_active_ms=?,idle_expires_ms=? '+
  'WHERE token_hash=? AND revoked_ms IS NULL AND idle_expires_ms>? AND absolute_expires_ms>?'
 ).bind(now,until,found.hash,now,now).run()
 if(update.meta.changes!==1)return null
 return authCookie(found.token,(until-now)/1000)
}
async function grantedFullAdmin(db:D1Database,publicId:string,canonical=false,ownerOnly=false):Promise<boolean>{
 try{
  const personTable=canonical?'v_canonical_org_people_current':'org_people'
  const grant=await db.prepare(
   'SELECT 1 AS allowed FROM lynx_admin_full_grants g '+
   'JOIN lynx_otp_identities i ON i.public_id=g.public_id AND i.active=1 '+
   'JOIN '+personTable+' p ON p.member_id=i.slack_member_id AND p.active=1 '+
   "JOIN lynx_otp_access_grants a ON a.public_id=g.public_id "+
   "AND a.permission='lynx.admin' AND a.revoked_at_utc IS NULL "+
   'WHERE g.public_id=? AND i.slack_member_id IN (?,?) AND i.verified_at_utc IS NOT NULL '+
   'AND length(trim(i.verified_by))>0 '+
   'AND g.revoked_at_utc IS NULL LIMIT 1'
  ).bind(publicId,SUPER_ADMIN_OWNER_SLACK_ID,ownerOnly?SUPER_ADMIN_OWNER_SLACK_ID:SUPER_ADMIN_SECOND_SLACK_ID).first<{allowed:number}>()
  return grant?.allowed===1
 }catch{return false}
}
const isEnrollmentCode=(value:unknown):value is string=>typeof value==='string'&&/^ENR-[A-HJ-NP-Z2-9]{8}$/.test(value)
const isRepairCode=(value:unknown):value is string=>typeof value==='string'&&/^RPR-[A-HJ-NP-Z2-9]{8}$/.test(value)
async function adminBridge(env:OtpEnv,endpoint:'status'|'preview'|'apply'|'sdrtl-status'|'sdrtl-preview'|'sdrtl-apply'|'enrollment-start'|'sdrtl-enrollment-start',
 publicId:string,slackMemberId:string,input?:FullInput,requestId?:string,enrollmentCode?:string):
 Promise<{status:number;body:Record<string,unknown>}>{
 if(!env.CHUCK_OTP_DELIVERY?.fetch||
  typeof env.LYNX_ADMIN_BRIDGE_TOKEN!=='string'||env.LYNX_ADMIN_BRIDGE_TOKEN.length<32)
  return {status:503,body:{ok:false,error:'CHUCK admin bridge not configured'}}
 try{
  const upstream=await env.CHUCK_OTP_DELIVERY.fetch(
   new Request('https://chuck-automation.internal/internal/lynx-admin/'+endpoint,{
    method:'POST',headers:{'Content-Type':'application/json',
     'x-lynx-admin-internal':env.LYNX_ADMIN_BRIDGE_TOKEN},
    body:JSON.stringify({publicId,actorMemberId:slackMemberId,
     ...(input?{input}:{}),...(requestId?{requestId}:{}),...(enrollmentCode?{enrollmentCode}:{})})
   }))
  const value:unknown=await upstream.json()
  if(!value||typeof value!=='object'||Array.isArray(value))
   return {status:503,body:{ok:false,error:'Invalid mapping service response'}}
  return {status:upstream.status,body:value as Record<string,unknown>}
 }catch{return {status:503,body:{ok:false,error:'CHUCK admin mapping service unavailable'}}}
}
async function grantedQboWrite(db:D1Database,publicId:string,permission:'qbo.records.edit'|'qbo.records.delete'):Promise<boolean>{
 // Admin grants never imply QBO deletion or editing. An explicit, revocable
 // QBO permission AND the independently verified owner full grant are required.
 if(!await grantedFullAdmin(db,publicId,false,true))return false
 try{
  const row=await db.prepare(
   'SELECT 1 AS permitted FROM lynx_qbo_record_grants '+
   'WHERE public_id=? AND permission=? AND revoked_at_utc IS NULL LIMIT 1'
  ).bind(publicId,permission).first<{permitted:number}>()
  return row?.permitted===1
 }catch{return false}
}
async function grantedQboRead(db:D1Database,publicId:string):Promise<boolean>{
 try{
  const row=await db.prepare(
   "SELECT 1 AS permitted FROM lynx_qbo_record_grants "+
   "WHERE public_id=? AND permission='qbo.records.read' AND revoked_at_utc IS NULL LIMIT 1"
  ).bind(publicId).first<{permitted:number}>()
  return row?.permitted===1||await grantedAdmin(db,publicId)
 }catch{return await grantedAdmin(db,publicId)}
}
// Explicit management read overlay; absence from org_people never creates a grant.
export async function grantedManagementRead(db:D1Database,publicId:string,canonical=false):Promise<boolean>{
 try{
  const personTable=canonical?'v_canonical_org_people_current':'org_people'
  const row=await db.prepare(
   "SELECT 1 AS permitted FROM lynx_management_read_grants g "+
   "JOIN lynx_otp_identities i ON i.public_id=g.public_id "+
   "WHERE g.public_id=? AND g.permission='lynx.read_all' "+
   "AND g.revoked_at_utc IS NULL AND i.active=1 "+
   "AND i.role='management' AND i.verified_at_utc IS NOT NULL "+
   "AND NOT EXISTS (SELECT 1 FROM "+personTable+" p WHERE p.member_id=i.slack_member_id) LIMIT 1"
  ).bind(publicId).first<{permitted:number}>()
  return row?.permitted===1
 }catch{return false}
}
async function grantedAdmin(db:D1Database,publicId:string):Promise<boolean>{
 // Fail closed if a migration is not yet applied or D1 is unavailable.
 try{
  const grant=await db.prepare(
   "SELECT 1 AS permitted FROM lynx_otp_access_grants "+
   "WHERE public_id=? AND permission='lynx.admin' AND revoked_at_utc IS NULL "+
   "AND EXISTS(SELECT 1 FROM lynx_otp_identities i WHERE "+
   "i.public_id=lynx_otp_access_grants.public_id AND i.active=1 "+
   "AND (i.role<>'management' OR EXISTS (SELECT 1 FROM org_people p "+
   "WHERE p.member_id=i.slack_member_id AND p.active=1 "+
   "AND p.role IN ('COE','COE_ATL','COE_TL','APM','PM')))) LIMIT 1"
  ).bind(publicId).first<{permitted:number}>()
  return grant?.permitted===1
 }catch{return false}
}
function exposed(row:Identity,admin=false,superAdmin=false,managementRead=false){
 const viewer=row.role==='management'&&managementRead
 return {id:row.public_id,name:row.display_name,role:row.role,
  admin:admin&&!viewer,superAdmin:superAdmin&&!viewer,readOnly:viewer,
  appRole:viewer?'SUPER_ADMIN_LITE':superAdmin?'SUPER_ADMIN':admin?'ADMIN':'EMPLOYEE'}
}
/** Server-only role lookup for other LYNX gateways. Validates the existing
 * revocable OTP session against D1 without extending its idle lifetime.
 * Browser-selected workspace or employee names never grant access. */
export async function currentLynxOrgRole(request:Request,env:OtpEnv):Promise<Identity['role']|null>{
 if(env.LYNX_SLACK_OTP_ENABLED!=='true'||!configReady(env))return null
 try{return (await session(request,env,Date.now()))?.row.role??null}
 catch{return null}
}
/** Server-only credential for the private Insights Data Engine binding.
 * The hash is never returned to the browser. The Data Engine independently
 * checks the live session, employee, grants and scope on every request. */
export async function currentLynxInsightsSession(request:Request,env:OtpEnv,now=Date.now()):Promise<string|null>{
 if(env.LYNX_SLACK_OTP_ENABLED!=='true'||!configReady(env))return null
 try{return (await session(request,env,now))?.hash??null}
 catch{return null}
}
/** Existing server-verified owner policy; read only, no new grant or role. */
export async function currentLynxPreviewOwner(request:Request,env:OtpEnv):Promise<{id:string;name:string}|null>{
 if(env.LYNX_SLACK_OTP_ENABLED!=='true'||!configReady(env)||!env.injcoedb)return null
 try{
  const found=await session(request,env,Date.now())
  if(!found||found.row.slack_member_id!==SUPER_ADMIN_OWNER_SLACK_ID||
   !await grantedFullAdmin(env.injcoedb,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'))return null
  return {id:found.row.public_id,name:found.row.display_name}
 }catch{return null}
}
/** Campaign-only full-admin access. Uses the same revocable verified LYNX grant
 * as the UI, without expanding private preview or QBO record permissions. */
export async function currentLynxCampaignSuperAdmin(request:Request,env:OtpEnv):Promise<boolean>{
 if(env.LYNX_SLACK_OTP_ENABLED!=='true'||!configReady(env)||!env.injcoedb)return false
 try{
  const found=await session(request,env,Date.now())
  return !!found&&found.row.role!=='management'&&await grantedFullAdmin(env.injcoedb,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true')
 }catch{return false}
}
/** Campaign requests use one revocable session snapshot for role, hash and
 * independent full-admin grant. Server-only; no credential is sent to the browser.
 * Database failures propagate to the campaign JSON boundary, not a false 401. */
export async function currentLynxCampaignSession(request:Request,env:OtpEnv,now=Date.now()){
 if(env.LYNX_SLACK_OTP_ENABLED!=='true'||!configReady(env)||!env.injcoedb)return null
 const found=await session(request,env,now)
 if(!found)return null
 const adminGrant=found.row.role!=='management'&&await grantedFullAdmin(env.injcoedb,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true')
 return {role:found.row.role,hash:found.hash,adminGrant}
}
/** One session read for shared reading pages: the verified role, and whether the person holds the
 * existing full-admin or owner grant. No new grant or role. Database failures propagate, so an
 * outage is never reported as a signed-out visitor. */
export async function currentLynxReader(request:Request,env:OtpEnv,now=Date.now()):Promise<{role:Identity['role'];hash:string;superAdmin:boolean;owner:boolean}|null>{
 if(env.LYNX_SLACK_OTP_ENABLED!=='true'||!configReady(env)||!env.injcoedb)return null
 const found=await session(request,env,now)
 if(!found)return null
 const superAdmin=found.row.role!=='management'&&await grantedFullAdmin(env.injcoedb,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true')
 return {role:found.row.role,hash:found.hash,superAdmin,owner:superAdmin&&found.row.slack_member_id===SUPER_ADMIN_OWNER_SLACK_ID}
}
/** Private preview-only directory. Reuse the exact existing OTP eligibility conditions;
 * caller must already pass currentLynxPreviewOwner. Never returns Slack IDs, email or roles.
 */
export async function readLynxPreviewDirectory(env:OtpEnv,ownerId:string):Promise<{id:string;name:string;previewAllowed:boolean}[]>{
 if(!env.injcoedb||!configReady(env))throw Error('Directory unavailable')
 const db=env.injcoedb
 const rows=await db.prepare('SELECT i.public_id,i.slack_member_id,i.display_name,'+effectiveRoleSql+' AS role,i.active '+
  'FROM lynx_otp_identities i LEFT JOIN org_people p ON p.member_id=i.slack_member_id '+
  'WHERE i.active=1 AND i.verified_at_utc IS NOT NULL AND (p.member_id IS NULL OR p.active=1) ORDER BY i.display_name,i.public_id LIMIT 500').all<Identity>()
 const people:{id:string;name:string;previewAllowed:boolean}[]=[]
 for(const p of rows.results||[]){
  if(!/^[UW][A-Z0-9]{8,16}$/.test(p.slack_member_id))continue
  if(!['sdr','atl','tl','coe','coe_atl','coe_tl','apm','pm','management'].includes(p.role))continue
  if(p.role==='management'&&!await grantedManagementRead(db,p.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'))continue
  people.push({id:p.public_id,name:p.display_name,previewAllowed:p.public_id===ownerId})
 }
 return people
}
export async function handleLynxOtp(request:Request,env:OtpEnv,{
 now=Date.now(),
 previewOwnerPublicId=undefined as string|undefined,
 send=async (memberId:string,otp:string)=>{
  const upstream=new Request('https://chuck-automation.internal/internal/lynx-otp/deliver',{
   method:'POST',headers:{
    'Content-Type':'application/json',
    'x-lynx-otp-dispatch':env.LYNX_OTP_DISPATCH_TOKEN!
   },body:JSON.stringify({slackMemberId:memberId,otp})})
  const r=await env.CHUCK_OTP_DELIVERY!.fetch(upstream)
  return r.status===200
 }
}={}):Promise<Response>{
 const path=new URL(request.url).pathname
 const valid=new Set(['/api/lynx-auth/status','/api/lynx-auth/directory',
  '/api/lynx-auth/start','/api/lynx-auth/verify','/api/lynx-auth/session',
  '/api/lynx-auth/championship/context',
  '/api/lynx-auth/championship/dashboard',
  '/api/lynx-auth/championship/performance',
  '/api/lynx-auth/championship/client360',
  '/api/lynx-auth/championship/operations',
  '/api/lynx-auth/championship/operations/action',
  '/api/lynx-auth/championship/race-control',
  '/api/lynx-auth/championship/race-control/action',
  '/api/lynx-auth/activity','/api/lynx-auth/logout',
  '/api/lynx-auth/story/sdr-register','/api/lynx-auth/story/sdr-cluster-meetings','/api/lynx-auth/story/sdr-meeting','/api/lynx-auth/story/sdr-reschedule','/api/lynx-auth/story/sdr-followup',
  '/api/lynx-auth/pm/access','/api/lynx-auth/pm/meetings',
  '/api/lynx-auth/pm/meeting','/api/lynx-auth/pm/atls','/api/lynx-auth/pm/outcome',
  '/api/lynx-auth/pm/reschedule','/api/lynx-auth/pm/cancel','/api/lynx-auth/pm/invite-accepted',
  '/api/lynx-auth/pm/pms','/api/lynx-auth/pm/assign',
  '/api/lynx-auth/admin/roster','/api/lynx-auth/admin/control/snapshot',
   '/api/lynx-auth/admin/control/audit',
    '/api/lynx-auth/admin/control/preview',
   '/api/lynx-auth/admin/full/capabilities',
   '/api/lynx-auth/admin/full/preview',
   '/api/lynx-auth/admin/full/apply',
   '/api/lynx-auth/admin/qbo/search','/api/lynx-auth/admin/qbo/record',
   '/api/lynx-auth/admin/qbo/preview','/api/lynx-auth/admin/qbo/archive-preview',
   '/api/lynx-auth/admin/qbo/capabilities',
   '/api/lynx-auth/admin/qbo/options',
   '/api/lynx-auth/admin/qbo/edit','/api/lynx-auth/admin/qbo/archive',
   '/api/lynx-auth/admin/qbo/restore','/api/lynx-auth/admin/qbo/restore-preview',
   '/api/lynx-auth/admin/qbo/archived',
   '/api/lynx-auth/sdrtl/access','/api/lynx-auth/sdrtl/overview',
   '/api/lynx-auth/sdrtl/cell','/api/lynx-auth/sdrtl/preferences',
   '/api/lynx-auth/sdrtl/client-target',
   '/api/lynx-auth/sdrtl/qbo',
   '/api/lynx-auth/sdrtl/record','/api/lynx-auth/sdrtl/history',
  '/api/lynx-auth/sdrtl/org/options','/api/lynx-auth/sdrtl/org/capabilities',
  '/api/lynx-auth/sdrtl/org/preview','/api/lynx-auth/sdrtl/org/apply','/api/lynx-auth/sdrtl/org/save',
   '/api/lynx-auth/sdrtl/org/options','/api/lynx-auth/sdrtl/org/capabilities',
   '/api/lynx-auth/sdrtl/org/preview','/api/lynx-auth/sdrtl/org/apply','/api/lynx-auth/sdrtl/org/save',
    ...ATL_QBO_SUFFIXES.map(s=>ATL_QBO_PATH+s),
    ...SDRTL_QBO_SUFFIXES.map(s=>'/api/lynx-auth/sdrtl/qbo/'+s)])
 if(!valid.has(path))return reply({ok:false},404)
 if(path==='/api/lynx-auth/status'){
  return reply({ok:true,enabled:env.LYNX_SLACK_OTP_ENABLED==='true'&&configReady(env),
   idleHours:OTP_IDLE_MS/(60*60*1000)})
 }
 if(env.LYNX_SLACK_OTP_ENABLED!=='true')return reply({ok:false},404)
 if(!configReady(env))return reply({ok:false,error:'Login unavailable'},503)
 const db=env.injcoedb!
 const managementRoutes=new Set([
  '/api/lynx-auth/session','/api/lynx-auth/activity','/api/lynx-auth/logout',
  '/api/lynx-auth/admin/control/snapshot','/api/lynx-auth/admin/control/audit',
  '/api/lynx-auth/admin/qbo/search','/api/lynx-auth/admin/qbo/record',
  '/api/lynx-auth/admin/qbo/capabilities'
 ])
 // New verified COE/APM/PM logins are intentionally denied access to SDR or
 // Championship APIs until a separate scoped department-access rollout.
 // Their ordinary login and explicitly granted Admin APIs remain available.
 const internalOrgRoutes=new Set([
  '/api/lynx-auth/pm/access','/api/lynx-auth/pm/meetings',
  '/api/lynx-auth/pm/meeting','/api/lynx-auth/pm/atls','/api/lynx-auth/pm/outcome',
  '/api/lynx-auth/pm/reschedule','/api/lynx-auth/pm/cancel','/api/lynx-auth/pm/invite-accepted',
  '/api/lynx-auth/pm/pms','/api/lynx-auth/pm/assign',
  '/api/lynx-auth/session','/api/lynx-auth/activity','/api/lynx-auth/logout',
  '/api/lynx-auth/admin/roster','/api/lynx-auth/admin/control/snapshot',
  '/api/lynx-auth/admin/control/audit','/api/lynx-auth/admin/control/preview',
  '/api/lynx-auth/admin/full/capabilities','/api/lynx-auth/admin/full/preview',
  '/api/lynx-auth/admin/full/apply',
  '/api/lynx-auth/admin/qbo/search','/api/lynx-auth/admin/qbo/record',
  '/api/lynx-auth/admin/qbo/capabilities','/api/lynx-auth/admin/qbo/options',
  '/api/lynx-auth/admin/qbo/preview',
  '/api/lynx-auth/admin/qbo/archive-preview','/api/lynx-auth/admin/qbo/edit',
  '/api/lynx-auth/admin/qbo/archive','/api/lynx-auth/admin/qbo/restore',
  '/api/lynx-auth/admin/qbo/restore-preview','/api/lynx-auth/admin/qbo/archived',
  '/api/lynx-auth/sdrtl/access','/api/lynx-auth/sdrtl/overview',
  '/api/lynx-auth/sdrtl/cell','/api/lynx-auth/sdrtl/preferences',
   '/api/lynx-auth/sdrtl/client-target',
   '/api/lynx-auth/sdrtl/qbo',
  '/api/lynx-auth/sdrtl/record','/api/lynx-auth/sdrtl/history',
  ...SDRTL_QBO_SUFFIXES.map(s=>'/api/lynx-auth/sdrtl/qbo/'+s)
 ])
 if(!['/api/lynx-auth/directory','/api/lynx-auth/start','/api/lynx-auth/verify'].includes(path)){
  const visitor=await session(request,env,now).catch(()=>null)
  if(visitor?.row.role==='management'&&(!managementRoutes.has(path)||
    (request.method!=='GET'&&!['/api/lynx-auth/activity','/api/lynx-auth/logout'].includes(path))))
   return reply({ok:false,error:'Management access is read-only'},403)
  if(visitor&&internalOrgLoginRoles.has(visitor.row.role)&&!internalOrgRoutes.has(path)){
   // The sole existing Super Admin grant can use the SDR TL organization bridge
   // even when the owner's operational department is PM/COE. The downstream
   // handler still checks the actor, step-up OTP, intent and write flags.
   const ownerOrgRoute=['/api/lynx-auth/sdrtl/org/options','/api/lynx-auth/sdrtl/org/capabilities',
    '/api/lynx-auth/sdrtl/org/preview','/api/lynx-auth/sdrtl/org/apply','/api/lynx-auth/sdrtl/org/save'].includes(path)&&
    await grantedFullAdmin(db,visitor.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true',true)
   if(!ownerOrgRoute)return reply({ok:false,error:'This department is not authorized for the requested workspace'},403)
  }
 }
 if(path==='/api/lynx-auth/directory'){
  if(request.method!=='GET')return reply({ok:false},405)
  try{
   const data=await db.prepare(
    'SELECT public_id,display_name FROM lynx_otp_identities '+
    'WHERE active=1 ORDER BY display_name,public_id LIMIT 500'
   ).all<{public_id:string;display_name:string}>()
   return reply({ok:true,people:(data.results||[]).map(x=>({
    id:x.public_id,name:x.display_name
   }))})
  }catch{return reply({ok:false,error:'Login unavailable'},503)}
 }
 if(path==='/api/lynx-auth/session'){
  if(request.method!=='GET')return reply({ok:false},405)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false},401)
   const cookie=await refresh(found,env,now)
   return cookie?reply({ok:true,user:exposed(found.row,
    await grantedAdmin(db,found.row.public_id),
    await grantedFullAdmin(db,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'),
     await grantedManagementRead(db,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'))},200,{'Set-Cookie':cookie}):
    reply({ok:false},401)
  }catch{return reply({ok:false,error:'Login unavailable'},503)}
 }
 if(path.startsWith(ATL_QBO_PATH)){
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Verified Slack OTP required'},401)
   if(found.row.role!=='atl')return reply({ok:false,error:'Active SDR ATL required'},403)
   const rate=await env.LYNX_OTP_RATE_LIMITER!.limit({key:'lynx-atl-qbo:'+found.hash.slice(0,24)})
   if(!rate.success)return reply({ok:false,error:'Too many requests'},429)
   const result=await handleAtlQbo(db,request,{publicId:found.row.public_id,sessionHash:found.hash,slackMemberId:found.row.slack_member_id,createdMs:found.row.created_ms},env,now)
   return result
  }catch{return reply({ok:false,error:'ATL QBO controls unavailable; verify current record before retrying'},503)}
 }
 // Story-only SDR endpoints. Existing PM and native LYNX routes are unchanged.
 if(['/api/lynx-auth/story/sdr-register','/api/lynx-auth/story/sdr-cluster-meetings','/api/lynx-auth/story/sdr-meeting','/api/lynx-auth/story/sdr-reschedule','/api/lynx-auth/story/sdr-followup'].includes(path)){
  const saving=path.endsWith('/sdr-reschedule')||path.endsWith('/sdr-followup')
  if(request.method!==(saving?'POST':'GET'))return reply({ok:false,error:'Method not allowed'},405)
  if(saving&&!secureOrigin(request))return reply({ok:false,error:'Same-origin request required'},403)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Slack OTP sign-in required'},401)
   const delegated=found.row.role==='atl'&&(path.endsWith('/sdr-meeting')||path.endsWith('/sdr-followup'))
   if(found.row.role!=='sdr'&&!delegated)return reply({ok:false,error:'Verified SDR role or authorized ATL follow-up required'},403)
   const actor=found.row.slack_member_id
   const identitySql=delegated?"SELECT 1 AS active FROM org_people p JOIN user_registry u ON u.slack_member_id=p.member_id AND u.operational_active=1 AND u.primary_role_code='ATL' AND u.operational_team='SDR' WHERE p.member_id=? AND p.active=1 AND p.role='ATL' AND p.team='SDR' LIMIT 1":"SELECT 1 AS active FROM org_people p JOIN sdr_reporting_mapping m ON m.sdr_member_id=p.member_id AND m.active=1 JOIN user_registry u ON u.slack_member_id=p.member_id AND u.operational_active=1 AND u.primary_role_code='SDR' AND u.operational_team='SDR' WHERE p.member_id=? AND p.active=1 AND p.role='SDR' AND p.team='SDR' LIMIT 1"
   const active=await db.prepare(identitySql).bind(actor).first<{active:number}>()
   if(active?.active!==1)return reply({ok:false,error:'Active verified reporting identity required'},403)
   const limit=await env.LYNX_OTP_RATE_LIMITER!.limit({key:'lynx-story-sdr-'+(saving?'write:':'read:')+found.hash.slice(0,24)})
   if(!limit.success)return reply({ok:false,error:'Too many requests'},429)
   const q=new URL(request.url).searchParams,keys=saving?[]:path.endsWith('/sdr-meeting')?['id']:path.endsWith('/sdr-cluster-meetings')?['from','to']:['from','to','meetingFrom','meetingTo','analytics']
   if([...q.keys()].some(k=>!keys.includes(k)||q.getAll(k).length!==1)||q.has('analytics')&&q.get('analytics')!=='1')return reply({ok:false,error:'Invalid query'},400)
   let result:{status:number;body:Record<string,unknown>}
   if(saving){
    if(!(request.headers.get('content-type')||'').toLowerCase().startsWith('application/json'))return reply({ok:false,error:'JSON required'},415)
    const raw=await request.text();if(raw.length>4800)return reply({ok:false,error:'Form too large'},413)
    let input:unknown;try{input=JSON.parse(raw)}catch{return reply({ok:false,error:'Invalid JSON'},400)}
    result=path.endsWith('/sdr-followup')?await submitStorySdrFollowup(db,env,actor,input,delegated):await submitStorySdrReschedule(db,env,actor,input)
   }else if(path.endsWith('/sdr-meeting'))result=await readStorySdrMeeting(db,env,actor,q.get('id')||'',true,delegated)
   else if(path.endsWith('/sdr-cluster-meetings'))result=await readStorySdrClusterMeetings(db,env,actor,q.get('from')||'',q.get('to')||'')
   else result=await readStorySdrRegister(db,env,actor,q.get('from')||'',q.get('to')||'',q.get('meetingTo')||'',q.get('meetingFrom')||q.get('from')||'',q.get('analytics')==='1')
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now);return cookie?reply(result.body,200,{'Set-Cookie':cookie}):reply({ok:false,error:'Session expired'},401)
  }catch{return reply({ok:false,error:'Story SDR register temporarily unavailable'},503)}
 }
 // Dedicated PM/APM operational workspace, strictly protected by an active
 // verified employee OTP session and the current CHUCK organization role.
 // PM-only actions remain role-gated. The explicitly verified owner can use
 // only the existing invitation action in dedicated SDR TL management mode.
 const pmPaths=new Set(['/api/lynx-auth/pm/access','/api/lynx-auth/pm/meetings',
  '/api/lynx-auth/pm/meeting','/api/lynx-auth/pm/atls','/api/lynx-auth/pm/outcome',
  '/api/lynx-auth/pm/reschedule','/api/lynx-auth/pm/cancel','/api/lynx-auth/pm/invite-accepted',
  '/api/lynx-auth/pm/pms','/api/lynx-auth/pm/assign'])
 if(pmPaths.has(path)){
  if(env.LYNX_PM_WORKSPACE_ENABLED!=='true')return reply({ok:false},404)
  const saving=path.endsWith('/outcome')||path.endsWith('/reschedule')||path.endsWith('/cancel')||
   path.endsWith('/invite-accepted')||path.endsWith('/assign')
  if(request.method!==(saving?'POST':'GET'))return reply({ok:false,error:'Method not allowed'},405)
  if(saving&&!secureOrigin(request))return reply({ok:false,error:'Same-origin request required'},403)
  if(saving&&env.LYNX_PM_WORKSPACE_WRITES_ENABLED!=='true')
   return reply({ok:false,error:'Meeting updates are not enabled'},403)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Slack OTP sign-in required'},401)
   const role=found.row.role
   const params=new URL(request.url).searchParams
   const ownerParam=params.get('ownerManage'),ownerInviteMode=ownerParam==='1'
   if(ownerParam!==null){
    if(!ownerInviteMode||params.getAll('ownerManage').length!==1||!['/api/lynx-auth/pm/access','/api/lynx-auth/pm/meeting','/api/lynx-auth/pm/invite-accepted'].includes(path))
     return reply({ok:false,error:'Invalid owner invitation mode'},400)
    const ownerGrant=await grantedFullAdmin(db,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true',true)
    const ownerActor=await authorizeSdrtl(db,found.row.public_id,found.row.slack_member_id,ownerGrant)
    if(!ownerActor?.isOwner)return reply({ok:false,error:'Verified Super Admin required'},403)
   }
   const teamRoles:Record<string,{role:string;team:string}>={
    atl:{role:'ATL',team:'SDR'},
    tl:{role:'TL',team:'SDR'},pm:{role:'PM',team:'APM'},
    apm:{role:'APM',team:'APM'}
   }
   const verifiedRole=teamRoles[role]
   if(!ownerInviteMode){
   if(!verifiedRole)return reply({ok:false,error:'Meeting workspace permission required'},403)
   // The verified session is necessary but not sufficient: every request checks
   // the active CHUCK org role and team. A browser cannot assert a role.
   const verified=await db.prepare("SELECT 1 AS active FROM org_people "+
    "WHERE member_id=? AND active=1 AND role=? AND team=? LIMIT 1")
    .bind(found.row.slack_member_id,verifiedRole.role,verifiedRole.team)
    .first<{active:number}>()
   if(verified?.active!==1)return reply({ok:false,error:'Active department role required'},403)
   }
   const canPmWrite=['pm','apm'].includes(role)&&!ownerInviteMode&&
    env.LYNX_PM_WORKSPACE_WRITES_ENABLED==='true'
   const canReschedule=canPmWrite||role==='atl'&&!ownerInviteMode&&env.LYNX_PM_WORKSPACE_WRITES_ENABLED==='true'
   const canInviteWrite=['atl','tl'].includes(role)&&
    env.LYNX_PM_WORKSPACE_WRITES_ENABLED==='true'||ownerInviteMode&&env.LYNX_PM_WORKSPACE_WRITES_ENABLED==='true'
   const canAssignPm=role==='pm'&&env.LYNX_PM_WORKSPACE_WRITES_ENABLED==='true'&&!ownerInviteMode
   const canReassignPm=canAssignPm&&isPmReassignmentActor(found.row.slack_member_id)
   if((path.endsWith('/outcome')||path.endsWith('/cancel'))&&!canPmWrite)
    return reply({ok:false,error:'PM/APM-only meeting outcome or cancellation permission'},403)
   if(path.endsWith('/reschedule')&&!canReschedule)
    return reply({ok:false,error:'PM/APM or SDR ATL rescheduling permission required'},403)
   if(path.endsWith('/invite-accepted')&&!canInviteWrite)
    return reply({ok:false,error:'ATL/TL-only invitation acceptance permission'},403)
   if((path.endsWith('/assign')||path.endsWith('/pms'))&&!canAssignPm)
    return reply({ok:false,error:'Active PM assignment permission required'},403)
   const limited=await env.LYNX_OTP_RATE_LIMITER!.limit({
    key:'lynx-pm-'+(saving?'write:':'read:')+found.hash.slice(0,24)
   })
   if(!limited.success)return reply({ok:false,error:'Too many requests'},429)
   const queryKeys=[...params.keys()]
   const allowed=path.endsWith('/meetings')?['from','to','search','offset','pageSize',
    'client','prospect','responseId','atl','assignedPm','followup','status','origin','sort','direction']:
    path.endsWith('/meeting')?['id']:[]
   if(ownerInviteMode)allowed.push('ownerManage')
   if(queryKeys.some(x=>!allowed.includes(x))||queryKeys.some(x=>params.getAll(x).length!==1))
    return reply({ok:false,error:'Invalid query parameters'},400)
   let result:{status:number;body:Record<string,unknown>}
   if(path.endsWith('/access')){
    result={status:200,body:{ok:true,allowed:true,
     readOnly:!canPmWrite&&!canInviteWrite,canWrite:canPmWrite||canInviteWrite,
     canOutcome:canPmWrite,canReschedule,canUpdateInvite:canInviteWrite,
     canAssignPm,canReassignPm,
     role:ownerInviteMode?'super_admin':role,timezone:'America/Chicago',source:'qbo_records+qbo_activity'}}
   }else if(path.endsWith('/atls')){
    result=await listPmAtlOptions(db,env)
   }else if(path.endsWith('/pms')){
    result=await listPmAssignmentOptions(db)
   }else if(path.endsWith('/meetings')){
    result=await listPmMeetings(db,{
     from:params.get('from')||'',to:params.get('to')||'',
     search:params.get('search')||'',offset:Number(params.get('offset')||0),
     pageSize:Number(params.get('pageSize')||100),client:params.get('client')||'',
     prospect:params.get('prospect')||'',responseId:params.get('responseId')||'',
     atl:params.get('atl')||'',assignedPm:params.get('assignedPm')||'',followup:params.get('followup')||'',
     status:params.get('status')||'',origin:params.get('origin')||'',
     sort:params.get('sort')||'date',direction:params.get('direction')||'asc'
    },env)
   }else if(path.endsWith('/meeting')){
    result=await getPmMeeting(db,params.get('id')||'',env)
   }else{
    if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
     return reply({ok:false,error:'JSON required'},415)
    const raw=await request.text()
    if(raw.length>5000)return reply({ok:false,error:'Meeting update too large'},413)
    let input:Record<string,unknown>
    try{
     const data:unknown=JSON.parse(raw)
     if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid JSON')
     input=data as Record<string,unknown>
    }catch{return reply({ok:false,error:'Invalid JSON'},400)}
    if(path.endsWith('/invite-accepted')){
     if(role==='atl'&&!ownerInviteMode&&!await atlOwnsQbo(db,String(input.id??''),found.row.slack_member_id,env.LYNX_PM_TEST_CHANNEL_ID||''))
      return reply({ok:false,error:'Only eligible production meeting invitations can be updated by an active ATL'},403)
     result=await updatePmInviteAccepted(db,input,found.row.slack_member_id,role,env,ownerInviteMode,role==='atl'&&!ownerInviteMode?{testChannel:env.LYNX_PM_TEST_CHANNEL_ID||''}:undefined)
    }else if(path.endsWith('/assign')){
     result=await submitPmAssignment(input,found.row.slack_member_id,role,env)
    }else{
     const keys=path.endsWith('/cancel')?['id','expectedVersion','expectedUpdatedAt','requestId']:path.endsWith('/outcome')?
      ['id','expectedVersion','expectedUpdatedAt','requestId',
       'prospectShowed','clientShowed','rating','notes']:
      ['id','expectedVersion','expectedUpdatedAt','requestId','newDate','newClock',
       'newAmpm','newZone','prospectName','prospectEmail']
     if(Object.keys(input).length!==keys.length||Object.keys(input).some(x=>!keys.includes(x)))
      return reply({ok:false,error:'Unexpected meeting update fields'},400)
     result=await submitPmAction(db,input,found.row.slack_member_id,
      path.endsWith('/cancel')?'cancel':path.endsWith('/outcome')?'outcome':'reschedule',env)
    }
   }
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch(error){
   console.error('LYNX PM workspace error',{reason:String((error as Error)?.message||error).slice(0,200)})
   return reply({ok:false,error:'Meeting workspace temporarily unavailable'},503)
  }
 }

 // Championship self-context: browser never chooses its role or team.
 // Entirely unavailable until both Worker feature flags are enabled.
 if(path==='/api/lynx-auth/championship/context'){
  if(env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED!=='true')return reply({ok:false},404)
  if(request.method!=='GET')return reply({ok:false},405)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   const result=await readChampionshipContext(env,{
    publicId:found.row.public_id,slackMemberId:found.row.slack_member_id
   })
   return reply(result.body,result.status,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Championship identity unavailable'},503)}
 }
 // Step 06: authenticated read-only Championship, strictly separate from
 // public QBO Insights and admin mutation routes. The browser cannot submit
 // its own role/identity, and CHUCK repeats organization authorization.
 if(path==='/api/lynx-auth/championship/dashboard'){
  if(env.LYNX_CHAMPIONSHIP_DASHBOARD_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED!=='true')
   return reply({ok:false,error:'Not found'},404)
  if(request.method!=='GET')return reply({ok:false,error:'Method not allowed'},405)
  const params=new URL(request.url).searchParams
  const keys=[...params.keys()]
  const custom=keys.length===3
  if(![1,3].includes(keys.length)||
     keys.some(k=>!['month','targetKind','targetMemberId'].includes(k))||
     !/^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month')||'')||
     (custom&&(!['SDR','ATL'].includes(params.get('targetKind')||'')||
      !/^[UW][A-Z0-9]{8,16}$/.test(params.get('targetMemberId')||''))))
   return reply({ok:false,error:'Invalid request'},400)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   const limiter=await env.LYNX_OTP_RATE_LIMITER!.limit({
    key:'lynx-championship:'+found.hash.slice(0,24)
   })
   if(!limiter.success)return reply({ok:false,error:'Too many requests'},429)
   const result=await readChampionshipDashboardFromChuck(env,{
    publicId:found.row.public_id,slackMemberId:found.row.slack_member_id
   },{
    month:params.get('month')!,
    ...(custom?{
     targetKind:params.get('targetKind') as 'SDR'|'ATL',
     targetMemberId:params.get('targetMemberId')!
    }:{})
   })
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Championship dashboard unavailable'},503)}
 }
 // Step 07: personal performance, governed manager-only SAGI aggregates.
 // The query can request a subject, but NEVER choose its authorizing role or
 // team. Invalid/unverified target requests fail closed inside CHUCK.
 if(path==='/api/lynx-auth/championship/performance'){
  if(env.LYNX_CHAMPIONSHIP_PERFORMANCE_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_DASHBOARD_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED!=='true')
   return reply({ok:false,error:'Not found'},404)
  if(request.method!=='GET')return reply({ok:false,error:'Method not allowed'},405)
  const p=new URL(request.url).searchParams
  const keys=[...p.keys()]
  if(![1,2].includes(keys.length)||
     p.getAll('month').length!==1||
     keys.some(k=>!['month','member'].includes(k))||
     !/^\d{4}-(0[1-9]|1[0-2])$/.test(p.get('month')||'')||
     (keys.length===2&&(p.getAll('member').length!==1||
       !/^[UW][A-Z0-9]{8,16}$/.test(p.get('member')||''))))
   return reply({ok:false,error:'Invalid request'},400)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   const check=await env.LYNX_OTP_RATE_LIMITER!.limit({
    key:'lynx-champ-performance:'+found.hash.slice(0,24)
   })
   if(!check.success)return reply({ok:false,error:'Too many requests'},429)
   const result=await readPerformanceFromChuck(env,{
    publicId:found.row.public_id,slackMemberId:found.row.slack_member_id
   },{
    month:p.get('month')!,
    ...(keys.includes('member')?{subjectMemberId:p.get('member')!}:{})
   })
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Performance intelligence unavailable'},503)}
 }
 // Step 08: private Client 360. Authenticated OTP identity comes from session
 // only; CHUCK derives authorized accounts from D1 current owner mapping.
 if(path==='/api/lynx-auth/championship/client360'){
  if(env.LYNX_CHAMPIONSHIP_CLIENT360_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED!=='true')
   return reply({ok:false,error:'Not found'},404)
  if(request.method!=='GET')return reply({ok:false,error:'Method not allowed'},405)
  const params=new URL(request.url).searchParams
  const keys=[...params.keys()]
  if(![1,2].includes(keys.length)||params.getAll('month').length!==1||
     keys.some(k=>!['month','account'].includes(k))||
     !/^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month')||'')||
     (keys.length===2&&(params.getAll('account').length!==1||
       !params.get('account')?.trim()||params.get('account')!.length>160)))
   return reply({ok:false,error:'Invalid request'},400)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   const limited=await env.LYNX_OTP_RATE_LIMITER!.limit({
    key:'lynx-client360:'+found.hash.slice(0,24)
   })
   if(!limited.success)return reply({ok:false,error:'Too many requests'},429)
   const result=await readClient360FromChuck(env,{
    publicId:found.row.public_id,slackMemberId:found.row.slack_member_id
   },{
    month:params.get('month')!,
    ...(keys.includes('account')?{account:params.get('account')!}:{})
   })
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Client 360 unavailable'},503)}
 }
 // Step 09: COO read and managed intervention lifecycle.
 // The browser may choose a month or submit a reviewed action, but NEVER its
 // own manager role, D1 scope, author or Slack identity.
 if(path==='/api/lynx-auth/championship/operations'){
  if(env.LYNX_CHAMPIONSHIP_OPS_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED!=='true')
   return reply({ok:false,error:'Not found'},404)
  if(request.method!=='GET')return reply({ok:false,error:'Method not allowed'},405)
  const u=new URL(request.url),keys=[...u.searchParams.keys()]
  if(keys.length!==1||keys[0]!=='month'||u.searchParams.getAll('month').length!==1||
     !/^\d{4}-(0[1-9]|1[0-2])$/.test(u.searchParams.get('month')||''))
   return reply({ok:false,error:'Invalid request'},400)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   const limited=await env.LYNX_OTP_RATE_LIMITER!.limit({
    key:'lynx-ops-read:'+found.hash.slice(0,24)
   })
   if(!limited.success)return reply({ok:false,error:'Too many requests'},429)
   const result=await readOpsFromChuck(env,{
    publicId:found.row.public_id,slackMemberId:found.row.slack_member_id
   },u.searchParams.get('month')!)
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Operations Control unavailable'},503)}
 }
 if(path==='/api/lynx-auth/championship/operations/action'){
  const viewerSession=await session(request,env,now).catch(()=>null)
  if(viewerSession?.row.role==='management')return reply({ok:false,error:'Read-only management access'},403)
  if(env.LYNX_CHAMPIONSHIP_OPS_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_OPS_WRITES_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED!=='true')
   return reply({ok:false,error:'Not found'},404)
  if(request.method!=='POST')return reply({ok:false,error:'Method not allowed'},405)
  if(!secureOrigin(request))return reply({ok:false,error:'Forbidden'},403)
  if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
   return reply({ok:false,error:'Invalid request'},400)
  let input:Record<string,unknown>
  try{
   const raw=await request.text()
   if(raw.length>2200)throw Error('Request too large')
   const x:unknown=JSON.parse(raw)
   if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Invalid action')
   input=x as Record<string,unknown>
  }catch{return reply({ok:false,error:'Invalid request'},400)}
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   const limited=await env.LYNX_OTP_RATE_LIMITER!.limit({
    key:'lynx-ops-write:'+found.hash.slice(0,24)
   })
   if(!limited.success)return reply({ok:false,error:'Too many requests'},429)
   const result=await writeOpsToChuck(env,{
    publicId:found.row.public_id,slackMemberId:found.row.slack_member_id
   },input)
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Operations Control action unavailable'},503)}
 }
 // Step10: authenticated Race Control reads, opt-ins and audited governed writes.
 if(path==='/api/lynx-auth/championship/race-control'){
  if(env.LYNX_CHAMPIONSHIP_RACE_CONTROL_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED!=='true')
   return reply({ok:false,error:'Not found'},404)
  if(request.method!=='GET')return reply({ok:false,error:'Method not allowed'},405)
  const query=new URL(request.url).searchParams
  if([...query.keys()].length!==1||query.getAll('month').length!==1||
     !/^\d{4}-(0[1-9]|1[0-2])$/.test(query.get('month')||''))
   return reply({ok:false,error:'Invalid request'},400)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   const limited=await env.LYNX_OTP_RATE_LIMITER!.limit({
    key:'lynx-race-control:'+found.hash.slice(0,24)})
   if(!limited.success)return reply({ok:false,error:'Too many requests'},429)
   const result=await readRaceControlFromChuck(env,{
    publicId:found.row.public_id,slackMemberId:found.row.slack_member_id
   },query.get('month')!)
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Race Control unavailable'},503)}
 }
 if(path==='/api/lynx-auth/championship/race-control/action'){
  const viewerSession=await session(request,env,now).catch(()=>null)
  if(viewerSession?.row.role==='management')return reply({ok:false,error:'Read-only management access'},403)
  if(env.LYNX_CHAMPIONSHIP_RACE_CONTROL_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_CHALLENGE_WRITES_ENABLED!=='true'||
     env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED!=='true')
   return reply({ok:false,error:'Not found'},404)
  if(request.method!=='POST')return reply({ok:false,error:'Method not allowed'},405)
  if(!secureOrigin(request))return reply({ok:false,error:'Forbidden'},403)
  if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
   return reply({ok:false,error:'Invalid request'},400)
  let payload:Record<string,unknown>
  try{
   const raw=await request.text()
   if(raw.length>1800)throw Error('Excessive action body')
   const x:unknown=JSON.parse(raw)
   if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Invalid action')
   payload=x as Record<string,unknown>
  }catch{return reply({ok:false,error:'Invalid request'},400)}
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   const limited=await env.LYNX_OTP_RATE_LIMITER!.limit({
    key:'lynx-race-write:'+found.hash.slice(0,24)})
   if(!limited.success)return reply({ok:false,error:'Too many requests'},429)
   const result=await writeRaceControlToChuck(env,{
    publicId:found.row.public_id,slackMemberId:found.row.slack_member_id
   },payload)
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Race Control action unavailable'},503)}
 }

 // SDR TL private department workspace. This does not reuse the owner-only
 // administrative mutation endpoint or grant anyone Super Admin privileges.
 const sdrtlPaths=new Set([
  '/api/lynx-auth/sdrtl/access','/api/lynx-auth/sdrtl/overview',
  '/api/lynx-auth/sdrtl/cell','/api/lynx-auth/sdrtl/preferences',
   '/api/lynx-auth/sdrtl/client-target',
   '/api/lynx-auth/sdrtl/qbo',
  '/api/lynx-auth/sdrtl/record','/api/lynx-auth/sdrtl/history'
 ])
 if(sdrtlPaths.has(path)){
  const planWrite=path.endsWith('/cell')||path.endsWith('/client-target')
  const saving=planWrite||(path.endsWith('/preferences')&&request.method==='POST')
  if(planWrite&&request.method!=='POST')return reply({ok:false},405)
  if(path.endsWith('/preferences')&&!['GET','POST'].includes(request.method))return reply({ok:false},405)
  if(!planWrite&&!path.endsWith('/preferences')&&request.method!=='GET')
   return reply({ok:false},405)
  if(saving&&!secureOrigin(request))
   return reply({ok:false,error:'Same-origin confirmation is required'},403)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Sign in through Slack OTP'},401)
   const ownerGrant=await grantedFullAdmin(db,found.row.public_id,
    env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true',true)
   const actor=await authorizeSdrtl(db,found.row.public_id,found.row.slack_member_id,ownerGrant)
   if(!actor)return reply({ok:false,error:'SDR TL permission required'},403)
   const url=new URL(request.url)
   const keys=[...url.searchParams.keys()]
   const allowedKeys=path.endsWith('/overview')?['month']:
    path.endsWith('/qbo')?['query','offset']:
    path.endsWith('/record')?['id']:[]
   if(keys.some(key=>!allowedKeys.includes(key)))
    return reply({ok:false,error:'Unexpected query fields'},400)
   if(saving){
    if(planWrite&&env.LYNX_SDRTL_PLAN_WRITES_ENABLED!=='true')
     return reply({ok:false,error:'Inline management writes are not enabled'},403)
    const fresh=Number.isSafeInteger(found.row.created_ms)&&now>=found.row.created_ms&&
     now-found.row.created_ms<=30*60*1000
    if(planWrite&&!fresh)
     return reply({ok:false,error:'Reauthenticate with Slack OTP before editing records'},403)
    const limited=await env.LYNX_OTP_RATE_LIMITER!.limit({
     key:'lynx-sdrtl-write:'+(request.headers.get('CF-Connecting-IP')||'unknown').slice(0,90)
    })
    if(!limited.success)return reply({ok:false,error:'Too many changes'},429)
    if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
     return reply({ok:false,error:'JSON required'},415)
    const raw=await request.text()
    if(raw.length>12500)return reply({ok:false,error:'Plan update too large'},413)
    let input:unknown
    try{input=JSON.parse(raw)}catch{return reply({ok:false,error:'Invalid JSON'},400)}
    const result=path.endsWith('/client-target')?await saveStoryTarget(db,actor,input):path.endsWith('/cell')?
     await saveSdrtlCellV2(db,actor,input):
     await saveSdrtlPreferencesV2(db,actor,input)
    if(result.status!==200)return reply(result.body,result.status)
    const cookie=await refresh(found,env,now)
    if(!cookie)return reply({ok:false,error:'Session expired'},401)
    return reply(result.body,200,{'Set-Cookie':cookie})
   }
   let result:{status:number;body:Record<string,unknown>}
   if(path.endsWith('/access'))result={status:200,body:{
    ok:true,allowed:true,readOnly:false,actorUserId:actor.userId,
    canPlan:env.LYNX_SDRTL_PLAN_WRITES_ENABLED==='true',canQboEdit:false,
    canRoleChange:false,canCreateClient:false,
    reason:'Inline management settings require departmental write authorization; QBO and role edits use independent controls.'
   }}
   else if(path.endsWith('/overview')){
    const month=url.searchParams.get('month')||new Date(now).toISOString().slice(0,7)
    result=await readSdrtlDashboardV2(db,month)
   }
   else if(path.endsWith('/history'))result=await readSdrtlHistory(db)
   else if(path.endsWith('/preferences'))result=await readSdrtlPreferencesV2(db,actor.userId)
   else{
    const schema=await verifiedQboSchema(db)
    if(!schema.ok)return reply({ok:false,error:'QBO schema verification failed'},503)
    result=path.endsWith('/record')?
     await getQboForAdmin(db,url.searchParams.get('id')):
     await listQboForAdmin(db,{query:url.searchParams.get('query')||'',
      offset:url.searchParams.get('offset')||'0',limit:'25'})
   }
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'SDR department service unavailable'},503)}
 }


 // SDR TL QBO delegation is independent of the owner-only Admin Control
 // routes. Source-safe QBO writers and their signed audit are reused.
 if(path.startsWith('/api/lynx-auth/sdrtl/qbo/')){
  if(!SDRTL_QBO_SUFFIXES.includes(path.slice('/api/lynx-auth/sdrtl/qbo/'.length)))
   return reply({ok:false},404)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Slack OTP sign-in required'},401)
   const ownerGrant=await grantedFullAdmin(db,found.row.public_id,
    env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true',true)
   const actor=await authorizeSdrtl(db,found.row.public_id,found.row.slack_member_id,ownerGrant)
   if(!actor)return reply({ok:false,error:'SDR TL access required'},403)
   if(request.method==='POST'){
    const ip=(request.headers.get('CF-Connecting-IP')||'unknown').slice(0,90)
    const limit=await env.LYNX_OTP_RATE_LIMITER!.limit({key:'lynx-sdrtl-qbo:'+ip})
    if(!limit.success)return reply({ok:false,error:'Too many QBO requests'},429)
   }
   const result=await handleSdrtlQbo(db,request,{
    publicId:found.row.public_id,sessionHash:found.hash,
    slackMemberId:found.row.slack_member_id,createdMs:found.row.created_ms
   },env.LYNX_OTP_HASH_SECRET!,env.LYNX_SDRTL_QBO_WRITES_ENABLED==='true',now)
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'SDR TL QBO action unavailable'},503)}
 }


 // SDR/ATL promotions, client creation and reassignment are validated twice:
 // by the OTP-bound LYNX department gate and by CHUCK's canonical business
 // rules. Neither gateway permits arbitrary employee roles or admin grants.
 const orgPaths=new Set(['/api/lynx-auth/sdrtl/org/options',
  '/api/lynx-auth/sdrtl/org/capabilities',
  '/api/lynx-auth/sdrtl/org/preview','/api/lynx-auth/sdrtl/org/apply','/api/lynx-auth/sdrtl/org/save'])
 if(orgPaths.has(path)){
  const isPost=path.endsWith('/preview')||path.endsWith('/apply')||path.endsWith('/save')
  if(request.method!==(isPost?'POST':'GET'))return reply({ok:false},405)
  if(isPost&&!secureOrigin(request))return reply({ok:false,error:'Same-origin request required'},403)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Slack OTP required'},401)
   const owner=await grantedFullAdmin(db,found.row.public_id,
    env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true',true)
   const actor=await authorizeSdrtl(db,found.row.public_id,found.row.slack_member_id,owner)
   if(!actor)return reply({ok:false,error:'SDR TL authority required'},403)
   const fresh=Number.isSafeInteger(found.row.created_ms)&&now>=found.row.created_ms&&
    now-found.row.created_ms<=10*60*1000
   const q=new URL(request.url).searchParams
   if([...q.keys()].length)return reply({ok:false,error:'Unexpected organization query'},400)
   if(path.endsWith('/options')){
    const [employees,accounts]=await Promise.all([
     db.prepare("SELECT member_id,name,role,manager_member_id,updated_at "+
      "FROM org_people WHERE team='SDR' AND active=1 "+
      "AND role IN ('SDR','ATL','TL') ORDER BY role,name LIMIT 150").all(),
     db.prepare('SELECT account,sdr_member_id,atl_member_id,updated_at FROM account_team_mapping '+
      'WHERE active=1 ORDER BY account LIMIT 250').all()
    ])
    const cookie=await refresh(found,env,now)
    if(!cookie)return reply({ok:false,error:'Session expired'},401)
    return reply({ok:true,people:employees.results||[],accounts:accounts.results||[]},
     200,{'Set-Cookie':cookie})
   }
   const status=await adminBridge(env,'sdrtl-status',
    found.row.public_id,found.row.slack_member_id)
   const ready=status.status===200&&status.body.ready===true
   const canWrite=ready&&status.body.writesEnabled===true&&
    env.LYNX_SDRTL_ORG_WRITES_ENABLED==='true'
   const canOnboard=ready&&status.body.onboardingEnabled===true&&
    env.LYNX_SDRTL_ONBOARD_SDR_ENABLED==='true'
   if(path.endsWith('/capabilities')){
    const cookie=await refresh(found,env,now)
    if(!cookie)return reply({ok:false,error:'Session expired'},401)
    return reply({ok:true,previewAvailable:ready,
     canApply:canWrite&&fresh,canOnboard:canOnboard&&fresh,canSave:canWrite,
     writeFlagEnabled:canWrite,requiresFreshOtp:!fresh,
     reason:!ready?'CHUCK department adapter unavailable':
      !canWrite?'Department organizational writes are awaiting release approval':
      !fresh?'Sign in again with Slack OTP to apply changes':
      'Scoped role, account and ownership changes are available'},
     200,{'Set-Cookie':cookie})
   }
   if(!ready)return reply({ok:false,error:'CHUCK department validator unavailable'},503)
   const ip=(request.headers.get('CF-Connecting-IP')||'unknown').slice(0,90)
   const limited=await env.LYNX_OTP_RATE_LIMITER!.limit({key:'lynx-sdrtl-org:'+ip})
   if(!limited.success)return reply({ok:false,error:'Too many management changes'},429)
   if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
    return reply({ok:false,error:'JSON required'},415)
   const raw=await request.text()
   if(raw.length>6000)return reply({ok:false,error:'Request too large'},413)
   let value:unknown
   try{value=JSON.parse(raw)}catch{return reply({ok:false,error:'Invalid JSON'},400)}
   if(!value||typeof value!=='object'||Array.isArray(value))return reply({ok:false,error:'Invalid operation'},400)
   const obj=value as Record<string,unknown>
   const ctx={publicId:found.row.public_id,sessionHash:found.hash}
   // People and Clients tab saves (Karan, 21 Dec 2026): one step, no typed APPLY and no
   // fresh OTP. CHUCK still runs the full scoped preview, then the audited apply with a
   // system reason; the record version guard makes a repeated save a no-op conflict.
   if(path.endsWith('/save')){
    const areas={people:'LYNX People tab',clients:'LYNX Clients tab'} as const
    if(Object.keys(obj).length!==5||!['kind','key','patch','expectedUpdatedAt','area'].every(k=>k in obj)||
     !['person.update','account.update','account.create'].includes(String(obj.kind))||
     (obj.area!=='people'&&obj.area!=='clients'))
     return reply({ok:false,error:'Only department SDR, ATL and client changes can be saved here'},400)
    if(!canWrite)return reply({ok:false,error:'Department operation is not enabled'},403)
    const input={kind:obj.kind,key:obj.key,patch:obj.patch,expectedUpdatedAt:obj.expectedUpdatedAt,reason:areas[obj.area]} as FullInput
    const proposed=await adminBridge(env,'sdrtl-preview',found.row.public_id,found.row.slack_member_id,input)
    if(proposed.status!==200)return reply(proposed.body,proposed.status)
    const requestId=[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,'0')).join('')
    const changed=await adminBridge(env,'sdrtl-apply',found.row.public_id,found.row.slack_member_id,input,requestId)
    if(changed.status!==200)return reply(changed.body,changed.status)
    const cookie=await refresh(found,env,now)
    if(!cookie)return reply({ok:false,error:'Session expired'},401)
    return reply(changed.body,200,{'Set-Cookie':cookie})
   }
   if(path.endsWith('/preview')){
    if(Object.keys(obj).length!==5||!['kind','key','patch','expectedUpdatedAt','reason'].every(k=>k in obj)||
     (obj.kind==='person.access'||obj.kind==='person.login.repair'||obj.kind==='person.insights.access'))
     return reply({ok:false,error:'Only SDR/ATL and SDR client changes allowed'},400)
    const input=obj as FullInput
    const proposed=await adminBridge(env,'sdrtl-preview',
     found.row.public_id,found.row.slack_member_id,input)
    if(proposed.status!==200)return reply(proposed.body,proposed.status)
    const ticket=await issueFullAdminIntent(env.LYNX_OTP_HASH_SECRET!,ctx,input,now)
    let enrollmentCodeSent=false
    if(input.kind==='person.create'&&canOnboard&&fresh){
     const intent=await readFullAdminIntent(env.LYNX_OTP_HASH_SECRET!,ctx,ticket,now)
     if(!intent)return reply({ok:false,error:'Enrollment preview unavailable'},503)
     const enrollment=await adminBridge(env,'sdrtl-enrollment-start',found.row.public_id,found.row.slack_member_id,input,intent.requestId)
     if(enrollment.status!==200)return reply(enrollment.body,enrollment.status)
     if(enrollment.body.enrollmentCodeSent!==true)return reply({ok:false,error:'Enrollment delivery not confirmed'},503)
     enrollmentCodeSent=true
    }
    const cookie=await refresh(found,env,now)
    if(!cookie)return reply({ok:false,error:'Session expired'},401)
    return reply({...proposed.body,ticket,expiresInSeconds:180,enrollmentCodeSent,
     canApply:(input.kind==='person.create'?canOnboard:canWrite)&&fresh},200,{'Set-Cookie':cookie})
   }
   if(!fresh)return reply({ok:false,error:'Fresh Slack OTP required before apply'},403)
   if(Object.keys(obj).some(k=>!['ticket','confirmation','enrollmentCode'].includes(k))||obj.confirmation!=='APPLY'||typeof obj.ticket!=='string')
    return reply({ok:false,error:'Signed preview and APPLY required'},400)
   const verified=await readFullAdminIntent(env.LYNX_OTP_HASH_SECRET!,ctx,obj.ticket,now)
   if(!verified)return reply({ok:false,error:'Preview expired or changed'},403)
   if(['person.access','person.login.repair','person.insights.access'].includes(verified.input.kind))return reply({ok:false,error:'This permission operation requires Super Admin'},403)
   const enrollmentCode=verified.input.kind==='person.create'&&isEnrollmentCode(obj.enrollmentCode)?obj.enrollmentCode:undefined
   if(verified.input.kind==='person.create'?!enrollmentCode:Object.hasOwn(obj,'enrollmentCode'))
    return reply({ok:false,error:'Use only the enrollment confirmation code for Add SDR'},400)
   if(verified.input.kind==='person.create'?!canOnboard:!canWrite)
    return reply({ok:false,error:'Department operation is not enabled'},403)
   const changed=await adminBridge(env,'sdrtl-apply',
    found.row.public_id,found.row.slack_member_id,verified.input,verified.requestId,enrollmentCode)
   if(changed.status!==200)return reply(changed.body,changed.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(changed.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Department organization service unavailable'},503)}
 }

 if(path==='/api/lynx-auth/admin/roster'){
  if(request.method!=='GET')return reply({ok:false},405)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   if(!await grantedAdmin(db,found.row.public_id))
    return reply({ok:false,error:'Administrator access required'},403)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false},401)
   // Zero-mutating administrator visibility: roles and employee statuses.
   // Mapping changes require their own separately audited, step-up gate.
   const entries=await db.prepare(
    'SELECT i.display_name,'+effectiveRoleSql+' AS role,i.active,i.verified_at_utc '+
    'FROM lynx_otp_identities i LEFT JOIN org_people p ON p.member_id=i.slack_member_id '+
    'ORDER BY i.display_name,i.public_id LIMIT 500'
   ).all<{display_name:string;role:string;active:number;verified_at_utc:string}>()
   const people=(entries.results||[]).map(x=>({
    name:x.display_name,role:x.role,active:x.active===1,verifiedAt:x.verified_at_utc
   }))
   const roles={sdr:0,atl:0,tl:0}
   for(const x of people)if(x.active&&x.role in roles)
    roles[x.role as keyof typeof roles]++
   return reply({ok:true,permission:'lynx.admin',readOnly:true,
    activeEmployees:people.filter(x=>x.active).length,roles,people},200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Administration unavailable'},503)}
 }
 if(path==='/api/lynx-auth/admin/control/snapshot'||
    path==='/api/lynx-auth/admin/control/audit'){
  if(request.method!=='GET')return reply({ok:false,error:'Method not allowed'},405)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   if(!await grantedAdmin(db,found.row.public_id)&&
      !await grantedManagementRead(db,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'))
    return reply({ok:false,error:'Administrator access required'},403)
   const viewer=await grantedManagementRead(db,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true')
   const superAdmin=exposed(found.row,false,
    await grantedFullAdmin(db,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'),viewer).superAdmin
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   const result=path.endsWith('/snapshot')
    ?await getAdminControlSnapshot(db,'slack:'+found.row.slack_member_id,{
      canonical:env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true',superAdmin
    })
    :await getAdminControlAudit(db,{superAdmin})
   return reply({...result,viewerMode:viewer},200,{'Set-Cookie':cookie})
  }catch{
   return reply({ok:false,error:'Admin data temporarily unavailable'},503)
  }
 }
 const fullPaths=new Set(['/api/lynx-auth/admin/full/capabilities',
  '/api/lynx-auth/admin/full/preview','/api/lynx-auth/admin/full/apply'])
 if(fullPaths.has(path)){
  const capabilities=path.endsWith('capabilities')
  if(request.method!==(capabilities?'GET':'POST'))return reply({ok:false},405)
  if(!capabilities&&!secureOrigin(request))return reply({ok:false,error:'Forbidden'},403)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   if(!await grantedAdmin(db,found.row.public_id))
    return reply({ok:false,error:'Administrator permission required'},403)
   const canManageGrants=await grantedFullAdmin(db,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true')
   const fresh=Number.isSafeInteger(found.row.created_ms)&&
    now>=found.row.created_ms&&now-found.row.created_ms<=10*60*1000
   if(!capabilities){
    const ip=(request.headers.get('CF-Connecting-IP')||'unknown').slice(0,90)
    const limited=await env.LYNX_OTP_RATE_LIMITER!.limit({key:'lynx-full-admin:'+ip})
    if(!limited.success)return reply({ok:false,error:'Too many admin requests'},429)
   }
   const status=await adminBridge(env,'status',found.row.public_id,found.row.slack_member_id)
   const ready=status.status===200&&status.body.ready===true
   const canWrite=canManageGrants&&ready&&status.body.writesEnabled===true&&
    env.LYNX_ADMIN_FULL_WRITES_ENABLED==='true'
   if(capabilities){
    const cookie=await refresh(found,env,now)
    if(!cookie)return reply({ok:false,error:'Session expired'},401)
    return reply({ok:true,hasFullAccess:canManageGrants,
     canManageGrants,roleEditingReady:canManageGrants&&status.body.roleEditingReady===true,
     previewAvailable:ready,
     canApply:canWrite&&fresh,requiresFreshOtp:!fresh,writeFlagEnabled:canWrite,
     systemFieldsLocked:true,reason:!ready?'CHUCK mapping bridge requires provisioned credentials and audit migration':
      !canWrite?'Reviewed mapping writes are disabled by deployment policy':
      !fresh?'Sign in again with CHUCK OTP to make changes':
      'Signed, audited changes are available'},200,{'Set-Cookie':cookie})
   }
   if(!ready)return reply({ok:false,error:'CHUCK mapping service not ready'},503)
   if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
    return reply({ok:false,error:'Expected JSON'},415)
   const raw=await request.text()
   if(raw.length>6000)return reply({ok:false,error:'Request too large'},413)
   let value:unknown
   try{value=JSON.parse(raw)}catch{return reply({ok:false,error:'Invalid JSON'},400)}
   if(!value||typeof value!=='object'||Array.isArray(value))
    return reply({ok:false,error:'Invalid administrator request'},400)
   const obj=value as Record<string,unknown>
   const ctx={publicId:found.row.public_id,sessionHash:found.hash}
   if(path.endsWith('/preview')){
    if(Object.keys(obj).length!==5||
     !['kind','key','patch','expectedUpdatedAt','reason'].every(x=>x in obj))
     return reply({ok:false,error:'Invalid change request'},400)
    const input=obj as FullInput
    if(['person.access','person.login.repair','person.insights.access'].includes(input.kind)&&!canManageGrants)
     return reply({ok:false,error:'Only Super Admin may perform this operation'},403)
    if(['person.login.repair','person.insights.access'].includes(input.kind)&&(!canWrite||!fresh))return reply({ok:false,error:'This operation requires a fresh Super Admin login and enabled writes'},403)
    const result=await adminBridge(env,'preview',found.row.public_id,found.row.slack_member_id,input)
    if(result.status!==200)return reply(result.body,result.status)
    const ticket=await issueFullAdminIntent(env.LYNX_OTP_HASH_SECRET!,ctx,input,now)
    let enrollmentCodeSent=false,repairCodeSent=false
    if((input.kind==='person.create'||input.kind==='person.login.repair')&&canWrite&&fresh){
     const intent=await readFullAdminIntent(env.LYNX_OTP_HASH_SECRET!,ctx,ticket,now)
     if(!intent)return reply({ok:false,error:'Enrollment preview unavailable'},503)
     const enrollment=await adminBridge(env,'enrollment-start',found.row.public_id,found.row.slack_member_id,input,intent.requestId)
     if(enrollment.status!==200)return reply(enrollment.body,enrollment.status)
     if(input.kind==='person.login.repair'){
      if(enrollment.body.repairCodeSent!==true)return reply({ok:false,error:'Repair delivery not confirmed'},503)
      repairCodeSent=true
     }else{
      if(enrollment.body.enrollmentCodeSent!==true)return reply({ok:false,error:'Enrollment delivery not confirmed'},503)
      enrollmentCodeSent=true
     }
    }
    const cookie=await refresh(found,env,now)
    if(!cookie)return reply({ok:false,error:'Session expired'},401)
    return reply({...result.body,ticket,expiresInSeconds:180,enrollmentCodeSent,repairCodeSent,
     canApply:canWrite&&fresh,requiresConfirmation:true},200,{'Set-Cookie':cookie})
   }
   if(!canManageGrants)return reply({ok:false,error:'Only an approved verified LYNX Super Admin may apply administrative changes'},403)
   if(!canWrite)return reply({ok:false,error:'Full-admin changes are disabled'},503)
   if(!fresh)return reply({ok:false,error:'Fresh CHUCK OTP login required within ten minutes'},403)
   if(Object.keys(obj).some(k=>!['ticket','confirmation','enrollmentCode'].includes(k))||obj.confirmation!=='APPLY'||typeof obj.ticket!=='string')
    return reply({ok:false,error:'Signed preview and APPLY confirmation required'},400)
   const verified=await readFullAdminIntent(env.LYNX_OTP_HASH_SECRET!,ctx,obj.ticket,now)
   if(!verified)return reply({ok:false,error:'Preview expired or session changed; preview again'},403)
   const repair=verified.input.kind==='person.login.repair'
   const needsCode=repair||verified.input.kind==='person.create'
   const enrollmentCode=repair&&isRepairCode(obj.enrollmentCode)||verified.input.kind==='person.create'&&isEnrollmentCode(obj.enrollmentCode)?obj.enrollmentCode as string:undefined
   if(needsCode?!enrollmentCode:Object.hasOwn(obj,'enrollmentCode'))
    return reply({ok:false,error:repair?'Use only the repair confirmation code for this employee':'Use only the enrollment confirmation code for Add SDR'},400)
   if(verified.input.kind==='person.access'&&!canManageGrants)
    return reply({ok:false,error:'Only Super Admin may manage administrator privileges'},403)
   const applied=await adminBridge(env,'apply',found.row.public_id,found.row.slack_member_id,
    verified.input,verified.requestId,enrollmentCode)
   if(applied.status!==200)return reply(applied.body,applied.status)
   // Self-deactivation revokes this OTP session transactionally in CHUCK.
   // Report the successful mutation while clearing the now-invalid cookie.
   if(verified.input.kind==='person.update'&&
      verified.input.key===found.row.slack_member_id&&
      verified.input.patch.active===0)
    return reply(applied.body,200,{'Set-Cookie':clearCookie()})
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(applied.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Administrator operation unavailable'},503)}
 }
 const qboWriteRoutes=new Set([
  '/api/lynx-auth/admin/qbo/edit',
  '/api/lynx-auth/admin/qbo/archive',
  '/api/lynx-auth/admin/qbo/restore',
  '/api/lynx-auth/admin/qbo/restore-preview',
  '/api/lynx-auth/admin/qbo/archived'
 ])
 if(qboWriteRoutes.has(path)){
  // The code may deploy without authorizing ANY QBO mutation.
  if(env.LYNX_QBO_ADMIN_WRITES_ENABLED!=='true')return reply({ok:false},404)
  const archivedList=path.endsWith('/archived')
  if(request.method!==(archivedList?'GET':'POST'))return reply({ok:false},405)
  if(!archivedList&&!secureOrigin(request))return reply({ok:false,error:'Forbidden'},403)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   if(!await grantedAdmin(db,found.row.public_id))
    return reply({ok:false,error:'Administrator permission required'},403)
   const permission=path.endsWith('/edit')?'qbo.records.edit':'qbo.records.delete'
   if(!await grantedQboWrite(db,found.row.public_id,permission))
    return reply({ok:false,error:'QBO write permission required'},403)
   const schema=await verifiedQboSchema(db)
   if(!schema.ok)return reply({ok:false,error:'QBO schema drift; write disabled'},503)
   const ip=(request.headers.get('CF-Connecting-IP')||'unidentified').slice(0,90)
   const limit=await env.LYNX_OTP_RATE_LIMITER!.limit({key:'lynx-qbo-admin:'+ip})
   if(!limit.success)return reply({ok:false,error:'Too many QBO requests'},429)
   let result:{status:number;body:Record<string,unknown>}
   if(archivedList){
    const o=new URL(request.url).searchParams.get('offset')||'0'
    const offset=/^\d{1,4}$/.test(o)?Number(o):0
    result=await listArchivedQbo(db,offset)
   }else{
    const contentType=(request.headers.get('Content-Type')||'').toLowerCase()
    if(!contentType.startsWith('application/json'))
     return reply({ok:false,error:'Expected JSON'},415)
    const raw=await request.text()
    if(raw.length>16000)return reply({ok:false,error:'Request too large'},413)
    let input:unknown
    try{input=JSON.parse(raw)}catch{return reply({ok:false,error:'Invalid JSON'},400)}
    if(!input||typeof input!=='object'||Array.isArray(input))
     return reply({ok:false,error:'Invalid QBO request'},400)
    const v=input as Record<string,unknown>
    const action=path.endsWith('/edit')?'edit':path.endsWith('/archive')?'archive':'restore'
    const ctx={publicId:found.row.public_id,sessionHash:found.hash}
    if(path.endsWith('/restore-preview')){
     const required=['id','archivedAt','reason']
     if(Object.keys(v).length!==required.length||required.some(k=>!(k in v))||
        typeof v.id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/.test(v.id)||
        typeof v.archivedAt!=='string'||v.archivedAt.length>75||
        typeof v.reason!=='string'||v.reason.trim()!==v.reason||
        v.reason.length<12||v.reason.length>500)
      return reply({ok:false,error:'Invalid restore preview'},400)
     if(!await qboAdminWriteReady(db))
      return reply({ok:false,error:'QBO source protection unavailable'},503)
     const saved=await db.prepare('SELECT archived_at FROM qbo_admin_archives '+
      'WHERE record_id=? AND restored_at IS NULL LIMIT 1').bind(v.id)
      .first<{archived_at:string}>()
     if(!saved||saved.archived_at!==v.archivedAt)
      return reply({ok:false,error:'Archived record changed; refresh first'},409)
     const payload={id:v.id,archivedAt:v.archivedAt,reason:v.reason}
     const ticket=await issueQboIntent(env.LYNX_OTP_HASH_SECRET!,ctx,'restore',
      v.id,v.archivedAt,payload,now)
     result={status:200,body:{ok:true,readOnly:true,action:'restore',id:v.id,
      archivedAt:v.archivedAt,reason:v.reason,ticket,expiresInSeconds:180,
      requiresConfirmation:true,applied:false}}
    }else{
     // A signed preview binds the action, version, values, reason and OTP session.
     const keys=action==='edit'?['id','expectedUpdatedAt','patch','reason']:
      action==='archive'?['id','expectedUpdatedAt','reason']:['id','archivedAt','reason']
     const allowed=new Set([...keys,'ticket','confirmation','advancedConfirmation'])
     if(Object.keys(v).some(k=>!allowed.has(k))||keys.some(k=>!(k in v))||
        typeof v.ticket!=='string')
      return reply({ok:false,error:'A verified change preview is required'},403)
     if(action!=='edit'&&'advancedConfirmation' in v)
      return reply({ok:false,error:'Unsupported confirmation'},400)
     const payload=Object.fromEntries(keys.map(k=>[k,v[k]]))
     const ticket=await readQboIntent(env.LYNX_OTP_HASH_SECRET!,ctx,v.ticket,
      action,payload,now)
     const version=action==='restore'?v.archivedAt:v.expectedUpdatedAt
     if(!ticket||ticket.id!==v.id||ticket.version!==version)
      return reply({ok:false,error:'Preview expired or modified; preview again'},403)
     const actor={publicId:found.row.public_id,slackMemberId:found.row.slack_member_id,
      otpCreatedMs:found.row.created_ms}
     const verified={...payload,requestId:ticket.requestId,confirmation:v.confirmation,
      ...(action==='edit'&&'advancedConfirmation' in v?
       {advancedConfirmation:v.advancedConfirmation}:{})}
     result=action==='edit'?await applyQboEdit(db,verified,actor,now):
      action==='archive'?await archiveQbo(db,verified,actor,now):
      await restoreQbo(db,verified,actor,now)
    }
   }
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'QBO operation unavailable'},503)}
 }
 const qboPaths=new Set(['/api/lynx-auth/admin/qbo/search',
  '/api/lynx-auth/admin/qbo/record','/api/lynx-auth/admin/qbo/preview',
  '/api/lynx-auth/admin/qbo/archive-preview','/api/lynx-auth/admin/qbo/capabilities',
  '/api/lynx-auth/admin/qbo/options'])
 if(qboPaths.has(path)){
  const isPreview=path.endsWith('/preview')||path.endsWith('/archive-preview')
  if(request.method!==(isPreview?'POST':'GET'))return reply({ok:false},405)
  if(isPreview&&!secureOrigin(request))return reply({ok:false,error:'Forbidden'},403)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   const managementRead=await grantedManagementRead(db,found.row.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true')
   if(!managementRead&&(!await grantedAdmin(db,found.row.public_id)||
      !await grantedQboRead(db,found.row.public_id)))
    return reply({ok:false,error:'QBO records permission required'},403)
   if(managementRead&&isPreview)
    return reply({ok:false,error:'Read-only management cannot preview changes'},403)
   const schema=await verifiedQboSchema(db)
   if(!schema.ok)return reply({ok:false,error:'QBO schema changed; administrator access paused'},503)
   const query=new URL(request.url).searchParams
   let result:{status:number;body:Record<string,unknown>}
   if(path.endsWith('/capabilities')){
    const enabled=env.LYNX_QBO_ADMIN_WRITES_ENABLED==='true'
    const schemaReady=enabled?await qboAdminWriteReady(db):false
    const fresh=Number.isSafeInteger(found.row.created_ms)&&
     now>=found.row.created_ms&&now-found.row.created_ms<=10*60*1000
    const edit=!managementRead&&enabled&&schemaReady&&fresh&&await grantedQboWrite(db,found.row.public_id,'qbo.records.edit')
    const del=!managementRead&&enabled&&schemaReady&&fresh&&await grantedQboWrite(db,found.row.public_id,'qbo.records.delete')
    result={status:200,body:{ok:true,readOnly:!edit&&!del,
     canEdit:edit,canArchive:del,canRestore:del,
     requiresFreshOtp:!fresh,sourceGuardsReady:schemaReady,
     enabled,reason:!enabled?'QBO writes are not enabled in production':
      !schemaReady?'QBO source protection is not installed':
      !fresh?'Sign in again with a fresh CHUCK OTP to make changes':
      'Permissions are checked server-side'}}
   }
   else if(path.endsWith('/options')){
    if(managementRead)return reply({ok:false,error:'Only verified QBO administrators can view edit choices'},403)
    result={status:200,body:await loadQboEditOptions(db)}
   }
   else if(path.endsWith('/search'))result=await listQboForAdmin(db,{
    query:query.get('query')||'',offset:query.get('offset')||'0',limit:'25'})
   else if(path.endsWith('/record'))result=await getQboForAdmin(db,query.get('id'))
   else{
    const contentType=(request.headers.get('Content-Type')||'').toLowerCase()
    if(!contentType.startsWith('application/json'))
     return reply({ok:false,error:'Expected JSON'},415)
    const raw=await request.text()
    if(raw.length>16384)return reply({ok:false,error:'Preview too large'},413)
    let input:unknown
    try{input=JSON.parse(raw)}catch{return reply({ok:false,error:'Invalid JSON'},400)}
    result=path.endsWith('archive-preview')?
     await previewArchiveQboForAdmin(db,input):await previewQboForAdmin(db,input)
    if(result.status===200){
     const v=input as Record<string,unknown>
     const action=path.endsWith('archive-preview')?'archive':'edit'
     const payload=action==='archive'?
      {id:v.id,expectedUpdatedAt:v.expectedUpdatedAt,reason:v.reason}:
      {id:v.id,expectedUpdatedAt:v.expectedUpdatedAt,patch:v.patch,reason:v.reason}
     const ticket=await issueQboIntent(env.LYNX_OTP_HASH_SECRET!,{
      publicId:found.row.public_id,sessionHash:found.hash
     },action,String(v.id),String(v.expectedUpdatedAt),payload,now)
     result={...result,body:{...result.body,ticket,expiresInSeconds:180}}
    }
   }
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'QBO Records temporarily unavailable'},503)}
 }
 if(path==='/api/lynx-auth/admin/control/preview'){
  if(request.method!=='POST')return reply({ok:false},405)
  if(!secureOrigin(request))return reply({ok:false,error:'Forbidden'},403)
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false,error:'Login required'},401)
   if(!await grantedAdmin(db,found.row.public_id))
    return reply({ok:false,error:'Administrator access required'},403)
   // This endpoint is SELECT-only. Reuse OTP edge limiter to cap abuse.
   const ip=(request.headers.get('CF-Connecting-IP')||'unidentified').slice(0,90)
   const allowed=await env.LYNX_OTP_RATE_LIMITER!.limit({key:'lynx-admin-preview:'+ip})
   if(!allowed.success)return reply({ok:false,error:'Too many previews'},429)
   if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))
    return reply({ok:false,error:'Expected JSON'},400)
   const raw=await request.text()
   if(raw.length>1500)return reply({ok:false,error:'Request too large'},400)
   const input:unknown=JSON.parse(raw)
   const result=await previewAdminChange(db,input,{
    publicId:found.row.public_id,slackMemberId:found.row.slack_member_id,
    sessionHash:found.hash
   },env.LYNX_OTP_HASH_SECRET!,now)
   if(result.status!==200)return reply(result.body,result.status)
   const cookie=await refresh(found,env,now)
   if(!cookie)return reply({ok:false,error:'Session expired'},401)
   return reply(result.body,200,{'Set-Cookie':cookie})
  }catch{return reply({ok:false,error:'Preview unavailable'},503)}
 }
 if(request.method!=='POST')return reply({ok:false},405)
 if(!secureOrigin(request))return reply({ok:false,error:'Forbidden'},403)
 if(path==='/api/lynx-auth/logout'){
  try{
   const token=rawToken(request)
   if(token)await db.prepare('UPDATE lynx_otp_sessions SET revoked_ms=? WHERE token_hash=?')
    .bind(now,await sessionHash(token)).run()
   return reply({ok:true},200,{'Set-Cookie':clearCookie()})
  }catch{
   // A failed database revoke is NOT a verified logout. Clear this browser
   // regardless, but surface the failed server-side revocation.
   return reply({ok:false,error:'Logout unavailable'},503,
    {'Set-Cookie':clearCookie()})
  }
 }
 if(path==='/api/lynx-auth/activity'){
  try{
   const found=await session(request,env,now)
   if(!found)return reply({ok:false},401)
   const cookie=await refresh(found,env,now)
   return cookie?reply({ok:true},200,{'Set-Cookie':cookie}):
    reply({ok:false},401)
  }catch{return reply({ok:false,error:'Login unavailable'},503)}
 }
 // Throttle BOTH starts and guesses at the edge, before any D1 read.
 try{
  const ip=(request.headers.get('CF-Connecting-IP')||'unidentified').slice(0,90)
  const keyValue='lynx-otp:'+(path.endsWith('start')?'start:':'verify:')+ip
  const check=await env.LYNX_OTP_RATE_LIMITER!.limit({key:keyValue})
  if(!check.success)return reply({ok:false,error:'Too many attempts'},429)
 }catch{return reply({ok:false,error:'Login unavailable'},503)}
 if(path==='/api/lynx-auth/start'){
  let input:Record<string,unknown>
  try{input=await body(request,['employeeId'])}
  catch{return reply({ok:false,error:'Invalid request'},400)}
  if(typeof input.employeeId!=='string'||input.employeeId.length<12||
     input.employeeId.length>100)return reply({ok:false,error:'Invalid request'},400)
  if(previewOwnerPublicId&&input.employeeId!==previewOwnerPublicId)return reply({ok:false,error:'Preview owner required'},403)
  // Uniform response avoids signaling which named employees are eligible.
  const publicChallenge=rand(24)
  const started=()=>reply({ok:true,challengeId:publicChallenge,expiresInSeconds:300})
  try{
   const person=await db.prepare(
    'SELECT i.public_id,i.slack_member_id,i.display_name,'+effectiveRoleSql+' AS role,i.active '+
    'FROM lynx_otp_identities i LEFT JOIN org_people p ON p.member_id=i.slack_member_id '+
    'WHERE i.public_id=? AND i.active=1 '+
    'AND (p.member_id IS NULL OR p.active=1) LIMIT 1'
   ).bind(input.employeeId).first<Identity>()
   if(!person||!/^[UW][A-Z0-9]{8,16}$/.test(person.slack_member_id))return started()
   if(person.role==='management'&&!await grantedManagementRead(db,person.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'))return started()
   const rate=await db.prepare(
    'SELECT COUNT(*) AS n,MAX(issued_ms) AS latest FROM lynx_otp_challenges '+
    'WHERE public_id=? AND issued_ms>?'
   ).bind(person.public_id,now-60*60*1000).first<{n:number;latest:number|null}>()
   if(Number(rate?.n||0)>=MAX_SEND_PER_HOUR||
      (rate?.latest&&now-Number(rate.latest)<RESEND_COOLDOWN_MS))return started()
   const otp=randomEightDigits()
   const mac=await codeMac(env.LYNX_OTP_HASH_SECRET!,publicChallenge,person.public_id,otp)
   await db.prepare('UPDATE lynx_otp_challenges SET consumed_ms=? '+
    'WHERE public_id=? AND consumed_ms IS NULL').bind(now,person.public_id).run()
   await db.prepare(
    'INSERT INTO lynx_otp_challenges (challenge_id,public_id,code_mac,issued_ms,'+
    'expires_ms,attempts_left,consumed_ms) VALUES (?,?,?,?,?,?,NULL)'
   ).bind(publicChallenge,person.public_id,mac,now,now+OTP_TTL_MS,CODE_ATTEMPTS).run()
   const delivered=await send(person.slack_member_id,otp).catch(()=>false)
   if(!delivered)await db.prepare(
    'UPDATE lynx_otp_challenges SET consumed_ms=? WHERE challenge_id=? AND consumed_ms IS NULL'
   ).bind(now,publicChallenge).run()
   return started()
  }catch{return started()}
 }
 if(path==='/api/lynx-auth/verify'){
  let input:Record<string,unknown>
  try{input=await body(request,['challengeId','code'])}
  catch{return reply({ok:false,error:'Invalid request'},400)}
  if(typeof input.challengeId!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(input.challengeId)||
   typeof input.code!=='string'||!/^[0-9]{8}$/.test(input.code))
   return reply({ok:false,error:'Invalid code'},401)
  try{
   const challenge=await db.prepare(
    'SELECT c.challenge_id,c.public_id,c.code_mac,c.expires_ms,c.attempts_left,'+
    'i.active,i.slack_member_id,i.display_name,'+effectiveRoleSql+' AS role '+
    'FROM lynx_otp_challenges c JOIN lynx_otp_identities i ON i.public_id=c.public_id '+
    'LEFT JOIN org_people p ON p.member_id=i.slack_member_id '+
    'WHERE c.challenge_id=? AND c.consumed_ms IS NULL '+
    'AND (p.member_id IS NULL OR p.active=1) LIMIT 1'
   ).bind(input.challengeId).first<{
    challenge_id:string;public_id:string;code_mac:string;expires_ms:number
    attempts_left:number;active:number;slack_member_id:string
    display_name:string;role:'sdr'|'atl'|'tl'|'coe'|'coe_atl'|'coe_tl'|'apm'|'pm'|'management'
   }>()
   if(previewOwnerPublicId&&challenge?.public_id!==previewOwnerPublicId)return reply({ok:false,error:'Invalid code'},401)
   if(challenge?.role==='management'&&!await grantedManagementRead(db,challenge.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'))
    return reply({ok:false,error:'Access revoked'},403)
   if(!challenge||challenge.active!==1||challenge.expires_ms<=now||
     challenge.attempts_left<=0)return reply({ok:false,error:'Invalid code'},401)
   const attempt=await db.prepare(
    'UPDATE lynx_otp_challenges SET attempts_left=attempts_left-1 '+
    'WHERE challenge_id=? AND consumed_ms IS NULL AND expires_ms>? AND attempts_left>0'
   ).bind(input.challengeId,now).run()
   if(attempt.meta.changes!==1)return reply({ok:false,error:'Invalid code'},401)
   const match=constantEqual(challenge.code_mac,
    await codeMac(env.LYNX_OTP_HASH_SECRET!,challenge.challenge_id,challenge.public_id,input.code))
   if(!match)return reply({ok:false,error:'Invalid code'},401)
   const consumed=await db.prepare(
    'UPDATE lynx_otp_challenges SET consumed_ms=? '+
    'WHERE challenge_id=? AND consumed_ms IS NULL AND expires_ms>?'
   ).bind(now,input.challengeId,now).run()
   if(consumed.meta.changes!==1)return reply({ok:false,error:'Invalid code'},401)
   const token=rand(32),hash=await sessionHash(token)
   const until=now+OTP_IDLE_MS,absolute=now+OTP_ABSOLUTE_MS
   await db.prepare(
    'INSERT INTO lynx_otp_sessions (token_hash,public_id,created_ms,last_active_ms,'+
    'idle_expires_ms,absolute_expires_ms,revoked_ms) VALUES (?,?,?,?,?,?,NULL)'
   ).bind(hash,challenge.public_id,now,now,until,absolute).run()
   return reply({ok:true,user:exposed(challenge,
    await grantedAdmin(db,challenge.public_id),
    await grantedFullAdmin(db,challenge.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'),
     await grantedManagementRead(db,challenge.public_id,env.CHUCK_CANONICAL_OPS_READS_ENABLED==='true'))},200,
    {'Set-Cookie':authCookie(token,OTP_IDLE_MS/1000)})
  }catch{return reply({ok:false,error:'Login unavailable'},503)}
 }
 return reply({ok:false},404)
}
