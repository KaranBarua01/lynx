import {OgMetricStrip,OgMetric,OgFocusLine} from '@/features/lynx-og/core-work'
import {useMemo,useState} from 'react'
import {Link,useParams} from 'react-router-dom'
import {ArrowLeft,ArrowRight,BarChart3,BookOpenText,CalendarDays,CheckCircle2,ShieldAlert,Target} from 'lucide-react'
import {normalizeApproval,normalizeMeetingOutcome,outcomePillText,recordsForSdr,summarizeSdr,
 type QboInsightRecord,type StaffMember} from './model'
import type {InsightsSnapshot} from './demo'
import {Avatar,DataGuard,InsightsShell,PanelHeading,RecordDrawer,StatusPill,
 card,pct,asDay,useInsightsPeriod} from './shell'
type Tab='records'|'approvals'|'conversations'
const sampleToday=(month:string)=>month==='2026-11'?'2026-11-10':'2026-10-31'
const tabs:[Tab,string,string][]=[
 ['records','QBO & meetings','Every source record'],
 ['approvals','Approval reviews','Approved / rejected / unrecorded'],
 ['conversations','What they spoke','Stored call summaries'],
]
function sourceRows(records:QboInsightRecord[],today:string,onOpen:(r:QboInsightRecord)=>void){
 if(!records.length)return <div className="p-10 text-center text-sm text-slate-500">No records match the selected filters.</div>
 return <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left"><thead><tr className="border-b border-slate-100 bg-[#f9fafc] text-[10px] uppercase tracking-wider text-slate-400">
 <th className="px-5 py-3">Response ID / date</th><th className="px-4 py-3">Prospect / company</th><th className="px-4 py-3">QBO</th>
 <th className="px-4 py-3">Approval</th><th className="px-4 py-3">Meeting outcome</th><th className="px-4 py-3">Details</th></tr></thead><tbody className="divide-y divide-slate-100">
 {records.map(r=><tr key={r.id} className="group hover:bg-indigo-50/40"><td className="px-5 py-3.5"><button type="button" onClick={()=>onOpen(r)} className="text-left text-xs font-bold text-indigo-600 hover:underline">{r.id}</button><p className="mt-1 text-[11px] text-slate-400">Achieved {asDay(r.achievement_date)}</p></td>
 <td className="px-4 py-3.5"><p className="text-xs font-semibold text-[#283650]">{r.company_name||'Not recorded'}</p><p className="mt-1 text-[11px] text-slate-400">{r.prospect_name||'Unknown'} · {r.account||'Unmapped client'}</p></td>
 <td className="px-4 py-3.5"><StatusPill kind={r.qbo.toLowerCase() as 'meeting'|'nda'|'rfq'}/>{r.qbo==='Meeting'&&<p className="mt-1.5 text-[10px] text-slate-400">Actual: {asDay(r.actual_date)}</p>}</td>
 <td className="px-4 py-3.5">{r.qbo==='Meeting'?<StatusPill kind={normalizeApproval(r.approved)}/>:<span className="text-xs text-slate-400">Not applicable</span>}</td>
 <td className="px-4 py-3.5">{r.qbo==='Meeting'?<StatusPill kind={normalizeMeetingOutcome(r.verdict,r.event,r.actual_date,today)} text={outcomePillText(normalizeMeetingOutcome(r.verdict,r.event,r.actual_date,today),r)}/>:<span className="text-xs text-slate-400">Not applicable</span>}</td>
 <td className="px-4 py-3.5"><button type="button" onClick={()=>onOpen(r)} className="inline-flex items-center gap-1 rounded-lg bg-[#eff0ff] px-3 py-2 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-100">View <ArrowRight className="h-3.5 w-3.5"/></button></td></tr>)}</tbody></table></div>
}
function Profile({snapshot,person}:{snapshot:InsightsSnapshot;person:StaffMember}){
 const {month,link}=useInsightsPeriod(),today=sampleToday(month)
 const stats=useMemo(()=>summarizeSdr(person,snapshot.records,month,today),[person,snapshot,month,today])
 const records=useMemo(()=>recordsForSdr(person,snapshot.records,month),[person,snapshot,month])
 const [tab,setTab]=useState<Tab>('records'),[kindFilter,setKindFilter]=useState('all')
 const [decisionFilter,setDecisionFilter]=useState('all'),[selected,setSelected]=useState<QboInsightRecord|null>(null)
 const filtered=records.filter(r=>{
  if(tab==='approvals'&&r.qbo!=='Meeting')return false
  if(tab==='conversations'&&!r.call_summary?.trim())return false
  if(tab==='approvals'&&kindFilter==='all')return true
  if(kindFilter!=='all'&&r.qbo!==kindFilter)return false
  if(decisionFilter!=='all'&&normalizeApproval(r.approved)!==decisionFilter)return false
  return true
 })
 const accountStats=[...new Set(records.map(r=>r.account).filter(Boolean))].map(name=>({name:name!,count:records.filter(r=>r.account===name).length})).sort((a,b)=>b.count-a.count).slice(0,5)
 return <InsightsShell title={'SDR Profile / '+person.name} eyebrow="SDR WORKSPACE / PERSON INTELLIGENCE">
  <div className="flex flex-wrap items-center justify-between gap-2"><Link to={link('/Insights/sdrs')} className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline"><ArrowLeft className="h-4 w-4"/> Back to SDR directory</Link><span className="rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-700">Source-level inspection · Read only</span></div>
  <section className={card+' og-person-summary mt-5 overflow-hidden'}><div className="og-person-band" aria-hidden="true"/><div className="flex flex-wrap items-center gap-5 px-6 pb-6"><div className="-mt-6 rounded-[22px] border-4 border-white bg-white"><Avatar person={person} size="lg"/></div><div className="min-w-0 flex-1 pt-4"><h2 className="text-[26px] font-bold tracking-tight text-[#1a2744]">{person.name}</h2><p className="mt-1 text-xs text-slate-500">Sales Development Representative · {person.email}</p><div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-600"><span className="rounded-lg bg-slate-100 px-2.5 py-1.5">ATL: <strong>{person.atl}</strong></span><span className="rounded-lg bg-slate-100 px-2.5 py-1.5">{person.teamLead||'Team lead not mapped'}</span><span className="rounded-lg bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-700">Active (example)</span></div></div>
   <div className="pt-4 text-right"><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Clients with QBO activity</p><strong className="mt-1 block text-3xl text-[#1c2945]">{stats.accounts}</strong></div></div></section>
  <OgFocusLine>Individual production</OgFocusLine><OgMetricStrip label="SDR performance and outcomes">
  <OgMetric label="Total QBOs" value={String(stats.total)} detail={stats.meetings+' meetings · '+stats.ndas+' NDAs · '+stats.rfqs+' RFQs'} icon={<BarChart3 className="h-4 w-4"/>}/>
   <OgMetric label="Approval decisions" value={pct(stats.approvalRate)} detail={stats.approved+' approved · '+stats.rejected+' rejected · '+stats.unrecorded+' unrecorded'} icon={<CheckCircle2 className="h-4 w-4"/>}/>
   <OgMetric label="Meeting show rate" value={pct(stats.showRate)} detail={stats.show+' shows · '+stats.noShow+' no shows (known outcomes only)'} icon={<CalendarDays className="h-4 w-4"/>}/>
   <OgMetric label="Review attention" value={String(stats.rejected+stats.unrecorded)} detail={stats.rejected+' rejected · '+stats.unrecorded+' unrecorded; no reason inferred'} icon={<ShieldAlert className="h-4 w-4"/>}/>
  </OgMetricStrip>
  <OgFocusLine>Activity & targets</OgFocusLine><div className="og-performance-grid grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(300px,.7fr)]">
   <section className={card+' p-6'}><PanelHeading title="Activity & outcome breakdown" subtitle="Independent record and attendance measures"/>
    <div className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-4">{[
     ['Meeting QBOs',stats.meetings,'text-indigo-700'],['Approved',stats.approved,'text-emerald-700'],
     ['Rejected',stats.rejected,'text-rose-700'],['Pending review',stats.unrecorded,'text-amber-700'],
    ].map(([label,value,color])=><div key={String(label)}><p className={'text-2xl font-bold '+color}>{value}</p><p className="mt-1 text-[11px] text-slate-500">{label}</p></div>)}</div>
    <div className="mt-6 border-t border-slate-100 pt-5"><p className="text-xs font-semibold text-[#283650]">Meeting lifecycle (raw QFR fields)</p><div className="mt-3 flex flex-wrap gap-2">{([
     ['show',stats.show],['no_show',stats.noShow],['cancelled',stats.cancelled],['rescheduled',stats.rescheduled],['unresolved',stats.unresolved]
    ] as const).map(([status,count])=><div key={status} className="flex items-center gap-2 rounded-lg border border-slate-100 px-2.5 py-2"><StatusPill kind={status}/><b className="text-xs">{count}</b></div>)}</div>
    <p className="mt-3 text-[11px] leading-5 text-slate-500">Upcoming meetings: {stats.scheduledFuture}. Future dates, cancellations, reschedules and unresolved events are excluded from the Show / No Show denominator.</p></div>
   </section>
   <section className={card+' p-6'}><PanelHeading title="Pace & targets" subtitle="Current month · verified-source policy" action={<Target className="h-5 w-5 text-indigo-500"/>}/>
    <div className="mt-5 rounded-xl border border-dashed border-indigo-200 bg-indigo-50/40 p-4"><p className="text-xs font-bold text-[#3a4194]">Monthly target not configured</p><p className="mt-2 text-xs leading-5 text-slate-600">Actual QBOs: {stats.total}. A goal-attainment percentage, required daily pace and projection will appear only after an approved target calendar is connected.</p></div>
    <p className="mt-5 text-[11px] text-slate-500">No targets are inferred from past activity.</p>
   </section>
  </div>
  <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,.65fr)]">
   <section className={card+' overflow-hidden'}><div className="border-b border-slate-100 p-5 sm:p-6"><PanelHeading title="QBO activity & conversation evidence" subtitle="Select a record to inspect what was discussed, decision status and details."/>
    <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="SDR profile sections">{tabs.map(([id,label])=><button role="tab" key={id} type="button" aria-selected={tab===id} onClick={()=>{setTab(id);setKindFilter('all');setDecisionFilter('all')}} className={'rounded-lg px-3.5 py-2 text-xs font-semibold transition '+(tab===id?'bg-[#5654cb] text-white':'bg-[#f1f3f9] text-slate-600 hover:bg-[#e8eaf5]')}>{label}</button>)}</div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-[11px] text-slate-400">{filtered.length} records displayed · {month} · QBO achievement date</p><div className="flex flex-wrap gap-2">
     <select aria-label="Filter QBO type" value={kindFilter} onChange={e=>setKindFilter(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600"><option value="all">All QBO types</option><option value="Meeting">Meetings</option><option value="NDA">NDA</option><option value="RFQ">RFQ</option></select>
     <select aria-label="Filter approval decision" value={decisionFilter} onChange={e=>setDecisionFilter(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600"><option value="all">All decisions</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="unrecorded">Unrecorded</option></select>
    </div></div></div>
    {tab!=='conversations'?sourceRows(filtered,today,setSelected):<div className="divide-y divide-slate-100">{filtered.map(r=><article key={r.id} className="p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-bold text-[#263650]">{r.company_name}</p><p className="mt-1 text-[11px] text-slate-400">{r.prospect_name} · {r.id} · {asDay(r.achievement_date)}</p></div><StatusPill kind={normalizeApproval(r.approved)}/></div><p className="mt-3 line-clamp-4 text-[13px] leading-6 text-slate-600">{r.call_summary}</p><button type="button" onClick={()=>setSelected(r)} className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-600">Open complete source summary <ArrowRight className="h-3.5 w-3.5"/></button></article>)}{!filtered.length&&<div className="p-10 text-center text-xs text-slate-500">No summaries are recorded for this filter.</div>}</div>}
   </section>
   <aside className="space-y-5">
    <section className={card+' p-6'}><PanelHeading title="Active client mix" subtitle="Accounts appearing in QBO records"/><div className="mt-5 space-y-4">{accountStats.map(a=><div key={a.name}><div className="flex justify-between gap-3 text-xs"><span className="max-w-[230px] truncate text-slate-600">{a.name}</span><strong>{a.count}</strong></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div style={{width:(a.count/Math.max(stats.total,1)*100)+'%'}} className="h-full rounded-full bg-[#7773e5]"/></div></div>)}</div></section>
    <section className={card+' p-6'}><PanelHeading title="Evidence policy" action={<BookOpenText className="h-5 w-5 text-indigo-500"/>}/><p className="mt-4 text-xs leading-6 text-slate-600">The <strong>What they spoke</strong> view is based on the QFR <code>call_summary</code> field. It is not a verbatim recording or independent AI interpretation.</p><p className="mt-3 text-xs leading-6 text-slate-600">Rejection reasons, approvals by whom, and transcript access require separately verified fields and permissions.</p><p className="mt-3 text-[11px] text-slate-400">All records on this page are fictional examples.</p></section>
   </aside>
  </div>
  <RecordDrawer record={selected} onClose={()=>setSelected(null)} today={today}/>
 </InsightsShell>
}
export function SdrProfilePage(){
 const {sdrId}=useParams()
 return <DataGuard>{snapshot=>{
  const person=snapshot.people.find(p=>p.id===sdrId)
  if(!person)return <InsightsShell title="SDR not found"><div className={card+' p-8'}><p className="text-sm text-slate-700">No verified SDR exists for this URL.</p><Link to="/Insights/sdrs" className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-indigo-600"><ArrowLeft className="h-4 w-4"/>Return to directory</Link></div></InsightsShell>
  return <Profile snapshot={snapshot} person={person}/>
 }}</DataGuard>
}
