import {OgFocusLine,OgToolbar} from '@/features/lynx-og/core-work'
import {useMemo,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowRight,CalendarDays,ChevronRight,Layers3,Search,ShieldAlert} from 'lucide-react'
import {buildInsightsOverview,monthRecords,normalizeApproval,normalizeMeetingOutcome,outcomePillText,type QboInsightRecord} from './model'
import type {InsightsSnapshot} from './demo'
import {Avatar,DataGuard,InsightsShell,PanelHeading,RecordDrawer,StatusPill,card,pct,asDay,useInsightsPeriod} from './shell'
const todayFor=(month:string)=>month==='2026-11'?'2026-11-10':'2026-10-31'
export function AtlClustersInsightsPage(){
 return <DataGuard>{snapshot=><ClusterDirectory snapshot={snapshot}/>}</DataGuard>
}
function ClusterDirectory({snapshot}:{snapshot:InsightsSnapshot}){
 const {month,link}=useInsightsPeriod()
 const stats=useMemo(()=>buildInsightsOverview(snapshot.people,snapshot.records,month,todayFor(month)),[snapshot,month])
 const atls=[...new Set(snapshot.people.map(p=>p.atl))]
 const [selected,setSelected]=useState<string|null>(null)
 const active=selected&&atls.includes(selected)?selected:atls[0]
 const members=stats.sdrs.filter(s=>s.sdr.atl===active)
 const groups=atls.map(name=>{
  const sdrs=stats.sdrs.filter(s=>s.sdr.atl===name)
  return {name,sdrs,qbo:sdrs.reduce((n,s)=>n+s.total,0),approved:sdrs.reduce((n,s)=>n+s.approved,0),
    rejected:sdrs.reduce((n,s)=>n+s.rejected,0),meetings:sdrs.reduce((n,s)=>n+s.meetings,0)}
 })
 const focus=groups.find(x=>x.name===active)!
 return <InsightsShell title="ATL Clusters" eyebrow="TEAM STRUCTURE / SDR INTELLIGENCE">
  <p className="text-[11px] font-bold uppercase tracking-widest text-indigo-500">THE TEAM BEHIND THE NUMBERS</p>
  <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#1d2945]">ATL cluster intelligence</h2><p className="mt-2 text-sm text-slate-500">Select an ATL to compare team QBO production, outcomes and the SDRs contributing to that cluster.</p>
  <OgFocusLine aside={groups.length+' clusters'}>Cluster selection</OgFocusLine><div className="og-cluster-grid grid gap-3 md:grid-cols-3">{groups.map(g=><button key={g.name} type="button" onClick={()=>setSelected(g.name)} aria-pressed={active===g.name} className={'og-cluster-choice rounded-2xl border p-6 text-left shadow-sm transition hover:-translate-y-0.5 '+(active===g.name?'border-indigo-400 bg-[#f1f0ff] shadow-indigo-100':'border-[#e6e9f2] bg-white')}><div className="flex items-start justify-between"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-indigo-600"><Layers3 className="h-5 w-5"/></span><ChevronRight className="h-4 w-4 text-indigo-500"/></div><p className="mt-5 text-[15px] font-bold text-[#22314e]">{g.name}</p><p className="mt-1 text-xs text-slate-500">{g.sdrs.length} SDRs assigned in example roster</p><div className="mt-5 flex items-end justify-between border-t border-indigo-100 pt-4"><div><span className="text-[10px] text-slate-500">QBOs in period</span><strong className="block text-[28px] text-[#1d2945]">{g.qbo}</strong></div><span className="text-right text-xs font-semibold text-emerald-700">{g.approved} approved<span className="block text-[10px] font-normal text-slate-500">{g.rejected} rejected</span></span></div></button>)}</div>
  <OgFocusLine>Selected cluster evidence</OgFocusLine><div className={card+' mt-6 overflow-hidden'}><div className="border-b border-slate-100 p-6"><PanelHeading title={active+' · SDR performance'} subtitle="Click an SDR to open meetings, approval history and conversation summaries." action={<div className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-600">{focus.meetings} meeting QBOs</div>}/></div><div className="divide-y divide-slate-100">{members.map(s=><Link key={s.sdr.id} to={link('/Insights/sdr/'+s.sdr.id)} className="flex flex-wrap items-center gap-4 px-6 py-4 transition hover:bg-indigo-50/40"><Avatar person={s.sdr}/><div className="min-w-[160px] flex-1"><strong className="block text-sm text-[#20304c]">{s.sdr.name}</strong><span className="mt-1 block text-xs text-slate-500">{s.accounts} active QBO accounts</span></div><div className="min-w-[72px] text-right"><strong className="block text-lg text-[#1e2a47]">{s.total}</strong><span className="text-[10px] text-slate-500">QBOs</span></div><div className="min-w-[84px] text-right"><strong className="block text-base text-emerald-700">{pct(s.approvalRate)}</strong><span className="text-[10px] text-slate-500">Approvals</span></div><div className="min-w-[84px] text-right"><strong className="block text-base text-[#20304c]">{pct(s.showRate)}</strong><span className="text-[10px] text-slate-500">Show rate</span></div><ArrowRight className="h-5 w-5 text-indigo-500"/></Link>)}</div></div>
  <div className="mt-5 flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50 p-4 text-[11px] leading-5 text-amber-800"><ShieldAlert className="h-4 w-4 shrink-0"/>The example roster is fictional. In production, cluster membership must be joined to verified employee IDs and historical ATL assignment dates; historical QBO credits must not move with a current reassignment.</div>
 </InsightsShell>
}
export function MeetingsInsightsPage(){
 return <DataGuard>{snapshot=><MeetingsDirectory snapshot={snapshot}/>}</DataGuard>
}
function MeetingsDirectory({snapshot}:{snapshot:InsightsSnapshot}){
 const {month,link}=useInsightsPeriod(),today=todayFor(month)
 const rows=useMemo(()=>monthRecords(snapshot.records,month).filter(r=>r.qbo==='Meeting')
  .sort((a,b)=>(b.actual_date||'').localeCompare(a.actual_date||'') || b.id.localeCompare(a.id)),[snapshot,month])
 const [term,setTerm]=useState(''),[outcome,setOutcome]=useState('all'),[decision,setDecision]=useState('all'),[active,setActive]=useState<QboInsightRecord|null>(null)
 const visible=rows.filter(r=>{
  const state=normalizeMeetingOutcome(r.verdict,r.event,r.actual_date,today)
  const approval=normalizeApproval(r.approved)
  return (outcome==='all'||outcome===state) &&
    (decision==='all'||decision===approval) &&
    (!term||[r.company_name,r.account,r.prospect_name,r.id].some(x=>x?.toLowerCase().includes(term.toLowerCase())))
 })
 return <InsightsShell title="Meeting Records" eyebrow="ACTUAL DATES / SOURCE EVIDENCE">
  <p className="text-[11px] font-bold uppercase tracking-widest text-indigo-500">MEETING TRACEABILITY</p><h2 className="mt-2 text-3xl font-bold tracking-tight text-[#1d2945]">Meeting intelligence</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">Review every meeting QBO by its <strong>actual meeting date</strong>. Open a Response ID to inspect the saved call summary and raw approval, verdict and event fields.</p>
  <OgFocusLine aside={visible.length+' matching records'}>Meeting filters</OgFocusLine>
  <OgToolbar label="Meeting record filters"><div className="og-report-toolbar-row"><div className="flex flex-wrap gap-2"><label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-500"><Search className="h-4 w-4"/><span className="sr-only">Search meeting records</span><input value={term} onChange={e=>setTerm(e.target.value)} placeholder="Company, client, ID…" className="w-[150px] bg-transparent outline-none"/></label><select aria-label="Meeting outcome filter" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="all">All outcomes</option><option value="show">Show</option><option value="no_show">No show</option><option value="cancelled">Cancelled</option><option value="rescheduled">Rescheduled</option><option value="unresolved">Unresolved</option></select><select aria-label="Approval filter" value={decision} onChange={e=>setDecision(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"><option value="all">All approvals</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="unrecorded">Unrecorded</option></select></div><button type="button" className="rounded-lg border px-3 py-2 text-xs font-semibold" onClick={()=>{setTerm('');setOutcome('all');setDecision('all')}}>Reset filters</button></div></OgToolbar>
  <OgFocusLine>Source register</OgFocusLine><section className={card+' overflow-hidden'}><div className="p-5 sm:p-6 border-b"><PanelHeading title="Meeting register" subtitle={visible.length+' records match your filters'}/></div>
  <div className="overflow-x-auto"><table className="w-full min-w-[880px] text-left"><thead><tr className="border-b border-slate-100 bg-[#f9fafc] text-[10px] uppercase tracking-wider text-slate-400"><th className="px-6 py-3">Actual meeting date</th><th className="px-4 py-3">Prospect & company</th><th className="px-4 py-3">SDR / ATL</th><th className="px-4 py-3">Approval</th><th className="px-4 py-3">Outcome</th><th className="px-4 py-3">Source</th></tr></thead><tbody className="divide-y divide-slate-100">{visible.map(r=>{
   const person=snapshot.people.find(p=>p.email.toLowerCase()===r.email?.toLowerCase())
   return <tr key={r.id} className="hover:bg-indigo-50/40"><td className="px-6 py-4"><span className="flex items-center gap-2 text-xs font-semibold text-slate-700"><CalendarDays className="h-4 w-4 text-indigo-500"/>{asDay(r.actual_date)}</span><p className="mt-1 text-[11px] text-slate-400">QBO: {asDay(r.achievement_date)}</p></td><td className="px-4 py-4"><strong className="block text-xs text-[#293754]">{r.company_name}</strong><span className="mt-1 block text-[11px] text-slate-400">{r.prospect_name} · {r.account}</span></td><td className="px-4 py-4">{person?<Link to={link('/Insights/sdr/'+person.id)} className="text-xs font-semibold text-indigo-600 hover:underline">{person.name}</Link>:<span className="text-xs text-amber-600">Unmapped SDR</span>}<p className="mt-1 text-[11px] text-slate-400">{r.atl||'No ATL'}</p></td><td className="px-4 py-4"><StatusPill kind={normalizeApproval(r.approved)}/></td><td className="px-4 py-4"><StatusPill kind={normalizeMeetingOutcome(r.verdict,r.event,r.actual_date,today)} text={outcomePillText(normalizeMeetingOutcome(r.verdict,r.event,r.actual_date,today),r)}/></td><td className="px-4 py-4"><button type="button" onClick={()=>setActive(r)} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-600">#{r.id} <ArrowRight className="h-3.5 w-3.5"/></button></td></tr>
  })}</tbody></table>{visible.length===0&&<div className="p-10 text-center text-xs text-slate-500">No meeting records match these filters.</div>}</div></section>
  <p className="mt-5 text-[11px] leading-5 text-slate-500">Achievement date measures QBO credit. Actual date measures meeting scheduling. These are intentionally different fields.</p>
  <RecordDrawer record={active} onClose={()=>setActive(null)} today={today}/>
 </InsightsShell>
}
