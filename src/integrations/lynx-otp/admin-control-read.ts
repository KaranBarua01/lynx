/**
 * Read-only Admin Control data projection over existing CHUCK D1 mappings.
 *
 * Caller MUST authenticate a non-expired LYNX OTP session AND check a live
 * lynx.admin D1 grant before invoking either query. No writes, no inferred
 * employee attribution, no privileged Domain Engine operator impersonation.
 * These are fixed SELECT queries only; personal record visibility is gated
 * in the owning Worker, not the React dashboard.
 */
type Row=Record<string,unknown>
const accountSql=
 'SELECT account,coe_member_id,sdr_member_id,apm_member_id,pm_member_id,atl_member_id,'+
 'atl_name,sagi_workspace_label,active,updated_at '+
 'FROM account_team_mapping ORDER BY account LIMIT 601'
const peopleSql=
 'SELECT member_id,name,email,team,role,manager_member_id,active,updated_at '+
 'FROM org_people ORDER BY team,role,name LIMIT 501'
const sdrSql=
 'SELECT sdr_member_id,sdr_name,sdr_email,atl_member_id,atl_name,atl_email,'+
 'tl_member_id,tl_name,active,updated_at '+
 'FROM sdr_reporting_mapping ORDER BY sdr_name LIMIT 601'
// CAN Stage 2: numeric relationship projection for Admin Control.
 // Only SAGI's source-specific workspace label remains on the legacy account
 // table during this transition. The authorization grants are unchanged.
// Admin-display-only projection preserves unresolved labels for review.
 // It must NEVER be consulted for account authorization or privilege grants.
const accountCanonicalSql =
 'SELECT account,coe_member_id,sdr_member_id,apm_member_id,pm_member_id,'+
 'atl_member_id,atl_name,sagi_workspace_label,active,updated_at '+
 'FROM v_canonical_admin_account_display_only ORDER BY account LIMIT 601'
const peopleCanonicalSql =
 'SELECT member_id,name,email,team,role,manager_member_id,active,updated_at '+
 'FROM v_canonical_org_people_current ORDER BY team,role,name LIMIT 501'
const sdrCanonicalSql =
 'SELECT sdr_member_id,sdr_name,sdr_email,atl_member_id,atl_name,atl_email,'+
 'tl_member_id,tl_name,active,updated_at '+
 'FROM v_canonical_sdr_reporting_current ORDER BY sdr_name LIMIT 601'
const accessRolesSql=
 'SELECT p.member_id,'+
 "CASE WHEN g.public_id IS NOT NULL AND g.revoked_at_utc IS NULL AND "+
 "a.public_id IS NOT NULL AND a.revoked_at_utc IS NULL THEN 'SUPER_ADMIN' "+
 "WHEN a.public_id IS NOT NULL AND a.revoked_at_utc IS NULL THEN 'ADMIN' "+
 "ELSE 'NONE' END AS accessRole,"+
 "v.updated_at_utc AS accessVersion,"+
 "CASE WHEN i.public_id IS NOT NULL AND i.active=1 AND i.verified_at_utc IS NOT NULL "+
 "AND length(trim(i.verified_by))>0 THEN 1 ELSE 0 END AS otpReady,"+
 "CASE WHEN i.public_id IS NULL THEN 'MISSING' WHEN i.active=0 THEN 'DISABLED' ELSE 'PRESENT' END AS loginIdentityStatus "+
 'FROM org_people p '+
 'LEFT JOIN lynx_otp_identities i ON i.slack_member_id=p.member_id '+
 "LEFT JOIN lynx_otp_access_grants a ON a.public_id=i.public_id AND a.permission='lynx.admin' "+
 'LEFT JOIN lynx_admin_full_grants g ON g.public_id=i.public_id '+
 'LEFT JOIN lynx_admin_role_versions v ON v.member_id=p.member_id '+
 'ORDER BY p.team,p.role,p.name LIMIT 501'
const accessRolesCanonicalSql =
 accessRolesSql.replace('FROM org_people p ','FROM v_canonical_org_people_current p ')
// Stage 3: one read model over new admin_event_log_v1 plus immutable legacy mapping_audit_log.
// No raw legacy LYNX/Domain audit table lookups; view presence is required.
// Audit sources only Super Admins may list (CHUCK_ANONYMOUS: Karan, 22 Dec 2026). The rows stay
// in the append-only ledger; everyone else gets them filtered out of lists and counts here.
export const SUPER_ADMIN_ONLY_AUDIT_SOURCES=Object.freeze(['CHUCK_ANONYMOUS'])
const restrictedSql=SUPER_ADMIN_ONLY_AUDIT_SOURCES.map(x=>"'"+x+"'").join(',')
const unifiedAuditSql=(superAdmin:boolean)=>
 'SELECT v.event_id,v.request_id,v.actor_member_id,v.entity_type,v.entity_key,'+
 'v.action,v.source_system,v.before_json,v.after_json,v.reason,v.recorded_at_utc '+
 'FROM v_admin_history_unified_v1 v '+
 "WHERE (v.source_system<>'LEGACY_MAPPING' OR NOT EXISTS ("+
 'SELECT 1 FROM admin_event_log_v1 e WHERE e.request_id=v.request_id '+
 'AND e.event_sequence=v.event_sequence)) '+
 (superAdmin?'':'AND v.source_system NOT IN ('+restrictedSql+') ')+
 'ORDER BY v.recorded_at_utc DESC,v.event_id DESC LIMIT 121'
async function adminEventCount(db:D1Database,superAdmin:boolean){
 const row=await db.prepare('SELECT COUNT(*) AS n FROM admin_event_log_v1'+
  (superAdmin?'':' WHERE source_system NOT IN ('+restrictedSql+')')).first<{n:number}>()
 return Number(row?.n||0)
}
async function rows(db:D1Database,sql:string):Promise<Row[]>{
 const output=await db.prepare(sql).all<Row>()
 if(!output.success)throw Error('Database query failed')
 return output.results||[]
}
async function count(db:D1Database,table:
 'account_team_mapping'|'org_people'|'sdr_reporting_mapping'|'v_canonical_account_team_current'|'v_canonical_org_people_current'|'v_canonical_sdr_reporting_current'|'mapping_audit_log'){
 const row=await db.prepare('SELECT COUNT(*) AS n FROM '+table).first<{n:number}>()
 return Number(row?.n||0)
}
const short=(a:Row[],cap:number)=>a.slice(0,cap)
const bool=(n:unknown)=>Number(n)===1
function jsonValue(raw:unknown):Record<string,unknown>|null{
 if(typeof raw!=='string')return null
 try{
  const value:unknown=JSON.parse(raw)
  return value&&typeof value==='object'&&!Array.isArray(value)
   ?value as Record<string,unknown>:null
 }catch{return null}
}
type KnownTable='admin_event_log_v1'|'mapping_audit_log'|
 'lynx_otp_identities'|'lynx_otp_access_grants'|'lynx_admin_full_grants'|
 'lynx_admin_role_versions'|'lynx_insights_access_overrides'
async function hasTable(db:D1Database,table:KnownTable){
 return Boolean(await db.prepare(
  "SELECT name FROM sqlite_master WHERE type='table' AND name=?"
 ).bind(table).first())
}
async function hasUnifiedAuditView(db:D1Database){
 return Boolean(await db.prepare(
  "SELECT name FROM sqlite_master WHERE type='view' AND name='v_admin_history_unified_v1'"
 ).first())
}
function fromUnifiedAudit(row:Row){
 const legacy=row.source_system==='LEGACY_MAPPING'
 const before=jsonValue(row.before_json)
 const after=jsonValue(row.after_json)
 const field=String(before?.field||after?.field||'field')
 return {
  eventId:String(row.event_id||''),operatorId:String(row.actor_member_id||''),
  entity:String(row.entity_type||''),key:String(row.entity_key||''),
  action:String(row.action||''),
  before:legacy?{[field]:before?.raw_value??null}:before,
  after:legacy?{[field]:after?.raw_value??null}:after,
  reason:legacy?null:String(row.reason||''),
  at:String(row.recorded_at_utc||''),
  source:legacy?'mapping_audit_log' as const:'admin_event_log_v1' as const
 }
}
export async function getAdminControlSnapshot(db:D1Database,operatorId:string,
 {canonical=false,superAdmin=false}:{canonical?:boolean,superAdmin?:boolean}={}){
 const [accountRows,peopleRows,sdrRows,allAccounts,allPeople,allSdrs,hasAudit,hasMappingAudit]=
  await Promise.all([
   rows(db,canonical?accountCanonicalSql:accountSql),
   rows(db,canonical?peopleCanonicalSql:peopleSql),
   rows(db,canonical?sdrCanonicalSql:sdrSql),
   count(db,canonical?'v_canonical_account_team_current':'account_team_mapping'),
   count(db,canonical?'v_canonical_org_people_current':'org_people'),
   count(db,canonical?'v_canonical_sdr_reporting_current':'sdr_reporting_mapping'),
   hasTable(db,'admin_event_log_v1'),
   hasTable(db,'mapping_audit_log')
  ])
 const accounts=short(accountRows,600)
 const roleTables:KnownTable[]=['lynx_otp_identities','lynx_otp_access_grants',
  'lynx_admin_full_grants','lynx_admin_role_versions']
 const roleReady=(await Promise.all(roleTables.map(t=>hasTable(db,t)))).every(Boolean)
 const roleRows=roleReady?await rows(db,canonical?accessRolesCanonicalSql:accessRolesSql):[]
 const byMember=new Map(roleRows.map(x=>[String(x.member_id||''),x]))
 const insightsReady=await hasTable(db,'lynx_insights_access_overrides')
 const insightsRows=insightsReady?await rows(db,'SELECT member_id,scope,atl_member_id,updated_at_utc FROM lynx_insights_access_overrides ORDER BY member_id LIMIT 501'):[]
 const insightsByMember=new Map(insightsRows.map(x=>[String(x.member_id||''),x]))
 const people:Row[]=short(peopleRows,500).map(person=>{
  const access=byMember.get(String(person.member_id||''))
  const accessRole=roleReady?String(access?.accessRole||'NONE'):'UNAVAILABLE'
  const operationalRole=String(person.role||'')
  const insight=insightsByMember.get(String(person.member_id||''))
  return {...person,insightsScope:insightsReady?String(insight?.scope||'DEFAULT'):'UNAVAILABLE',insightsAtlMemberId:insight?.atl_member_id??null,insightsAccessVersion:insight?.updated_at_utc??null,accessRole,accessVersion:access?.accessVersion??null,
   otpReady:Number(access?.otpReady)===1,
   loginIdentityStatus:roleReady&&access?String(access.loginIdentityStatus||'UNKNOWN'):'UNKNOWN',
   roles:[operationalRole,...(['ADMIN','SUPER_ADMIN'].includes(accessRole)?[accessRole]:[])]
   }
 })
 const sdrs=short(sdrRows,600)
 const atls=people.filter(x=>x.role==='ATL'&&bool(x.active))
  .map(x=>({memberId:x.member_id,name:x.name}))
 const [auditTotal,mappingAuditTotal]=await Promise.all([
  hasAudit?adminEventCount(db,superAdmin):Promise.resolve(null),
  hasMappingAudit?count(db,'mapping_audit_log'):Promise.resolve(null)
 ])
 return {
  ok:true as const,operatorId,role:'admin' as const,ownAtl:null,
  source:'injcoedb',readOnly:true as const,
  accounts,people,sdrs,atls,
  dualRoleSchemaReady:roleReady,
  stats:{
   totalAccounts:allAccounts,totalPeople:allPeople,totalSdrMappings:allSdrs,
   activeAccounts:accounts.filter(x=>bool(x.active)).length,
   unmappedAccounts:accounts.filter(x=>!x.atl_member_id).length,
   unmappedSdrs:sdrs.filter(x=>!x.atl_member_id).length,
   auditEvents:auditTotal,mappingHistoryEvents:mappingAuditTotal,
   auditAvailable:hasAudit,mappingHistoryAvailable:hasMappingAudit,
   accountListTruncated:allAccounts>accounts.length,
   peopleListTruncated:allPeople>people.length,
   sdrListTruncated:allSdrs>sdrs.length
  }
 }
}
export async function getAdminControlAudit(db:D1Database,{superAdmin=false}:{superAdmin?:boolean}={}){
 const [hasAdmin,hasMapping,ready]=await Promise.all([
  hasTable(db,'admin_event_log_v1'),hasTable(db,'mapping_audit_log'),
  hasUnifiedAuditView(db)
 ])
 if(!ready||!hasAdmin||!hasMapping)return {
  ok:true as const,readOnly:true as const,auditAvailable:false,
  mappingHistoryAvailable:hasMapping,events:[],auditCount:null,
  mappingHistoryCount:null,historyTruncated:false
 }
 const [raw,adminCount,mappingCount]=await Promise.all([
  rows(db,unifiedAuditSql(superAdmin)),adminEventCount(db,superAdmin),
  count(db,'mapping_audit_log')
 ])
 const events=short(raw,120).map(fromUnifiedAudit)
 return {ok:true as const,readOnly:true as const,auditAvailable:true,
  mappingHistoryAvailable:true,events,auditCount:adminCount,
  mappingHistoryCount:mappingCount,
  historyTruncated:(adminCount+mappingCount)>events.length}
}
