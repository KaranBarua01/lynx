import {useEffect,useMemo,useState} from 'react';
import {listSheets} from './story-coe-sheets';
import {StoryCoeData} from './story-coe-data';
import {listContactLists,contactListsOff} from './story-coe-contact-lists';
import {SHEET_STATUS_LABEL,CONTACT_LIST_STATUS_LABEL,companyIdLine,type SheetSummary,type ContactListSummary} from '../operations/coe-cleaner-model';

const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
type Kind='companies'|'contacts';
type Stage=`companies:${SheetSummary['status']}`|`contacts:${ContactListSummary['status']}`;
const STAGES:{key:Stage;kind:Kind;label:string}[]=[
 {key:'companies:draft',kind:'companies',label:'Company lists · '+SHEET_STATUS_LABEL.draft},
 {key:'companies:contacts_found',kind:'companies',label:'Company lists · '+SHEET_STATUS_LABEL.contacts_found},
 {key:'contacts:draft',kind:'contacts',label:'Contact lists · '+CONTACT_LIST_STATUS_LABEL.draft},
 {key:'contacts:cleaned',kind:'contacts',label:'Contact lists · '+CONTACT_LIST_STATUS_LABEL.cleaned},
 {key:'contacts:submitted',kind:'contacts',label:'Contact lists · '+CONTACT_LIST_STATUS_LABEL.submitted}
];
const CHIP:Record<string,string>={draft:'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200',contacts_found:'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200',cleaned:'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100',submitted:'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',archived:'bg-muted text-muted-foreground'};
type Item={kind:'companies';s:SheetSummary}|{kind:'contacts';l:ContactListSummary};
const person=(i:Item)=>(i.kind==='companies'?i.s.prospectedBy:i.l.prospectedBy)||'Unknown';
const stageOf=(i:Item):Stage=>i.kind==='companies'?`companies:${i.s.status}`:`contacts:${i.l.status}`;
const text=(i:Item)=>i.kind==='companies'?i.s.name+' '+i.s.clientName+' '+i.s.prospectedBy+' '+(i.s.campaignId||''):i.l.name+' '+i.l.clientName+' '+i.l.prospectedBy+' '+(i.l.campaignId||'');

/** COE ATL/TL view of the team's research lists, both kinds: who is on which client and list,
 * and at which stage. Work in progress only: no scores or rankings. */
export function StoryCoeTeam({showDataActions,onOpenSheet,onOpenContactList}:{showDataActions:boolean;onOpenSheet:(s:SheetSummary)=>void;onOpenContactList?:(listId:number)=>void}){
 const [sheets,setSheets]=useState<SheetSummary[]|null>(null),[lists,setLists]=useState<ContactListSummary[]|null>(null),[off,setOff]=useState(false),[error,setError]=useState('');
 const [kind,setKind]=useState<Kind|''>(''),[stage,setStage]=useState<Stage|''>(''),[q,setQ]=useState('');
 useEffect(()=>{let live=true;
  listSheets(false).then(l=>{if(live)setSheets(l)}).catch(e=>{if(live){setSheets([]);setError(e instanceof Error?e.message:'Sheets unavailable')}});
  listContactLists({}).then(l=>{if(live)setLists(l)}).catch(e=>{if(live){setLists([]);if(contactListsOff(e))setOff(true);else setError(e instanceof Error?e.message:'Contact lists unavailable')}});
  return()=>{live=false}},[]);
 const items=useMemo<Item[]>(()=>[...(sheets||[]).map(s=>({kind:'companies' as const,s})),...(lists||[]).map(l=>({kind:'contacts' as const,l}))],[sheets,lists]);
 const counts=useMemo(()=>{const m=new Map<Stage,number>();for(const i of items)m.set(stageOf(i),(m.get(stageOf(i))||0)+1);return m},[items]);
 const people=useMemo(()=>{
  const want=q.trim().toLowerCase();
  const shown=items.filter(i=>(!kind||i.kind===kind)&&(!stage||stageOf(i)===stage)&&(!want||text(i).toLowerCase().includes(want)));
  const by=new Map<string,Item[]>();for(const i of shown){const k=person(i);by.set(k,[...(by.get(k)||[]),i])}
  return [...by.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
 },[items,kind,stage,q]);
 const loading=sheets===null||lists===null;
 return <section className="space-y-4" data-story-section="coe-team">
  <div className={panel}>
   <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">Team</h2><p className="text-xs text-muted-foreground">Who is working on which client and list, and where each list is. Company lists and contact lists together. Work in progress only: no scores or rankings.</p></div>
    <div className="flex flex-wrap items-end gap-2">
     <label className="grid gap-1 text-xs">Lists<select className={field} aria-label="List type" value={kind} onChange={e=>{setKind(e.target.value as Kind|'');setStage('')}}><option value="">Both kinds</option><option value="companies">Company lists</option><option value="contacts">Contact lists</option></select></label>
     <label className="grid gap-1 text-xs">Search person, client or campaign<input className={field} value={q} onChange={e=>setQ(e.target.value)} placeholder="e.g. Equimin"/></label>
    </div></div>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-6" role="group" aria-label="Lists by stage">
    <button type="button" aria-pressed={stage===''} onClick={()=>setStage('')} className={'rounded-xl border p-3 text-left '+(stage===''?'border-indigo-500':'border-border')}><span className="text-xs text-muted-foreground">All open lists</span><strong className="block text-2xl">{loading?'—':items.filter(i=>!kind||i.kind===kind).length}</strong></button>
    {STAGES.filter(s=>!kind||s.kind===kind).map(s=><button key={s.key} type="button" aria-pressed={stage===s.key} onClick={()=>setStage(stage===s.key?'':s.key)} className={'rounded-xl border p-3 text-left '+(stage===s.key?'border-indigo-500':'border-border')}><span className="text-xs text-muted-foreground">{s.label}</span><strong className="block text-2xl">{loading?'—':counts.get(s.key)||0}</strong></button>)}
   </div>
   {error&&<p role="alert" className="ss-error">{error}</p>}
   {off&&<p role="status" className="text-xs text-muted-foreground">Contact lists are not switched on yet; only company lists are shown.</p>}
   {loading?<p role="status" className="text-xs">Loading the team's lists…</p>:!people.length?<p className="text-xs text-muted-foreground">{items.length?'No lists match.':'No research lists yet. They appear here as soon as someone starts one.'}</p>:
   <ul className="space-y-2" data-team-people>{people.map(([who,list])=>{const clients=new Set(list.map(i=>i.kind==='companies'?i.s.clientId:i.l.clientId)).size,c=list.filter(i=>i.kind==='companies').length,p=list.length-c;
    return <li key={who} className="rounded-xl border border-border p-3"><div className="flex flex-wrap items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200" aria-hidden="true">{who.slice(0,1)}</span><strong>{who}</strong><span className="text-xs text-muted-foreground">{c} company list{c===1?'':'s'} · {p} contact list{p===1?'':'s'} · {clients} client{clients===1?'':'s'}</span></div>
    <div className="mt-2 flex flex-wrap gap-2">{list.map(i=>i.kind==='companies'
     ?<button key={'s'+i.s.sheetId} type="button" className={'rounded-xl px-3 py-1.5 text-xs font-semibold '+CHIP[i.s.status]} title={companyIdLine(i.s.name,i.s.companyIds)} aria-label={'Open company list '+i.s.name+', '+i.s.clientName+', '+SHEET_STATUS_LABEL[i.s.status]+', by '+who} onClick={()=>onOpenSheet(i.s)}>Companies · {i.s.clientName} · {SHEET_STATUS_LABEL[i.s.status]} · {i.s.companyCount}</button>
     :<button key={'c'+i.l.listId} type="button" className={'rounded-xl px-3 py-1.5 text-xs font-semibold '+CHIP[i.l.status]} title={i.l.name} disabled={!onOpenContactList} aria-label={'Open contact list '+i.l.name+', '+i.l.clientName+', '+CONTACT_LIST_STATUS_LABEL[i.l.status]+', by '+who} onClick={()=>onOpenContactList?.(i.l.listId)}>Contacts · {i.l.clientName} · {CONTACT_LIST_STATUS_LABEL[i.l.status]} · {i.l.contactCount}</button>)}</div></li>})}</ul>}
  </div>
  {showDataActions?<StoryCoeData/>:<p className="text-xs text-muted-foreground">Bridge, Outreach update and Reuse are COE team actions.</p>}
 </section>;
}
