import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {Download,FileSpreadsheet,RefreshCw,Upload} from 'lucide-react';
import {getResearchRegister,getCampaignSchedule,changeCampaignSchedule,changeCampaignEvidence,getCampaignDetail,updateCampaignTask,type ResearchRow,type CampaignRecord} from '../operations/campaign-client';
import {CompanyListContacts,getSavedSheet,saveSheetPatch,type CompanyOutcome} from './story-coe-company-list';
import {MySheets} from './story-coe-sheets';
import {CoeSheetEditor} from './story-coe-sheet-editor';
import {getContactList,saveContactList,submitContactList} from './story-coe-contact-lists';
import {AddContactsModal} from './story-coe-add-contacts';
import {SubmitDeliveryDialog} from './story-coe-submit';
import {ListHistory} from './story-coe-list-history';
import {appendContacts} from '../operations/coe-add-contacts-model';
import {BriefRead} from '../operations/campaign-content-forms';
import {legacyBrief,type Brief} from '../../integrations/operations/campaign-content.ts';
import {readSheet,sheetToXlsx,pickDelivery,acceptedCleanerFile,mergePending,ACCEPTED_CLEANER_FILES,PENDING_KEY,type Sheet,type PendingClean,type SavedSheet,type ContactList,MAX_CONTACT_LIST_ROWS,contactSourceLine,contactsKey} from '../operations/coe-cleaner-model';

export type CleanerPrefill={clientId?:number;campaignId?:string;sheetId?:number;contactListId?:number;addContacts?:boolean;start?:boolean;title?:string}
type Client={clientId:number;account:string;name:string}
type Summary={client:string;campaign:string;tag:string;callRows:number;emailRows:number;qboRemoved:number;wrongNumbersRemoved:number;undeliveredEmailsRemoved:number;unmappedRowsPreserved:number;workbookFileName:string;csvFileName:string;warnings:string[]}
type RowAccounting={inputRows:number;keptRows:number;droppedRows:number;dropped:{reason:string;count:number}[];emailNotUsed:{reason:string;count:number}[];removedAfter:{qbo:number;wrongNumbers:number;undeliveredEmails:number};callRows:number;emailRows:number}
type Job={jobId:string;status:'QUEUED'|'READY'|'FAILED'|'SAVED';error:string;summary:Summary|null;rowAccounting?:RowAccounting|null;notificationSent:boolean;databaseQueued:boolean;import:{stage:string;status:string;canonicalWorkbookId:number|null}|null}
type Step='setup'|'companies'|'sheet'|'cleaning'|'ready'|'saved'

const btn='inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';
const PROCESSES=['Machining & fabrication','Casting','Sheet metal','Injection molding','Forging','Assembly','Other'];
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

/** A brief that is safe to read: missing fields come from the legacy defaults and list fields are always lists. */
const briefOf=(c:CampaignRecord):Brief=>{
 const base=legacyBrief(c.payload,c.due_date||''),raw=c.payload.brief
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return base
 const merged:Record<string,unknown>={...base,...(raw as Record<string,unknown>)}
 for(const [k,v] of Object.entries(base))if(Array.isArray(v)&&!Array.isArray(merged[k]))merged[k]=typeof merged[k]==='string'&&merged[k]?[merged[k]]:[]
 return merged as unknown as Brief
};
/** The campaign brief beside the sheet, so research happens with the requirements in view. */
function CampaignBriefAside({campaignId}:{campaignId:string}){
 const [root,setRoot]=useState<CampaignRecord|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{const c=new AbortController();setRoot(null);setFailed(false);getCampaignDetail(campaignId,c.signal).then(d=>{if(!c.signal.aborted)setRoot(d.campaign)}).catch(()=>{if(!c.signal.aborted)setFailed(true)});return()=>c.abort()},[campaignId]);
 return <aside className={panel+' self-start lg:sticky lg:top-20'} aria-label="Campaign brief"><p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Campaign brief</p>
  {root?<><h3 className="font-semibold">{root.title}</h3><p className="text-xs text-muted-foreground">{campaignId}</p><div className="text-xs"><BriefRead b={briefOf(root)}/></div></>:failed?<p className="text-xs text-muted-foreground">The brief could not be loaded.</p>:<p role="status" className="text-xs">Loading the brief…</p>}
 </aside>;
}
const FLOW:[string,string,boolean][]=[['companies','Company list',false],['client','Client check',true],['contacts','Find contacts',false],['sheet','Combined sheet',false],['clean','Clean',false],['saved','Submit delivery',false],['handoff','Hand-off to SDRs',true]];
const CONTACT_FLOW:[string,string,boolean][]=[['sheet','Contact list',false],['clean','Clean',false],['saved','Submit delivery',false]];
const flowKey=(step:Step)=>step==='sheet'?'sheet':step==='cleaning'||step==='ready'?'clean':step==='saved'?'saved':'companies';
function NextAction({text,children}:{text:ReactNode;children?:ReactNode}){return <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 dark:border-indigo-900 dark:bg-indigo-950/40" data-next-action><div className="text-sm font-semibold">{text}</div>{children}</div>}

export function StoryCoeCleaner({prefill,onLists}:{prefill:CleanerPrefill|null;onLists?:()=>void}){
 const [clients,setClients]=useState<Client[]>([]),[loadError,setLoadError]=useState(''),[loading,setLoading]=useState(true);
 const [clientId,setClientId]=useState(''),[campaigns,setCampaigns]=useState<ResearchRow[]>([]),[campaignId,setCampaignId]=useState('');
 const [process,setProcess]=useState(()=>localStorage.getItem('lynx-coe-cleaner-process')||''),[emailPct,setEmailPct]=useState(()=>localStorage.getItem('lynx-coe-cleaner-email')||'');
 const [source,setSource]=useState<'file'|'list'>('file'),[outcomes,setOutcomes]=useState<CompanyOutcome[]>([]);
 const [rawFile,setRawFile]=useState<File|null>(null),[mapFile,setMapFile]=useState<File|null>(null);
 const [sheet,setSheet]=useState<Sheet|null>(null),[excluded,setExcluded]=useState<Set<number>>(new Set()),[sheetSave,setSheetSave]=useState<'saved'|'saving'|'conflict'|'error'|''>(''),[sheetSavedAt,setSheetSavedAt]=useState('');
 const [edited,setEdited]=useState(false);
 const [step,setStep]=useState<Step>('setup'),[job,setJob]=useState<Job|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [pending,setPending]=useState<PendingClean[]>(()=>readPending());
 const [cleanedKey,setCleanedKey]=useState<string|null>(null);
 const [contactList,setContactList]=useState<ContactList|null>(null),[addOpen,setAddOpen]=useState(false);
 const linkSources=useRef<number[]>([]),latestList=useRef<ContactList|null>(null);
 useEffect(()=>{latestList.current=contactList},[contactList]);
 const [confirmSubmit,setConfirmSubmit]=useState(false);
 const [saved,setSaved]=useState<SavedSheet|null>(null),[sheetName,setSheetName]=useState(''),[listReload,setListReload]=useState(0);
 const completing=useRef(new Set<string>());

 useEffect(()=>{let live=true;setLoading(true);
  api<{clients:Client[]}>('options').then(d=>{if(live)setClients(d.clients)}).catch(e=>{if(live)setLoadError(e instanceof Error?e.message:'Cleaner unavailable')}).finally(()=>{if(live)setLoading(false)});
  return()=>{live=false}},[]);
 const handled=useRef<CleanerPrefill|null>(null);
 useEffect(()=>{if(!prefill||!clients.length||handled.current===prefill)return;handled.current=prefill;
  if(prefill.clientId&&clients.some(c=>c.clientId===prefill.clientId))setClientId(String(prefill.clientId));
  if(prefill.campaignId)setCampaignId(prefill.campaignId);
  if(prefill.contactListId)void openContactList(prefill.contactListId).then(ok=>{if(ok&&prefill.addContacts)setAddOpen(true)});
  else if(prefill.sheetId)void openSaved(prefill.sheetId);
  else if(prefill.start&&prefill.clientId)void createSaved(prefill.clientId,prefill.campaignId||'',prefill.title||'');
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[prefill,clients]);
 useEffect(()=>{if(!clientId){setCampaigns([]);return}const c=new AbortController();
  getResearchRegister({status:'open',clientId:Number(clientId)},c.signal).then(d=>{if(!c.signal.aborted)setCampaigns(d.rows.filter(r=>r.client_id===Number(clientId)&&!r.simulation))}).catch(()=>{if(!c.signal.aborted)setCampaigns([])});
  return()=>c.abort()},[clientId]);

 const chosenCampaign=campaigns.find(c=>c.campaign_id===campaignId)||null;

 const lastContacts=useRef('');
 useEffect(()=>{
  if(!(saved||contactList)||step!=='sheet'||!sheet||!edited||sheetSave==='conflict')return;
  if(contactList&&sheet.rows.length>MAX_CONTACT_LIST_ROWS){setSheetSave('error');setError('Not saved: a contact list holds up to '+MAX_CONTACT_LIST_ROWS.toLocaleString()+' rows and this one has '+sheet.rows.length.toLocaleString()+'. Delete rows or move some to another list.');return}
  const body=contactsKey(sheet.headers,sheet.rows,excluded);
  if(body===lastContacts.current&&!(contactList&&linkSources.current.length))return;
  setSheetSave('saving');
  const t=setTimeout(async()=>{
   try{
    if(contactList){
     const links=linkSources.current.filter(id=>!contactList.sourceCompanyListIds.includes(id));
     const next=await saveContactList(contactList,{headers:sheet.headers,rows:sheet.rows,excluded:[...excluded],...(links.length?{sourceCompanyListIds:[...contactList.sourceCompanyListIds,...links]}:{})});
     linkSources.current=[];lastContacts.current=body;setContactList(next);setSheetSave('saved');setSheetSavedAt(next.updatedAt);return;
    }
    if(!saved)return;
    const cur=await getSavedSheet(saved.sheetId);
    if(lastContacts.current&&cur.contacts&&contactsKey(cur.contacts.headers,cur.contacts.rows,cur.contacts.excluded||[])!==lastContacts.current){setSheetSave('conflict');return}
    const next=await saveSheetPatch(cur,{contacts:{headers:sheet.headers,rows:sheet.rows,excluded:[...excluded],outcomes:cur.contacts?.outcomes||outcomes,creditsUsed:cur.contacts?.creditsUsed??null}},null);
    lastContacts.current=body;setSaved(next);setSheetSave('saved');setSheetSavedAt(next.updatedAt);
   }catch(e){setSheetSave((e as {status?:number}).status===409?'conflict':'error');setError(e instanceof Error?e.message:'Could not save the sheet')}
  },1500);
  return()=>clearTimeout(t);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[sheet,excluded,step,saved?.sheetId,contactList?.listId,edited]);
 const sheetSaveLabel=()=>sheetSave==='saving'?'Saving…':sheetSave==='conflict'?'Not saved: changed elsewhere':sheetSave==='error'?'Not saved':sheetSave==='saved'?'Saved'+(sheetSavedAt?' '+new Date(sheetSavedAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):''):'';

 const openSheet=async(e:FormEvent)=>{e.preventDefault();setError('');setNotice('');
  if(source==='list'){
   if(!clientId)return setError('Choose the client.');
   await createSaved(Number(clientId),campaignId,sheetName.trim());
   return;
  }
  if(!rawFile||!mapFile)return setError('Attach the RAW file and the AI Domain Mapping file.');
  const bad=acceptedCleanerFile(rawFile.name,rawFile.size)||acceptedCleanerFile(mapFile.name,mapFile.size);if(bad)return setError(bad);
  if(!clientId||!cleanSettingsOk())return setError('Choose the client, manufacturing process and an email percentage from 0 to 100.');
  if(!rawFile)return;
  try{setBusy(true);setSheet(readSheet(await rawFile.arrayBuffer(),rawFile.name));setExcluded(new Set());setEdited(false);setStep('sheet');
   localStorage.setItem('lynx-coe-cleaner-process',process.trim());localStorage.setItem('lynx-coe-cleaner-email',emailPct.trim())}
  catch(err){setError(err instanceof Error?err.message:'Could not read the RAW file.')}finally{setBusy(false)}
 };

 const createSaved=async(client:number,campaign:string,name:string)=>{setError('');setNotice('');
  try{setBusy(true);
   const r=await fetch('/api/coe-cleaner/sheets/create',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:client,name,campaignId:campaign||undefined,headers:['Company','Website']})});
   const d=await r.json().catch(()=>({})) as {ok?:boolean;error?:string;sheet?:SavedSheet};if(!r.ok||d.ok!==true)throw Error(d.error||'Could not create the sheet');
   setSaved(d.sheet!);setSource('list');setClientId(String(client));setCampaignId(campaign);setSheet(null);setJob(null);setOutcomes([]);setStep('companies');setListReload(n=>n+1);
   setNotice('Sheet "'+d.sheet!.name+'" created. Add companies, then find contacts.');
  }catch(err){setError(err instanceof Error?err.message:'Could not create the sheet')}finally{setBusy(false)}
 };
 const cleanSettingsOk=()=>!!process.trim()&&emailPct.trim()!==''&&Number(emailPct)>=0&&Number(emailPct)<=100;
 const openSaved=async(id:number)=>{setError('');setNotice('');setBusy(true);
  try{const s=await getSavedSheet(id);
   setSaved(s);setContactList(null);setSource('list');setClientId(String(s.clientId));setCampaignId(s.campaignId||'');setOutcomes(s.contacts?.outcomes||[]);setJob(null);
   if(s.status==='CONTACTS_FOUND'&&s.contacts?.rows.length){
    const contacts:Sheet={name:'RAW_DATA',headers:s.contacts.headers,rows:s.contacts.rows};
    setSheet(contacts);setRawFile(new File([sheetToXlsx(contacts)],'company-list-contacts.xlsx'));lastContacts.current=contactsKey(s.contacts.headers,s.contacts.rows,s.contacts.excluded||[]);setExcluded(new Set((s.contacts.excluded||[]).filter((i:number)=>i<contacts.rows.length)));setSheetSave('saved');setSheetSavedAt(s.updatedAt);setEdited(true);setStep('sheet');
    setNotice('Opened "'+s.name+'" at Check sheet · '+contactSourceLine(contacts,s.contacts.creditsUsed)+'.');
   }else{setSheet(null);setStep('companies')}
  }catch(err){setError(err instanceof Error?err.message:'Could not open the sheet')}finally{setBusy(false)}
 };

 const openContactList=async(id:number):Promise<boolean>=>{setError('');setNotice('');setBusy(true);linkSources.current=[];
  try{const l=await getContactList(id);
   const contacts:Sheet={name:'RAW_DATA',headers:l.headers,rows:l.rows};
   setContactList(l);setSaved(null);setSource('list');setClientId(String(l.clientId));setCampaignId(l.campaignId||'');setOutcomes([]);setJob(null);setCleanedKey(null);
   setSheet(contacts);setRawFile(new File([sheetToXlsx(contacts)],((l.name.replace(/[^A-Za-z0-9 _-]+/g,'').trim())||'contact-list')+'.xlsx'));lastContacts.current=contactsKey(l.headers,l.rows,l.excluded);setExcluded(new Set(l.excluded.filter(i=>i<l.rows.length)));setSheetSave('saved');setSheetSavedAt(l.updatedAt);setEdited(true);setStep('sheet');
   if(l.cleaned&&l.cleanedCurrent){const key=contactsKey(l.headers,l.rows,l.excluded);void api<{job:Job}>('status?job='+encodeURIComponent(l.cleaned.jobId)).then(d=>{if(['READY','SAVED'].includes(d.job.status)){setJob(d.job);setCleanedKey(key)}}).catch(()=>{})}
   setNotice('Opened contact list "'+l.name+'"'+(l.rows.length?' · '+contactSourceLine(contacts,l.creditsUsed??null):' · empty: paste or import contacts')+'.'+(l.canEdit?'':' You can view it; only its creator, COE ATL/TL or a Super Admin can change it.'));
   return true;
  }catch(err){setError(err instanceof Error?err.message:'Could not open the contact list');return false}finally{setBusy(false)}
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
   const key=contactsKey(sheet.headers,sheet.rows,excluded),ran={headers:sheet.headers,rows:sheet.rows,excluded:[...excluded]};
   const d=await api<{job:Job}>('start',{method:'POST',body:form});setJob(d.job);setStep('cleaning');
   const done=await poll(d.job.jobId);
   if(done.status==='FAILED'){setError(done.error||'Cleaning failed.');setStep('sheet');return}
   setCleanedKey(key);setStep('ready');
   const list=latestList.current;
   if(list){
    // Recorded with the exact rows it ran on; nothing is posted or imported until Submit delivery.
    try{const next=await saveContactList(list,{...ran,cleanerJobId:done.jobId});setContactList(next);lastContacts.current=key;setSheetSave('saved');setSheetSavedAt(next.updatedAt)}
    catch(e){setError('Cleaned, but the clean could not be recorded on the list: '+(e instanceof Error?e.message:'')+' Clean again before submitting.')}
   }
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

 const submitDelivery=async(deliveryId:string|null)=>{if(!job)return;
  if(!contactList){await save();return}
  setBusy(true);setError('');
  try{const list=latestList.current||contactList;const next=await submitContactList(list,deliveryId);setContactList(next);
   const d=await api<{job:Job}>('status?job='+encodeURIComponent(job.jobId));setJob(d.job);setStep('saved');
   const item:PendingClean={jobId:job.jobId,campaignId:campaignId||null,clientId:Number(clientId),createdAt:new Date().toISOString(),done:!campaignId};
   const pend=mergePending(readPending(),item);writePending(pend);setPending(pend);
   setNotice('Submitted "'+next.name+'". #new_sheet was notified and the workbook is being added to the COE database.'+(campaignId?' The campaign delivery completes as soon as the import finishes.':''));
  }catch(err){setError(err instanceof Error?err.message:'Submit failed.')}finally{setBusy(false);setConfirmSubmit(false)}
 };
 const save=async()=>{if(!job)return;setBusy(true);setError('');
  try{const d=await api<{job:Job}>('save?job='+encodeURIComponent(job.jobId),{method:'POST'});setJob(d.job);setStep('saved');
   const item:PendingClean={jobId:job.jobId,campaignId:campaignId||null,clientId:Number(clientId),createdAt:new Date().toISOString(),done:!campaignId};
   const next=mergePending(readPending(),item);writePending(next);setPending(next);
   let sheetNote='';
   if(saved){try{const cur=await getSavedSheet(saved.sheetId);setSaved(await saveSheetPatch(cur,{cleanerJobId:job.jobId},null));sheetNote=' "'+saved.name+'" is marked Cleaned.';setListReload(n=>n+1)}catch(e){sheetNote=' The sheet could not be marked Cleaned: '+(e instanceof Error?e.message:'')}}
   setNotice('Submitted. #new_sheet was notified and the workbook is being added to the COE database.'+(campaignId?' The campaign delivery completes as soon as the import finishes.':'')+sheetNote);
  }catch(err){setError(err instanceof Error?err.message:'Submit failed.')}finally{setBusy(false);setConfirmSubmit(false)}
 };
 const applyContacts=(r:{sheet:Sheet;outcomes:CompanyOutcome[];seamlessWaiting:number;creditsUsed:number|null})=>{
  setOutcomes(r.outcomes);
  if(!r.sheet.rows.length){setNotice('No contacts found yet.'+(r.seamlessWaiting?' '+r.seamlessWaiting+(r.seamlessWaiting===1?' company is':' companies are')+' waiting for Seamless.':''));return}
  lastContacts.current=saved?contactsKey(r.sheet.headers,r.sheet.rows):'';setSheetSave(saved?'saved':'');
  setSheet(r.sheet);setRawFile(new File([sheetToXlsx(r.sheet)],'company-list-contacts.xlsx'));setExcluded(new Set());setEdited(true);setStep('sheet');
  setNotice(contactSourceLine(r.sheet,r.creditsUsed)+'. Ready to check.'+(r.seamlessWaiting?' '+r.seamlessWaiting+(r.seamlessWaiting===1?' company is':' companies are')+' waiting for Seamless.':''));
 };
 const stale=!!job&&!!cleanedKey&&!!sheet&&contactsKey(sheet.headers,sheet.rows,excluded)!==cleanedKey;
 const reset=()=>{if(contactList&&onLists){onLists();return}setContactList(null);setStep('setup');setOutcomes([]);setJob(null);setSheet(null);setRawFile(null);setMapFile(null);setSaved(null);setSheetName('');setNotice('');setError('');setListReload(n=>n+1)};

 const cleanSettings=()=><>
  <label className="grid gap-1 text-xs">Manufacturing process<input className={field} list="coe-cleaner-processes" maxLength={200} value={process} onChange={e=>setProcess(e.target.value)}/><datalist id="coe-cleaner-processes">{PROCESSES.map(p=><option key={p} value={p}/>)}</datalist></label>
  <label className="grid gap-1 text-xs">Email percentage<input className={field} inputMode="numeric" placeholder="60" value={emailPct} onChange={e=>setEmailPct(e.target.value.replace(/[^0-9]/g,'').slice(0,3))}/></label>
 </>;
 if(loading)return <p role="status">Loading the Cleaner…</p>;
 if(loadError)return <p role="alert" className="ss-error">{loadError}</p>;
 if(!clients.length)return <section className={panel}><h2 className="text-lg font-semibold">Cleaner</h2><p>No clients are assigned to you as COE, so there is nothing to clean here. The Slack Cleaner follows the same rule.</p></section>;
 const s=job?.summary;
 return <section className="space-y-4" data-story-section="coe-cleaner">
  <div className={panel}><div className="ss-split"><div><h2 className="text-lg font-semibold">Cleaner</h2><p className="text-xs text-muted-foreground">Same CHUCK Cleaner as Slack: the same rules, removals and #new_sheet message. The Slack Cleaner keeps working.</p></div>{step!=='setup'&&<button className={btn} type="button" disabled={busy} onClick={reset}>{contactList&&onLists?'Back to Research lists':saved?'Back to My sheets':'Start over'}</button>}</div>
   {saved||contactList?<ol className="flex flex-wrap gap-2 text-xs" aria-label="Sheet steps">{(contactList?CONTACT_FLOW:FLOW).map(([k,l,later],i,flow)=>{const cur=flowKey(step),at=flow.findIndex(f=>f[0]===cur),done=!later&&i<at;return <li key={k} aria-current={k===cur?'step':undefined} className={'rounded-full border px-3 py-1 '+(k===cur?'border-indigo-600 bg-indigo-600 text-white':later?'border-dashed border-border text-muted-foreground':done?'border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100':'border-border')}>{done?'✓ ':(i+1)+'. '}{l}{later&&<span className="ml-1 text-[10px] font-bold uppercase">later</span>}</li>})}</ol>
   :<ol className="flex flex-wrap gap-2 text-xs" aria-label="Cleaner steps">{(['setup','sheet','cleaning','ready','saved'] as Step[]).map((k,i)=><li key={k} className={'rounded-full border border-border px-3 py-1'+(k===step||(k==='setup'&&step==='companies')?' bg-indigo-600 text-white':'')}>{i+1}. {({setup:source==='list'?'Company list':'Choose files',companies:'',sheet:'Check sheet',cleaning:'Cleaning',ready:'Review',saved:'Submit delivery'})[k]}</li>)}</ol>}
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
  <div className={(saved?.campaignId||campaignId)&&(step==='companies'||step==='sheet')?'grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]':''}>
  {(saved?.campaignId||campaignId)&&(step==='companies'||step==='sheet')&&<CampaignBriefAside campaignId={saved?.campaignId||campaignId}/>}
  <div className="min-w-0 space-y-4">
  {step==='companies'&&<CompanyListContacts key={saved?.sheetId??'new'} clientId={Number(clientId)} campaignId={campaignId} saved={saved} onSaved={s=>setSaved(s)} onReady={applyContacts}/>}
  {outcomes.length>0&&(step==='companies'||step==='sheet')&&<details open className={panel}><summary className="text-sm font-semibold">Company results ({outcomes.length})</summary><ul className="text-xs space-y-1">{outcomes.map((o,i)=><li key={i}><strong>{o.company||o.domain||'(no name)'}</strong> · {o.domain||'no website'} · <span className={/skipped|waiting|failed/i.test(o.note)?'text-rose-700':''}>{o.note}</span></li>)}</ul></details>}
  {step==='sheet'&&sheet&&job&&job.status!=='QUEUED'&&(stale?<p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100" data-stale-output>The cleaned output ({job.summary?.workbookFileName||'last clean'}) is out of date: this sheet changed after cleaning. Clean again before saving.</p>
   :<p className="text-xs">This sheet has a cleaned output that is still current. <button className={btn} type="button" onClick={()=>setStep(job.status==='SAVED'?'saved':'ready')}>View the cleaned result</button></p>)}
  {addOpen&&contactList&&sheet&&<AddContactsModal list={contactList} sheet={sheet} onClose={()=>setAddOpen(false)} onAdd={(rows,links)=>{const r=appendContacts(sheet,rows);
   if(r.added){setSheet(r.sheet);setEdited(true)}
   linkSources.current=[...new Set([...linkSources.current,...links])].filter(id=>!contactList.sourceCompanyListIds.includes(id));
   if(!r.added&&linkSources.current.length)setSheet({...sheet});
   setNotice(r.added+' contacts added to "'+contactList.name+'"'+(r.alreadyPresent?', '+r.alreadyPresent+' already there':'')+'.');
   return {added:r.added,alreadyPresent:r.alreadyPresent}}}/>}
  {step==='sheet'&&sheet&&contactList&&contactList.canEdit&&!contactList.archived&&<div className="flex flex-wrap items-center gap-2"><button className="ss-primary" type="button" data-add-contacts-open onClick={()=>setAddOpen(true)}>+ Add contacts</button><span className="text-xs text-muted-foreground">From a company list, an earlier contact list, new companies or a file.</span></div>}
  {step==='sheet'&&sheet&&<NextAction text={<>{contactSourceLine(sheet,contactList?contactList.creditsUsed??null:saved?.contacts?.creditsUsed??null)}. Check and edit the combined sheet, then clean it.</>}>
   <button className="ss-primary" type="button" disabled={busy||!sheet.rows.length||sheet.rows.length===excluded.size||sheetSave==='saving'} onClick={()=>void runClean()}><Upload size={14}/>{busy?'Uploading…':'Clean with CHUCK →'}</button>
  </NextAction>}
  {step==='sheet'&&sheet&&(source==='list'||contactList)&&<div className={panel+' grid gap-3 sm:grid-cols-3'}>{cleanSettings()}<label className="grid gap-1 text-xs">AI Domain Mapping file<input className={field} type="file" accept={ACCEPTED_CLEANER_FILES} onChange={e=>setMapFile(e.target.files?.[0]||null)}/></label></div>}
  {step==='sheet'&&sheet&&<div className={panel}>
   {contactList&&<p className="text-xs text-muted-foreground" data-contact-list={contactList.listId}>Prospect contact list "{contactList.name}" · {contactList.clientName} #{contactList.clientId}{contactList.campaignId?' · '+contactList.campaignId:''}. Edits save to this list; Clean always runs on the edited list.{contactList.sourceCompanyListIds.length?' Made from company list'+(contactList.sourceCompanyListIds.length>1?'s ':' ')+contactList.sourceCompanyListIds.map(id=>'#'+id).join(', ')+'.':''}</p>}
   {saved&&<p className="text-xs text-muted-foreground">One combined sheet: contacts from our data and from Seamless together. Edits save to "{saved.name}" so you can come back; Clean always runs on this edited sheet.</p>}
   <CoeSheetEditor lookup={clientId?{clientId:Number(clientId),listId:contactList?.listId}:undefined} credits={contactList?contactList.creditsUsed??null:saved?.contacts?.creditsUsed??null} state={{sheet,excluded}} onChange={n=>{setSheet(n.sheet);setExcluded(n.excluded);setEdited(true)}} fileLabel={(contactList?contactList.name:saved?saved.name:rawFile?.name)||'sheet'} status={saved||contactList?sheetSaveLabel():null}/>
   {sheetSave==='conflict'&&<p role="alert" className="ss-error">Someone else changed this {contactList?'contact list':'sheet'}. <button className={btn} type="button" onClick={()=>contactList?void openContactList(contactList.listId):saved&&void openSaved(saved.sheetId)}>Reload it</button></p>}
   <p className="text-xs text-muted-foreground">These are quick checks only. CHUCK's Cleaner still applies every removal rule.</p>
   {contactList&&<ListHistory list={contactList} busy={busy||sheetSave==='saving'} onRestored={l=>void openContactList(l.listId).then(()=>setNotice('Restored an earlier version of "'+l.name+'". The rows it replaced are kept as a version.'))}/>}
   {saved&&<div className="flex flex-wrap gap-2"><button className={btn} type="button" disabled={busy} onClick={()=>setStep('companies')}>Back to the company list</button></div>}
   {!saved&&!contactList&&<div className="flex flex-wrap gap-2"><button className="ss-primary" type="button" disabled={busy||!sheet.rows.length||sheet.rows.length===excluded.size} onClick={()=>void runClean()}><Upload size={14}/>{busy?'Uploading…':'Clean with CHUCK'}</button></div>}
  </div>}
  </div></div>
  {step==='cleaning'&&<div className={panel}><p role="status"><RefreshCw size={14} className="inline animate-spin"/> Cleaning with CHUCK… this usually takes under a minute.</p></div>}
  {step==='ready'&&s&&job&&<NextAction text={<>Cleaned: {s.callRows} CALL_DATA and {s.emailRows} EMAIL_DATA rows{job.rowAccounting?.droppedRows?' · '+job.rowAccounting.droppedRows+' dropped (reasons below)':''}. Review, download if you like, then submit.</>}><button className="ss-primary" type="button" data-submit-open disabled={busy||stale} onClick={()=>setConfirmSubmit(true)}>Submit delivery…</button></NextAction>}
  {confirmSubmit&&s&&job&&<SubmitDeliveryDialog name={contactList?.name||saved?.name||rawFile?.name||'this sheet'} campaignId={campaignId} callRows={s.callRows} emailRows={s.emailRows} workbookFileName={s.workbookFileName} csvFileName={s.csvFileName} busy={busy} onCancel={()=>setConfirmSubmit(false)} onConfirm={d=>void submitDelivery(d)}/>}
  {(step==='ready'||step==='saved')&&stale&&<p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100" data-stale-output>Out of date: the sheet changed after this clean. Go back to the combined sheet and clean again; this output can't be submitted as current.</p>}
  {step==='saved'&&s&&job&&<NextAction text={<>Submitted. #new_sheet has it{campaignId?' and the campaign delivery completes once the import finishes':''}. Hand-off to SDRs <span className="ml-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold uppercase text-violet-800">coming later</span></>}><a className="ss-primary" href={'/api/coe-cleaner/file?job='+encodeURIComponent(job.jobId)+'&kind=xlsx'}><Download size={14}/>Download final sheet</a></NextAction>}
  {(step==='ready'||step==='saved')&&s&&job&&<div className={panel}>
   <h3 className="font-semibold">{s.client} · {s.campaign} · {s.tag}</h3>
   <div className="grid gap-2 sm:grid-cols-3 text-xs">{([['CALL_DATA',s.callRows],['EMAIL_DATA',s.emailRows],['Unmapped rows kept',s.unmappedRowsPreserved],['QBOs removed',s.qboRemoved],['Wrong numbers removed',s.wrongNumbersRemoved],['Undelivered emails removed',s.undeliveredEmailsRemoved]] as const).map(([k,v])=><div key={k} className="rounded-xl border border-border p-2"><div className="text-muted-foreground">{k}</div><strong>{v}</strong></div>)}</div>
   {job.rowAccounting&&<div className="rounded-xl border border-border p-3 text-xs space-y-1" data-row-accounting>
    <p><strong>{job.rowAccounting.inputRows} rows in</strong> · {job.rowAccounting.keptRows} kept ({job.rowAccounting.callRows} CALL_DATA, {job.rowAccounting.emailRows} EMAIL_DATA; a contact can be in both) · <strong>{job.rowAccounting.droppedRows} dropped by the Cleaner's rules</strong>{job.rowAccounting.removedAfter.qbo+job.rowAccounting.removedAfter.wrongNumbers+job.rowAccounting.removedAfter.undeliveredEmails>0?' · then removed: '+[job.rowAccounting.removedAfter.qbo?job.rowAccounting.removedAfter.qbo+' QBO':'',job.rowAccounting.removedAfter.wrongNumbers?job.rowAccounting.removedAfter.wrongNumbers+' wrong number':'',job.rowAccounting.removedAfter.undeliveredEmails?job.rowAccounting.removedAfter.undeliveredEmails+' undelivered email':''].filter(Boolean).join(', '):''}</p>
    {job.rowAccounting.dropped.length>0&&<ul className="list-disc pl-5">{job.rowAccounting.dropped.map(d=><li key={d.reason}>{d.count} · {d.reason}</li>)}</ul>}
    {job.rowAccounting.emailNotUsed.some(e=>e.reason==='email has no Seamless score')&&<p className="text-muted-foreground">EMAIL_DATA only takes emails with a Seamless score at or above the email percentage. Contacts from our data (COE Master) have no Seamless score, so they can only go to CALL_DATA, which needs a usable Contact Phone 1.</p>}
   </div>}
   {sheet&&<p className="text-xs"><button className={btn} type="button" onClick={()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([sheetToXlsx(sheet,excluded)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));a.download=((contactList?.name||saved?.name||'combined-sheet').replace(/[^A-Za-z0-9 _-]+/g,'').trim()||'combined-sheet')+' - combined.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}}><Download size={14}/>Combined sheet (ours + Seamless, before cleaning)</button></p>}
   {s.warnings.length>0&&<ul className="list-disc pl-5 text-xs text-amber-700">{s.warnings.map(w=><li key={w}>{w}</li>)}</ul>}
   <div className="flex flex-wrap gap-2"><a className={btn} href={'/api/coe-cleaner/file?job='+encodeURIComponent(job.jobId)+'&kind=xlsx'}><Download size={14}/>{s.workbookFileName}</a><a className={btn} href={'/api/coe-cleaner/file?job='+encodeURIComponent(job.jobId)+'&kind=csv'}><Download size={14}/>{s.csvFileName}</a></div>
   {step==='ready'&&<><p className="text-xs text-muted-foreground">Downloading never submits{contactList?', and the list is already saved as a draft':''}. Submit delivery posts the result to #new_sheet, adds it to the COE database{campaignId?' and completes the campaign delivery':''}, the same as "Send Notification to Team" in Slack.</p><div className="flex flex-wrap gap-2"><button className={btn} type="button" disabled={busy} onClick={()=>setStep('sheet')}>Back to the combined sheet</button></div></>}
   {step==='saved'&&<p className="text-xs">Submitted{job.import?.status==='COMPLETED'?' · in the COE database as workbook #'+(job.import.canonicalWorkbookId??'—'):' · adding to the COE database…'}</p>}
  </div>}
  {pending.some(p=>p.campaignId&&(!p.done||p.error))&&<div className={panel}><h3 className="font-semibold text-sm">Campaign updates</h3><ul className="text-xs space-y-1">{pending.filter(p=>p.campaignId&&(!p.done||p.error)).map(p=><li key={p.jobId}>{p.campaignId}: {p.error?<span className="text-rose-700">{p.error} <button className={btn} type="button" onClick={()=>{const next=mergePending(readPending(),{...p,error:''});writePending(next);setPending(next)}}>Retry</button></span>:'waiting for the COE database import…'}</li>)}</ul></div>}
 </section>;
}
