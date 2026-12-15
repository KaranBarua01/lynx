/** Deterministic deliverable contract. Never infer strategy, attendance or launch. */
import {CAMPAIGN_TASKS,dateShift,validDate} from './campaign-core.ts';
export const DECISIONS=['RETAIN','REFINE','REPLACE','STOP'] as const;
export type ReviewDecision=typeof DECISIONS[number];
export type WorkflowTask={id:string;code:string;status:string;version:number;receipt?:unknown};
export type WorkflowEvidence={id:string;version:number};
export type WorkflowInput={
 brief:Record<string,unknown>;briefVersion:number;
 email:WorkflowEvidence|null;call:WorkflowEvidence|null;workbooks:WorkflowEvidence[];
 tasks:WorkflowTask[];actualLaunchDate:string|null;today:string;
 signatures?:Record<string,string>;
 reviewDates?:Record<string,string>;
};
export type CompletionInput={reason:string;actualLaunchDate?:string;decision?:ReviewDecision};
export type CompletionGate={code:string;requirements:string[];missing:string[];dependencies:string[];needsNote:boolean;needsLaunchDate:boolean;needsDecision:boolean};
const nonempty=(v:unknown):boolean=>typeof v==='string'&&v.trim().length>0;
const list=(v:unknown):boolean=>Array.isArray(v)&&v.some(nonempty);
// A responsibility validates its own deliverable, never another task's status.
const rules:Record<string,string[]>={
 'PLAN-01':['Saved structured brief','Objective','Hypothesis'],
 'PLAN-02':['Saved structured brief','Product or capability','Industry'],
 'LIST-01':['At least one mapped, canonical same-client workbook with prepared rows'],
 'LIST-02':['Current prospect evidence','ATL confirmation of reviewed list'],
 'CONTENT-01':['Submitted email drafts against current brief'],
 'CONTENT-02':['Published calling playbook against current brief'],
 'PREP-01':['SDR training and readiness confirmation'],
 'LAUNCH-01':['Explicit launch confirmation and actual date'],
 'REVIEW-01':['Actual launch at least 14 days ago','Recorded performance assessment'],
 'REVIEW-02':['Actual launch at least 21 days ago','Recorded performance assessment']
};
const noteCodes=new Set(['LIST-02','PREP-01','REVIEW-01','REVIEW-02']);
const evidenceKey=(v:WorkflowEvidence|null)=>v?[v.id,v.version]:null;
const workbookKey=(v:WorkflowEvidence[])=>v.map(e=>[e.id,e.version]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
const strategy=(b:Record<string,unknown>)=>[b.objective??'',b.hypothesis??''];
const targeting=(b:Record<string,unknown>)=>['products','industries','subIndustries','geographies','companyTypes','companySize','applications','buyerFunctions','designations','qualification','exclusions','references','clientInstructions'].map(k=>b[k]??null);
function workflowFingerprint(code:string,s:WorkflowInput):string{
 const b=s.brief;
 switch(code){
  case 'PLAN-01':return JSON.stringify(strategy(b));
  case 'PLAN-02':return JSON.stringify([strategy(b),targeting(b)]);
  case 'LIST-01':case 'LIST-02':return JSON.stringify([targeting(b),workbookKey(s.workbooks)]);
  case 'CONTENT-01':return JSON.stringify(evidenceKey(s.email));
  case 'CONTENT-02':return JSON.stringify(evidenceKey(s.call));
  case 'PREP-01':return JSON.stringify([workbookKey(s.workbooks),evidenceKey(s.email),evidenceKey(s.call)]);
  case 'LAUNCH-01':return JSON.stringify([s.actualLaunchDate]);
  case 'REVIEW-01':case 'REVIEW-02':return JSON.stringify([s.actualLaunchDate]);
  default:return '';
 }
}
/** Compact exact evidence fingerprints avoid duplicating long briefs in receipts. */
export async function workflowDigest(code:string,s:WorkflowInput):Promise<string>{
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(workflowFingerprint(code,s)));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function signWorkflow(s:WorkflowInput):Promise<WorkflowInput>{
 const signatures=Object.fromEntries(await Promise.all(CAMPAIGN_TASKS.map(async t=>[t.code,await workflowDigest(t.code,s)])));
 return {...s,signatures};
}
function deliverableGaps(code:string,s:WorkflowInput):string[]{
 const b=s.brief,m:string[]=[];
 const need=(ok:boolean,label:string)=>{if(!ok)m.push(label)};
 if(code==='PLAN-01'){need(s.briefVersion>0,'Save the structured brief');need(nonempty(b.objective),'Record objective');need(nonempty(b.hypothesis),'Record hypothesis')}
 if(code==='PLAN-02'){need(s.briefVersion>0,'Save the structured brief');need(list(b.products),'Record a product or capability');need(list(b.industries),'Record industry')}
 if(code==='LIST-01'||code==='LIST-02')need(s.workbooks.length>0,'Map verified prospect workbook evidence');
 if(code==='CONTENT-01')need(!!s.email,'Submit email drafts for the current brief');
 if(code==='CONTENT-02')need(!!s.call,'Publish calling playbook for the current brief');
 if(code==='REVIEW-01'||code==='REVIEW-02'){const days=code==='REVIEW-01'?14:21;need(validDate(s.actualLaunchDate),'Record confirmed actual launch');if(validDate(s.actualLaunchDate)){const due=s.reviewDates?.[code]??dateShift(s.actualLaunchDate,days);need(validDate(due)&&s.today>=due,'Review is available '+due)}}
 return m;
}
/** A valid receipt attests past work. Later strategy/evidence changes do not
 * erase that work. Explicit reopen/administrative correction invalidates the
 * current task status/version while the original audit event remains intact. */
export function validatedCompletion(code:string,s:Pick<WorkflowInput,'tasks'|'actualLaunchDate'>):boolean{
 const rows=s.tasks.filter(t=>t.code===code),t=rows[0];
 if(rows.length!==1||t.status!=='COMPLETED'||!t.receipt||typeof t.receipt!=='object')return false;
 const r=t.receipt as Record<string,unknown>;
 if(r.policyVersion!==1||typeof r.fingerprint!=='string'||!(/^[0-9a-f]{64}$/).test(r.fingerprint)||r.completedVersion!==t.version)return false;
 return code!=='LAUNCH-01'||validDate(s.actualLaunchDate);
}
export function completionGate(code:string,s:WorkflowInput,input?:CompletionInput):CompletionGate{
 const known=CAMPAIGN_TASKS.some(t=>t.code===code);
 const deps:string[]=[],missing=known?deliverableGaps(code,s):['Unknown task template; requires administrator review'];
 if(input){
  if(noteCodes.has(code)&&input.reason.trim().length<10)missing.push('Record a specific confirmation or review note (at least 10 characters)');
  if(code==='LAUNCH-01'&&(!validDate(input.actualLaunchDate)||input.actualLaunchDate>s.today))missing.push('Record the actual launch date, no later than today');
  if(code==='REVIEW-02'&&input.decision!==undefined&&!DECISIONS.includes(input.decision))missing.push('Invalid recorded review decision');
 }
 return {code,requirements:rules[code]??[],missing,dependencies:deps,needsNote:noteCodes.has(code),needsLaunchDate:code==='LAUNCH-01',needsDecision:false};
}
export function workflowOverview(s:WorkflowInput){
 return Object.fromEntries(s.tasks.map(t=>[t.id,{...completionGate(t.code,s),...(validatedCompletion(t.code,s)?{missing:[]}:{}),validated:validatedCompletion(t.code,s),historicalGap:t.status==='COMPLETED'&&!validatedCompletion(t.code,s)}]));
}

/** Readiness is advisory, never a transitive prerequisite. Preserve the
 * owner-approved independent Start/Extend/Stop lifecycle. */
export function launchReadinessWarnings(tasks:WorkflowTask[]):string[]{
 return CAMPAIGN_TASKS.filter(t=>!['LAUNCH-01','REVIEW-01','REVIEW-02'].includes(t.code)&&!validatedCompletion(t.code,{tasks,actualLaunchDate:null})).map(t=>t.title);
}
