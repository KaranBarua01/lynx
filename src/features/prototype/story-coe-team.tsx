import {useMemo,useState} from 'react';
import {CONTACT_LIST_STATUS_LABEL,SHEET_STATUS_LABEL,type ContactListSummary,type SheetSummary} from '../operations/coe-cleaner-model';
import type {CoeTaskCard} from './coe-linear-canvas-model';
import {shortDate} from './story-coe-brief';
import {StoryCoeData,type DataTool} from './story-coe-data';
import type {ListRef} from './story-coe-lists';
import {Dialog} from './story-coe-ui';
import {listsForTask,queueOrder,share,taskAmount,taskLabel,taskState} from './story-coe-work';
import type {Library} from './story-coe-workbooks';

const fmt=(n:number)=>n.toLocaleString('en-IN'),many=(n:number,one:string)=>fmt(n)+' '+one+(n===1?'':'s');
type Item={key:string;ref:ListRef;name:string;client:string;clientId:number;campaignId:string|null;by:string;stage:string;label:string;count:number};
const company=(s:SheetSummary):Item=>({key:'s'+s.sheetId,ref:{kind:'companies',id:s.sheetId},name:s.name,client:s.clientName,clientId:s.clientId,campaignId:s.campaignId,by:s.prospectedBy||'Unknown',stage:'companies:'+s.status,label:SHEET_STATUS_LABEL[s.status],count:s.companyCount});
const contact=(l:ContactListSummary):Item=>({key:'c'+l.listId,ref:{kind:'contacts',id:l.listId},name:l.name,client:l.clientName,clientId:l.clientId,campaignId:l.campaignId,by:l.prospectedBy||'Unknown',stage:'contacts:'+l.status,label:CONTACT_LIST_STATUS_LABEL[l.status],count:l.contactCount});
const STAGES:[string,string][]=[['companies:draft','Company lists · '+SHEET_STATUS_LABEL.draft],['companies:contacts_found','Company lists · '+SHEET_STATUS_LABEL.contacts_found],['contacts:draft','Contact lists · '+CONTACT_LIST_STATUS_LABEL.draft],['contacts:cleaned','Contact lists · '+CONTACT_LIST_STATUS_LABEL.cleaned],['contacts:submitted','Contact lists · '+CONTACT_LIST_STATUS_LABEL.submitted]];
const STATES=[['','All statuses'],['open','Open'],['overdue','Overdue'],['upcoming','Upcoming'],['blocked','Blocked / paused'],['submitted','Submitted']] as const;
const fits=(c:CoeTaskCard,f:string)=>!f||f==='open'&&!c.completed||f==='overdue'&&c.overdue||f==='upcoming'&&!c.completed&&!c.overdue||f==='blocked'&&['blocked','paused'].includes(c.state)||f==='submitted'&&c.completed;
type Person={name:string;tasks:CoeTaskCard[];lists:Item[]};
const TOOLS:Record<DataTool,string>={bridge:'Bridge to Master',outreach:'Outreach update',reuse:'COE Reuse'};

/** Delivery workload by person: recorded deliveries and saved lists only, no scores or rankings. */
export function StoryCoeTeam({cards,library,ready,error,dataTools,onOpenList,onOpenTask,onOpenCampaign}:{cards:readonly CoeTaskCard[];library:Library;ready:boolean;error:string;dataTools:boolean;onOpenList:(ref:ListRef,clientId:number,campaignId:string|null)=>void;onOpenTask:(card:CoeTaskCard)=>void;onOpenCampaign:(campaignId:string)=>void}){
 const [q,setQ]=useState(''),[status,setStatus]=useState(''),[stage,setStage]=useState(''),[client,setClient]=useState(''),[tool,setTool]=useState<DataTool|''>(''),[all,setAll]=useState<ReadonlySet<string>>(new Set());
 const lists=useMemo(()=>[...library.sheets.map(company),...library.contacts.map(contact)],[library]);
 const clients=useMemo(()=>[...new Map([...cards.map(c=>[c.clientId,c.clientName] as const),...lists.map(l=>[l.clientId,l.client] as const)])].sort((a,b)=>a[1].localeCompare(b[1])),[cards,lists]);
 const people=useMemo(()=>{
  const by=new Map<string,Person>(),of=(name:string)=>{const k=name.trim().toLowerCase();if(!by.has(k))by.set(k,{name:name.trim(),tasks:[],lists:[]});return by.get(k)!},want=q.trim().toLowerCase(),hit=(...v:(string|null)[])=>!want||v.join(' ').toLowerCase().includes(want);
  if(!stage)for(const c of cards)if(fits(c,status)&&(!client||String(c.clientId)===client)&&hit(c.ownerName||'Unassigned',c.clientName,c.title,c.campaignId))of(c.ownerName||'Unassigned').tasks.push(c);
  if(!status)for(const l of lists)if((!stage||l.stage===stage)&&(!client||String(l.clientId)===client)&&hit(l.by,l.client,l.name,l.campaignId))of(l.by).lists.push(l);
  for(const p of by.values())p.tasks.sort(queueOrder);
  return [...by.values()].sort((a,b)=>b.tasks.filter(c=>c.overdue).length-a.tasks.filter(c=>c.overdue).length||a.name.localeCompare(b.name));
 },[cards,lists,q,status,stage,client]);
 const next=(c:CoeTaskCard)=>{const draft=listsForTask(c,library.contacts)[0];
  if(c.completed)return {label:'Review evidence ↗',run:()=>onOpenTask(c)};if(c.overdue)return {label:'Check delay ↗',run:()=>onOpenTask(c)};
  if(draft)return {label:'Inspect draft ↗',run:()=>onOpenList({kind:'contacts',id:draft.listId},c.clientId,c.campaignId)};return {label:'View brief ↗',run:()=>onOpenCampaign(c.campaignId)}};
 return <section className="cx-panel" data-story-section="coe-team" aria-label="Team delivery workload">
  <div className="cx-work-head"><div><span className="cx-eyebrow">COE / Team</span><h2>Delivery workload</h2><p className="cx-sub">Recorded deliveries and saved lists. No scores or rankings.</p></div>
   <div className="cx-controls"><input className="cx-field" type="search" aria-label="Find person or campaign" placeholder="Find person or campaign" value={q} maxLength={100} onChange={e=>setQ(e.target.value)}/>
    <select className="cx-field" aria-label="Client" value={client} onChange={e=>setClient(e.target.value)}><option value="">All clients</option>{clients.map(([id,n])=><option key={id} value={id}>{n}</option>)}</select>
    <select className="cx-field" aria-label="Delivery status" value={status} onChange={e=>{setStatus(e.target.value);setStage('')}}>{STATES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
    <select className="cx-field" aria-label="List stage" value={stage} onChange={e=>{setStage(e.target.value);setStatus('')}}><option value="">All list stages</option>{STAGES.map(([v,l])=><option key={v} value={v}>{l} ({lists.filter(x=>x.stage===v).length})</option>)}</select>
    {dataTools&&(Object.keys(TOOLS) as DataTool[]).map(t=><button key={t} type="button" className="cx-btn" onClick={()=>setTool(t)}>{TOOLS[t]}</button>)}</div></div>
  {error&&<p role="alert" className="cx-alert" style={{marginTop:12}}>{error}</p>}{!ready&&!error&&<p role="status" className="cx-note" style={{marginTop:12}}>Loading the team's lists…</p>}
  {!people.length&&ready&&<p className="cx-empty">{cards.length||lists.length?'Nothing matches these filters.':'No deliveries or lists yet.'}</p>}
  <div data-team-people>{people.map(p=>{
   const rows=p.tasks.reduce((n,c)=>n+(c.rows||0),0),target=p.tasks.reduce((n,c)=>n+(c.benchmark||0),0),open=p.tasks.filter(c=>!c.completed),sum=(k:ListRef['kind'])=>p.lists.filter(l=>l.ref.kind===k).reduce((n,l)=>n+l.count,0),full=all.has(p.name),short=full?p.tasks:p.tasks.slice(0,8),chips=full?p.lists:p.lists.slice(0,8);
   const facts=[many(new Set([...p.tasks.map(c=>c.clientId),...p.lists.map(l=>l.clientId)]).size,'client'),p.tasks.length?fmt(p.tasks.filter(c=>c.overdue).length)+' overdue':'',p.tasks.length?fmt(open.filter(c=>!c.overdue).length)+' upcoming':'',p.tasks.some(c=>['blocked','paused'].includes(c.state))?fmt(p.tasks.filter(c=>['blocked','paused'].includes(c.state)).length)+' blocked':'',p.tasks.length?fmt(p.tasks.length-open.length)+' submitted':'',p.lists.length?many(sum('companies'),'company row')+' and '+many(sum('contacts'),'contact row')+' in '+many(p.lists.length,'list'):''].filter(Boolean);
   return <article key={p.name} className="cx-person" data-person={p.name}><header><div><h3>{p.name}</h3><p className="cx-note">{facts.join(' · ')}</p></div><span className="cx-note">{many(p.tasks.length,'assignment')}{p.tasks.length?' · '+fmt(rows)+(target?' / '+fmt(target):'')+' prepared rows':''}</span></header>
    {short.length>0&&<div className="cx-scroll-x"><table className="cx-table" style={{minWidth:760}}><thead><tr><th>Client / Campaign</th><th>Due</th><th style={{width:'21%'}}>Prepared</th><th>Status</th><th>Next action</th></tr></thead><tbody>{short.map(c=>{const s=taskState(c),n=next(c);return <tr key={c.key}><td><strong>{c.clientName}</strong><small>{c.title} · {taskLabel(c)}</small></td><td style={{whiteSpace:'nowrap'}}>{shortDate(c.date)}</td><td>{taskAmount(c)}{c.benchmark!==null&&<div className="cx-meter"><i style={{width:share(c)+'%'}}/></div>}</td><td><span className={'cx-pill '+s.tone}>{s.label}</span></td><td><button type="button" className="cx-link" onClick={n.run} aria-label={n.label.replace(' ↗','')+': '+c.clientName+', '+taskLabel(c)}>{n.label}</button></td></tr>})}</tbody></table></div>}
    {chips.length>0&&<div className="cx-chips" style={{marginTop:11}} aria-label={'Lists by '+p.name} role="group">{chips.map(l=><button key={l.key} type="button" className="cx-chip" title={l.client+' · '+l.label} aria-label={'Open '+(l.ref.kind==='companies'?'company':'contact')+' list '+l.name+', '+l.client+', '+l.label} onClick={()=>onOpenList(l.ref,l.clientId,l.campaignId)}>{l.ref.kind==='companies'?'Companies':'Contacts'} · {l.name} · {l.label} · {fmt(l.count)} ↗</button>)}</div>}
    {(p.tasks.length>8||p.lists.length>8)&&<button type="button" className="cx-link" style={{marginTop:10}} onClick={()=>setAll(s=>{const n=new Set(s);if(!n.delete(p.name))n.add(p.name);return n})}>{full?'Show less':'Show all '+many(p.tasks.length,'delivery').replace('deliverys','deliveries')+' and '+many(p.lists.length,'list')}</button>}
   </article>})}</div>
  {!dataTools&&<p className="cx-note" style={{marginTop:12}}>Bridge, Outreach update and Reuse are COE team actions.</p>}
  {tool&&<Dialog label={TOOLS[tool]} title={TOOLS[tool]} wide onClose={()=>setTool('')}><StoryCoeData only={tool}/></Dialog>}
 </section>;
}
