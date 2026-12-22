import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {Download,FileSpreadsheet,RefreshCw,Undo2,Upload} from 'lucide-react';
import {getResearchRegister,getCampaignSchedule,changeCampaignSchedule,changeCampaignEvidence,getCampaignDetail,updateCampaignTask,type ResearchRow} from '../operations/campaign-client';
import {CompanyListContacts,getSavedSheet,saveSheetPatch,type CompanyOutcome} from './story-coe-company-list';
import {MySheets} from './story-coe-sheets';
import {readSheet,sheetToXlsx,qualityFlags,flaggedRows,laterDuplicates,findReplace,cleanText,setCell,pickDelivery,acceptedCleanerFile,mergePending,ACCEPTED_CLEANER_FILES,PENDING_KEY,type Sheet,type PendingClean,type SavedSheet,contactSourceLine,displayColumns,SOURCE_LABEL} from '../operations/coe-cleaner-model';

export type CleanerPrefill={clientId?:number;campaignId?:string}
type Client={clientId:number;account:string;name:string}
type Summary={client:string;campaign:string;tag:string;callRows:number;emailRows:number;qboRemoved:number;wrongNumbersRemoved:number;undeliveredEmailsRemoved:number;unmappedRowsPreserved:number;workbookFileName:string;csvFileName:string;warnings:string[]}
type RowAccounting={inputRows:number;keptRows:number;droppedRows:number;dropped:{reason:string;count:number}[];emailNotUsed:{reason:string;count:number}[];removedAfter:{qbo:number;wrongNumbers:number;undeliveredEmails:number};callRows:number;emailRows:number}
type Job={jobId:string;status:'QUEUED'|'READY'|'FAILED'|'SAVED';error:string;summary:Summary|null;rowAccounting?:RowAccounting|null;notificationSent:boolean;databaseQueued:boolean;import:{stage:string;status:string;canonicalWorkbookId:number|null}|null}
type Step='setup'|'companies'|'sheet'|'cleaning'|'ready'|'saved'

const btn='inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';
const PROCESSES=['Machining & fabrication','Casting','Sheet metal','Injection molding','Forging','Assembly','Other'];
const PAGE=50;
const REASON='Cleaned in the LYNX Cleaner';

async function api<T>(path:string,init?:RequestInit):Promise<T>{
 const r=await fetch('/api/coe-cleaner/'+path,{cache:'no-store',credentials:'same-origin',...init});
 let data:{ok?:boolean;error?:string}&Record<string,unknown>={};
 try{data=await r.json()}catch{/* non-JSON means the service is unavailable */}
 if(!r.ok||data.ok!==true)throw Error(typeof data.error==='string'&&data.error?data.error:'Cleaner unavailable (HTTP '+r.status+')');
 return data as T;
}
const readPending=():PendingClean[]=>{try{const v=JSON.parse(localStorage.getItem(PENDING_KEY)||'[]');return Array.isArray(v)?v:[]}catch{return []}};
const writePending=(list:PendingClean[])=>{try{localStorage.setItem(PENDING_KEY,JSON.stringify(list))}catch{/* private mode: completion still runs in this tab */}};

/** Links a saved workbook to its campaign through the existing campaign rules:
 * weekly campaigns record this week's delivery (week 1 completes the research
 * task); older campaigns map the workbook and complete the research task. */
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

function Grid({sheet,excluded,issues,onlyIssues,page,selected,onSelect,onToggle}:{sheet:Sheet;excluded:Set<number>;issues:Set<number>;onlyIssues:boolean;page:number;selected:[number,number]|null;onSelect:(r:number,c:number)=>void;onToggle:(r:number)=>void}){
 const index=sheet.rows.map((_,i)=>i).filter(i=>!onlyIssues||issues.has(i));
 const shown=index.slice(page*PAGE,(page+1)*PAGE);
 const cols=displayColumns(sheet.headers),src=sheet.headers.indexOf('Source');
 return <div className="overflow-auto max-h-[480px] rounded-xl border border-border"><table className="min-w-full text-left text-xs" aria-label="RAW sheet">
  <thead className="sticky top-0 bg-card"><tr><th className="p-2 border-b border-border">Keep</th><th className="p-2 border-b border-border">#</th>{cols.map(i=><th key={i} className="p-2 border-b border-border whitespace-nowrap">{sheet.headers[i]||'Column '+(i+1)}</th>)}</tr></thead>
  <tbody>{shown.map(r=><tr key={r} className={'border-b border-border'+(excluded.has(r)?' opacity-40 line-through':issues.has(r)?' bg-amber-50 dark:bg-amber-950/30':'')}>
   <td className="p-2"><input type="checkbox" aria-label={'Keep row '+(r+1)} checked={!excluded.has(r)} onChange={()=>onToggle(r)}/></td><td className="p-2 text-muted-foreground">{r+1}</td>
   {cols.map(c=><td key={c} className={'p-2 whitespace-nowrap max-w-[220px] overflow-hidden text-ellipsis cursor-cell'+(selected?.[0]===r&&selected?.[1]===c?' outline outline-2 outline-indigo-500':'')} onClick={()=>onSelect(r,c)}>{c===src?<span className={'rounded-full px-2 py-0.5 font-semibold '+(String(sheet.rows[r][c])==='Seamless API'?'bg-amber-100 text-amber-900':'bg-emerald-100 text-emerald-900')}>{SOURCE_LABEL[String(sheet.rows[r][c]??'')]??String(sheet.rows[r][c]??'')}</span>:String(sheet.rows[r][c]??'')}</td>)}
  </tr>)}</tbody></table>{!shown.length&&<p className="p-3 text-xs text-muted-foreground">No rows to show.</p>}</div>;
}

export function StoryCoeCleaner({prefill}:{prefill:CleanerPrefill|null}){
 const [clients,setClients]=useState<Client[]>([]),[loadError,setLoadError]=useState(''),[loading,setLoading]=useState(true);
 const [clientId,setClientId]=useState(''),[campaigns,setCampaigns]=useState<ResearchRow[]>([]),[campaignId,setCampaignId]=useState('');
 const [process,setProcess]=useState(()=>localStorage.getItem('lynx-coe-cleaner-process')||''),[emailPct,setEmailPct]=useState(()=>localStorage.getItem('lynx-coe-cleaner-email')||'');
 const [source,setSource]=useState<'file'|'list'>('file'),[outcomes,setOutcomes]=useState<CompanyOutcome[]>([]);
 const [rawFile,setRawFile]=useState<File|null>(null),[mapFile,setMapFile]=useState<File|null>(null);
 const [sheet,setSheet]=useState<Sheet|null>(null),[history,setHistory]=useState<{sheet:Sheet;excluded:Set<number>}[]>([]),[excluded,setExcluded]=useState<Set<number>>(new Set());
 const [edited,setEdited]=useState(false),[onlyIssues,setOnlyIssues]=useState(false),[page,setPage]=useState(0),[selected,setSelected]=useState<[number,number]|null>(null),[cellValue,setCellValue]=useState('');
 const [find,setFind]=useState(''),[replace,setReplace]=useState(''),[findColumn,setFindColumn]=useState('-1'),[dupColumns,setDupColumns]=useState<number[]>([]);
 const [step,setStep]=useState<Step>('setup'),[job,setJob]=useState<Job|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [pending,setPending]=useState<PendingClean[]>(()=>readPending());
 const [saved,setSaved]=useState<SavedSheet|null>(null),[sheetName,setSheetName]=useState(''),[listReload,setListReload]=useState(0);
 const completing=useRef(new Set<string>());

 useEffect(()=>{let live=true;setLoading(true);
  api<{clients:Client[]}>('options').then(d=>{if(live)setClients(d.clients)}).catch(e=>{if(live)setLoadError(e instanceof Error?e.message:'Cleaner unavailable')}).finally(()=>{if(live)setLoading(false)});
  return()=>{live=false}},[]);
 useEffect(()=>{if(!prefill||!clients.length)return;
  if(prefill.clientId&&clients.some(c=>c.clientId===prefill.clientId))setClientId(String(prefill.clientId));
  if(prefill.campaignId)setCampaignId(prefill.campaignId);
 },[prefill,clients]);
 useEffect(()=>{if(!clientId){setCampaigns([]);return}const c=new AbortController();
  getResearchRegister({status:'open',clientId:Number(clientId)},c.signal).then(d=>{if(!c.signal.aborted)setCampaigns(d.rows.filter(r=>r.client_id===Number(clientId)&&!r.simulation))}).catch(()=>{if(!c.signal.aborted)setCampaigns([])});
  return()=>c.abort()},[clientId]);

 const issues=useMemo(()=>sheet?qualityFlags(sheet,excluded):null,[sheet,excluded]);
 const issueRows=useMemo(()=>issues?flaggedRows(issues):new Set<number>(),[issues]);
 const chosenCampaign=campaigns.find(c=>c.campaign_id===campaignId)||null;
 const remember=()=>{if(sheet)setHistory(h=>[...h.slice(-19),{sheet,excluded}]);setEdited(true)};
 const undo=()=>{const last=history.at(-1);if(!last)return;setSheet(last.sheet);setExcluded(last.excluded);setHistory(h=>h.slice(0,-1))};

 const openSheet=async(e:FormEvent)=>{e.preventDefault();setError('');setNotice('');
  if(source==='list'){
   if(!clientId)return setError('Choose the client.');
   try{setBusy(true);
    const r=await fetch('/api/coe-cleaner/sheets/create',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:Number(clientId),name:sheetName.trim(),campaignId:campaignId||undefined,headers:['Company','Website']})});
    const d:{ok?:boolean;error?:string;sheet?:SavedSheet}=await r.json().catch(()=>({})) as {ok?:boolean;error?:string;sheet?:SavedSheet};if(!r.ok||d.ok!==true)throw Error(d.error||'Could not create the sheet');
    setSaved(d.sheet!);setOutcomes([]);setStep('companies');setListReload(n=>n+1);
   }catch(err){setError(err instanceof Error?err.message:'Could not create the sheet')}finally{setBusy(false)}
   return;
  }
  if(!rawFile||!mapFile)return setError('Attach the RAW file and the AI Domain Mapping file.');
  const bad=acceptedCleanerFile(rawFile.name,rawFile.size)||acceptedCleanerFile(mapFile.name,mapFile.size);if(bad)return setError(bad);
  if(!clientId||!cleanSettingsOk())return setError('Choose the client, manufacturing process and an email percentage from 0 to 100.');
  if(!rawFile)return;
  try{setBusy(true);setSheet(readSheet(await rawFile.arrayBuffer(),rawFile.name));setExcluded(new Set());setHistory([]);setEdited(false);setPage(0);setSelected(null);setStep('sheet');
   localStorage.setItem('lynx-coe-cleaner-process',process.trim());localStorage.setItem('lynx-coe-cleaner-email',emailPct.trim())}
  catch(err){setError(err instanceof Error?err.message:'Could not read the RAW file.')}finally{setBusy(false)}
 };

 const cleanSettingsOk=()=>!!process.trim()&&emailPct.trim()!==''&&Number(emailPct)>=0&&Number(emailPct)<=100;
 const openSaved=async(id:number)=>{setError('');setNotice('');setBusy(true);
  try{const s=await getSavedSheet(id);
   setSaved(s);setSource('list');setClientId(String(s.clientId));setCampaignId(s.campaignId||'');setOutcomes(s.contacts?.outcomes||[]);setJob(null);
   if(s.status==='CONTACTS_FOUND'&&s.contacts?.rows.length){
    const contacts:Sheet={name:'RAW_DATA',headers:s.contacts.headers,rows:s.contacts.rows};
    setSheet(contacts);setRawFile(new File([sheetToXlsx(contacts)],'company-list-contacts.xlsx'));setExcluded(new Set());setHistory([]);setEdited(true);setPage(0);setSelected(null);setStep('sheet');
    setNotice('Opened "'+s.name+'" at Check sheet · '+contactSourceLine(contacts,s.contacts.creditsUsed)+'.');
   }else{setSheet(null);setStep('companies')}
  }catch(err){setError(err instanceof Error?err.message:'Could not open the sheet')}finally{setBusy(false)}
 };

 const poll=useCallback(async(jobId:string)=>{
  for(let i=0;i<200;i++){
   const d=await api<{job:Job}>('status?job='+encodeURIComponent(jobId));setJob(d.job);
   if(d.job.status!=='QUEUED')return d.job;
   await new Promise(r=>setTimeout(r,3000));
  }
  throw Error('Cleaning is taking longer than expected. Check again shortly.');
 },[]);

 const runClean=async()=>{if(!sheet||!rawFile)return;
  if(!mapFile)return setError('Attach the AI Domain Mapping file.');
  const bad=acceptedCleanerFile(mapFile.name,mapFile.size);if(bad)return setError(bad);
  if(!cleanSettingsOk())return setError('Enter the manufacturing process and an email percentage from 0 to 100.');
  localStorage.setItem('lynx-coe-cleaner-process',process.trim());localStorage.setItem('lynx-coe-cleaner-email',emailPct.trim());
  setBusy(true);setError('');setNotice('');
  try{
   const form=new FormData();
   form.set('raw',edited||excluded.size?new File([sheetToXlsx(sheet,excluded)],rawFile.name.replace(/\.[^.]+$/,'')+'.xlsx'):rawFile);
   form.set('mapping',mapFile);form.set('clientId',clientId);form.set('emailPercentage',emailPct.trim());form.set('manufacturingProcess',process.trim());
   const d=await api<{job:Job}>('start',{method:'POST',body:form});setJob(d.job);setStep('cleaning');
   const done=await poll(d.job.jobId);
   if(done.status==='FAILED'){setError(done.error||'Cleaning failed.');setStep('sheet');return}
   setStep('ready');
  }catch(err){setError(err instanceof Error?err.message:'Cleaning failed.')}finally{setBusy(false)}
 };

 const finishPending=useCallback(async(item:PendingClean)=>{
  if(!item.campaignId||item.done||completing.current.has(item.jobId))return;
  completing.current.add(item.jobId);
  try{
   const d=await api<{job:Job}>('status?job='+encodeURIComponent(item.jobId));
   const wb=d.job.import?.status==='COMPLETED'?d.job.import.canonicalWorkbookId:null;
   if(!wb)return;
   const message=await completeCampaignTask(item.campaignId,wb);
   const next=mergePending(readPending(),{...item,done:true,error:''});writePending(next);setPending(next);setNotice(message);
  }catch(err){const next=mergePending(readPending(),{...item,error:err instanceof Error?err.message:'Task update failed'});writePending(next);setPending(next)}
  finally{completing.current.delete(item.jobId)}
 },[]);
 useEffect(()=>{const open=pending.filter(p=>p.campaignId&&!p.done&&!p.error);if(!open.length)return;
  const t=setInterval(()=>{for(const p of open)void finishPending(p)},5000);for(const p of open)void finishPending(p);
  return()=>clearInterval(t)},[pending,finishPending]);

 const save=async()=>{if(!job)return;setBusy(true);setError('');
  try{const d=await api<{job:Job}>('save?job='+encodeURIComponent(job.jobId),{method:'POST'});setJob(d.job);setStep('saved');
   const item:PendingClean={jobId:job.jobId,campaignId:campaignId||null,clientId:Number(clientId),createdAt:new Date().toISOString(),done:!campaignId};
   const next=mergePending(readPending(),item);writePending(next);setPending(next);
   let sheetNote='';
   if(saved){try{const cur=await getSavedSheet(saved.sheetId);setSaved(await saveSheetPatch(cur,{cleanerJobId:job.jobId},null));sheetNote=' "'+saved.name+'" is marked Cleaned.';setListReload(n=>n+1)}catch(e){sheetNote=' The sheet could not be marked Cleaned: '+(e instanceof Error?e.message:'')}}
   setNotice('Saved. #new_sheet was notified and the workbook is being added to the COE database.'+(campaignId?' The campaign task updates as soon as the import finishes.':'')+sheetNote);
  }catch(err){setError(err instanceof Error?err.message:'Save failed.')}finally{setBusy(false)}
 };
 const applyContacts=(r:{sheet:Sheet;outcomes:CompanyOutcome[];seamlessWaiting:number;creditsUsed:number|null})=>{
  setOutcomes(r.outcomes);
  if(!r.sheet.rows.length){setNotice('No contacts found yet.'+(r.seamlessWaiting?' '+r.seamlessWaiting+(r.seamlessWaiting===1?' company is':' companies are')+' waiting for Seamless.':''));return}
  setSheet(r.sheet);setRawFile(new File([sheetToXlsx(r.sheet)],'company-list-contacts.xlsx'));setExcluded(new Set());setHistory([]);setEdited(true);setPage(0);setSelected(null);setStep('sheet');
  setNotice(contactSourceLine(r.sheet,r.creditsUsed)+'. Ready to check.'+(r.seamlessWaiting?' '+r.seamlessWaiting+(r.seamlessWaiting===1?' company is':' companies are')+' waiting for Seamless.':''));
 };
 const reset=()=>{setStep('setup');setOutcomes([]);setJob(null);setSheet(null);setRawFile(null);setMapFile(null);setSaved(null);setSheetName('');setNotice('');setError('');setListReload(n=>n+1)};

 const cleanSettings=()=><>
  <label className="grid gap-1 text-xs">Manufacturing process<input className={field} list="coe-cleaner-processes" maxLength={200} value={process} onChange={e=>setProcess(e.target.value)}/><datalist id="coe-cleaner-processes">{PROCESSES.map(p=><option key={p} value={p}/>)}</datalist></label>
  <label className="grid gap-1 text-xs">Email percentage<input className={field} inputMode="numeric" placeholder="60" value={emailPct} onChange={e=>setEmailPct(e.target.value.replace(/[^0-9]/g,'').slice(0,3))}/></label>
 </>;
 if(loading)return <p role="status">Loading the Cleaner…</p>;
 if(loadError)return <p role="alert" className="ss-error">{loadError}</p>;
 if(!clients.length)return <section className={panel}><h2 className="text-lg font-semibold">Cleaner</h2><p>No clients are assigned to you as COE, so there is nothing to clean here. The Slack Cleaner follows the same rule.</p></section>;
 const s=job?.summary;
 return <section className="space-y-4" data-story-section="coe-cleaner">
  <div className={panel}><div className="ss-split"><div><h2 className="text-lg font-semibold">Cleaner</h2><p className="text-xs text-muted-foreground">Same CHUCK Cleaner as Slack: the same rules, removals and #new_sheet message. The Slack Cleaner keeps working.</p></div>{step!=='setup'&&<button className={btn} type="button" disabled={busy} onClick={reset}>{saved?'Back to My sheets':'Start over'}</button>}</div>
   <ol className="flex flex-wrap gap-2 text-xs" aria-label="Cleaner steps">{(['setup','sheet','cleaning','ready','saved'] as Step[]).map((k,i)=><li key={k} className={'rounded-full border border-border px-3 py-1'+(k===step||(k==='setup'&&step==='companies')?' bg-indigo-600 text-white':'')}>{i+1}. {({setup:source==='list'?'Company list':'Choose files',companies:'',sheet:'Check sheet',cleaning:'Cleaning',ready:'Review & save',saved:'Saved'})[k]}</li>)}</ol>
  </div>
  {notice&&<p role="status" className="ss-status">{notice}</p>}{error&&<p role="alert" className="ss-error">{error}</p>}
  {step==='setup'&&<MySheets reload={listReload} onOpen={id=>void openSaved(id)}/>}
  {step==='setup'&&<form className={panel} onSubmit={e=>void openSheet(e)}>
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="grid gap-1 text-xs">Client<select className={field} required value={clientId} onChange={e=>{setClientId(e.target.value);setCampaignId('')}}><option value="">Choose a client</option>{clients.map(c=><option key={c.clientId} value={c.clientId}>{c.name} · #{c.clientId}</option>)}</select></label>
    <label className="grid gap-1 text-xs">Campaign (optional)<select className={field} value={campaignId} onChange={e=>setCampaignId(e.target.value)} disabled={!clientId}><option value="">No campaign</option>{campaignId&&!chosenCampaign&&<option value={campaignId}>{campaignId}</option>}{campaigns.map(c=><option key={c.campaign_id} value={c.campaign_id}>{c.title} · {c.campaign_id}</option>)}</select><small className="text-muted-foreground">Picking a campaign completes its "Prepare prospect list" work when you save.</small></label>
    <fieldset className="grid gap-1 text-xs"><legend>Start from</legend><label className="flex items-center gap-2"><input type="radio" name="cleaner-source" checked={source==='list'} onChange={()=>setSource('list')}/>Start a company sheet (saved in LYNX, find contacts)</label><label className="flex items-center gap-2"><input type="radio" name="cleaner-source" checked={source==='file'} onChange={()=>setSource('file')}/>Upload a RAW file (Seamless export)</label></fieldset>
    {source==='list'&&<label className="grid gap-1 text-xs">Sheet name<input className={field} maxLength={120} placeholder="Sheet A" value={sheetName} onChange={e=>setSheetName(e.target.value)}/></label>}
    {source==='file'&&cleanSettings()}
    {source==='file'&&<label className="grid gap-1 text-xs">RAW file (Seamless export)<input className={field} type="file" accept={ACCEPTED_CLEANER_FILES} onChange={e=>setRawFile(e.target.files?.[0]||null)}/></label>}
    {source==='file'&&<label className="grid gap-1 text-xs">AI Domain Mapping file<input className={field} type="file" accept={ACCEPTED_CLEANER_FILES} onChange={e=>setMapFile(e.target.files?.[0]||null)}/></label>}
   </div>
   <p className="text-xs text-muted-foreground">{source==='list'?'The sheet saves as you type. You can leave and open it again from My sheets.':'Up to 10 MB each. Your sheet stays in this browser until you press Clean.'}</p>
   <button className="ss-primary" type="submit" disabled={busy}><FileSpreadsheet size={14}/>{busy?'Working…':source==='list'?'Create sheet':'Open sheet'}</button>
  </form>}
  {step==='companies'&&<CompanyListContacts key={saved?.sheetId??'new'} clientId={Number(clientId)} campaignId={campaignId} saved={saved} onSaved={s=>setSaved(s)} onReady={applyContacts}/>}
  {outcomes.length>0&&(step==='companies'||step==='sheet')&&<details open className={panel}><summary className="text-sm font-semibold">Company results ({outcomes.length})</summary><ul className="text-xs space-y-1">{outcomes.map((o,i)=><li key={i}><strong>{o.company||o.domain||'(no name)'}</strong> · {o.domain||'no website'} · <span className={/skipped|waiting|failed/i.test(o.note)?'text-rose-700':''}>{o.note}</span></li>)}</ul></details>}
  {step==='sheet'&&sheet&&issues&&<div className={panel}>
   <div className="ss-split"><div><h3 className="font-semibold">{rawFile?.name} · {sheet.name}</h3><p className="text-xs text-muted-foreground">{sheet.rows.length-excluded.size} of {sheet.rows.length} rows kept · {issueRows.size} flagged{edited?' · edited':''}</p></div>
    <div className="flex flex-wrap gap-2"><button className={btn} type="button" disabled={!history.length} onClick={undo}><Undo2 size={14}/>Undo</button><label className="text-xs flex items-center gap-1"><input type="checkbox" checked={onlyIssues} onChange={e=>{setOnlyIssues(e.target.checked);setPage(0)}}/>Flagged rows only</label></div></div>
   <div className="grid gap-2 sm:grid-cols-6 text-xs">{([['Missing company',issues.missingCompany],['Missing website',issues.missingDomain],['Missing email',issues.missingEmail],['Invalid email',issues.invalidEmail],['Duplicate email',issues.duplicateEmail],...(issues.doNotCall.length?[['Do-Not-Call phone',issues.doNotCall] as const]:[])] as const).map(([k,v])=><div key={k} className="rounded-xl border border-border p-2"><div className="text-muted-foreground">{k}</div><strong>{v.length}</strong></div>)}</div>
   <div className="flex flex-wrap items-end gap-2">
    {selected?<><span className="text-xs">Row {selected[0]+1} · {sheet.headers[selected[1]]||'Column '+(selected[1]+1)}</span><input className={field+' flex-1 min-w-40'} aria-label="Cell value" value={cellValue} onChange={e=>setCellValue(e.target.value)}/><button className={btn} type="button" onClick={()=>{remember();setSheet(setCell(sheet,selected[0],selected[1],cellValue))}}>Apply</button></>:<span className="text-xs text-muted-foreground">Click a cell to edit it. Untick a row to leave it out.</span>}
   </div>
   <div className="flex flex-wrap items-end gap-2">
    <button className={btn} type="button" onClick={()=>{const r=cleanText(sheet);if(r.count){remember();setSheet(r.sheet)}setNotice(r.count+' cell(s) tidied.')}}>Clean text</button>
    <button className={btn} type="button" disabled={!issues.duplicateEmail.length} onClick={()=>{remember();setExcluded(new Set([...excluded,...issues.duplicateEmail]))}}>Leave out duplicate emails</button>
    <label className="grid gap-1 text-xs">Find<input className={field+' w-32'} value={find} onChange={e=>setFind(e.target.value)}/></label><label className="grid gap-1 text-xs">Replace with<input className={field+' w-32'} value={replace} onChange={e=>setReplace(e.target.value)}/></label>
    <label className="grid gap-1 text-xs">In<select className={field} value={findColumn} onChange={e=>setFindColumn(e.target.value)}><option value="-1">All columns</option>{sheet.headers.map((h,i)=><option key={i} value={i}>{h||'Column '+(i+1)}</option>)}</select></label>
    <button className={btn} type="button" disabled={!find} onClick={()=>{const r=findReplace(sheet,find,replace,Number(findColumn));if(r.count){remember();setSheet(r.sheet)}setNotice(r.count+' match(es) replaced.')}}>Replace all</button>
   </div>
   <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-xs">Duplicate check on<select multiple className={field+' h-20'} value={dupColumns.map(String)} onChange={e=>setDupColumns([...e.target.selectedOptions].map(o=>Number(o.value)))}>{sheet.headers.map((h,i)=><option key={i} value={i}>{h||'Column '+(i+1)}</option>)}</select></label>
    <button className={btn} type="button" disabled={!dupColumns.length} onClick={()=>{const later=laterDuplicates(sheet,dupColumns,excluded);if(later.length){remember();setExcluded(new Set([...excluded,...later]))}setNotice(later.length+' later duplicate row(s) left out.')}}>Leave out later duplicates</button></div>
   <Grid sheet={sheet} excluded={excluded} issues={issueRows} onlyIssues={onlyIssues} page={page} selected={selected} onSelect={(r,c)=>{setSelected([r,c]);setCellValue(String(sheet.rows[r][c]??''))}} onToggle={r=>{remember();const n=new Set(excluded);if(n.has(r))n.delete(r);else n.add(r);setExcluded(n)}}/>
   <div className="flex flex-wrap items-center gap-2 text-xs"><button className={btn} type="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1} of {Math.max(1,Math.ceil((onlyIssues?issueRows.size:sheet.rows.length)/PAGE))}</span><button className={btn} type="button" disabled={(page+1)*PAGE>=(onlyIssues?issueRows.size:sheet.rows.length)} onClick={()=>setPage(p=>p+1)}>Next</button></div>
   <p className="text-xs text-muted-foreground">These are quick checks only. CHUCK's Cleaner still applies every removal rule.</p>
   {source==='list'&&<div className="grid gap-3 sm:grid-cols-2">{cleanSettings()}<label className="grid gap-1 text-xs">AI Domain Mapping file<input className={field} type="file" accept={ACCEPTED_CLEANER_FILES} onChange={e=>setMapFile(e.target.files?.[0]||null)}/></label></div>}
   {saved&&<button className={btn} type="button" disabled={busy} onClick={()=>setStep('companies')}>Back to the company list</button>}
   <button className="ss-primary" type="button" disabled={busy||sheet.rows.length===excluded.size} onClick={()=>void runClean()}><Upload size={14}/>{busy?'Uploading…':'Clean with CHUCK'}</button>
  </div>}
  {step==='cleaning'&&<div className={panel}><p role="status"><RefreshCw size={14} className="inline animate-spin"/> Cleaning with CHUCK… this usually takes under a minute.</p></div>}
  {(step==='ready'||step==='saved')&&s&&job&&<div className={panel}>
   <h3 className="font-semibold">{s.client} · {s.campaign} · {s.tag}</h3>
   <div className="grid gap-2 sm:grid-cols-3 text-xs">{([['CALL_DATA',s.callRows],['EMAIL_DATA',s.emailRows],['Unmapped rows kept',s.unmappedRowsPreserved],['QBOs removed',s.qboRemoved],['Wrong numbers removed',s.wrongNumbersRemoved],['Undelivered emails removed',s.undeliveredEmailsRemoved]] as const).map(([k,v])=><div key={k} className="rounded-xl border border-border p-2"><div className="text-muted-foreground">{k}</div><strong>{v}</strong></div>)}</div>
   {job.rowAccounting&&<div className="rounded-xl border border-border p-3 text-xs space-y-1" data-row-accounting>
    <p><strong>{job.rowAccounting.inputRows} rows in</strong> · {job.rowAccounting.keptRows} kept ({job.rowAccounting.callRows} CALL_DATA, {job.rowAccounting.emailRows} EMAIL_DATA; a contact can be in both) · <strong>{job.rowAccounting.droppedRows} dropped by the Cleaner's rules</strong>{job.rowAccounting.removedAfter.qbo+job.rowAccounting.removedAfter.wrongNumbers+job.rowAccounting.removedAfter.undeliveredEmails>0?' · then removed: '+[job.rowAccounting.removedAfter.qbo?job.rowAccounting.removedAfter.qbo+' QBO':'',job.rowAccounting.removedAfter.wrongNumbers?job.rowAccounting.removedAfter.wrongNumbers+' wrong number':'',job.rowAccounting.removedAfter.undeliveredEmails?job.rowAccounting.removedAfter.undeliveredEmails+' undelivered email':''].filter(Boolean).join(', '):''}</p>
    {job.rowAccounting.dropped.length>0&&<ul className="list-disc pl-5">{job.rowAccounting.dropped.map(d=><li key={d.reason}>{d.count} · {d.reason}</li>)}</ul>}
    {job.rowAccounting.emailNotUsed.some(e=>e.reason==='email has no Seamless score')&&<p className="text-muted-foreground">EMAIL_DATA only takes emails with a Seamless score at or above the email percentage. Contacts from our data (COE Master) have no Seamless score, so they can only go to CALL_DATA, which needs a usable Contact Phone 1.</p>}
   </div>}
   {s.warnings.length>0&&<ul className="list-disc pl-5 text-xs text-amber-700">{s.warnings.map(w=><li key={w}>{w}</li>)}</ul>}
   <div className="flex flex-wrap gap-2"><a className={btn} href={'/api/coe-cleaner/file?job='+encodeURIComponent(job.jobId)+'&kind=xlsx'}><Download size={14}/>{s.workbookFileName}</a><a className={btn} href={'/api/coe-cleaner/file?job='+encodeURIComponent(job.jobId)+'&kind=csv'}><Download size={14}/>{s.csvFileName}</a></div>
   {step==='ready'&&<><p className="text-xs text-muted-foreground">Save posts the result to #new_sheet, adds it to the COE database{campaignId?' and completes the campaign task':''}, the same as "Send Notification to Team" in Slack.</p><div className="flex flex-wrap gap-2"><button className="ss-primary" type="button" disabled={busy} onClick={()=>void save()}>{busy?'Saving…':'Save'}</button><button className={btn} type="button" disabled={busy} onClick={()=>{setStep('sheet');setJob(null)}}>Clean again</button></div></>}
   {step==='saved'&&<p className="text-xs">Saved{job.import?.status==='COMPLETED'?' · in the COE database as workbook #'+(job.import.canonicalWorkbookId??'—'):' · adding to the COE database…'}</p>}
  </div>}
  {pending.some(p=>p.campaignId&&(!p.done||p.error))&&<div className={panel}><h3 className="font-semibold text-sm">Campaign updates</h3><ul className="text-xs space-y-1">{pending.filter(p=>p.campaignId&&(!p.done||p.error)).map(p=><li key={p.jobId}>{p.campaignId}: {p.error?<span className="text-rose-700">{p.error} <button className={btn} type="button" onClick={()=>{const next=mergePending(readPending(),{...p,error:''});writePending(next);setPending(next)}}>Retry</button></span>:'waiting for the COE database import…'}</li>)}</ul></div>}
 </section>;
}
