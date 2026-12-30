import {compareMeetingSlots} from '../../lib/meeting-time-display.ts'
import {lazy,Suspense,useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {useSearchParams} from 'react-router-dom'
import {Navigate,useLocation} from 'react-router-dom'
import {StoryLink as Link,StorySpaces,StoryTools} from './story-navigation'
import {isStoryPath,isStoryRolePath,prototypePathForStory,storyChapter,canUseStoryCampaigns,canUseCoeWorkspace,canUseClientManagement,STORY_MARKET_INTELLIGENCE} from './story-paths'
import {useOgShell} from '@/features/lynx-og/shell'
import {ArrowRight,ArrowUpRight,CalendarDays,ChartNoAxesCombined,ClipboardList,Database,Layers3,Search,Users} from 'lucide-react'
import {stageProgress,nextStep,percentage,monthSeries,dayLabel,clockLabel,dateOffset,weekAgenda} from './presentation.ts'
import './prototype.css'
import {RoleLauncher,RoleWorkspace} from './role-workspace'
import {roleRoute,ROLES} from './role-model'
import {StoryWorkspace} from './story'
import {useStoryColumnFilters,useStoryFiltersEnabled,storyCellText,storyTextColumns} from './story-column-filters'
import {StoryRoleExplorer} from './story-role-explorer'
import {StoryTargetsPage} from './story-targets-page'
import {storyRoute} from './story-model'
import {OrganizationStory,SdrPersonalStory} from './story-simple'
import {PmStory} from './story-pm'
import {StoryCampaignPage,StoryClientCampaignPage,campaignIdFromQuery,storyCampaignHref} from './story-campaign-register'
import {clientWorkspaceView} from './story-client-workspace-model'
import {StoryCoeWorkspace} from './story-coe-workspace'
import {OgSurface} from '@/features/lynx-og/appearance'
import {OgRouteLoading} from '@/features/lynx-og/route-status'
import {canViewCoeIntelligence} from '@/features/lynx-og/navigation'
const MarketSignalsPage=lazy(()=>import('@/features/market-signals/page').then(m=>({default:m.MarketSignalsPage})))
const CoeDashboardPage=lazy(()=>import('@/features/coe-dashboard/page').then(m=>({default:m.CoeDashboardPage})))
import {SdrManagementStory,SdrManagementPreviewGate} from './story-sdr-management'
import {periodRange} from './story-simple-model.ts'
import {meetingOutcomeLabel} from './meeting-outcome-label.ts'

const ROOT='/prototype'
const routes=[
 {path:'PM/ClientManagement',title:'Client Management',desc:'Ownership, priorities and work that needs attention.',category:'Execution',icon:Users},
 {path:'PM/ClientManagement/Meetings',title:'Meetings',desc:'The daily agenda, approvals and recorded outcomes.',category:'Execution',icon:CalendarDays},
 {path:'Campaigns',title:'Campaigns',desc:'Hypotheses, execution stages and open tasks.',category:'Execution',icon:Layers3},
 {path:'COEOps',title:'COE Operations',desc:'Research delivery, prepared workbooks and verification.',category:'Execution',icon:Database},
 {path:'Client360',title:'Client 360',desc:'The portfolio, performance and quality across clients.',category:'Intelligence',icon:ChartNoAxesCombined},
 {path:'Client360/2001',title:'Individual Client 360',desc:'Explore one client from research to meeting outcomes.',category:'Intelligence',icon:ClipboardList}
] as const
type Client={client_id:number;client_name:string}
type Assignment={client_id:number;responsibility:string;display_name:string}
type Campaign={client_id:number;campaign_id:string;title:string;status:string;due_date:string|null;owner:string|null;objective:string|null;hypothesis:string|null;industry:string|null;geography:string|null}
type Task={client_id:number;campaign_id:string;record_id:string;title:string;status:string;due_date:string|null;owner:string|null;stage:string|null;requires_approval:number|null}
type Qbo={client_id:number;month:string;qbos:number;approved_meetings:number;ndas:number;rfqs:number}
type Booking={client_id:number;booked:number;approved:number;rejected:number;decision_pending?:number}
type Outcome={client_id:number;outcome:string;n:number}
type Workbook={workbook_id:number|null;client_id:number|null;client_name:string|null;workbook_name:string|null;processed_at:string|null;total_rows:number|null;sharing_status:string|null;verification_status:string|null}
type Delivery={client_id:number;client_name:string;next_due:string|null}
type Verification={client_id:number|null;client_name:string;filename:string|null;uploaded_at:string|null;sent_at:string|null}
type Meeting={needs_rescheduling?:number|null;response_id:number;client_id:number|null;client_name:string;company:string|null;date_ct:string;time_ct:string|null;pm:string;approval:string;outcome:string;outcome_source:string;rating:number|null}
type Data={ok:true;from:string;to:string;today:string;generated_at:string;clients:Client[];assignments?:Assignment[];campaigns?:Campaign[];tasks?:Task[];qbos?:Qbo[];bookings?:Booking[];outcomes?:Outcome[];workbooks?:Workbook[]|null;delivery?:Delivery[]|null;verifications?:Verification[]|null;meetings?:Meeting[];truncated?:boolean}
const format=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('en-US')
const val=(s:unknown)=>s===null||s===undefined||s===''?'Not recorded':String(s)
const human=(s:string|null)=>s?s.replaceAll('_',' ').toLowerCase().replace(/^./,v=>v.toUpperCase()):'Not recorded'
const sum=<T,>(rows:T[],get:(r:T)=>number|null|undefined)=>rows.reduce((n,r)=>n+(get(r)??0),0)
const todayCt=()=>{const p=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>p.find(x=>x.type===k)?.value).join('-')}
const clientLink=(id:number)=>ROOT+'/Client360/'+id
const label=(d:Data,id:number|null)=>d.clients.find(c=>c.client_id===id)?.client_name||'Unresolved / inactive'
const pct=(n:number|null)=>n===null?'—':n+'%'
const assignments=(d:Data,id:number,role:string)=>(d.assignments||[]).filter(a=>a.client_id===id&&a.responsibility===role).map(a=>a.display_name).join(', ')||'Unassigned'
function stats(d:Data,id:number){
 const q=(d.qbos||[]).filter(x=>x.client_id===id),b=(d.bookings||[]).find(x=>x.client_id===id),o=(d.outcomes||[]).filter(x=>x.client_id===id),c=(d.campaigns||[]).filter(x=>x.client_id===id),t=(d.tasks||[]).filter(x=>x.client_id===id),w=d.workbooks?.filter(x=>x.client_id===id&&x.processed_at&&x.processed_at.slice(0,10)>=d.from&&x.processed_at.slice(0,10)<=d.to)
 const approved=b?.approved||0,rejected=b?.rejected||0,decisionPending=b?.decision_pending||0
 return {qbos:sum(q,x=>x.qbos),ndas:sum(q,x=>x.ndas),rfqs:sum(q,x=>x.rfqs),approvedMeetings:sum(q,x=>x.approved_meetings),booked:b?.booked||0,approved,rejected,decisionPending,pending:Math.max(0,(b?.booked||0)-approved-rejected-decisionPending),approvalRate:percentage(approved,approved+rejected),shows:sum(o.filter(x=>x.outcome==='Show'),x=>x.n),noShows:sum(o.filter(x=>x.outcome==='No Show'),x=>x.n),live:c.filter(x=>x.status==='LIVE').length,campaigns:c.length,pendingTasks:t.filter(x=>x.status!=='COMPLETED').length,blocked:t.filter(x=>x.status==='BLOCKED').length,overdue:t.filter(x=>x.status!=='COMPLETED'&&x.due_date&&x.due_date<d.today).length,prepared:w?(w.some(x=>x.total_rows===null)?null:sum(w,x=>x.total_rows)):null,workbooks:w?w.length:null}
}
type Portfolio=Client&ReturnType<typeof stats>
type Match=(...s:unknown[])=>boolean
const isOpen=(t:Task)=>t.status!=='COMPLETED'
const status=(s:string|null)=><span className={'p2-status '+(['LIVE','COMPLETED','Approved','Show','Show (needs rescheduling)','SHARED','APPROVED'].includes(s||'')?'good':['BLOCKED','Rejected','No Show','CHANGES_REQUESTED'].includes(s||'')?'bad':'')}><i aria-hidden="true"/>{human(s)}</span>
function Section({number,title,description,aside,children,className=''}:{number?:string;title:string;description?:string;aside?:ReactNode;children:ReactNode;className?:string}){
 return <section className={'p2-section '+className}><header className="p2-section-head"><div>{number&&<span className="p2-eyebrow">{number}</span>}<h2>{title}</h2>{description&&<p>{description}</p>}</div>{aside&&<div className="p2-section-aside">{aside}</div>}</header>{children}</section>
}
function Note({children}:{children:ReactNode}){return <p className="p2-note">{children}</p>}
function Empty({children}:{children:ReactNode}){return <div className="p2-empty">{children}</div>}
function Measure({label,value,detail}:{label:string;value:ReactNode;detail?:ReactNode}){
 return <div className="p2-measure"><span>{label}</span><strong>{value}</strong>{detail&&<small>{detail}</small>}</div>
}
function Measures({children,label}:{children:ReactNode;label:string}){return <div className="p2-measures" aria-label={label}>{children}</div>}
function Table({headers,rows,empty='No records in this selection.',pageSize=20,sticky=false}:{headers:string[];rows:ReactNode[][];empty?:string;pageSize?:number;sticky?:boolean}){
 const columnFilters=useStoryColumnFilters(rows,storyTextColumns(headers),(r,k)=>storyCellText(r[Number(k)]),useStoryFiltersEnabled()),filtered=columnFilters.rows
 const [page,setPage]=useState(0),pages=Math.max(1,Math.ceil(filtered.length/pageSize)),current=Math.min(page,pages-1)
 useEffect(()=>setPage(0),[filtered.length,columnFilters.revision])
 const start=current*pageSize
 return <div className="p2-table-shell">{columnFilters.exportButton(headers.join(" " ))}{columnFilters.controls}<div className={'p2-table-wrap'+(sticky?' p2-meeting-table':'')}><table className="p2-table"><thead><tr>{headers.map((h,i)=><th scope="col" key={i}>{h}{columnFilters.button(String(i))}</th>)}</tr></thead><tbody>{filtered.slice(start,start+pageSize).map((r,i)=><tr key={start+i}>{r.map((c,j)=><td key={j}>{c}</td>)}</tr>)}</tbody></table></div>{!filtered.length?<Empty>{empty}</Empty>:<div className="p2-pagination"><span>{format(start+1)}–{format(Math.min(start+pageSize,filtered.length))} of {format(filtered.length)}</span>{pages>1&&<div><button type="button" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button><span>{current+1} / {pages}</span><button type="button" disabled={current===pages-1} onClick={()=>setPage(current+1)}>Next</button></div>}</div>}</div>
}
function Mix({items,label}:{items:{label:string;n:number;tone:'accent'|'secondary'|'muted'|'warning'}[];label:string}){
 const total=sum(items,i=>i.n)
 return <div className="p2-mix" aria-label={label}><div className="p2-mix-track" role="img" aria-label={items.map(i=>i.label+': '+i.n).join(', ')||'No data'}>{total>0?items.filter(i=>i.n>0).map((i,k)=><span className={'p2-segment '+i.tone} key={k} style={{width:100*i.n/total+'%'}}/>):<span className="p2-segment muted" style={{width:'100%'}}/>}</div><div className="p2-legend">{items.map(i=><div key={i.label}><span className={'p2-key '+i.tone}/><span>{i.label}</span><b>{format(i.n)}</b></div>)}</div></div>
}
function Trend({d,rows}:{d:Data;rows:Qbo[]}){
 const months=monthSeries(d.from,d.to,rows),max=Math.max(1,...months.map(m=>m.approved_meetings+m.ndas+m.rfqs))
 return <div className="p2-trend"><div className="p2-trend-bars" aria-label="Monthly QBO production">{months.map(m=><div className="p2-trend-column" key={m.month}><strong>{format(m.qbos)}</strong><div className="p2-trend-track" role="img" aria-label={m.month+': '+m.qbos+' QBOs; '+m.approved_meetings+' approved meeting QBOs, '+m.ndas+' NDA, '+m.rfqs+' RFQ'}>{([{n:m.approved_meetings,t:'accent'},{n:m.ndas,t:'secondary'},{n:m.rfqs,t:'muted'}]).map((s,k)=><span key={k} className={'p2-segment '+s.t} style={{height:100*s.n/max+'%'}}/>)}</div><span>{m.month.slice(5)+' / '+m.month.slice(2,4)}</span></div>)}</div><div className="p2-trend-legend"><span><i className="p2-key accent"/>Approved meeting QBO</span><span><i className="p2-key secondary"/>NDA</span><span><i className="p2-key muted"/>RFQ</span></div><Note>Achievement-date totals. First and last months may be partial.</Note></div>
}
function StageRail({tasks}:{tasks:Task[]}){
 const stages=stageProgress(tasks)
 return <div className="p2-stage-rail" aria-label="Campaign task stage progress">{stages.map((s,i)=><div className={'p2-stage-node '+s.state.replaceAll(' ','-')} key={s.stage}><span className="p2-stage-marker">{String(i+1).padStart(2,'0')}</span><b>{s.stage}</b><small>{s.total?s.done+' / '+s.total+' done':'Not recorded'}</small></div>)}</div>
}
function CampaignDrawer({campaign,tasks,close}:{campaign:Campaign;tasks:Task[];close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const el=ref.current;el?.showModal();return ()=>el?.close()},[])
 const stages=stageProgress(tasks).filter(s=>s.total>0),done=tasks.filter(t=>!isOpen(t)).length
 return <dialog ref={ref} className="p2-drawer" aria-label="Campaign details" onCancel={e=>{e.preventDefault();close()}}>
  <div className="p2-drawer-top"><span className="p2-eyebrow">Campaign / {campaign.campaign_id}</span><button type="button" onClick={close} autoFocus>Close ×</button></div>
  <div className="p2-drawer-intro">{status(campaign.status)}<h2>{campaign.title}</h2><p>{val(campaign.owner)} · Launch date {val(campaign.due_date)}</p></div>
  <div className="p2-hypothesis"><span className="p2-eyebrow">Working hypothesis</span><p>{val(campaign.hypothesis)}</p><div><strong>Objective</strong><p>{val(campaign.objective)}</p></div></div>
  <div className="p2-drawer-meta"><div><small>Industry</small><p>{val(campaign.industry)}</p></div><div><small>Geography</small><p>{val(campaign.geography)}</p></div></div>
  <Section title="Execution timeline" description={done+' of '+tasks.length+' recorded tasks complete. Lifecycle is shown separately.'}><StageRail tasks={tasks}/>{stages.map((s,i)=><div className="p2-drawer-stage" key={s.stage}><span className="p2-stage-marker">{String(i+1).padStart(2,'0')}</span><div><h3>{s.stage} <small>{s.done}/{s.total}</small></h3>{tasks.filter(t=>(t.stage||'Unspecified')===s.stage).map(t=><div className="p2-task" key={t.record_id}><div><strong>{t.title}</strong><small>{val(t.owner)} · {val(t.due_date)}{t.requires_approval?' · Approval required':''}</small></div>{status(t.status)}</div>)}</div></div>)}</Section>
  {!tasks.length&&<Empty>No tasks recorded.</Empty>}<Note>Campaign-specific workbooks and QBOs are not linked yet. No attribution is inferred from names.</Note>
 </dialog>
}
function CampaignTable({d,items,open}:{d:Data;items:Campaign[];open:(id:string)=>void}){
 const tasks=d.tasks||[]
 return <Table headers={['Campaign / client','Lifecycle','Launch / owner','Task progress','Next recorded step']} rows={items.map(c=>{const t=tasks.filter(x=>x.campaign_id===c.campaign_id),next=nextStep(t),done=t.filter(x=>!isOpen(x)).length;return [<div className="p2-primary-cell"><a href={'#campaign='+encodeURIComponent(c.campaign_id)} onClick={e=>{e.preventDefault();open(c.campaign_id)}}>{c.title} <ArrowUpRight size={12}/></a><small><Link to={clientLink(c.client_id)}>{label(d,c.client_id)}</Link> · {c.campaign_id}</small></div>,status(c.status),<div>{val(c.due_date)}<small>{val(c.owner)}</small></div>,<div className="p2-inline-progress"><span>{done} / {t.length}</span><i><b style={{width:(percentage(done,t.length)||0)+'%'}}/></i></div>,next?<div>{next.title}<small>{val(next.stage)} · {human(next.status)}</small></div>:'—']})}/>
}
function WorkbookTable({d,books}:{d:Data;books:Workbook[]|null|undefined}){
 if(books==null)return <Empty>Workbook source unavailable. Counts are not estimated.</Empty>
 return <Table headers={['Workbook','Client','Processed (UTC)','Prepared rows','Sharing','Verification']} rows={books.map(w=>[<div className="p2-primary-cell"><strong>{val(w.workbook_name)}</strong><small>ID {val(w.workbook_id)}</small></div>,w.client_id&&d.clients.some(c=>c.client_id===w.client_id)?<Link to={clientLink(w.client_id)}>{label(d,w.client_id)}</Link>:val(w.client_name),w.processed_at?dayLabel(w.processed_at):'—',format(w.total_rows),status(w.sharing_status),status(w.verification_status)])}/>
}
function VerificationTable({records}:{records:Verification[]|null|undefined}){
 return records==null?<Empty>Verification source unavailable.</Empty>:<Table headers={['Client','Verification file','Uploaded (UTC)','Sent (UTC)']} rows={records.map(v=>[v.client_name,val(v.filename),v.uploaded_at?dayLabel(v.uploaded_at):'—',v.sent_at?dayLabel(v.sent_at):'—'])}/>
}
function PortfolioOperations({d,items,open}:{d:Data;items:Portfolio[];open:(id:string)=>void}){
 const ids=new Set(items.map(c=>c.client_id)),tasks=(d.tasks||[]).filter(t=>ids.has(t.client_id)),overdue=tasks.filter(t=>isOpen(t)&&t.due_date&&t.due_date<d.today),blocked=tasks.filter(t=>t.status==='BLOCKED'),attention=items.filter(c=>c.overdue||c.blocked).sort((a,b)=>b.overdue-a.overdue||b.blocked-a.blocked||a.client_name.localeCompare(b.client_name)),campaigns=(d.campaigns||[]).filter(c=>ids.has(c.client_id))
 const sorted=[...items].sort((a,b)=>b.overdue-a.overdue||b.blocked-a.blocked||a.client_name.localeCompare(b.client_name))
 return <><div className="p2-command-band"><div><span className="p2-eyebrow">Work that needs attention</span><strong className="p2-hero-number">{format(attention.length)} <small>clients</small></strong><p>{attention.length?'Recorded overdue or blocked campaign tasks.':'No overdue or blocked campaign tasks recorded in this selection.'}</p></div><Measures label="Operational priorities"><Measure label="Overdue open tasks" value={format(overdue.length)}/><Measure label="Blocked tasks" value={format(blocked.length)}/><Measure label="Live campaigns" value={format(campaigns.filter(c=>c.status==='LIVE').length)}/></Measures></div>
  <div className="p2-split priority"><Section number="01 / Priorities" title="Attention queue" description="Open tasks with a recorded overdue deadline or blocked state.">{overdue.length||blocked.length?<div className="p2-attention-list">{[...tasks].filter(t=>isOpen(t)&&(t.status==='BLOCKED'||(t.due_date&&t.due_date<d.today))).sort((a,b)=>Number(b.status==='BLOCKED')-Number(a.status==='BLOCKED')||(a.due_date||'9999').localeCompare(b.due_date||'9999')).slice(0,6).map(t=><div key={t.record_id}><span className="p2-attention-dot"/><div><a href={'#campaign='+encodeURIComponent(t.campaign_id)} onClick={e=>{e.preventDefault();open(t.campaign_id)}}>{t.title}</a><small>{label(d,t.client_id)} · {val(t.owner)}</small></div><span>{t.status==='BLOCKED'?'Blocked':'Past due'}<small>{val(t.due_date)}</small></span></div>)}</div>:<Empty>No recorded items requiring attention.</Empty>}</Section><Section number="02 / Ownership" title="Portfolio coverage"><Measures label="Ownership coverage"><Measure label="Clients" value={items.length}/><Measure label="APM unassigned" value={items.filter(c=>assignments(d,c.client_id,'APM')==='Unassigned').length}/></Measures><Note>Only verified current assignments are shown. No assumed PM owner.</Note></Section></div>
  <Section number="03 / Client register" title="Manage the portfolio" description="Ordered by overdue and blocked work. Client links open the intelligence view."><Table headers={['Client','APM / ATL','COE','Campaigns / live','Open tasks','Blocked','Overdue']} rows={sorted.map(c=>[<div className="p2-primary-cell"><Link to={clientLink(c.client_id)}>{c.client_name} <ArrowUpRight size={12}/></Link><small>#{c.client_id}</small></div>,<div>{assignments(d,c.client_id,'APM')}<small>{assignments(d,c.client_id,'ATL')}</small></div>,assignments(d,c.client_id,'COE'),c.campaigns+' / '+c.live,c.pendingTasks,<span className={c.blocked?'p2-warn':''}>{c.blocked}</span>,<span className={c.overdue?'p2-warn':''}>{c.overdue}</span>])}/></Section><Note>Additional PM client-management fields are reserved for a future workflow.</Note></>
}
function PortfolioIntelligence({d,items}:{d:Data;items:Portfolio[]}){
 const ids=new Set(items.map(c=>c.client_id)),q=(d.qbos||[]).filter(x=>ids.has(x.client_id)),approved=sum(items,c=>c.approved),rejected=sum(items,c=>c.rejected),shows=sum(items,c=>c.shows),noShows=sum(items,c=>c.noShows),total=sum(items,c=>c.qbos)
 return <><div className="p2-insight-band"><div><span className="p2-eyebrow">Portfolio output</span><strong className="p2-hero-number">{format(total)} <small>QBOs</small></strong><p>{items.length} active business clients in the current selection</p></div><Measures label="Portfolio quality"><Measure label="Booked meetings" value={format(sum(items,c=>c.booked))}/><Measure label="Approval rate" value={pct(percentage(approved,approved+rejected))} detail="Decided bookings"/><Measure label="Show rate" value={pct(percentage(shows,shows+noShows))} detail="Recorded show / no show"/></Measures></div>
  <div className="p2-split"><Section number="01 / Production" title="Output over time"><Trend d={d} rows={q}/></Section><Section number="02 / Quality" title="Meeting outcomes" description="Approved meetings scheduled in the selected CT period."><Mix label="Meeting outcome mix" items={[{label:'Show',n:shows,tone:'accent'},{label:'No show',n:noShows,tone:'warning'},{label:'Other recorded states',n:sum((d.outcomes||[]).filter(x=>ids.has(x.client_id)&&x.outcome!=='Show'&&x.outcome!=='No Show'),x=>x.n),tone:'muted'}]}/></Section></div>
  <Section number="03 / Directory" title="Explore individual clients" description="Ranked by eligible QBO production; each metric keeps its own date basis."><Table headers={['Client','QBOs','Bookings','Approval %','Shows','No shows','Prepared rows','Live campaigns']} rows={[...items].sort((a,b)=>b.qbos-a.qbos||a.client_name.localeCompare(b.client_name)).map(c=>[<div className="p2-primary-cell"><Link to={clientLink(c.client_id)}>{c.client_name} <ArrowUpRight size={12}/></Link><small>#{c.client_id}</small></div>,<div className="p2-inline-progress"><b>{format(c.qbos)}</b><i><b style={{width:100*c.qbos/Math.max(1,...items.map(x=>x.qbos))+'%'}}/></i></div>,c.booked,pct(c.approvalRate),c.shows,c.noShows,format(c.prepared),c.live])}/></Section></>
}
function ClientDashboard({d,client,open}:{d:Data;client:Client;open:(id:string)=>void}){
 const id=client.client_id,s=stats(d,id),o=(d.outcomes||[]).filter(x=>x.client_id===id),trend=(d.qbos||[]).filter(q=>q.client_id===id),books=d.workbooks?.filter(w=>w.client_id===id&&w.processed_at&&w.processed_at.slice(0,10)>=d.from&&w.processed_at.slice(0,10)<=d.to),delivery=d.delivery?.find(x=>x.client_id===id),campaigns=(d.campaigns||[]).filter(c=>c.client_id===id),rate=percentage(s.shows,s.shows+s.noShows)
 return <><div className="p2-client-ownership">{['APM','ATL','COE'].map(role=><div key={role}><span>{role==='APM'?'Account management':role}</span><strong>{assignments(d,id,role)}</strong></div>)}<div><span>Client identifier</span><strong>#{id}</strong></div></div>
  <section className="p2-client-hero" aria-label="Client performance overview"><div className="p2-hero-copy"><span className="p2-eyebrow">Business output / selected period</span><strong className="p2-hero-number">{format(s.qbos)} <small>QBOs</small></strong><p>{format(s.approvedMeetings)} approved meeting QBOs · {format(s.ndas)} NDA · {format(s.rfqs)} RFQ</p><div className="p2-hero-period">{dayLabel(d.from)} — {dayLabel(d.to)}</div></div><div className="p2-hero-chart"><Trend d={d} rows={trend}/></div></section>
  <div className="p2-journey-header"><span className="p2-eyebrow">The operating journey</span><p>Connected by client ID, not a conversion funnel.</p></div>
  <div className="p2-journey">{[{n:'01',title:'Research & data',value:format(s.prepared),unit:'prepared rows',detail:format(s.workbooks)+' completed workbooks',href:'#research'},{n:'02',title:'Campaign execution',value:format(s.live),unit:'live campaigns',detail:s.pendingTasks+' open tasks · '+s.blocked+' blocked',href:'#execution'},{n:'03',title:'SDR production',value:format(s.booked),unit:'meetings booked',detail:pct(s.approvalRate)+' approval · decided bookings',href:'#production'},{n:'04',title:'PM outcomes',value:format(s.shows),unit:'recorded shows',detail:pct(rate)+' show rate · decided attendance',href:'#outcomes'}].map(step=><a className="p2-journey-step" href={step.href} key={step.n}><span className="p2-eyebrow">{step.n} <ArrowRight size={14}/></span><h3>{step.title}</h3><strong>{step.value}</strong><span>{step.unit}</span><small>{step.detail}</small></a>)}</div>
  <div className="p2-split"><div id="production"><Section number="01 / SDR" title="Production & approval" description="Booking decisions by booked date; QBO production by achievement date."><Measures label="SDR production"><Measure label="Bookings" value={format(s.booked)}/><Measure label="Approval rate" value={pct(s.approvalRate)} detail={s.approved+' / '+(s.approved+s.rejected)+' decided'}/></Measures><Mix label="Booking decisions" items={[{label:'Approved',n:s.approved,tone:'accent'},{label:'Rejected',n:s.rejected,tone:'warning'},{label:'Decision Pending',n:s.decisionPending,tone:'muted'},{label:'Pending / unverified',n:s.pending,tone:'muted'}]}/></Section></div><div id="outcomes"><Section number="02 / PM" title="Meeting outcomes" description="Approved records by scheduled CT date."><Measures label="Attendance"><Measure label="Shows" value={s.shows}/><Measure label="Show rate" value={pct(rate)} detail={s.shows+' / '+(s.shows+s.noShows)+' decided'}/></Measures><Mix label="Meeting outcomes" items={[{label:'Show',n:s.shows,tone:'accent'},{label:'No show',n:s.noShows,tone:'warning'},...o.filter(x=>!['Show','No Show'].includes(x.outcome)).map(x=>({label:x.outcome,n:x.n,tone:'muted' as const}))]}/><Note>Current PM attempt or recorded source verdict; not every reschedule attempt.</Note></Section></div></div>
  <div id="execution"><Section number="03 / Execution" title="Campaign hypotheses & progress" description="Campaigns retain their recorded lifecycle and task state." aside={<span className="p2-inline-label">{s.campaigns} recorded · {s.live} live</span>}><CampaignTable d={d} items={campaigns} open={open}/></Section></div>
  <div id="research"><Section number="04 / COE" title="Research & delivery" description="Verified client-linked workbook evidence."><Measures label="COE research and delivery"><Measure label="Completed workbooks" value={format(s.workbooks)}/><Measure label="Prepared rows" value={format(s.prepared)} detail="Not unique contacts"/><Measure label="Next recorded delivery" value={d.delivery==null?'—':delivery?.next_due?dayLabel(delivery.next_due):'Not recorded'}/><Measure label="Campaign QBO attribution" value="—" detail="Not linked"/></Measures><WorkbookTable d={d} books={books??null}/><div className="p2-subheading">Client verification files</div><VerificationTable records={d.verifications?.filter(v=>v.client_id===id)??null}/><Note>Capabilities, market evidence, unique company counts and new-contact counts are not included in the current data projection.</Note></Section></div>
  <details className="p2-details"><summary>Client management inputs <span>Reserved</span></summary><Note>Future PM fields have not been defined. No information fabricated.</Note></details>
 </>
}
function Meetings({d,items:source}:{d:Data;items:Meeting[]}){
 const items=[...source].sort((a,b)=>compareMeetingSlots({date:a.date_ct,time:a.time_ct,id:a.response_id},{date:b.date_ct,time:b.time_ct,id:b.response_id}))
 const approved=items.filter(m=>m.approval==='Approved'),shows=approved.filter(m=>m.outcome==='Show').length,noShows=approved.filter(m=>m.outcome==='No Show').length,days=[...new Set(items.map(m=>m.date_ct))],times=items.filter(m=>m.date_ct===d.today&&m.time_ct).map(m=>m.time_ct),byDay=days.map(day=>({day,items:items.filter(m=>m.date_ct===day)}))
 return <><div className="p2-agenda-head"><div><span className="p2-eyebrow">Schedule / Central Time</span><strong className="p2-hero-number">{items.length} <small>meetings</small></strong><p>{d.from===d.to?dayLabel(d.from):dayLabel(d.from)+' — '+dayLabel(d.to)}</p>{times.length>0&&<small>Today's recorded slots: {clockLabel(times[0])} – {clockLabel(times[times.length-1])}</small>}</div><Measures label="Meeting status"><Measure label="Approved" value={approved.length}/><Measure label="Show" value={shows}/><Measure label="No show" value={noShows}/></Measures></div>
  {d.truncated&&<Note>More than 2,000 records. Narrow the period; displayed totals cover returned records only.</Note>}
  <Section number="Daily register" title="Meeting agenda" description="Earliest CT slot first; missing times last. Read-only meeting register with source evidence."><div className="p2-day-list">{byDay.slice(0,7).map(({day,items:group})=><div key={day}><span>{dayLabel(day)}</span><strong>{group.length}</strong></div>)}{byDay.length>7&&<span>+ {byDay.length-7} other dates</span>}</div><Table sticky pageSize={30} headers={['Response ID','Meeting (CT)','Client / prospect company','Assigned PM','Approval','Outcome','Evidence','Rating']} rows={items.map(m=>[<span className="p2-id">{m.response_id}</span>,<div className="p2-primary-cell"><strong>{clockLabel(m.time_ct)}</strong><small>{dayLabel(m.date_ct)}</small></div>,<div className="p2-primary-cell">{m.client_id&&d.clients.some(c=>c.client_id===m.client_id)?<Link to={clientLink(m.client_id)}>{m.client_name}</Link>:m.client_name}<small>{val(m.company)}</small></div>,m.pm,status(m.approval),status(meetingOutcomeLabel(m.outcome,m.needs_rescheduling)),m.outcome_source,format(m.rating)])}/></Section></>
}
function Campaigns({d,items,open}:{d:Data;items:Campaign[];open:(id:string)=>void}){
 const ids=new Set(items.map(c=>c.campaign_id)),tasks=(d.tasks||[]).filter(t=>ids.has(t.campaign_id)),done=tasks.filter(t=>!isOpen(t)).length,live=items.filter(c=>c.status==='LIVE').length
 const groups=stageProgress(tasks)
 return <><div className="p2-command-band"><div><span className="p2-eyebrow">Campaign lifecycle</span><strong className="p2-hero-number">{items.length} <small>campaigns</small></strong><p>{live} live · {items.filter(c=>c.status==='DRAFT').length} draft. Task completion does not establish launch.</p></div><Measures label="Campaign execution"><Measure label="Tasks complete" value={done+' / '+tasks.length}/><Measure label="Open tasks" value={tasks.length-done}/><Measure label="Blocked" value={tasks.filter(t=>t.status==='BLOCKED').length}/></Measures></div>
  <Section number="01 / Execution map" title="Stage progress" description="Recorded tasks across the selected campaigns, not a single campaign's lifecycle."><StageRail tasks={tasks}/><div className="p2-stage-detail">{groups.filter(s=>s.total>0).map(s=><span key={s.stage}>{s.stage}: {s.done}/{s.total}</span>)}</div></Section>
  <Section number="02 / Campaign register" title="Campaigns in progress" description="Select a campaign title to open its hypothesis and step-by-step drawer."><CampaignTable d={d} items={items} open={open}/></Section><Note>Campaign creation, task edits and campaign-specific QBO attribution remain outside the read-only prototype.</Note></>
}
function Operations({d,books,delivery,verifications}:{d:Data;books:Workbook[]|null;delivery:Delivery[]|null;verifications:Verification[]|null}){
 const recorded=delivery?.filter(x=>x.next_due).sort((a,b)=>(a.next_due||'').localeCompare(b.next_due||''))??null,past=recorded?.filter(x=>x.next_due!<d.today)??null,agenda=weekAgenda(d.today,recorded||[]),shared=books?.filter(b=>b.sharing_status==='SHARED').length??null,notShared=books?.filter(b=>b.sharing_status==='NOT_SHARED').length??null,unrecorded=books?books.length-(shared||0)-(notShared||0):null
 return <><div className="p2-insight-band"><div><span className="p2-eyebrow">Completed research output</span><strong className="p2-hero-number">{format(books&&!books.some(b=>b.total_rows===null)?sum(books,w=>w.total_rows):null)} <small>rows</small></strong><p>{format(books?.length)} completed workbooks · all recorded dates</p></div><Measures label="Delivery evidence"><Measure label="Shared to SDR" value={format(shared)}/><Measure label="Verification files" value={format(verifications?.length)}/><Measure label="Recorded due dates" value={format(recorded?.length)}/></Measures></div>
  <div className="p2-split"><Section number="01 / Schedule" title="Delivery agenda" description="Next seven calendar dates; existing recorded delivery dates only.">{delivery===null?<Empty>Delivery source unavailable.</Empty>:<><div className="p2-calendar">{agenda.map(day=><div key={day.date} className={day.date===d.today?'today':''}><small>{new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'UTC'}).format(new Date(day.date+'T12:00:00Z'))}</small><b>{Number(day.date.slice(8))}</b><span>{day.items.length} due</span></div>)}</div><Note>{format(past?.length)} recorded due dates have passed. Completion or lateness is not inferred.</Note></>}</Section><Section number="02 / Handoff" title="Sharing evidence" description="Completed workbook sharing records.">{books===null?<Empty>Workbook source unavailable.</Empty>:<Mix label="Workbook sharing evidence" items={[{label:'Shared',n:shared||0,tone:'accent'},{label:'Not shared',n:notShared||0,tone:'warning'},{label:'Other / not recorded',n:unrecorded||0,tone:'muted'}]}/>}</Section></div>
  <Section number="03 / Production" title="Cleaned workbooks"><WorkbookTable d={d} books={books}/></Section><div className="p2-split"><Section number="04 / Verification" title="Client verification files"><VerificationTable records={verifications}/></Section><Section number="05 / Delivery" title="Recorded schedules">{delivery===null?<Empty>Delivery source unavailable.</Empty>:<Table headers={['Client','Next delivery date']} rows={[...delivery].sort((a,b)=>(a.next_due||'9999').localeCompare(b.next_due||'9999')).map(x=>[<Link to={clientLink(x.client_id)}>{x.client_name}</Link>,x.next_due?dayLabel(x.next_due):'Not recorded'])}/>}</Section></div></>
}
function Home(){
 return <><header className="p2-home-hero"><div><span className="p2-eyebrow">LYNX / OG 2.0 · Prototype</span><h1>One operation.<br/>Two perspectives.</h1><p>Execute the work. Understand the client. Explore the connected operational system using live business records.</p></div><div className="p2-orbit" aria-hidden="true"><div className="p2-orbit-ring ring1"/><div className="p2-orbit-ring ring2"/><div className="p2-orbit-ring ring3"/><div className="p2-orbit-core">LX</div><span className="p2-orbit-label first">Execution</span><span className="p2-orbit-label last">Intelligence</span></div></header><RoleLauncher/><div className="p2-home-grid">{(['Execution','Intelligence'] as const).map((category,i)=><section className={'p2-home-group '+category.toLowerCase()} key={category}><div className="p2-home-group-title"><span className="p2-eyebrow">0{i+1} / {category}</span><h2>{i?'Understand the business':'Move the work forward'}</h2></div>{routes.filter(r=>r.category===category).map(r=><Link key={r.path} className="p2-launch" to={ROOT+'/'+r.path}><div className="p2-launch-icon"><r.icon size={22} strokeWidth={1.5}/></div><div><strong>{r.title}</strong><p>{r.desc}</p></div><ArrowUpRight size={19}/></Link>)}</section>)}</div><div className="p2-home-foot"><i/>Live data · Verified employee access · Read-only prototype <span>Production workflows remain unchanged</span></div></>
}
export function PrototypePage(){
 const {pathname}=useLocation(),shell=useOgShell(),story=isStoryPath(pathname),role=roleRoute(pathname),[params]=useSearchParams(),canonical=pathname.replace(/\/+$/,'').toLowerCase()
 if(story&&(canonical==='/story'||canonical==='/story/today'))return <OrganizationStory/>
 // Daily Manufacturing Signals. The API checks the audience again on every read.
 if(story&&canonical===STORY_MARKET_INTELLIGENCE.href){
  if(shell?.marketIntelligence==='denied')return <Navigate replace to="/story/workspace"/>;
  return shell?.marketIntelligence==='checking'?<OgRouteLoading/>:<Suspense fallback={<OgRouteLoading/>}><MarketSignalsPage/></Suspense>;
 }
 if(story&&canonical==='/story/work/coe'){
  if(!canUseCoeWorkspace(shell?.identity))return <Navigate replace to="/story/workspace"/>;
  const workspace=<StoryCoeWorkspace key={shell?.identity?.id}/>;
  return shell?.identity?.superAdmin===true?<SdrManagementPreviewGate key={shell.identity.id}>{workspace}</SdrManagementPreviewGate>:workspace;
 }
 // COE Intelligence inside Story: same page, same server gate (COE team or admin grant).
 if(story&&canonical==='/story/work/coe-intelligence'){
  if(!shell?.identity||!canViewCoeIntelligence(shell.identity))return <Navigate replace to="/story/workspace"/>;
  return <Suspense fallback={<p role="status">Loading COE Intelligence…</p>}><OgSurface className="og-workspace"><CoeDashboardPage/></OgSurface></Suspense>;
 }
 if(story&&canonical==='/story/work/coe-delivery'){
  if(!canUseCoeWorkspace(shell?.identity))return <Navigate replace to="/story/workspace"/>;
  const owner=shell?.identity?.superAdmin===true;
  const coe=ROLES.find(r=>r.group==='COE'&&(owner?r.code==='COE':r.code.toLowerCase()===shell?.identity?.role));
  if(!coe)return <Navigate replace to="/story/workspace"/>;
  const workspace=<RoleWorkspace key={coe.code} role={coe} personalOnly={!owner} ownerCoeView={owner}/>;
  return owner?<SdrManagementPreviewGate key={shell?.identity?.id}>{workspace}</SdrManagementPreviewGate>:workspace;
 }
 // COE's verified personal workspace is the native research canvas. Delivery/accounts remains separately accessible.
 if(story&&(canonical==='/story/workspace'||canonical==='/story/work')&&canUseCoeWorkspace(shell?.identity)&&!shell?.identity?.superAdmin&&['coe','coe_atl','coe_tl'].includes(shell?.identity?.role||''))return <StoryCoeWorkspace key={shell?.identity?.id}/>;
 const campaignDetail=/^\/story\/work\/campaigns\/([^/]+)$/.exec(canonical)
 if(story&&campaignDetail){
  const id=campaignIdFromQuery(campaignDetail[1])
  if(!id||!canUseStoryCampaigns(shell?.identity))return <Navigate replace to="/story/workspace"/>
  return <Navigate replace to={storyCampaignHref(id)}/>
 }
 if(story&&canonical==='/story/work/campaigns'){
  if(!canUseStoryCampaigns(shell?.identity))return <Navigate replace to="/story/workspace"/>
  const id=campaignIdFromQuery(params.get('campaign'))
  if(id)return <Navigate replace to={storyCampaignHref(id)}/>
  return <StoryCampaignPage key={shell?.identity?.id}/>
 }
 if(story&&canonical==='/story/account-intelligence'){
  const actual=shell?.identity?.role
  if(actual&&['pm','sdr','atl','tl'].includes(actual))return <Navigate replace to={'/story/clients'+(params.size?'?'+params.toString():'')}/>
  return <Navigate replace to="/story/workspace"/>
 }
 if(story&&canonical==='/story/clients'){
  const actual=shell?.identity?.role
  if(canUseClientManagement(shell?.identity)&&(actual!=='tl'||params.get('workspace')==='management'))return <PmStory key={params.get('view')==='meetings'?'client-meetings':'account-intelligence'} intelligence clientMeetings={params.get('view')==='meetings'}/>
  if(actual==='sdr')return <SdrPersonalStory key="sdr-accounts" intelligence/>
  if(actual==='atl'||actual==='tl')return <SdrManagementStory key={'accounts-'+actual} actualRole={actual==='atl'?'ATL':'TL'} intelligence/>
 }
 if(story&&(canonical==='/story/workspace'||canonical==='/story/work')&&shell?.identity?.superAdmin&&!shell.identity.readOnly){
  const actual=shell.identity.role,verified=ROLES.find(r=>r.code.toLowerCase()===actual)
  return <SdrManagementPreviewGate key={shell.identity.id}>{actual==='pm'?<PmStory key="pm-registers"/>:actual==='sdr'?<SdrPersonalStory/>:actual==='atl'||actual==='tl'?<SdrManagementStory key={actual} actualRole={actual==='atl'?'ATL':'TL'}/>:verified?<RoleWorkspace key={verified.code} role={verified} personalOnly/>:<main className="ss-page"><h1>My Workspace</h1><p>Select a management view to inspect the current verified scope.</p><Link to="/story/">Today's Story</Link></main>}</SdrManagementPreviewGate>
 }
 if(story&&(canonical==='/story/workspace'||canonical==='/story/work')&&(shell?.identity?.role==='atl'||shell?.identity?.role==='tl'))return <SdrManagementStory key={shell.identity.id} actualRole={shell.identity.role==='atl'?'ATL':'TL'}/>
 if(story&&shell?.identity?.role==='pm'&&(canonical==='/story/workspace'||canonical==='/story/work'))return <PmStory key="pm-registers"/>
 const pmClient=/^\/story\/clients?\/([1-9]\d*)$/.exec(canonical)
 if(pmClient){
  const clientId=Number(pmClient[1]),view=clientWorkspaceView(params.get('view'))
  if(!Number.isSafeInteger(clientId))return <Navigate replace to="/story/workspace"/>
  if(view==='campaigns'){
   if(!canUseStoryCampaigns(shell?.identity))return <Navigate replace to="/story/workspace"/>
   const id=campaignIdFromQuery(params.get('campaign'))
   if(params.has('campaign')&&!id)return <main className="ss-page"><p role="alert">Invalid campaign ID.</p></main>
   return <StoryClientCampaignPage key={shell?.identity?.id+'-'+clientId+'-'+(id||'list')} clientId={clientId} campaignId={id}/>
  }
  if(canUseClientManagement(shell?.identity))return <PmStory key={clientId} clientId={clientId}/>
  if(canonical.startsWith('/story/client/')){
   if(!canUseStoryCampaigns(shell?.identity))return <Navigate replace to="/story/workspace"/>
   return <Navigate replace to={'/story/clients/'+clientId+(params.size?'?'+params.toString():'')}/>
  }
 }
 if(story&&shell?.identity?.role==='sdr'&&(canonical==='/story/workspace'||canonical==='/story/work'))return <SdrPersonalStory/>
 if(story&&shell?.identity?.role==='sdr'&&!shell.identity.superAdmin)return <Navigate replace to="/story/workspace"/>
 if(story&&canonical==='/story/work')return <Navigate replace to="/story/workspace"/>
 if(story&&pathname.replace(/\/+$/,'').toLowerCase()==='/story/targets')return <StoryTargetsPage/>
 if(story&&pathname.replace(/\/+$/,'').toLowerCase()==='/story/roles/workspace'){
  const selected=ROLES.find(r=>r.code===params.get('role'))
  return selected?<RoleWorkspace key={selected.code} role={selected} explorer/>:<main className="prototype-main p2-main"><h1>Choose a role first.</h1><Link to="/story/roles">Open the live role explorer</Link></main>
 }
 if(isStoryRolePath(pathname)&&storyRoute(pathname))return <StoryRoleExplorer/>
 if(story&&pathname.replace(/\/+$/,'').toLowerCase()==='/story/spaces')return <StorySpaces identity={shell?.identity} destinations={shell?.destinations||[]}/>
 if(story&&pathname.replace(/\/+$/,'').toLowerCase()==='/story/workspace'){
  const verifiedRole=ROLES.find(r=>r.code.toLowerCase()===shell?.identity?.role)
  return verifiedRole?<RoleWorkspace key={verifiedRole.code} role={verifiedRole} personalOnly/>:<main className="prototype-main p2-main"><h1>My workspace</h1><p>There is no mapped operational role for this identity.</p><Link to="/story/">Return to Today</Link></main>
 }
 if(storyRoute(pathname))return <StoryWorkspace/>
 return role?<RoleWorkspace key={role.code} role={role}/>:<SharedPrototypePage/>
}
function SharedPrototypePage(){
 const {pathname}=useLocation(),shell=useOgShell(),story=isStoryPath(pathname),path=prototypePathForStory(pathname).replace(/\/+$/,'').toLowerCase()
 const isHome=path===ROOT+'/explore',meeting=path===ROOT+'/pm/clientmanagement/meetings',campaign=path===ROOT+'/campaigns',ops=path===ROOT+'/coeops',manage=path===ROOT+'/pm/clientmanagement',directory=path===ROOT+'/client360'
 const match=new RegExp('^'+ROOT+'/client360/([1-9][0-9]*)$').exec(path),id=match?Number(match[1]):null
 const view=meeting?'meetings':campaign?'campaigns':ops?'operations':'portfolio'
 const known=isHome||meeting||campaign||ops||manage||directory||id!==null
 const [search,setSearch]=useState(''),[clientFilter,setClientFilter]=useState(''),[params,setParams]=useSearchParams()
 const today=todayCt(),from=params.get('from')||(meeting?today:dateOffset(today,-89)),to=params.get('to')||today
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true)
 useEffect(()=>{setSearch('');setClientFilter('')},[path])
 useEffect(()=>{
  if(isHome||!known)return
  const ctrl=new AbortController();setLoading(true);setError('');setData(null)
  const q=new URLSearchParams({view,from,to})
  void fetch('/api/prototype/data?'+q,{credentials:'same-origin',cache:'no-store',signal:ctrl.signal}).then(async r=>{const body:unknown=await r.json();if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Invalid prototype response');const payload=body as Record<string,unknown>;if(!r.ok||payload.ok!==true)throw Error(typeof payload.error==='string'?payload.error:'Prototype unavailable');return body as Data}).then(d=>{if(!ctrl.signal.aborted)setData(d)}).catch(e=>{if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'Data unavailable')}).finally(()=>{if(!ctrl.signal.aborted)setLoading(false)})
  return ()=>ctrl.abort()
 },[isHome,known,view,from,to])
 const open=(cid:string)=>setParams(p=>{const n=new URLSearchParams(p);n.set('campaign',cid);return n})
 const close=()=>setParams(p=>{const n=new URLSearchParams(p);n.delete('campaign');return n})
 const setDate=(key:string,value:string)=>{if(value)setParams(p=>{const n=new URLSearchParams(p);n.set(key,value);return n})}
 const matches:Match=(...s)=>s.some(x=>String(x??'').toLowerCase().includes(search.trim().toLowerCase()))
 const selected=(cid:number|null)=>!clientFilter||String(cid)===clientFilter
 const client=data?.clients.find(c=>c.client_id===id)
 const chosen=data?.campaigns?.find(c=>c.campaign_id===params.get('campaign')&&(id===null||c.client_id===id))
 const portfolios=useMemo(()=>data?.clients.map(c=>({...c,...stats(data,c.client_id)}))||[],[data])
 const items=portfolios.filter(c=>matches(c.client_name,c.client_id))
 const heading=manage?'Client Management':meeting?'Meeting Management':campaign?'Campaign Management':ops?'COE Operations':directory?'Client 360':id!==null?(client?.client_name||'Client '+id):'Page not found'
 const description=manage?'Focus on the clients and work that require attention.':meeting?'Every scheduled meeting, in chronological order.':campaign?'A central view of campaign hypotheses and execution.':ops?'Follow research output through delivery and verification.':directory?'Explore performance and quality across the client portfolio.':'Research, execution, production and outcomes in one place.'
 return <main className="prototype-main p2-main" data-prototype-view={isHome?'home':id!==null?'client':view}>
 {isHome?<Home/>:<><div className="p2-breadcrumb"><Link to={ROOT}>{story?'Story':'Prototype'}</Link><span>/</span>{id!==null&&<><Link to={ROOT+'/Client360'}>Client 360</Link><span>/</span></>}{heading}</div><header className="p2-page-head"><div><span className="p2-eyebrow">{directory||id!==null?'Client intelligence':'Operations'} / {story?'Story':'OG 2.0'}</span><h1>{heading}</h1><p>{description}</p></div><div className="p2-live"><i/>Live data · Read only</div></header>
 {story&&known&&<details className="p2-details"><summary>Existing operational tools</summary><StoryTools identity={shell?.identity} destinations={shell?.destinations||[]} chapter={storyChapter(pathname)} legacyOnly/></details>}
 {!known?<Empty>Unknown prototype route.</Empty>:<>
 <div className="p2-toolbar">
  {(directory||meeting||id!==null)&&<div className="p2-date-fields"><label>From (CT)<input type="date" value={from} onChange={e=>setDate('from',e.target.value)}/></label><label>To (CT)<input type="date" value={to} onChange={e=>setDate('to',e.target.value)}/></label>{story&&<button type="button" className="og3-more" onClick={()=>setParams(p=>{const q=new URLSearchParams(p),r=periodRange('lastMonth',today);q.set('from',r.from);q.set('to',r.to);return q})}>Last Month</button>}</div>}
  {id===null&&<label className="p2-search"><Search size={17}/><input type="search" aria-label="Search records" placeholder={manage||directory?'Search client…':meeting?'Search meeting…':campaign?'Search campaign…':'Search workbook…'} value={search} onChange={e=>setSearch(e.target.value)}/></label>}
  {(meeting||campaign||ops)&&data&&<label className="p2-client-filter"><span>Client</span><select value={clientFilter} onChange={e=>setClientFilter(e.target.value)}><option value="">All clients</option>{data.clients.map(c=><option key={c.client_id} value={c.client_id}>{c.client_name}</option>)}</select></label>}
  {data&&<span className="p2-timestamp">Snapshot {new Date(data.generated_at).toLocaleString()}</span>}
 </div>
 {loading&&<div role="status" className="p2-empty">Loading live records…</div>}{error&&<div role="alert" className="p2-empty p2-warn">{error}</div>}
 {data&&<>
  {manage&&<PortfolioOperations d={data} items={items} open={open}/>}
  {directory&&<PortfolioIntelligence d={data} items={items}/>}
  {meeting&&<Meetings d={data} items={(data.meetings||[]).filter(m=>selected(m.client_id)&&matches(m.response_id,m.client_name,m.company,m.pm,m.outcome))}/>}
  {campaign&&<Campaigns d={data} items={(data.campaigns||[]).filter(c=>selected(c.client_id)&&matches(c.title,c.campaign_id,label(data,c.client_id),c.owner))} open={open}/>}
  {ops&&<Operations d={data} books={data.workbooks?.filter(w=>selected(w.client_id)&&matches(w.workbook_name,w.client_name,w.workbook_id))??null} delivery={data.delivery?.filter(x=>selected(x.client_id)&&matches(x.client_name))??null} verifications={data.verifications?.filter(v=>selected(v.client_id)&&matches(v.client_name,v.filename))??null}/>}
  {id!==null&&(client?<ClientDashboard d={data} client={client} open={open}/>:<Empty>Client ID not found in the active business registry.</Empty>)}
  {(directory||id!==null)&&<details className="p2-details"><summary>Metric definitions & coverage <span>Source notes</span></summary><Note>Production QBOs = approved meeting records plus recorded NDA/RFQ on achievement date. Approval percentage = verified approved / (verified approved + rejected) for booked meetings; pending and conflicting records excluded. Meeting outcomes use scheduled CT date. Workbook dates use recorded processed timestamp (UTC date). Unresolved historical client IDs and test records are excluded from client aggregates. No workbook-to-campaign or QBO attribution.</Note></details>}
  {chosen&&<CampaignDrawer key={chosen.campaign_id} campaign={chosen} tasks={(data.tasks||[]).filter(t=>t.campaign_id===chosen.campaign_id)} close={close}/>}
 </>}
 </>}</>}
 </main>
}
