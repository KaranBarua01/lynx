import {useState,useEffect,type ReactNode} from 'react'
import {Link,useLocation,useSearchParams} from 'react-router-dom'
import {Activity,ArrowLeftRight,Building2,CalendarDays,ChevronDown,LayoutDashboard,
 ShieldCheck,UsersRound,PhoneCall,X} from 'lucide-react'
import type {LucideIcon} from 'lucide-react'
import {normalizeApproval,normalizeMeetingOutcome,outcomePillText,type QboInsightRecord,type StaffMember} from './model'
import {useInsightsSnapshot,invalidateInsightsCache} from './data'
import {useOgShell} from '../lynx-og/shell'
import {InsightsLogin} from './login'
import {readPilotScope,clearPilotScope} from './pilot-workspace'
import {SAGI_CALLING_ROUTE,isSagiCallingRoute,isPeopleClusterRoute} from '../sagi/route'

const navigation:{label:string;to:string;icon:LucideIcon;match:(p:string)=>boolean}[]=[
 {label:'General leaderboard',to:'/Insights',icon:LayoutDashboard,match:p=>p==='/insights'},
 {label:'Management overview',to:'/Insights/management',icon:ShieldCheck,match:p=>p==='/insights/management'},
 {label:'Compare & forecast',to:'/Insights/compare',icon:ArrowLeftRight,match:p=>p==='/insights/compare'||p==='/insights/pace'},
 {label:'Client intelligence',to:'/Insights/clients',icon:Building2,match:p=>p==='/insights/clients'||p.startsWith('/insights/client/')},
 {label:'People & clusters',to:'/Insights/sdrs',icon:UsersRound,match:p=>isPeopleClusterRoute(p)},
 {label:'Calling Insights',to:SAGI_CALLING_ROUTE,icon:PhoneCall,match:p=>isSagiCallingRoute(p)},
]
export function useInsightsPeriod(){
 const [params,setParams]=useSearchParams()
 const month=params.get('period')==='2026-10'?'2026-10':'2026-11'
 const label=month==='2026-11'?'November 2026':'October 2026'
 const sample=params.get('sample')==='1'||import.meta.env.VITE_ATL_SYNTHETIC_PREVIEW==='true'
 const link=(path:string)=>path+'?period='+month+(sample?'&sample=1':'')
 function setMonth(next:string){setParams({period:next,...(sample?{sample:'1'}:{})})}
 return {month,label,link,setMonth,sample}
}
export function useInsightsView(){
 const data=useInsightsSnapshot()
 const period=useInsightsPeriod()
 const today=data.snapshot?.demo?(period.month==='2026-11'?'2026-11-10':'2026-10-31'):new Date().toISOString().slice(0,10)
 return {...data,...period,today}
}
export function Avatar({person,size='md'}:{person:StaffMember;size?:'sm'|'md'|'lg'}){
 const initials=person.name.split(' ').filter(Boolean).slice(0,2).map(x=>x[0]?.toUpperCase()).join('')
 const dim=size==='lg'?'h-16 w-16 text-xl':size==='sm'?'h-9 w-9 text-xs':'h-11 w-11 text-sm'
 return <div className={'inline-flex shrink-0 items-center justify-center rounded-2xl font-semibold text-white shadow-sm '+dim}
   style={{background:person.avatarColor||'#5365b5'}} aria-label={'Avatar for '+person.name}>{initials}</div>
}
export const fmt=(n:number)=>n.toLocaleString('en-IN')
export const pct=(n:number|null)=>n===null?'N/A':n+'%'
export const asDay=(v:string|null|undefined)=>v?new Date(v+'T12:00:00Z').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}):'Not recorded'
export const card='og-performance-card rounded-2xl border border-[#e6e9f2] bg-white shadow-[0_4px_20px_rgba(20,31,61,0.035)]'
export const heading='text-[#1b2742]'
export function StatusPill({kind,text}:{kind:'approved'|'rejected'|'unrecorded'|'show'|'no_show'|'cancelled'|'rescheduled'|'unresolved'|'meeting'|'nda'|'rfq';text?:string}){
 const themes:Record<string,string>={
  approved:'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejected:'bg-rose-50 text-rose-700 border-rose-200',
  unrecorded:'bg-amber-50 text-amber-700 border-amber-200',
  show:'bg-emerald-50 text-emerald-700 border-emerald-200',
  no_show:'bg-rose-50 text-rose-700 border-rose-200',
  cancelled:'bg-slate-100 text-slate-700 border-slate-200',
  rescheduled:'bg-sky-50 text-sky-700 border-sky-200',
  unresolved:'bg-amber-50 text-amber-700 border-amber-200',
  meeting:'bg-indigo-50 text-indigo-700 border-indigo-200',
  nda:'bg-violet-50 text-violet-700 border-violet-200',
  rfq:'bg-cyan-50 text-cyan-700 border-cyan-200',
 }
 const labels:Record<string,string>={
  approved:'Approved',rejected:'Rejected',unrecorded:'Not recorded',show:'Show',
  no_show:'No show',cancelled:'Cancelled',rescheduled:'Rescheduled',unresolved:'Unresolved',
  meeting:'Meeting',nda:'NDA',rfq:'RFQ',
 }
 return <span className={'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold '+(themes[kind]??themes.unrecorded)}>
  <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70"/>{text||labels[kind]}</span>
}
export function MetricCard({title,value,subtitle,icon:Icon,accent='indigo'}:{title:string;value:string;subtitle:string;icon:LucideIcon;accent?:'indigo'|'emerald'|'orange'|'sky'}){
 const bg={indigo:'bg-indigo-50 text-indigo-600',emerald:'bg-emerald-50 text-emerald-600',orange:'bg-amber-50 text-amber-700',sky:'bg-sky-50 text-sky-700'}
 return <article className={card+' p-5 sm:p-6'}><div className="flex items-start justify-between gap-3"><p className="text-xs font-medium text-slate-500">{title}</p><span className={'rounded-xl p-2.5 '+bg[accent]}><Icon className="h-[18px] w-[18px]"/></span></div><p className="mt-1 text-[32px] font-bold tracking-tight text-[#192440]">{value}</p><p className="mt-1 text-[11px] leading-5 text-slate-500">{subtitle}</p></article>
}
export function PanelHeading({title,subtitle,action}:{title:string;subtitle?:string;action?:ReactNode}){
 return <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="og-report-panel-heading text-[16px] font-bold tracking-tight text-[#1c2742]">{title}</h2>{subtitle&&<p className="mt-1 text-xs leading-5 text-slate-500">{subtitle}</p>}</div>{action}</div>
}
export function InsightsShell({children,title='Insights',eyebrow='WORKFORCE INTELLIGENCE'}:{children:ReactNode;title?:string;eyebrow?:string}){
 const location=useLocation(), {month,label,setMonth,link,sample}=useInsightsPeriod()
 const pilotScope=sample?readPilotScope():null
 const shell=useOgShell()
 const nav=sample?navigation:navigation.filter(item=>item.to==='/Insights'||item.to===SAGI_CALLING_ROUTE||shell?.destinations.some(d=>d.href===item.to))
 const publicBoard=location.pathname.toLowerCase()==='/insights'&&!sample
 const sagiBoard=isSagiCallingRoute(location.pathname)
 const hasOwnDates=publicBoard||sagiBoard||/^\/insights\/(?:compare|pace|clients|client\/)/i.test(location.pathname)
 return <div className="og-insights-root min-h-screen bg-[#f6f8fc] font-sans text-[#24304b] lg:flex">
  <div className="min-w-0 flex-1">
   <header className="sticky top-0 z-20 border-b border-[#e9edf4] bg-white/95 px-5 py-4 backdrop-blur sm:px-8">
    <div className="og-insights-heading mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4">
     <div><p className="og-core-kicker">{eyebrow}</p><h1 className="og-insights-main-title mt-1 text-lg font-bold tracking-tight text-[#1d2945]">{title}</h1></div>
     <div className="flex flex-wrap items-center gap-2"><div className="rounded-lg border border-[#d8dbff] bg-[#f3f2ff] px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[#5653b9]">{sagiBoard?'SAGI · AGGREGATE CALL DATA':publicBoard?'LIVE QBO AGGREGATES':sample?(pilotScope?(pilotScope.role==='admin'?'Admin/TL sample':'ATL '+pilotScope.atl+' sample'):'Sample data'):'CHUCK private source'}</div>{sample&&pilotScope&&<button type="button" className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600" onClick={()=>{clearPilotScope();invalidateInsightsCache();window.location.assign(import.meta.env.BASE_URL+'Insights')}}>Switch pilot workspace</button>}{!sample&&!publicBoard&&!sagiBoard&&<Link to="/MyWorkspace" className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600">My Workspace</Link>}{!hasOwnDates&&<label className="relative flex items-center gap-2 rounded-xl border border-[#e4e8f0] bg-white px-3 py-2 text-xs font-semibold text-slate-600"><CalendarDays className="h-4 w-4 text-slate-400"/><span className="sr-only">Reporting period</span><select aria-label="Reporting period" value={month} onChange={e=>setMonth(e.target.value)} className="appearance-none bg-transparent pr-5 outline-none"><option value="2026-11">November 2026</option><option value="2026-10">October 2026</option></select><ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400"/></label>}</div>
    </div>
   </header>
   <nav aria-label="Mobile insights navigation" className="og-report-nav flex gap-1 overflow-x-auto border-b border-[#e6eaf2] bg-white px-4 py-2 lg:hidden">
    {nav.map(item=>{const active=item.match(location.pathname.toLowerCase()),Icon=item.icon;return <Link key={item.to} to={item.to===SAGI_CALLING_ROUTE?item.to:link(item.to)} aria-current={active?'page':undefined} className="og-report-nav-link"><Icon size={15} aria-hidden="true"/>{item.label}</Link>})}
    <Link to="/SDRChat" className="og-report-nav-link">SDR Chat</Link>
    <Link to="/Workspaces" className="og-report-nav-link">Workspaces</Link>
   </nav>
   <main className="mx-auto max-w-[1440px] px-5 pb-16 pt-7 sm:px-8 sm:pt-9">
    {(location.pathname.toLowerCase()==='/insights/compare'||location.pathname.toLowerCase()==='/insights/pace')&&<div className="mb-5 flex flex-wrap gap-2 text-xs font-semibold"><Link className="rounded-lg border border-indigo-100 bg-white px-3 py-2 text-indigo-700" to={link('/Insights/compare')}>Compare entities</Link><Link className="rounded-lg border border-indigo-100 bg-white px-3 py-2 text-indigo-700" to={link('/Insights/pace')}>Pace & forecast</Link></div>}
    {(isPeopleClusterRoute(location.pathname))&&<div className="mb-5 flex flex-wrap gap-2 text-xs font-semibold"><Link className="rounded-lg border border-indigo-100 bg-white px-3 py-2 text-indigo-700" to={link('/Insights/sdrs')}>SDR performance</Link><Link className="rounded-lg border border-indigo-100 bg-white px-3 py-2 text-indigo-700" to={link('/Insights/clusters')}>ATL clusters</Link><Link className="rounded-lg border border-indigo-100 bg-white px-3 py-2 text-indigo-700" to={link('/Insights/meetings')}>Meeting register</Link></div>}
    {sagiBoard?null:publicBoard?<p className="mb-6 rounded-xl border border-indigo-100 bg-[#efefff] px-4 py-3 text-[11px] text-indigo-700">Public, aggregate-only QBO results. Unmapped historical ATL credit stays unattributed, never reassigned. Detailed client and SDR records require verified LYNX Insights access.</p>:sample?<p className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-indigo-100 bg-[#efefff] px-4 py-3 text-[11px] leading-5 text-[#4b5188]"><ShieldCheck className="h-4 w-4 shrink-0"/><strong>Design preview:</strong> all people, companies, meetings and conversations are fictional. Real QFR/CHUCK access remains disabled until employee authentication is verified.</p>:<p className="mb-6 rounded-xl border border-indigo-100 bg-[#efefff] px-4 py-3 text-[11px] text-indigo-700">Restricted QBO insights are served by CHUCK Data Engine. Historical ATL mapping remains incomplete; unattributed QBOs are not assigned to a cluster.</p>}
    {children}
    <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-[#e4e7ee] pt-5 text-[11px] text-slate-400">{sagiBoard?<><span>SAGI Calling Insights · CHUCK aggregate source or browser-local CSV</span><span>Read-only · Aggregate-only source</span></>:<><span>CHUCK Insights · {publicBoard?'Current production QBO scoreboard':label+' · '+(sample?'Fictional QBO demo':'CHUCK Data Engine')}</span><span>Read-only · No edits · {publicBoard?'Public aggregates only':sample?'No live employee data':'Restricted employee data'}</span></>}</footer>
   </main>
  </div>
 </div>
}
export function EmptyState({message}:{message:string}){return <div className={card+' p-10 text-center'}><Activity className="mx-auto mb-3 h-6 w-6 text-slate-400"/><p className="text-sm font-semibold text-slate-700">{message}</p></div>}
function useDemoLink(){
 const location=useLocation()
 const query=new URLSearchParams(location.search)
 query.set('sample','1')
 return location.pathname+'?'+query.toString()
}
export function DataGuard({children}:{children:(snapshot:NonNullable<ReturnType<typeof useInsightsSnapshot>['snapshot']>)=>ReactNode}){
 const {snapshot,error,loading,reload}=useInsightsSnapshot()
 const demoLink=useDemoLink()
 if(loading)return <InsightsShell><div className={card+' p-10 text-center text-sm text-slate-500'}>Loading intelligence…</div></InsightsShell>
 if(error==='LOGIN_REQUIRED'||error==='PILOT_LOGIN')return <InsightsShell><InsightsLogin onSuccess={reload}/></InsightsShell>
 if(error==='ACCESS_DENIED')return <InsightsShell><section role="alert" className={card+' p-8'}><p className="text-sm font-semibold text-slate-800">Private Insights access is not assigned to your LYNX identity.</p><p className="mt-3 text-xs text-slate-600">Ask Super Admin to assign the appropriate scope in Workspace Access Management. No extra password is required.</p><Link to="/Insights" className="mt-4 inline-flex rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white">Return to General Leaderboard</Link></section></InsightsShell>
 if(error||!snapshot)return <InsightsShell><section role="alert" className={card+' p-8'}><p className="text-sm text-slate-700">{error||'No verified data source'}</p><button type="button" onClick={reload} className="mt-4 rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold">Retry live data</button><p className="mt-3 text-xs leading-5 text-slate-500">Live CHUCK data requires an authorized account. You can explore this same LYNX dashboard with explicitly fictional example data instead.</p><Link to={demoLink} className="mt-4 inline-flex rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white">Explore fictional sample dashboards</Link></section></InsightsShell>
 return <>{children(snapshot)}</>
}
export function RecordDrawer({record,onClose,today}:{record:QboInsightRecord|null;onClose:()=>void;today:string}){
 const [loaded,setLoaded]=useState<QboInsightRecord|null>(null)
 const sample=import.meta.env.VITE_ATL_SYNTHETIC_PREVIEW==='true'||new URLSearchParams(useLocation().search).get('sample')==='1'
 const [fetching,setFetching]=useState(false)
 const [detailError,setDetailError]=useState('')
 useEffect(()=>{setLoaded(null);setDetailError('')},[record?.id])
 if(!record)return null
 async function loadSource(){
  setFetching(true);setDetailError('')
  try{
   const res=await fetch('/api/chuck-insights/record',{method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({id:record!.id})})
   const result=await res.json() as {ok?:boolean;record?:QboInsightRecord}
   if(!res.ok||result.ok!==true||result.record?.id!==record!.id)throw Error('Not authorized')
   setLoaded(result.record as QboInsightRecord)
  }catch{setDetailError('Evidence unavailable or this session lacks access.')}
  finally{setFetching(false)}
 }
 const approval=record.qbo==='Meeting'?normalizeApproval(record.approved):null
 const outcome=record.qbo==='Meeting'?normalizeMeetingOutcome(record.verdict,record.event,record.actual_date,today):null
 return <div className="fixed inset-0 z-[80] flex justify-end bg-[#0b1630]/50" onClick={onClose}>
  <section role="dialog" aria-modal="true" aria-labelledby="record-drawer-title" onClick={e=>e.stopPropagation()} className="h-full w-full max-w-[610px] overflow-y-auto bg-[#f8faff] p-5 shadow-2xl sm:p-8">
   <div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-[.19em] text-indigo-600">SOURCE RECORD · {sample?'FICTIONAL EXAMPLE':'AUTHORIZED CHUCK RECORD'}</span><button type="button" onClick={onClose} aria-label="Close record details" className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"><X className="h-5 w-5"/></button></div>
   <h2 id="record-drawer-title" className="mt-5 text-2xl font-bold tracking-tight text-[#1b2541]">{record.company_name||'Unknown company'}</h2><p className="mt-1 text-sm text-slate-500">{record.prospect_name||'Not recorded'} · {record.job_title||'Role not recorded'}</p>
   <div className="mt-5 flex flex-wrap gap-2"><StatusPill kind={(record.qbo==='Meeting'?'meeting':record.qbo.toLowerCase()) as 'meeting'|'nda'|'rfq'}/>{approval&&<StatusPill kind={approval}/>} {outcome&&<StatusPill kind={outcome} text={outcomePillText(outcome,record)}/>}</div>
   <div className={card+' mt-7 p-5'}><p className="text-[11px] font-bold uppercase tracking-[.17em] text-slate-400">What was discussed</p><h3 className="mt-2 text-lg font-semibold text-[#1b2541]">Call / qualification summary</h3><p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-700">{(loaded?.id===record.id?loaded.call_summary:record.call_summary)?.trim()||'No call summary loaded for this record.'}</p>
   {!sample&&!loaded&&<button type="button" disabled={fetching} onClick={()=>void loadSource()} className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 disabled:opacity-50">{fetching?'Checking authorization…':'Load authorized source summary'}</button>}
   {detailError&&<p role="alert" className="mt-3 text-xs text-rose-600">{detailError}</p>}<p className="mt-5 border-t border-slate-100 pt-4 text-[11px] text-slate-500">This is a source-summary field, not a verbatim transcript. A rejected decision does not establish a rejection reason unless one is explicitly recorded.</p></div>
   <div className={card+' mt-4 p-5'}><h3 className="text-base font-semibold text-[#1b2541]">Record details</h3><dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 text-xs">{[
    ['Response ID',record.id],['Client account',record.account],
    ['QBO achievement date',asDay(record.achievement_date)],
    ['Actual meeting date',record.qbo==='Meeting'?asDay(record.actual_date):'Not applicable'],
    ['Meeting time',record.qbo==='Meeting'?record.meeting_time||'Not recorded':'Not applicable'],
    ['ATL at record time',record.atl],['Process / commodity',record.commodity_offered],
    ['Material',record.material],['Volume',record.volume],['Part / requirement',record.specific_part],
    ['Urgency',record.urgency],['Source',record.source]
   ].map(([label,value])=><div key={label}><dt className="text-slate-400">{label}</dt><dd className="mt-1 font-semibold text-[#1d2a47]">{value||'Not recorded'}</dd></div>)}</dl></div>
   <div className={card+' mt-4 p-5'}><h3 className="text-base font-semibold text-[#1b2541]">Review and quality</h3><div className="mt-4 flex flex-wrap gap-3">{approval&&<StatusPill kind={approval}/>} {outcome&&<StatusPill kind={outcome} text={outcomePillText(outcome,record)}/>}</div><p className="mt-4 text-xs leading-6 text-slate-600">Meeting approval flag: <strong>{record.qbo==='Meeting'?(record.approved||'Not recorded'):'Not applicable'}</strong>. Meeting verdict: <strong>{record.verdict||'Not recorded'}</strong>. Event: <strong>{record.event||'Not recorded'}</strong>.</p><p className="mt-3 text-xs text-slate-500">SDR rating: {record.sdr_rating??'N/A'} · TL rating: {record.tl_rating??'N/A'}</p><p className="mt-3 text-xs text-slate-500">Call recording: {record.call_recording?'Stored in source; playback must be separately authorized.':'Not available in this preview.'}</p></div>
  </section>
 </div>
}
