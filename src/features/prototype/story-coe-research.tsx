import {useCallback,useEffect,useMemo,useRef,useState,type MutableRefObject} from 'react';
import {useSearchParams} from 'react-router-dom';
import {savedRows,type ContactListSummary,type SheetSummary} from '../operations/coe-cleaner-model';
import type {SaveStatus} from '../operations/coe-autosave';
import {createContactList} from './story-coe-contact-lists';
import {createSheet,isContacts,useOpenList,type ListKind,type ListRef,type OpenList,type StoredList} from './story-coe-lists';
import {listParam,parseListParam,useLibrary} from './story-coe-library';
import {HelpDialog,ManageListsDialog,NewListDialog} from './story-coe-list-dialogs';
import {Workbook,type OpenRequest,type WorkbookDialog} from './story-coe-workbooks';
import type {AddContactsStart} from './story-coe-add-contacts';
import {Dialog,clock,dayTime} from './story-coe-ui';

type Saved=SheetSummary|ContactListSummary;
const idOf=(l:Saved)=>'sheetId' in l?l.sheetId:l.listId;
const newest=<T extends Saved>(l:readonly T[]):T|undefined=>[...l].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
const LAST='lynx-coe-research-last';
const readLast=()=>{try{return new URLSearchParams(localStorage.getItem(LAST)||'')}catch{return new URLSearchParams()}};

/** Saving…, saved with its time, or what to do about it. */
export function SaveLine({status,readOnly,onRetry,onReview}:{status:SaveStatus|null;readOnly:boolean;onRetry:()=>void;onReview:()=>void}){
 if(!status)return null;
 if(readOnly)return <span className="cx-save" data-state="dirty">View only</span>;
 const {state,at,error}=status;
 return <span className="cx-save" role="status" data-state={state} title={error||undefined}>{state==='saved'?'✓ Saved '+(at?clock(at):''):state==='saving'?'Saving…':state==='dirty'?'Unsaved changes':state==='conflict'?<>Changed by someone else <button type="button" className="cx-link" onClick={onReview}>Review</button></>:<>Not saved <button type="button" className="cx-link" onClick={onRetry}>Retry</button></>}</span>;
}
/** Drafts already saved as their own list after a conflict: leaving the old list loses nothing. */
const kept=new WeakSet<object>();
/** Two people changed one list. Nothing is overwritten: keep mine as a new list, or take theirs. */
export function ConflictDialog({open,onOpen,onClose}:{open:OpenList<StoredList>;onOpen:OpenRequest;onClose:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),{record}=open;
 const keep=async()=>{setBusy(true);setError('');const d=open.current(),s=savedRows(d.sheet,d.excluded),name=(d.name+' (my version)').slice(0,120);
  try{
   const ref:ListRef=isContacts(record)?{kind:'contacts',id:(await createContactList({clientId:record.clientId,name,campaignId:record.campaignId||undefined,headers:d.sheet.headers,rows:s.rows,excluded:s.excluded,sourceCompanyListIds:d.links})).listId}
    :{kind:'companies',id:(await createSheet({clientId:record.clientId,name,campaignId:record.campaignId||undefined,headers:d.sheet.headers,companies:s.rows.map(r=>r.map(v=>String(v??'')))})).sheetId};
   kept.add(d);onClose();onOpen(ref,{message:'Your version is saved as its own list. The other version is unchanged in "'+record.name+'".'});
  }catch(e){setError(e instanceof Error?e.message:'Could not save your version');setBusy(false)}};
 return <Dialog label="List changed elsewhere" title="Someone else changed this list" subtitle={record.name} busy={busy} onClose={onClose} mark={{'data-conflict':''}}>
  {error&&<p role="alert" className="cx-alert">{error}</p>}
  <p>Your latest edits are still here but are not saved. Nothing was overwritten. The other version was open in another window or by another person.</p>
  <div className="cx-actions"><button type="button" className="cx-btn" onClick={()=>{onClose();open.reload()}}>Load their version</button><button type="button" className="cx-btn primary" data-autofocus="" disabled={busy} onClick={()=>void keep()}>{busy?'Saving…':'Save mine as a new list'}</button></div>
 </Dialog>;
}
/** True when it is safe to leave the open list, after sending its last edits. */
export async function settleList(open:OpenList<StoredList>|null):Promise<boolean>{
 if(!open||open.status.state==='saved'||kept.has(open.current())||await open.flush())return true;
 return window.confirm('The latest edits to "'+open.draft.name+'" are not saved'+(open.status.error?' ('+open.status.error+')':'')+'. Leave and lose them?');
}

/** Research: one client, one campaign, one open list. The list is the page. */
export function StoryCoeResearch({guard}:{guard:MutableRefObject<(()=>Promise<boolean>)|null>}){
 const [params,setParams]=useSearchParams(),ref=parseListParam(params.get('list')),clientId=Number(params.get('client'))||null,campaignId=params.get('for')||'';
 const [kind,setKind]=useState<ListKind>(ref?.kind||'contacts'),[dialog,setDialog]=useState<WorkbookDialog|'new'|'conflict'>(params.get('open')==='new'?'new':params.get('open')==='manage'?'manage':''),[expanded,setExpanded]=useState(false),[notice,setNotice]=useState(''),[start,setStart]=useState<{key:string;value:AddContactsStart}|null>(null);
 const {library,ready,error}=useLibrary(clientId),{list:open,error:openError,reload}=useOpenList<StoredList>(ref?.kind||'contacts',ref?.id??null);
 const latest=useRef(open);latest.current=open;
 useEffect(()=>{guard.current=()=>settleList(latest.current);return()=>{guard.current=null}},[guard]);
 const go=useCallback((next:{client?:number|null;campaign?:string;list?:ListRef|null},replace=false)=>setParams(p=>{const q=new URLSearchParams(p);q.delete('open');
  const put=(k:string,v:string)=>v?q.set(k,v):q.delete(k);if('client' in next)put('client',next.client?String(next.client):'');if('campaign' in next)put('for',next.campaign||'');if('list' in next)put('list',listParam(next.list||null));return q},{replace}),[setParams]);

 // Coming back without a link opens what was open last.
 const restored=useRef(false);
 useEffect(()=>{if(restored.current)return;restored.current=true;if(params.has('client')||params.has('list'))return;const last=readLast();if(last.has('client')||last.has('list'))go({client:Number(last.get('client'))||null,campaign:last.get('for')||'',list:parseListParam(last.get('list'))},true)},[]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{const q=new URLSearchParams();if(clientId)q.set('client',String(clientId));if(campaignId)q.set('for',campaignId);if(ref)q.set('list',listParam(ref));try{if(q.size)localStorage.setItem(LAST,q.toString())}catch{/* private mode */}},[clientId,campaignId,ref?.kind,ref?.id]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(ref)setKind(ref.kind)},[ref?.kind]);// eslint-disable-line react-hooks/exhaustive-deps
 // The pickers follow the open list.
 const record=open?.record;
 useEffect(()=>{if(!record)return;const wrongClient=record.clientId!==clientId,wrongCampaign=!!campaignId&&record.campaignId!==campaignId;if(wrongClient||wrongCampaign)go({client:record.clientId,campaign:wrongCampaign||!campaignId?record.campaignId||'':campaignId},true)},[record?.clientId,record?.campaignId]);// eslint-disable-line react-hooks/exhaustive-deps

 const scope=useCallback((k:ListKind,client=clientId,campaign=campaignId):readonly Saved[]=>(k==='companies'?library.sheets:library.contacts as readonly Saved[]).filter(l=>(!client||l.clientId===client)&&(!campaign||l.campaignId===campaign)),[library,clientId,campaignId]);
 const move=async(fn:()=>void)=>{if(!await settleList(latest.current))return;setNotice('');setStart(null);setDialog('');fn();library.refresh()};
 const openList:OpenRequest=(r,o)=>void move(()=>{go({list:r});if(o?.message)setNotice(o.message);if(o?.start)setStart({key:listParam(r),value:o.start})});
 const pick=(l:Saved|undefined,k:ListKind)=>l?{kind:k,id:idOf(l)}:null;
 const chooseClient=(id:number|null)=>void move(()=>go({client:id,campaign:'',list:id?pick(newest(scope(kind,id,'')),kind):null}));
 const chooseCampaign=(id:string)=>void move(()=>{const lists=scope(kind,clientId,id),same=lists.find(l=>ref&&ref.kind===kind&&idOf(l)===ref.id);go({campaign:id,list:pick(same||newest(lists),kind)})});
 const chooseKind=(k:ListKind)=>{if(k===kind&&(ref||!scope(k).length))return;void move(()=>{setKind(k);
  const r=latest.current?.record,links=latest.current?.draft.links||[];
  const linked=!r?undefined:k==='companies'&&isContacts(r)?library.sheets.find(s=>links.includes(s.sheetId)):k==='contacts'&&!isContacts(r)?newest(library.contacts.filter(l=>l.sourceCompanyListIds.includes(r.sheetId))):undefined;
  go({list:pick(linked||newest(scope(k)),k)})})};
 const options=useMemo(()=>{const all=[...scope(kind)].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));return ref&&ref.kind===kind&&record&&!all.some(l=>idOf(l)===ref.id)?[{id:ref.id,name:open!.draft.name+(record.archived?' (archived)':''),client:record.clientName},...all.map(l=>({id:idOf(l),name:l.name,client:l.clientName}))]:all.map(l=>({id:idOf(l),name:ref?.kind===kind&&ref.id===idOf(l)&&open?open.draft.name:l.name,client:l.clientName}))},[scope,kind,ref?.id,ref?.kind,record,open?.draft.name]);// eslint-disable-line react-hooks/exhaustive-deps
 const what=kind==='companies'?'Company list':'Prospect contact list',client=library.clients.find(c=>c.clientId===clientId)||null,recent=[...scope(kind)].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,6);
 const tabs=<div className="cx-sheettabs" role="group" aria-label="Worksheets">{(['companies','contacts'] as const).map(k=><button key={k} type="button" aria-pressed={kind===k} onClick={()=>chooseKind(k)}>{k==='companies'?'Company lists':'Prospect contacts'}<span className="cx-count">{ready?scope(k).length:'…'}</span></button>)}</div>;
 const bookDialog:WorkbookDialog=dialog==='new'||dialog==='conflict'?'':dialog,opening=!!ref&&!open&&!openError;
 return <div className={'cx-research-page'+(expanded&&open?' cx-focus':'')} data-story-section="coe-research">
  <div className="cx-pick" role="group" aria-label="Client, campaign and list">
   <label className="cx-client"><span>Client</span><select aria-label="Client" value={clientId??''} disabled={!ready} onChange={e=>chooseClient(Number(e.target.value)||null)}><option value="">{ready?'All my clients':'Loading…'}</option>{clientId&&!client&&<option value={clientId}>{record?.clientName||'Client'}</option>}{library.clients.map(c=><option key={c.clientId} value={c.clientId}>{c.name}</option>)}</select></label>
   <label className="cx-campaign"><span>Campaign</span><select aria-label="Campaign" value={campaignId} disabled={!clientId} onChange={e=>chooseCampaign(e.target.value)}><option value="">All campaigns</option>{campaignId&&!library.campaigns.some(c=>c.id===campaignId)&&<option value={campaignId}>{campaignId}</option>}{library.campaigns.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
   <label className="cx-list"><span>{what}</span><select aria-label={what} value={ref?.kind===kind?ref.id:''} disabled={!ready} onChange={e=>{if(e.target.value)openList({kind,id:Number(e.target.value)})}}><option value="">{options.length?'Choose a list':'No lists yet'}</option>{options.map(l=><option key={l.id} value={l.id}>{clientId?'':l.client+' · '}{l.name}</option>)}</select></label>
   <button type="button" className="cx-btn primary" disabled={!ready} onClick={()=>setDialog('new')}>＋ New list</button>
   <button type="button" className="cx-btn" disabled={!ready} onClick={()=>setDialog('manage')}>Manage</button>
   <button type="button" className="cx-btn" disabled={!open} onClick={()=>setDialog('history')}>History</button>
   <SaveLine status={open?.status||null} readOnly={!!record&&(!record.canEdit||record.archived)} onRetry={()=>void open?.flush()} onReview={()=>setDialog('conflict')}/>
   <button type="button" className="cx-btn cx-push" aria-label="Help" onClick={()=>setDialog('help')}>?</button>
  </div>
  {error&&<p role="alert" className="cx-alert" style={{margin:0}}>{error}</p>}
  {open?<Workbook open={open} start={start&&ref&&start.key===listParam(ref)?start.value:undefined} onStarted={()=>setStart(null)}
   common={{library,dialog:bookDialog,setDialog,onOpen:openList,onClosed:()=>go({list:null}),tabs,expanded,onExpand:setExpanded,notice,setNotice}}/>
  :<section className="cx-book" aria-label="Research workbook"><div className="cx-empty" style={{flex:1,alignContent:'center'}}>
    {opening?<p role="status">Opening the list…</p>:openError?<><p role="alert">{openError}</p><div className="flex gap-2"><button type="button" className="cx-btn" onClick={reload}>Try again</button><button type="button" className="cx-btn" onClick={()=>go({list:null})}>Choose another list</button></div></>
    :!ready?<p role="status">Loading your lists…</p>:!library.clients.length?<p>No clients are assigned to you as COE yet. Your ATL can assign one.</p>
    :<><p>{recent.length?'Continue where you left off, or start a new list.':clientId?'No '+(kind==='companies'?'company lists':'contact lists')+(campaignId?' for this campaign':' for '+(client?.name||'this client'))+' yet.':'Choose a client, or start a new list.'}</p>
     {recent.map(l=><button key={idOf(l)} type="button" className="cx-btn" onClick={()=>openList({kind,id:idOf(l)})}>{clientId?'':l.clientName+' · '}{l.name} · {dayTime(l.updatedAt)}</button>)}
     <button type="button" className="cx-btn primary" onClick={()=>setDialog('new')}>＋ New {kind==='companies'?'company list':'contact list'}</button></>}
   </div><div className="cx-bottom">{tabs}</div></section>}
  {dialog==='new'&&<NewListDialog kind={kind} clients={library.clients} clientId={clientId} campaignId={campaignId} onCreated={(r,c,campaign)=>void move(()=>{setKind(r.kind);go({client:c,campaign,list:r})})} onClose={()=>setDialog('')}/>}
  {dialog==='conflict'&&open&&<ConflictDialog open={open} onOpen={openList} onClose={()=>setDialog('')}/>}
  {!open&&dialog==='manage'&&<ManageListsDialog open={null} kind={kind} client={client} data={library} campaigns={library.campaigns} onOpen={r=>openList(r)} onChanged={library.refresh} onHistory={()=>{}} onHelp={()=>setDialog('help')} onClosedList={()=>{}} onClose={()=>setDialog('')}/>}
  {!open&&dialog==='help'&&<HelpDialog onClose={()=>setDialog('')}/>}
 </div>;
}
