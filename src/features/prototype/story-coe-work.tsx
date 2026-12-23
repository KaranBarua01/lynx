import {useEffect,useMemo,useRef,useState,type MutableRefObject,type ReactNode} from 'react';
import {getCoeScheduleRegister,type CoeScheduleRegister,type ResearchRegister} from '../operations/campaign-client';
import {CONTACT_LIST_STATUS_LABEL,CONTACT_RAW_HEADERS,type ContactList,type ContactListSummary} from '../operations/coe-cleaner-model';
import {coeTaskCards,type CoeTaskCard} from './coe-linear-canvas-model';
import {CoeWorkCanvas} from './coe-work-canvas';
import {createContactList,getContactList,saveContactList} from './story-coe-contact-lists';
import {useOpenList,type ListRef} from './story-coe-lists';
import {ConflictDialog,SaveLine,settleList} from './story-coe-research';
import {ContactWorkbook,type Library,type OpenRequest,type WorkbookDialog} from './story-coe-workbooks';
import {shortDate} from './story-coe-brief';

const fmt=(n:number)=>n.toLocaleString('en-IN');
const week=(n:number)=>'Week '+String(n).padStart(2,'0');
export const taskLabel=(c:CoeTaskCard)=>c.week===null?'Initial list':week(c.week);
export const taskState=(c:CoeTaskCard)=>c.overdue?{tone:'overdue',label:'Overdue'}:{tone:c.state,label:c.status};
export const taskAmount=(c:CoeTaskCard)=>c.rows===null?fmt(c.workbooks)+(c.workbooks===1?' workbook':' workbooks'):c.benchmark!==null?fmt(c.rows)+' / '+fmt(c.benchmark):fmt(c.rows)+' rows';
export const share=(c:CoeTaskCard)=>c.rows!==null&&c.benchmark?Math.min(100,Math.max(0,c.rows/c.benchmark*100)):0;

/** The research and weekly-delivery registers as one list of tasks. */
export function useCoeTasks(research:ResearchRegister|null,revision:number):{cards:CoeTaskCard[];schedule:CoeScheduleRegister|null;loading:boolean;error:string}{
 const [schedule,setSchedule]=useState<CoeScheduleRegister|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),on=!!research?.schedulingV2,viewer=research?.viewerUserId,admin=research?.canAdmin;
 useEffect(()=>{if(viewer===undefined)return;setError('');if(!on){setSchedule(null);setLoading(false);return}const c=new AbortController();setLoading(true);
  void getCoeScheduleRegister(c.signal).then(d=>{if(c.signal.aborted)return;if(d.viewerUserId!==viewer||d.canAdmin!==admin)throw Error('Schedule authorization changed. Refresh the workspace.');setSchedule(d)}).catch(e=>{if(!c.signal.aborted){setSchedule(null);setError(e instanceof Error?e.message:'Weekly delivery register unavailable')}}).finally(()=>{if(!c.signal.aborted)setLoading(false)});
  return()=>c.abort()},[on,viewer,admin,revision]);
 const cards=useMemo(()=>research?coeTaskCards(research,schedule):[],[research,schedule]);
 return {cards,schedule,loading:loading&&!!research,error};
}

export function CoeHero({cards,team,today}:{cards:readonly CoeTaskCard[];team:boolean;today:string|undefined}){
 const day=today?new Intl.DateTimeFormat('en-IN',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(today+'T12:00:00Z')):'';
 const metrics:[string,number,boolean][]=[['Open tasks',cards.filter(c=>!c.completed).length,false],['Overdue',cards.filter(c=>c.overdue).length,true],['Submitted',cards.filter(c=>c.completed).length,false],['Prepared rows',cards.reduce((n,c)=>n+(c.rows||0),0),false]];
 return <header className="cx-hero"><div><span className="cx-eyebrow">Story / Research operations</span><h2>{team?'Your team, in motion.':'Your research, in motion.'}</h2><p className="cx-sub">{day?day+' · ':''}{team?'Inspect authorized workload and evidence.':'Prepare the next delivery without leaving LYNX.'}</p></div>
  <div className="cx-metrics" role="group" aria-label="Task totals">{metrics.map(([k,n,warn])=><div key={k} className={'cx-metric'+(warn&&n?' warn':'')}><strong>{fmt(n)}</strong><small>{k}</small></div>)}</div></header>;
}

const FILTERS=[['all','All statuses'],['open','Open'],['overdue','Overdue'],['submitted','Submitted'],['blocked','Blocked / paused']] as const;
const passes=(c:CoeTaskCard,f:string)=>f==='all'||f==='open'&&!c.completed||f==='overdue'&&c.overdue||f==='submitted'&&c.completed||f==='blocked'&&['blocked','paused'].includes(c.state);
/** Open work first by date, then what is already submitted, latest first. */
export const queueOrder=(a:CoeTaskCard,b:CoeTaskCard)=>Number(a.completed)-Number(b.completed)||(a.completed?(b.date||'').localeCompare(a.date||''):(a.date||'9999').localeCompare(b.date||'9999'))||a.clientName.localeCompare(b.clientName)||a.key.localeCompare(b.key);
export function CoeQueue({research,cards,loading,error,schedule,selected,scope,onScope,onOpen}:{research:ResearchRegister;cards:CoeTaskCard[];loading:boolean;error:string;schedule:CoeScheduleRegister|null;selected:CoeTaskCard|null;scope:'mine'|'team';onScope:(s:'mine'|'team')=>void;onOpen:(c:CoeTaskCard)=>Promise<boolean>}){
 const [query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[owner,setOwner]=useState('all'),[limit,setLimit]=useState(40),[today,setToday]=useState(0);
 const [timeline,setTimeline]=useState(()=>{try{return localStorage.getItem('lynx-coe-timeline')==='1'}catch{return false}}),bar=useRef<HTMLDivElement>(null);
 const team=cards.some(c=>c.ownerId!==research.viewerUserId),inScope=useMemo(()=>scope==='mine'?cards.filter(c=>c.ownerId===research.viewerUserId):cards,[cards,scope,research.viewerUserId]);
 const owners=useMemo(()=>[...new Map(inScope.map(c=>[String(c.ownerId??'none'),c.ownerName||'Unassigned']))].sort((a,b)=>a[1].localeCompare(b[1])),[inScope]);
 const matches=useMemo(()=>{const q=query.trim().toLowerCase();return inScope.filter(c=>(scope==='mine'||owner==='all'||String(c.ownerId??'none')===owner)&&passes(c,filter)&&(!q||(c.clientName+' '+c.title+' '+c.campaignId+' '+(c.ownerName||'')).toLowerCase().includes(q))).sort(queueOrder)},[inScope,scope,owner,filter,query]);
 const show=(key:string)=>requestAnimationFrame(()=>[...bar.current?.querySelectorAll<HTMLElement>('[data-task-key]')||[]].find(e=>e.dataset.taskKey===key)?.scrollIntoView({block:'nearest',inline:'center'}));
 const goToday=()=>{setToday(n=>n+1);const c=matches.find(c=>!c.completed&&!!c.date&&c.date>=research.today)||matches[0];if(c)show(c.key)};
 const flip=()=>{const on=!timeline;setTimeline(on);try{localStorage.setItem('lynx-coe-timeline',on?'1':'0')}catch{/* private mode */}};
 const canvas=useMemo(()=>[...matches].sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||a.key.localeCompare(b.key)),[matches]);
 return <section className="cx-panel cx-queue" aria-label="COE task queue">
  <div className="cx-queue-head">
   <div className="cx-seg" role="group" aria-label="Whose tasks"><button type="button" aria-pressed={scope==='mine'} onClick={()=>onScope('mine')}>My work</button>{team&&<button type="button" aria-pressed={scope==='team'} onClick={()=>onScope('team')}>Team work</button>}</div>
   <div className="cx-controls"><input className="cx-field" type="search" aria-label="Find client or campaign" placeholder="Search client or campaign" maxLength={100} value={query} onChange={e=>setQuery(e.target.value)}/>
    <select className="cx-field" aria-label="Task status" value={filter} onChange={e=>setFilter(e.target.value)}>{FILTERS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
    {scope==='team'&&owners.length>1&&<select className="cx-field" aria-label="Research owner" value={owner} onChange={e=>setOwner(e.target.value)}><option value="all">Everyone</option>{owners.map(([id,n])=><option key={id} value={id}>{n}</option>)}</select>}
    <button type="button" className="cx-btn" aria-expanded={timeline} onClick={flip}>Timeline ⇄</button><button type="button" className="cx-btn" onClick={goToday}>Today</button></div>
  </div>
  {loading&&<p role="status" className="cx-note">Loading weekly deliveries…</p>}{error&&<p role="alert" className="cx-alert">{error} · Showing initial-list tasks only.</p>}
  {research.next&&<p role="status" className="cx-warn">Only the first 600 campaigns are shown here. Use Campaigns to find the others.</p>}
  {schedule?.capacityAlerts?.filter(a=>scope==='mine'?a.ownerId===research.viewerUserId:owner==='all'||String(a.ownerId)===owner).slice(0,3).map(a=><p className="cx-warn" key={a.ownerId+':'+a.weekOf}>Capacity conflict · {cards.find(c=>c.ownerId===a.ownerId)?.ownerName||'COE'} · week of {shortDate(a.weekOf)} · {a.requiredSlots/2} working days requested, {a.availableSlots/2} available.</p>)}
  <div className="cx-queuebar" ref={bar} role="group" aria-label="Tasks">
   {matches.slice(0,limit).map(c=>{const s=taskState(c);return <button key={c.key} type="button" className="cx-card" aria-pressed={selected?.key===c.key} data-task-key={c.key} data-campaign-id={c.campaignId} title={c.clientName+' / '+c.title+' · '+(c.ownerName||'Unassigned')+' · '+s.label} onClick={()=>void onOpen(c)}>
    <span className="cx-eyebrow">{shortDate(c.date)}  ·  {taskLabel(c)}</span><b>{c.clientName}</b><span className="cx-card-foot"><i className={'cx-dot '+s.tone}/>{s.label}<span>{taskAmount(c)}</span>{scope==='team'&&<span className="cx-card-owner">{c.ownerName||'Unassigned'}</span>}</span></button>})}
   {matches.length>limit&&<button type="button" className="cx-card" onClick={()=>setLimit(n=>n+40)}><b>{fmt(matches.length-limit)} more</b>Show the next {Math.min(40,matches.length-limit)}</button>}
   {!loading&&!matches.length&&<p role="status" className="cx-note" style={{padding:'12px 4px'}}>{inScope.length?'No matching tasks. Adjust the filters.':team&&scope==='mine'?'No research tasks are assigned to you.':'No research tasks are scheduled.'}</p>}
  </div>
  {timeline&&<div className="cx-timeline"><CoeWorkCanvas research={research} cards={inScope} matches={canvas} searching={!!query.trim()||filter!=='all'} selected={selected} onOpen={onOpen} todayRevision={today}/></div>}
 </section>;
}

const newest=(l:readonly ContactListSummary[])=>[...l].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
/** The task's own contact lists: this delivery's drafts, or the campaign's lists for an initial list. */
export const listsForTask=(task:CoeTaskCard,lists:readonly ContactListSummary[])=>newest(lists.filter(l=>l.campaignId===task.campaignId&&(task.deliveryId?l.deliveryId===task.deliveryId:!l.deliveryId)));
const STEPS=['Prepare','Review','Finalize','Submit delivery'];
function Steps({task,list}:{task:CoeTaskCard;list:ContactList|null}){
 const at=task.completed?4:!list?0:list.status==='SUBMITTED'?3:list.status==='CLEANED'?list.cleanedCurrent===false?1:2:0;
 return <div className="cx-steps" role="list" aria-label="Delivery steps">{STEPS.map((s,i)=><span key={s} role="listitem" className={i<at?'done':i===at?'on':''} aria-current={i===at?'step':undefined}><b>{i<at?'✓':i+1}</b>{s}{i<3&&<span aria-hidden="true">›</span>}</span>)}</div>;
}
/** The selected task's draft, editable in place. It is the same list and the same editor as in Research. */
export function TaskDraft({task,library,ready,guard,expanded,onExpand,onOpenResearch,onEvidence,cleanRequest}:{task:CoeTaskCard;library:Library;ready:boolean;guard:MutableRefObject<(()=>Promise<boolean>)|null>;expanded:boolean;onExpand:(on:boolean)=>void;onOpenResearch:(ref:ListRef|null)=>void;onEvidence:()=>void;/** Raised by the Cleaner tool. */cleanRequest:number}){
 const mine=useMemo(()=>listsForTask(task,library.contacts),[task,library.contacts]),free=useMemo(()=>task.deliveryId?newest(library.contacts.filter(l=>l.campaignId===task.campaignId&&!l.deliveryId&&l.status!=='submitted')):[],[task,library.contacts]);
 const [chosen,setChosen]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dialog,setDialog]=useState<WorkbookDialog|'conflict'>(''),[notice,setNotice]=useState('');
 const id=chosen??mine[0]?.listId??null,{list:open,error:openError,reload}=useOpenList<ContactList>('contacts',id),latest=useRef(open);latest.current=open;
 useEffect(()=>{guard.current=()=>settleList(latest.current as Parameters<typeof settleList>[0]);return()=>{guard.current=null}},[guard]);
 const asked=useRef(cleanRequest);useEffect(()=>{if(asked.current===cleanRequest)return;asked.current=cleanRequest;setDialog('clean')},[cleanRequest]);
 const companies=library.sheets.filter(s=>s.campaignId===task.campaignId).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
 const act=async(fn:()=>Promise<number>)=>{setBusy(true);setError('');try{setChosen(await fn());library.refresh()}catch(e){setError(e instanceof Error?e.message:'Could not open a draft')}finally{setBusy(false)}};
 const create=()=>void act(async()=>(await createContactList({clientId:task.clientId,campaignId:task.campaignId,campaignTitle:task.title,...(task.deliveryId?{deliveryId:task.deliveryId}:{}),headers:[...CONTACT_RAW_HEADERS],rows:[]})).listId);
 const use=(l:ContactListSummary)=>void act(async()=>{await saveContactList(await getContactList(l.listId),{deliveryId:task.deliveryId||null});return l.listId});
 const stay=(ref:ListRef,message?:string)=>{setChosen(ref.id);setNotice(message||'');library.refresh()};
 // Another list of this delivery opens here; anything else opens in Research.
 const away:OpenRequest=(ref,o)=>{if(ref.kind==='contacts'&&mine.some(l=>l.listId===ref.id))return stay(ref,o?.message);void settleList(latest.current as Parameters<typeof settleList>[0]).then(ok=>{if(ok)onOpenResearch(ref)})};
 const status:ReactNode=open&&<SaveLine status={open.status} readOnly={!open.record.canEdit||open.record.archived} onRetry={()=>void open.flush()} onReview={()=>setDialog('conflict')}/>;
 if(open)return <><ContactWorkbook key={open.record.listId} open={open} common={{library,dialog:dialog==='conflict'?'':dialog,setDialog,onOpen:away,onClosed:()=>{setChosen(null);library.refresh()},expanded,onExpand,notice,setNotice,embedded:true,status}}/>
  {mine.length>1&&<label className="cx-note" style={{display:'flex',gap:7,alignItems:'center',marginTop:8}}>{mine.length} lists for this delivery<select className="cx-field" value={open.record.listId} onChange={e=>{const next=Number(e.target.value);void settleList(open as unknown as Parameters<typeof settleList>[0]).then(ok=>{if(ok)setChosen(next)})}}>{mine.map(l=><option key={l.listId} value={l.listId}>{l.name} · {CONTACT_LIST_STATUS_LABEL[l.status]}</option>)}</select></label>}
  {dialog==='conflict'&&<ConflictDialog open={open as unknown as Parameters<typeof ConflictDialog>[0]['open']} onOpen={(ref,o)=>stay(ref,o?.message)} onClose={()=>setDialog('')}/>}
  <Steps task={task} list={open.record}/></>;
 return <><section className="cx-book embedded" aria-label="Task draft"><div className="cx-empty">
  {error&&<p role="alert" className="cx-alert">{error}</p>}
  {id&&!openError||!ready?<p role="status">Opening the draft…</p>:openError?<><p role="alert">{openError}</p><button type="button" className="cx-btn" onClick={reload}>Try again</button></>
  :task.completed?<><p>This delivery is submitted. Its workbook and evidence are under Workbooks.</p><button type="button" className="cx-btn primary" onClick={onEvidence}>Open workbooks</button></>
  :<><p>No contact list for this {task.deliveryId?'delivery':'campaign'} yet.</p><div className="flex flex-wrap justify-center gap-2"><button type="button" className="cx-btn primary" disabled={busy} onClick={create}>{busy?'Creating…':'＋ Start contact list'}</button>
    <button type="button" className="cx-btn" onClick={()=>onOpenResearch(companies?{kind:'companies',id:companies.sheetId}:null)}>{companies?'Open company list · '+companies.name:'Start from a company list'}</button></div>
    {free.length>0&&<label className="cx-note" style={{display:'flex',flexWrap:'wrap',gap:7,alignItems:'center',justifyContent:'center'}}>Or use a list of this campaign<select className="cx-field" value="" disabled={busy} onChange={e=>{const l=free.find(x=>x.listId===Number(e.target.value));if(l)use(l)}}><option value="">Choose a list</option>{free.map(l=><option key={l.listId} value={l.listId}>{l.name} · {fmt(l.contactCount)} contacts</option>)}</select></label>}</>}
 </div></section><Steps task={task} list={null}/></>;
}
