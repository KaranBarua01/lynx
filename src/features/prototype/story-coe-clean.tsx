import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {Download} from 'lucide-react';
import {getCampaignSchedule,changeCampaignSchedule,changeCampaignEvidence,getCampaignDetail,updateCampaignTask} from '../operations/campaign-client';
import {ACCEPTED_CLEANER_FILES,PENDING_KEY,acceptedCleanerFile,contactSourceLine,mergePending,pickDelivery,sameRows,savedRows,sheetToXlsx,type ContactList,type PendingClean,type Sheet} from '../operations/coe-cleaner-model';
import {saveContactList,submitContactList} from './story-coe-contact-lists';
import {SubmitDeliveryDialog} from './story-coe-submit';
import {Dialog,fileName,saveFile} from './story-coe-ui';
import type {OpenList} from './story-coe-lists';

type Summary={client:string;campaign:string;tag:string;callRows:number;emailRows:number;qboRemoved:number;wrongNumbersRemoved:number;undeliveredEmailsRemoved:number;unmappedRowsPreserved:number;workbookFileName:string;csvFileName:string;warnings:string[]}
type RowAccounting={inputRows:number;keptRows:number;droppedRows:number;dropped:{reason:string;count:number}[];emailNotUsed:{reason:string;count:number}[];removedAfter:{qbo:number;wrongNumbers:number;undeliveredEmails:number};callRows:number;emailRows:number}
export type CleanJob={jobId:string;status:'QUEUED'|'READY'|'FAILED'|'SAVED';error:string;summary:Summary|null;rowAccounting?:RowAccounting|null;notificationSent:boolean;databaseQueued:boolean;import:{stage:string;status:string;canonicalWorkbookId:number|null}|null}
const PROCESSES=['Machining & fabrication','Casting','Sheet metal','Injection molding','Forging','Assembly','Other'];
const REASON='Cleaned in the LYNX Cleaner';
const fmt=(n:number)=>n.toLocaleString('en-IN');

export async function cleanerApi<T>(path:string,init?:RequestInit):Promise<T>{
 const r=await fetch('/api/coe-cleaner/'+path,{cache:'no-store',credentials:'same-origin',...init});
 let data:{ok?:boolean;error?:string}&Record<string,unknown>={};
 try{data=await r.json()}catch{/* non-JSON means the service is unavailable */}
 if(!r.ok||data.ok!==true)throw Error(typeof data.error==='string'&&data.error?data.error:'Cleaner unavailable (HTTP '+r.status+')');
 return data as T;
}
export const jobStatus=async(jobId:string)=>(await cleanerApi<{job:CleanJob}>('status?job='+encodeURIComponent(jobId))).job;
export async function waitForJob(jobId:string,onJob:(j:CleanJob)=>void):Promise<CleanJob>{
 for(let i=0;i<200;i++){const j=await jobStatus(jobId);onJob(j);if(j.status!=='QUEUED')return j;await new Promise(r=>setTimeout(r,3000))}
 throw Error('Cleaning is taking longer than expected. Check again shortly.');
}
export async function startClean(input:{raw:File;mapping:File;clientId:number;emailPct:string;process:string}):Promise<CleanJob>{
 const form=new FormData();form.set('raw',input.raw);form.set('mapping',input.mapping);form.set('clientId',String(input.clientId));form.set('emailPercentage',input.emailPct.trim());form.set('manufacturingProcess',input.process.trim());
 return (await cleanerApi<{job:CleanJob}>('start',{method:'POST',body:form})).job;
}

/* The settings people repeat every time are remembered in their browser. */
export type CleanSettings={process:string;emailPct:string;mapping:File|null};
export const useCleanSettings=()=>{
 const [value,setValue]=useState<CleanSettings>(()=>({process:localStorage.getItem('lynx-coe-cleaner-process')||'',emailPct:localStorage.getItem('lynx-coe-cleaner-email')||'',mapping:null}));
 const problem=!value.process.trim()||value.emailPct.trim()===''||Number(value.emailPct)>100?'Enter the manufacturing process and an email percentage from 0 to 100.':!value.mapping?'Attach the AI Domain Mapping file.':acceptedCleanerFile(value.mapping.name,value.mapping.size);
 const remember=()=>{try{localStorage.setItem('lynx-coe-cleaner-process',value.process.trim());localStorage.setItem('lynx-coe-cleaner-email',value.emailPct.trim())}catch{/* private mode */}};
 return {value,set:(p:Partial<CleanSettings>)=>setValue(v=>({...v,...p})),problem,remember};
};
export function CleanSettingsFields({value,onChange}:{value:CleanSettings;onChange:(p:Partial<CleanSettings>)=>void}){
 return <>
  <label>AI Domain Mapping file<input type="file" accept={ACCEPTED_CLEANER_FILES} onChange={e=>onChange({mapping:e.target.files?.[0]||null})}/></label>
  <label>Manufacturing process<input list="coe-cleaner-processes" maxLength={200} value={value.process} onChange={e=>onChange({process:e.target.value})}/><datalist id="coe-cleaner-processes">{PROCESSES.map(p=><option key={p} value={p}/>)}</datalist></label>
  <label>Email percentage<input inputMode="numeric" placeholder="60" value={value.emailPct} onChange={e=>onChange({emailPct:e.target.value.replace(/[^0-9]/g,'').slice(0,3)})}/></label>
 </>;
}

/** What the Cleaner kept, removed and why, with its two files. Downloading changes nothing. */
export function CleanResult({job,raw}:{job:CleanJob;raw?:{sheet:Sheet;excluded:ReadonlySet<number>;name:string}}){
 const s=job.summary,a=job.rowAccounting;if(!s)return null;
 const after=a?[a.removedAfter.qbo?a.removedAfter.qbo+' QBO':'',a.removedAfter.wrongNumbers?a.removedAfter.wrongNumbers+' wrong number':'',a.removedAfter.undeliveredEmails?a.removedAfter.undeliveredEmails+' undelivered email':''].filter(Boolean).join(', '):'';
 const href=(kind:string)=>'/api/coe-cleaner/file?job='+encodeURIComponent(job.jobId)+'&kind='+kind;
 return <div data-clean-result>
  <p><strong>{s.client} · {s.campaign} · {s.tag}</strong></p>
  <div className="cx-stats">{([['CALL_DATA',s.callRows],['EMAIL_DATA',s.emailRows],['Unmapped rows kept',s.unmappedRowsPreserved],['QBOs removed',s.qboRemoved],['Wrong numbers removed',s.wrongNumbersRemoved],['Undelivered emails removed',s.undeliveredEmailsRemoved]] as const).map(([k,v],i)=><div key={k} className={'cx-stat'+(i<2?' good':'')}><small>{k}</small><strong>{fmt(v)}</strong></div>)}</div>
  {a&&<div className="cx-aside" data-row-accounting>
   <p><strong>{fmt(a.inputRows)} rows in</strong> · {fmt(a.keptRows)} kept ({fmt(a.callRows)} CALL_DATA, {fmt(a.emailRows)} EMAIL_DATA; a contact can be in both) · <strong>{fmt(a.droppedRows)} dropped by the Cleaner's rules</strong>{after?' · then removed: '+after:''}</p>
   {a.dropped.length>0&&<ul className="list-disc pl-5">{a.dropped.map(d=><li key={d.reason}>{fmt(d.count)} · {d.reason}</li>)}</ul>}
   {a.emailNotUsed.some(e=>e.reason==='email has no Seamless score')&&<p>EMAIL_DATA only takes emails with a Seamless score at or above the email percentage. Contacts from our data (COE Master) have no Seamless score, so they can only go to CALL_DATA, which needs a usable Contact Phone 1.</p>}
  </div>}
  {s.warnings.length>0&&<ul className="cx-warn list-disc" style={{display:'block',paddingLeft:26}}>{s.warnings.map(w=><li key={w}>{w}</li>)}</ul>}
  <div className="flex flex-wrap gap-2"><a className="cx-btn" href={href('xlsx')}><Download size={13}/>{s.workbookFileName}</a><a className="cx-btn" href={href('csv')}><Download size={13}/>{s.csvFileName}</a>
   {raw&&<button type="button" className="cx-btn" onClick={()=>saveFile(fileName(raw.name)+' - combined.xlsx',[sheetToXlsx(raw.sheet,raw.excluded) as BlobPart])}><Download size={13}/>Combined sheet (before cleaning)</button>}</div>
 </div>;
}

/* ---- Campaign completion. The import finishes in CHUCK after Submit, so the open work is
 * remembered in this browser and finished from whichever COE screen is open. */
const readPending=():PendingClean[]=>{try{const v=JSON.parse(localStorage.getItem(PENDING_KEY)||'[]');return Array.isArray(v)?v:[]}catch{return []}};
const CHANGED='lynx-coe-pending';
const writePending=(list:PendingClean[])=>{try{localStorage.setItem(PENDING_KEY,JSON.stringify(list))}catch{/* private mode: completion still runs in this tab */}window.dispatchEvent(new Event(CHANGED))};
export const trackCompletion=(jobId:string,campaignId:string|null,clientId:number)=>writePending(mergePending(readPending(),{jobId,campaignId,clientId,createdAt:new Date().toISOString(),done:!campaignId}));

/** Links a saved workbook to its campaign through the existing campaign rules: weekly campaigns
 * record this week's delivery (week 1 completes the research task); older campaigns map the
 * workbook and complete the research task. */
async function completeCampaignTask(campaignId:string,workbookId:number):Promise<string>{
 const schedule=await getCampaignSchedule(campaignId).catch(()=>null);
 if(schedule&&schedule.cycles.length){
  if(!schedule.permissions.submit)throw Error('You cannot submit deliveries for this campaign.');
  const target=pickDelivery(schedule.cycles);
  if(!target)throw Error('This campaign has no active weekly delivery.');
  await changeCampaignSchedule(campaignId,{action:'SUBMIT',deliveryId:target.deliveryId,workbookId,complete:true,cycleNumber:target.cycleNumber,expectedVersion:target.expectedVersion,requestId:crypto.randomUUID(),reason:REASON});
  return 'Workbook #'+workbookId+' recorded as this week\'s delivery.';
 }
 await changeCampaignEvidence(campaignId,{kind:'WORKBOOK',sourceId:workbookId,action:'MAP',previousMappingId:null,previousVersion:null,reason:REASON,requestId:crypto.randomUUID()});
 const detail=await getCampaignDetail(campaignId);
 const task=detail.tasks.find(t=>t.payload.taskCode==='LIST-01'&&t.record_id===campaignId+':TASK:LIST-01');
 if(task&&task.status!=='COMPLETED')await updateCampaignTask(campaignId,task,'COMPLETED',REASON);
 return 'Workbook #'+workbookId+' linked and "Prepare prospect list" completed.';
}
/** Finishes the campaign side of submitted deliveries. Shows itself only while something is open. */
export function CampaignUpdates({onDone}:{onDone:()=>void}){
 const [pending,setPending]=useState<PendingClean[]>(readPending),[notice,setNotice]=useState(''),working=useRef(new Set<string>()),done=useRef(onDone);done.current=onDone;
 useEffect(()=>{const read=()=>setPending(readPending());window.addEventListener(CHANGED,read);return()=>window.removeEventListener(CHANGED,read)},[]);
 const finish=useCallback(async(item:PendingClean)=>{
  if(!item.campaignId||item.done||working.current.has(item.jobId))return;
  working.current.add(item.jobId);
  try{
   const job=await jobStatus(item.jobId),book=job.import?.status==='COMPLETED'?job.import.canonicalWorkbookId:null;
   if(!book)return;
   const message=await completeCampaignTask(item.campaignId,book);
   writePending(mergePending(readPending(),{...item,done:true,error:''}));setNotice(message);done.current();
  }catch(e){writePending(mergePending(readPending(),{...item,error:e instanceof Error?e.message:'Task update failed'}))}
  finally{working.current.delete(item.jobId)}
 },[]);
 useEffect(()=>{const open=pending.filter(p=>p.campaignId&&!p.done&&!p.error);if(!open.length)return;
  for(const p of open)void finish(p);const t=setInterval(()=>{for(const p of open)void finish(p)},5000);return()=>clearInterval(t)},[pending,finish]);
 const open=pending.filter(p=>p.campaignId&&(!p.done||p.error));
 if(!open.length&&!notice)return null;
 return <div aria-label="Campaign updates" role="group">
  {open.map(p=><div key={p.jobId} className={p.error?'cx-alert':'cx-info'} role="status"><span>{p.campaignId}: {p.error||'submitted, waiting for the COE database import…'}</span>{p.error&&<button type="button" className="cx-link" onClick={()=>writePending(mergePending(readPending(),{...p,error:''}))}>Retry</button>}</div>)}
  {notice&&<div className="cx-info" role="status"><span>{notice}</span><button type="button" className="cx-link" onClick={()=>setNotice('')}>Dismiss</button></div>}
 </div>;
}

export type ListClean={job:CleanJob|null;phase:'idle'|'working'|'ready'|'saved';stale:boolean;error:string;run:(s:CleanSettings)=>Promise<void>;submit:(deliveryId:string|null)=>Promise<boolean>;busy:boolean};
/** Cleaning and submitting one open contact list. A clean is recorded with the exact rows it ran
 * on; nothing is posted or imported until Submit delivery. */
export function useListClean(open:OpenList<ContactList>|null,onNotice:(text:string)=>void):ListClean{
 const [job,setJob]=useState<CleanJob|null>(null),[busy,setBusy]=useState(false),[working,setWorking]=useState(false),[error,setError]=useState('');
 const list=useRef(open);list.current=open;
 const record=open?.record,cleaned=record?.cleaned,current=!!cleaned&&record.status!=='DRAFT'&&record.cleanedCurrent!==false;
 useEffect(()=>{if(!cleaned?.jobId||job?.jobId===cleaned.jobId)return;let live=true;jobStatus(cleaned.jobId).then(j=>{if(live&&['READY','SAVED'].includes(j.status))setJob(j)}).catch(()=>{/* the list still opens; clean again for a fresh result */});return()=>{live=false}},[cleaned?.jobId]);// eslint-disable-line react-hooks/exhaustive-deps
 const run=async(s:CleanSettings)=>{const o=list.current;if(!o||!s.mapping)return;setBusy(true);setWorking(true);setError('');
  try{
   if(!await o.flush())throw Error('The latest edits are not saved yet, so the list cannot be cleaned. '+(list.current?.status.error||''));
   const draft=o.current(),kept=savedRows(draft.sheet,draft.excluded),sheet:Sheet={...draft.sheet,name:'RAW_DATA',rows:kept.rows},excluded=new Set(kept.excluded);
   if(kept.rows.length===excluded.size)throw Error('There are no contacts to clean.');
   const started=await startClean({raw:new File([sheetToXlsx(sheet,excluded) as BlobPart],fileName(o.record.name,'contact-list')+'.xlsx'),mapping:s.mapping,clientId:o.record.clientId,emailPct:s.emailPct,process:s.process});
   const done=await waitForJob(started.jobId,setJob);
   if(done.status==='FAILED')throw Error(done.error||'Cleaning failed.');
   const now=list.current;
   if(!now)return;
   if(!sameRows(now.current(),draft)){setJob(null);throw Error('The list changed while it was being cleaned, so this result was not kept. Clean it again.')}
   await now.write(r=>saveContactList(r,{headers:sheet.headers,rows:kept.rows,excluded:kept.excluded,cleanerJobId:done.jobId}));
   onNotice('Cleaned "'+o.record.name+'": '+(done.summary?fmt(done.summary.callRows)+' CALL_DATA and '+fmt(done.summary.emailRows)+' EMAIL_DATA rows':'ready')+'. Nothing is submitted yet.');
  }catch(e){setError(e instanceof Error?e.message:'Cleaning failed.')}finally{setBusy(false);setWorking(false)}
 };
 const submit=async(deliveryId:string|null)=>{const o=list.current;if(!o||!job)return false;setBusy(true);setError('');
  try{const next=await o.write(r=>submitContactList(r,deliveryId));trackCompletion(job.jobId,next.campaignId,next.clientId);setJob(await jobStatus(job.jobId).catch(()=>job));
   onNotice('Submitted "'+next.name+'". #new_sheet was notified and the workbook is being added to the COE database.'+(next.campaignId?' The campaign delivery completes as soon as the import finishes.':''));return true}
  catch(e){setError(e instanceof Error?e.message:'Submit failed.');return false}finally{setBusy(false)}
 };
 const settled=open?.status.state==='saved';
 return {job,phase:working?'working':!job||!cleaned||job.status==='QUEUED'||job.status==='FAILED'?'idle':record?.status==='SUBMITTED'||job.status==='SAVED'?'saved':'ready',stale:!!job&&!!cleaned&&!(current&&settled),error,run,submit,busy};
}

/** Open list → settings → CHUCK Cleaner → review → download or submit. */
export function CleanDialog({list,clean,onClose}:{list:OpenList<ContactList>;clean:ListClean;onClose:()=>void}){
 const settings=useCleanSettings(),[again,setAgain]=useState(false),[tried,setTried]=useState(''),[confirm,setConfirm]=useState(false);
 const {job,phase,stale}=clean,{draft,record}=list,rows=savedRows(draft.sheet,draft.excluded),count=rows.rows.length-rows.excluded.length,result=!!job?.summary&&(phase==='ready'||phase==='saved')&&!again;
 const go=()=>{if(settings.problem){setTried(settings.problem);return}setTried('');settings.remember();void clean.run(settings.value).then(()=>setAgain(false))};
 let body:ReactNode;
 if(phase==='working')body=<div className="cx-aside" role="status">Cleaning {fmt(count)} contacts with CHUCK… this usually takes under a minute. You can close this window; keep the list open until it finishes.</div>;
 else if(result)body=<>
  {stale&&<p role="alert" className="cx-warn" data-stale-output>Out of date: the list changed after this clean ({job.summary?.workbookFileName}). Clean it again before submitting.</p>}
  <CleanResult job={job} raw={{sheet:draft.sheet,excluded:draft.excluded,name:record.name}}/>
  <p className="cx-note" style={{marginTop:12}}>{phase==='saved'?'Submitted'+(job.import?.status==='COMPLETED'?' · in the COE database as workbook #'+(job.import.canonicalWorkbookId??'—'):' · adding to the COE database…'):'Downloading never submits, and the list is already saved. Submit delivery posts the result to #new_sheet, adds it to the COE database'+(record.campaignId?' and completes the campaign delivery':'')+'.'}</p>
  <div className="cx-actions"><button type="button" className="cx-btn" disabled={clean.busy} onClick={()=>setAgain(true)}>Clean again</button>{phase==='ready'&&<button type="button" className="cx-btn primary" data-submit-open disabled={clean.busy||stale||!record.canEdit} onClick={()=>setConfirm(true)}>Submit delivery…</button>}</div>
 </>;
 else body=<form onSubmit={e=>{e.preventDefault();go()}}>
  <div className="cx-aside">{contactSourceLine({...draft.sheet,rows:rows.rows},record.creditsUsed??null)}{rows.excluded.length?' · '+fmt(rows.excluded.length)+' excluded':''}. <strong>{fmt(count)} go to the Cleaner.</strong></div>
  <div className="cx-form"><CleanSettingsFields value={settings.value} onChange={settings.set}/></div>
  <p className="cx-note" style={{marginTop:10}}>CHUCK's Cleaner applies every rule: AI Domain Mapping, email percentage, QBO, wrong numbers, undelivered emails, phones and the file names. Your list keeps all its rows. Nothing is submitted.</p>
  <div className="cx-actions">{again&&<button type="button" className="cx-btn" onClick={()=>setAgain(false)}>Back to the last result</button>}<button type="submit" className="cx-btn primary" disabled={clean.busy||!count||!record.canEdit}>Clean with CHUCK →</button></div>
 </form>;
 return <><Dialog label="Clean contacts" title={result?'Cleaned result':'Clean contacts'} subtitle={record.name} wide={result} onClose={onClose} mark={{'data-clean-dialog':''}}>
  {(tried||clean.error)&&<p role="alert" className="cx-alert">{tried||clean.error}</p>}{body}
 </Dialog>
 {confirm&&job?.summary&&<SubmitDeliveryDialog name={record.name} campaignId={record.campaignId||''} callRows={job.summary.callRows} emailRows={job.summary.emailRows} workbookFileName={job.summary.workbookFileName} csvFileName={job.summary.csvFileName} busy={clean.busy} onCancel={()=>setConfirm(false)} onConfirm={d=>void clean.submit(d).then(()=>setConfirm(false))}/>}</>;
}
