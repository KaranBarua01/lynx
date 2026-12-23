import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {ArrowRight,BookOpen,ClipboardList,Database,FolderOpen,RefreshCw,Sparkles,Users} from 'lucide-react';
import {useOgShell} from '@/features/lynx-og/shell';
import {useStoryColumnFilters,storyTextColumns} from './story-column-filters';
import {getResearchRegister,getCampaignDetail,updateCampaignTask,addCampaignNote,type ResearchRegister,type ResearchRow,type CampaignDetail,type CampaignRecord,type EvidenceSnapshot,type ResearchNoteCategory,type TaskStatus} from '../operations/campaign-client';
import {CampaignContentPanel,BriefRead} from '../operations/campaign-content-forms';
import {CampaignSchedulePanel,SchedulePerformance} from '../operations/campaign-schedule-panel';
import {CoeWorkCanvas} from './coe-work-canvas';
import type {CoeTaskCard} from './coe-linear-canvas-model';
import {CampaignEvidencePanel} from '../operations/campaign-evidence-panel';
import {CampaignAdminPanel} from '../operations/campaign-admin-panel';
import {legacyBrief,type Brief} from '../../integrations/operations/campaign-content.ts';
import {isNotRequiredTask} from '../../integrations/operations/campaign-core.ts';
import {ResizableCanvas} from './resizable-canvas';
import {campaignIdFromQuery,storyCampaignHref} from './story-client-workspace-model';
import {canUseCoeWorkspace,isCoeWorkspaceRole} from './story-paths';
import {StoryCoeResearchLists} from './story-coe-research-lists';
import {StoryCoeCleaner,type CleanerPrefill} from './story-coe-cleaner';
import {StoryCoeData} from './story-coe-data';
import {StoryCoeTeam} from './story-coe-team';
import {listSheets} from './story-coe-sheets';
import {SHEET_STATUS_LABEL,type SheetSummary} from '../operations/coe-cleaner-model';
import './story-client-canvas.css';
import '../operations/campaign-studio.css';

const btn='inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';
const human=(v:string|null|undefined)=>v?v.replaceAll('_',' ').toLowerCase().replace(/^./,x=>x.toUpperCase()):'Not recorded';
const date=(v:string|null|undefined)=>v?v.slice(0,10):'Not set';
const fmt=(v:number|null|undefined)=>v==null?'—':v.toLocaleString('en-IN');
const txt=(v:unknown)=>typeof v==='string'?v:'';
const task=(d:CampaignDetail,code:string)=>d.tasks.find(t=>t.payload.taskCode===code&&t.record_id===d.campaign.campaign_id+':TASK:'+code);
const briefOf=(c:CampaignRecord):Brief=>c.payload.brief&&typeof c.payload.brief==='object'&&!Array.isArray(c.payload.brief)?c.payload.brief as Brief:legacyBrief(c.payload,c.due_date||'');
const historical=(r:ResearchRow)=>r.simulation===1||r.client_active!==1||['CLOSED','ARCHIVED'].includes(r.status);
const labels:Record<ResearchNoteCategory,string>={CLARIFICATION_REQUEST:'Clarification request',MAPPING_CORRECTION_REQUEST:'Mapping correction request',RESEARCH_UPDATE:'Research update',REVIEW_FEEDBACK:'Review feedback'};
type Tab='brief'|'research'|'feedback'|'performance'|'admin';
const tabs:[Tab,string][]=[['brief','Research brief'],['research','Research library'],['feedback','Feedback'],['performance','Performance'],['admin','Super Admin']];
function Stat({name,value}:{name:string;value:ReactNode}){return <div className="cs-surface"><p className="text-xs text-muted-foreground">{name}</p><strong className="text-2xl font-semibold">{value}</strong></div>}
function ResearchCanvas({detail,snapshot}:{detail:CampaignDetail;snapshot:EvidenceSnapshot|null}){
 const b=briefOf(detail.campaign),research=task(detail,'LIST-01'),review=task(detail,'LIST-02');
 const books=snapshot?.entries.filter(e=>e.link.evidenceKind==='WORKBOOK')||[];
 const gate=review?detail.workflow?.[review.record_id]:undefined;
 const lines=(x:string[]|undefined)=>x?.join(' · ')||'Not recorded';
 return <section className="space-y-2" aria-label="Research journey">
  <ResizableCanvas preferenceKey="coe-research" desktopDefault={442} mobileDefault={410} toolbar={<div className="ic-toolbar"><strong>Research canvas</strong><span className="text-xs text-muted-foreground">Strategy → research → review</span></div>}>
   <div className="h-full overflow-auto p-4" tabIndex={0} aria-label="Scrollable research canvas">
    <div className="grid min-w-[880px] grid-cols-[1fr_auto_1fr_auto_1fr] items-start gap-3">
     <article className={panel}><span className="ss-kicker">01 / Campaign targeting</span><h3 className="font-semibold break-words">{detail.campaign.title}</h3><p className="text-sm whitespace-pre-wrap break-words">{b.objective||'Objective not recorded'}</p><dl className="space-y-2 text-xs"><dt className="font-semibold">Products / applications</dt><dd>{lines(b.products)} / {lines(b.applications)}</dd><dt className="font-semibold">Markets</dt><dd>{lines(b.industries)} / {lines(b.subIndustries)} / {lines(b.geographies)}</dd><dt className="font-semibold">Buyer functions / designations</dt><dd>{lines(b.buyerFunctions)} / {lines(b.designations)}</dd><dt className="font-semibold">Targets</dt><dd>{fmt(b.targetCompanies)} companies · {fmt(b.targetContacts)} contacts</dd></dl></article>
     <ArrowRight className="mt-16 text-muted-foreground" aria-hidden="true"/>
     <article className={panel}><span className="ss-kicker">02 / Prospect research</span><h3 className="font-semibold">{human(research?.status)}</h3><p className="text-xs">{research?.owner_name||'Unassigned'} · Due {date(research?.due_date)}</p><p className="text-sm">{snapshot?fmt(snapshot.metrics.preparedRows)+' prepared rows':'Evidence not loaded'}</p>{snapshot?.workbookUnavailable&&<p className="text-xs">Cleaner source unavailable.</p>}{books.map(e=><div key={e.link.record_id} className="rounded-xl border border-border p-3 text-xs space-y-1"><strong className="block break-words">{e.source?.label||'Source not verified'}</strong><div>#{e.link.sourceId} · {fmt(e.source?.preparedRows)} rows</div><div>{human(e.source?.sharing)} · {human(e.source?.verification)}</div></div>)}{snapshot&&!books.length&&<p className="text-xs text-muted-foreground">No mapped workbooks returned.</p>}{snapshot?.truncated&&<p className="text-xs">Evidence list is truncated.</p>}</article>
     <ArrowRight className="mt-16 text-muted-foreground" aria-hidden="true"/>
     <article className={panel}><span className="ss-kicker">03 / ATL review</span><h3 className="font-semibold">{isNotRequiredTask(review?.payload)?'Not required':human(review?.status)}</h3><p className="text-xs">{review?.owner_name||'Unassigned'} · Due {date(review?.due_date)}</p><p className="text-sm">{gate?.validated?'Validated list review':gate?.historicalGap?'Review evidence changed; revalidate':gate?'Awaiting current validated approval':'Review evidence unavailable'}</p><div className="border-t border-border pt-3"><span className="ss-kicker">Launch</span><p>{human(detail.campaign.status)}</p><small>Planned {date(detail.campaign.due_date)} · Actual {date(txt(detail.campaign.payload.actualLaunchDate))}</small></div></article>
    </div>
   </div>
  </ResizableCanvas>
  <p className="ss-foot">Workbook links belong to the whole campaign, not individual targeting segments. Prepared rows do not establish unique contacts or companies.</p>
 </section>
}
function CoeBriefSummary({brief,ready}:{brief:Brief;ready:boolean|undefined}){
 const tags=(v:string[])=>v.length?<div className="cl-tags">{v.map((x,i)=><span className="cl-tag" key={i}>{x}</span>)}</div>:<p className="cl-brief-text">Not specified</p>;
 const value=(v:string)=> <p className="cl-brief-text">{v||'Not specified'}</p>;
 return <section className="cl-brief-pane" aria-label="Campaign research brief"><div className="cl-section-top"><h3>What to research</h3><span>Campaign strategy · read-only</span></div><div className={'cl-requirement'+(ready===false?' blocked':'')}>{ready===true?'✓ Campaign targeting is validated. Prepare the workbook using the current strategy.':ready===false?'! Targeting validation is outstanding. Check campaign prerequisites.':'Targeting validation unavailable; existing delivery checks remain in force.'}</div><div className="cl-brief-objective"><span className="cl-brief-label">Objective</span>{value(brief.objective)}</div><div className="cl-brief-grid"><div><span className="cl-brief-label">Industries / segments</span>{tags([...brief.industries,...brief.subIndustries])}</div><div><span className="cl-brief-label">Product / capability</span>{tags(brief.products)}</div><div><span className="cl-brief-label">Applications</span>{tags(brief.applications)}</div><div><span className="cl-brief-label">Company profile</span>{value([...brief.companyTypes,brief.companySize,...brief.geographies].filter(Boolean).join(' · '))}</div><div className="wide"><span className="cl-brief-label">Qualification rules</span>{value(brief.qualification)}</div><div><span className="cl-brief-label">Exclusions</span>{value(brief.exclusions)}</div><div><span className="cl-brief-label">Buyer functions / designations</span>{tags([...brief.buyerFunctions,...brief.designations])}</div></div><details className="cl-more"><summary>More campaign intelligence</summary><p><strong>Strategic reasoning:</strong> {brief.hypothesis||'Not specified'}</p><p><strong>Reference companies and purpose:</strong> {brief.references.map(r=>r.name+' ('+human(r.purpose)+')').join(' · ')||'Not specified'}</p><p><strong>Client instructions:</strong> {brief.clientInstructions||'Not specified'}</p><p><strong>Targets:</strong> {fmt(brief.targetCompanies)} companies · {fmt(brief.targetContacts)} contacts</p></details></section>
}
/** One next action for the selected delivery: continue its saved company sheet, or start one. */
function DeliverySheetAction({campaignId,clientId,title,disabled,onClean}:{campaignId:string;clientId:number;title:string;disabled:boolean;onClean:(p:CleanerPrefill)=>void}){
 const [sheet,setSheet]=useState<SheetSummary|null|undefined>(undefined);
 useEffect(()=>{let live=true;setSheet(undefined);
  listSheets(false).then(l=>{if(live)setSheet(l.filter(x=>x.campaignId===campaignId).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0]||null)}).catch(()=>{if(live)setSheet(null)});
  return()=>{live=false}},[campaignId]);
 if(sheet===undefined)return <button type="button" className="cl-btn" disabled>Checking sheet…</button>;
 return sheet?<button type="button" className="ss-primary" disabled={disabled} onClick={()=>onClean({clientId,campaignId,sheetId:sheet.sheetId})}>Continue sheet · {SHEET_STATUS_LABEL[sheet.status]} →</button>
  :<button type="button" className="ss-primary" disabled={disabled} onClick={()=>onClean({clientId,campaignId,start:true,title})}>Start company sheet →</button>;
}

function CampaignResearchDetail({id,viewer,onBack,onChanged,focus,onFull,onLocate,onGuardChange,onClean}:{id:string;viewer:ResearchRegister;onBack:()=>void;onChanged:()=>void;focus?:CoeTaskCard;onFull?:()=>void;onLocate?:()=>void;onGuardChange?:(v:{busy:boolean;dirty:boolean})=>void;onClean?:(p:CleanerPrefill)=>void}){
 const [detail,setDetail]=useState<CampaignDetail|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [tab,setTab]=useState<Tab>('brief'),[busy,setBusy]=useState(false),[childBusy,setChildBusy]=useState(false),[childDirty,setChildDirty]=useState(false);
 const [reason,setReason]=useState(''),[note,setNote]=useState(''),[category,setCategory]=useState<ResearchNoteCategory>('CLARIFICATION_REQUEST');
 const ctrl=useRef<AbortController|null>(null);
 const load=useCallback(async()=>{
  ctrl.current?.abort();const c=new AbortController();ctrl.current=c;setLoading(true);setError('');
  try{const d=await getCampaignDetail(id,c.signal);if(d.campaign.campaign_id!==id)throw Error('Campaign identity mismatch');if(!c.signal.aborted)setDetail(d)}
  catch(e){if(!c.signal.aborted){setDetail(null);setError(e instanceof Error?e.message:'Research detail unavailable')}}
  finally{if(!c.signal.aborted)setLoading(false)}
 },[id]);
 useEffect(()=>{void load();return()=>ctrl.current?.abort()},[load]);
 const locked=busy||childBusy||loading,dirty=childDirty||!!reason.trim()||!!note.trim();
 useEffect(()=>{if(!dirty&&!busy&&!childBusy)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[dirty,busy,childBusy]);
 useEffect(()=>{onGuardChange?.({busy:busy||childBusy,dirty});return()=>onGuardChange?.({busy:false,dirty:false})},[busy,childBusy,dirty,onGuardChange]);
 const canLeave=()=>!busy&&!childBusy&&(!dirty||window.confirm('Discard unsaved research changes?'));
 const choose=(t:Tab)=>{if(t!==tab&&canLeave()){setReason('');setNote('');setChildDirty(false);setNotice('');setTab(t)}};
 const changed=()=>{void load();onChanged()};
 const admin=viewer.canAdmin&&detail?.canAdmin===true;
 const root=detail?.campaign,research=detail?task(detail,'LIST-01'):undefined,review=detail?task(detail,'LIST-02'):undefined;
 const gate=research?detail?.workflow?.[research.record_id]:undefined;
 const open=!!root&&!['CLOSED','ARCHIVED'].includes(root.status)&&root.payload.simulation!==true;
 const canSubmit=!!research&&!admin&&open&&research.owner_user_id===viewer.viewerUserId;
 const saveTask=async(status:TaskStatus)=>{
  if(!canSubmit||!research||locked||status===research.status)return;
  if((status==='BLOCKED'||research.status==='COMPLETED')&&reason.trim().length<3){setNotice('A reason is required.');return}
  if(status==='COMPLETED'&&(!gate||gate.missing.length||research.status==='BLOCKED'))return;
  setBusy(true);setNotice('');
  try{await updateCampaignTask(id,research,status,reason.trim());setReason('');await load();onChanged();setNotice(status==='COMPLETED'?'Research submitted. ATL review is the next required step.':'Research status recorded.')}
  catch(e){setNotice(e instanceof Error?e.message:'Research update failed')}finally{setBusy(false)}
 };
 const saveNote=async(e:FormEvent)=>{
  e.preventDefault();const t=category==='REVIEW_FEEDBACK'?(review||research):(research||review);if(!t||locked||note.trim().length<3)return;
  setBusy(true);setNotice('');
  try{await addCampaignNote(id,t.record_id,note.trim(),category);setNote('');await load();onChanged();setNotice('Feedback recorded in campaign history.')}
  catch(e){setNotice(e instanceof Error?e.message:'Feedback could not be saved')}finally{setBusy(false)}
 };
 const researchContent=root&&detail?<>
  {detail.schedule&&<CampaignSchedulePanel detail={detail} mode="coe" focus={focus?.deliveryId&&focus.cycleNumber!==undefined?{cycleNumber:focus.cycleNumber,deliveryId:focus.deliveryId}:undefined} readOnly={!!focus&&(!open||!detail.schedule.permissions.submit)} onChanged={changed} onDirtyChange={setChildDirty} onBusyChange={setChildBusy}/>}
  {!detail.schedule&&<>
   <CampaignEvidencePanel key={id} campaign={root} mode="workbooks" renderResearch={focus?undefined:snapshot=><ResearchCanvas detail={detail} snapshot={snapshot}/>} readOnly={!!focus&&!canSubmit} compactWorkbooks={!!focus} onChanged={changed} onDirtyChange={setChildDirty} onBusyChange={setChildBusy}/>
   <div className={panel}><div className="ss-split"><div><span className="ss-kicker">COE / Delivery</span><h2 className="text-lg font-semibold">Submit prospect research</h2><p className="text-xs text-muted-foreground">The existing Cleaner workflow remains the source of new processed workbooks. Map verified workbooks above, then confirm your deliverable.</p></div>{!dirty&&!locked&&<Link to="/DomainEngine" className={btn}>Prepare prospect data <ArrowRight size={14}/></Link>}</div>
    {!research?<p>Research task missing. Super Admin must inspect the campaign template.</p>:<><p>{research.owner_name||'Unassigned'} · Due {date(research.due_date)} · {human(research.status)}</p>{gate?.historicalGap&&<p className="ss-foot">Recorded completion no longer matches current evidence; reopen and revalidate.</p>}{!gate&&<p className="ss-foot">Validation evidence is unavailable. Submission is disabled.</p>}{gate&&gate.missing.length>0&&<div className="rounded-xl bg-muted/40 p-3 text-xs"><strong>Before submission</strong>{gate.missing.map(m=><p key={m}>{m}</p>)}</div>}
    {canSubmit?<><label className="grid gap-1 text-xs">Reason / research update<textarea className={field} rows={3} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label><div className="flex flex-wrap gap-2">{research.status!=='IN_PROGRESS'&&<button className={btn} type="button" disabled={locked||childDirty||research.status==='COMPLETED'&&reason.trim().length<3} onClick={()=>void saveTask('IN_PROGRESS')}>{research.status==='COMPLETED'?'Reopen research':'Start / resume research'}</button>}{!['BLOCKED','COMPLETED'].includes(research.status)&&<button className={btn} type="button" disabled={locked||childDirty||reason.trim().length<3} onClick={()=>void saveTask('BLOCKED')}>Mark blocked</button>}{!['COMPLETED','BLOCKED'].includes(research.status)&&<button className="ss-primary" type="button" disabled={locked||childDirty||!gate||!!gate.missing.length} onClick={()=>void saveTask('COMPLETED')}>Submit research for ATL review</button>}</div></>:<p className="ss-foot">{admin?'Use Super Admin for audited task corrections. Normal completion is reserved for the responsible workflow actor.':'Only the current assigned research owner can submit this task. Contact your manager if ownership is incorrect.'}</p>}</>}
   </div>
  </>}
</>:null;
 const feedbackContent=root&&detail?<section className={panel}><h2 className="text-lg font-semibold">Research questions & handoff history</h2><p className="text-xs text-muted-foreground">Questions and corrections are saved against the existing prospect-list tasks. The campaign owner and ATL can read them in Campaign Studio; no external notification is sent yet.</p>
    {(open||admin&&root.status!=='ARCHIVED')&&(research||review)&&<form className="space-y-3" onSubmit={e=>void saveNote(e)}><label className="grid gap-1 text-xs">Feedback type<select className={field} value={category} onChange={e=>setCategory(e.target.value as ResearchNoteCategory)}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className="grid gap-1 text-xs">Message<textarea className={field} required minLength={3} maxLength={5000} rows={4} value={note} onChange={e=>setNote(e.target.value)}/></label><button type="submit" className="ss-primary" disabled={locked||note.trim().length<3}>Record feedback</button></form>}
    {[...detail.notes,...detail.events].filter(n=>[research?.record_id,review?.record_id].filter(Boolean).includes(txt(n.payload.taskId))).sort((a,b)=>b.created_at_utc.localeCompare(a.created_at_utc)).map(n=><article key={n.record_id} className="rounded-xl border border-border p-3 space-y-1"><strong className="text-sm">{labels[txt(n.payload.category) as ResearchNoteCategory]||human(n.title)}</strong><p className="whitespace-pre-wrap break-words text-sm">{txt(n.payload.text)||txt(n.payload.reason)||human(txt(n.payload.nextStatus))}</p><p className="text-xs text-muted-foreground">{n.created_by_name||'Employee #'+n.created_by_user_id} · {n.created_at_utc.slice(0,16).replace('T',' ')} UTC</p></article>)}
  </section>:null;
 const exactFocus=!!focus&&!!detail&&(focus.deliveryId?!!detail.schedule?.cycles.some(x=>x.cycle.cycleNumber===focus.cycleNumber&&x.cycle.deliveries.some(d=>d.id===focus.deliveryId)):!detail.schedule&&research?.record_id===focus.key);
 const targeting=detail?task(detail,'PLAN-02'):undefined,targetingReady=targeting?detail?.workflow?.[targeting.record_id]?.validated:undefined;
 if(focus)return <section className="coe-linear-detail" aria-label="Selected research task">
  <header className="cl-detail-head"><div><span className="cl-eyebrow">Selected task · {focus.label} · {focus.dateKind==='completion'?'Completed':'Due'} {date(focus.date)}</span><h2>{focus.clientName} / {root?.title||focus.title}</h2><p>{id} · {root?human(briefOf(root).angle)+' angle · ':''}{focus.ownerId===viewer.viewerUserId?'Assigned to you':focus.ownerName||'Unassigned'}</p></div><div className="flex flex-wrap items-center gap-2"><span className="cl-status-chip"><i className={'cl-dot '+focus.state}/>{focus.overdue?'Overdue · ':''}{focus.status}</span>{onClean&&root&&<DeliverySheetAction campaignId={id} clientId={root.client_id} title={focus.clientName+' · '+root.title+' · '+focus.label} disabled={busy||childBusy} onClean={p=>{if(canLeave())onClean(p)}}/>}<button type="button" className="cl-btn" onClick={onLocate}>Locate on timeline</button><button type="button" className="cl-btn" disabled={busy||childBusy} onClick={()=>{if(canLeave())onFull?.()}}>Full campaign</button><button type="button" className="cl-btn" disabled={busy||childBusy} aria-label="Close selected task" onClick={()=>{if(canLeave())onBack()}}>Close</button></div></header>
  <nav className="flex flex-wrap items-center gap-2" aria-label="Research tools"><span className="text-xs text-muted-foreground">Research tools</span>{onClean&&root&&<button type="button" className="cl-btn" disabled={busy||childBusy} onClick={()=>{if(canLeave())onClean({clientId:root.client_id,campaignId:id})}}>Cleaner (upload a file)</button>}<a className="cl-btn" href="#coe-workbook-mapping">Workbooks</a><Link className="cl-btn" to="/DomainEngine">Domain Engine</Link></nav>
  {loading&&<p className="cl-notice" role="status">Loading campaign details…</p>}{error&&<p className="cl-notice" role="alert">{error}</p>}{notice&&<p className="cl-notice" role="status">{notice}</p>}
  {root&&detail&&!exactFocus&&<p className="cl-notice" role="alert">This task is no longer available for the selected identity. Refresh the workspace; no other task was selected.</p>}
  {root&&detail&&exactFocus&&<><div className="cl-detail-grid"><CoeBriefSummary brief={briefOf(root)} ready={targetingReady}/><section className="cl-mapping-pane" id="coe-workbook-mapping" aria-label="Workbook mapping"><div className="cl-section-top"><h3>Submit research evidence</h3><span>Cleaner → Campaign</span></div>{researchContent}</section></div><div className="cl-detail-foot"><details className="cl-more" style={{marginTop:0,borderTop:0,paddingTop:0}}><summary>Research notes</summary>{feedbackContent}</details><p>Task completion is evidence-based. Notes alone do not complete a delivery.</p></div></>}
 </section>;
 return <section className="cs-studio space-y-4" aria-label="COE campaign detail">
  <div className="ss-split"><button type="button" className={btn} disabled={busy||childBusy} onClick={()=>{if(canLeave())onBack()}}>← All campaigns</button><button type="button" className={btn} disabled={locked} onClick={()=>{if(canLeave()){setReason('');setNote('');void load()}}}><RefreshCw size={14}/>Refresh campaign</button></div>
  {error&&<p role="alert" className="ss-error">{error}</p>}{loading&&<p role="status">Loading campaign details…</p>}
  {root&&detail&&<><header className="cs-header"><div><span className="ss-kicker">{root.client_name||'Client #'+root.client_id} / {root.campaign_id}</span><h1>{root.title}</h1><p className="cs-header-meta">{human(root.status)} · {root.owner_name||'Campaign owner not recorded'} · Planned launch {date(root.due_date)}{root.payload.simulation===true?' · Private simulation':''}</p></div>{!detail.schedule&&!dirty&&!locked&&<Link className={btn} to={storyCampaignHref(id)}>Full Campaign Studio <ArrowRight size={14}/></Link>}</header>
  {detail.schedule?<SchedulePerformance detail={detail}/>:<div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><Stat name="Research status" value={human(research?.status)}/><Stat name="Research deadline" value={date(research?.due_date)}/><Stat name="ATL review" value={human(review?.status)}/></div>}
  {detail.scan_truncated&&<p className="ss-foot">Only the latest available task activity is shown; history is incomplete.</p>}
  <nav className="cs-tabbar" aria-label="COE campaign sections">{tabs.filter(([t])=>t!=='admin'||admin).map(([t,label])=><button type="button" key={t} aria-pressed={tab===t} disabled={locked} onClick={()=>choose(t)} className={t==='admin'?'cs-admin-tab':''}>{detail.schedule&&t==='research'?'Weekly deliveries':label}</button>)}</nav>
  {notice&&<p role="status" className="ss-status">{notice}</p>}
  {tab==='brief'&&(detail.schedule?<><section className={panel}><h2 className="font-semibold">Campaign requirements</h2><BriefRead b={briefOf(root)} studio/></section><button className="ss-primary" onClick={()=>choose('research')}>Open weekly deliveries <ArrowRight size={14}/></button></>:<CampaignContentPanel key={id} campaign={root} studio onSaved={changed} onDirtyChange={setChildDirty} onBusyChange={setChildBusy}/>)}
  {tab==='research'&&researchContent}
  {tab==='feedback'&&feedbackContent}
  {tab==='performance'&&detail.schedule&&<SchedulePerformance detail={detail}/>}
  {tab==='performance'&&!detail.schedule&&<section className="space-y-3"><div className={panel}><h2 className="text-lg font-semibold">Campaign targets</h2><div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{([['Companies',briefOf(root).targetCompanies],['Contacts',briefOf(root).targetContacts]] as const).map(([k,v])=><Stat key={k} name={k+' target'} value={fmt(v)}/>)}</div><p className="ss-foot">Unique delivered company/contact counts are not available from the current workbook summary.</p></div></section>}
  {tab==='admin'&&admin&&<CampaignAdminPanel key={id} detail={detail} onSaved={changed} onDirtyChange={setChildDirty} onBusyChange={setChildBusy}/>}
  </>}
 </section>
}
// Collect authorized query pages before applying header filters. Disclose bounded coverage.
async function getStoryResearchSnapshot(filters:Parameters<typeof getResearchRegister>[0],signal:AbortSignal):Promise<ResearchRegister>{
 const first=await getResearchRegister(filters,signal),rows=[...first.rows],seen=new Set(rows.map(r=>r.campaign_id)),cursors=new Set<string>();
 let next=first.next;
 for(let page=1;next&&page<10;page++){
  if(cursors.has(next))throw Error('Research pagination returned a repeated cursor. Refresh the register.');
  cursors.add(next);
  const batch=await getResearchRegister({...filters,after:next},signal);
  if(batch.viewerUserId!==first.viewerUserId||batch.canAdmin!==first.canAdmin)throw Error('Research authorization changed. Refresh the register.');
  for(const r of batch.rows)if(!seen.has(r.campaign_id)){rows.push(r);seen.add(r.campaign_id)}
  next=batch.next;
 }
 return {...first,rows,next};
}
export function StoryCoeWorkspace(){
 const shell=useOgShell(),allowed=canUseCoeWorkspace(shell?.identity),[params,setParams]=useSearchParams();
 const teamLead=!!shell?.identity&&!shell.identity.readOnly&&(['coe_atl','coe_tl'].includes(shell.identity.role)||shell.identity.superAdmin===true);
 const id=campaignIdFromQuery(params.get('campaign'));
 const [mode,setMode]=useState<'work'|'campaigns'|'lists'|'cleaner'|'data'|'team'>(()=>params.get('tab')==='lists'?'lists':params.get('tab')==='cleaner'?'cleaner':params.get('tab')==='data'?'data':params.get('tab')==='team'?'team':'work'),[prefill,setPrefill]=useState<CleanerPrefill|null>(null),[status,setStatus]=useState('all'),[input,setInput]=useState(''),[search,setSearch]=useState(''),[client,setClient]=useState(''),[page,setPage]=useState(0);
 const [data,setData]=useState<ResearchRegister|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const [focus,setFocus]=useState<CoeTaskCard|null>(null),[locateRevision,setLocateRevision]=useState(0);
 const guard=useRef({busy:false,dirty:false});
 const recordGuard=useCallback((v:{busy:boolean;dirty:boolean})=>{guard.current=v},[]);
 const leaveFocus=()=>!guard.current.busy&&(!guard.current.dirty||window.confirm('Discard unsaved research changes?'));
 const openFocus=(card:CoeTaskCard)=>{if(focus?.key===card.key){setFocus(card);return true;}if(!leaveFocus())return false;setFocus(card);return true};
 const refresh=useCallback(()=>setRevision(n=>n+1),[]);
 useEffect(()=>{if(!allowed)return;const c=new AbortController();setLoading(true);setError('');
  void getStoryResearchSnapshot({status:mode==='work'?'open':status,q:mode==='work'?undefined:search,clientId:mode==='work'?undefined:client?Number(client):undefined},c.signal).then(d=>{if(!c.signal.aborted)setData(d)}).catch(e=>{if(!c.signal.aborted){setData(null);setError(e instanceof Error?e.message:'COE work queue unavailable')}}).finally(()=>{if(!c.signal.aborted)setLoading(false)});
  return()=>c.abort()
 },[allowed,shell?.identity?.id,mode,status,search,client,revision]);
 const resetPage=()=>setPage(0);
 const select=(campaign:string|null)=>setParams(p=>{const q=new URLSearchParams(p);if(campaign)q.set('campaign',campaign);else q.delete('campaign');return q});
 const rows=[...(data?.rows||[])].filter(r=>mode!=='work'||r.schedule_version!==2).sort((a,b)=>Number(historical(a))-Number(historical(b))||(a.research_due||'9999').localeCompare(b.research_due||'9999')||a.campaign_id.localeCompare(b.campaign_id));
 const researchHeaders=['Campaign / client','Research owner','Research deadline','Research status','Mapped workbooks','ATL review','Planned launch',''];
 const columnFilters=useStoryColumnFilters(rows,storyTextColumns(researchHeaders),(r,k)=>[r.title+' · '+r.client_name+' · '+r.campaign_id+' · '+human(r.status),r.research_owner||'Unassigned',r.research_due,human(r.research_status),r.mapped_workbooks,human(r.review_status)+' · '+(r.review_owner||'Unassigned'),r.launch_date][Number(k)]);
 const pages=Math.max(1,Math.ceil(columnFilters.rows.length/60)),current=Math.min(page,pages-1),shown=columnFilters.rows.slice(current*60,(current+1)*60);
 useEffect(()=>setPage(0),[columnFilters.revision]);
 if(!allowed)return <main className="ss-page"><p role="alert">Verified COE or Super Admin access required.</p></main>;
 return <main className="ss-page cs-studio space-y-4" data-story-section="coe-workspace">
  {params.has('campaign')&&!id?<p role="alert">Invalid campaign identifier. <button className={btn} onClick={()=>select(null)}>Return to work queue</button></p>:id&&data?<CampaignResearchDetail key={id} id={id} viewer={data} onBack={()=>select(null)} onChanged={refresh}/>:<>
  <header className="ss-header"><div><span className="ss-kicker">LYNX / Research execution</span><h1>COE Workspace</h1><p>From campaign strategy to verified prospect delivery and feedback.</p></div><div className="flex flex-wrap gap-2"><Link to="/story/work/coe-delivery" className={btn}>Delivery & accounts</Link><Link to="/story/work/coe-intelligence" className={btn}>COE Intelligence</Link><Link to="/DomainEngine" className={btn}>Domain Engine</Link><button className={btn} disabled={loading} onClick={refresh}><RefreshCw size={14}/>Refresh</button></div></header>
  {data?.canAdmin&&<p className="ss-foot">Verified Super Admin · All clients, including inactive-client history, archived campaigns and private simulations. Use the Super Admin tab to edit any selected campaign.</p>}
  <nav className="cs-tabbar" aria-label="COE workspace sections"><button type="button" aria-pressed={mode==='work'} onClick={()=>{if(leaveFocus()){setFocus(null);setMode('work');resetPage()}}}><ClipboardList size={15}/>My Work</button><button type="button" aria-pressed={mode==='campaigns'} onClick={()=>{if(leaveFocus()){setFocus(null);setMode('campaigns');resetPage()}}}><BookOpen size={15}/>Campaigns</button><button type="button" aria-pressed={mode==='lists'} onClick={()=>{if(leaveFocus()){setFocus(null);setMode('lists')}}}><FolderOpen size={15}/>Research lists</button><button type="button" aria-pressed={mode==='cleaner'} onClick={()=>{if(leaveFocus()){setFocus(null);setPrefill(null);setMode('cleaner')}}}><Sparkles size={15}/>Cleaner</button>{teamLead&&<button type="button" aria-pressed={mode==='team'} onClick={()=>{if(leaveFocus()){setFocus(null);setMode('team')}}}><Users size={15}/>Team</button>}{isCoeWorkspaceRole(shell?.identity)&&!teamLead&&<button type="button" aria-pressed={mode==='data'} onClick={()=>{if(leaveFocus()){setFocus(null);setMode('data')}}}><Database size={15}/>COE data</button>}</nav>
  {mode==='data'&&isCoeWorkspaceRole(shell?.identity)&&<StoryCoeData/>}
  {mode==='team'&&teamLead&&<StoryCoeTeam showDataActions={isCoeWorkspaceRole(shell?.identity)} onOpenSheet={s=>{setPrefill({clientId:s.clientId,campaignId:s.campaignId||undefined,sheetId:s.sheetId});setMode('cleaner')}} onOpenContactList={contactListId=>{setPrefill({contactListId});setMode('cleaner')}}/>}
  {mode==='lists'&&<StoryCoeResearchLists onOpenCompanyList={sheetId=>{setPrefill({sheetId});setMode('cleaner')}} onNewCompanyList={(clientId,campaignId)=>{setPrefill({clientId,campaignId:campaignId||undefined,start:true});setMode('cleaner')}} onOpenContactList={(contactListId,addContacts)=>{setPrefill({contactListId,...(addContacts?{addContacts}:{})});setMode('cleaner')}}/>}
  {mode==='cleaner'&&<StoryCoeCleaner key={prefill?JSON.stringify(prefill):'blank'} prefill={prefill} onLists={()=>{setPrefill(null);setMode('lists')}}/>}
  {mode==='work'&&data&&<><CoeWorkCanvas research={data} revision={revision} selected={focus} onOpen={openFocus} locateRevision={locateRevision}/>{focus&&<CampaignResearchDetail key={focus.key} id={focus.campaignId} viewer={data} focus={focus} onBack={()=>setFocus(null)} onFull={()=>{setFocus(null);select(focus.campaignId)}} onLocate={()=>setLocateRevision(n=>n+1)} onGuardChange={recordGuard} onChanged={refresh} onClean={p=>{setFocus(null);setPrefill(p);setMode('cleaner')}}/>}</>}
  {mode==='work'&&loading&&!data&&<p role="status">Loading research tasks…</p>}{mode==='work'&&error&&<p role="alert" className="ss-error">{error} <button className={btn} onClick={refresh}>Retry</button></p>}
  {mode==='campaigns'&&<section className={panel}><div className="ss-split"><div><h2 className="text-lg font-semibold">Campaign register</h2><p className="text-xs text-muted-foreground">Open any authorized campaign to view its brief, map workbooks, see feedback and performance. Page ordered by research deadline.</p></div>{data&&!loading&&<strong>{fmt(data.total)} matching campaigns</strong>}</div>
  <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();setSearch(input.trim());resetPage()}}><label className="grid gap-1 text-xs flex-1 min-w-[160px]">Search campaign or client<input className={field} aria-label="Search research campaigns" value={input} maxLength={100} onChange={e=>setInput(e.target.value)}/></label><label className="grid gap-1 text-xs">Client ID<input className={field+' w-28'} inputMode="numeric" pattern="[1-9][0-9]*" value={client} onChange={e=>{if(!e.target.value||/^[1-9][0-9]*$/.test(e.target.value)&&Number.isSafeInteger(Number(e.target.value))){setClient(e.target.value);resetPage()}}}/></label>{<label className="grid gap-1 text-xs">Lifecycle<select className={field} value={status} onChange={e=>{setStatus(e.target.value);resetPage()}}><option value="all">All authorized</option><option value="open">Open</option><option value="closed">Closed</option>{data?.canAdmin&&<><option value="archived">Archived</option><option value="simulation">Private simulations</option></>}</select></label>}<button className={btn} type="submit" disabled={loading}>Search</button></form>
  {loading&&<p role="status">Loading research campaigns…</p>}{error&&<p role="alert" className="ss-error">{error} <button className={btn} onClick={refresh}>Retry</button></p>}
  {!loading&&!error&&data&&<>{data.next&&<p className="swb-warning" role="status">Source coverage is truncated to 600 campaigns. Narrow the existing client or search filters for complete coverage.</p>}{columnFilters.exportButton("COE research campaigns",!!data.next)}{columnFilters.controls}{!columnFilters.rows.length?<p>No campaigns match the current verified scope and filters.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[920px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr>{researchHeaders.map((x,i)=><th key={i} className="p-3 border-b border-border">{x}{columnFilters.button(String(i))}</th>)}</tr></thead><tbody>{shown.map(r=><tr key={r.campaign_id} className="border-b border-border"><td className="p-3"><strong className="block">{r.title}</strong><small>{r.client_name} · {r.campaign_id} · {human(r.status)}{r.simulation?' · Simulation':''}{r.client_active!==1?' · Inactive client':''}</small></td><td className="p-3">{r.research_owner||'Unassigned'}</td><td className="p-3">{date(r.research_due)}{!historical(r)&&r.research_status!=='COMPLETED'&&r.research_due&&r.research_due<data.today&&<span className="block text-xs font-semibold">Overdue</span>}</td><td className="p-3">{human(r.research_status)}</td><td className="p-3"><Database size={14} className="inline mr-1"/>{fmt(r.mapped_workbooks)}</td><td className="p-3">{human(r.review_status)}<small className="block">{r.review_owner||'Unassigned'}</small></td><td className="p-3">{date(r.launch_date)}</td><td className="p-3"><button className={btn} type="button" onClick={()=>select(r.campaign_id)} aria-label={'Open research '+r.campaign_id}>Open <ArrowRight size={14}/></button></td></tr>)}</tbody></table></div>}<div className="flex items-center justify-end gap-2"><span className="text-xs">Page {current+1} / {pages} · {shown.length} shown of {columnFilters.rows.length}</span><button className={btn} disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><button className={btn} disabled={current>=pages-1} onClick={()=>setPage(current+1)}>Next</button></div></>}
  </section>}
  </>}
 </main>
}
