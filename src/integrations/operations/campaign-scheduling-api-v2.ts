import {isCampaignCollaborator,campaignCollaboratorGuard} from './campaign-collaboration.ts';
/** V2 campaign schedule integration. All routes are called through the existing
 * OTP campaign gateway. No client-supplied owner IDs, row counts or due dates.
 */
import {numericId,validDate,isPortfolioManager,dateShift} from './campaign-core.ts';
import {businessDate,shiftBusiness,localDate,createCycle,extendCycle,cycleRecordId,planCycles,submitWorkbook,preparedRows,MAX_CYCLE_WEEKS,type Cycle,type Delivery,type WorkbookReceipt,createWeeklyCycle,anchorWeeklyLaunch,appendWeeklyWorkbook,verifyWeeklyWorkbook,projectedTaskDates} from './campaign-schedule-v2.ts';
import {cyclePayload,readOwnerSchedule,readCampaignCycles,ownerSnapshotGuard,preparePortfolioWrites,type ScheduleSnapshot,type ScheduleGate} from './campaign-schedule-store-v2.ts';
import {storeCampaignDocument} from './campaign-documents-v2.ts';
import {workflowDigest,launchReadinessWarnings,type WorkflowInput} from './campaign-workflow.ts';
import {slackWorkbookReceiptMatches} from './campaign-slack-deliveries.ts';
import {isSimulation} from './campaign-admin.ts';
import {isResearchRole,researchClientScope,researchScopeIncludes} from './campaign-research.ts';
import {verifiedScheduleWorkbooks,indexReady} from './campaign-evidence.ts';
import type {OperationsPilotEnv} from './private-gateway.ts';

export type ScheduleActor={user_id:number;role:string};
export type ScheduleRoot={record_id:string;campaign_id:string;client_id:number;record_version:number;owner_user_id:number|null;status:string;due_date:string|null;payload_json:string;created_at_utc:string};
export type ScheduleConfig={durationWeeks:number;researchStartDate:string;priority:'NORMAL'|'URGENT'};
type ScheduleEnv=OperationsPilotEnv&{CAMPAIGN_ARCHIVE_BUCKET?:R2Bucket};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const fail=(error:string,status=409)=>Response.json({ok:false,error},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
const reply=(v:Record<string,unknown>)=>Response.json({ok:true,...v},{headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
const live="EXISTS(SELECT 1 FROM user_registry WHERE user_id=? AND operational_active=1";
const open=(r:ScheduleRoot)=>!['CLOSED','ARCHIVED'].includes(r.status);
export const hasScheduleV2=(r:{payload_json?:string})=>{try{return JSON.parse(r.payload_json||'{}').scheduleV2?.version===2}catch{return false}};
export const hasFixedWeekly=(r:{payload_json?:string})=>{try{return JSON.parse(r.payload_json||'{}').scheduleV2?.policy==='FIXED_WEEKLY'}catch{return false}};
export function parseScheduleConfig(v:unknown):ScheduleConfig|null{
 if(!object(v)||Object.keys(v).some(k=>!['durationWeeks','researchStartDate','priority'].includes(k))||!integer(v.durationWeeks,1,MAX_CYCLE_WEEKS)||!validDate(v.researchStartDate)||!['NORMAL','URGENT'].includes(String(v.priority)))return null;
 return {durationWeeks:v.durationWeeks,researchStartDate:v.researchStartDate,priority:v.priority as ScheduleConfig['priority']};
}
type AssignmentRow={responsibility:string;user_id:number;evidence_status:string|null;role:string|null;active:number|null};
const assignmentSql="SELECT DISTINCT a.responsibility,a.user_id,a.evidence_status,u.primary_role_code role,u.operational_active active FROM v_client_team_assignment_rows a LEFT JOIN user_registry u ON u.user_id=a.user_id WHERE a.client_id=? AND a.effective_to_utc IS NULL AND a.responsibility IN ('COE','ATL','PM')";
function assigned(rows:AssignmentRow[],responsibility:'COE'|'ATL'|'PM'){
 const r=rows.filter(x=>x.responsibility===responsibility);
 const allowed=responsibility==='COE'?['COE','COE_ATL','COE_TL']:[responsibility];
 return r.length===1&&r[0].active===1&&r[0].evidence_status&&r[0].evidence_status!=='CONFLICT_REVIEW'&&allowed.includes(r[0].role||'')&&numericId(r[0].user_id)?r[0].user_id:null;
}
async function assignmentSnapshot(db:D1Database,clientId:number){
 const result=await db.prepare(assignmentSql+' ORDER BY a.responsibility,a.user_id').bind(clientId).all<AssignmentRow>();
 if(!result.success)throw Error('Verified client assignments unavailable');
 const rows=result.results;
 const expected=JSON.stringify(rows.map(r=>[r.responsibility,r.user_id,r.evidence_status,r.role,r.active]));
 const guard={sql:'(SELECT count(*) FROM ('+assignmentSql+'))=? AND NOT EXISTS(SELECT 1 FROM ('+assignmentSql+') a WHERE NOT EXISTS(SELECT 1 FROM json_each(?) e WHERE json_extract(e.value,\'$[0]\')=a.responsibility AND json_extract(e.value,\'$[1]\')=a.user_id AND json_extract(e.value,\'$[2]\') IS a.evidence_status AND json_extract(e.value,\'$[3]\') IS a.role AND json_extract(e.value,\'$[4]\') IS a.active))',params:[clientId,rows.length,clientId,expected]};
 return {rows,guard};
}
const emptySnapshot=(ownerId:number,simulation:boolean):ScheduleSnapshot=>({ownerId,simulation,rows:[],cycles:[]});
const and=(...guards:ScheduleGate[]):ScheduleGate=>({sql:guards.map(g=>'('+g.sql+')').join(' AND '),params:guards.flatMap(g=>g.params)});
const currentRoot=(r:ScheduleRoot):ScheduleGate=>({sql:"EXISTS(SELECT 1 FROM campaign_records p JOIN client_registry c ON c.client_id=p.client_id AND c.operational_active=1 WHERE p.record_id=? AND p.record_version=? AND p.record_type='CAMPAIGN' AND p.status NOT IN ('CLOSED','ARCHIVED'))",params:[r.record_id,r.record_version]});
function actorGuard(actor:ScheduleActor):ScheduleGate{
 return actor.role==='super_admin'?{sql:live+')',params:[actor.user_id]}:{sql:live+' AND primary_role_code=?)',params:[actor.user_id,actor.role.toUpperCase()]};
}
const snapshotGuard=(snapshot:ScheduleSnapshot,owner:number|null):ScheduleGate=>owner===null?{sql:'1=1',params:[]}:ownerSnapshotGuard(snapshot);
const creationKey=(campaignId:string,requestId:string)=>({sql:"EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_type='CAMPAIGN' AND json_extract(payload_json,'$.requestId')=?)",params:[campaignId,requestId]});
const todayIst=()=>localDate(new Date().toISOString());

export async function prepareScheduledCreation(db:D1Database,env:ScheduleEnv,actor:ScheduleActor,input:{clientId:number;campaignId:string;launchDate:string;requestId:string;createdAtUtc:string;simulation:boolean;config:ScheduleConfig;payload:Record<string,unknown>}){
 if(!isPortfolioManager(actor.role)&&actor.role!=='super_admin')throw Error('Verified portfolio manager or Super Admin required to create a scheduled campaign');
 const team=await assignmentSnapshot(db,input.clientId);
 const coeId=assigned(team.rows,'COE'),atlId=assigned(team.rows,'ATL'),pmId=actor.role==='pm'?actor.user_id:assigned(team.rows,'PM');
 if(coeId===null)throw Error('Scheduled pilot requires a verified active COE assignment');
 if(atlId===null)throw Error('Scheduled pilot requires a verified active ATL assignment');
 const today=localDate(input.createdAtUtc),start=businessDate(input.config.researchStartDate);
 if(start<today)throw Error('Research start cannot precede campaign creation');
 if(!env.CAMPAIGN_ARCHIVE_BUCKET)throw Error('Private campaign archive unavailable');
 const strategyKind=input.payload.brief?'BRIEF':'DIRECTION';
 const strategyVersion=input.payload.brief?1:0;
 const strategy=await storeCampaignDocument(env.CAMPAIGN_ARCHIVE_BUCKET,{clientId:input.clientId,campaignId:input.campaignId,kind:strategyKind,version:strategyVersion},input.payload.brief??{objective:input.payload.objective,hypothesis:input.payload.hypothesis,industry:input.payload.industry,geography:input.payload.geography});
 const launch=businessDate(input.launchDate);
 const reviewBase=launch>start?launch:start;
 const draft=createCycle({campaignId:input.campaignId,clientId:input.clientId,cycleNumber:1,coeId,atlId,pmId,createdAtUtc:input.createdAtUtc,startDate:start,durationWeeks:input.config.durationWeeks,plannedLaunchDate:input.launchDate,strategyVersion,priority:input.config.priority,reviews:[{key:'REVIEW-01',week:1,due:shiftBusiness(reviewBase,14)},{key:'REVIEW-02',week:1,due:shiftBusiness(reviewBase,21)}]});
 const snapshot=coeId===null?emptySnapshot(actor.user_id,input.simulation):await readOwnerSchedule(db,coeId,input.simulation);
 const plan=planCycles([...snapshot.cycles,draft],today),cycle=plan.cycles[plan.cycles.length-1];
 const guard=and(team.guard,actorGuard(actor),snapshotGuard(snapshot,coeId),{sql:'EXISTS(SELECT 1 FROM client_registry WHERE client_id=? AND operational_active=1)',params:[input.clientId]});
 const writes=preparePortfolioWrites(db,snapshot,plan.cycles,{actorId:actor.user_id,requestId:input.requestId,reason:'New campaign allocated',today,action:'CAMPAIGN_SCHEDULE_REPLANNED'},creationKey(input.campaignId,input.requestId));
 const payload=cyclePayload(cycle,{...input.payload,scheduleRule:'BUSINESS_DAYS_CAPACITY_V2',documentRefs:{strategy}});
 return {cycle,payload,guard,statements:[...writes.statements,...writes.projections],capacityConflict:plan.capacityAlerts.length>0};
}
/** Fixed weekly creation has no cross-campaign capacity dependency. Missing
 * assignments are visible accountability gaps, not a reason to block creation. */
export async function prepareWeeklyCreation(db:D1Database,actor:ScheduleActor,input:{clientId:number;campaignId:string;launchDate:string;createdAtUtc:string;durationWeeks:number;payload:Record<string,unknown>}){
 const team=await assignmentSnapshot(db,input.clientId);
 const cycle=createWeeklyCycle({campaignId:input.campaignId,clientId:input.clientId,cycleNumber:1,
  coeId:assigned(team.rows,'COE'),atlId:assigned(team.rows,'ATL'),pmId:actor.role==='pm'?actor.user_id:assigned(team.rows,'PM'),
  createdAtUtc:input.createdAtUtc,startDate:localDate(input.createdAtUtc),plannedLaunchDate:input.launchDate,
  durationWeeks:input.durationWeeks,strategyVersion:Number(input.payload.briefVersion)||0});
 const guard=and(team.guard,actorGuard(actor),{sql:'EXISTS(SELECT 1 FROM client_registry WHERE client_id=? AND operational_active=1)',params:[input.clientId]});
 return {cycle,payload:cyclePayload(cycle,{...input.payload,scheduleRule:'FIXED_WEEKLY'}),guard,statements:[] as D1PreparedStatement[],capacityConflict:false};
}
function weeklyAuthority(actor:ScheduleActor,root:ScheduleRoot,manage:boolean):ScheduleGate|null{
 if(isSimulation(root))return actor.role==='super_admin'?actorGuard(actor):null;
 if(manage&&!isPortfolioManager(actor.role))return null;
 if(isCampaignCollaborator(actor.role)){const a=campaignCollaboratorGuard(actor,root.client_id);return {sql:a.sql,params:a.args}}
 if(!manage&&isResearchRole(actor.role)){const scope=researchClientScope(actor);return {sql:'? IN ('+scope.sql+')',params:[root.client_id,...scope.params]}}
 return null;
}
export async function weeklyPermissions(db:D1Database,actor:ScheduleActor,root:ScheduleRoot){
 if(!open(root))return {manage:false,submit:false};
 const check=async(manage:boolean)=>{const a=weeklyAuthority(actor,root,manage);return !!a&&!!await db.prepare('SELECT 1 ok FROM client_registry WHERE client_id=? AND operational_active=1 AND ('+a.sql+')').bind(root.client_id,...a.params).first()};
 return {manage:await check(true),submit:await check(false)};
}
export async function schedulePermissions(db:D1Database,actor:ScheduleActor,root:ScheduleRoot,cycles:Cycle[]){
 if(hasFixedWeekly(root))return weeklyPermissions(db,actor,root);
 const active=!!await db.prepare('SELECT 1 ok FROM client_registry WHERE client_id=? AND operational_active=1').bind(root.client_id).first();
 if(!active||!open(root)||isSimulation(root)&&actor.role!=='super_admin')return {manage:false,submit:false};
 const verified=!!await db.prepare('SELECT 1 ok WHERE '+actorGuard(actor).sql).bind(...actorGuard(actor).params).first();
 const collaboration=campaignCollaboratorGuard(actor,root.client_id);
 const manage=verified&&(actor.role==='super_admin'||isCampaignCollaborator(actor.role)&&!!await db.prepare('SELECT 1 ok WHERE '+collaboration.sql).bind(...collaboration.args).first());
 const team=await assignmentSnapshot(db,root.client_id);
 const submit=verified&&(actor.role==='super_admin'||isResearchRole(actor.role)&&assigned(team.rows,'COE')===actor.user_id&&cycles.some(c=>c.coeId===actor.user_id)&&await researchScopeIncludes(db,actor,root.client_id));
 return {manage,submit};
}
export async function getScheduleDetail(db:D1Database,actor:ScheduleActor,root:ScheduleRoot){
 const {cycles,rows}=await readCampaignCycles(db,root.campaign_id,root.client_id);
 const permissions=await schedulePermissions(db,actor,root,cycles);
 return {cycles:cycles.map((cycle,i)=>{
  const value=structuredClone(cycle);
  if(root.status==='CLOSED'&&value.policy==='FIXED_WEEKLY'){
   value.state='CANCELLED';
   for(const d of value.deliveries)if(!['COMPLETED','CANCELLED'].includes(d.status)){d.status='CANCELLED';d.reason='Campaign stopped'}
   for(const r of value.reviews)if(r.status==='PENDING'){r.status='CANCELLED';r.reason='Campaign stopped'}
  }
  return {cycle:value,recordVersion:rows[i].record_version};
 }),permissions,today:todayIst(),rootVersion:root.record_version};
}
/** Authorized COE work queue: all visible cycles, not just one campaign page.
 * Frozen owner and current role scope both apply to individual execution.
 */
export async function readCoeScheduleRegister(db:D1Database,actor:ScheduleActor){
 if(actor.role!=='super_admin'&&!isResearchRole(actor.role))return fail('COE or Super Admin access required',403);
 const scope=researchClientScope(actor);
 const result=await db.prepare("SELECT r.record_id,r.campaign_id,r.client_id,r.record_version,json_extract(r.payload_json,'$.scheduleV2') schedule_json,p.title,coalesce(c.display_name,c.account_key) client_name,u.display_name coe_name FROM campaign_records r JOIN campaign_records p ON p.record_id=r.campaign_id AND p.record_type='CAMPAIGN' AND p.client_id=r.client_id JOIN client_registry c ON c.client_id=r.client_id AND c.operational_active=1 LEFT JOIN user_registry u ON u.user_id=json_extract(r.payload_json,'$.scheduleV2.coeId') WHERE p.status NOT IN ('CLOSED','ARCHIVED') AND coalesce(json_extract(p.payload_json,'$.simulation'),0)=0 AND (r.record_type='CAMPAIGN' OR (r.record_type='DOCUMENT' AND json_extract(r.payload_json,'$.kind')='SCHEDULE_CYCLE')) AND json_extract(r.payload_json,'$.scheduleV2.version')=2 AND r.client_id IN ("+scope.sql+")"+ (actor.role==='coe'?" AND (json_extract(r.payload_json,'$.scheduleV2.policy')='FIXED_WEEKLY' OR json_extract(r.payload_json,'$.scheduleV2.coeId')=?)":"")+" ORDER BY r.record_id LIMIT 501").bind(...scope.params,...(actor.role==='coe'?[actor.user_id]:[])).all<{record_id:string;campaign_id:string;client_id:number;record_version:number;schedule_json:string;title:string;client_name:string;coe_name:string|null}>();
 if(!result.success||result.results.length>500)return fail('COE schedule exceeds complete register limit',503);
 const rows=result.results.map(r=>{const cycle=JSON.parse(r.schedule_json) as Cycle;if(cycleRecordId(cycle)!==r.record_id||cycle.campaignId!==r.campaign_id||cycle.clientId!==r.client_id)throw Error('Invalid schedule identity');return {cycle,recordVersion:r.record_version,title:r.title,clientName:r.client_name,coeName:r.coe_name}});
 const today=todayIst(),capacityAlerts=planCycles(rows.map(r=>r.cycle),today).capacityAlerts;
 return reply({rows,today,capacityAlerts,viewerUserId:actor.user_id,canAdmin:actor.role==='super_admin'});
}

export type FirstDeliveryGate={guard:ScheduleGate;writes:(gate:ScheduleGate)=>D1PreparedStatement[]};
export type VerifyFirstDelivery=(root:ScheduleRoot,actor:ScheduleActor,delivery:Delivery,newLinkId:string|null,reason:string)=>Promise<FirstDeliveryGate>;
export type ScheduleMutation={action:'EXTEND'|'END'|'PRIORITY'|'STATUS'|'SUBMIT'|'COMPLETE'|'REPLAN'|'REVIEW'|'START'|'VERIFY'|'ADOPT';expectedVersion:number;cycleNumber:number;requestId:string;reason:string;durationWeeks?:number;startDate?:string;priority?:'NORMAL'|'URGENT';deliveryId?:string;status?:'IN_PROGRESS'|'BLOCKED'|'PENDING';workbookId?:number;complete?:boolean;reviewId?:string;decision?:'RETAIN'|'REFINE'|'REPLACE'|'STOP';mappingRecordId?:string;verification?:'VERIFIED'|'REJECTED'};
const fields:Record<ScheduleMutation['action'],string[]>={EXTEND:['durationWeeks','startDate'],END:[],PRIORITY:['priority'],STATUS:['deliveryId','status'],SUBMIT:['deliveryId','workbookId','complete'],COMPLETE:['deliveryId'],REPLAN:[],REVIEW:['reviewId','decision'],START:[],ADOPT:[],VERIFY:['deliveryId','mappingRecordId','verification']};
export function parseScheduleMutation(v:unknown):ScheduleMutation|null{
 if(!object(v)||typeof v.action!=='string'||!Object.hasOwn(fields,v.action)||!uuid(v.requestId)||!integer(v.expectedVersion,0,1000000000)||!integer(v.cycleNumber,1,9999)||typeof v.reason!=='string'||v.reason.length>1000)return null;
 const action=v.action as ScheduleMutation['action'];
 if(Object.keys(v).some(k=>!['action','expectedVersion','cycleNumber','requestId','reason',...fields[action]].includes(k)))return null;
 if(action==='EXTEND'&&(!integer(v.durationWeeks,1,MAX_CYCLE_WEEKS)||v.startDate!==undefined&&!validDate(v.startDate)))return null;
 if(action==='PRIORITY'&&!['NORMAL','URGENT'].includes(String(v.priority)))return null;
 if(['STATUS','SUBMIT','COMPLETE'].includes(action)&&(typeof v.deliveryId!=='string'||v.deliveryId.length>180))return null;
 if(action==='STATUS'&&!['IN_PROGRESS','BLOCKED','PENDING'].includes(String(v.status)))return null;
 if(action==='SUBMIT'&&(!numericId(v.workbookId)||typeof v.complete!=='boolean'))return null;
 if(action==='REVIEW'&&(typeof v.reviewId!=='string'||v.reviewId.length>180||v.decision!==undefined&&!['RETAIN','REFINE','REPLACE','STOP'].includes(String(v.decision))))return null;
 if(action==='VERIFY'&&(typeof v.deliveryId!=='string'||v.deliveryId.length>180||typeof v.mappingRecordId!=='string'||v.mappingRecordId.length>180||!['VERIFIED','REJECTED'].includes(String(v.verification))))return null;
 return v as unknown as ScheduleMutation;
}
function completeExisting(c:Cycle,id:string,at:string,reason:string){
 const next=structuredClone(c),d=next.deliveries.find(x=>x.id===id);
 if(!d||!d.originalDue||!d.submissions.length||!['PENDING','IN_PROGRESS'].includes(d.status))throw Error('Delivery requires a committed schedule and verified submissions');
 if(preparedRows(d)<next.contactBenchmark&&reason.trim().length<3)throw Error('Explain the delivery below the contact benchmark');
 d.status='COMPLETED';d.actualCompletedAtUtc=at;d.reason=reason.trim()||null;return next;
}
const allComplete=(c:Cycle)=>c.deliveries.every(d=>d.status==='COMPLETED'||d.status==='CANCELLED')&&c.reviews.every(r=>r.status==='COMPLETED'||r.status==='CANCELLED');
export async function mutateSchedule(db:D1Database,env:ScheduleEnv,actor:ScheduleActor,root:ScheduleRoot,req:Request,verifyFirst:VerifyFirstDelivery){
 if(hasFixedWeekly(root)||!hasScheduleV2(root))return mutateWeeklySchedule(db,env,actor,root,req);
 if(!open(root))return fail('Active V2 campaign required');
 if(!(req.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return fail('Expected JSON',415);
 const raw=await req.text();if(raw.length>6000)return fail('Schedule request too large',413);
 let b:ScheduleMutation|null;try{b=parseScheduleMutation(JSON.parse(raw))}catch{b=null}
 if(!b)return fail('Invalid schedule request',400);
 const fingerprint=JSON.stringify(Object.keys(b).sort().map(k=>[k,(b as unknown as Record<string,unknown>)[k]]));
 const eventId=root.campaign_id+':EVENT:SCHEDULE_OPERATION:'+b.requestId;
 const repeat=await db.prepare("SELECT created_by_user_id,json_extract(payload_json,'$.fingerprint') fingerprint FROM campaign_records WHERE record_id=? AND record_type='EVENT'").bind(eventId).first<{created_by_user_id:number;fingerprint:string}>();
 if(repeat)return repeat.created_by_user_id===actor.user_id&&repeat.fingerprint===fingerprint?reply({already:true}):fail('Request ID already used');
 const {cycles,rows}=await readCampaignCycles(db,root.campaign_id,root.client_id),idx=cycles.findIndex(c=>c.cycleNumber===b!.cycleNumber);
 if(idx<0)return fail('Cycle not found',404);
 const cycle=cycles[idx],row=rows[idx];
 if(row.record_version!==b.expectedVersion)return fail('Schedule changed; refresh before retrying');
 const p=await schedulePermissions(db,actor,root,cycles);
 const manage=['EXTEND','END','PRIORITY','REVIEW','REPLAN'].includes(b.action);
 if(manage?!p.manage:!p.submit||actor.role!=='super_admin'&&cycle.coeId!==actor.user_id)return fail('Current authorized schedule owner required',403);
 if((manage||b.action==='STATUS'&&b.status==='BLOCKED'||actor.role==='super_admin')&&b.reason.trim().length<3)return fail('Record a specific reason',400);
 const team=await assignmentSnapshot(db,root.client_id);
 if(manage&&actor.role!=='super_admin'&&!isCampaignCollaborator(actor.role))return fail('Authorized campaign collaborator required',403);
 if(!manage&&actor.role!=='super_admin'&&assigned(team.rows,'COE')!==actor.user_id)return fail('Current assigned COE required',403);
 const scope=isResearchRole(actor.role)?researchClientScope(actor,true):null;
 const collaboration=campaignCollaboratorGuard(actor,root.client_id);
 const authority=and(actorGuard(actor),team.guard,...(manage&&actor.role!=='super_admin'?[{sql:collaboration.sql,params:collaboration.args}]:[]),...(scope?[{sql:'? IN ('+scope.sql+')',params:[root.client_id,...scope.params]}]:[]));
 // An unassigned cycle is visible but cannot reserve capacity or accept work.
 if(cycle.coeId===null)return fail('No verified COE owner; audited reassignment is required');
 const snap=await readOwnerSchedule(db,cycle.coeId,isSimulation(root));
 const index=snap.rows.findIndex(r=>r.record_id===row.record_id);
 if(index<0||snap.rows[index].record_version!==row.record_version||snap.rows[index].parent_version!==root.record_version)return fail('Schedule changed; refresh');
 const at=new Date().toISOString(),today=localDate(at);
 let next=structuredClone(cycle),extension:Cycle|null=null,receipt:WorkbookReceipt|null=null,firstGate:FirstDeliveryGate|null=null;
 let lifecycle:'LIVE'|'IN_REVIEW'|'CLOSED'|null=null;
 const rootPayload=JSON.parse(root.payload_json) as Record<string,unknown>;
 const strategyVersion=Number(rootPayload.briefVersion)||0;
 const finalReview=cycle.reviews.find(r=>r.id.endsWith(cycle.cycleNumber===1?':REVIEW:REVIEW-02':':REVIEW:EXTENSION'));
 const reviewVersion=finalReview?.briefVersion;
 let terminalDecision:string|null=null;
 let newLinkId:string|null=null,firstHandoff=false;
 const receiptIds=new Set(cycles.flatMap(c=>c.deliveries.flatMap(d=>d.submissions.map(s=>s.workbookId))));
 const guards:ScheduleGate[]=[currentRoot(root),authority,ownerSnapshotGuard(snap)];
 try{
  if(b.action==='EXTEND'){
   if(idx!==cycles.length-1||!b.startDate||!b.durationWeeks||b.startDate<today)throw Error('Extend the latest cycle with a future or current working start');
   if(!cycles[0].deliveries[0].actualCompletedAtUtc||!validDate(JSON.parse(root.payload_json).actualLaunchDate))throw Error('Complete initial research and confirm campaign launch before extending');
   if(finalReview?.status!=='COMPLETED'||!['RETAIN','REFINE'].includes(finalReview.decision||''))throw Error('Record a Continue or Refine decision in the latest cycle review first');
   if(!Number.isSafeInteger(reviewVersion)||!strategyVersion)throw Error('A versioned review and structured brief are required; historical reviews need audited revalidation');
   if(finalReview.decision==='RETAIN'&&strategyVersion!==reviewVersion)throw Error('Strategy changed since the Continue decision; audited review correction required');
   if(finalReview.decision==='REFINE'&&strategyVersion<=reviewVersion!)throw Error('Submit the refined strategy before extending');
   if(assigned(team.rows,'COE')!==cycle.coeId||assigned(team.rows,'ATL')!==cycle.atlId)throw Error('Frozen cycle team differs from current assignments; audited reassignment required');
   extension=extendCycle(cycle,{createdAtUtc:at,startDate:b.startDate,durationWeeks:b.durationWeeks,strategyVersion,reviews:[{key:'EXTENSION',week:b.durationWeeks,due:shiftBusiness(b.startDate,b.durationWeeks*5-1)}]});
   lifecycle='LIVE';
  }else if(b.action==='END'){
   if(idx!==cycles.length-1||finalReview?.status!=='COMPLETED'||!['STOP','REPLACE'].includes(finalReview.decision||''))throw Error('Record a Stop or Replace decision in the latest cycle review first');
   if(cycles.some(c=>c.coeId!==cycle.coeId))throw Error('Campaign cycles have different frozen owners; audited closure required');
   terminalDecision=finalReview.decision!;lifecycle='CLOSED';
  }else if(b.action==='PRIORITY'){
   if(next.state!=='ACTIVE')throw Error('Only active cycles may change priority');
   next.priority=b.priority!;
  }else if(b.action==='REVIEW'){
   if(cycle.cycleNumber===1)throw Error('Use the existing campaign review workflow for the original cycle');
   if(idx!==cycles.length-1)throw Error('Review the latest extension cycle');
   if(b.reason.trim().length<10)throw Error('Record a specific review rationale (at least 10 characters)');
   const r=next.reviews.find(r=>r.id===b!.reviewId);
   if(!r||r.status!=='PENDING'||today<r.forecastDue||next.deliveries.some(d=>d.status!=='COMPLETED'))throw Error('Review requires all weekly deliveries and the scheduled review date');
   r.status='COMPLETED';r.actualCompletedAtUtc=at;r.reason=b.reason.trim();r.decision=b.decision;r.briefVersion=strategyVersion;lifecycle='IN_REVIEW';
  }else if(b.action!=='REPLAN'){
   if(next.state!=='ACTIVE')throw Error('Cycle is not active');
   const d=next.deliveries.find(x=>x.id===b!.deliveryId);
   if(!d)throw Error('Delivery not found');
   if(b.action==='STATUS'){
    if(d.status==='COMPLETED'||d.status==='CANCELLED'||d.status===b.status)throw Error('Completed delivery is frozen or status unchanged');
    d.status=b.status!;d.reason=b.reason.trim()||null;
   }else{
    if(!await indexReady(db))throw Error('Canonical mapping integrity unavailable');
    const sources=await verifiedScheduleWorkbooks(env,root.client_id);
    if(b.action==='SUBMIT'){
     if(receiptIds.has(b.workbookId!))throw Error('Workbook already submitted to this campaign');
     const source=sources.get(b.workbookId!);
     if(!source)throw Error('Verified newly processed same-client workbook required');
     const used=await db.prepare("SELECT 1 ok FROM campaign_records WHERE record_type='METRIC' AND json_extract(payload_json,'$.evidenceKind')='WORKBOOK' AND json_extract(payload_json,'$.sourceId')=? AND coalesce(json_extract(payload_json,'$.simulation'),0)=? LIMIT 1").bind(b.workbookId!,Number(isSimulation(root))).first();
     if(used)throw Error('Workbook has prior campaign attribution');
     guards.push({sql:"NOT EXISTS(SELECT 1 FROM campaign_records WHERE record_type='METRIC' AND json_extract(payload_json,'$.evidenceKind')='WORKBOOK' AND json_extract(payload_json,'$.sourceId')=? AND coalesce(json_extract(payload_json,'$.simulation'),0)=?)",params:[b.workbookId!,Number(isSimulation(root))]});
     newLinkId=root.campaign_id+':METRIC:EVIDENCE:'+b.requestId;
     firstHandoff=cycle.cycleNumber===1&&d.week===1&&d.status!=='COMPLETED';
     receipt={workbookId:b.workbookId!,mappingRecordId:newLinkId,sourceCreatedAtUtc:source.processedAtUtc,submittedAtUtc:at,preparedRows:source.preparedRows,actorId:actor.user_id};
     next=submitWorkbook(next,d.id,receipt,b.complete===true,b.reason);
    }else next=completeExisting(next,d.id,at,b.reason);
    const finished=next.deliveries.find(x=>x.id===d.id)!;
    if(finished.status==='COMPLETED'&&d.status!=='COMPLETED'){
     if(d.originalDue&&today>d.originalDue.date&&b.reason.trim().length<3)throw Error('Explain the late delivery');
     // Revalidate all partial receipts at final submission; mapping identity,
     // processed timestamp and prepared-row evidence cannot be supplied by UI.
     const prior=finished.submissions.filter(r=>r.mappingRecordId!==newLinkId);
     for(const r of prior){
      const source=sources.get(r.workbookId);
      if(!source||source.preparedRows!==r.preparedRows||source.processedAtUtc!==r.sourceCreatedAtUtc)throw Error('Prior workbook evidence changed; review before completing');
     }
     guards.push({sql:"NOT EXISTS(SELECT 1 FROM json_each(?) e WHERE NOT EXISTS(SELECT 1 FROM campaign_records r WHERE r.record_id=json_extract(e.value,'$[0]') AND r.campaign_id=? AND r.client_id=? AND r.record_type='METRIC' AND r.status='LINKED' AND json_extract(r.payload_json,'$.sourceId')=json_extract(e.value,'$[1]')))",params:[JSON.stringify(prior.map(r=>[r.mappingRecordId,r.workbookId])),root.campaign_id,root.client_id]});
     if(cycle.cycleNumber===1&&d.week===1){firstGate=await verifyFirst(root,actor,finished,newLinkId,b.reason);guards.push(firstGate.guard)}
    }
   }
  }
 }catch(e){return fail(e instanceof Error?e.message:'Schedule request rejected')}
 if(allComplete(next))next.state='COMPLETED';
 const proposed=snap.cycles.map((c,i)=>{
  const value=i===index?next:c;
  if(!terminalDecision||value.campaignId!==root.campaign_id)return value;
  const stopped=structuredClone(value);
  for(const d of stopped.deliveries)if(d.status!=='COMPLETED'&&d.status!=='CANCELLED'){d.status='CANCELLED';d.reason=b!.reason.trim();d.forecastStart=null;d.forecastDue=null}
  for(const r of stopped.reviews)if(r.status==='PENDING'){r.status='CANCELLED';r.reason=b!.reason.trim()}
  if(stopped.state!=='COMPLETED')stopped.state='CANCELLED';
  return stopped;
 });if(extension)proposed.push(extension);
 const plan=planCycles(proposed,today);
 const token=crypto.randomUUID(),gate:ScheduleGate={sql:"EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_type='EVENT' AND json_extract(payload_json,'$.attemptToken')=?)",params:[eventId,token]};
 const guard=and(...guards);
 const insert="INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) ";
 const statements:D1PreparedStatement[]=[db.prepare(insert+"SELECT ?,?,?,'EVENT','CAMPAIGN_SCHEDULE_OPERATION',?,'RECORDED',?,? WHERE "+guard.sql).bind(eventId,root.campaign_id,root.client_id,actor.user_id,JSON.stringify({action:'CAMPAIGN_SCHEDULE_'+b.action,cycleNumber:cycle.cycleNumber,requestId:b.requestId,attemptToken:token,fingerprint,reason:b.reason.trim(),actorId:actor.user_id,at,receipt,deliveryId:b.deliveryId??null,reviewId:b.reviewId??null,decision:b.decision??terminalDecision??finalReview?.decision??null,extension:extension?.cycleNumber??null,lifecycle}),actor.user_id,...guard.params)];
 if(extension){
  const added=plan.cycles.find(c=>c.campaignId===root.campaign_id&&c.cycleNumber===extension!.cycleNumber)!;
  statements.push(db.prepare(insert+"SELECT ?,?,?,'DOCUMENT','Campaign extension',?,'ACTIVE',?,? WHERE "+gate.sql).bind(cycleRecordId(added),root.campaign_id,root.client_id,cycle.coeId,cyclePayload(added),actor.user_id,...gate.params));
 }
 if(receipt)statements.push(db.prepare(insert+"SELECT ?,?,?,'METRIC','WORKBOOK attribution',?,'LINKED',?,? WHERE "+gate.sql).bind(newLinkId,root.campaign_id,root.client_id,actor.user_id,JSON.stringify({evidenceKind:'WORKBOOK',sourceId:receipt.workbookId,simulation:isSimulation(root),requestId:b.requestId,cycleNumber:cycle.cycleNumber,deliveryId:b.deliveryId,initialHandoff:firstHandoff,preparedRows:receipt.preparedRows,processedAtUtc:receipt.sourceCreatedAtUtc}),actor.user_id,...gate.params));
 const writes=preparePortfolioWrites(db,snap,plan.cycles,{actorId:actor.user_id,requestId:b.requestId,reason:b.reason.trim()||'Workbook delivery',today,action:'CAMPAIGN_SCHEDULE_REPLANNED'},gate);
 statements.push(...writes.statements,...(firstGate?firstGate.writes(gate):[]));
 if(lifecycle)statements.push(db.prepare("UPDATE campaign_records SET status=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_type='CAMPAIGN' AND "+gate.sql).bind(lifecycle,actor.user_id,root.record_id,...gate.params));
 try{
  const required=statements.length;
  const result=await db.batch([...statements,...writes.projections]);
  if(!result.slice(0,required).every(r=>r.meta.changes===1))return fail('Schedule, assignment or evidence changed; refresh');
 }catch{return fail('Schedule transaction rejected; no changes applied')}
 return reply({changed:writes.changed,cycleNumber:extension?.cycleNumber??cycle.cycleNumber});
}


type WeeklyTaskRow={record_id:string;record_version:number;status:string;payload_json:string;owner_user_id:number|null};
const weeklyInsert="INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) ";
const weeklyTasks=async(db:D1Database,root:ScheduleRoot)=>{
 const r=await db.prepare("SELECT record_id,record_version,status,payload_json,owner_user_id FROM campaign_records WHERE campaign_id=? AND client_id=? AND record_type='TASK' ORDER BY record_id LIMIT 101").bind(root.campaign_id,root.client_id).all<WeeklyTaskRow>();
 if(!r.success||r.results.length>100)throw Error('Initial responsibility register unavailable or incomplete');return r.results;
};
/** Readiness is a warning, not a new lifecycle gate. Use the same current
 * team, task and Cleaner evidence for both the displayed warning and the
 * recorded launch audit. Historical task completion credit is preserved. */
export async function weeklyLaunchReadiness(db:D1Database,env:ScheduleEnv,root:ScheduleRoot,tasks:WorkflowInput['tasks'],cycle:Cycle){
 const warnings=launchReadinessWarnings(tasks);
 const team=await assignmentSnapshot(db,root.client_id);
 if(assigned(team.rows,'COE')===null)warnings.push('No unique active COE assignment');
 if(assigned(team.rows,'ATL')===null)warnings.push('No unique active ATL assignment');
 const pmRows=team.rows.filter(r=>r.responsibility==='PM');
 if(pmRows.length&&assigned(team.rows,'PM')===null)warnings.push('Client PM assignment is inactive or conflicted');
 if(!pmRows.length){
  const owner=await db.prepare("SELECT 1 ok FROM user_registry WHERE user_id=? AND operational_active=1 AND primary_role_code='PM'").bind(root.owner_user_id).first();
  if(!owner)warnings.push('No verified active campaign PM or client PM assignment');
 }
 const initial=cycle.deliveries.find(d=>d.week===1);
 const accepted=initial?.submissions.filter(r=>r.verification?.status!=='REJECTED')??[];
 // No list approval for now (Karan, 22 Dec 2026): an unverified initial workbook is not a readiness warning.
 if(!initial||!accepted.length||accepted.some(r=>r.verification?.status!=='VERIFIED')){
  // Nothing to check until an ATL chooses to verify.
 }else{
  try{
   const mappings=await db.prepare("SELECT record_id,payload_json FROM campaign_records WHERE campaign_id=? AND client_id=? AND record_type='METRIC' AND status='LINKED' AND record_id IN (SELECT value FROM json_each(?))").bind(root.campaign_id,root.client_id,JSON.stringify(accepted.map(r=>r.mappingRecordId))).all<{record_id:string;payload_json:string}>();
   if(!mappings.success)throw Error('Current workbook evidence unavailable');
   const sources=await verifiedScheduleWorkbooks(env,root.client_id);
   const records=new Map(mappings.results.map(r=>[r.record_id,JSON.parse(r.payload_json)]));
   if(accepted.some(r=>!slackWorkbookReceiptMatches(r,initial,cycle,records.get(r.mappingRecordId),sources.get(r.workbookId))))warnings.push('Current initial workbook evidence changed; verification required');
  }catch{warnings.push('Current initial workbook evidence unavailable; verification cannot be confirmed')}
 }
 return warnings;
}
/** One local campaign transaction: operation audit, affected cycle, canonical
 * mapping, optional first-week projection and lifecycle. No portfolio scan. */
export async function mutateWeeklySchedule(db:D1Database,env:ScheduleEnv,actor:ScheduleActor,root:ScheduleRoot,req:Request){
 if(!(req.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return fail('Expected JSON',415);
 const raw=await req.text();if(raw.length>6000)return fail('Schedule request too large',413);
 let b:ScheduleMutation|null;try{b=parseScheduleMutation(JSON.parse(raw))}catch{b=null}
 if(!b)return fail('Invalid weekly request',400);
 const input=b,fingerprint=JSON.stringify(Object.keys(b).sort().map(k=>[k,(b as unknown as Record<string,unknown>)[k]])),eventId=root.campaign_id+':EVENT:SCHEDULE_OPERATION:'+b.requestId;
 const manage=['START','EXTEND','END','REVIEW','VERIFY','ADOPT'].includes(b.action),authority=weeklyAuthority(actor,root,manage);
 if(!authority||!await db.prepare('SELECT 1 ok WHERE '+authority.sql).bind(...authority.params).first())return fail('Verified campaign team access required',403);
 const repeat=await db.prepare("SELECT created_by_user_id,json_extract(payload_json,'$.fingerprint') fingerprint FROM campaign_records WHERE record_id=? AND record_type='EVENT'").bind(eventId).first<{created_by_user_id:number;fingerprint:string}>();
 if(repeat)return repeat.created_by_user_id===actor.user_id&&repeat.fingerprint===fingerprint?reply({already:true}):fail('Request ID already used');
 if(!open(root))return fail('Campaign is closed or archived');
 const at=new Date().toISOString(),today=localDate(at),payload=JSON.parse(root.payload_json) as Record<string,unknown>,strategyVersion=Number(payload.briefVersion)||0;
 const token=crypto.randomUUID(),gate:ScheduleGate={sql:"EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_type='EVENT' AND json_extract(payload_json,'$.attemptToken')=?)",params:[eventId,token]};
 const guards:ScheduleGate[]=[currentRoot(root),authority];
 const writes:D1PreparedStatement[]=[];
 const tasks=await weeklyTasks(db,root),taskCompletions:Record<string,unknown>[]=[];
 const findTask=(code:string)=>{const rows=tasks.filter(t=>JSON.parse(t.payload_json).taskCode===code);return rows.length===1?rows[0]:null};
 const taskGuard=(t:WeeklyTaskRow)=>{guards.push({sql:"EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_version=? AND record_type='TASK')",params:[t.record_id,t.record_version]})};
 const completeTask=async(code:string,workbooks:{id:string;version:number}[]=[],launch:string|null=null)=>{
  const t=findTask(code);if(!t||t.status==='COMPLETED')return;
  taskGuard(t);
  const state:WorkflowInput={brief:(payload.brief??{}) as Record<string,unknown>,briefVersion:strategyVersion,tasks:[],email:null,call:null,workbooks,actualLaunchDate:launch,today};
  const receipt={policyVersion:1,fingerprint:await workflowDigest(code,state),completedVersion:t.record_version+1,actorUserId:actor.user_id,confirmedAt:at,confirmation:input.reason.trim()||'Recorded weekly operation',briefVersion:strategyVersion,completionSource:'WEEKLY_OPERATION'};
  taskCompletions.push({taskId:t.record_id,previousStatus:t.status,assignedEmployeeId:t.owner_user_id,receipt});
  writes.push(db.prepare("UPDATE campaign_records SET status='COMPLETED',payload_json=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_version=? AND "+gate.sql).bind(JSON.stringify({...JSON.parse(t.payload_json),workflowReceipt:receipt}),actor.user_id,t.record_id,t.record_version,...gate.params));
 };
 const projectDates=(c:Cycle)=>{
  const dates=projectedTaskDates(c);
  for(const code of ['LIST-01','LIST-02','REVIEW-01','REVIEW-02','LAUNCH-01','PREP-01']){
   const t=findTask(code);if(!t||t.status==='COMPLETED'||(input.action==='START'&&code==='LAUNCH-01'))continue;
   taskGuard(t);
   writes.push(db.prepare("UPDATE campaign_records SET due_date=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_version=? AND "+gate.sql).bind(dates[code]??null,actor.user_id,t.record_id,t.record_version,...gate.params));
  }
 };
 const cycleWrite=(id:string,version:number,c:Cycle)=>{
  guards.push({sql:"EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_version=?)",params:[id,version]});
  writes.push(db.prepare("UPDATE campaign_records SET payload_json=json_set(payload_json,'$.scheduleV2',json(?)),record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_version=? AND "+gate.sql).bind(JSON.stringify(c),actor.user_id,id,version,...gate.params));
 };
 let audit:Record<string,unknown>={};
 try{
  if(b.action==='ADOPT'){
   if(hasScheduleV2(root)||root.status!=='DRAFT'||isSimulation(root)||b.cycleNumber!==1||b.expectedVersion!==root.record_version||payload.actualLaunchDate||payload.continuationV1)throw Error('Only an unlaunched legacy draft can adopt the weekly model');
   const noMappings="NOT EXISTS(SELECT 1 FROM campaign_records WHERE campaign_id=? AND record_type='METRIC' AND json_extract(payload_json,'$.evidenceKind')='WORKBOOK')";
   if(!await db.prepare('SELECT 1 ok WHERE '+noMappings).bind(root.campaign_id).first())throw Error('Existing workbook attribution requires reviewed migration');
   const plan=await prepareWeeklyCreation(db,actor,{clientId:root.client_id,campaignId:root.campaign_id,launchDate:root.due_date??today,createdAtUtc:at,durationWeeks:3,payload});
   guards.push(plan.guard,{sql:noMappings,params:[root.campaign_id]});
   writes.push(db.prepare("UPDATE campaign_records SET payload_json=?,record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_version=? AND "+gate.sql).bind(plan.payload,actor.user_id,root.record_id,root.record_version,...gate.params));
   projectDates(plan.cycle);audit={weeks:3,previousSchedule:'V1',newSchedule:plan.cycle};
  }else{
   if(!hasFixedWeekly(root))throw Error('Adopt the standard weekly model first');
   const {cycles,rows}=await readCampaignCycles(db,root.campaign_id,root.client_id);
   if(cycles.some(c=>c.policy!=='FIXED_WEEKLY'))throw Error('Mixed schedule history requires reviewed migration');
   const idx=cycles.findIndex(c=>c.cycleNumber===input.cycleNumber);if(idx<0)throw Error('Cycle not found');
   const c=cycles[idx],row=rows[idx];if(row.record_version!==b.expectedVersion)throw Error('Cycle changed; refresh');
   if(b.action==='START'){
    if(idx!==0||!['DRAFT','PLANNING','PROSPECTING'].includes(root.status)||payload.actualLaunchDate)throw Error('Campaign already started');
    const next=anchorWeeklyLaunch(c,today);await completeTask('LAUNCH-01',[],today);projectDates(next);
    writes.push(db.prepare("UPDATE campaign_records SET status='LIVE',payload_json=json_set(payload_json,'$.scheduleV2',json(?),'$.actualLaunchDate',?),record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_version=? AND "+gate.sql).bind(JSON.stringify(next),today,actor.user_id,root.record_id,root.record_version,...gate.params));
    const readinessWarnings=await weeklyLaunchReadiness(db,env,root,tasks.map(t=>({id:t.record_id,code:String(JSON.parse(t.payload_json).taskCode||''),status:t.status,version:t.record_version,receipt:JSON.parse(t.payload_json).workflowReceipt})),c);
    audit={actualLaunchDate:today,previousStartDate:c.startDate,reviewDates:next.reviews.map(r=>[r.id,r.forecastDue]),readinessWarnings};
   }else if(b.action==='EXTEND'){
    if(idx!==cycles.length-1||!['LIVE','IN_REVIEW'].includes(root.status)||!validDate(payload.actualLaunchDate)||!b.durationWeeks||cycles.length>=200)throw Error('Extend an active campaign and its latest cycle');
    const horizon=dateShift(c.startDate,c.durationWeeks*7),start=horizon>today?horizon:today;
    const team=await assignmentSnapshot(db,root.client_id);guards.push(team.guard,{sql:"NOT EXISTS(SELECT 1 FROM campaign_records WHERE record_id=?)",params:[cycleRecordId({campaignId:c.campaignId,cycleNumber:c.cycleNumber+1})]});
    const next=createWeeklyCycle({campaignId:c.campaignId,clientId:c.clientId,cycleNumber:c.cycleNumber+1,coeId:assigned(team.rows,'COE'),atlId:assigned(team.rows,'ATL'),pmId:assigned(team.rows,'PM')??c.pmId,createdAtUtc:at,startDate:start,durationWeeks:b.durationWeeks,strategyVersion});
    writes.push(db.prepare(weeklyInsert+"SELECT ?,?,?,'DOCUMENT','Campaign extension',?,'ACTIVE',?,? WHERE "+gate.sql).bind(cycleRecordId(next),root.campaign_id,root.client_id,next.coeId,cyclePayload(next),actor.user_id,...gate.params));
    writes.push(db.prepare("UPDATE campaign_records SET status='LIVE',record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_version=? AND "+gate.sql).bind(actor.user_id,root.record_id,root.record_version,...gate.params));
    audit={weeks:b.durationWeeks,extension:next.cycleNumber,startDate:start};
   }else if(b.action==='END'){
    if(idx!==cycles.length-1)throw Error('Refresh and stop from the latest cycle');
    // Closing the root is the authoritative cancellation. Reads project
    // unfinished weekly commitments as cancelled; do not rewrite 200 history rows.
    writes.push(db.prepare("UPDATE campaign_records SET status='CLOSED',record_version=record_version+1,updated_by_user_id=?,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE record_id=? AND record_version=? AND "+gate.sql).bind(actor.user_id,root.record_id,root.record_version,...gate.params));
    audit={status:'CLOSED',cycles:cycles.length};
   }else if(b.action==='SUBMIT'){
    if(!await indexReady(db))throw Error('Canonical mapping integrity unavailable');
    const source=(await verifiedScheduleWorkbooks(env,root.client_id)).get(b.workbookId!);
    if(!source)throw Error('Verified workbook for this client required');
    const unique="NOT EXISTS(SELECT 1 FROM campaign_records WHERE record_type='METRIC' AND json_extract(payload_json,'$.evidenceKind')='WORKBOOK' AND json_extract(payload_json,'$.sourceId')=? AND coalesce(json_extract(payload_json,'$.simulation'),0)=?)";
    const uniqueArgs=[b.workbookId!,Number(isSimulation(root))];if(!await db.prepare('SELECT 1 ok WHERE '+unique).bind(...uniqueArgs).first())throw Error('Workbook already attributed');
    guards.push({sql:unique,params:uniqueArgs});
    const id=root.campaign_id+':METRIC:EVIDENCE:'+b.requestId,receipt:WorkbookReceipt={workbookId:b.workbookId!,mappingRecordId:id,sourceCreatedAtUtc:source.processedAtUtc,submittedAtUtc:at,preparedRows:source.preparedRows,actorId:actor.user_id,strategyVersion};
    const next=appendWeeklyWorkbook(c,b.deliveryId!,receipt),d=next.deliveries.find(d=>d.id===b!.deliveryId)!;
    cycleWrite(row.record_id,row.record_version,next);
    writes.push(db.prepare(weeklyInsert+"SELECT ?,?,?,'METRIC','WORKBOOK attribution',?,'LINKED',?,? WHERE "+gate.sql).bind(id,root.campaign_id,root.client_id,actor.user_id,JSON.stringify({evidenceKind:'WORKBOOK',sourceId:receipt.workbookId,simulation:isSimulation(root),requestId:b.requestId,cycleNumber:c.cycleNumber,deliveryId:d.id,initialHandoff:c.cycleNumber===1&&d.week===1,preparedRows:receipt.preparedRows,processedAtUtc:receipt.sourceCreatedAtUtc,briefVersion:strategyVersion}),actor.user_id,...gate.params));
    if(c.cycleNumber===1&&d.week===1)await completeTask('LIST-01',d.submissions.map(r=>({id:r.mappingRecordId,version:0})));
    audit={deliveryId:d.id,receipt,assignedCoeId:c.coeId};
   }else if(b.action==='VERIFY'){
    if(b.verification==='REJECTED'&&!b.reason.trim())throw Error('Record the reason for rejection');
    const d=c.deliveries.find(d=>d.id===b!.deliveryId),previous=d?.submissions.find(r=>r.mappingRecordId===b!.mappingRecordId);
    if(!previous)throw Error('Select a mapped workbook');
    const linked="EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND campaign_id=? AND client_id=? AND record_type='METRIC' AND status='LINKED' AND json_extract(payload_json,'$.sourceId')=?)";
    const params=[previous.mappingRecordId,root.campaign_id,root.client_id,previous.workbookId];if(!await db.prepare('SELECT 1 ok WHERE '+linked).bind(...params).first())throw Error('Canonical mapping no longer active');guards.push({sql:linked,params});
    // An approval must still match the exact current canonical Cleaner source.
    // Rejection remains available even if the source has disappeared.
    let verifiedMappings=new Map<string,{version:number;valid:boolean}>();
    if(b.verification==='VERIFIED'){
     const sources=await verifiedScheduleWorkbooks(env,root.client_id);
     const ids=d!.submissions.filter(r=>r.mappingRecordId===previous.mappingRecordId||r.verification?.status!=='REJECTED').map(r=>r.mappingRecordId);
     const mappings=await db.prepare("SELECT record_id,record_version,payload_json FROM campaign_records WHERE campaign_id=? AND client_id=? AND record_type='METRIC' AND status='LINKED' AND record_id IN (SELECT value FROM json_each(?))").bind(root.campaign_id,root.client_id,JSON.stringify(ids)).all<{record_id:string;record_version:number;payload_json:string}>();
     if(!mappings.success)throw Error('Current workbook evidence unavailable');
     verifiedMappings=new Map(mappings.results.map(m=>{
      const receipt=d!.submissions.find(r=>r.mappingRecordId===m.record_id)!;
      return [m.record_id,{version:m.record_version,valid:slackWorkbookReceiptMatches(receipt,d!,c,JSON.parse(m.payload_json),sources.get(receipt.workbookId))}];
     }));
     if(!verifiedMappings.get(previous.mappingRecordId)?.valid)throw Error('Workbook source or mapping changed; submit current evidence before approval');
     for(const [id,m] of verifiedMappings)guards.push({sql:"EXISTS(SELECT 1 FROM campaign_records WHERE record_id=? AND record_version=? AND record_type='METRIC' AND status='LINKED')",params:[id,m.version]});
    }
    // Accountability follows the current verified ATL; actual contributor is
    // recorded independently. Do not invent an assignee if mapping is ambiguous.
    const team=await assignmentSnapshot(db,root.client_id);guards.push(team.guard);
    const verification={status:b.verification!,actorId:actor.user_id,assignedReviewerId:assigned(team.rows,'ATL'),atUtc:at,reason:b.reason.trim()};
    const next=verifyWeeklyWorkbook(c,d!.id,previous.mappingRecordId,verification),updated=next.deliveries.find(x=>x.id===d!.id)!;cycleWrite(row.record_id,row.record_version,next);
    const accepted=updated.submissions.filter(r=>r.verification?.status!=='REJECTED');
    if(c.cycleNumber===1&&d!.week===1&&b.verification==='VERIFIED'&&accepted.length&&accepted.every(r=>r.verification?.status==='VERIFIED'&&verifiedMappings.get(r.mappingRecordId)?.valid))await completeTask('LIST-02',accepted.map(r=>({id:r.mappingRecordId,version:verifiedMappings.get(r.mappingRecordId)!.version})));
    audit={deliveryId:d!.id,mappingRecordId:previous.mappingRecordId,previousVerification:previous.verification??null,verification};
   }else if(b.action==='REVIEW'){
    if(b.reason.trim().length<3)throw Error('Record an actual performance assessment');
    const next=structuredClone(c),r=next.reviews.find(r=>r.id===b!.reviewId);
    if(!r||r.status!=='PENDING'||!validDate(payload.actualLaunchDate)||today<r.forecastDue)throw Error('Review is not due or unavailable');
    r.status='COMPLETED';r.actualCompletedAtUtc=at;r.reason=b.reason.trim();r.briefVersion=strategyVersion;
    if(b.decision!==undefined)r.decision=b.decision;
    cycleWrite(row.record_id,row.record_version,next);
    if(c.cycleNumber===1)await completeTask(r.id.endsWith('REVIEW-01')?'REVIEW-01':'REVIEW-02',[],payload.actualLaunchDate);
    audit={reviewId:r.id,assessment:r.reason,briefVersion:strategyVersion,...(r.decision?{decision:r.decision}:{})};
   }else if(b.action==='STATUS'){
    const next=structuredClone(c),d=next.deliveries.find(d=>d.id===b!.deliveryId);
    if(!d||['COMPLETED','CANCELLED'].includes(d.status)||d.status===b.status)throw Error('Delivery unavailable or already recorded');
    d.status=b.status!;d.reason=b.reason.trim()||null;cycleWrite(row.record_id,row.record_version,next);audit={deliveryId:d.id,status:d.status};
   }else throw Error('Use the standard weekly submission, verification or lifecycle action');
  }
 }catch(e){return fail(e instanceof Error?e.message:'Weekly action rejected')}
 const guard=and(...guards);
 const event={action:'CAMPAIGN_WEEKLY_'+b.action,actorId:actor.user_id,requestId:b.requestId,fingerprint,attemptToken:token,reason:b.reason.trim(),at,cycleNumber:b.cycleNumber,taskCompletions,...audit};
 const statement=db.prepare(weeklyInsert+"SELECT ?,?,?,'EVENT','CAMPAIGN_SCHEDULE_OPERATION',?,'RECORDED',?,? WHERE "+guard.sql).bind(eventId,root.campaign_id,root.client_id,actor.user_id,JSON.stringify(event),actor.user_id,...guard.params);
 try{const result=await db.batch([statement,...writes]);if(result.some(r=>r.meta.changes!==1))return fail('Campaign, assignment or evidence changed; refresh')}
 catch{return fail('Weekly transaction rejected; no changes applied')}
 return reply({action:b.action});
}
