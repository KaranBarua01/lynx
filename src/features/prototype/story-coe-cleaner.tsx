import {useEffect,useState,type FormEvent} from 'react';
import {ACCEPTED_CLEANER_FILES,acceptedCleanerFile,contactsKey,readSheet,savedRows,sheetToXlsx,MAX_CONTACT_LIST_ROWS,type Sheet,type SheetState} from '../operations/coe-cleaner-model';
import {CleanResult,CleanSettingsFields,cleanerApi,startClean,trackCompletion,useCleanSettings,waitForJob,type CleanJob} from './story-coe-clean';
import {cleanerClients,type ClientOption} from './story-coe-lists';
import {campaignOptions,useCampaigns} from './story-coe-library';
import {createContactList} from './story-coe-contact-lists';
import {CoeSheetEditor} from './story-coe-sheet-editor';
import {SubmitDeliveryDialog} from './story-coe-submit';
import {fileName} from './story-coe-ui';

const STEPS=['Choose files','Check sheet','Clean','Review','Submit delivery'];
type Step=0|1|2|3|4;
const message=(e:unknown,fallback:string)=>e instanceof Error?e.message:fallback;

/** Cleaner for a RAW file from outside LYNX (a Seamless export). Lists already in LYNX are
 * cleaned from their own workbook; both use CHUCK's one Cleaner. */
export function StoryCoeCleaner({client,campaign,expanded,onExpand,onOpenList}:{client?:number|null;campaign?:string;expanded:boolean;onExpand:(on:boolean)=>void;onOpenList:(listId:number,clientId:number)=>void}){
 const [clients,setClients]=useState<ClientOption[]|null>(null),[clientId,setClientId]=useState<number|null>(client??null),[campaignId,setCampaignId]=useState(campaign||''),settings=useCleanSettings();
 const [raw,setRaw]=useState<File|null>(null),[state,setState]=useState<SheetState|null>(null),[edited,setEdited]=useState(false),[job,setJob]=useState<CleanJob|null>(null),[cleaned,setCleaned]=useState(''),[step,setStep]=useState<Step>(0);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState(false);
 useEffect(()=>{let live=true;cleanerClients().then(c=>{if(live)setClients(c)}).catch(e=>{if(live){setClients([]);setError(message(e,'Clients unavailable'))}});return()=>{live=false}},[]);
 const found=useCampaigns(clientId),campaigns=campaignOptions(found||[],campaignId?[{campaignId}]:[]);
 const key=state?contactsKey(state.sheet.headers,state.sheet.rows,state.excluded):'',stale=!!job&&!!cleaned&&cleaned!==key,summary=job?.summary;
 const run=async(fn:()=>Promise<void>,fallback:string)=>{setBusy(true);setError('');setNotice('');try{await fn()}catch(e){setError(message(e,fallback))}finally{setBusy(false)}};
 const open=(e:FormEvent)=>{e.preventDefault();if(!clientId)return setError('Choose the client.');if(!raw)return setError('Attach the RAW file.');const bad=acceptedCleanerFile(raw.name,raw.size)||settings.problem;if(bad)return setError(bad);
  settings.remember();void run(async()=>{setState({sheet:readSheet(await raw.arrayBuffer(),raw.name),excluded:new Set()});setEdited(false);setJob(null);setStep(1)},'Could not read the RAW file.')};
 const clean=()=>void run(async()=>{if(!state||!raw||!clientId||!settings.value.mapping)return;setStep(2);
  try{
   const sheet:Sheet={...state.sheet,name:'RAW_DATA'},file=edited||state.excluded.size?new File([sheetToXlsx(sheet,state.excluded) as BlobPart],raw.name.replace(/\.[^.]+$/,'')+'.xlsx'):raw;
   const started=await startClean({raw:file,mapping:settings.value.mapping,clientId,emailPct:settings.value.emailPct,process:settings.value.process}),done=await waitForJob(started.jobId,setJob);
   if(done.status==='FAILED')throw Error(done.error||'Cleaning failed.');
   setCleaned(key);setStep(3);
  }catch(e){setStep(1);throw e}},'Cleaning failed.');
 const submit=()=>void run(async()=>{if(!job||!clientId)return;try{setJob((await cleanerApi<{job:CleanJob}>('save?job='+encodeURIComponent(job.jobId),{method:'POST'})).job);trackCompletion(job.jobId,campaignId||null,clientId);setStep(4);
  setNotice('Submitted. #new_sheet was notified and the workbook is being added to the COE database.'+(campaignId?' The campaign delivery completes as soon as the import finishes.':''))}finally{setConfirm(false)}},'Submit failed.');
 const keep=()=>void run(async()=>{if(!state||!clientId)return;const s=savedRows(state.sheet,state.excluded);const l=await createContactList({clientId,campaignId:campaignId||undefined,campaignTitle:campaigns.find(c=>c.id===campaignId)?.title,headers:state.sheet.headers,rows:s.rows,excluded:s.excluded});onOpenList(l.listId,clientId)},'Could not save the list.');
 const reset=()=>{setStep(0);setRaw(null);setState(null);setJob(null);setCleaned('');setNotice('');setError('')};
 return <section className="cx-panel" data-story-section="coe-cleaner" aria-label="Cleaner">
  <div className="cx-work-head"><div><span className="cx-eyebrow">COE / Cleaner</span><h2>Clean a file</h2><p className="cx-sub">For a RAW file from outside LYNX. The same CHUCK Cleaner as Slack: the same rules, removals and #new_sheet message.</p></div>{step>0&&<button type="button" className="cx-btn" disabled={busy} onClick={reset}>Start over</button>}</div>
  <div className="cx-steps" role="list" aria-label="Cleaner steps" style={{margin:'12px 0'}}>{STEPS.map((l,i)=><span key={l} role="listitem" className={i===step?'on':i<step?'done':''} aria-current={i===step?'step':undefined}><b>{i<step?'✓':i+1}</b>{l}</span>)}</div>
  {error&&<p role="alert" className="cx-alert">{error}</p>}{notice&&<p role="status" className="cx-info">{notice}</p>}
  {step===0&&(clients===null?<p role="status">Loading the Cleaner…</p>:!clients.length?<p>No clients are assigned to you as COE, so there is nothing to clean here. The Slack Cleaner follows the same rule.</p>:<form className="cx-cleanform" onSubmit={open}>
   <label>Client<select value={clientId??''} onChange={e=>{setClientId(Number(e.target.value)||null);setCampaignId('')}}><option value="">Choose a client</option>{clients.map(c=><option key={c.clientId} value={c.clientId}>{c.name}</option>)}</select></label>
   <label>Campaign (optional)<select value={campaignId} disabled={!clientId} onChange={e=>setCampaignId(e.target.value)}><option value="">No campaign</option>{campaigns.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
   <label>RAW file (Seamless export)<input type="file" accept={ACCEPTED_CLEANER_FILES} onChange={e=>setRaw(e.target.files?.[0]||null)}/></label>
   <CleanSettingsFields value={settings.value} onChange={settings.set}/>
   <p className="cx-note" style={{gridColumn:'1/-1'}}>Up to 10 MB each. The file stays in this browser until you press Clean. Picking a campaign completes its delivery when you submit.</p>
   <div style={{gridColumn:'1/-1'}}><button type="submit" className="cx-btn primary" disabled={busy}>{busy?'Opening…':'Open sheet →'}</button></div>
  </form>)}
  {step===1&&state&&<>
   {job&&stale&&<p role="alert" className="cx-warn" data-stale-output>The cleaned output ({job.summary?.workbookFileName||'last clean'}) is out of date: this sheet changed after cleaning. Clean again before submitting.</p>}
   {job&&!stale&&job.status!=='FAILED'&&job.status!=='QUEUED'&&<p className="cx-info">This sheet has a cleaned output that is still current. <button type="button" className="cx-link" onClick={()=>setStep(3)}>View the cleaned result</button></p>}
   <CoeSheetEditor kind="contacts" embedded state={state} onChange={n=>{setState(n);setEdited(true)}} maxRows={50000} prefsKey="lynx-coe-columns-contacts" lookup={clientId?{clientId}:undefined} expanded={expanded} onExpand={onExpand} onSave={()=>{if(state.sheet.rows.length<=MAX_CONTACT_LIST_ROWS)keep()}}
    head={()=><div className="cx-book-head"><div className="cx-book-title"><h3>{raw?.name}</h3><p>{clients?.find(c=>c.clientId===clientId)?.name} / not saved in LYNX yet</p></div><button type="button" className="cx-btn" disabled={busy||state.sheet.rows.length>MAX_CONTACT_LIST_ROWS} onClick={keep}>Save as a contact list</button><button type="button" className="cx-btn primary" disabled={busy||!state.sheet.rows.length||state.sheet.rows.length===state.excluded.size} onClick={clean}>Clean with CHUCK →</button></div>}/></>}
  {step===2&&<p className="cx-aside" role="status">Cleaning with CHUCK… this usually takes under a minute.</p>}
  {(step===3||step===4)&&job&&<><CleanResult job={job} raw={state?{sheet:state.sheet,excluded:state.excluded,name:fileName(raw?.name.replace(/\.[^.]+$/,'')||'sheet')}:undefined}/>
   <p className="cx-note" style={{margin:'12px 0'}}>{step===4?'Submitted'+(job.import?.status==='COMPLETED'?' · in the COE database as workbook #'+(job.import.canonicalWorkbookId??'—'):' · adding to the COE database…'):'Downloading never submits. Submit delivery posts the result to #new_sheet, adds it to the COE database'+(campaignId?' and completes the campaign delivery':'')+', the same as "Send Notification to Team" in Slack.'}</p>
   {step===3&&<div className="flex flex-wrap gap-2"><button type="button" className="cx-btn" disabled={busy} onClick={()=>setStep(1)}>Back to the sheet</button><button type="button" className="cx-btn primary" data-submit-open disabled={busy||stale} onClick={()=>setConfirm(true)}>Submit delivery…</button></div>}</>}
  {confirm&&summary&&<SubmitDeliveryDialog name={raw?.name||'this sheet'} campaignId={campaignId} callRows={summary.callRows} emailRows={summary.emailRows} workbookFileName={summary.workbookFileName} csvFileName={summary.csvFileName} busy={busy} onCancel={()=>setConfirm(false)} onConfirm={submit}/>}
 </section>;
}
