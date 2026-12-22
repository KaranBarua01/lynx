/** Campaign Launcher: numeric identifiers and deterministic task templates.
 * Asia/Kolkata Monday-start calendar weeks; week 1 contains the first of month.
 * No AI and no assumptions from workbook file names.
 */
/** Temporary portfolio-wide ordinary management scope. Narrow this policy when workflow ownership is finalized. Never grants Super Admin. */
export function isPortfolioManager(role:string):boolean{return ['pm','atl','tl'].includes(role)}
export type CampaignRole='OWNER'|'COE'|'ATL';
export function defaultCampaignTaskOwner(role:CampaignRole,creator:number,atl:number|null,coe:number|null):number|null{
 return role==='COE'?coe:role==='ATL'?(atl??creator):creator;
}
export type CampaignTaskTemplate={code:string;stage:string;title:string;responsibility:CampaignRole;daysFromLaunch:number;requiresApproval:boolean};
export const LIST_APPROVAL_NOT_REQUIRED='Not required: no list approval for now (Karan, 22 Dec 2026)';
export const isNotRequiredTask=(payload:unknown)=>!!payload&&typeof payload==='object'&&(payload as {workflowReceipt?:{completionSource?:unknown}}).workflowReceipt?.completionSource==='NOT_REQUIRED';
export const CAMPAIGN_TASKS:readonly CampaignTaskTemplate[]=[
 {code:'PLAN-01',stage:'Planning',title:'Finalize campaign objective and hypothesis',responsibility:'OWNER',daysFromLaunch:-10,requiresApproval:false},
 {code:'PLAN-02',stage:'Planning',title:'Confirm ICP, industry and geography',responsibility:'ATL',daysFromLaunch:-9,requiresApproval:false},
 {code:'LIST-01',stage:'Prospect List',title:'Prepare prospect list',responsibility:'COE',daysFromLaunch:-7,requiresApproval:false},
 {code:'LIST-02',stage:'Prospect List',title:'Review and approve prospect list',responsibility:'ATL',daysFromLaunch:-5,requiresApproval:true},
 {code:'CONTENT-01',stage:'Content',title:'Prepare campaign email copy',responsibility:'OWNER',daysFromLaunch:-5,requiresApproval:false},
 {code:'CONTENT-02',stage:'Content',title:'Prepare calling script',responsibility:'ATL',daysFromLaunch:-5,requiresApproval:false},
 {code:'PREP-01',stage:'Preparation',title:'Confirm SDR training and readiness',responsibility:'ATL',daysFromLaunch:-2,requiresApproval:false},
 {code:'LAUNCH-01',stage:'Launch',title:'Confirm campaign launch',responsibility:'OWNER',daysFromLaunch:0,requiresApproval:true},
 {code:'REVIEW-01',stage:'Review',title:'Review day-14 campaign performance',responsibility:'OWNER',daysFromLaunch:14,requiresApproval:false},
 {code:'REVIEW-02',stage:'Review',title:'Record day-21 continue, change or stop decision',responsibility:'OWNER',daysFromLaunch:21,requiresApproval:true}
] as const;

export const numericId=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0;
export const validDate=(s:unknown):s is string=>{
 if(typeof s!=='string'||!/^[12]\d{3}-\d{2}-\d{2}$/.test(s))return false;
 const [year,month,day]=s.split('-').map(Number);
 const t=new Date(Date.UTC(year,month-1,day));
 return t.getUTCFullYear()===year&&t.getUTCMonth()+1===month&&t.getUTCDate()===day;
};
export function istParts(time:Date){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(time);
 const find=(type:string)=>Number(parts.find(x=>x.type===type)?.value);
 return {year:find('year'),month:find('month'),day:find('day')};
}
export function weekOfMonthMonday(year:number,month:number,day:number):number{
 const firstDay=new Date(Date.UTC(year,month-1,1)).getUTCDay();
 return Math.floor((day+(firstDay+6)%7-1)/7)+1;
}
export function campaignBaseId(clientId:number,time:Date):string{
 if(!numericId(clientId)||Number.isNaN(time.getTime()))throw Error('Invalid campaign ID input');
 const {year,month,day}=istParts(time);
 const w=weekOfMonthMonday(year,month,day);
 return [clientId,String(w).padStart(2,'0'),String(month).padStart(2,'0'),year].join('-');
}
export function campaignCandidate(base:string,index:number):string{
 if(!/^\d+-\d{2}-\d{2}-\d{4}$/.test(base)||!Number.isInteger(index)||index<1||index>99)
  throw Error('Invalid campaign sequence');
 return index===1?base:base+'-'+String(index).padStart(2,'0');
}
export function storagePrefix(clientId:number,campaignId:string):string{
 if(!numericId(clientId)||!/^\d+-\d{2}-\d{2}-\d{4}(?:-\d{2})?$/.test(campaignId)||
  !campaignId.startsWith(String(clientId)+'-'))throw Error('Invalid campaign storage key');
 return 'clients/'+clientId+'/'+campaignId+'/';
}
export function dateShift(yyyyMmDd:string,days:number):string{
 if(!validDate(yyyyMmDd)||!Number.isInteger(days)||Math.abs(days)>3660)throw Error('Invalid deadline');
 const t=new Date(yyyyMmDd+'T00:00:00Z');
 t.setUTCDate(t.getUTCDate()+days);
 return t.toISOString().slice(0,10);
}
export const TASK_STATES=['PENDING','IN_PROGRESS','BLOCKED','AWAITING_APPROVAL','COMPLETED'] as const;
export type TaskState=(typeof TASK_STATES)[number];
export function taskTransition(previous:TaskState,next:TaskState,reason:string):boolean{
 if(!TASK_STATES.includes(previous)||!TASK_STATES.includes(next)||previous===next)return false;
 if(previous==='COMPLETED')return next==='IN_PROGRESS'&&reason.trim().length>=3;
 if(next==='COMPLETED'&&previous==='BLOCKED')return false;
 return true;
}


/** Reuse the authenticated campaign scope; no role or actor from the URL. */
export function campaignVisibility(actor:{role:string;user_id:number},clientIds:number[]){
 // PM portfolio access is campaign-only; archived records and private simulations remain restricted.
 if(isPortfolioManager(actor.role)||['sdr','coe','coe_atl','coe_tl'].includes(actor.role))return {sql:"c.status<>'ARCHIVED' AND coalesce(json_extract(c.payload_json,'$.simulation'),0)=0 AND c.client_id IN (SELECT value FROM json_each(?))",params:[JSON.stringify(clientIds)]};
 return {
  sql:actor.role==='super_admin'?'1=1':"c.status<>'ARCHIVED' AND coalesce(json_extract(c.payload_json,'$.simulation'),0)=0 AND (c.owner_user_id=? OR EXISTS(SELECT 1 FROM campaign_records task WHERE task.campaign_id=c.campaign_id AND task.record_type='TASK' AND task.owner_user_id=?) OR c.client_id IN (SELECT value FROM json_each(?)))",
  params:actor.role==='super_admin'?[]:[actor.user_id,actor.user_id,JSON.stringify(clientIds)]
 };
}
/** Aggregate the complete authorized scope, not a limited campaign page.
 * Closed, archived and simulation campaigns are not current workload. */
export function campaignClientRegisterQuery(actor:{role:string;user_id:number},clientIds:number[],today:string){
 if(!validDate(today))throw Error('Invalid campaign register date');
 const scope=campaignVisibility(actor,clientIds);
 return {sql:`
 WITH visible AS (
  SELECT c.*, CASE WHEN coalesce(json_extract(c.payload_json,'$.simulation'),0)=0 AND c.status NOT IN ('ARCHIVED','CLOSED') THEN 1 ELSE 0 END AS operational_open
  FROM campaign_records c WHERE c.record_type='CAMPAIGN' AND (${scope.sql})
 ), campaigns AS (
  SELECT client_id,COUNT(*) FILTER (WHERE operational_open=1) AS open_campaigns,
   COUNT(*) FILTER (WHERE operational_open=1 AND status='LIVE') AS live_campaigns,
   COUNT(*) FILTER (WHERE operational_open=1 AND status='DRAFT') AS draft_campaigns,
   COUNT(*) FILTER (WHERE operational_open=1 AND status NOT IN ('LIVE','DRAFT')) AS other_campaigns,
   COUNT(*) FILTER (WHERE status='CLOSED' AND coalesce(json_extract(payload_json,'$.simulation'),0)=0) AS closed_campaigns,
   COUNT(*) FILTER (WHERE status='ARCHIVED' AND coalesce(json_extract(payload_json,'$.simulation'),0)=0) AS archived_campaigns,
   COUNT(*) FILTER (WHERE coalesce(json_extract(payload_json,'$.simulation'),0)<>0) AS simulations
  FROM visible GROUP BY client_id
 ), tasks AS (
  SELECT v.client_id,COUNT(*) AS total_tasks,
   COUNT(*) FILTER (WHERE t.status='COMPLETED') AS completed_tasks,
   COUNT(*) FILTER (WHERE t.status<>'COMPLETED') AS pending_tasks,
   COUNT(*) FILTER (WHERE t.status='BLOCKED') AS blocked_tasks,
   COUNT(*) FILTER (WHERE t.status<>'COMPLETED' AND t.due_date<?) AS overdue_tasks,
   COUNT(*) FILTER (WHERE t.status<>'COMPLETED' AND t.owner_user_id IS NULL) AS unassigned_tasks,
   COUNT(*) FILTER (WHERE t.status<>'COMPLETED' AND t.owner_user_id=?) AS my_open_tasks
  FROM visible v JOIN campaign_records t ON t.campaign_id=v.campaign_id AND t.record_type='TASK'
  WHERE v.operational_open=1 GROUP BY v.client_id
 )
 SELECT r.client_id,coalesce(r.display_name,r.account_key) AS client_name,
  coalesce(c.open_campaigns,0) AS open_campaigns,coalesce(c.live_campaigns,0) AS live_campaigns,
  coalesce(c.draft_campaigns,0) AS draft_campaigns,coalesce(c.other_campaigns,0) AS other_campaigns,
  coalesce(c.closed_campaigns,0) AS closed_campaigns,coalesce(c.archived_campaigns,0) AS archived_campaigns,
  coalesce(c.simulations,0) AS simulations,coalesce(t.total_tasks,0) AS total_tasks,
  coalesce(t.completed_tasks,0) AS completed_tasks,coalesce(t.pending_tasks,0) AS pending_tasks,
  coalesce(t.blocked_tasks,0) AS blocked_tasks,coalesce(t.overdue_tasks,0) AS overdue_tasks,
  coalesce(t.unassigned_tasks,0) AS unassigned_tasks,coalesce(t.my_open_tasks,0) AS my_open_tasks
 FROM client_registry r LEFT JOIN campaigns c ON c.client_id=r.client_id
 LEFT JOIN tasks t ON t.client_id=r.client_id
 WHERE (r.operational_active=1 AND r.client_id IN (SELECT value FROM json_each(?))) OR c.client_id IS NOT NULL
 ORDER BY overdue_tasks DESC,pending_tasks DESC,lower(client_name),r.client_id
`,params:[...scope.params,today,actor.user_id,JSON.stringify(clientIds)]};
}
