/** LYNX Campaign Launcher. One append-only audit + typed-record table.
 *  Uses the existing revocable OTP session and injcoedb; no new Worker.
 *  No R2 bucket is created here: CAMPAIGN_ARCHIVE_BUCKET is an OPTIONAL future binding.
 */
import {currentLynxCampaignSession,type OtpEnv} from '../lynx-otp/gateway.ts';
import {CAMPAIGN_TASKS,LIST_APPROVAL_NOT_REQUIRED,isPortfolioManager,defaultCampaignTaskOwner,campaignBaseId,campaignCandidate,dateShift,numericId,storagePrefix,taskTransition,validDate,istParts,campaignVisibility,campaignClientRegisterQuery,type TaskState} from './campaign-core.ts';

import {normalizeBrief,normalizeScript,legacyBrief,SCRIPT_KINDS,type Brief,type ScriptKind} from './campaign-content.ts';
import {campaignIntelligenceGaps} from './campaign-intelligence-import.ts';

import {handleCampaignEvidence,verifiedWorkflowWorkbooks,verifiedScheduleWorkbooks} from './campaign-evidence.ts';
import {activityEditorGuard,activityTotals,parseActivityInput,readActivity} from './campaign-activity.ts';
import {CONTENT_CHECKPOINTS,ownsResponsibility,isCampaignCollaborator,collaboratorClientPredicate,campaignCollaboratorGuard,sharedCampaignTaskGuard,contentRights,resolveBriefScope,respectsBriefScope,checkpointCodes,type ContentCheckpoint} from './campaign-collaboration.ts';
import {completionGate,validatedCompletion,workflowOverview,workflowDigest,signWorkflow,launchReadinessWarnings,type WorkflowInput,type CompletionInput,type ReviewDecision} from './campaign-workflow.ts';
import {handleCampaignAdmin,isSimulation} from './campaign-admin.ts';
import {isResearchRole,canUseResearchRegister,researchClientScope,researchScopeIncludes,parseResearchQuery,researchRegisterQuery,RESEARCH_PAGE_SIZE} from './campaign-research.ts';
import type {OperationsPilotEnv} from './private-gateway.ts';
import {parseScheduleConfig,prepareWeeklyCreation,hasScheduleV2,hasFixedWeekly,weeklyPermissions,weeklyLaunchReadiness,getScheduleDetail,mutateSchedule,readCoeScheduleRegister,type FirstDeliveryGate} from './campaign-scheduling-api-v2.ts';
import {shiftBusiness,projectedTaskDates,anchorWeeklyLaunch,type Cycle,type Delivery,type WorkbookReceipt} from './campaign-schedule-v2.ts';
import {storeCampaignDocument} from './campaign-documents-v2.ts';
import {legacyMutation,legacyView,applyLegacy} from './campaign-continuation.ts';
import {readCampaignCycles,type ScheduleGate} from './campaign-schedule-store-v2.ts';
import {slackDeliveryRows,slackDeliveryReviewRows,slackWorkbookReceiptMatches,type SlackWorkbookSource} from './campaign-slack-deliveries.ts';
import {SLACK_CAMPAIGN_PATH,isSlackCampaignCode,slackCampaignOpen,isSlackResearchRole,slackCampaignAuthorized,slackPilotUser,validSlackCampaignId,parseSlackTaskSubmission,slackCampaignUrl,type SlackCampaignEnv} from './campaign-slack-contract.ts';
export type CampaignEnv=OtpEnv&OperationsPilotEnv&SlackCampaignEnv&{
 LYNX_CAMPAIGNS_ENABLED?:string;
 LYNX_CAMPAIGNS_WRITES_ENABLED?:string;
 CAMPAIGN_ARCHIVE_BUCKET?:R2Bucket;
 // Campaign-by-campaign opt-in pilot; explicit false is the emergency stop.
 LYNX_CAMPAIGN_SCHEDULING_V2_ENABLED?:string;
};
type Actor={user_id:number;display_name:string;role:string;slack_member_id:string;operationalRole?:string;slackAssignedOnly?:boolean;slackReceipt?:{id:string;fingerprint:string}};
// Full administration is a separate capability. Ordinary task submissions
// must use the employee's verified live role, never the admin override.
function operationalActor(actor:Actor):Actor{
 return actor.role==='super_admin'&&actor.operationalRole&&roles.has(actor.operationalRole)?{...actor,role:actor.operationalRole}:actor;
}
type BaseRow={
 record_id:string;campaign_id:string;client_id:number;record_type:string;title:string;
 owner_user_id:number|null;status:string;due_date:string|null;payload_json:string;
 record_version:number;created_by_user_id:number;updated_by_user_id:number|null;
 created_at_utc:string;updated_at_utc:string;owner_name?:string|null;client_name?:string|null;
 tasks_total?:number;tasks_completed?:number;tasks_pending?:number;tasks_overdue?:number;tasks_blocked?:number;tasks_unassigned?:number;
};
type TeamRow={responsibility:string;user_id:number;role:string|null;evidence_status:string|null};
type ClientRow={client_id:number;client_name:string;coe_name?:string|null;atl_name?:string|null};
const roles=new Set(['coe','coe_atl','coe_tl','atl','tl','pm','apm','sdr']);
const campaignCreatorRoles=new Set(['coe_atl','coe_tl','atl','tl','pm','apm','sdr','super_admin']);
// Owner-approved campaign-only PM portfolio access. Other roles retain verified
// assignment/reporting scope. Active client_registry is the eligibility source.
/** Authorized IDs are passed as one JSON parameter to stay within hosted D1's SQL variable budget. */
export async function campaignClientOptions(db:D1Database,ids:number[]):Promise<ClientRow[]>{
 if(!ids.length)return [];
 const rows=await db.prepare(
  'SELECT c.client_id,COALESCE(c.display_name,c.account_key) AS client_name, '+
  "(SELECT u.display_name FROM v_client_team_assignment_rows a JOIN user_registry u ON u.user_id=a.user_id "+
  "AND u.operational_active=1 WHERE a.client_id=c.client_id AND a.responsibility='COE' "+
  'AND a.effective_to_utc IS NULL ORDER BY a.client_assignment_id DESC LIMIT 1) AS coe_name, '+
  "(SELECT u.display_name FROM v_client_team_assignment_rows a JOIN user_registry u ON u.user_id=a.user_id "+
  "AND u.operational_active=1 WHERE a.client_id=c.client_id AND a.responsibility='ATL' "+
  'AND a.effective_to_utc IS NULL ORDER BY a.client_assignment_id DESC LIMIT 1) AS atl_name '+
  'FROM client_registry c '+
  'WHERE c.operational_active=1 AND c.client_id IN (SELECT value FROM json_each(?)) ORDER BY lower(c.account_key)'
 ).bind(JSON.stringify(ids)).all<ClientRow>();
 if(!rows.success)throw Error('Campaign client options unavailable');
 return rows.results;
}

export async function readableClientIds(db:D1Database,actor:Actor):Promise<number[]>{
 if(isResearchRole(actor.role)){const scope=researchClientScope(actor);const r=await db.prepare(scope.sql+' ORDER BY 1').bind(...scope.params).all<{client_id:number}>();if(!r.success)throw Error('COE scope unavailable');return r.results.map(x=>x.client_id)}
 if(actor.role==='super_admin'||isPortfolioManager(actor.role)){
  const rows=await db.prepare(
   'SELECT c.client_id FROM client_registry c WHERE c.operational_active=1 ORDER BY c.client_id'
  ).all<{client_id:number}>();
  return (rows.results||[]).map(x=>x.client_id);
 }
 if(actor.role==='sdr'||actor.role==='apm'){
  const scope=collaboratorClientPredicate(actor);
  const rows=await db.prepare("SELECT c.client_id FROM client_registry c WHERE c.operational_active=1 AND ("+scope.sql+") ORDER BY c.client_id").bind(...scope.args).all<{client_id:number}>();
  if(!rows.success)throw Error('Campaign client scope unavailable');
  return rows.results.map(x=>x.client_id);
 }
 const responsibility=actor.role.startsWith('coe')?'COE':
  ['atl','tl'].includes(actor.role)?'ATL':'APM';
 const directOnly=['coe','apm'].includes(actor.role);
 const managerCondition=directOnly?'a.user_id=?':`(
   a.user_id=?
   OR EXISTS(SELECT 1 FROM user_reporting_lines l WHERE
    l.user_id=a.user_id AND l.manager_user_id=? AND
    l.effective_to_utc IS NULL AND l.evidence_status!='CONFLICT_REVIEW')
   OR EXISTS(SELECT 1 FROM user_reporting_lines l
    JOIN user_reporting_lines parent ON parent.user_id=l.manager_user_id
    WHERE l.user_id=a.user_id AND l.effective_to_utc IS NULL
    AND l.evidence_status!='CONFLICT_REVIEW'
    AND parent.manager_user_id=? AND parent.effective_to_utc IS NULL
    AND parent.evidence_status!='CONFLICT_REVIEW')
  )`;
 const query=db.prepare(
  "SELECT DISTINCT c.client_id FROM client_registry c "+
  "JOIN v_client_team_assignment_rows a ON a.client_id=c.client_id AND a.effective_to_utc IS NULL "+
  "JOIN user_registry assignee ON assignee.user_id=a.user_id AND assignee.operational_active=1 "+
  "WHERE c.operational_active=1 AND a.responsibility=? AND "+managerCondition+" ORDER BY c.client_id"
 );
 const result=await (directOnly?query.bind(responsibility,actor.user_id):
  query.bind(responsibility,actor.user_id,actor.user_id,actor.user_id)).all<{client_id:number}>();
 const ids=(result.results||[]).map(c=>c.client_id);

 return ids;
}
async function isCampaignTeamManager(db:D1Database,actor:Actor,clientId:number):Promise<boolean>{
 if(!campaignCreatorRoles.has(actor.role))return false;
 return (await readableClientIds(db,actor)).includes(clientId);
}
export async function canReadCampaign(db:D1Database,actor:Actor,root:BaseRow):Promise<boolean>{
 if(actor.role==='super_admin')return true;
 if(root.status==='ARCHIVED'||isSimulation(root))return false;
 if(isPortfolioManager(actor.role)||actor.role==='sdr')return (await readableClientIds(db,actor)).includes(root.client_id);
 if(isResearchRole(actor.role))return researchScopeIncludes(db,actor,root.client_id);
 if(actor.user_id===root.owner_user_id||
  (await readableClientIds(db,actor)).includes(root.client_id))return true;
 const task=await db.prepare(
  "SELECT 1 AS allowed FROM campaign_records "+
  "WHERE campaign_id=? AND record_type='TASK' AND owner_user_id=? LIMIT 1"
 ).bind(root.campaign_id,actor.user_id).first<{allowed:number}>();
 return task?.allowed===1;
}
const pathPattern=/^\d+-\d{2}-\d{2}-\d{4}(?:-\d{2})?$/;
const output=(data:unknown,status=200)=>Response.json(data,{
 status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
});
const fail=(error:string,status:number)=>output({ok:false,error},status);
type FailureReference={reference:string;category:string};
/** Never log campaign text, bound values, credentials or request bodies. */
function campaignFailure(stage:string,error:unknown):FailureReference{
 const message=error instanceof Error?error.message:String(error);
 const category=/subrequest|too many (queries|requests)|query limit/i.test(message)?'REQUEST_LIMIT':/timeout|timed out|deadline/i.test(message)?'TIMEOUT':/D1|SQLite|database/i.test(message)?'DATABASE':/fetch|network|upstream/i.test(message)?'UPSTREAM':'UNEXPECTED';
 const reference=crypto.randomUUID();
 console.error(JSON.stringify({event:'LYNX_CAMPAIGN_FAILURE',stage,reference,category}));
 return {reference,category};
}
/** Await delegated handlers here so rejected promises cannot escape as HTML. */
export async function campaignApiBoundary(action:()=>Promise<Response>):Promise<Response>{
 try{return await action()}catch(error){
  const diagnostic=campaignFailure('request',error);
  return output({ok:false,error:'Campaign service temporarily unavailable. Refresh to verify the latest saved state.',errorCode:'CAMPAIGN_UNAVAILABLE',...diagnostic},503);
 }
}
const json=(s:string):Record<string,unknown>=>{
 try{const v:unknown=JSON.parse(s);return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{}}
 catch{return{}}
};
const display=(r:BaseRow)=>({...r,payload:json(r.payload_json),payload_json:undefined});
const isText=(x:unknown,max:number,min=0):x is string=>typeof x==='string'&&x.trim().length>=min&&x.length<=max;
const allowedOrigin=(req:Request)=>{
 const origin=req.headers.get('Origin'),u=new URL(req.url);
 return u.protocol==='https:'&&origin===u.origin&&
  req.headers.get('Sec-Fetch-Site')!=='cross-site'&&req.headers.get('Sec-Fetch-Site')!=='same-site';
};
async function readBody(req:Pick<Request,'headers'|'text'>,maxLength=12000):Promise<Record<string,unknown>|null>{
 if(!(req.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return null;
 const len=Number(req.headers.get('Content-Length')||0);
 if(len>maxLength*4)return null;
 try{
  const raw=await req.text();if(raw.length>maxLength)return null;
  const value:unknown=JSON.parse(raw);
  return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
 }catch{return null}
}
async function getActor(request:Request,env:CampaignEnv):Promise<Actor|null>{
 if(!env.injcoedb)return null;
 const session=await currentLynxCampaignSession(request,env);
 if(!session)return null;
 const {role,hash,adminGrant}=session;
 if(!hash||!role||(!roles.has(role)&&!adminGrant))return null;
 const row=await env.injcoedb.prepare(
  'SELECT u.user_id,u.display_name,u.slack_member_id,u.primary_role_code FROM lynx_otp_sessions s '+
  'JOIN lynx_otp_identities i ON i.public_id=s.public_id AND i.active=1 '+
  'JOIN user_registry u ON u.slack_member_id=i.slack_member_id AND u.operational_active=1 '+
  'WHERE s.token_hash=? AND s.revoked_ms IS NULL LIMIT 1'
 ).bind(hash).first<{user_id:number;display_name:string;slack_member_id:string;primary_role_code:string|null}>();
 if(!row||!numericId(row.user_id)||(!adminGrant&&row.primary_role_code!==role.toUpperCase()))return null;
 return {user_id:row.user_id,display_name:row.display_name,slack_member_id:row.slack_member_id,role:adminGrant?'super_admin':role,...(adminGrant&&roles.has(role)&&row.primary_role_code===role.toUpperCase()?{operationalRole:role}:{})};
}
async function loadRoot(db:D1Database,id:string):Promise<BaseRow|null>{
 return db.prepare("SELECT r.*,u.display_name owner_name,coalesce(c.display_name,c.account_key) client_name FROM campaign_records r JOIN client_registry c ON c.client_id=r.client_id LEFT JOIN user_registry u ON u.user_id=r.owner_user_id WHERE r.record_type='CAMPAIGN' AND r.record_id=? LIMIT 1").bind(id).first<BaseRow>();
}
async function activeClient(db:D1Database,id:number):Promise<ClientRow|null>{
 return db.prepare(
  'SELECT c.client_id,COALESCE(c.display_name,c.account_key) AS client_name '+
  'FROM client_registry c WHERE c.operational_active=1 AND c.client_id=? LIMIT 1'
 ).bind(id).first<ClientRow>();
}
const istDay=()=>{const {year,month,day}=istParts(new Date());return [year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-')};
const workflowRows="(record_type='TASK' OR (record_type='METRIC' AND status='LINKED' AND json_extract(payload_json,'$.evidenceKind')='WORKBOOK'))";
/** All task and active workbook rows (not the truncated display/history register).
 * All script writes increment the campaign root version. The root plus this
 * exact D1 row snapshot is the compare-and-set boundary for a completion. */
async function loadWorkflow(db:D1Database,root:BaseRow,env:CampaignEnv,verifyWorkbooks=false){
 const p=json(root.payload_json),raw=currentBrief(root);
 let brief:Record<string,unknown>={},briefVersion=0;
 if(raw.briefVersion>0)try{brief=normalizeBrief(raw.brief) as unknown as Record<string,unknown>;briefVersion=raw.briefVersion}catch{/* incomplete or malformed legacy brief */}
 // Read tasks and the latest two published artifacts in one D1 snapshot.
 // Use literal prefixes: hosted D1 rejects long LIKE patterns on suffixed IDs.
 const scriptSelection="SELECT * FROM campaign_records WHERE campaign_id=? AND client_id=? AND record_type='DOCUMENT' AND status='PUBLISHED' AND instr(record_id,?)=1 ORDER BY CAST(json_extract(payload_json,'$.revision') AS INTEGER) DESC,record_id DESC LIMIT 1";
 const snapshot=await db.prepare("WITH workflow_snapshot AS (SELECT * FROM campaign_records WHERE campaign_id=? AND client_id=? AND "+workflowRows+" ORDER BY record_id LIMIT 2001), email_snapshot AS ("+scriptSelection+"), call_snapshot AS ("+scriptSelection+") SELECT * FROM workflow_snapshot UNION ALL SELECT * FROM email_snapshot UNION ALL SELECT * FROM call_snapshot")
  .bind(root.campaign_id,root.client_id,root.campaign_id,root.client_id,root.campaign_id+':DOCUMENT:CONTENT:EMAIL_SEQUENCE:',root.campaign_id,root.client_id,root.campaign_id+':DOCUMENT:CONTENT:CALL_PLAYBOOK:').all<BaseRow>();
 if(!snapshot.success)throw Error('Workflow evidence scan incomplete');
 const rows=snapshot.results.filter(r=>r.record_type!=='DOCUMENT');
 const documents=snapshot.results.filter(r=>r.record_type==='DOCUMENT');
 if(rows.length>2000)throw Error('Workflow evidence scan incomplete');
 const tasks=rows.filter(r=>r.record_type==='TASK').map(r=>{const p=json(r.payload_json);return {id:r.record_id,code:String(p.taskCode||''),status:r.status,version:r.record_version,receipt:p.workflowReceipt}});
 const links=rows.filter(r=>r.record_type==='METRIC'&&(!hasScheduleV2(root)||json(r.payload_json).initialHandoff===true)).map(r=>({record_id:r.record_id,record_version:r.record_version,sourceId:Number(json(r.payload_json).sourceId)})).filter(r=>numericId(r.sourceId));
 const script=(kind:ScriptKind)=>{
  const row=documents.find(r=>r.record_id.startsWith(root.campaign_id+':DOCUMENT:CONTENT:'+kind+':'));if(!row||!briefVersion)return null;
  const data=json(row.payload_json);
  if(data.kind!==kind||!Number.isSafeInteger(data.briefVersion)||Number(data.briefVersion)<1||Number(data.briefVersion)>briefVersion)return null;
  try{normalizeScript(kind,data.content,true);return {id:row.record_id,version:row.record_version}}catch{return null}
 };
 const workbooks=verifyWorkbooks?await verifiedWorkflowWorkbooks(env,root,links):links.map(r=>({id:r.record_id,version:r.record_version}));
 const state:WorkflowInput={brief,briefVersion,tasks,workbooks,email:script('EMAIL_SEQUENCE'),call:script('CALL_PLAYBOOK'),actualLaunchDate:validDate(p.actualLaunchDate)?p.actualLaunchDate:null,today:istDay(),...(hasScheduleV2(root)?{reviewDates:Object.fromEntries((p.scheduleV2 as Cycle).reviews.map(r=>[r.id.endsWith(':REVIEW:REVIEW-01')?'REVIEW-01':'REVIEW-02',r.forecastDue]))}:{})};
 return {state:await signWorkflow(state),rows};
}
/** Assignment is accountability, not exclusive execution permission.
 * Research continues to use the existing current-owner and role checks. */
function completionAuthority(actor:Actor,root:BaseRow,row:BaseRow,code:string):{sql:string;args:(string|number|null)[]}|null{
 if(actor.slackAssignedOnly){
  if(row.owner_user_id!==actor.user_id)return null;
  const base=completionAuthority({...actor,slackAssignedOnly:false},root,row,code);
  if(!base)return null;
  return {sql:base.sql+" AND EXISTS(SELECT 1 FROM campaign_records st JOIN user_registry su ON su.user_id=st.owner_user_id JOIN lynx_otp_identities si ON si.slack_member_id=su.slack_member_id AND si.active=1 JOIN org_people sp ON sp.member_id=su.slack_member_id AND sp.active=1 AND sp.role=su.primary_role_code WHERE st.record_id=? AND st.record_version=? AND st.owner_user_id=? AND su.operational_active=1 AND su.slack_member_id=? AND NOT EXISTS(SELECT 1 FROM user_registry duplicate WHERE duplicate.slack_member_id=su.slack_member_id AND duplicate.user_id<>su.user_id))",args:[...base.args,row.record_id,row.record_version,actor.user_id,actor.slack_member_id]};
 }
 actor=operationalActor(actor);
 const task=CAMPAIGN_TASKS.find(t=>t.code===code),role=json(row.payload_json).responsibility;
 if(!task||task.responsibility!==role)return null;
 if(task.responsibility!=='COE'&&isCampaignCollaborator(actor.role))return sharedCampaignTaskGuard(actor,{taskId:row.record_id,campaignId:root.campaign_id,clientId:root.client_id,taskVersion:row.record_version,taskCode:code,responsibility:task.responsibility});
 if(!ownsResponsibility({actorId:actor.user_id,role:actor.role,ownerId:row.owner_user_id,responsibility:role}))return null;
 const own="EXISTS(SELECT 1 FROM campaign_records t JOIN user_registry u ON u.user_id=t.owner_user_id AND u.operational_active=1 WHERE t.record_id=? AND t.campaign_id=? AND t.record_type='TASK' AND t.record_version=? AND t.owner_user_id=? AND u.primary_role_code=?)";
 const args=[row.record_id,root.campaign_id,row.record_version,actor.user_id,actor.role.toUpperCase()];
 if(role==='OWNER')return {sql:own,args};
 const validRole=role==='ATL'?"coalesce(u.primary_role_code,'')='ATL'":"coalesce(u.primary_role_code,'') IN ('COE','COE_ATL','COE_TL')";
 const assignment="(SELECT CASE WHEN COUNT(DISTINCT a.user_id)=1 AND MIN(a.user_id)=? AND SUM(CASE WHEN a.evidence_status IS NULL OR a.evidence_status='CONFLICT_REVIEW' OR coalesce(u.operational_active,0)<>1 OR NOT ("+validRole+") THEN 1 ELSE 0 END)=0 THEN 1 ELSE 0 END FROM v_client_team_assignment_rows a LEFT JOIN user_registry u ON u.user_id=a.user_id WHERE a.client_id=? AND a.responsibility=? AND a.effective_to_utc IS NULL)=1";
 return {sql:own+' AND '+assignment,args:[...args,actor.user_id,root.client_id,String(role)]};
}
type TaskAuthority=NonNullable<ReturnType<typeof completionAuthority>>;
async function taskAuthorities(db:D1Database,actor:Actor,root:BaseRow,source?:BaseRow[]){
 if(['CLOSED','ARCHIVED'].includes(root.status)||isSimulation(root)||!await activeClient(db,root.client_id))return new Map<string,TaskAuthority>();
 const rows=source??(await db.prepare("SELECT * FROM campaign_records WHERE campaign_id=? AND client_id=? AND record_type='TASK'").bind(root.campaign_id,root.client_id).all<BaseRow>()).results;
 const candidates=new Map<string,TaskAuthority>();
 const counts=new Map<string,number>();
 for(const row of rows)if(row.record_type==='TASK'){
  const code=String(json(row.payload_json).taskCode||'');counts.set(code,(counts.get(code)??0)+1);
 }
 for(const row of rows){
  if(row.record_type!=='TASK'||!(row.owner_user_id===actor.user_id||isCampaignCollaborator(operationalActor(actor).role)))continue;
  const code=String(json(row.payload_json).taskCode||'');
  if(counts.get(code)!==1)continue;
  const auth=completionAuthority(actor,root,row,code);if(auth)candidates.set(code,auth);
 }
 // Evaluate exactly the same live SQL guards with both a parameter budget
 // and a compound SELECT budget. D1 rejects six UNION ALL terms even when
 // all bound parameters fit; leave headroom by limiting each batch to four.
 const found=new Map<string,TaskAuthority>();
 let group:[string,TaskAuthority][]=[],parameterCount=0;
 const flush=async()=>{
  if(!group.length)return;
  const result=await db.prepare(group.map(([,a])=>'SELECT ? AS code WHERE ('+a.sql+')').join(' UNION ALL ')).bind(...group.flatMap(([code,a])=>[code,...a.args])).all<{code:string}>();
  if(!result.success)throw Error('Campaign authorization unavailable');
  for(const row of result.results){const auth=candidates.get(row.code);if(auth)found.set(row.code,auth)}
  group=[];parameterCount=0;
 };
 for(const entry of candidates){
  const n=1+entry[1].args.length;if(n>90)throw Error('Campaign authority exceeds parameter budget');
  if(group.length>=4||parameterCount+n>90)await flush();
  group.push(entry);parameterCount+=n;
 }
 await flush();return found;
}
export async function asJson(db:D1Database,root:BaseRow,env:CampaignEnv,actor:Actor){
 const rows=(await db.prepare(
  'SELECT r.*,u.display_name AS owner_name,creator.display_name AS created_by_name FROM campaign_records r '+
  'LEFT JOIN user_registry u ON u.user_id=r.owner_user_id LEFT JOIN user_registry creator ON creator.user_id=r.created_by_user_id '+
  "WHERE r.campaign_id=? AND r.record_type<>'CAMPAIGN' AND NOT (r.record_type='DOCUMENT' AND instr(r.record_id,r.campaign_id||':DOCUMENT:CONTENT:')=1) AND NOT (r.record_type='METRIC' AND coalesce(json_extract(r.payload_json,'$.evidenceKind'),'') IN ('QBO','WORKBOOK')) "+
  "ORDER BY CASE WHEN r.record_type='TASK' THEN 0 ELSE 1 END,r.created_at_utc DESC,r.record_id DESC LIMIT 501"
 ).bind(root.campaign_id).all<BaseRow>()).results;
 const first=await db.prepare("SELECT payload_json FROM campaign_records WHERE campaign_id=? AND record_type='EVENT' AND title='CAMPAIGN_BRIEF_REVISED' ORDER BY CAST(json_extract(payload_json,'$.briefVersion') AS INTEGER),created_at_utc,record_id LIMIT 1").bind(root.campaign_id).first<{payload_json:string}>();
 const initialBrief=first?json(first.payload_json).previous:currentBrief(root).brief;
 const selected=rows.slice(0,500);
 const taskRights=await taskAuthorities(db,actor,root,selected);
 const taskPermissions=Object.fromEntries(selected.filter(r=>r.record_type==='TASK').map(r=>[r.record_id,taskRights.has(String(json(r.payload_json).taskCode||''))]));
 let workflow:ReturnType<typeof workflowOverview>|null=null,workflowError:FailureReference|undefined,readinessWarnings:string[]|null=null;
 try{
  const state=(await loadWorkflow(db,root,env)).state;
  workflow=workflowOverview(state);readinessWarnings=launchReadinessWarnings(state.tasks);
  if(hasFixedWeekly(root)){
   readinessWarnings=await weeklyLaunchReadiness(db,env,root,state.tasks,json(root.payload_json).scheduleV2 as Cycle);
  }
 }catch(error){workflowError=campaignFailure('workflow-read',error);readinessWarnings=null}
 const byType=(kind:string)=>selected.filter(r=>r.record_type===kind).sort((a,b)=>a.created_at_utc.localeCompare(b.created_at_utc)||a.record_id.localeCompare(b.record_id)).map(display);
 return {campaign:display(root),viewerUserId:actor.user_id,initialBrief,tasks:selected.filter(r=>r.record_type==='TASK')
  .sort((a,b)=>(a.due_date||'').localeCompare(b.due_date||'')||a.record_id.localeCompare(b.record_id)).map(display),
  notes:byType('NOTE'),events:byType('EVENT'),metrics:byType('METRIC'),documents:byType('DOCUMENT'),workflow,readinessWarnings,...(workflowError?{workflowError}:{}),taskPermissions,scan_truncated:rows.length>500};
}
export async function createCampaign(db:D1Database,actor:Actor,req:Request,env:CampaignEnv):Promise<Response>{
 const body=await readBody(req,40000);
 if(!body||Object.keys(body).some(k=>!['clientId','name','objective','hypothesis','industry','geography','launchDate','requestId','brief','simulation','schedule'].includes(k)))
  return fail('Invalid campaign creation form',400);
 const {clientId,name,objective,hypothesis,industry,geography,launchDate,requestId}=body;
 if(body.simulation!==undefined&&typeof body.simulation!=='boolean')return fail('Invalid simulation flag',400);
 if(body.simulation===true&&actor.role!=='super_admin')return fail('Verified Super Admin required for simulation',403);
 const simulation=body.simulation===true;
 if(env.LYNX_CAMPAIGN_SCHEDULING_V2_ENABLED==='false')return fail('Campaign creation temporarily unavailable',503);
 const schedule=body.schedule===undefined?null:parseScheduleConfig(body.schedule);
 if(body.schedule!==undefined&&!schedule)return fail('Invalid weekly duration configuration',400);
 if(!numericId(clientId)||!isText(name,160,3)||!isText(objective,2000)||
  !isText(hypothesis,6000)||!isText(industry,500)||!isText(geography,500)||
  !validDate(launchDate)||!isText(requestId,36,36)||
  !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))
  return fail('Invalid campaign fields, launch date or submission ID',400);
 const client=await activeClient(db,clientId);
 if(!client)return fail('Select an active client from the central registry',403);
 if(!await isCampaignTeamManager(db,actor,clientId))
  return fail('An authorized campaign manager with access to this client must create the campaign',403);
 const previous=await db.prepare(
  "SELECT campaign_id FROM campaign_records WHERE record_type='CAMPAIGN' "+
  "AND created_by_user_id=? AND json_extract(payload_json,'$.requestId')=? LIMIT 1"
 ).bind(actor.user_id,requestId).first<{campaign_id:string}>();
 if(previous)return output({ok:true,campaign_id:previous.campaign_id,existing:true},200);
 let brief:Brief|undefined;
 if(body.brief!==undefined){
  try{brief=normalizeBrief(body.brief)}catch(e){return fail(e instanceof Error?e.message:'Invalid brief',400)}
  const missing=campaignIntelligenceGaps({name:String(name),brief});if(missing.length)return fail('Complete required campaign intelligence: '+missing.join(', '),400);
  if(!await validPredecessor(db,clientId,brief,''))return fail('Previous campaign must belong to this client',400);
  if(brief.executionMonth!==String(launchDate).slice(0,7))return fail('Planned launch must be in the selected execution month',400);
 }
 const team=(await db.prepare(
  "SELECT a.responsibility,a.user_id,a.evidence_status,u.primary_role_code role FROM v_client_team_assignment_rows a "+
  "JOIN user_registry u ON u.user_id=a.user_id AND u.operational_active=1 "+
  "WHERE a.client_id=? AND a.effective_to_utc IS NULL "+
  "AND a.responsibility IN ('COE','ATL','PM')"
 ).bind(clientId).all<TeamRow>()).results;
 const assigned=(responsibility:string)=>{
  const all=team.filter(t=>t.responsibility===responsibility);
  const allowed=responsibility==='COE'?['COE','COE_ATL','COE_TL']:[responsibility];
  return all.length===1&&all[0].evidence_status&&all[0].evidence_status!=='CONFLICT_REVIEW'&&allowed.includes(all[0].role||'')?all[0].user_id:null;
 };
 const op=operationalActor(actor);
 const proposedGuard=!simulation&&isCampaignCollaborator(op.role)?campaignCollaboratorGuard(op,clientId):null;
 // Admin-only creation outside operational scope remains possible, but cannot
 // attest work. Every ordinary submission uses its live role/scope guard.
 const ordinaryGuard=proposedGuard&&(actor.role!=='super_admin'||!!await db.prepare('SELECT 1 ok WHERE '+proposedGuard.sql).bind(...proposedGuard.args).first())?proposedGuard:null;
 const base=campaignBaseId(clientId,new Date());
 const stamp=new Date().toISOString();
 const initialSubmissions:Partial<Record<string,{actorUserId:number;actorRole:string;submittedAtUtc:string;fingerprint:string;sourceId:null}>>={};
 if(brief&&ordinaryGuard)for(const code of ['PLAN-01','PLAN-02'] as const){
  initialSubmissions[code]={actorUserId:actor.user_id,actorRole:op.role,submittedAtUtc:stamp,fingerprint:await workflowDigest(code,{brief:brief as unknown as Record<string,unknown>,briefVersion:1,tasks:[],email:null,call:null,workbooks:[],actualLaunchDate:null,today:istDay()}),sourceId:null};
 }
 let id='';
 for(let sequence=1;sequence<=99;sequence++){
  const candidate=campaignCandidate(base,sequence);
  const prefix=storagePrefix(clientId,candidate);
  const initialPm=actor.user_id;
  const payload={requestId,simulation,objective:objective.trim(),hypothesis:hypothesis.trim(),
   industry:industry.trim(),geography:geography.trim(),launchDate,
   storagePrefix:prefix,weekRule:'MONDAY_START_ASIA_KOLKATA',
   scheduleRule:'CALENDAR_DAYS_FROM_LAUNCH_V1',taskTemplateVersion:1,
    ...(brief?{brief,briefVersion:1,objective:brief.objective,hypothesis:brief.hypothesis,
     industry:brief.industries.join(', '),geography:brief.geographies.join(', '),...(ordinaryGuard?{contentSubmissions:initialSubmissions}:{})}:{})};
  const scheduledActor=ordinaryGuard&&isPortfolioManager(op.role)?op:actor;
  const scheduled=await prepareWeeklyCreation(db,scheduledActor,{clientId,campaignId:candidate,launchDate,createdAtUtc:stamp,durationWeeks:schedule?.durationWeeks??3,payload});
  const createGuard=scheduled&&ordinaryGuard?{sql:'('+scheduled.guard.sql+') AND ('+ordinaryGuard.sql+')',params:[...scheduled.guard.params,...ordinaryGuard.args]}:scheduled?.guard??(ordinaryGuard?{sql:ordinaryGuard.sql,params:ordinaryGuard.args}:null);
  const statements=[
   db.prepare("INSERT INTO campaign_records"+
     "(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,due_date,payload_json,created_by_user_id) "+
     (createGuard?"SELECT ?,?,?,'CAMPAIGN',?,?,'DRAFT',?,?,? WHERE "+createGuard.sql:"VALUES (?,?,?,'CAMPAIGN',?,?,'DRAFT',?,?,?)"))
    .bind(candidate,candidate,clientId,name.trim(),actor.user_id,launchDate,scheduled?.payload??JSON.stringify(payload),actor.user_id,...(createGuard?.params||[]))
  ];
  const initialCompletionEvents:D1PreparedStatement[]=[];
  for(const task of CAMPAIGN_TASKS){
   const user=defaultCampaignTaskOwner(task.responsibility,initialPm,scheduled?.cycle.atlId??assigned('ATL'),scheduled?.cycle.coeId??assigned('COE'));
   const projected=scheduled?projectedTaskDates(scheduled.cycle):{};
   const suggested=dateShift(launchDate,task.daysFromLaunch);
   const due=Object.hasOwn(projected,task.code)?projected[task.code]:suggested<istDay()?istDay():suggested;
   // The already validated structured brief is the planning deliverable.
   // Commit its receipts with creation, not through a second workflow read/write.
   // The root insertion carries the live ordinary actor/client guard; a full-admin
   // exception or a simulation does not receive an employee attestation.
   const taskId=candidate+':TASK:'+task.code;
   const proof=initialSubmissions[task.code];
   // No list approval for now (Karan, 22 Dec 2026): LIST-02 starts completed as not required.
   const notRequired=task.code==='LIST-02'?{policyVersion:1,fingerprint:'NOT_REQUIRED',completedVersion:1,actorUserId:actor.user_id,confirmedAt:stamp,
    confirmation:LIST_APPROVAL_NOT_REQUIRED,completionSource:'NOT_REQUIRED'}:null;
   const receipt=notRequired??(proof?{policyVersion:1,fingerprint:proof.fingerprint,completedVersion:1,
    actorUserId:proof.actorUserId,confirmedAt:stamp,confirmation:contentConfirmation[task.code as ContentCheckpoint],
    briefVersion:1,completionSource:'CONTENT_SUBMISSION',submittedAtUtc:proof.submittedAtUtc}:null);
   statements.push(db.prepare("INSERT INTO campaign_records"+
     "(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,due_date,payload_json,created_by_user_id,record_version,updated_by_user_id) "+
     "VALUES (?,?,?,'TASK',?,?,?,?,?,?,?,?)")
    .bind(taskId,candidate,clientId,task.title,user,receipt?'COMPLETED':'PENDING',due,
     JSON.stringify({stage:task.stage,taskCode:task.code,responsibility:task.responsibility,
      requiresApproval:task.requiresApproval,templateVersion:1,...(receipt?{workflowReceipt:receipt}:{})}),actor.user_id,receipt?1:0,receipt?actor.user_id:null));
   if(receipt)initialCompletionEvents.push(db.prepare("INSERT INTO campaign_records"+
     "(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) "+
     "VALUES (?,?,?,'EVENT','TASK_DELIVERABLE_CONFIRMED',?,'RECORDED',?,?)")
    .bind(candidate+':EVENT:'+crypto.randomUUID(),candidate,clientId,actor.user_id,
     JSON.stringify({action:'TASK_DELIVERABLE_CONFIRMED',taskId,previousStatus:'PENDING',nextStatus:'COMPLETED',
      reason:receipt.confirmation,actorUserId:actor.user_id,receipt}),actor.user_id));
  }
  statements.push(db.prepare("INSERT INTO campaign_records"+
    "(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) "+
    "VALUES (?,?,?,'EVENT','CAMPAIGN_CREATED',?,'RECORDED',?,?)")
   .bind(candidate+':EVENT:'+crypto.randomUUID(),candidate,clientId,actor.user_id,
    JSON.stringify({action:'CAMPAIGN_CREATED',actorUserId:actor.user_id,
     taskCount:CAMPAIGN_TASKS.length,at:stamp,simulation,...(brief?{briefVersion:1}: {}),...(scheduled?{scheduleVersion:2,capacityConflict:scheduled.capacityConflict}: {})}),actor.user_id));
  statements.push(...initialCompletionEvents);
  if(scheduled)statements.push(...scheduled.statements);
  try{
   // D1 batch is atomic; no partial campaign and task creation.
   await db.batch(statements);
   id=candidate;break;
  }catch(err){
   const repeat=await db.prepare("SELECT campaign_id FROM campaign_records WHERE record_type='CAMPAIGN' "+
    "AND created_by_user_id=? AND json_extract(payload_json,'$.requestId')=? LIMIT 1"
   ).bind(actor.user_id,requestId).first<{campaign_id:string}>();
   if(repeat)return output({ok:true,campaign_id:repeat.campaign_id,existing:true},200);
   const occupied=await loadRoot(db,candidate);
   if(!occupied)throw err;
  }
 }
 if(!id)return fail('Campaign ID sequence exhausted for this client/week',409);
 let storage='NOT_CONFIGURED';
 const prefix=storagePrefix(clientId,id);
 if(env.CAMPAIGN_ARCHIVE_BUCKET){
  try{
   await env.CAMPAIGN_ARCHIVE_BUCKET.put(prefix+'manifest.json',JSON.stringify({
    schema:'LYNX_CAMPAIGN_MANIFEST/v1',clientId,campaignId:id,createdAtUtc:stamp
   }),{httpMetadata:{contentType:'application/json'}});
   storage='INITIALIZED';
  }catch{storage='PENDING_RETRY'}
 }
 return output({ok:true,campaign_id:id,client_id:clientId,storage_prefix:prefix,
  storage_status:storage},201);
}
/** Internal task mutation called only after the route verifies the OTP actor and campaign scope. */
export async function updateTask(db:D1Database,actor:Actor,root:BaseRow,taskId:string,req:Request,env:CampaignEnv,automatic?:{fingerprint:string;submittedAtUtc:string;snapshot?:Awaited<ReturnType<typeof loadWorkflow>>}):Promise<Response>{
 const row=automatic?.snapshot?.rows.find(r=>r.record_type==='TASK'&&r.record_id===taskId&&r.campaign_id===root.campaign_id&&r.client_id===root.client_id)??await db.prepare(
  "SELECT * FROM campaign_records WHERE record_id=? AND campaign_id=? AND record_type='TASK' LIMIT 1"
 ).bind(taskId,root.campaign_id).first<BaseRow>();
 if(!row)return fail('Task not found',404);
 const code=String(json(row.payload_json).taskCode||'');
 const authority=completionAuthority(actor,root,row,code);
 if(!authority||isSimulation(root)||!await activeClient(db,root.client_id)||!await db.prepare("SELECT 1 AS ok WHERE "+authority.sql).bind(...authority.args).first())return fail('Authorized campaign collaborator or assigned COE required; Super Admin exceptions use audited administration',403);
 const b=await readBody(req);
 if(!b||Object.keys(b).some(k=>!['status','reason','expectedVersion','actualLaunchDate','decision'].includes(k))||
  !isText(b.status,32,3)||!Number.isInteger(b.expectedVersion)||
  !isText(b.reason,1000))return fail('Invalid task change',400);
 const reason=b.reason as string,old=row.status as TaskState,newStatus=b.status as TaskState;
 if(!taskTransition(old,newStatus,reason)&&!(automatic&&old==='COMPLETED'&&newStatus==='COMPLETED'&&CONTENT_CHECKPOINTS.includes(code as ContentCheckpoint)))return fail('Invalid task transition; reopening requires a reason',409);
 if(b.expectedVersion!==row.record_version)return fail('Task changed; refresh before editing',409);
 if(root.status==='CLOSED'||root.status==='ARCHIVED')return fail('Closed or archived campaigns cannot be edited through ordinary tasks',409);
 if(newStatus!=='COMPLETED'&&(b.actualLaunchDate!==undefined||b.decision!==undefined))return fail('Launch date or decision is valid only on the corresponding completion',400);
 if(hasFixedWeekly(root)&&code==='LAUNCH-01'&&!isPortfolioManager(operationalActor(actor).role))return fail('Campaign manager required to start',403);
 if(hasFixedWeekly(root)&&['LIST-01','LIST-02'].includes(code)||hasScheduleV2(root)&&code==='LIST-01')return fail('Use the weekly workbook mapping and verification controls',409);
 if(hasScheduleV2(root)&&old==='COMPLETED'&&['LAUNCH-01','REVIEW-01','REVIEW-02'].includes(String(json(row.payload_json).taskCode)))return fail('Completed scheduled milestones require an audited schedule correction',409);
 if(newStatus==='COMPLETED'){
  if((b.actualLaunchDate!==undefined&&code!=='LAUNCH-01')||(b.decision!==undefined&&code!=='REVIEW-02'))return fail('Unexpected deliverable field',400);
  const verify=['LIST-01','LIST-02'].includes(code);
  let snapshot:Awaited<ReturnType<typeof loadWorkflow>>;
  try{snapshot=automatic?.snapshot&&!verify&&CONTENT_CHECKPOINTS.includes(code as ContentCheckpoint)?automatic.snapshot:await loadWorkflow(db,root,env,verify)}catch(error){return output({ok:false,error:'Workflow evidence unavailable. Refresh before completion.',errorCode:'WORKFLOW_UNAVAILABLE',...campaignFailure('task-validation',error)},503)}
  const {state,rows}=snapshot;
  if(state.tasks.filter(t=>t.code===code).length!==1||!state.tasks.some(t=>t.id===row.record_id&&t.version===row.record_version))return fail('Task template or revision changed; refresh',409);
  const submitted:CompletionInput={reason:reason.trim(),...(typeof b.actualLaunchDate==='string'?{actualLaunchDate:b.actualLaunchDate}:{}),...(typeof b.decision==='string'?{decision:b.decision as ReviewDecision}:{})};
  if(automatic&&automatic.fingerprint!==await workflowDigest(code,state))return fail('Submitted content changed; resubmit current evidence',409);
  const gate=completionGate(code,state,submitted);
  if(code==='LAUNCH-01'&&state.actualLaunchDate&&state.actualLaunchDate!==submitted.actualLaunchDate)gate.missing.push('Recorded actual launch date cannot be changed through task completion; use audited administration');
  if(code==='LAUNCH-01'&&root.status==='IN_REVIEW')gate.missing.push('Campaign is already in review; use audited administration for launch correction');
  if((code==='REVIEW-01'||code==='REVIEW-02')&&!['LIVE','IN_REVIEW'].includes(root.status))gate.missing.push('Campaign must be live or in review');
  if(gate.missing.length)return fail('Cannot complete: '+gate.missing.join('; '),409);
  const completeState={...state,actualLaunchDate:code==='LAUNCH-01'?submitted.actualLaunchDate!:state.actualLaunchDate};
  const v2=hasScheduleV2(root)?structuredClone(json(root.payload_json).scheduleV2 as Cycle):null;
  if(v2&&code==='LAUNCH-01'){if(v2.policy==='FIXED_WEEKLY'){Object.assign(v2,anchorWeeklyLaunch(v2,submitted.actualLaunchDate!))}else{v2.actualLaunchDate=submitted.actualLaunchDate!;for(const r of v2.reviews){if(r.status==='PENDING'){r.actualLaunchDue=shiftBusiness(submitted.actualLaunchDate!,r.id.endsWith(':REVIEW:REVIEW-01')?14:21);r.forecastDue=r.actualLaunchDue}}}}
  if(v2&&['REVIEW-01','REVIEW-02'].includes(code)){const r=v2.reviews.find(r=>r.id.endsWith(':REVIEW:'+code));if(r&&r.status==='PENDING'){r.status='COMPLETED';r.actualCompletedAtUtc=new Date().toISOString();r.reason=submitted.reason;r.decision=submitted.decision;r.briefVersion=state.briefVersion;if(v2.policy!=='FIXED_WEEKLY'&&v2.deliveries.every(d=>d.status==='COMPLETED')&&v2.reviews.every(r=>r.status==='COMPLETED'))v2.state='COMPLETED'}}
  const reviewSchedule=code==='LAUNCH-01'?rows.filter(r=>r.record_type==='TASK'&&r.status!=='COMPLETED'&&['REVIEW-01','REVIEW-02'].includes(String(json(r.payload_json).taskCode))).map(r=>({id:r.record_id,version:r.record_version,previous:r.due_date,next:v2?.reviews.find(x=>x.id.endsWith(':REVIEW:'+String(json(r.payload_json).taskCode)))?.forecastDue??dateShift(submitted.actualLaunchDate!,json(r.payload_json).taskCode==='REVIEW-01'?14:21)})).filter(r=>r.previous!==r.next):[];
  const receipt={policyVersion:1,fingerprint:await workflowDigest(code,completeState),completedVersion:row.record_version+1,actorUserId:actor.user_id,confirmedAt:new Date().toISOString(),confirmation:submitted.reason,briefVersion:state.briefVersion,...(automatic?{completionSource:'CONTENT_SUBMISSION',submittedAtUtc:automatic.submittedAtUtc}:{}),...(submitted.actualLaunchDate?{actualLaunchDate:submitted.actualLaunchDate}:{}),...(submitted.decision?{decision:submitted.decision}:{})};
  const eventId=actor.slackReceipt?root.campaign_id+':EVENT:SLACK:'+actor.slackReceipt.id:root.campaign_id+':EVENT:'+crypto.randomUUID();
  const event=JSON.stringify({action:'TASK_DELIVERABLE_CONFIRMED',taskId,previousStatus:old,nextStatus:newStatus,reason:reason.trim(),actorUserId:actor.user_id,receipt,...(code==='LAUNCH-01'?{readinessWarnings:launchReadinessWarnings(state.tasks)}:{}),...(actor.slackReceipt?{slackRequestFingerprint:actor.slackReceipt.fingerprint}:{}),...(reviewSchedule.length?{reviewSchedule}: {})});
  const expectedRows=JSON.stringify(rows.map(r=>[r.record_id,r.record_version]));
  // The event is inserted only when the entire relevant D1 snapshot remains
  // unchanged, including current assignment and root/content revision.
  const guard="EXISTS(SELECT 1 FROM campaign_records c JOIN client_registry d ON d.client_id=c.client_id AND d.operational_active=1 JOIN user_registry u ON u.user_id=? AND u.operational_active=1 WHERE c.record_id=? AND c.record_type='CAMPAIGN' AND c.record_version=? AND c.status NOT IN ('CLOSED','ARCHIVED')) AND "+authority.sql+" AND (SELECT COUNT(*) FROM campaign_records WHERE campaign_id=? AND client_id=? AND "+workflowRows+")=? AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN campaign_records x ON x.record_id=json_extract(j.value,'$[0]') AND x.record_version=json_extract(j.value,'$[1]') WHERE x.record_id IS NULL)";
  const args=[actor.user_id,root.record_id,root.record_version,...authority.args,root.campaign_id,root.client_id,rows.length,expectedRows];
  const nextTask={...json(row.payload_json),workflowReceipt:receipt};
  const eventGuard="EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_type='EVENT')";
  const statements=[
   db.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) SELECT ?,campaign_id,client_id,'EVENT','TASK_DELIVERABLE_CONFIRMED',?,'RECORDED',?,? FROM campaign_records WHERE record_id=? AND campaign_id=? AND record_type='TASK' AND record_version=? AND "+guard).bind(eventId,actor.user_id,event,actor.user_id,taskId,root.campaign_id,row.record_version,...args),
   db.prepare("UPDATE campaign_records SET status='COMPLETED',payload_json=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND campaign_id=? AND record_type='TASK' AND record_version=? AND "+eventGuard).bind(JSON.stringify(nextTask),actor.user_id,taskId,root.campaign_id,row.record_version,eventId)
  ];
  if(code==='LAUNCH-01'||code==='REVIEW-01'||code==='REVIEW-02'){
   const next={...json(root.payload_json),...(v2?{scheduleV2:v2}:{}),...(code==='LAUNCH-01'?{actualLaunchDate:submitted.actualLaunchDate}:{}),...(code==='REVIEW-02'&&submitted.decision?{decision:submitted.decision}:{} )};
   const lifecycle=code==='LAUNCH-01'?'LIVE':hasFixedWeekly(root)?root.status:'IN_REVIEW';
   statements.push(db.prepare("UPDATE campaign_records SET status=?,payload_json=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_type='CAMPAIGN' AND record_version=? AND "+eventGuard).bind(lifecycle,JSON.stringify(next),actor.user_id,root.record_id,root.record_version,eventId));
  }
  for(const review of reviewSchedule)statements.push(db.prepare("UPDATE campaign_records SET due_date=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND campaign_id=? AND record_type='TASK' AND record_version=? AND "+eventGuard).bind(review.next,actor.user_id,review.id,root.campaign_id,review.version,eventId));
  const results=await db.batch(statements);
  if(results.some(r=>r.meta.changes!==1))return fail('Campaign, task, assignment or evidence changed; refresh before completing',409);
  if(!automatic&&CONTENT_CHECKPOINTS.includes(code as ContentCheckpoint))await reconcileContentSafely(db,env,root.campaign_id);
  return output({ok:true,status:newStatus,record_version:row.record_version+1});
 }

 const researchGuard=' AND '+authority.sql;
 const researchArgs=authority.args;
 const payload=JSON.stringify({action:'TASK_STATUS_CHANGED',taskId,previousStatus:old,
  nextStatus:newStatus,reason:reason.trim(),actorUserId:actor.user_id,...(actor.slackReceipt?{slackRequestFingerprint:actor.slackReceipt.fingerprint}:{})});
 const eventId=actor.slackReceipt?root.campaign_id+':EVENT:SLACK:'+actor.slackReceipt.id:root.campaign_id+':EVENT:'+crypto.randomUUID();
 const statements=[
  db.prepare("INSERT INTO campaign_records"+
   "(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) "+
   "SELECT ?,campaign_id,client_id,'EVENT','TASK_STATUS_CHANGED',?,'RECORDED',?,? "+
   "FROM campaign_records WHERE record_id=? AND campaign_id=? AND record_version=? AND record_type='TASK' AND EXISTS(SELECT 1 FROM campaign_records p JOIN client_registry d ON d.client_id=p.client_id AND d.operational_active=1 WHERE p.record_id=? AND p.record_version=? AND p.status NOT IN ('ARCHIVED','CLOSED'))"+researchGuard)
   .bind(eventId,actor.user_id,payload,actor.user_id,taskId,root.campaign_id,row.record_version,root.campaign_id,root.record_version,...researchArgs),
  db.prepare("UPDATE campaign_records SET status=?,record_version=record_version+1,"+
   "updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') "+
   "WHERE record_id=? AND campaign_id=? AND record_type='TASK' AND record_version=? AND EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_type='EVENT')")
   .bind(newStatus,actor.user_id,taskId,root.campaign_id,row.record_version,eventId)
 ];
 if(old==='COMPLETED'&&newStatus==='IN_PROGRESS'&&CONTENT_CHECKPOINTS.includes(code as ContentCheckpoint)){
  statements.push(db.prepare("UPDATE campaign_records SET payload_json=json_remove(payload_json,?),record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_type='CAMPAIGN' AND record_version=? AND EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_type='EVENT')").bind('$.contentSubmissions."'+code+'"',actor.user_id,root.record_id,root.record_version,eventId));
 }
 const results=await db.batch(statements);
 if(results.some(r=>r.meta.changes!==1))return fail('Task changed; refresh before editing',409);
 if(old==='BLOCKED'&&newStatus==='IN_PROGRESS'&&CONTENT_CHECKPOINTS.includes(code as ContentCheckpoint))await reconcileContentSafely(db,env,root.campaign_id);
 return output({ok:true,status:newStatus,record_version:row.record_version+1});
}
export async function addTaskNote(db:D1Database,actor:Actor,root:BaseRow,taskId:string,req:Request):Promise<Response>{
 const task=await db.prepare(
  "SELECT * FROM campaign_records WHERE campaign_id=? AND record_id=? AND record_type='TASK'"
 ).bind(root.campaign_id,taskId).first<BaseRow>();
 if(!task)return fail('Task not found',404);
 const scope=isResearchRole(actor.role)?researchClientScope(actor):null;
 const inScope=!scope||await researchScopeIncludes(db,actor,root.client_id);
 if(!inScope)return fail('Current COE assignment required',403);
 const researchNote=!!scope&&['LIST-01','LIST-02'].some(code=>taskId===root.campaign_id+':TASK:'+code);
 const collaborativeNote=isCampaignCollaborator(operationalActor(actor).role)&&json(task.payload_json).responsibility!=='COE'||isCampaignCollaborator(actor.role);
 const noteAuthority=collaborativeNote?completionAuthority(actor,root,task,String(json(task.payload_json).taskCode||'')):null;
 if(collaborativeNote&&(!noteAuthority||['CLOSED','ARCHIVED'].includes(root.status)||isSimulation(root)||!await activeClient(db,root.client_id)||!await db.prepare('SELECT 1 ok WHERE '+noteAuthority.sql).bind(...noteAuthority.args).first()))return fail('Authorized campaign collaborator required',403);
 if(actor.role!=='super_admin'&&!researchNote&&!collaborativeNote&&task.owner_user_id!==actor.user_id)return fail('Current responsible task owner required',403);
 const b=await readBody(req);
 const categories=['CLARIFICATION_REQUEST','MAPPING_CORRECTION_REQUEST','RESEARCH_UPDATE','REVIEW_FEEDBACK'];
 if(!b||Object.keys(b).some(k=>!['text','category'].includes(k))||!isText(b.text,5000,3)||b.category!==undefined&&((typeof b.category!=='string'||!categories.includes(b.category))||!['LIST-01','LIST-02'].some(code=>taskId===root.campaign_id+':TASK:'+code)))return fail('Invalid note',400);
 if(b.category!==undefined&&actor.role!=='super_admin'&&root.status==='CLOSED')return fail('Closed campaigns are read-only for research feedback',409);
 const guard=(scope?' AND client_id IN ('+scope.sql+')':'')+(b.category!==undefined&&actor.role!=='super_admin'?" AND status<>'CLOSED' AND coalesce(json_extract(payload_json,'$.simulation'),0)=0":'')+(noteAuthority?" AND status NOT IN ('CLOSED','ARCHIVED') AND coalesce(json_extract(payload_json,'$.simulation'),0)=0 AND EXISTS(SELECT 1 FROM client_registry c WHERE c.client_id=? AND c.operational_active=1) AND ("+noteAuthority.sql+")":'');
 const noteId=root.campaign_id+':NOTE:'+crypto.randomUUID();
 const added=await db.prepare("INSERT INTO campaign_records"+
  "(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) "+
  "SELECT ?,campaign_id,client_id,'NOTE','Task note',?,'RECORDED',?,? FROM campaign_records WHERE record_id=? AND record_type='CAMPAIGN' AND status<>'ARCHIVED'"+guard
 ).bind(noteId,actor.user_id,JSON.stringify({taskId,text:b.text.trim(),...(b.category!==undefined?{category:b.category}:{})}),actor.user_id,root.campaign_id,...(scope?.params||[]),...(noteAuthority?[root.client_id,...noteAuthority.args]:[])).run();
 if(added.meta.changes!==1)return fail('Campaign or assignment changed; refresh before recording feedback',409);
 return output({ok:true,note_id:noteId},201);
}
/** Reuse the original LIST-01 evidence gate and receipt when the first
 * weekly delivery is finalized, in the very same atomic schedule batch. */
async function verifyInitialScheduledDelivery(db:D1Database,env:CampaignEnv,root:BaseRow,actor:Actor,delivery:Delivery,newLinkId:string|null,reason:string):Promise<FirstDeliveryGate>{
 const snapshot=await loadWorkflow(db,root,env,true);
 const {rows}=snapshot;
 const first=rows.find(r=>r.record_type==='TASK'&&json(r.payload_json).taskCode==='LIST-01');
 if(!first||first.status==='COMPLETED'||first.status==='BLOCKED')throw Error('Initial research task is unavailable or blocked');
 const authority=actor.role==='super_admin'?{sql:'EXISTS(SELECT 1 FROM user_registry WHERE user_id=? AND operational_active=1)',args:[actor.user_id]}:completionAuthority(actor,root,first,'LIST-01');
 if(!authority)throw Error('Current responsible COE required');
 const state=await signWorkflow({...snapshot.state,workbooks:[...snapshot.state.workbooks,...(newLinkId?[{id:newLinkId,version:0}]:[])]});
 const gate=completionGate('LIST-01',state,{reason:reason.trim()});
 if(gate.missing.length)throw Error('Cannot complete first delivery: '+gate.missing.join('; '));
 const receipt={policyVersion:1,fingerprint:await workflowDigest('LIST-01',state),completedVersion:first.record_version+1,actorUserId:actor.user_id,confirmedAt:delivery.actualCompletedAtUtc,confirmation:reason.trim(),briefVersion:state.briefVersion};
 const expectedRows=JSON.stringify(rows.map(r=>[r.record_id,r.record_version]));
 const guard={sql:authority.sql+" AND (SELECT COUNT(*) FROM campaign_records WHERE campaign_id=? AND client_id=? AND "+workflowRows+")=? AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN campaign_records x ON x.record_id=json_extract(j.value,'$[0]') AND x.record_version=json_extract(j.value,'$[1]') WHERE x.record_id IS NULL)",params:[...authority.args,root.campaign_id,root.client_id,rows.length,expectedRows]};
 return {guard,writes:(sentinel:ScheduleGate)=>[db.prepare("UPDATE campaign_records SET status='COMPLETED',due_date=?,payload_json=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_version=? AND "+sentinel.sql).bind(delivery.forecastDue?.date??first.due_date,JSON.stringify({...json(first.payload_json),workflowReceipt:receipt}),actor.user_id,first.record_id,first.record_version,...sentinel.params)]};
}
async function validPredecessor(db:D1Database,clientId:number,brief:Brief,self:string){
 if(!brief.previousCampaignId)return true;
 if(brief.previousCampaignId===self)return false;
 const row=await loadRoot(db,brief.previousCampaignId);
 return row?.client_id===clientId&&row.status!=='ARCHIVED'&&!isSimulation(row);
}
async function contentPermissions(db:D1Database,actor:Actor,root:BaseRow,authorities?:Map<string,TaskAuthority>){
 const active=await activeClient(db,root.client_id);
 if(!active||['CLOSED','ARCHIVED'].includes(root.status)||isSimulation(root)&&actor.role!=='super_admin')return contentRights(new Set());
 // Admin content revisions remain audited; they do not auto-attest an employee's task.
 if(actor.role==='super_admin')return contentRights(new Set(),true);
 const rights=authorities??await taskAuthorities(db,actor,root);
 return contentRights(new Set(rights.keys()));
}
type ContentPermission=Awaited<ReturnType<typeof contentPermissions>>;
const canEditKind=(permissions:ContentPermission,kind:ScriptKind)=>kind==='CALL_PLAYBOOK'?permissions.call:permissions.email;
const currentBrief=(root:BaseRow)=>{
 const p=json(root.payload_json);
 return p.brief?{brief:p.brief,briefVersion:Number(p.briefVersion)||1}:{brief:legacyBrief(p,root.due_date||''),briefVersion:0};
};
async function contentDetail(db:D1Database,actor:Actor,root:BaseRow,prechecked?:ContentPermission){
 const permissions=prechecked??await contentPermissions(db,actor,root);
 const scripts=await Promise.all(SCRIPT_KINDS.map(async kind=>{
  const editable=canEditKind(permissions,kind);
  const prefix=root.campaign_id+':DOCUMENT:CONTENT:'+kind+':';
  const base="SELECT * FROM campaign_records WHERE campaign_id=? AND record_type='DOCUMENT' AND instr(record_id,?)=1";
  const order=" ORDER BY CAST(json_extract(payload_json,'$.revision') AS INTEGER) DESC,record_id DESC";
  const published=await db.prepare(base+" AND status='PUBLISHED'"+order+" LIMIT 1").bind(root.campaign_id,prefix).first<BaseRow>();
  const history=(await db.prepare(base+(editable?" AND status IN ('DRAFT','PUBLISHED')":" AND status='PUBLISHED'")+order+" LIMIT 30").bind(root.campaign_id,prefix).all<BaseRow>()).results;
  const latest=history[0]||null;
  return {kind,editable,published:published?display(published):null,latest:latest?display(latest):null,
   history:history.map(display),historyTruncated:history.length===30};
 }));
 return output({ok:true,campaignId:root.campaign_id,expectedVersion:root.record_version,
  ...currentBrief(root),permissions,scripts});
}
export async function saveContent(db:D1Database,actor:Actor,root:BaseRow,req:Request,kind:ScriptKind|'BRIEF',env?:CampaignEnv){
 const authorities=await taskAuthorities(db,actor,root);
 const permissions=await contentPermissions(db,actor,root,authorities);
 if(kind==='BRIEF'?!permissions.brief:!canEditKind(permissions,kind))return fail('Authorized campaign collaborator required',403);
 const b=await readBody(req,30000);
 if(!b||Object.keys(b).some(k=>!['expectedVersion','requestId','content','publish','briefScope'].includes(k))||
  !Number.isInteger(b.expectedVersion)||typeof b.requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.requestId)||
  typeof b.publish!=='boolean'||(kind==='BRIEF'&&b.publish)||kind!=='BRIEF'&&b.briefScope!==undefined)return fail('Invalid campaign content request',400);
 const briefScope=kind==='BRIEF'?resolveBriefScope(permissions,b.briefScope):null;
 if(kind==='BRIEF'&&!briefScope)return fail('You cannot edit that brief responsibility',403);
 const eventId=root.campaign_id+':EVENT:CONTENT:'+b.requestId;
 const fingerprintBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([kind,b.expectedVersion,b.content,b.publish,briefScope])));
 const requestFingerprint=Array.from(new Uint8Array(fingerprintBytes),v=>v.toString(16).padStart(2,'0')).join('');
 const existing=await db.prepare("SELECT created_by_user_id,payload_json FROM campaign_records WHERE record_id=? AND campaign_id=? AND record_type='EVENT'").bind(eventId,root.campaign_id).first<{created_by_user_id:number;payload_json:string}>();
 if(existing){
  const p=json(existing.payload_json);
  return existing.created_by_user_id===actor.user_id&&p.kind===kind&&p.requestFingerprint===requestFingerprint?output({ok:true,already:true,automatic:p.atomicCompletion??(env?await reconcileContentSafely(db,env,root.campaign_id):null)}):fail('Request ID already used',409);
 }
 if(b.expectedVersion!==root.record_version)return fail('Campaign changed; refresh before editing',409);
 let value:unknown;
 try{value=kind==='BRIEF'?normalizeBrief(b.content):normalizeScript(kind,b.content,b.publish)}catch(e){return fail(e instanceof Error?e.message:'Invalid content',400)}
 if(kind==='BRIEF'&&!respectsBriefScope(currentBrief(root).brief as Brief,value as Brief,briefScope!))return fail('Fields belonging to another responsibility are read-only',403);
 if(kind==='BRIEF'&&!await validPredecessor(db,root.client_id,value as Brief,root.campaign_id))return fail('Previous campaign must belong to this client and cannot be itself',400);
 if(kind==='BRIEF'&&root.due_date&&(value as Brief).executionMonth!==root.due_date.slice(0,7))return fail('Execution month must match the recorded planned launch; rescheduling is a separate workflow',400);
 if(kind!=='BRIEF'&&b.publish&&!json(root.payload_json).briefVersion)return fail('Save the structured campaign brief before publishing scripts',409);
 const p=json(root.payload_json),revision=root.record_version+1;
 const briefVersion=kind==='BRIEF'?(p.briefVersion&&JSON.stringify(currentBrief(root).brief)===JSON.stringify(value)?Number(p.briefVersion):Number(p.briefVersion||0)+1):Number(p.briefVersion||0);
 const codes=checkpointCodes(kind,briefScope,b.publish);
 const guardCodes=kind==='BRIEF'?codes:[kind==='CALL_PLAYBOOK'?'CONTENT-02':'CONTENT-01'];
 const writeAuth=guardCodes.map(code=>authorities.get(code));
 const op=operationalActor(actor);
 const operationalSubmission=actor.role!=='super_admin'||isCampaignCollaborator(op.role)&&writeAuth.every(auth=>!!auth);
 if(operationalSubmission&&writeAuth.some(auth=>!auth))return fail('Authorized campaign collaborator required',403);
 const submittedAtUtc=new Date().toISOString(),proofs={...objectRecord(p.contentSubmissions)};
 if(operationalSubmission)for(const code of codes){
  const sourceId=kind==='BRIEF'?null:root.campaign_id+':DOCUMENT:CONTENT:'+kind+':'+revision;
  const fingerprint=kind==='BRIEF'?await workflowDigest(code,{brief:value as Record<string,unknown>,briefVersion,tasks:[],email:null,call:null,workbooks:[],actualLaunchDate:null,today:istDay()}):null;
  proofs[code]={actorUserId:actor.user_id,actorRole:op.role,submittedAtUtc,fingerprint,sourceId};
 }

 // Evaluate the submission itself, not the entire campaign workflow.
 // Every target task version is covered by the existing write-authority SQL.
 // A completed receipt is historical; a later revision is a new content event.
 const completionRows:{row:BaseRow;code:ContentCheckpoint;fingerprint:string}[]=[];
 const pending:ContentCheckpoint[]=[];
 const completeInput:WorkflowInput={brief:kind==='BRIEF'?value as Record<string,unknown>:currentBrief(root).brief as unknown as Record<string,unknown>,briefVersion,tasks:[],workbooks:[],email:kind==='EMAIL_SEQUENCE'&&b.publish?{id:root.campaign_id+':DOCUMENT:CONTENT:'+kind+':'+revision,version:0}:null,call:kind==='CALL_PLAYBOOK'&&b.publish?{id:root.campaign_id+':DOCUMENT:CONTENT:'+kind+':'+revision,version:0}:null,actualLaunchDate:null,today:istDay()};
 if(operationalSubmission)for(const code of codes){
  const rows=await db.prepare("SELECT * FROM campaign_records WHERE campaign_id=? AND client_id=? AND record_type='TASK' AND json_extract(payload_json,'$.taskCode')=? LIMIT 2").bind(root.campaign_id,root.client_id,code).all<BaseRow>();
  if(!rows.success||rows.results.length!==1)return fail('Task identity unavailable; no content saved',409);
  const row=rows.results[0];
  if(row.status==='COMPLETED')continue;
  if(completionGate(code,completeInput,{reason:contentConfirmation[code]}).missing.length){pending.push(code);continue}
  completionRows.push({row,code,fingerprint:await workflowDigest(code,completeInput)});
 }
 const automatic={completed:completionRows.map(x=>x.code),pending};
 const documentRef=hasScheduleV2(root)&&!hasFixedWeekly(root)?(env?.CAMPAIGN_ARCHIVE_BUCKET?await storeCampaignDocument(env.CAMPAIGN_ARCHIVE_BUCKET,{clientId:root.client_id,campaignId:root.campaign_id,kind,version:kind==='BRIEF'?briefVersion:revision},value):null):null;
 if(hasScheduleV2(root)&&!hasFixedWeekly(root)&&!documentRef)return fail('Private campaign archive unavailable',503);
 const event={...(actor.slackReceipt?{slackRequestFingerprint:actor.slackReceipt.fingerprint}:{}),briefScope,atomicCompletion:automatic,submittedCheckpoints:operationalSubmission?codes:[],operationMode:operationalSubmission?'OPERATIONAL':'ADMINISTRATIVE',requestFingerprint,action:kind==='BRIEF'?'CAMPAIGN_BRIEF_REVISED':b.publish?'CAMPAIGN_CONTENT_PUBLISHED':'CAMPAIGN_CONTENT_DRAFT_SAVED',kind,revision,briefVersion,
  actorUserId:actor.user_id,...(documentRef?{documentRef}:{}),...(kind==='BRIEF'?{previous:currentBrief(root).brief,content:value}:{})};
 const validAuth=writeAuth.filter((a):a is TaskAuthority=>!!a);
 const contentGuard=" AND status NOT IN ('CLOSED','ARCHIVED') AND EXISTS(SELECT 1 FROM client_registry d WHERE d.client_id=? AND d.operational_active=1)"+(!operationalSubmission?" AND EXISTS(SELECT 1 FROM user_registry WHERE user_id=? AND operational_active=1)":" AND "+validAuth.map(a=>'('+a.sql+')').join(' AND '));
 const contentArgs=[root.client_id,...(!operationalSubmission?[actor.user_id]:validAuth.flatMap(a=>a.args))];
 const guard=" FROM campaign_records r WHERE r.record_id=? AND r.record_type='CAMPAIGN' AND r.record_version=? AND r.status<>'ARCHIVED'"+contentGuard;
 const insert="INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) ";
 const statements=[
  db.prepare(insert+"SELECT ?,r.campaign_id,r.client_id,'EVENT',?,?,'RECORDED',?,?"+guard)
   .bind(eventId,event.action,actor.user_id,JSON.stringify(event),actor.user_id,root.record_id,root.record_version,...contentArgs)
 ];
 if(kind!=='BRIEF'){
  const id=root.campaign_id+':DOCUMENT:CONTENT:'+kind+':'+revision;
  const title=kind==='CALL_PLAYBOOK'?'Calling Playbook':'Email Drafts';
  statements.push(db.prepare(insert+"SELECT ?,r.campaign_id,r.client_id,'DOCUMENT',?,?,?,?,?"+guard)
   .bind(id,title,actor.user_id,b.publish?'PUBLISHED':'DRAFT',JSON.stringify({kind,revision,briefVersion,content:value,...(documentRef?{documentRef}:{})}),actor.user_id,root.record_id,root.record_version,...contentArgs));
 }
 let next:Record<string,unknown>={...p,contentSubmissions:proofs};
 if(kind==='BRIEF'){
  const brief=value as Brief;
  next={...next,brief,briefVersion,...(documentRef?{documentRefs:{...(typeof p.documentRefs==='object'&&p.documentRefs?p.documentRefs:{}),strategy:documentRef}}:{}),objective:brief.objective,hypothesis:brief.hypothesis,industry:brief.industries.join(', '),geography:brief.geographies.join(', ')};
 }
 statements.push(db.prepare("UPDATE campaign_records SET payload_json=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_type='CAMPAIGN' AND record_version=? AND status<>'ARCHIVED'"+contentGuard)
  .bind(JSON.stringify(next),actor.user_id,root.record_id,root.record_version,...contentArgs));
 // Commit the document, root, task receipts and immutable completion events
 // together. Event existence is the transaction sentinel; no normal second
 // reconciliation request is required. The authority guards above prove the
 // exact task versions before any business row can change.
 for(const {row,code,fingerprint} of completionRows){
  const receipt={policyVersion:1,fingerprint,completedVersion:row.record_version+1,actorUserId:actor.user_id,confirmedAt:submittedAtUtc,confirmation:contentConfirmation[code],briefVersion,completionSource:'CONTENT_SUBMISSION',submittedAtUtc};
  const completionId=eventId+':'+code;
  const completionEvent={action:'TASK_DELIVERABLE_CONFIRMED',taskId:row.record_id,previousStatus:row.status,nextStatus:'COMPLETED',reason:receipt.confirmation,actorUserId:actor.user_id,receipt,submissionEventId:eventId};
  statements.push(db.prepare(insert+"SELECT ?,campaign_id,client_id,'EVENT','TASK_DELIVERABLE_CONFIRMED',?,'RECORDED',?,? FROM campaign_records WHERE record_id=? AND record_type='TASK' AND record_version=? AND EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_type='EVENT')").bind(completionId,actor.user_id,JSON.stringify(completionEvent),actor.user_id,row.record_id,row.record_version,eventId));
  statements.push(db.prepare("UPDATE campaign_records SET status='COMPLETED',payload_json=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_type='TASK' AND record_version=? AND EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_type='EVENT')").bind(JSON.stringify({...json(row.payload_json),workflowReceipt:receipt}),actor.user_id,row.record_id,row.record_version,completionId));
 }
 const results=await db.batch(statements);
 if(results.some(r=>r.meta.changes!==1))return fail('Campaign changed; refresh before editing',409);
 return output({ok:true,revision,briefVersion,automatic});
}
function objectRecord(v:unknown):Record<string,unknown>{return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{}}
const contentConfirmation:Record<ContentCheckpoint,string>={'PLAN-01':'Campaign objective and hypothesis submitted','PLAN-02':'ICP and targeting criteria submitted','CONTENT-01':'Email drafts submitted for the current brief','CONTENT-02':'Calling playbook published for the current brief'};
/** A persisted submission is evidence, not an inferred attestation. Reconcile only
 * its exact fingerprint/document and original verified submitter. The
 * recorded task owner is not substituted for the employee who did the work. */
async function reconcileContentSafely(db:D1Database,env:CampaignEnv,campaignId:string){
 const completed:string[]=[],pending:string[]=[];
 try{
  const root=await loadRoot(db,campaignId);
  if(!root||['CLOSED','ARCHIVED'].includes(root.status)||isSimulation(root))return {completed,pending};
  const proofs=objectRecord(json(root.payload_json).contentSubmissions);
  const submitted=CONTENT_CHECKPOINTS.filter(code=>{
   const proof=objectRecord(proofs[code]);
   return numericId(proof.actorUserId)&&typeof proof.actorRole==='string'&&typeof proof.submittedAtUtc==='string';
  });
  pending.push(...submitted);
  let snapshot:Awaited<ReturnType<typeof loadWorkflow>>|undefined;
  for(const code of submitted){
   const proof=objectRecord(proofs[code]);
   if(!numericId(proof.actorUserId)||typeof proof.actorRole!=='string'||typeof proof.submittedAtUtc!=='string')continue;
   snapshot??=await loadWorkflow(db,root,env);
   const {state,rows}=snapshot;
   if(validatedCompletion(code,state)){pending.splice(pending.indexOf(code),1);continue}
   const matches=rows.filter(r=>r.record_type==='TASK'&&json(r.payload_json).taskCode===code);
   if(matches.length!==1||matches[0].status==='BLOCKED')continue;
   const row=matches[0],fingerprint=await workflowDigest(code,state);
   const doc=code==='CONTENT-01'?state.email:code==='CONTENT-02'?state.call:null;
   if(code.startsWith('PLAN')?proof.fingerprint!==fingerprint:!doc||proof.sourceId!==doc.id)continue;
   const employee=await db.prepare("SELECT user_id,display_name,slack_member_id,primary_role_code FROM user_registry WHERE user_id=? AND operational_active=1").bind(proof.actorUserId).first<{user_id:number;display_name:string;slack_member_id:string;primary_role_code:string}>();
   if(!employee||employee.primary_role_code!==proof.actorRole.toUpperCase())continue;
   const actor:Actor={user_id:employee.user_id,display_name:employee.display_name,slack_member_id:employee.slack_member_id,role:proof.actorRole};
   if(completionGate(code,state,{reason:contentConfirmation[code]}).missing.length)continue;
   const req=new Request('https://internal.invalid/campaign-submission',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'COMPLETED',reason:contentConfirmation[code],expectedVersion:row.record_version})});
   const result=await updateTask(db,actor,root,row.record_id,req,env,{fingerprint,submittedAtUtc:String(proof.submittedAtUtc),snapshot});
   if(result.ok){completed.push(code);pending.splice(pending.indexOf(code),1);snapshot=undefined}
   else if(result.status>=500)throw Error('Workflow reconciliation unavailable');
  }
 }catch(error){/* Content is already saved. No fabricated completion. */return {completed,pending,reconciliationUnavailable:true,...campaignFailure('content-reconciliation',error)};}
 return {completed,pending};
}

async function legacyContinuation(db:D1Database,env:CampaignEnv,actor:Actor,root:BaseRow,req:Request){
 if(hasScheduleV2(root))return fail('Use the versioned weekly schedule for this campaign',409);
 const payload=json(root.payload_json),snapshot=await loadWorkflow(db,root,env),{state,rows}=snapshot;
 const reviewTask=rows.find(r=>r.record_type==='TASK'&&json(r.payload_json).taskCode==='REVIEW-02');
 const authority=reviewTask&&isCampaignCollaborator(operationalActor(actor).role)?completionAuthority(actor,root,reviewTask,'REVIEW-02'):null;
 const canManage=!!authority&&['LIVE','IN_REVIEW'].includes(root.status)&&!isSimulation(root)&&!!await activeClient(db,root.client_id)&&!!await db.prepare('SELECT 1 ok WHERE '+authority.sql).bind(...authority.args).first();
 const receipt=reviewTask?objectRecord(json(reviewTask.payload_json).workflowReceipt):{};
 const recorded=validatedCompletion('REVIEW-02',state)&&['RETAIN','REFINE','REPLACE','STOP'].includes(String(receipt.decision))&&Number.isSafeInteger(receipt.briefVersion)&&Number(receipt.briefVersion)>0?{decision:receipt.decision as ReviewDecision,briefVersion:Number(receipt.briefVersion)}:null;
 const view=legacyView(payload,recorded,istDay(),root.record_version,canManage);
 if(req.method==='GET')return output({ok:true,...view});
 if(req.method!=='POST')return fail('Method not allowed',405);
 if(!canManage||!authority)return fail('Authorized campaign collaborator required',403);
 const b=legacyMutation(await readBody(req,5000));
 if(!b)return fail('Invalid continuation request; provide a specific rationale',400);
 const eventId=root.campaign_id+':EVENT:CONTINUATION:'+b.requestId;
 const fingerprint=JSON.stringify(Object.keys(b).sort().map(k=>[k,(b as unknown as Record<string,unknown>)[k]]));
 const existing=await db.prepare("SELECT created_by_user_id,json_extract(payload_json,'$.fingerprint') fingerprint FROM campaign_records WHERE record_id=? AND record_type='EVENT'").bind(eventId).first<{created_by_user_id:number;fingerprint:string}>();
 if(existing)return existing.created_by_user_id===actor.user_id&&existing.fingerprint===fingerprint?output({ok:true,already:true}):fail('Request ID already used',409);
 if(b.expectedVersion!==root.record_version)return fail('Campaign changed; refresh before continuing',409);
 let result:ReturnType<typeof applyLegacy>;
 try{result=applyLegacy(view,b,actor.user_id,new Date().toISOString())}catch(e){return fail(e instanceof Error?e.message:'Continuation unavailable',409)}
 const next=JSON.stringify({...payload,continuationV1:result.cycles,continuationV1InitialEnd:payload.continuationV1InitialEnd??view.plannedThrough,...(b.action==='REVIEW'?{decision:b.decision}:{})});
 if(next.length>65536)return fail('Campaign row storage limit reached; no changes made',409);
 const expected=JSON.stringify(rows.map(r=>[r.record_id,r.record_version]));
 const guard="EXISTS(SELECT 1 FROM campaign_records c JOIN client_registry d ON d.client_id=c.client_id AND d.operational_active=1 WHERE c.record_id=? AND c.record_type='CAMPAIGN' AND c.record_version=? AND c.status IN ('LIVE','IN_REVIEW')) AND "+authority.sql+" AND (SELECT COUNT(*) FROM campaign_records WHERE campaign_id=? AND client_id=? AND "+workflowRows+")=? AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN campaign_records x ON x.record_id=json_extract(j.value,'$[0]') AND x.record_version=json_extract(j.value,'$[1]') WHERE x.record_id IS NULL)";
 const token=crypto.randomUUID(),event={action:'CAMPAIGN_CONTINUATION_'+b.action,decision:b.decision??view.decision,reason:b.reason.trim(),weeks:b.weeks??null,actorUserId:actor.user_id,fingerprint,attemptToken:token,cycleNumber:result.cycles.length};
 const statements=[
  db.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) SELECT ?,?,?,'EVENT','CAMPAIGN_CONTINUATION',?,'RECORDED',?,? WHERE "+guard).bind(eventId,root.campaign_id,root.client_id,actor.user_id,JSON.stringify(event),actor.user_id,root.record_id,root.record_version,...authority.args,root.campaign_id,root.client_id,rows.length,expected),
  db.prepare("UPDATE campaign_records SET payload_json=?,status=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_type='CAMPAIGN' AND record_version=? AND EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND json_extract(payload_json,'$.attemptToken')=?)").bind(next,result.status,actor.user_id,root.record_id,root.record_version,eventId,token)
 ];
 const saved=await db.batch(statements);
 if(saved.some(r=>r.meta.changes!==1))return fail('Campaign, owner or review changed; refresh before continuing',409);
 return output({ok:true,cycleNumber:result.cycles.length,status:result.status});
}

async function campaignActivity(db:D1Database,actor:Actor,root:BaseRow,req:Request){
 const p=json(root.payload_json),rows=readActivity(p.dailyActivity),today=istDay();
 const launch=validDate(p.actualLaunchDate)?p.actualLaunchDate:null;
 const guard=activityEditorGuard(root.client_id,actor.user_id);
 const editable=actor.role==='atl'&&['LIVE','IN_REVIEW'].includes(root.status)&&!isSimulation(root)&&!!launch&&!!await db.prepare('SELECT 1 ok WHERE '+guard.sql+' AND EXISTS(SELECT 1 FROM client_registry WHERE client_id=? AND operational_active=1)').bind(...guard.args,root.client_id).first();
 if(req.method==='GET')return output({ok:true,rows,totals:activityTotals(rows),editable,launch,today,expectedVersion:root.record_version});
 if(req.method!=='POST')return fail('Method not allowed',405);
 if(!editable)return fail('Current assigned ATL required for launched campaign activity',403);
 const b=parseActivityInput(await readBody(req,2000),launch,today);
 if(!b)return fail('Invalid activity date or counts; connected calls cannot exceed calls made',400);
 const eventId=root.campaign_id+':EVENT:ACTIVITY:'+b.requestId;
 const fingerprint=JSON.stringify(b);
 const prior=await db.prepare("SELECT created_by_user_id,json_extract(payload_json,'$.fingerprint') fingerprint FROM campaign_records WHERE record_id=? AND campaign_id=? AND record_type='EVENT'").bind(eventId,root.campaign_id).first<{created_by_user_id:number;fingerprint:string}>();
 if(prior)return prior.created_by_user_id===actor.user_id&&prior.fingerprint===fingerprint?output({ok:true,already:true}):fail('Request ID already used',409);
 if(root.record_version!==b.expectedVersion)return fail('Campaign changed; refresh activity before editing',409);
 if(!rows[b.date]&&Object.keys(rows).length>=3660)return fail('Activity ledger capacity reached; request engineering review',409);
 const next={callsMade:b.callsMade,callsConnected:b.callsConnected,emailsSent:b.emailsSent,repliesReceived:b.repliesReceived,updatedBy:actor.user_id,updatedAtUtc:new Date().toISOString(),source:'ATL_MANUAL'};
 const event=JSON.stringify({action:'CAMPAIGN_ACTIVITY_RECORDED',date:b.date,previous:rows[b.date]??null,next,fingerprint,actorUserId:actor.user_id});
 const nextPayload=JSON.stringify({...p,dailyActivity:{...rows,[b.date]:next}});
 if(nextPayload.length>65536)return fail('Campaign row storage limit reached; preserve existing activity and request audited storage maintenance',409);
 const result=await db.batch([
  db.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) SELECT ?,c.campaign_id,c.client_id,'EVENT','CAMPAIGN_ACTIVITY_RECORDED',?,'RECORDED',?,? FROM campaign_records c JOIN client_registry d ON d.client_id=c.client_id AND d.operational_active=1 WHERE c.record_id=? AND c.record_type='CAMPAIGN' AND c.record_version=? AND c.status IN ('LIVE','IN_REVIEW') AND coalesce(json_extract(c.payload_json,'$.simulation'),0)=0 AND "+guard.sql).bind(eventId,actor.user_id,event,actor.user_id,root.record_id,root.record_version,...guard.args),
  db.prepare("UPDATE campaign_records SET payload_json=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_type='CAMPAIGN' AND record_version=? AND EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_type='EVENT')").bind(nextPayload,actor.user_id,root.record_id,root.record_version,eventId)
 ]);
 if(result.some(r=>r.meta.changes!==1))return fail('Campaign or ATL assignment changed; refresh before saving',409);
 return output({ok:true});
}

async function ensureManifest(root:BaseRow,env:CampaignEnv):Promise<Response>{
 if(!env.CAMPAIGN_ARCHIVE_BUCKET)return fail('Connect a private R2 bucket as CAMPAIGN_ARCHIVE_BUCKET first',503);
 const prefix=storagePrefix(root.client_id,root.campaign_id);
 await env.CAMPAIGN_ARCHIVE_BUCKET.put(prefix+'manifest.json',JSON.stringify({
  schema:'LYNX_CAMPAIGN_MANIFEST/v1',clientId:root.client_id,
  campaignId:root.campaign_id,createdAtUtc:root.created_at_utc
 }),{httpMetadata:{contentType:'application/json'}});
 return output({ok:true,storage_prefix:prefix,storage_status:'INITIALIZED'});
}
async function queueSlackCampaignRefresh(env:CampaignEnv,campaignId:string){
 if(env.LYNX_CAMPAIGN_SLACK_ENABLED!=='true'||!validSlackCampaignId(campaignId))return;
 const token=env.LYNX_CAMPAIGN_SLACK_BRIDGE_TOKEN||'';
 if(!env.CHUCK_OTP_DELIVERY||token.length<32||token.length>512)throw Error('Campaign Slack bridge unavailable');
 const r=await env.CHUCK_OTP_DELIVERY.fetch('https://chuck.internal/internal/lynx-campaigns/v1/enqueue',{method:'POST',redirect:'manual',headers:{'content-type':'application/json','x-chuck-campaign-bridge':token},body:JSON.stringify({campaignId})});
 if(r.status!==202)throw Error('Campaign Slack queue rejected');
}
export async function handleCampaignRequest(request:Request,env:CampaignEnv,ctx?:Pick<ExecutionContext,'waitUntil'>):Promise<Response>{
 const response=await campaignApiBoundary(()=>dispatchCampaignRequest(request,env));
 if(ctx&&response.ok&&env.LYNX_CAMPAIGN_SLACK_ENABLED==='true'&&['POST','PATCH'].includes(request.method)){
  const pathname=new URL(request.url).pathname;
  const job=async()=>{
   const match=/^\/api\/ops-campaigns\/([^/]+)(?:\/|$)/.exec(pathname);
   const id=pathname==='/api/ops-campaigns'?(await response.clone().json() as {campaign_id?:string}).campaign_id:match?.[1];
   if(validSlackCampaignId(id))await queueSlackCampaignRefresh(env,id);
  };
  // Slack is a projection, not part of the canonical write transaction.
  ctx.waitUntil(job().catch(()=>{console.error('Campaign Slack refresh enqueue failed; canonical write retained')}));
 }
 return response;
}
async function dispatchCampaignRequest(request:Request,env:CampaignEnv):Promise<Response>{
 if(env.LYNX_CAMPAIGNS_ENABLED!=='true')return fail('Campaign Launcher is disabled',404);
 if(!env.injcoedb)return fail('Central directory unavailable',503);
  const actor=await getActor(request,env);
  if(!actor)return fail('Verified campaign team login required',401);
  const url=new URL(request.url),path=url.pathname;
  const write=request.method!=='GET';
  if(write&&(!allowedOrigin(request)||env.LYNX_CAMPAIGNS_WRITES_ENABLED!=='true'))
   return fail('Campaign writes are disabled or the request origin is invalid',403);
  const db=env.injcoedb;
  if(path==='/api/ops-campaigns/schedule-register'&&request.method==='GET')return readCoeScheduleRegister(db,actor);
  if(path==='/api/ops-campaigns/research-register'&&request.method==='GET'){
   if(!canUseResearchRegister(actor.role))return fail('Verified COE or Super Admin role required',403);
   const q=parseResearchQuery(url.searchParams);
   if(!q)return fail('Invalid research register filters',400);
   const sql=researchRegisterQuery(actor,q);
   const [page,count]=await Promise.all([db.prepare(sql.sql).bind(...sql.params).all<Record<string,unknown>>(),db.prepare(sql.countSql).bind(...sql.countParams).first<{total:number}>()]);
   if(!page.success||!count)return fail('Research register unavailable',503);
   const rows=page.results.slice(0,RESEARCH_PAGE_SIZE);
   return output({ok:true,rows,total:count.total,next:page.results.length>RESEARCH_PAGE_SIZE?rows[rows.length-1].campaign_id:null,today:istDay(),viewerUserId:actor.user_id,canAdmin:actor.role==='super_admin',schedulingV2:env.LYNX_CAMPAIGN_SCHEDULING_V2_ENABLED!=='false'||rows.some(r=>r.schedule_version===2)});
  }
  if(path==='/api/ops-campaigns/clients'&&request.method==='GET'){
   const ids=await readableClientIds(db,actor);
   if(ids.length===0)return output({ok:true,clients:[],canCreate:false,canAdmin:actor.role==='super_admin'});
   const clients=await campaignClientOptions(db,ids);
   return output({ok:true,clients,canCreate:campaignCreatorRoles.has(actor.role),canAdmin:actor.role==='super_admin',schedulingV2:env.LYNX_CAMPAIGN_SCHEDULING_V2_ENABLED!=='false'&&(isPortfolioManager(actor.role)||actor.role==='super_admin')});
  }
  // Compact, explicitly requested predecessor/reuse choices; never scan the full portfolio.
  if(path==='/api/ops-campaigns/choices'&&request.method==='GET'){
   const raw=url.searchParams.get('clientId')||'';
   const clientId=Number(raw);
   if(!/^\d+$/.test(raw)||!numericId(clientId))return fail('Invalid client ID',400);
   if(!(await readableClientIds(db,actor)).includes(clientId))return fail('Campaign access not assigned',403);
   const rows=await db.prepare(
    "SELECT campaign_id,title FROM campaign_records WHERE client_id=? AND record_type='CAMPAIGN' AND status<>'ARCHIVED' AND coalesce(json_extract(payload_json,'$.simulation'),0)=0 "+
    "ORDER BY created_at_utc DESC,campaign_id DESC LIMIT 201"
   ).bind(clientId).all<{campaign_id:string;title:string}>();
   return output({ok:true,campaigns:rows.results.slice(0,200),scan_truncated:rows.results.length>200});
  }
  if(path==='/api/ops-campaigns/client-register'&&request.method==='GET'){
   if(url.searchParams.size)return fail('Unexpected campaign register parameter',400);
   const ids=await readableClientIds(db,actor);
   const {year,month,day}=istParts(new Date());
   const today=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
   const query=campaignClientRegisterQuery(actor,ids,today);
   const result=await db.prepare(query.sql).bind(...query.params).all();
   if(!result.success)return fail('Client campaign register unavailable',503);
   return output({ok:true,clients:result.results,today});
  }
  if(path==='/api/ops-campaigns'&&request.method==='GET'){
   const raw=url.searchParams.get('clientId');
   if(raw!==null&&(!/^[1-9]\d*$/.test(raw)||!numericId(Number(raw))))return fail('Invalid client ID',400);
   const selected=raw===null?null:Number(raw);
   const ids=await readableClientIds(db,actor),scope=campaignVisibility(actor,ids);
   const rows=await db.prepare(
    "SELECT c.*,u.display_name AS owner_name, "+
    "COALESCE(cr.display_name,cr.account_key) AS client_name, "+
    "(SELECT COUNT(*) FROM campaign_records t WHERE t.campaign_id=c.campaign_id AND t.record_type='TASK') AS tasks_total, "+
    "(SELECT COUNT(*) FROM campaign_records t WHERE t.campaign_id=c.campaign_id AND t.record_type='TASK' AND t.status='COMPLETED') AS tasks_completed, "+
    "(SELECT COUNT(*) FROM campaign_records t WHERE t.campaign_id=c.campaign_id AND t.record_type='TASK' AND t.status<>'COMPLETED') AS tasks_pending, "+
    "(SELECT COUNT(*) FROM campaign_records t WHERE t.campaign_id=c.campaign_id AND t.record_type='TASK' AND t.status<>'COMPLETED' AND t.due_date<date('now','+5 hours','+30 minutes')) AS tasks_overdue, "+
    "(SELECT COUNT(*) FROM campaign_records t WHERE t.campaign_id=c.campaign_id AND t.record_type='TASK' AND t.status='BLOCKED') AS tasks_blocked, "+
    "(SELECT COUNT(*) FROM campaign_records t WHERE t.campaign_id=c.campaign_id AND t.record_type='TASK' AND t.status<>'COMPLETED' AND t.owner_user_id IS NULL) AS tasks_unassigned "+
    "FROM campaign_records c LEFT JOIN user_registry u ON u.user_id=c.owner_user_id "+
    "JOIN client_registry cr ON cr.client_id=c.client_id "+
    "WHERE c.record_type='CAMPAIGN' AND ("+scope.sql+") "+
    (selected===null?'':'AND c.client_id=? ')+
    "ORDER BY c.created_at_utc DESC,c.campaign_id DESC LIMIT 201"
   ).bind(...scope.params,...(selected===null?[]:[selected])).all<BaseRow>();
   if(!rows.success)return fail('Campaign register unavailable',503);
   const visible=rows.results.slice(0,200);
   const selectedClient=selected===null?null:visible.length?{client_id:selected,client_name:visible[0].client_name||String(selected)}:ids.includes(selected)?await activeClient(db,selected):null;
   if(selected!==null&&!selectedClient)return fail('Campaign access not assigned',403);
   return output({ok:true,campaigns:visible.map(display),client:selectedClient,scan_truncated:rows.results.length>200});
  }
  if(path==='/api/ops-campaigns'&&request.method==='POST')
   return createCampaign(db,actor,request,env);
  const activityMatch=/^\/api\/ops-campaigns\/([^/]+)\/activity-metrics$/.exec(path);
  if(activityMatch&&pathPattern.test(activityMatch[1])){
   const root=await loadRoot(db,activityMatch[1]);
   if(!root)return fail('Campaign not found',404);
   if(!await canReadCampaign(db,actor,root))return fail('Campaign access not assigned',403);
   return campaignActivity(db,actor,root,request);
  }
  const continuationMatch=/^\/api\/ops-campaigns\/([^/]+)\/continuation$/.exec(path);
  if(continuationMatch&&pathPattern.test(continuationMatch[1])){
   const root=await loadRoot(db,continuationMatch[1]);
   if(!root)return fail('Campaign not found',404);
   if(!await canReadCampaign(db,actor,root))return fail('Campaign access not assigned',403);
   return legacyContinuation(db,env,actor,root,request);
  }
  const scheduleMatch=/^\/api\/ops-campaigns\/([^/]+)\/schedule$/.exec(path);
  if(scheduleMatch&&pathPattern.test(scheduleMatch[1])){
   const root=await loadRoot(db,scheduleMatch[1]);
   if(!root)return fail('Campaign not found',404);
   if(!await canReadCampaign(db,actor,root))return fail('Campaign access not assigned',403);
   if(request.method==='GET'){const detail=await getScheduleDetail(db,hasFixedWeekly(root)&&!isSimulation(root)?operationalActor(actor):actor,root);return output({ok:true,...detail,permissions:env.LYNX_CAMPAIGN_SCHEDULING_V2_ENABLED!=='false'?detail.permissions:{manage:false,submit:false}})}
   if(request.method==='POST'&&env.LYNX_CAMPAIGN_SCHEDULING_V2_ENABLED!=='false')return mutateSchedule(db,env,(hasFixedWeekly(root)||!hasScheduleV2(root))&&!isSimulation(root)?operationalActor(actor):actor,root,request,(_root,_actor,delivery,newLinkId,reason)=>verifyInitialScheduledDelivery(db,env,root,actor,delivery,newLinkId,reason));
   return fail('Schedule writes unavailable',403);
  }
  const adminMatch=/^\/api\/ops-campaigns\/([^/]+)\/admin$/.exec(path);
  if(adminMatch&&pathPattern.test(adminMatch[1])){
   if(actor.role!=='super_admin')return fail('Verified Super Admin required',403);
   const root=await loadRoot(db,adminMatch[1]);
   if(!root)return fail('Campaign not found',404);
   return await handleCampaignAdmin(request,db,actor,root);
  }
  const evidenceMatch=/^\/api\/ops-campaigns\/([^/]+)\/evidence(\/choices)?$/.exec(path);
  if(evidenceMatch&&pathPattern.test(evidenceMatch[1])){
   const root=await loadRoot(db,evidenceMatch[1]);
   if(!root)return fail('Campaign not found',404);
   if(!await canReadCampaign(db,actor,root))return fail('Campaign access not assigned',403);
   const submission=request.method==='POST'&&!evidenceMatch[2]&&!hasScheduleV2(root)?await readBody(request.clone(),5000):null;
   const response=await handleCampaignEvidence(request,env,db,actor,root,!!evidenceMatch[2]);
   if(response.ok&&submission?.kind==='WORKBOOK'&&submission.action==='MAP'&&actor.role!=='super_admin'){
    try{
     const fresh=await loadRoot(db,root.campaign_id);
     if(fresh){
      const {state,rows}=await loadWorkflow(db,fresh,env,true);
      const task=rows.find(r=>r.record_type==='TASK'&&json(r.payload_json).taskCode==='LIST-01'&&r.owner_user_id===actor.user_id);
      const link=rows.find(r=>r.record_type==='METRIC'&&r.created_by_user_id===actor.user_id&&json(r.payload_json).sourceId===submission.sourceId);
      if(task&&link&&state.workbooks.some(w=>w.id===link.record_id)&&!validatedCompletion('LIST-01',state)&&task.status!=='BLOCKED'&&task.status!=='COMPLETED'&&!completionGate('LIST-01',state,{reason:'Verified prospect workbook submitted'}).missing.length){
       const internal=new Request('https://internal.invalid/workbook-submission',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'COMPLETED',reason:'Verified prospect workbook submitted',expectedVersion:task.record_version})});
       await updateTask(db,actor,fresh,task.record_id,internal,env);
      }
     }
    }catch{/* Mapping saved; pending validation stays visible, never fabricate completion. */}
   }
   return response;
  }
  const contentMatch=/^\/api\/ops-campaigns\/([^/]+)\/content(?:\/(BRIEF|CALL_PLAYBOOK|EMAIL_SEQUENCE))?$/.exec(path);
  if(contentMatch&&pathPattern.test(contentMatch[1])){
   const root=await loadRoot(db,contentMatch[1]);
   if(!root)return fail('Campaign not found',404);
   const readable=await canReadCampaign(db,actor,root);
   const permissions=readable?undefined:await contentPermissions(db,actor,root);
   if(permissions&&!permissions.call&&!permissions.email)return fail('Campaign access not assigned',403);
   if(request.method==='GET'&&!contentMatch[2])return contentDetail(db,actor,root,permissions);
   if(request.method==='POST'&&contentMatch[2])return saveContent(db,actor,root,request,contentMatch[2] as ScriptKind|'BRIEF',env);
   return fail('Method not allowed',405);
  }
  const match=/^\/api\/ops-campaigns\/([^/]+)(?:\/tasks\/([^/]+)(\/notes)?)?(\/storage)?$/.exec(path);
  if(!match||!pathPattern.test(match[1]))return fail('Campaign route not found',404);
  const root=await loadRoot(db,match[1]);
  if(!root)return fail('Campaign not found',404);
  if(!await canReadCampaign(db,actor,root))return fail('Campaign access not assigned',403);
  if(write&&root.status==='ARCHIVED')return fail('Restore the archived campaign before editing',409);
  if(match[4]){
   if(request.method!=='POST')return fail('Method not allowed',405);
   if(actor.user_id!==root.owner_user_id&&!await isCampaignTeamManager(db,actor,root.client_id))
    return fail('Campaign manager required',403);
   return ensureManifest(root,env);
  }
  if(match[2]){
   const taskId=decodeURIComponent(match[2]);
   if(!taskId.startsWith(root.campaign_id+':TASK:'))return fail('Task ID mismatch',404);
   if(match[3]&&request.method==='POST')return addTaskNote(db,actor,root,taskId,request);
   if(!match[3]&&request.method==='PATCH')return updateTask(db,actor,root,taskId,request,env);
   return fail('Method not allowed',405);
  }
  if(request.method==='GET')return output({ok:true,canAdmin:actor.role==='super_admin',...await asJson(db,root,env,actor),...(hasScheduleV2(root)?{schedule:await getScheduleDetail(db,hasFixedWeekly(root)&&!isSimulation(root)?operationalActor(actor):actor,root).then(s=>env.LYNX_CAMPAIGN_SCHEDULING_V2_ENABLED!=='false'?s:{...s,permissions:{manage:false,submit:false}})}:root.status==='DRAFT'?{weeklyAdoptionAllowed:(await weeklyPermissions(db,operationalActor(actor),root)).manage}: {})});
  return fail('Method not allowed',405);
}


/** Internal service identity authenticates the signed Slack adapter; a live
 * employee mapping and exact assigned responsibility independently authorize
 * each action. No user-supplied role or general OTP impersonation.
 */
async function slackCampaignActor(db:D1Database,env:CampaignEnv,slackId:string):Promise<Actor|null>{
 if(!slackPilotUser(env,slackId))return null;
 const rows=await db.prepare("SELECT DISTINCT u.user_id,u.display_name,u.slack_member_id,u.primary_role_code FROM user_registry u JOIN lynx_otp_identities i ON i.slack_member_id=u.slack_member_id AND i.active=1 JOIN org_people sp ON sp.member_id=u.slack_member_id AND sp.active=1 AND sp.role=u.primary_role_code WHERE u.slack_member_id=? AND u.operational_active=1 AND u.primary_role_code IN ('PM','ATL') AND NOT EXISTS(SELECT 1 FROM user_registry dup WHERE dup.slack_member_id=u.slack_member_id AND dup.user_id<>u.user_id) LIMIT 2").bind(slackId).all<{user_id:number;display_name:string;slack_member_id:string;primary_role_code:string}>();
 if(!rows.success)throw Error('Slack campaign identity unavailable');
 const row=rows.results[0];if(rows.results.length!==1||!row||!numericId(row.user_id)||row.slack_member_id!==slackId)return null;
 return {user_id:row.user_id,display_name:row.display_name,slack_member_id:row.slack_member_id,role:row.primary_role_code.toLowerCase(),slackAssignedOnly:true};
}
async function slackTaskMode(db:D1Database,root:BaseRow,code:string,actorRole:string){
 if(code==='LIST-01'||code==='LIST-02'&&hasFixedWeekly(root)||code==='LAUNCH-01'&&hasFixedWeekly(root)&&!isPortfolioManager(actorRole))return 'LYNX_ONLY';
 // Existing scripts may have multiple drafts or additional fields. Keep
 // revisions in the full native editor; Slack can publish only a first draft.
 if(code==='CONTENT-01'||code==='CONTENT-02'){
  const prefix=root.campaign_id+':DOCUMENT:CONTENT:'+(code==='CONTENT-01'?'EMAIL_SEQUENCE':'CALL_PLAYBOOK')+':';
  if(await db.prepare("SELECT 1 AS ok FROM campaign_records WHERE campaign_id=? AND record_type='DOCUMENT' AND status IN ('DRAFT','PUBLISHED') AND instr(record_id,?)=1 LIMIT 1").bind(root.campaign_id,prefix).first())return 'LYNX_ONLY';
 }
 return CONTENT_CHECKPOINTS.includes(code as ContentCheckpoint)?'CONTENT':'CONFIRM';
}
export async function handleCampaignSlackBridge(request:Request,env:CampaignEnv):Promise<Response>{
 return campaignApiBoundary(async()=>{
  if(!slackCampaignAuthorized(request,env)||env.LYNX_CAMPAIGNS_ENABLED!=='true'||!env.injcoedb)return fail('Not found',404);
  const path=new URL(request.url).pathname;
  if(!['snapshot','submit','catalog'].some(part=>path===SLACK_CAMPAIGN_PATH+part))return fail('Not found',404);
  const body=await readBody(request,30000);if(!body)return fail('Invalid bridge request',400);
  const db=env.injcoedb;
  if(path===SLACK_CAMPAIGN_PATH+'catalog'){
   if(Object.keys(body).length!==1||!(body.after===''||validSlackCampaignId(body.after)))return fail('Invalid catalog cursor',400);
   // Include closed/archived roots so a prior Slack projection can be retired,
   // without creating rows for historical campaigns. Keyset paging is bounded.
   const page=await db.prepare("SELECT campaign_id FROM campaign_records WHERE record_type='CAMPAIGN' AND campaign_id>? AND coalesce(json_extract(payload_json,'$.simulation'),0)=0 ORDER BY campaign_id LIMIT 6").bind(body.after as string).all<{campaign_id:string}>();
   if(!page.success)return fail('Campaign refresh catalog unavailable',503);
   const ids=page.results.slice(0,5).map(r=>r.campaign_id);
   if(!ids.every(validSlackCampaignId))return fail('Invalid canonical campaign identity',409);
   return output({ok:true,campaignIds:ids,next:page.results.length>5?ids.at(-1):null});
  }
  if(path===SLACK_CAMPAIGN_PATH+'snapshot'){
   if(Object.keys(body).length!==1||!validSlackCampaignId(body.campaignId))return fail('Invalid campaign snapshot request',400);
   const root=await loadRoot(db,body.campaignId);
   if(!root||isSimulation(root)||!slackCampaignOpen(root.status)||!await activeClient(db,root.client_id))
    return output({ok:true,campaignId:body.campaignId,eligible:false,tasks:[]});
   const {state:rawState,rows}=await loadWorkflow(db,root,env,false);
   let state=rawState;
   const tasks=rows.filter(r=>r.record_type==='TASK');
   const schedule=hasScheduleV2(root)?await readCampaignCycles(db,root.campaign_id,root.client_id):null;
   const mappings=new Map(rows.filter(r=>r.record_type==='METRIC'&&r.status==='LINKED'&&json(r.payload_json).evidenceKind==='WORKBOOK').map(r=>[r.record_id,r]));
   let workbookEvidenceAvailable=true;
   let sources=new Map<number,SlackWorkbookSource>();
   const receiptValid=(cycle:Cycle,r:WorkbookReceipt,d:Delivery)=>slackWorkbookReceiptMatches(r,d,cycle,mappings.has(r.mappingRecordId)?json(mappings.get(r.mappingRecordId)!.payload_json):undefined,sources.get(r.workbookId));
   try{
    if(schedule){
     if(rawState.workbooks.length||schedule.cycles.some(c=>c.deliveries.some(d=>d.submissions.length)))sources=await verifiedScheduleWorkbooks(env,root.client_id);
     const validMappings=new Set(schedule.cycles.flatMap(c=>c.deliveries.flatMap(d=>d.submissions.filter(r=>r.verification?.status!=='REJECTED'&&receiptValid(c,r,d)).map(r=>r.mappingRecordId))));
     state=await signWorkflow({...rawState,workbooks:rawState.workbooks.filter(w=>validMappings.has(w.id))});
    }else if(rawState.workbooks.length){
     const links=rawState.workbooks.flatMap(w=>{const row=mappings.get(w.id),sourceId=row?Number(json(row.payload_json).sourceId):0;return row&&numericId(sourceId)?[{record_id:row.record_id,record_version:row.record_version,sourceId}]:[]});
     state=await signWorkflow({...rawState,workbooks:await verifiedWorkflowWorkbooks(env,root,links)});
    }
   }catch{
    workbookEvidenceAvailable=false;sources.clear();state=await signWorkflow({...rawState,workbooks:[]});
    console.warn('Campaign Slack workbook evidence unavailable; no current evidence completion projected');
   }
   const initialCycle=schedule?.cycles[0],initialDelivery=initialCycle?.deliveries.find(d=>d.week===1);
   const initialAccepted=initialDelivery?.submissions.filter(r=>r.verification?.status!=='REJECTED')??[];
   const initialReviewVerified=!hasFixedWeekly(root)||!!(initialCycle&&initialDelivery&&initialAccepted.length&&initialAccepted.every(r=>r.verification?.status==='VERIFIED'&&receiptValid(initialCycle,r,initialDelivery)));
   const targetingReady=validatedCompletion('PLAN-02',state)&&completionGate('PLAN-02',state).missing.length===0;
   const finalGuards:TaskAuthority[]=[];
   // Evaluate all current assignment rows, including inactive and conflicted
   // entries. Filtering invalid rows before checking uniqueness can hide conflicts.
   const readAssignments=()=>db.prepare("SELECT DISTINCT a.responsibility,a.user_id,a.evidence_status,u.primary_role_code,u.operational_active FROM v_client_team_assignment_rows a LEFT JOIN user_registry u ON u.user_id=a.user_id WHERE a.client_id=? AND a.effective_to_utc IS NULL AND a.responsibility IN ('COE','ATL') ORDER BY a.responsibility,a.user_id,a.evidence_status").bind(root.client_id).all<{responsibility:string;user_id:number;evidence_status:string|null;primary_role_code:string|null;operational_active:number|null}>();
   const assignments=await readAssignments();
   if(!assignments.success)return fail('Campaign team assignment unavailable',503);
   const assigned=(role:'COE'|'ATL')=>{
    const rows=assignments.results.filter(a=>a.responsibility===role);
    const a=rows[0];
    return rows.length===1&&a.operational_active===1&&!!a.evidence_status&&a.evidence_status!=='CONFLICT_REVIEW'&&numericId(a.user_id)&&(role==='COE'?isSlackResearchRole(a.primary_role_code??''):a.primary_role_code==='ATL')?[a.user_id]:[];
   };
   const coeIds=assigned('COE'),atlIds=assigned('ATL');
   const owners=[...new Set([...tasks.map(t=>t.owner_user_id),...coeIds,...atlIds,...(schedule?.cycles.map(c=>c.coeId)??[])].filter(numericId))];
   const readDirectory=()=>db.prepare("SELECT DISTINCT u.user_id,u.display_name,u.slack_member_id,u.primary_role_code FROM user_registry u JOIN lynx_otp_identities i ON i.slack_member_id=u.slack_member_id AND i.active=1 JOIN org_people sp ON sp.member_id=u.slack_member_id AND sp.active=1 AND sp.role=u.primary_role_code WHERE u.operational_active=1 AND u.primary_role_code IN ('PM','ATL','COE','COE_ATL','COE_TL') AND NOT EXISTS(SELECT 1 FROM user_registry dup WHERE dup.slack_member_id=u.slack_member_id AND dup.user_id<>u.user_id) AND u.user_id IN (SELECT value FROM json_each(?)) ORDER BY u.user_id,u.slack_member_id,u.primary_role_code").bind(JSON.stringify(owners)).all<{user_id:number;display_name:string;slack_member_id:string;primary_role_code:string}>();
   const directory=await readDirectory();
   if(!directory.success)return fail('Campaign recipient identity unavailable',503);
   const snapshots=[];
   for(const row of tasks){
    const code=String(json(row.payload_json).taskCode||'');
    if(code==='LIST-01'&&schedule||code==='LIST-02'&&hasFixedWeekly(root))continue;
    if(!isSlackCampaignCode(code)||!validDate(row.due_date)||row.record_id!==root.campaign_id+':TASK:'+code||tasks.filter(r=>json(r.payload_json).taskCode===code).length!==1)continue;
    const candidates=directory.results.filter(u=>u.user_id===row.owner_user_id&&slackPilotUser(env,u.slack_member_id));
    if(candidates.length!==1)continue;const u=candidates[0];
    if((code==='LIST-01')!==isSlackResearchRole(u.primary_role_code))continue;
    const actor:Actor={user_id:u.user_id,display_name:u.display_name,role:u.primary_role_code.toLowerCase(),slack_member_id:u.slack_member_id,slackAssignedOnly:true};
    const authority=completionAuthority(actor,root,row,code);
    if(!authority||!await db.prepare('SELECT 1 AS ok WHERE '+authority.sql).bind(...authority.args).first())continue;
    finalGuards.push(authority);
    const researchHandoff=code==='LIST-01'||code==='LIST-02';
    const evidenceValid=!researchHandoff||workbookEvidenceAvailable&&state.workbooks.length>0&&(code!=='LIST-02'||initialReviewVerified);
    const validated=validatedCompletion(code,state)&&evidenceValid;
    const reviewDue=!['REVIEW-01','REVIEW-02'].includes(code)||completionGate(code,state).missing.length===0;
    const notify=row.status!=='COMPLETED'&&row.status!=='BLOCKED'&&reviewDue&&(code==='LIST-01'?targetingReady:code==='LIST-02'?state.workbooks.length>0:true);
    const label=researchHandoff&&row.status==='COMPLETED'&&!evidenceValid?(!workbookEvidenceAvailable?'Evidence unavailable - use LYNX':'Evidence needs review - use LYNX'):
      code==='LIST-01'&&!targetingReady&&row.status!=='COMPLETED'?'Waiting for targeting':
      code==='LIST-02'&&!state.workbooks.length&&row.status!=='COMPLETED'?'Waiting for workbook submission':
      !reviewDue&&row.status!=='COMPLETED'?'Review not yet due':null;
    snapshots.push({authorized:true,simulation:false,activeClient:true,campaignStatus:root.status,
     campaignId:root.campaign_id,clientId:root.client_id,taskId:row.record_id,taskCode:code,
     taskVersion:row.record_version,rootVersion:root.record_version,mode:await slackTaskMode(db,root,code,actor.role),
     assigneeRole:u.primary_role_code,assigneeId:u.user_id,slackUserId:u.slack_member_id,
     title:row.title,client:root.client_name||String(root.client_id),campaign:root.title,
     status:row.status,dueDate:row.due_date,validatedComplete:validated,notify,...(label?{statusLabel:label}:{}),
     lynxUrl:slackCampaignUrl(root.client_id,root.campaign_id)});
   }
   // Fixed weekly uses the current verified assigned researcher; older
   // capacity schedules retain their frozen owner. No oversight duplicates.
   if(schedule&&coeIds.length===1){
    const u=directory.results.find(x=>x.user_id===coeIds[0]&&isSlackResearchRole(x.primary_role_code)&&slackPilotUser(env,x.slack_member_id));
    if(u){
     const scope=researchClientScope({user_id:u.user_id,role:u.primary_role_code.toLowerCase()},true);
     const allowed=await db.prepare('SELECT 1 ok WHERE ? IN ('+scope.sql+')').bind(root.client_id,...scope.params).first();
     if(allowed)finalGuards.push({sql:'? IN ('+scope.sql+')',args:[root.client_id,...scope.params]});
     if(allowed)for(const [i,cycle] of schedule.cycles.entries()){
      if(cycle.policy!=='FIXED_WEEKLY'&&cycle.coeId!==u.user_id)continue;
      for(const delivery of slackDeliveryRows(cycle,schedule.rows[i].record_version,state.today,targetingReady,(r,d)=>receiptValid(cycle,r,d),workbookEvidenceAvailable)){
       snapshots.push({...delivery,authorized:true,simulation:false,activeClient:true,campaignStatus:root.status,campaignId:root.campaign_id,clientId:root.client_id,rootVersion:root.record_version,assigneeRole:u.primary_role_code,assigneeId:u.user_id,slackUserId:u.slack_member_id,client:root.client_name||String(root.client_id),campaign:root.title,lynxUrl:slackCampaignUrl(root.client_id,root.campaign_id)});
      }
     }
    }
   }
   // Weekly verification is assigned to the current unique ATL, not the
   // historical first LIST-02 owner. Use the same scope as native verification.
   if(schedule&&hasFixedWeekly(root)&&atlIds.length===1){
    const u=directory.results.find(x=>x.user_id===atlIds[0]&&x.primary_role_code==='ATL'&&slackPilotUser(env,x.slack_member_id));
    if(u){
     const scope=campaignCollaboratorGuard({user_id:u.user_id,role:'atl'},root.client_id);
     if(await db.prepare('SELECT 1 ok WHERE '+scope.sql).bind(...scope.args).first()){
      finalGuards.push(scope);
      for(const [i,cycle] of schedule.cycles.entries()){
       for(const delivery of slackDeliveryReviewRows(cycle,schedule.rows[i].record_version,state.today,targetingReady,(r,d)=>receiptValid(cycle,r,d),workbookEvidenceAvailable)){
        snapshots.push({...delivery,authorized:true,simulation:false,activeClient:true,campaignStatus:root.status,campaignId:root.campaign_id,clientId:root.client_id,rootVersion:root.record_version,assigneeRole:u.primary_role_code,assigneeId:u.user_id,slackUserId:u.slack_member_id,client:root.client_name||String(root.client_id),campaign:root.title,lynxUrl:slackCampaignUrl(root.client_id,root.campaign_id)});
       }
      }
     }
    }
   }
   if(snapshots.length>150)return fail('Campaign Slack projection exceeds pilot limit',409);
   if(schedule){
    const freshSchedule=await readCampaignCycles(db,root.campaign_id,root.client_id);
    if(freshSchedule.rows.length!==schedule.rows.length||schedule.rows.some((row,i)=>row.record_id!==freshSchedule.rows[i].record_id||row.record_version!==freshSchedule.rows[i].record_version))return fail('Campaign schedule changed during snapshot; refresh',409);
   }
   const fresh=await loadRoot(db,root.campaign_id);
   if(!fresh||fresh.record_version!==root.record_version||fresh.status!==root.status||!await activeClient(db,root.client_id))return fail('Campaign changed during snapshot; refresh',409);
   const versions=await db.prepare("SELECT record_id,record_version FROM campaign_records WHERE campaign_id=? AND client_id=? AND "+workflowRows+" ORDER BY record_id LIMIT 2001").bind(root.campaign_id,root.client_id).all<{record_id:string;record_version:number}>();
   const same=versions.success&&versions.results.length===rows.length&&rows.every(t=>versions.results.some(v=>v.record_id===t.record_id&&v.record_version===t.record_version));
   if(!same)return fail('Campaign tasks or evidence changed during snapshot; refresh',409);
   const finalDirectory=await readDirectory();
   if(!finalDirectory.success||JSON.stringify(finalDirectory.results)!==JSON.stringify(directory.results))return fail('Employee identity changed during snapshot; refresh',409);
   const finalAssignments=await readAssignments();
   if(!finalAssignments.success||JSON.stringify(finalAssignments.results)!==JSON.stringify(assignments.results))return fail('Campaign team changed during snapshot; refresh',409);
   // Re-evaluate every delivered task/recipient's exact current SQL guard.
   // A role, assignment or OTP deactivation can change without a root write.
   if(finalGuards.length){
    const checked=await db.batch(finalGuards.map(g=>db.prepare('SELECT 1 AS ok WHERE '+g.sql).bind(...g.args)));
    if(checked.some(r=>!r.success||r.results.length!==1))return fail('Task assignment changed during snapshot; refresh',409);
   }
   return output({ok:true,campaignId:root.campaign_id,eligible:true,rootVersion:root.record_version,tasks:snapshots});
  }
  if(env.LYNX_CAMPAIGNS_WRITES_ENABLED!=='true')return fail('Campaign writes disabled',403);
  const submission=parseSlackTaskSubmission(body);if(!submission)return fail('Invalid Slack task submission',400);
  const actor=await slackCampaignActor(db,env,submission.slackUserId);
  if(!actor)return fail('Verified pilot employee required',403);
  const root=await loadRoot(db,submission.campaignId);
  if(!root||isSimulation(root)||!slackCampaignOpen(root.status)||!await activeClient(db,root.client_id))return fail('Campaign unavailable',404);
  const row=await db.prepare("SELECT * FROM campaign_records WHERE record_id=? AND campaign_id=? AND client_id=? AND record_type='TASK'").bind(submission.taskId,root.campaign_id,root.client_id).first<BaseRow>();
  if(!row||row.owner_user_id!==actor.user_id)return fail('Task is not assigned to this employee',403);
  const code=String(json(row.payload_json).taskCode||'');
  const auth=completionAuthority(actor,root,row,code);
  if(!isSlackCampaignCode(code)||submission.taskId!==root.campaign_id+':TASK:'+code||!auth||!await db.prepare('SELECT 1 AS ok WHERE '+auth.sql).bind(...auth.args).first())return fail('Current task authority required',403);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(submission)));
  const fingerprint=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  const eventId=root.campaign_id+(submission.action==='content'?':EVENT:CONTENT:':':EVENT:SLACK:')+submission.requestId;
  const prior=await db.prepare("SELECT created_by_user_id,payload_json FROM campaign_records WHERE record_id=? AND campaign_id=? AND record_type='EVENT'").bind(eventId,root.campaign_id).first<{created_by_user_id:number;payload_json:string}>();
  if(prior)return prior.created_by_user_id===actor.user_id&&json(prior.payload_json).slackRequestFingerprint===fingerprint?output({ok:true,already:true}):fail('Slack submission ID was already used',409);
  actor.slackReceipt={id:submission.requestId,fingerprint};
  if(root.record_version!==submission.expectedRootVersion||row.record_version!==submission.expectedTaskVersion)return fail('Task or campaign changed; refresh before submitting',409);
  if(await slackTaskMode(db,root,code,actor.role)==='LYNX_ONLY')return fail('Use the native LYNX task controls',409);
  if(submission.action==='content'){
   if(!['PENDING','IN_PROGRESS','AWAITING_APPROVAL'].includes(row.status))return fail('Task is not available for Slack content submission; use LYNX',409);
   if(!CONTENT_CHECKPOINTS.includes(code as ContentCheckpoint))return fail('Task does not accept content',400);
   const kind=code==='CONTENT-01'?'EMAIL_SEQUENCE':code==='CONTENT-02'?'CALL_PLAYBOOK':'BRIEF';
   let content=submission.content;
   // The Slack planning forms edit only their named fields. Preserve all
   // other canonical brief fields, then run the same scoped validator.
   if(kind==='BRIEF'){
    const patch=content as Record<string,unknown>;
    const allowed=code==='PLAN-01'?['objective','hypothesis']:['products','industries','geographies','qualification'];
    if(Object.keys(patch).some(k=>!allowed.includes(k))||!allowed.slice(0,2).every(k=>Object.hasOwn(patch,k)))return fail('Invalid Slack planning fields',400);
    content={...currentBrief(root).brief,...patch};
   }
   const payload={expectedVersion:root.record_version,requestId:submission.requestId,content,publish:kind!=='BRIEF',...(kind==='BRIEF'?{briefScope:code==='PLAN-01'?'objective':'targeting'}:{})};
   return saveContent(db,actor,root,new Request('https://internal.invalid/slack-content',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),kind,env);
  }
  if(submission.action==='complete'&&CONTENT_CHECKPOINTS.includes(code as ContentCheckpoint))return fail('Submit the actual deliverable, not a checkbox',409);
  const payload={expectedVersion:row.record_version,status:submission.action==='block'?'BLOCKED':submission.action==='resume'?'IN_PROGRESS':'COMPLETED',reason:submission.reason,...(submission.actualLaunchDate!==undefined?{actualLaunchDate:submission.actualLaunchDate}:{}),...(submission.decision!==undefined?{decision:submission.decision}:{})};
  return updateTask(db,actor,root,row.record_id,new Request('https://internal.invalid/slack-task',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),env);
 });
}
