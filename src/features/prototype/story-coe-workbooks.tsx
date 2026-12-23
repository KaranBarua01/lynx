import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {CONTACT_LIST_STATUS_LABEL,CONTACT_RAW_HEADERS,DOMAIN_COLUMNS,EMAIL_COLUMNS,MAX_CONTACT_LIST_ROWS,checkCompanies,contactsByDomain,filledRows,findColumn,mergeContactRows,normalizeDomain,storedSeamlessRows,waitingSeamlessJobs,type Cell,type ContactList,type ContactListSummary,type SavedSheet,type SheetSummary} from '../operations/coe-cleaner-model';
import {appendContacts,contactIdentity} from '../operations/coe-add-contacts-model';
import {createContactList,getContactList} from './story-coe-contact-lists';
import {isContacts,type ClientOption,type ListRef,type OpenList,type StoredList} from './story-coe-lists';
import {AddContactsModal,DEPARTMENTS,domainFacts,type AddContactsStart} from './story-coe-add-contacts';
import {BriefPanel,briefOf,useCampaign} from './story-coe-brief';
import {CleanDialog,useListClean} from './story-coe-clean';
import {ExportDialog,HelpDialog,HistoryDialog,ManageListsDialog,ReuseDialog,TaskDraftDialog,type CampaignOption} from './story-coe-list-dialogs';
import {CoeSheetEditor,type EditorTools} from './story-coe-sheet-editor';
import type {ExtraColumn} from './story-coe-grid';
import {Dialog} from './story-coe-ui';

const fmt=(n:number)=>n.toLocaleString('en-IN');
const text=(v:Cell|undefined)=>String(v??'').trim();
export type Library={clients:readonly ClientOption[];sheets:readonly SheetSummary[];contacts:readonly ContactListSummary[];campaigns:readonly CampaignOption[];refresh:()=>void};
export type WorkbookDialog=''|'brief'|'export'|'manage'|'history'|'help'|'add'|'clean'|'draft'|'reuse'|'find'|'row';
export type OpenRequest=(ref:ListRef,options?:{message?:string;start?:AddContactsStart})=>void;
type Common={library:Library;dialog:WorkbookDialog;setDialog:(d:WorkbookDialog)=>void;onOpen:OpenRequest;onClosed:()=>void;tabs?:ReactNode;expanded:boolean;onExpand:(on:boolean)=>void;notice:string;setNotice:(text:string)=>void;embedded?:boolean;/** Save state, where the page itself does not show it. */status?:ReactNode};

/* A list read for its rows is kept until its version changes, so switching lists reads it once. */
const read=new Map<string,Promise<ContactList>>();
export function readContactList(l:Pick<ContactListSummary,'listId'|'version'>):Promise<ContactList>{
 const key=l.listId+':'+l.version;let p=read.get(key);
 if(!p){for(const k of read.keys())if(k.startsWith(l.listId+':'))read.delete(k);p=getContactList(l.listId);read.set(key,p);p.catch(()=>read.delete(key));if(read.size>40)read.delete(read.keys().next().value!)}
 return p;
}
function useContactLists(lists:readonly ContactListSummary[],on=true):{lists:ContactList[];loading:boolean}{
 const key=lists.map(l=>l.listId+':'+l.version).join(),[state,setState]=useState<{key:string;lists:ContactList[]}>({key:'',lists:[]});
 useEffect(()=>{if(!on)return;let live=true;void (async()=>{const out:ContactList[]=[];for(const l of lists){const full=await readContactList(l).catch(()=>null);if(!live)return;if(full)out.push(full)}setState({key,lists:out})})();return()=>{live=false}},[key,on]);// eslint-disable-line react-hooks/exhaustive-deps
 return {lists:state.key===key?state.lists:[],loading:on&&state.key!==key};
}

type Fact='qbo'|'wrong'|'bounced'|'clear';
const FACT:Record<Exclude<Fact,'clear'>,[string,string]>={qbo:['QBO','bad'],wrong:['Wrong number','warn'],bounced:['Bounced','warn']};
/** What our records say about each email on the list. Emails are asked about once. */
function useFacts(clientId:number,emails:readonly string[]):{of:(email:string)=>Fact|undefined;qbo:number;failed:boolean}{
 const [facts,setFacts]=useState<ReadonlyMap<string,Fact>>(new Map()),[failed,setFailed]=useState(false),asked=useRef(new Set<string>()),first=useRef(true);
 useEffect(()=>{const next=[...new Set(emails)].filter(e=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)&&!asked.current.has(e));if(!next.length)return;
  let live=true;const t=setTimeout(()=>{first.current=false;for(const e of next)asked.current.add(e);
   void (async()=>{for(let i=0;i<next.length;i+=5000){const batch=next.slice(i,i+5000);
    const r=await fetch('/api/coe-cleaner/contact-lists/eligibility',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId,emails:batch})}),d=await r.json() as {ok?:boolean;qbo:string[];wrongNumber:string[];bounced:string[]};
    if(!r.ok||d.ok===false)throw Error();
    setFacts(m=>{const n=new Map(m);for(const e of batch)n.set(e,'clear');for(const e of d.bounced)n.set(e,'bounced');for(const e of d.wrongNumber)n.set(e,'wrong');for(const e of d.qbo)n.set(e,'qbo');return n});setFailed(false)}})().catch(()=>{for(const e of next)asked.current.delete(e);if(live)setFailed(true)})},first.current?0:2500);
  return()=>{live=false;clearTimeout(t)}},[clientId,emails]);
 const qbo=useMemo(()=>new Set(emails.filter(e=>facts.get(e)==='qbo')).size,[emails,facts]);
 return {of:e=>facts.get(e),qbo,failed};
}

const Notice=({text:t,onClose}:{text:string;onClose:()=>void})=>t?<div className="cx-toast" role="status" data-list-notice><span>{t}</span><button type="button" className="cx-link" aria-label="Dismiss notice" onClick={onClose}>✕</button></div>:null;

/** The dialogs both kinds of list share. */
function ListDialogs({open,common,picked}:{open:OpenList<StoredList>;common:Common;picked:readonly number[]|null}){
 const {record}=open,{dialog,setDialog,library}=common,close=()=>setDialog('');
 if(dialog==='export')return <ExportDialog open={open} picked={picked} onClose={close}/>;
 if(dialog==='history')return <HistoryDialog open={open} onRestored={v=>{setDialog('');common.setNotice('Version '+v+' is restored. The rows it replaced are kept as a version.');library.refresh()}} onClose={close}/>;
 if(dialog==='help')return <HelpDialog onClose={close}/>;
 if(dialog==='manage')return <ManageListsDialog open={open} kind={isContacts(record)?'contacts':'companies'} client={{clientId:record.clientId,name:record.clientName}} data={library} campaigns={library.campaigns} onOpen={r=>{setDialog('');common.onOpen(r)}} onChanged={library.refresh} onHistory={()=>setDialog('history')} onHelp={()=>setDialog('help')} onClosedList={common.onClosed} onClose={close}/>;
 return null;
}
const subtitle=(library:Library,campaignId:string|null)=>campaignId?library.campaigns.find(c=>c.id===campaignId)?.title||campaignId:'No campaign';

/** Add contacts opens with the brief's designations ready as Seamless filters. */
function AddContacts({open,start,onDone,onClose}:{open:OpenList<ContactList>;start?:AddContactsStart;onDone:(message:string)=>void;onClose:()=>void}){
 const {detail,error}=useCampaign(open.record.campaignId),[result,setResult]=useState('');
 const targeting=useMemo(()=>{if(!detail)return undefined;const b=briefOf(detail.campaign),fn=b.buyerFunctions.map(f=>f.toLowerCase());return {titles:b.designations.slice(0,10),departments:DEPARTMENTS.filter(d=>d!=='Other'&&fn.some(f=>f.includes(d.toLowerCase())))}},[detail]);
 const add=(rows:Cell[][],links:number[])=>{const d=open.current(),r=appendContacts(d.sheet,rows);
  if(filledRows(r.sheet)>MAX_CONTACT_LIST_ROWS)throw Error('A contact list holds up to '+fmt(MAX_CONTACT_LIST_ROWS)+' contacts. Choose fewer, or use another list.');
  if(r.added||links.length)open.change({...(r.added?{sheet:r.sheet}:{}),links:[...new Set([...d.links,...links])]});
  setResult(fmt(r.added)+' contacts added'+(r.alreadyPresent?', '+fmt(r.alreadyPresent)+' were already in this list':'')+'. The list saves by itself.');void open.flush();return {added:r.added,alreadyPresent:r.alreadyPresent}};
 const leave=()=>{if(result)onDone(result);onClose()};
 if(open.record.campaignId&&!detail&&!error)return <Dialog label="Add contacts" title="Add contacts" subtitle={open.draft.name} onClose={onClose}><p role="status">Reading the campaign brief…</p></Dialog>;
 return <AddContactsModal list={open.record} sheet={open.draft.sheet} onAdd={add} onClose={leave} start={start} targeting={targeting}/>;
}

function ContactRowDialog({open,row,fact,library,onOpen,onClose}:{open:OpenList<ContactList>;row:number;fact:Fact|undefined;library:Library;onOpen:OpenRequest;onClose:()=>void}){
 const {record,draft}=open,h=draft.sheet.headers,r=draft.sheet.rows[row]||[],v=(n:string)=>text(r[h.indexOf(n)]),site=normalizeDomain(v('Website')),key=contactIdentity(h,r);
 const others=useMemo(()=>library.contacts.filter(l=>l.clientId===record.clientId&&l.listId!==record.listId&&l.contactCount>0).slice(0,20),[library.contacts,record]),{lists,loading}=useContactLists(others);
 const [company,setCompany]=useState<{dnp:boolean;contactCount:number}|null|undefined>(site?undefined:null);
 useEffect(()=>{if(!site)return;let live=true;domainFacts([site],()=>{}).then(m=>{if(live)setCompany(m.get(site)||null)}).catch(()=>{if(live)setCompany(null)});return()=>{live=false}},[site]);
 const also=key?lists.filter(l=>l.rows.some(x=>contactIdentity(l.headers,x)===key)):[];
 return <Dialog label="Contact details" title={[v('First Name'),v('Last Name')].filter(Boolean).join(' ')||v('Email 1')||'Contact'} subtitle={[v('Title'),v('Company Name'),site].filter(Boolean).join(' · ')} onClose={onClose}>
  <div className="cx-aside">Original source · {v('Source')||'Not recorded'}<br/>QBO · {fact===undefined?'Not checked':fact==='clear'?'None':FACT[fact][0]}<br/>Company · {company===undefined?'Checking…':company?(company.dnp?'Do not prospect':'Allowed')+' · '+fmt(company.contactCount)+' contacts in COE Master':'Not found in COE Master'}</div>
  <strong>Also saved in</strong>{loading?<p role="status">Looking through this client's lists…</p>:!also.length?<p className="cx-note">No other open list for {record.clientName}{others.length===20?' (latest 20 checked)':''}.</p>:also.map(l=><p key={l.listId}><button type="button" className="cx-link" onClick={()=>{onClose();onOpen({kind:'contacts',id:l.listId})}}>{l.name} ↗</button></p>)}
 </Dialog>;
}

export function ContactWorkbook({open,common,start,onStarted}:{open:OpenList<ContactList>;common:Common;start?:AddContactsStart;onStarted?:()=>void}){
 const {record,draft}=open,{library,dialog,setDialog}=common,clean=useListClean(open,t=>{common.setNotice(t);library.refresh()});
 const [row,setRow]=useState(0),picked=useRef<number[]|null>(null);
 const at=findColumn(draft.sheet.headers,EMAIL_COLUMNS),emails=useMemo(()=>at<0?[]:draft.sheet.rows.map(r=>text(r[at]).toLowerCase()).filter(Boolean),[draft.sheet,at]);
 const facts=useFacts(record.clientId,emails),count=filledRows(draft.sheet)-draft.excluded.size,readOnly=!record.canEdit||record.archived;
 const extras:ExtraColumn[]=[
  {id:'qbo',header:'QBO',width:108,cell:i=>{const f=facts.of(text(draft.sheet.rows[i]?.[at]).toLowerCase());return f&&f!=='clear'?<span className={'cx-badge '+FACT[f][1]}>{FACT[f][0]}</span>:f==='clear'?'—':''}},
  {id:'details',header:'History',width:86,cell:i=><button type="button" className="cx-link" tabIndex={-1} onPointerDown={e=>e.stopPropagation()} onClick={()=>{setRow(i);setDialog('row')}}>Details ↗</button>}];
 const linked=draft.links.map(id=>({key:'c'+id,id,sheet:library.sheets.find(s=>s.sheetId===id)}));
 const state=clean.phase==='working'?['progress','Cleaning…']:clean.stale?['warn','Clean again']:record.status==='SUBMITTED'?['submitted','Submitted']:record.status==='CLEANED'?['cleaned','Cleaned']:['draft',CONTACT_LIST_STATUS_LABEL.draft],hasResult=clean.phase==='ready'||clean.phase==='saved';
 const mark=(d:WorkbookDialog,tools:EditorTools)=>()=>{picked.current=tools.picked;setDialog(d)};
 const head=(tools:EditorTools)=><><div className="cx-book-head" data-contact-list={record.listId}>
   {common.embedded&&<span className="cx-filemark" aria-hidden="true">X</span>}<div className="cx-book-title"><h3 title={draft.name}>{draft.name}</h3><p>{subtitle(library,record.campaignId)} / {fmt(count)} contacts{facts.qbo?' · '+fmt(facts.qbo)+' QBO matches':''}{facts.failed?' · QBO check unavailable':''}{readOnly?' · view only':''}</p></div>{common.status}
   <button type="button" className={'cx-pill '+state[0]} title={hasResult?'Open the cleaned result':'Clean this list to prepare the delivery'} onClick={()=>setDialog('clean')}>{state[1]}</button>
   <button type="button" className="cx-btn" aria-expanded={dialog==='brief'} onClick={()=>setDialog(dialog==='brief'?'':'brief')}>Brief &amp; links</button>
   <button type="button" className="cx-btn" onClick={mark('export',tools)}>↓ Export</button>
   <button type="button" className="cx-btn primary" data-add-contacts-open disabled={readOnly} onClick={()=>setDialog('add')}>＋ Add contacts</button>
   <button type="button" className="cx-btn" disabled={!hasResult&&(readOnly||!count)} onClick={()=>setDialog('clean')}>{hasResult?'Cleaned result':'Clean'}</button>
   {!common.embedded&&<button type="button" className="cx-btn" disabled={readOnly||!count} onClick={mark('draft',tools)}>Task draft ↗</button>}
   <button type="button" className="cx-btn" disabled={!count} onClick={()=>setDialog('reuse')}>Reuse</button>
  </div><Notice text={common.notice} onClose={()=>common.setNotice('')}/>{clean.error&&dialog!=='clean'&&<p role="alert" className="cx-alert" style={{margin:'0 12px 6px'}}>{clean.error}</p>}</>;
 const close=()=>setDialog('');
 return <>
  <CoeSheetEditor kind="contacts" state={{sheet:draft.sheet,excluded:draft.excluded}} onChange={open.edit} maxRows={MAX_CONTACT_LIST_ROWS} readOnly={readOnly} prefsKey="lynx-coe-columns-contacts" lookup={{clientId:record.clientId,listId:record.listId}} extras={extras}
   head={head} tabs={common.tabs} expanded={common.expanded} onExpand={common.onExpand} onSave={()=>void open.flush()} embedded={common.embedded}
   empty={<><span>No contacts yet. Type or paste into the grid, or add them from a company list, an earlier list or a file.</span>{!readOnly&&<button type="button" className="cx-btn primary" onClick={()=>setDialog('add')}>＋ Add contacts</button>}</>}
   panel={dialog==='brief'&&<BriefPanel campaignId={record.campaignId} deliveryId={record.deliveryId} clientName={record.clientName} workbook={draft.name+' · '+fmt(count)+' contacts'} onClose={close} onManage={()=>setDialog('manage')}
    links={[{label:'Linked company lists',items:linked.map(l=>({key:l.key,name:l.sheet?.name||'Archived company list',open:l.sheet?()=>common.onOpen({kind:'companies',id:l.id}):undefined}))},{label:'Other contact lists of this campaign',items:record.campaignId?library.contacts.filter(l=>l.campaignId===record.campaignId&&l.listId!==record.listId).map(l=>({key:'l'+l.listId,name:l.name,open:()=>common.onOpen({kind:'contacts',id:l.listId})})):[]}]}/>}/>
  <ListDialogs open={open} common={common} picked={picked.current}/>
  {(dialog==='add'||start)&&<AddContacts open={open} start={start} onDone={common.setNotice} onClose={()=>{close();onStarted?.()}}/>}
  {dialog==='clean'&&<CleanDialog list={open} clean={clean} onClose={close}/>}
  {dialog==='reuse'&&<ReuseDialog open={open} campaigns={library.campaigns} onCreated={(ref,_c,message)=>{close();library.refresh();common.onOpen(ref,{message})}} onClose={close}/>}
  {dialog==='draft'&&<TaskDraftDialog open={open} picked={picked.current} lists={library.contacts} campaigns={library.campaigns} onDone={(message,ref)=>{close();library.refresh();if(ref)common.onOpen(ref,{message});else common.setNotice(message)}} onClose={close}/>}
  {dialog==='row'&&<ContactRowDialog open={open} row={row} fact={facts.of(text(draft.sheet.rows[row]?.[at]).toLowerCase())} library={library} onOpen={common.onOpen} onClose={close}/>}
 </>;
}

/** Where the contacts of these companies should go: an existing contact list or a new one. */
function FindContactsDialog({open,picked,linked,library,onOpen,onClose}:{open:OpenList<SavedSheet>;picked:readonly number[]|null;linked:readonly ContactListSummary[];library:Library;onOpen:OpenRequest;onClose:()=>void}){
 const {record,draft}=open,checked=useMemo(()=>checkCompanies(draft.sheet),[draft.sheet]),[scope,setScope]=useState<'all'|'ticked'>(picked?'ticked':'all'),ticked=new Set(picked||[]);
 const usable=checked.filter(c=>c.state==='ready'&&(scope==='all'||ticked.has(c.row))),missing=checked.filter(c=>['no-website','bad-website'].includes(c.state)).length;
 const options=useMemo(()=>[...linked,...library.contacts.filter(l=>l.clientId===record.clientId&&record.campaignId&&l.campaignId===record.campaignId&&!linked.some(x=>x.listId===l.listId))].filter(l=>l.status!=='archived'),[linked,library.contacts,record]);
 const [to,setTo]=useState(options[0]?String(options[0].listId):'new'),[name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const go=async()=>{setBusy(true);setError('');try{
   if(!await open.flush())throw Error('The latest edits are not saved yet. '+open.status.error);
   const id=to==='new'?(await createContactList({clientId:record.clientId,name:name.trim()||undefined,campaignId:record.campaignId||undefined,campaignTitle:library.campaigns.find(c=>c.id===record.campaignId)?.title,headers:[...CONTACT_RAW_HEADERS],rows:[],sourceCompanyListIds:[record.sheetId]})).listId:Number(to);
   if(to==='new')library.refresh();onOpen({kind:'contacts',id},{start:{companyListId:record.sheetId,websites:scope==='ticked'?usable.map(c=>c.website):undefined}});
  }catch(e){setError(e instanceof Error?e.message:'Could not open the contact list');setBusy(false)}};
 return <Dialog label="Find contacts" title="Find contacts" subtitle={draft.name} busy={busy} onClose={onClose} mark={{'data-find-contacts':''}}><form onSubmit={e=>{e.preventDefault();void go()}}>
  {error&&<p role="alert" className="cx-alert">{error}</p>}
  <div className="cx-aside"><strong>{fmt(usable.length)} companies ready to search</strong>{missing?' · '+fmt(missing)+' have no usable website and are left out':''}. Contacts we already have come first. Seamless is used only after you see the credits and confirm.</div>
  <div className="cx-form">{picked&&<label>Companies<select value={scope} onChange={e=>setScope(e.target.value as 'all')}><option value="ticked">Only the {picked.length} ticked</option><option value="all">All companies in this list</option></select></label>}
   <label>Save the contacts in<select data-autofocus="" value={to} onChange={e=>setTo(e.target.value)}>{options.map(l=><option key={l.listId} value={l.listId}>{l.name} · {fmt(l.contactCount)} contacts</option>)}<option value="new">＋ New prospect contact list</option></select></label>
   {to==='new'&&<label>Name<input maxLength={120} value={name} placeholder="Named automatically from the client, month, week and campaign" onChange={e=>setName(e.target.value)}/></label>}</div>
  <div className="cx-actions"><button type="button" className="cx-btn" onClick={onClose}>Cancel</button><button type="submit" className="cx-btn primary" disabled={busy||!usable.length}>{busy?'Opening…':'Choose contacts →'}</button></div>
 </form></Dialog>;
}

export function CompanyWorkbook({open,common}:{open:OpenList<SavedSheet>;common:Common}){
 const {record,draft}=open,{library,dialog,setDialog}=common,picked=useRef<number[]|null>(null),[site,setSite]=useState(''),[copying,setCopying]=useState(false),[error,setError]=useState('');
 const linked=useMemo(()=>library.contacts.filter(l=>l.sourceCompanyListIds.includes(record.sheetId)),[library.contacts,record.sheetId]);
 const {lists,loading}=useContactLists(useMemo(()=>linked.slice(0,20),[linked])),people=useMemo(()=>contactsByDomain(lists),[lists]);
 const web=findColumn(draft.sheet.headers,DOMAIN_COLUMNS),domainOf=(i:number)=>normalizeDomain(text(draft.sheet.rows[i]?.[web])),count=filledRows(draft.sheet),readOnly=!record.canEdit||record.archived;
 const extras:ExtraColumn[]=[
  {id:'contacts',header:'Contacts',width:110,cell:i=>{const d=domainOf(i),n=people.get(d)?.contacts||0;return !d?'':loading?'…':n?<button type="button" className="cx-link" tabIndex={-1} onPointerDown={e=>e.stopPropagation()} onClick={()=>{setSite(d);setDialog('row')}}>{fmt(n)} saved</button>:'—'}},
  {id:'lists',header:'Linked lists',width:120,cell:i=>{const d=domainOf(i),n=people.get(d)?.lists.length||0;return !d||loading?'':n?<button type="button" className="cx-link" tabIndex={-1} onPointerDown={e=>e.stopPropagation()} onClick={()=>{setSite(d);setDialog('row')}}>{n} {n===1?'list':'lists'} ↗</button>:'—'}}];
 // Company lists made before contact lists existed still hold their contacts.
 const kept=useMemo(()=>{const own=record.contacts?.rows||[],out=new Set(record.contacts?.excluded||[]),sites=new Set(record.companies.map(r=>normalizeDomain(r[1]||''))),stored=storedSeamlessRows(record,sites);
  const lay=(headers:readonly string[],r:readonly Cell[])=>CONTACT_RAW_HEADERS.map(h=>r[headers.indexOf(h)]??'');return mergeContactRows(own.filter((_,i)=>!out.has(i)).map(r=>lay(record.contacts!.headers,r)),stored).rows},[record]);
 const waiting=waitingSeamlessJobs(record).length;
 const copy=async()=>{setCopying(true);setError('');try{const l=await createContactList({clientId:record.clientId,campaignId:record.campaignId||undefined,campaignTitle:library.campaigns.find(c=>c.id===record.campaignId)?.title,headers:[...CONTACT_RAW_HEADERS],rows:kept,sourceCompanyListIds:[record.sheetId]});library.refresh();common.onOpen({kind:'contacts',id:l.listId},{message:fmt(kept.length)+' contacts copied from "'+record.name+'".'})}catch(e){setError(e instanceof Error?e.message:'Could not copy the contacts');setCopying(false)}};
 const close=()=>setDialog('');
 const head=(tools:EditorTools)=><><div className="cx-book-head" data-company-list={record.sheetId}>
   <div className="cx-book-title"><h3 title={draft.name}>{draft.name}</h3><p>{subtitle(library,record.campaignId)} / {fmt(count)} companies{readOnly?' · view only':''}</p></div>
   <button type="button" className="cx-btn" aria-expanded={dialog==='brief'} onClick={()=>setDialog(dialog==='brief'?'':'brief')}>Brief &amp; links</button>
   <button type="button" className="cx-btn" onClick={()=>{picked.current=tools.picked;setDialog('export')}}>↓ Export</button>
   <button type="button" className="cx-btn" disabled={readOnly} onClick={tools.importRows}>Import</button>
   <button type="button" className="cx-btn primary" data-find-open disabled={readOnly||!count} onClick={()=>{picked.current=tools.picked;setDialog('find')}}>Find contacts →</button>
  </div><Notice text={common.notice} onClose={()=>common.setNotice('')}/>{error&&<p role="alert" className="cx-alert" style={{margin:'0 12px 6px'}}>{error}</p>}
  {kept.length>0&&!linked.length&&<div className="cx-info" style={{margin:'0 12px 6px'}} data-kept-contacts><span>{fmt(kept.length)} contacts were saved on this company list earlier.</span><button type="button" className="cx-link" disabled={copying||readOnly} onClick={()=>void copy()}>{copying?'Copying…':'Open them as a contact list →'}</button></div>}
  {waiting>0&&<div className="cx-info" style={{margin:'0 12px 6px'}} role="status">Seamless is still finishing a search from this list. Its contacts are saved here when ready; nothing is charged twice.</div>}</>;
 const found=people.get(site),names=lists.filter(l=>found?.lists.includes(l.listId));
 return <>
  <CoeSheetEditor kind="companies" state={{sheet:draft.sheet,excluded:draft.excluded}} onChange={open.edit} maxRows={1000} readOnly={readOnly} prefsKey="lynx-coe-columns-companies" lookup={{clientId:record.clientId}} extras={extras}
   head={head} tabs={common.tabs} expanded={common.expanded} onExpand={common.onExpand} onSave={()=>void open.flush()} embedded={common.embedded}
   empty={<span>No companies yet. Type or paste companies and websites into the grid, or use Import for a file.</span>}
   panel={dialog==='brief'&&<BriefPanel campaignId={record.campaignId} clientName={record.clientName} workbook={draft.name+' · '+fmt(count)+' companies'} onClose={close} onManage={()=>setDialog('manage')}
    links={[{label:'Linked contact lists',items:linked.map(l=>({key:'l'+l.listId,name:l.name,open:()=>common.onOpen({kind:'contacts',id:l.listId})}))}]}/>}/>
  <ListDialogs open={open} common={common} picked={picked.current}/>
  {dialog==='find'&&<FindContactsDialog open={open} picked={picked.current} linked={linked} library={library} onOpen={(r,o)=>{close();common.onOpen(r,o)}} onClose={close}/>}
  {dialog==='row'&&<Dialog label="Company contacts" title={site} subtitle={fmt(found?.contacts||0)+' saved contacts · '+fmt(names.length)+' contact lists'} onClose={close}>
   <div className="cx-tablebox"><table className="cx-table" aria-label="Saved contacts"><thead><tr><th>Contact</th><th>Title</th><th>Email</th><th>List</th></tr></thead><tbody>{names.flatMap(l=>{const v=(r:Cell[],n:string)=>text(r[l.headers.indexOf(n)]),w=findColumn(l.headers,DOMAIN_COLUMNS);return l.rows.filter(r=>normalizeDomain(text(r[w]))===site).slice(0,100).map((r,i)=><tr key={l.listId+':'+i}><td>{v(r,'First Name')} {v(r,'Last Name')}</td><td>{v(r,'Title')}</td><td>{v(r,'Email 1')}</td><td><button type="button" className="cx-link" onClick={()=>{close();common.onOpen({kind:'contacts',id:l.listId})}}>{l.name} ↗</button></td></tr>)})}</tbody></table></div>
  </Dialog>}
 </>;
}

/** Whichever list is open, in its own workbook. */
export function Workbook({open,common,start,onStarted}:{open:OpenList<StoredList>;common:Common;start?:AddContactsStart;onStarted?:()=>void}){
 const key=isContacts(open.record)?'l'+open.record.listId:'c'+open.record.sheetId;
 return isContacts(open.record)?<ContactWorkbook key={key} open={open as OpenList<ContactList>} common={common} start={start} onStarted={onStarted}/>:<CompanyWorkbook key={key} open={open as OpenList<SavedSheet>} common={common}/>;
}
