import {useEffect,useMemo,useState} from 'react';
import {listSheets} from './story-coe-sheets';
import {StoryCoeData} from './story-coe-data';
import {SHEET_STATUS_LABEL,companyIdLine,type SheetSummary} from '../operations/coe-cleaner-model';

const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const STAGES:SheetSummary['status'][]=['draft','contacts_found','cleaned'];
const CHIP:Record<SheetSummary['status'],string>={draft:'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200',contacts_found:'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200',cleaned:'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',archived:'bg-muted text-muted-foreground'};

/** COE ATL/TL view of the team's company sheets: who is on which client and sheet, and at
 * which stage. Work in progress only: no scores or rankings. */
export function StoryCoeTeam({showDataActions,onOpenSheet}:{showDataActions:boolean;onOpenSheet:(s:SheetSummary)=>void}){
 const [sheets,setSheets]=useState<SheetSummary[]|null>(null),[error,setError]=useState(''),[stage,setStage]=useState<SheetSummary['status']|''>(''),[q,setQ]=useState('');
 useEffect(()=>{let live=true;listSheets(false).then(l=>{if(live)setSheets(l)}).catch(e=>{if(live){setSheets([]);setError(e instanceof Error?e.message:'Sheets unavailable')}});return()=>{live=false}},[]);
 const counts=useMemo(()=>Object.fromEntries(STAGES.map(s=>[s,(sheets||[]).filter(x=>x.status===s).length])) as Record<string,number>,[sheets]);
 const people=useMemo(()=>{
  const list=(sheets||[]).filter(s=>(!stage||s.status===stage)&&(!q||(s.name+' '+s.clientName+' '+s.prospectedBy+' '+(s.campaignId||'')).toLowerCase().includes(q.toLowerCase())));
  const by=new Map<string,SheetSummary[]>();for(const s of list){const k=s.prospectedBy||'Unknown';by.set(k,[...(by.get(k)||[]),s])}
  return [...by.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
 },[sheets,stage,q]);
 return <section className="space-y-4" data-story-section="coe-team">
  <div className={panel}>
   <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">Team</h2><p className="text-xs text-muted-foreground">Who is working on which client and sheet, and where each sheet is. Work in progress only: no scores or rankings.</p></div>
    <label className="grid gap-1 text-xs">Search person, client or campaign<input className={field} value={q} onChange={e=>setQ(e.target.value)} placeholder="e.g. Equimin"/></label></div>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Sheets by stage">
    <button type="button" aria-pressed={stage===''} onClick={()=>setStage('')} className={'rounded-xl border p-3 text-left '+(stage===''?'border-indigo-500':'border-border')}><span className="text-xs text-muted-foreground">All open sheets</span><strong className="block text-2xl">{sheets?sheets.length:'—'}</strong></button>
    {STAGES.map(s=><button key={s} type="button" aria-pressed={stage===s} onClick={()=>setStage(stage===s?'':s)} className={'rounded-xl border p-3 text-left '+(stage===s?'border-indigo-500':'border-border')}><span className="text-xs text-muted-foreground">{SHEET_STATUS_LABEL[s]}</span><strong className="block text-2xl">{sheets?counts[s]:'—'}</strong></button>)}
   </div>
   {error&&<p role="alert" className="ss-error">{error}</p>}
   {sheets===null?<p role="status" className="text-xs">Loading the team's sheets…</p>:!people.length?<p className="text-xs text-muted-foreground">{sheets.length?'No sheets match.':'No company sheets yet. They appear here as soon as someone starts one.'}</p>:
   <ul className="space-y-2">{people.map(([person,list])=><li key={person} className="rounded-xl border border-border p-3"><div className="flex flex-wrap items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200" aria-hidden="true">{person.slice(0,1)}</span><strong>{person}</strong><span className="text-xs text-muted-foreground">{list.length} sheet{list.length===1?'':'s'} · {new Set(list.map(s=>s.clientId)).size} client{new Set(list.map(s=>s.clientId)).size===1?'':'s'}</span></div>
    <div className="mt-2 flex flex-wrap gap-2">{list.map(s=><button key={s.sheetId} type="button" className={'rounded-xl px-3 py-1.5 text-xs font-semibold '+CHIP[s.status]} title={companyIdLine(s.name,s.companyIds)} aria-label={'Open '+s.name+', '+s.clientName+', '+SHEET_STATUS_LABEL[s.status]+', by '+person} onClick={()=>onOpenSheet(s)}>{s.clientName} · {SHEET_STATUS_LABEL[s.status]} · {s.companyCount} companies</button>)}</div></li>)}</ul>}
  </div>
  {showDataActions?<StoryCoeData/>:<p className="text-xs text-muted-foreground">Bridge, Outreach update and Reuse are COE team actions.</p>}
 </section>;
}
