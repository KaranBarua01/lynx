import type {CompletionGate,ReviewDecision} from '../../integrations/operations/campaign-workflow.ts';
import type {Brief,ScriptKind,ScriptContent} from '../../integrations/operations/campaign-content.ts';
import type {BriefScope,ContentRights} from '../../integrations/operations/campaign-collaboration.ts';
import type {Cycle,CapacityAlert} from '../../integrations/operations/campaign-schedule-v2.ts';
import type {ScheduleConfig,ScheduleMutation} from '../../integrations/operations/campaign-scheduling-api-v2.ts';
export type {ScheduleConfig,ScheduleMutation};
export type ScheduleDetail={cycles:{cycle:Cycle;recordVersion:number}[];permissions:{manage:boolean;submit:boolean};today:string;rootVersion:number};
export type CoeScheduleRegister={rows:{cycle:Cycle;recordVersion:number;title:string;clientName:string;coeName:string|null}[];today:string;viewerUserId:number;canAdmin:boolean;capacityAlerts:CapacityAlert[]};
export type CampaignStatus='DRAFT'|'PLANNING'|'PROSPECTING'|'LIVE'|'IN_REVIEW'|'CLOSED'|'ARCHIVED';
export type TaskStatus='PENDING'|'IN_PROGRESS'|'BLOCKED'|'AWAITING_APPROVAL'|'COMPLETED';
export type CampaignClient={client_id:number;client_name:string;coe_name?:string|null;atl_name?:string|null};
export type CampaignRecord={
 record_id:string;campaign_id:string;client_id:number;record_type:string;
 title:string;status:string;owner_user_id:number|null;owner_name?:string|null;
 due_date:string|null;record_version:number;created_by_user_id:number;updated_by_user_id:number|null;
 created_at_utc:string;updated_at_utc:string;
 client_name?:string|null;created_by_name?:string|null;tasks_total?:number;tasks_completed?:number;tasks_pending?:number;tasks_overdue?:number;tasks_blocked?:number;tasks_unassigned?:number;
 payload:Record<string,unknown>;
};
export type CampaignDetail={
 campaign:CampaignRecord;viewerUserId?:number;tasks:CampaignRecord[];notes:CampaignRecord[];events:CampaignRecord[];canAdmin?:boolean;
 metrics:CampaignRecord[];documents:CampaignRecord[];scan_truncated:boolean;initialBrief?:Brief;schedule?:ScheduleDetail;weeklyAdoptionAllowed?:boolean;
 taskPermissions?:Record<string,boolean>;readinessWarnings?:string[]|null;
 workflow?:Record<string,CompletionGate&{validated:boolean;historicalGap:boolean}>|null;workflowError?:{reference:string;category:string};
};
async function campaignCall<T>(route:string,init?:RequestInit):Promise<T>{
 const read=(init?.method??'GET').toUpperCase()==='GET';
 const pause=async()=>{await new Promise(resolve=>setTimeout(resolve,200));init?.signal?.throwIfAborted()};
 const unavailable=(status?:number,ray?:string|null)=>Error((read?'Campaign temporarily unavailable. Refresh to retry.':'Save outcome not confirmed. Refresh to verify saved state before retrying.')+(status?' (HTTP '+status+')':'')+(ray?' Reference: '+ray:''));
 for(let attempt=0;attempt<(read?2:1);attempt++){
  let r:Response;
  try{r=await fetch('/api/ops-campaigns'+route,{cache:'no-store',credentials:'same-origin',...init})}
  catch(error){if(init?.signal?.aborted)throw error;if(read&&attempt===0){await pause();continue}throw unavailable()}
  const value:unknown=await r.json().catch(()=>null);
  init?.signal?.throwIfAborted();
  const body=value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
  const transient=r.status===429||r.status>=500||r.ok&&(!body||typeof body.ok!=='boolean');
  if(read&&attempt===0&&transient){await pause();continue}
  if(!body||typeof body.ok!=='boolean')throw unavailable(r.status,r.headers.get('cf-ray'));
  if(!r.ok||body.ok!==true)throw Error((typeof body.error==='string'?body.error:unavailable(r.status).message)+(typeof body.reference==='string'?' Reference: '+body.reference:''));
  return body as T;
 }
 throw unavailable();
}
export async function getCampaignClients():Promise<{clients:CampaignClient[];canCreate:boolean;canAdmin:boolean;schedulingV2:boolean}>{
 const result=await campaignCall<{ok:true;clients:CampaignClient[];canCreate:boolean;canAdmin?:boolean;schedulingV2?:boolean}>('/clients');
 return {clients:result.clients,canCreate:result.canCreate,canAdmin:result.canAdmin===true,schedulingV2:result.schedulingV2===true};
}
export type ClientCampaignSummary={client_id:number;client_name:string;open_campaigns:number;live_campaigns:number;draft_campaigns:number;other_campaigns:number;closed_campaigns:number;archived_campaigns:number;simulations:number;total_tasks:number;completed_tasks:number;pending_tasks:number;blocked_tasks:number;overdue_tasks:number;unassigned_tasks:number;my_open_tasks:number};
export async function getClientCampaignRegister(signal?:AbortSignal):Promise<{clients:ClientCampaignSummary[];today:string}>{
 return campaignCall('/client-register',{signal});
}
export async function getCampaignRegister(signal?:AbortSignal,clientId?:number):Promise<{campaigns:CampaignRecord[];scan_truncated:boolean;client?:CampaignClient|null}>{
 const result=await campaignCall<{ok:true;campaigns:CampaignRecord[];scan_truncated:boolean;client?:CampaignClient|null}>(clientId===undefined?'':'?clientId='+encodeURIComponent(String(clientId)),{signal});
 return {campaigns:result.campaigns,scan_truncated:result.scan_truncated,client:result.client};
}
export async function getCampaigns():Promise<CampaignRecord[]>{
 return (await getCampaignRegister()).campaigns;
}
export async function getCampaignDetail(id:string,signal?:AbortSignal):Promise<CampaignDetail>{
 const value=await campaignCall<{ok:true}&CampaignDetail>('/'+encodeURIComponent(id),{signal});
 return value;
}
export type NewCampaign={
 clientId:number;name:string;objective:string;hypothesis:string;
 industry:string;geography:string;launchDate:string;requestId:string;brief?:Brief;simulation?:boolean;schedule?:ScheduleConfig;
};
export async function createCampaign(form:NewCampaign):Promise<{campaign_id:string;storage_status:string;storage_prefix:string}>{
 return campaignCall('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(form)});
}
export async function updateCampaignTask(campaignId:string,task:CampaignRecord,status:TaskStatus,reason:string,completion?:{actualLaunchDate?:string;decision?:ReviewDecision}):Promise<void>{
 await campaignCall('/'+encodeURIComponent(campaignId)+'/tasks/'+encodeURIComponent(task.record_id),{
  method:'PATCH',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({status,reason,expectedVersion:task.record_version,...completion})
 });
}
export type ResearchNoteCategory='CLARIFICATION_REQUEST'|'MAPPING_CORRECTION_REQUEST'|'RESEARCH_UPDATE'|'REVIEW_FEEDBACK';
export async function addCampaignNote(campaignId:string,taskId:string,text:string,category?:ResearchNoteCategory):Promise<void>{
 await campaignCall('/'+encodeURIComponent(campaignId)+'/tasks/'+encodeURIComponent(taskId)+'/notes',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,...(category?{category}:{})})
 });
}

export type ContentVersion=CampaignRecord&{payload:{kind:ScriptKind;revision:number;briefVersion:number;content:ScriptContent}};
export type ScriptState={kind:ScriptKind;editable:boolean;published:ContentVersion|null;latest:ContentVersion|null;history:ContentVersion[];historyTruncated:boolean};
export type CampaignContent={campaignId:string;expectedVersion:number;brief:Brief;briefVersion:number;permissions:ContentRights;scripts:ScriptState[]};
export async function getCampaignContent(id:string,signal?:AbortSignal):Promise<CampaignContent>{
 const data=await campaignCall<CampaignContent>('/'+encodeURIComponent(id)+'/content',{signal});
 if(data.campaignId!==id||!Number.isInteger(data.expectedVersion)||!data.brief||!data.permissions||!Array.isArray(data.scripts))throw Error('Campaign content response incomplete. Refresh before editing.');
 return data;
}
export type ContentSaveResult={automatic?:{completed:string[];pending:string[];reconciliationUnavailable?:boolean;reference?:string;category?:string}|null};
export async function saveCampaignContent(id:string,kind:ScriptKind|'BRIEF',expectedVersion:number,content:Brief|ScriptContent,publish:boolean,requestId:string,briefScope?:BriefScope):Promise<ContentSaveResult>{
 return campaignCall('/'+encodeURIComponent(id)+'/content/'+kind,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedVersion,requestId,content,publish,...(briefScope?{briefScope}:{})})});
}

export type CampaignChoice={campaign_id:string;title:string};
export async function getCampaignChoices(clientId:number,signal?:AbortSignal):Promise<{campaigns:CampaignChoice[];scan_truncated:boolean}>{
 const result=await campaignCall<{ok:true;campaigns:CampaignChoice[];scan_truncated:boolean}>('/choices?clientId='+encodeURIComponent(String(clientId)),{signal});
 return {campaigns:result.campaigns,scan_truncated:result.scan_truncated};
}

export type {EvidenceKind,EvidenceEntry,EvidencePermissions,EvidenceSource,EvidenceMutation,EvidenceLink,EvidenceFilters,EvidenceFilterOptions,QboBatchMutation} from '../../integrations/operations/campaign-evidence.ts';
import type {EvidenceKind,EvidenceEntry,EvidencePermissions,EvidenceSource,EvidenceMutation,EvidenceLink,EvidenceFilters,EvidenceFilterOptions,QboBatchMutation,evidenceMetrics} from '../../integrations/operations/campaign-evidence.ts';
export type EvidenceSnapshot={entries:EvidenceEntry[];permissions:EvidencePermissions;integrityReady:boolean;metrics:ReturnType<typeof evidenceMetrics>;truncated:boolean;workbookUnavailable:boolean};
export type EvidenceChoice={source:EvidenceSource;mapping:EvidenceLink|null;unavailable:boolean};
export async function getCampaignEvidence(id:string,signal?:AbortSignal):Promise<EvidenceSnapshot>{return campaignCall('/'+encodeURIComponent(id)+'/evidence',{signal})}
export async function getEvidenceChoices(id:string,kind:EvidenceKind,q:string,signal?:AbortSignal,filters:EvidenceFilters={}):Promise<{choices:EvidenceChoice[];truncated:boolean;options?:EvidenceFilterOptions}>{const params=new URLSearchParams({kind,q});if(kind==='QBO')for(const [key,value] of Object.entries(filters))if(typeof value==='string'&&value)params.set(key,value);return campaignCall('/'+encodeURIComponent(id)+'/evidence/choices?'+params,{signal})}
export async function changeCampaignEvidence(id:string,value:EvidenceMutation|QboBatchMutation):Promise<void>{await campaignCall('/'+encodeURIComponent(id)+'/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)})}

export type CampaignAdminPerson={user_id:number;display_name:string;role:string|null};
export type CampaignAdminInput={action:'UPDATE_CAMPAIGN'|'UPDATE_TASK'|'ARCHIVE'|'RESTORE';expectedVersion:number;requestId:string;reason:string;taskId?:string;title?:string;ownerUserId?:number|null;status?:string;launchDate?:string;dueDate?:string|null;decision?:string|null;actualLaunchDate?:string|null};
export async function getCampaignAdminPeople(id:string):Promise<{people:CampaignAdminPerson[];truncated:boolean}>{return campaignCall('/'+encodeURIComponent(id)+'/admin')}
export async function applyCampaignAdmin(id:string,value:CampaignAdminInput):Promise<void>{await campaignCall('/'+encodeURIComponent(id)+'/admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)})}

export type ResearchRow={
 campaign_id:string;client_id:number;title:string;status:CampaignStatus;launch_date:string|null;created_at_utc:string;client_active:number;client_name:string;campaign_owner:string|null;simulation:number;
 research_id:string|null;research_status:TaskStatus|null;research_owner_id:number|null;research_owner:string|null;research_due:string|null;
 review_id:string|null;review_status:TaskStatus|null;review_owner:string|null;review_due:string|null;mapped_workbooks:number;schedule_version?:number;
};
export type ResearchRegister={rows:ResearchRow[];total:number;next:string|null;today:string;viewerUserId:number;canAdmin:boolean;schedulingV2?:boolean};
export async function getResearchRegister(filters:{after?:string;clientId?:number;q?:string;status?:string},signal?:AbortSignal):Promise<ResearchRegister>{
 const p=new URLSearchParams();
 if(filters.after)p.set('after',filters.after);if(filters.clientId)p.set('clientId',String(filters.clientId));if(filters.q)p.set('q',filters.q);if(filters.status)p.set('status',filters.status);
 return campaignCall('/research-register?'+p.toString(),{signal});
}

export async function getCoeScheduleRegister(signal?:AbortSignal):Promise<CoeScheduleRegister>{return campaignCall('/schedule-register',{signal})}
export async function getCampaignSchedule(id:string,signal?:AbortSignal):Promise<ScheduleDetail>{return campaignCall('/'+encodeURIComponent(id)+'/schedule',{signal})}
export async function changeCampaignSchedule(id:string,value:ScheduleMutation):Promise<void>{await campaignCall('/'+encodeURIComponent(id)+'/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)})}

export type CampaignActivitySnapshot={rows:import('../../integrations/operations/campaign-activity.ts').ActivityLedger;totals:import('../../integrations/operations/campaign-activity.ts').ActivityCounts;editable:boolean;launch:string|null;today:string;expectedVersion:number};
export async function getCampaignActivity(id:string,signal?:AbortSignal):Promise<CampaignActivitySnapshot>{return campaignCall('/'+encodeURIComponent(id)+'/activity-metrics',{signal})}
export async function saveCampaignActivity(id:string,value:import('../../integrations/operations/campaign-activity.ts').ActivityInput):Promise<void>{await campaignCall('/'+encodeURIComponent(id)+'/activity-metrics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)})}

export type {LegacyContinuation,LegacyMutation} from '../../integrations/operations/campaign-continuation.ts';
export async function getCampaignContinuation(id:string,signal?:AbortSignal):Promise<import('../../integrations/operations/campaign-continuation.ts').LegacyContinuation>{return campaignCall('/'+encodeURIComponent(id)+'/continuation',{signal})}
export async function changeCampaignContinuation(id:string,value:import('../../integrations/operations/campaign-continuation.ts').LegacyMutation):Promise<void>{await campaignCall('/'+encodeURIComponent(id)+'/continuation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)})}
