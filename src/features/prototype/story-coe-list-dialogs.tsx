import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {getCampaignSchedule} from '../operations/campaign-client';
import {CONTACT_LIST_STATUS_LABEL,CONTACT_RAW_HEADERS,NEW_COMPANY_HEADERS,SHEET_STATUS_LABEL,channelRows,companyIdLine,companyListName,companySheetXlsx,linkedContactLists,savedRows,sheetToCsv,sheetsToXlsx,type Cell,type ContactList,type ContactListSummary,type ListDraft,type SavedSheet,type Sheet,type SheetSummary} from '../operations/coe-cleaner-model';
import {appendContacts,detectMapping,mappedRows,REASON_LABEL,type Breakdown,type Checked} from '../operations/coe-add-contacts-model';
import {createContactList,getContactList,listContactLists,restoreRevision,saveContactList} from './story-coe-contact-lists';
import {createSheet,isContacts,listSheets,setArchived,type ClientOption,type ListKind,type ListRef,type OpenList,type StoredList} from './story-coe-lists';
import {campaignOptions,useCampaigns} from './story-coe-library';
import {review} from './story-coe-add-contacts';
import {ListHistory} from './story-coe-list-history';
import {shortDate} from './story-coe-brief';
import {Dialog,dayTime,fileName,saveFile} from './story-coe-ui';

const fmt=(n:number)=>n.toLocaleString('en-IN');
const message=(e:unknown,fallback:string)=>e instanceof Error?e.message:fallback;
const CSV='text/csv';
/** Rows of this list that are not excluded, ticked ones only when some are ticked. */
const chosenRows=(d:ListDraft,picked:readonly number[]|null):Cell[][]=>{const only=picked?new Set(picked):null;return d.sheet.rows.filter((r,i)=>!d.excluded.has(i)&&(!only||only.has(i))&&r.some(v=>String(v??'').trim()))};
/** Rows with the Cleaner's removal rules applied, in this list's own columns. */
type Check={rows:Cell[][];raw:Cell[][];checked:Checked[];totals:Breakdown};
function useCheck(clientId:number,headers:readonly string[],rows:Cell[][],destination:Sheet){
 const [result,setResult]=useState<Check|null>(null),[progress,setProgress]=useState('Checking…'),[error,setError]=useState('');
 useEffect(()=>{let live=true;const raw=mappedRows({name:'RAW_DATA',headers:[...headers],rows},detectMapping(headers),'Manual Entry');
  review(clientId,raw,destination,p=>{if(live)setProgress(p)}).then(r=>{if(live)setResult({rows,raw,checked:r.checked,totals:r.totals})}).catch(e=>{if(live)setError(message(e,'The check failed'))});
  return()=>{live=false}},[]);// eslint-disable-line react-hooks/exhaustive-deps
 return {result,progress,error};
}
const CampaignSelect=({campaigns,value,onChange,none='No campaign'}:{campaigns:readonly {id:string;title:string}[];value:string;onChange:(id:string)=>void;none?:string})=><select value={value} onChange={e=>onChange(e.target.value)}><option value="">{none}</option>{campaigns.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select>;
export type CampaignOption={id:string;title:string};

export function NewListDialog({kind:first,clients,clientId:startClient,campaignId:startCampaign,onCreated,onClose}:{kind:ListKind;clients:readonly ClientOption[];clientId:number|null;campaignId:string;onCreated:(ref:ListRef,clientId:number,campaignId:string)=>void;onClose:()=>void}){
 const [kind,setKind]=useState(first),[clientId,setClientId]=useState(startClient),[campaignId,setCampaignId]=useState(startCampaign),[name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const found=useCampaigns(clientId),campaigns=campaignOptions(found||[],[]),client=clients.find(c=>c.clientId===clientId),campaign=campaigns.find(c=>c.id===campaignId),auto=client?companyListName(client.name,campaign?.title||''):'';
 const make=async()=>{if(!client)return;setBusy(true);setError('');
  try{
   const id=kind==='companies'?(await createSheet({clientId:client.clientId,name:name.trim()||auto,campaignId:campaignId||undefined,headers:[...NEW_COMPANY_HEADERS]})).sheetId
    :(await createContactList({clientId:client.clientId,name:name.trim()||undefined,campaignId:campaignId||undefined,campaignTitle:campaign?.title,headers:[...CONTACT_RAW_HEADERS],rows:[]})).listId;
   onCreated({kind,id},client.clientId,campaignId);
  }catch(e){setError(message(e,'Could not create the list'));setBusy(false)}};
 return <Dialog label="New list" title="New list" busy={busy} onClose={onClose}><form onSubmit={e=>{e.preventDefault();void make()}}>
  {error&&<p role="alert" className="cx-alert">{error}</p>}
  <div className="cx-form">
   <label>List type<select data-autofocus="" value={kind} onChange={e=>setKind(e.target.value as ListKind)}><option value="companies">Company list</option><option value="contacts">Prospect contact list</option></select></label>
   <label>Client<select value={clientId??''} onChange={e=>{setClientId(Number(e.target.value)||null);setCampaignId('')}}><option value="">Choose a client</option>{clients.map(c=><option key={c.clientId} value={c.clientId}>{c.name}</option>)}</select></label>
   <label>Campaign<CampaignSelect campaigns={campaigns} value={campaigns.some(c=>c.id===campaignId)?campaignId:''} onChange={setCampaignId} none={clientId&&!found?'Loading campaigns…':'No campaign'}/></label>
   <label>Name<input maxLength={120} value={name} placeholder={kind==='companies'?auto:'Named automatically from the client, month, week and campaign'} onChange={e=>setName(e.target.value)}/></label>
  </div>
  <div className="cx-actions"><button type="button" className="cx-btn" onClick={onClose}>Cancel</button><button type="submit" className="cx-btn primary" disabled={busy||!client||!found}>{busy?'Creating…':'Create list'}</button></div>
 </form></Dialog>;
}

type ListsData={sheets:readonly SheetSummary[];contacts:readonly ContactListSummary[]};
/** Manage lists: the open list's actions, then every list of the client, archived ones included. */
export function ManageListsDialog({open,kind,client,data,campaigns,onOpen,onChanged,onHistory,onHelp,onClosedList,onClose}:{open:OpenList<StoredList>|null;kind:ListKind;client:ClientOption|null;data:ListsData;campaigns:readonly CampaignOption[];onOpen:(ref:ListRef)=>void;onChanged:()=>void;onHistory:()=>void;onHelp:()=>void;onClosedList:()=>void;onClose:()=>void}){
 const [tab,setTab]=useState(kind),[name,setName]=useState<string|null>(null),[archived,setArchivedLists]=useState<ListsData|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 const mine=<T extends {clientId:number}>(l:readonly T[])=>client?l.filter(x=>x.clientId===client.clientId):[...l];
 const loadArchived=()=>{void Promise.all([listSheets(true),listContactLists({...(client?{clientId:client.clientId}:{}),archived:true}).catch(()=>[])]).then(([s,c])=>setArchivedLists({sheets:mine(s).filter(x=>x.status==='archived'),contacts:mine(c).filter(x=>x.status==='archived')})).catch(e=>setError(message(e,'Archived lists unavailable')))};
 useEffect(loadArchived,[client?.clientId]);// eslint-disable-line react-hooks/exhaustive-deps
 const act=async(fn:()=>Promise<string>)=>{setBusy(true);setError('');setNote('');try{setNote(await fn());onChanged();loadArchived()}catch(e){setError(message(e,'Could not change the list'))}finally{setBusy(false)}};
 const record=open?.record,canEdit=!!record&&record.canEdit&&!record.archived,ref:ListRef|null=record?(isContacts(record)?{kind:'contacts',id:record.listId}:{kind:'companies',id:record.sheetId}):null;
 const campaign=(id:string|null)=>id?campaigns.find(c=>c.id===id)?.title||id:'—';
 const rename=()=>void act(async()=>{open!.change({name:name!.trim()});if(!await open!.flush())throw Error('The new name was not saved. '+open!.status.error);setName(null);return 'Renamed.'});
 const duplicate=()=>void act(async()=>{const d=open!.current(),s=savedRows(d.sheet,d.excluded),title=(d.name+' copy').slice(0,120);
  if(isContacts(record!)){const l=await createContactList({clientId:record.clientId,name:title,campaignId:record.campaignId||undefined,headers:d.sheet.headers,rows:s.rows,excluded:s.excluded,sourceCompanyListIds:d.links});onOpen({kind:'contacts',id:l.listId});return 'Duplicated as "'+l.name+'".'}
  const l=await createSheet({clientId:record!.clientId,name:title,campaignId:record!.campaignId||undefined,headers:d.sheet.headers,companies:s.rows.map(r=>r.map(v=>String(v??'')))});onOpen({kind:'companies',id:l.sheetId});return 'Duplicated as "'+l.name+'".'});
 const archive=(r:ListRef,on:boolean,title:string)=>void act(async()=>{if(ref&&r.kind===ref.kind&&r.id===ref.id){if(!await open!.flush())throw Error('The latest edits are not saved yet.');onClosedList()}await setArchived(r,on);return '"'+title+'" '+(on?'archived. Restore it from the list below.':'restored.')});
 const linked=useMemo(()=>linkedContactLists(data.contacts),[data.contacts]),sheetName=useMemo(()=>new Map(data.sheets.map(s=>[s.sheetId,s.name])),[data.sheets]);
 const rows=tab==='companies'?mine(data.sheets):mine(data.contacts),old=(tab==='companies'?archived?.sheets:archived?.contacts)||[];
 const exportRegister=()=>saveFile(tab==='companies'?'coe-company-lists.csv':'coe-prospect-contact-lists.csv',[sheetToCsv(tab==='companies'
  ?{name:'',headers:['Company list | Company IDs','List ID','Client','Campaign','Companies','Status','Contact lists','Prospected by','Last edited (UTC)'],rows:mine(data.sheets).map(s=>[companyIdLine(s.name,s.companyIds),s.sheetId,s.clientName+' #'+s.clientId,s.campaignId||'',s.companyCount,SHEET_STATUS_LABEL[s.status],(linked.get(s.sheetId)||[]).map(l=>l.name).join('; '),s.prospectedBy,s.updatedAt])}
  :{name:'',headers:['Contact list','List ID','Client','Campaign','Contacts','Companies','Status','Company lists','Prospected by','Last edited (UTC)'],rows:mine(data.contacts).map(l=>[l.name,l.listId,l.clientName+' #'+l.clientId,l.campaignId||'',l.contactCount,l.companyCount,CONTACT_LIST_STATUS_LABEL[l.status],l.sourceCompanyListIds.map(id=>sheetName.get(id)||'#'+id).join('; '),l.prospectedBy,l.updatedAt])})],CSV);
 return <Dialog label="Manage lists" title="Manage lists" subtitle={record?record.name:client?client.name:'All my clients'} wide busy={busy} onClose={onClose} mark={{'data-manage-lists':''}}>
  {error&&<p role="alert" className="cx-alert">{error}</p>}{note&&<p role="status" className="cx-info">{note}</p>}
  {record&&<><div className="flex flex-wrap gap-2"><button type="button" className="cx-btn" disabled={!canEdit} aria-expanded={name!==null} onClick={()=>setName(name===null?record.name:null)}>Rename</button><button type="button" className="cx-btn" onClick={duplicate}>Duplicate</button><button type="button" className="cx-btn" disabled={!canEdit} onClick={()=>archive(ref!,true,record.name)}>Archive</button><button type="button" className="cx-btn" onClick={onHistory}>Saved versions</button><button type="button" className="cx-btn" onClick={onHelp}>Help</button></div>
   {name!==null&&<form className="cx-form" style={{marginTop:10}} onSubmit={e=>{e.preventDefault();rename()}}><label>New name<input autoFocus maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label><div><button type="submit" className="cx-btn primary" disabled={!name.trim()||name.trim()===record.name}>Save name</button></div></form>}
   <details style={{marginTop:10}}><summary className="cx-note" style={{cursor:'pointer'}}>List details</summary><div className="cx-aside" data-list-details>{isContacts(record)?<>List #{record.listId} · version {record.version}. {record.companyCount} companies{record.companyIds.length?' · company IDs '+record.companyIds.join(', '):''}.</>:<>List #{record.sheetId} · version {record.version}. {companyIdLine(record.name,record.companyIds)}</>} Created by {record.createdBy.name||'—'}, {dayTime(record.createdAt)}.</div></details></>}
  <div className="flex flex-wrap items-center gap-2" style={{marginTop:16}}><div className="cx-seg" role="group" aria-label="List type"><button type="button" aria-pressed={tab==='companies'} onClick={()=>setTab('companies')}>Company lists</button><button type="button" aria-pressed={tab==='contacts'} onClick={()=>setTab('contacts')}>Prospect contacts</button></div><button type="button" className="cx-btn" style={{marginLeft:'auto'}} disabled={!rows.length} onClick={exportRegister}>↓ Export this register</button></div>
  <div className="cx-tablebox"><table className="cx-table" aria-label={tab==='companies'?'Company lists':'Prospect contact lists'}><thead><tr>{['List',...(client?[]:['Client']),'Campaign',tab==='companies'?'Companies':'Contacts','Status',tab==='companies'?'Contact lists':'Company lists','By','Last edited',''].map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>
   {tab==='companies'?mine(data.sheets).map(s=>{const made=linked.get(s.sheetId)||[];return <tr key={s.sheetId}><td><strong>{s.name}</strong></td>{!client&&<td>{s.clientName}</td>}<td>{campaign(s.campaignId)}</td><td>{fmt(s.companyCount)}</td><td>{SHEET_STATUS_LABEL[s.status]}</td><td>{made.length||'None'}</td><td>{s.prospectedBy||'—'}</td><td>{dayTime(s.updatedAt)}</td><td><span className="flex gap-1"><button type="button" className="cx-btn" onClick={()=>onOpen({kind:'companies',id:s.sheetId})}>Open</button><button type="button" className="cx-btn" aria-label={'Archive '+s.name} onClick={()=>archive({kind:'companies',id:s.sheetId},true,s.name)}>Archive</button></span></td></tr>})
   :mine(data.contacts).map(l=><tr key={l.listId}><td><strong>{l.name}</strong></td>{!client&&<td>{l.clientName}</td>}<td>{campaign(l.campaignId)}</td><td>{fmt(l.contactCount)}</td><td>{CONTACT_LIST_STATUS_LABEL[l.status]}{l.cleanedWorkbookId?' · #'+l.cleanedWorkbookId:''}</td><td>{l.sourceCompanyListIds.map(id=>sheetName.get(id)||'Archived list').join(', ')||'None'}</td><td>{l.prospectedBy||'—'}</td><td>{dayTime(l.updatedAt)}</td><td><span className="flex gap-1"><button type="button" className="cx-btn" onClick={()=>onOpen({kind:'contacts',id:l.listId})}>Open</button><button type="button" className="cx-btn" aria-label={'Archive '+l.name} onClick={()=>archive({kind:'contacts',id:l.listId},true,l.name)}>Archive</button></span></td></tr>)}
   {!rows.length&&<tr><td colSpan={9}>No lists yet.</td></tr>}</tbody></table></div>
  <div className="cx-aside"><strong>Archived lists{client?' for '+client.name:''}</strong>{archived===null?<p role="status">Loading…</p>:!old.length?<p>No archived lists.</p>:old.map(l=>{const r:ListRef='sheetId' in l?{kind:'companies',id:l.sheetId}:{kind:'contacts',id:l.listId};return <p key={r.id} style={{marginTop:6}}>{l.name} <button type="button" className="cx-link" aria-label={'Restore '+l.name} onClick={()=>archive(r,false,l.name)}>Restore</button></p>})}</div>
  <p className="cx-note">Archiving hides a list. Nothing is deleted, and saved company and contact records are never touched.</p>
 </Dialog>;
}

export function ExportDialog({open,picked,onClose}:{open:OpenList<StoredList>;picked:readonly number[]|null;onClose:()=>void}){
 const {record,draft}=open,contacts=isContacts(record),[csv,setCsv]=useState<'call'|'email'|'all'>('call'),[ids,setIds]=useState(true),[only,setOnly]=useState(false);
 const name=fileName(draft.name),rows=chosenRows(draft,only?picked:null),sheet:Sheet={...draft.sheet,rows},call=channelRows(sheet,new Set(),'call'),mail=channelRows(sheet,new Set(),'email');
 const xlsx=(suffix:string,sheets:Sheet[])=>saveFile(name+suffix+'.xlsx',[sheetsToXlsx(sheets) as BlobPart]);
 const companies=()=>{if(!ids||only){xlsx('',[{...sheet,name:'COMPANIES'}]);return}saveFile(name+'.xlsx',[companySheetXlsx(record as SavedSheet) as BlobPart])};
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 const withSave=async(fn:()=>void)=>{setSaving(true);setError('');if(await open.flush())fn();else setError('The latest edits are not saved, so the file was not made. '+open.status.error);setSaving(false)};
 return <Dialog label="Export list" title="Export" subtitle={draft.name} onClose={onClose} mark={{'data-export':''}}>
  {error&&<p role="alert" className="cx-alert">{error}</p>}
  <p>{contacts?'This is the list as saved, before cleaning. All saved rows are considered, including QBOs; rows you excluded are left out.':'All saved rows of this list, with every column.'} Search and filters do not limit downloads. Exporting never cleans, submits or notifies anyone.</p>
  {picked&&<label className="flex items-center gap-2" style={{marginTop:10}}><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>Only the {fmt(picked.length)} ticked rows</label>}
  {contacts?<>
   <div className="cx-stats"><div className="cx-stat"><small>Call Data (has a phone)</small><strong>{fmt(call.rows.length)}</strong></div><div className="cx-stat"><small>Email Data (has a valid email)</small><strong>{fmt(mail.rows.length)}</strong></div><div className="cx-stat"><small>All rows</small><strong>{fmt(rows.length)}</strong></div></div>
   <div className="cx-form"><label>CSV of<select value={csv} onChange={e=>setCsv(e.target.value as 'call')}><option value="call">Call Data</option><option value="email">Email Data</option><option value="all">The whole list</option></select></label></div>
   <div className="cx-actions"><button type="button" className="cx-btn" disabled={saving||!rows.length} onClick={()=>void withSave(()=>saveFile(name+(csv==='call'?' - Call Data':csv==='email'?' - Email Data':'')+'.csv',[sheetToCsv(csv==='call'?call:csv==='email'?mail:sheet)],CSV))}>↓ CSV</button><button type="button" className="cx-btn" disabled={saving||!rows.length} onClick={()=>void withSave(()=>xlsx(' - combined',[{...sheet,name:'RAW_DATA'}]))}>↓ XLSX · Whole list</button><button type="button" className="cx-btn primary" disabled={saving||!rows.length} onClick={()=>void withSave(()=>xlsx('',[{...call,name:'Call Data'},{...mail,name:'Email Data'}]))}>↓ XLSX · Both tabs</button></div>
  </>:<>
   <label className="flex items-center gap-2" style={{marginTop:10}}><input type="checkbox" checked={ids&&!only} disabled={only} onChange={e=>setIds(e.target.checked)}/>Include the company IDs</label>
   <div className="cx-actions"><button type="button" className="cx-btn" disabled={saving||!rows.length} onClick={()=>void withSave(()=>saveFile(name+'.csv',[sheetToCsv(sheet)],CSV))}>↓ CSV</button><button type="button" className="cx-btn primary" disabled={saving||!rows.length} onClick={()=>void withSave(companies)}>↓ XLSX</button></div>
  </>}
 </Dialog>;
}

const Exclusions=({check}:{check:Check})=>{const out=check.checked.flatMap((c,i)=>c.eligible?[]:[i]),at=(n:string)=>CONTACT_RAW_HEADERS.indexOf(n);
 return !out.length?null:<details><summary style={{cursor:'pointer',fontWeight:650}}>Show the {fmt(out.length)} left out</summary><div className="cx-tablebox"><table className="cx-table" aria-label="Contacts left out"><thead><tr><th>Company</th><th>Contact</th><th>Email</th><th>Why</th></tr></thead><tbody>{out.slice(0,300).map(i=>{const r=check.raw[i];return <tr key={i}><td>{String(r[at('Company Name')])}</td><td>{String(r[at('First Name')])} {String(r[at('Last Name')])}</td><td>{String(r[at('Email 1')])}</td><td>{check.checked[i].reasons.map(x=>REASON_LABEL[x]).join(' · ')}</td></tr>})}</tbody></table></div></details>};

/** Reuse: the eligible contacts of a list, for a new list or a file. The original never changes. */
export function ReuseDialog({open,campaigns,onCreated,onClose}:{open:OpenList<ContactList>;campaigns:readonly CampaignOption[];onCreated:(ref:ListRef,campaignId:string,message:string)=>void;onClose:()=>void}){
 const {record}=open,[source]=useState(()=>chosenRows(open.draft,null)),{result,progress,error}=useCheck(record.clientId,open.draft.sheet.headers,source,{name:'',headers:[...CONTACT_RAW_HEADERS],rows:[]});
 const [campaignId,setCampaignId]=useState(record.campaignId||''),[name,setName]=useState(''),[busy,setBusy]=useState(false),[failed,setFailed]=useState('');
 const headers=open.draft.sheet.headers,eligible=result?result.rows.filter((_,i)=>result.checked[i].eligible):[],t=result?.totals,file=fileName(record.name)+' - reuse';
 const make=async()=>{setBusy(true);setFailed('');try{const l=await createContactList({clientId:record.clientId,name:name.trim()||undefined,campaignId:campaignId||undefined,campaignTitle:campaigns.find(c=>c.id===campaignId)?.title,headers,rows:eligible,sourceCompanyListIds:record.sourceCompanyListIds});onCreated({kind:'contacts',id:l.listId},campaignId,'"'+l.name+'" was made with '+fmt(eligible.length)+' eligible contacts from "'+record.name+'", which is unchanged.')}catch(e){setFailed(message(e,'Could not create the list'));setBusy(false)}};
 return <Dialog label="Reuse prospect list" title="Reuse prospect list" subtitle={record.name} busy={busy} onClose={onClose} mark={{'data-reuse':''}}>
  {(error||failed)&&<p role="alert" className="cx-alert">{error||failed}</p>}
  {!result?!error&&<p role="status" className="cx-aside">{progress}</p>:<>
   <p className="cx-aside" data-reuse-line><strong>{fmt(t!.original)} saved − {fmt(t!.qbo+t!.dnp)} QBO / DNP exclusions{t!.repeat+t!.unreachable?' − '+fmt(t!.repeat+t!.unreachable)+' repeated or unreachable':''} = {fmt(t!.eligible)} eligible</strong></p>
   <p>The original list and its file name stay exactly as they are. QBO, wrong number and bounce use the Cleaner's own rules.</p>
   <Exclusions check={result}/>
   <div className="cx-form" style={{marginTop:12}}><label>New list for campaign<CampaignSelect campaigns={campaigns} value={campaignId} onChange={setCampaignId}/></label><label>Name<input maxLength={120} value={name} placeholder="Named automatically from the client, month, week and campaign" onChange={e=>setName(e.target.value)}/></label></div>
   <div className="cx-actions"><button type="button" className="cx-btn" disabled={!eligible.length} onClick={()=>saveFile(file+'.csv',[sheetToCsv({name:'',headers,rows:eligible})],CSV)}>↓ Eligible CSV</button><button type="button" className="cx-btn" disabled={!eligible.length} onClick={()=>saveFile(file+'.xlsx',[sheetsToXlsx([{name:'RAW_DATA',headers,rows:eligible}]) as BlobPart])}>↓ Eligible XLSX</button><button type="button" className="cx-btn primary" disabled={busy||!eligible.length} onClick={()=>void make()}>{busy?'Creating…':'Create list with '+fmt(eligible.length)+' contacts →'}</button></div>
  </>}
 </Dialog>;
}

type Week={id:string;label:string;done:boolean};
/** Task draft: point this list, or its ticked contacts, at a delivery. Nothing is submitted. */
export function TaskDraftDialog({open,picked,lists,campaigns,onDone,onClose}:{open:OpenList<ContactList>;picked:readonly number[]|null;lists:readonly ContactListSummary[];campaigns:readonly CampaignOption[];onDone:(message:string,ref?:ListRef)=>void;onClose:()=>void}){
 const {record}=open,[rows]=useState(()=>chosenRows(open.draft,picked)),{result,progress,error}=useCheck(record.clientId,open.draft.sheet.headers,rows,{name:'',headers:[...CONTACT_RAW_HEADERS],rows:[]});
 const [campaignId,setCampaignId]=useState(record.campaignId||campaigns[0]?.id||''),[weeks,setWeeks]=useState<Week[]|null>(null),[week,setWeek]=useState(record.deliveryId||''),[busy,setBusy]=useState(false),[failed,setFailed]=useState('');
 useEffect(()=>{setWeeks(null);if(!campaignId){setWeeks([]);return}const c=new AbortController();
  getCampaignSchedule(campaignId,c.signal).then(s=>s.cycles.filter(x=>x.cycle.state==='ACTIVE').flatMap(x=>x.cycle.deliveries.filter(d=>d.status!=='CANCELLED').map(d=>({id:d.id,label:'Week '+d.week+(x.cycle.cycleNumber>1?' · cycle '+x.cycle.cycleNumber:'')+' · due '+shortDate(d.forecastDue?.date||d.originalDue?.date)+(d.status==='COMPLETED'?' · submitted':''),done:d.status==='COMPLETED'})))).catch(()=>[] as Week[])
   .then(w=>{if(c.signal.aborted)return;setWeeks(w);setWeek(v=>w.some(x=>x.id===v)?v:w.find(x=>!x.done)?.id||w[0]?.id||'')});
  return()=>c.abort()},[campaignId]);
 const usable=result?result.checked.flatMap((c,i)=>c.eligible&&String(result.raw[i][CONTACT_RAW_HEADERS.indexOf('Email 1')]).includes('@')&&!c.reasons.includes('bounced')?[i]:[]):[];
 const existing=lists.find(l=>l.listId!==record.listId&&l.campaignId===campaignId&&(week?l.deliveryId===week:!l.deliveryId)&&l.status==='draft'),whole=!picked;
 const target=weeks?.find(w=>w.id===week)?.label||'the prospect list task',plan=existing?'adds '+fmt(usable.length)+' contacts to "'+existing.name+'", the draft already open for '+target:whole?'makes this list the draft for '+target:'makes a new draft list for '+target+' with '+fmt(usable.length)+' contacts';
 const go=async()=>{if(!result)return;setBusy(true);setFailed('');
  try{
   const raw=usable.map(i=>result.raw[i]);
   if(existing){const full=await getContactList(existing.listId),r=appendContacts({name:'RAW_DATA',headers:full.headers,rows:full.rows},raw);
    if(r.added)await saveContactList(full,{headers:r.sheet.headers,rows:r.sheet.rows,excluded:full.excluded,sourceCompanyListIds:[...new Set([...full.sourceCompanyListIds,...record.sourceCompanyListIds])]});
    onDone(fmt(r.added)+' contacts added to "'+existing.name+'"'+(r.alreadyPresent?', '+fmt(r.alreadyPresent)+' were already there':'')+'. Nothing is submitted.',{kind:'contacts',id:existing.listId});return}
   if(whole){await open.write(r=>saveContactList(r,{campaignId,deliveryId:week||null}));onDone('This list is now the draft for '+target+'. Clean it, then submit the delivery when it is ready.');return}
   const l=await createContactList({clientId:record.clientId,campaignId,campaignTitle:campaigns.find(c=>c.id===campaignId)?.title,...(week?{deliveryId:week}:{}),headers:open.draft.sheet.headers,rows:usable.map(i=>result.rows[i]),sourceCompanyListIds:record.sourceCompanyListIds});
   onDone('"'+l.name+'" is the draft for '+target+' with '+fmt(usable.length)+' contacts. Nothing is submitted.',{kind:'contacts',id:l.listId});
  }catch(e){setFailed(message(e,'Could not add to the task draft'));setBusy(false)}};
 return <Dialog label="Add to task draft" title="Add to task draft" subtitle={record.clientName+' · '+record.name} busy={busy} onClose={onClose} mark={{'data-task-draft':''}}>
  {(error||failed)&&<p role="alert" className="cx-alert">{error||failed}</p>}
  <div className="cx-form"><label>Campaign<CampaignSelect campaigns={campaigns} value={campaignId} onChange={setCampaignId} none="Choose a campaign"/></label>
   {weeks===null?<p role="status">Reading the campaign's deliveries…</p>:weeks.length>0&&<label>Delivery<select value={week} onChange={e=>setWeek(e.target.value)}>{weeks.map(w=><option key={w.id} value={w.id}>{w.label}</option>)}</select></label>}</div>
  <div className="cx-aside" role="status">{!result?progress:<><strong>{fmt(usable.length)} of {fmt(result.totals.original)} contacts are ready to use</strong> ({picked?'the ticked contacts':'the whole list'}). This {plan}.</>}</div>
  <p>Skips missing or invalid email, repeated contacts, QBO and DNP matches. The draft is cleaned again before it goes anywhere. Nothing is submitted.</p>
  {result&&<Exclusions check={result}/>}
  <div className="cx-actions"><button type="button" className="cx-btn" onClick={onClose}>Cancel</button><button type="button" className="cx-btn primary" disabled={busy||!result||!campaignId||weeks===null||!usable.length||!record.canEdit} onClick={()=>void go()}>{busy?'Adding…':'Add to RAW_DATA →'}</button></div>
 </Dialog>;
}

export function HistoryDialog({open,onRestored,onClose}:{open:OpenList<StoredList>;onRestored:(version:number)=>void;onClose:()=>void}){
 const {record}=open;
 return <Dialog label="Saved versions" title="Saved versions" subtitle={record.name} wide onClose={onClose}>
  {isContacts(record)?<ListHistory list={record} busy={open.status.state==='saving'} restore={async v=>{await (open as OpenList<ContactList>).write(r=>restoreRevision(r,v));open.reload();onRestored(v)}}/>
  :<><p>Company lists keep a record of who changed them and when. Earlier rows are not kept as versions; use Undo while the list is open.</p><ul className="cx-tablebox" style={{padding:'8px 14px'}}>{[...(record.history||[])].reverse().map((h,i)=><li key={i} style={{padding:'4px 0'}}>{dayTime(h.at)} · {h.by||'—'} · {h.action.toLowerCase().replaceAll('_',' ')}</li>)}</ul></>}
 </Dialog>;
}

const KEYS:[string,string][]=[['Enter / Shift+Enter','Save the cell, move down / up'],['Tab / Shift+Tab','Move right / left'],['F2 or double-click','Edit the cell'],['Esc','Cancel an edit, or leave the full window'],['Ctrl+C, X, V','Copy, cut and paste blocks, also with Excel and ChatGPT tables'],['Ctrl+Z / Ctrl+Y','Undo / redo'],['Ctrl+D / Ctrl+R','Fill the selection down / right'],['Ctrl+A','Select every cell'],['Ctrl+F / Ctrl+H','Find and replace'],['Ctrl+S','Save now'],['Delete','Clear the selected cells'],['Shift+F10','Open the row menu']];
export function HelpDialog({onClose}:{onClose:()=>void}){
 const part=(t:string,b:ReactNode)=><section style={{marginTop:12}}><h3 style={{fontSize:13,fontWeight:680}}>{t}</h3><p>{b}</p></section>;
 return <Dialog label="Research help" title="Research, step by step" wide onClose={onClose}>
  {part('1. Company list','Paste or import companies. Every company needs a website before contacts can be found. Edits save by themselves.')}
  {part('2. Find contacts','Pick companies and choose where contacts come from. Contacts we already have come first. Seamless is used only after you see the credits and confirm, twice.')}
  {part('3. Contact list','Check and edit the contacts. Exclude keeps a row in the list but leaves it out of cleaning and exports.')}
  {part('4. Clean, then submit','Clean runs the CHUCK Cleaner and shows what was kept and why. Downloading changes nothing. Only Submit delivery posts to #new_sheet, adds the workbook to the COE database and completes the delivery.')}
  <h3 style={{fontSize:13,fontWeight:680,marginTop:16}}>Keyboard</h3>
  <div className="cx-tablebox"><table className="cx-table"><tbody>{KEYS.map(([k,v])=><tr key={k}><td><strong>{k}</strong></td><td>{v}</td></tr>)}</tbody></table></div>
 </Dialog>;
}
