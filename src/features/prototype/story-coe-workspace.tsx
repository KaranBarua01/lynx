import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent,type MutableRefObject,type ReactNode} from 'react';
import {Link,useNavigate,useSearchParams} from 'react-router-dom';
import {ArrowRight,ArrowLeftRight,RefreshCw,RotateCw,Sparkles,Table2} from 'lucide-react';
import {useOgShell} from '@/features/lynx-og/shell';
import {useStoryColumnFilters,storyTextColumns} from './story-column-filters';
import {getResearchRegister,getCampaignDetail,updateCampaignTask,addCampaignNote,type ResearchRegister,type ResearchRow,type CampaignDetail,type EvidenceSnapshot,type ResearchNoteCategory,type TaskStatus} from '../operations/campaign-client';
import {CampaignContentPanel,BriefRead} from '../operations/campaign-content-forms';
import {CampaignSchedulePanel,SchedulePerformance} from '../operations/campaign-schedule-panel';
import {CampaignEvidencePanel} from '../operations/campaign-evidence-panel';
import {CampaignAdminPanel} from '../operations/campaign-admin-panel';
import type {Brief} from '../../integrations/operations/campaign-content.ts';
import {isNotRequiredTask} from '../../integrations/operations/campaign-core.ts';
import type {CoeTaskCard} from './coe-linear-canvas-model';
import {ResizableCanvas} from './resizable-canvas';
import {campaignIdFromQuery,storyCampaignHref} from './story-client-workspace-model';
import {canUseCoeWorkspace,isCoeWorkspaceRole} from './story-paths';
import {briefOf,shortDate} from './story-coe-brief';
import {BillableQbos} from './billable-qbos';
import {StoryCoeCleaner} from './story-coe-cleaner';
import {CampaignUpdates} from './story-coe-clean';
import {StoryCoeData} from './story-coe-data';
import {listParam,useLibrary} from './story-coe-library';
import type {ListRef} from './story-coe-lists';
import {StoryCoeResearch} from './story-coe-research';
import {StoryCoeTeam} from './story-coe-team';
import {Dialog,dayTime} from './story-coe-ui';
import {CoeHero,CoeQueue,TaskDraft,listsForTask,queueOrder,share,taskAmount,taskLabel,taskState,useCoeTasks} from './story-coe-work';
import type {Library} from './story-coe-workbooks';
import './story-client-canvas.css';
import '../operations/campaign-studio.css';
import './coe-studio.css';

const btn='cx-btn',field='cx-field',panel='cx-datacard';
const human=(v:string|null|undefined)=>v?v.replaceAll('_',' ').toLowerCase().replace(/^./,x=>x.toUpperCase()):'Not recorded';
const date=(v:string|null|undefined)=>v?v.slice(0,10):'Not set';
const fmt=(v:number|null|undefined)=>v==null?'—':v.toLocaleString('en-IN');
const txt=(v:unknown)=>typeof v==='string'?v:'';
const task=(d:CampaignDetail,code:string)=>d.tasks.find(t=>t.payload.taskCode===code&&t.record_id===d.campaign.campaign_id+':TASK:'+code);
const historical=(r:ResearchRow)=>r.simulation===1||r.client_active!==1||['CLOSED','ARCHIVED'].includes(r.status);
const labels:Record<ResearchNoteCategory,string>={CLARIFICATION_REQUEST:'Clarification request',MAPPING_CORRECTION_REQUEST:'Mapping correction request',RESEARCH_UPDATE:'Research update',REVIEW_FEEDBACK:'Review feedback'};
type Tab='brief'|'research'|'feedback'|'performance'|'admin';
const tabs:[Tab,string][]=[['brief','Research brief'],['research','Research library'],['feedback','Feedback'],['performance','Performance'],['admin','Super Admin']];
function Stat({name,value}:{name:string;value:ReactNode}){return <div className="cx-stat"><small>{name}</small><strong>{value}</strong></div>}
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
/** Everything the brief column says about the campaign, short enough to stay beside the draft. */
function TaskBrief({brief,ready}:{brief:Brief;ready:boolean|undefined}){
 const chips=(v:string[])=>v.length?<div className="cx-chips">{v.map((x,i)=><span className="cx-chip" key={i}>{x}</span>)}</div>:<p>Not specified</p>,group=(label:string,body:ReactNode)=><div className="cx-group"><span className="cx-label">{label}</span>{body}</div>,line=(v:string[])=><p>{v.filter(Boolean).join(' · ')||'Not specified'}</p>;
 return <><h3>What are we researching?</h3><p>{brief.objective||'Objective not recorded'}</p>
  {ready===false&&<p className="cx-warn" style={{margin:'9px 0 0'}}>Targeting validation is outstanding. Check the campaign prerequisites.</p>}
  {group('Target industries',chips([...brief.industries,...brief.subIndustries]))}{group('Products / capabilities',line([...brief.products,...brief.applications]))}{group('Buyer profiles',line([...brief.buyerFunctions,...brief.designations]))}
  {group('Qualification',<p>{[[...brief.geographies,...brief.companyTypes,brief.companySize].filter(Boolean).join(' · '),brief.qualification,brief.exclusions?'Exclude: '+brief.exclusions:''].filter(Boolean).join('\n')||'Not specified'}</p>)}
  <details className="cx-group"><summary className="cx-link">More from the brief</summary><p style={{marginTop:8}}>{[brief.hypothesis?'Reasoning: '+brief.hypothesis:'',brief.references.length?'Reference companies: '+brief.references.map(r=>r.name+' ('+human(r.purpose)+')').join(' · '):'',brief.clientInstructions?'Client instructions: '+brief.clientInstructions:'','Targets: '+fmt(brief.targetCompanies)+' companies · '+fmt(brief.targetContacts)+' contacts'].filter(Boolean).join('\n\n')}</p></details></>;
}
type BriefTab='brief'|'deliveries'|'feedback'|'performance';
const BRIEF_TABS:[BriefTab,string][]=[['brief','Research brief'],['deliveries','Deliveries'],['feedback','Feedback'],['performance','Performance']];
type Side='draft'|'evidence'|'reuse'|'bridge';
type TaskTools={siblings:CoeTaskCard[];library:Library;ready:boolean;dataTools:boolean;expanded:boolean;draftGuard:MutableRefObject<(()=>Promise<boolean>)|null>;onExpand:(on:boolean)=>void;onSelect:(c:CoeTaskCard)=>void;onResearch:(ref:ListRef|null)=>void;onCleaner:()=>void};

function CampaignResearchDetail({id,viewer,onBack,onChanged,focus,tools,onFull,onGuardChange}:{id:string;viewer:ResearchRegister;onBack:()=>void;onChanged:()=>void;/** The selected task and its tools; without them this is the full campaign. */focus?:CoeTaskCard;tools?:TaskTools;onFull?:()=>void;onGuardChange?:(v:{busy:boolean;dirty:boolean})=>void}){
 const [briefOn,setBriefOn]=useState(true),[briefTab,setBriefTab]=useState<BriefTab>('brief'),[side,setSide]=useState<Side>('draft'),[seen,setSeen]=useState(false),[noting,setNoting]=useState(false),[clean,setClean]=useState(0);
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
  try{await addCampaignNote(id,t.record_id,note.trim(),category);setNote('');setNoting(false);await load();onChanged();setNotice('Note recorded in the campaign history.')}
  catch(e){setNotice(e instanceof Error?e.message:'Feedback could not be saved')}finally{setBusy(false)}
 };
 const researchContent=root&&detail?<>
  {detail.schedule&&<CampaignSchedulePanel detail={detail} mode="coe" focus={focus?.deliveryId&&focus.cycleNumber!==undefined?{cycleNumber:focus.cycleNumber,deliveryId:focus.deliveryId}:undefined} readOnly={!!focus&&(!open||!detail.schedule.permissions.submit)} onChanged={changed} onDirtyChange={setChildDirty} onBusyChange={setChildBusy}/>}
  {!detail.schedule&&<>
   <CampaignEvidencePanel key={id} campaign={root} mode="workbooks" renderResearch={focus?undefined:snapshot=><ResearchCanvas detail={detail} snapshot={snapshot}/>} readOnly={!!focus&&!canSubmit} compactWorkbooks={!!focus} onChanged={changed} onDirtyChange={setChildDirty} onBusyChange={setChildBusy}/>
   <div className={panel}><div className="ss-split"><div><span className="cx-eyebrow">COE / Delivery</span><h2 className="text-lg font-semibold">Submit prospect research</h2><p className="text-xs text-muted-foreground">The existing Cleaner workflow remains the source of new processed workbooks. Map verified workbooks above, then confirm your deliverable.</p></div>{!dirty&&!locked&&<Link to="/DomainEngine" className={btn}>Prepare prospect data <ArrowRight size={14}/></Link>}</div>
    {!research?<p>Research task missing. Super Admin must inspect the campaign template.</p>:<><p>{research.owner_name||'Unassigned'} · Due {date(research.due_date)} · {human(research.status)}</p>{gate?.historicalGap&&<p className="cx-note">Recorded completion no longer matches current evidence; reopen and revalidate.</p>}{!gate&&<p className="cx-note">Validation evidence is unavailable. Submission is disabled.</p>}{gate&&gate.missing.length>0&&<div className="rounded-xl bg-muted/40 p-3 text-xs"><strong>Before submission</strong>{gate.missing.map(m=><p key={m}>{m}</p>)}</div>}
    {canSubmit?<><label className="grid gap-1 text-xs">Reason / research update<textarea className={field} rows={3} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label><div className="flex flex-wrap gap-2">{research.status!=='IN_PROGRESS'&&<button className={btn} type="button" disabled={locked||childDirty||research.status==='COMPLETED'&&reason.trim().length<3} onClick={()=>void saveTask('IN_PROGRESS')}>{research.status==='COMPLETED'?'Reopen research':'Start / resume research'}</button>}{!['BLOCKED','COMPLETED'].includes(research.status)&&<button className={btn} type="button" disabled={locked||childDirty||reason.trim().length<3} onClick={()=>void saveTask('BLOCKED')}>Mark blocked</button>}{!['COMPLETED','BLOCKED'].includes(research.status)&&<button className="ss-primary" type="button" disabled={locked||childDirty||!gate||!!gate.missing.length} onClick={()=>void saveTask('COMPLETED')}>Submit research for ATL review</button>}</div></>:<p className="cx-note">{admin?'Use Super Admin for audited task corrections. Normal completion is reserved for the responsible workflow actor.':'Only the current assigned research owner can submit this task. Contact your manager if ownership is incorrect.'}</p>}</>}
   </div>
  </>}
</>:null;
 const canNote=!!root&&(open||admin&&root.status!=='ARCHIVED')&&!!(research||review);
 const noteForm=canNote?<form className="cx-form space-y-3" onSubmit={e=>void saveNote(e)}><label className="grid gap-1 text-xs">Feedback type<select className={field} value={category} onChange={e=>setCategory(e.target.value as ResearchNoteCategory)}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className="grid gap-1 text-xs">Message<textarea className={field} required minLength={3} maxLength={5000} rows={4} value={note} onChange={e=>setNote(e.target.value)}/></label><p className="cx-note">The campaign owner and ATL can read this in Campaign Studio. No notification is sent, and a note does not complete a delivery.</p><button type="submit" className="cx-btn primary" style={{justifySelf:"end"}} disabled={locked||note.trim().length<3}>{busy?'Saving…':'Record feedback'}</button></form>:null;
 const history=detail?[...detail.notes,...detail.events].filter(n=>[research?.record_id,review?.record_id].filter(Boolean).includes(txt(n.payload.taskId))).sort((a,b)=>b.created_at_utc.localeCompare(a.created_at_utc)):[];
 const historyList=(limit?:number)=>history.slice(0,limit).map(n=><article key={n.record_id} className="cx-group"><strong style={{fontSize:12}}>{labels[txt(n.payload.category) as ResearchNoteCategory]||human(n.title)}</strong><p className="whitespace-pre-wrap break-words">{txt(n.payload.text)||txt(n.payload.reason)||human(txt(n.payload.nextStatus))}</p><p className="cx-note">{n.created_by_name||'Employee #'+n.created_by_user_id} · {dayTime(n.created_at_utc)}</p></article>);
 const feedbackContent=root&&detail?<section className={panel}><h2 className="text-lg font-semibold">Research questions & handoff history</h2>{noteForm}{historyList()}{!history.length&&<p className="cx-note">No questions or updates yet.</p>}</section>:null;
 const exactFocus=!!focus&&!!detail&&(focus.deliveryId?!!detail.schedule?.cycles.some(x=>x.cycle.cycleNumber===focus.cycleNumber&&x.cycle.deliveries.some(d=>d.id===focus.deliveryId)):!detail.schedule&&research?.record_id===focus.key);
 const targeting=detail?task(detail,'PLAN-02'):undefined,targetingReady=targeting?detail?.workflow?.[targeting.record_id]?.validated:undefined;
 if(focus&&tools){
  const state=taskState(focus),mine=tools.siblings,done=mine.filter(c=>c.completed),show=(next:Side)=>{if(next==='evidence')setSeen(true);setSide(next)};
  const cleaner=()=>{if(listsForTask(focus,tools.library.contacts).length){setSide('draft');setClean(n=>n+1)}else if(canLeave())tools.onCleaner()};
  const tool=(key:Side,label:string,icon:ReactNode)=><button type="button" className="cx-tool" aria-pressed={side===key} onClick={()=>show(side===key?'draft':key)}><span>{icon}</span>{label}</button>;
  return <section className={'cx-panel cx-task'+(tools.expanded&&side==='draft'?' cx-focus':'')} aria-label="Selected research task" data-task={focus.key}>
   <header className="cx-work-head"><div className="min-w-0"><span className="cx-eyebrow">{focus.clientName} / {taskLabel(focus)}{focus.week===null?'':' delivery'}</span><div className="cx-headline"><h2>{root?.title||focus.title}</h2><span className={'cx-pill '+state.tone}>{state.label}</span></div><p className="cx-sub">{focus.dateKind==='completion'?'Completed ':'Due '}{shortDate(focus.date)} · {focus.ownerId===viewer.viewerUserId?'Assigned to you':focus.ownerName||'Unassigned'} · Research preparation</p></div>
    <div className="flex flex-wrap items-center gap-2"><button type="button" className="cx-btn primary" onClick={()=>{const l=listsForTask(focus,tools.library.contacts)[0];if(canLeave())tools.onResearch(l?{kind:'contacts',id:l.listId}:null)}}>Research ↗</button><button type="button" className="cx-btn" aria-pressed={briefOn} onClick={()=>setBriefOn(!briefOn)}>Brief ◧</button>{canNote&&<button type="button" className="cx-btn" disabled={locked} onClick={()=>setNoting(true)}>＋ Research note</button>}<button type="button" className="cx-btn soft" disabled={busy||childBusy} onClick={()=>{if(canLeave())onFull?.()}}>Campaign details ↗</button></div></header>
   {error&&<p className="cx-alert" role="alert" style={{marginTop:12}}>{error} <button type="button" className="cx-link" onClick={()=>void load()}>Retry</button></p>}{notice&&<p className="cx-info" role="status" style={{marginTop:12}}>{notice}</p>}
   {root&&detail&&!exactFocus&&<p className="cx-alert" role="alert" style={{marginTop:12}}>This task is no longer available to you. Refresh the workspace.</p>}
   <div className="cx-workgrid" data-brief={briefOn?'on':'off'}>
    {briefOn&&<aside className="cx-brief" aria-label="Campaign research brief"><div className="cx-briefnav" role="group" aria-label="Brief sections">{BRIEF_TABS.map(([k,l])=><button key={k} type="button" aria-pressed={briefTab===k} onClick={()=>setBriefTab(k)}>{l}</button>)}</div>
     {!root||!detail?<p role="status">{loading?'Loading the brief…':'The brief could not be loaded.'}</p>
     :briefTab==='brief'?<TaskBrief brief={briefOf(root)} ready={targetingReady}/>
     :briefTab==='deliveries'?<><h3>Deliveries</h3>{mine.map(c=>{const s=taskState(c);return <button key={c.key} type="button" className="cx-delivery" aria-current={c.key===focus.key} onClick={()=>tools.onSelect(c)}><span><b>{taskLabel(c)}</b> · {shortDate(c.date)}</span><span className="cx-note"><i className={'cx-dot '+s.tone}/> {s.label} · {taskAmount(c)}</span></button>})}{review&&!detail.schedule&&<p style={{marginTop:10}}>ATL review: {isNotRequiredTask(review.payload)?'not required':human(review.status)+' · '+(review.owner_name||'Unassigned')}</p>}</>
     :briefTab==='feedback'?<><h3>Feedback</h3>{canNote&&<button type="button" className="cx-btn" disabled={locked} onClick={()=>setNoting(true)}>＋ Research note</button>}{historyList(20)}{!history.length&&<p style={{marginTop:10}}>No questions or updates yet.</p>}</>
     :<><h3>Performance</h3>{([['Deliveries submitted',done.length+' of '+mine.length],['Overdue',fmt(mine.filter(c=>c.overdue).length)],['Prepared rows',fmt(mine.reduce((n,c)=>n+(c.rows||0),0))],['Company target',fmt(briefOf(root).targetCompanies)],['Contact target',fmt(briefOf(root).targetContacts)]] as const).map(([k,v])=><div className="cx-group" key={k}><span className="cx-label">{k}</span><strong style={{fontSize:15}}>{v}</strong></div>)}<p>Prepared rows are not unique companies or contacts.</p></>}
     <div className="cx-deliverybox"><span className="cx-label">Delivery progress</span><strong>{taskAmount(focus)}</strong>{focus.benchmark!==null&&<div className="cx-meter" role="progressbar" aria-label="Prepared rows" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share(focus))}><i style={{width:share(focus)+'%'}}/></div>}<p style={{marginTop:6}}>{focus.benchmark!==null?Math.round(share(focus))+'% of the recorded target':'No row target is recorded'}</p></div>
    </aside>}
    <div className="min-w-0">
     <div className="cx-toolrow" role="group" aria-label="Research tools"><button type="button" className="cx-tool" onClick={cleaner}><span><Sparkles size={13}/></span>Cleaner</button>{tools.dataTools&&tool('reuse','COE Reuse',<RotateCw size={13}/>)}{tool('evidence','Workbooks',<Table2 size={13}/>)}{tools.dataTools&&tool('bridge','Bridge',<ArrowLeftRight size={13}/>)}{side!=='draft'&&<button type="button" className="cx-tool" onClick={()=>setSide('draft')}>← Back to the draft</button>}</div>
     <div hidden={side!=='draft'}><TaskDraft task={focus} library={tools.library} ready={tools.ready} guard={tools.draftGuard} expanded={tools.expanded&&side==='draft'} onExpand={tools.onExpand} onOpenResearch={ref=>{if(canLeave())tools.onResearch(ref)}} onEvidence={()=>show('evidence')} cleanRequest={clean}/></div>
     {seen&&<section className="cx-embed" hidden={side!=='evidence'} aria-label="Workbook mapping">{exactFocus?researchContent:<p role="status">Loading workbooks…</p>}</section>}
     {(side==='reuse'||side==='bridge')&&<StoryCoeData only={side}/>}
    </div>
   </div>
   {noting&&<Dialog label="Research note" title="Research note" subtitle={focus.clientName+' · '+(root?.title||focus.title)} busy={busy} onClose={()=>{if(!note.trim()||window.confirm('Discard this note?')){setNote('');setNoting(false)}}}>{noteForm}</Dialog>}
  </section>;
 }
 return <section className="cx-panel cx-embed cs-studio space-y-4" aria-label="COE campaign detail">
  <div className="ss-split"><button type="button" className={btn} disabled={busy||childBusy} onClick={()=>{if(canLeave())onBack()}}>← All campaigns</button><button type="button" className={btn} disabled={locked} onClick={()=>{if(canLeave()){setReason('');setNote('');void load()}}}><RefreshCw size={14}/>Refresh campaign</button></div>
  {error&&<p role="alert" className="cx-alert">{error}</p>}{loading&&<p role="status">Loading campaign details…</p>}
  {root&&detail&&<><header className="cx-work-head"><div><span className="cx-eyebrow">{root.client_name||'Client #'+root.client_id} / {root.campaign_id}</span><h2>{root.title}</h2><p className="cx-sub">{human(root.status)} · {root.owner_name||'Campaign owner not recorded'} · Planned launch {date(root.due_date)}{root.payload.simulation===true?' · Private simulation':''}</p></div>{!detail.schedule&&!dirty&&!locked&&<Link className={btn} to={storyCampaignHref(id)}>Full Campaign Studio <ArrowRight size={14}/></Link>}</header>
  {detail.schedule?<SchedulePerformance detail={detail}/>:<div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><Stat name="Research status" value={human(research?.status)}/><Stat name="Research deadline" value={date(research?.due_date)}/><Stat name="ATL review" value={human(review?.status)}/></div>}
  {detail.scan_truncated&&<p className="cx-note">Only the latest available task activity is shown; history is incomplete.</p>}
  <nav className="cs-tabbar" aria-label="COE campaign sections">{tabs.filter(([t])=>t!=='admin'||admin).map(([t,label])=><button type="button" key={t} aria-pressed={tab===t} disabled={locked} onClick={()=>choose(t)} className={t==='admin'?'cs-admin-tab':''}>{detail.schedule&&t==='research'?'Weekly deliveries':label}</button>)}</nav>
  {notice&&<p role="status" className="cx-info">{notice}</p>}
  {tab==='brief'&&(detail.schedule?<><section className={panel}><h2 className="font-semibold">Campaign requirements</h2><BriefRead b={briefOf(root)} studio/></section><button className="ss-primary" onClick={()=>choose('research')}>Open weekly deliveries <ArrowRight size={14}/></button></>:<CampaignContentPanel key={id} campaign={root} studio onSaved={changed} onDirtyChange={setChildDirty} onBusyChange={setChildBusy}/>)}
  {tab==='research'&&researchContent}
  {tab==='feedback'&&feedbackContent}
  {tab==='performance'&&detail.schedule&&<SchedulePerformance detail={detail}/>}
  {tab==='performance'&&!detail.schedule&&<section className="space-y-3"><div className={panel}><h2 className="text-lg font-semibold">Campaign targets</h2><div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{([['Companies',briefOf(root).targetCompanies],['Contacts',briefOf(root).targetContacts]] as const).map(([k,v])=><Stat key={k} name={k+' target'} value={fmt(v)}/>)}</div><p className="cx-note">Unique delivered company/contact counts are not available from the current workbook summary.</p></div></section>}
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
/** The campaign register: the complete authorized list, with the reference's columns first. */
function CampaignRegister({base,cards,revision,onOpen,onHome}:{base:ResearchRegister|null;cards:readonly CoeTaskCard[];revision:number;onOpen:(campaignId:string)=>void;onHome:()=>void}){
 const [status,setStatus]=useState('all'),[input,setInput]=useState(''),[search,setSearch]=useState(''),[client,setClient]=useState(''),[page,setPage]=useState(0),[again,setAgain]=useState(0);
 const [data,setData]=useState<ResearchRegister|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 useEffect(()=>{const c=new AbortController();setLoading(true);setError('');
  void getStoryResearchSnapshot({status,q:search,clientId:client?Number(client):undefined},c.signal).then(d=>{if(!c.signal.aborted)setData(d)}).catch(e=>{if(!c.signal.aborted){setData(null);setError(e instanceof Error?e.message:'Campaign register unavailable')}}).finally(()=>{if(!c.signal.aborted)setLoading(false)});
  return()=>c.abort()},[status,search,client,revision,again]);
 const rows=useMemo(()=>[...(data?.rows||[])].sort((a,b)=>Number(historical(a))-Number(historical(b))||(a.research_due||'9999').localeCompare(b.research_due||'9999')||a.campaign_id.localeCompare(b.campaign_id)),[data]);
 const clients=useMemo(()=>[...new Map([...(base?.rows||[]),...rows].map(r=>[r.client_id,r.client_name]))].sort((a,b)=>a[1].localeCompare(b[1])),[base,rows]);
 const prepared=useMemo(()=>{const m=new Map<string,{rows:number;target:number|null}>();for(const c of cards)if(c.rows!==null){const p=m.get(c.campaignId)||{rows:0,target:null};m.set(c.campaignId,{rows:p.rows+c.rows,target:c.benchmark===null?p.target:(p.target||0)+c.benchmark})}return m},[cards]);
 const headers=['Client','Campaign','Owner','Due','Status','Prepared rows','Workbooks','ATL review','Planned launch',''],amount=(r:ResearchRow)=>{const p=prepared.get(r.campaign_id);return p?fmt(p.rows)+(p.target===null?'':' / '+fmt(p.target)):'—'};
 const late=(r:ResearchRow)=>!historical(r)&&r.research_status!=='COMPLETED'&&!!r.research_due&&!!data&&r.research_due<data.today;
 const filters=useStoryColumnFilters(rows,storyTextColumns(headers),(r,k)=>[r.client_name,r.title+' · '+r.campaign_id+' · '+human(r.status),r.research_owner||'Unassigned',r.research_due,human(r.research_status),prepared.get(r.campaign_id)?.rows??null,r.mapped_workbooks,human(r.review_status)+' · '+(r.review_owner||'Unassigned'),r.launch_date][Number(k)]);
 const pages=Math.max(1,Math.ceil(filters.rows.length/60)),current=Math.min(page,pages-1),shown=filters.rows.slice(current*60,(current+1)*60);
 useEffect(()=>setPage(0),[filters.revision,status,search,client]);
 return <section className="cx-panel" aria-label="Campaign register">
  <div className="cx-work-head"><div><span className="cx-eyebrow">COE / Campaigns</span><h2>Campaign register</h2><p className="cx-sub">{data&&!loading?fmt(data.total)+(data.total===1?' campaign':' campaigns')+' · ordered by research deadline':'Every campaign you are authorized to see.'}</p></div><button type="button" className={btn} onClick={onHome}>Back to My Work</button></div>
  <form className="cx-controls" style={{padding:'12px 0'}} onSubmit={e=>{e.preventDefault();setSearch(input.trim())}}><input className={field} type="search" style={{flex:'1 1 220px',maxWidth:360}} aria-label="Search research campaigns" placeholder="Search client or campaign" value={input} maxLength={100} onChange={e=>setInput(e.target.value)}/>
   <select className={field} aria-label="Client" value={client} onChange={e=>setClient(e.target.value)}><option value="">All clients</option>{clients.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
   <select className={field} aria-label="Lifecycle" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All authorized</option><option value="open">Open</option><option value="closed">Closed</option>{base?.canAdmin&&<><option value="archived">Archived</option><option value="simulation">Private simulations</option></>}</select>
   <button className={btn} type="submit" disabled={loading}>Search</button>{!loading&&!error&&data&&filters.exportButton('COE research campaigns',!!data.next)}</form>
  {loading&&<p role="status" className="cx-note">Loading campaigns…</p>}{error&&<p role="alert" className="cx-alert">{error} <button type="button" className="cx-link" onClick={()=>setAgain(n=>n+1)}>Retry</button></p>}
  {!loading&&!error&&data&&<>{data.next&&<p className="cx-warn" role="status">Only the first 600 campaigns are loaded. Search or pick a client to see the others.</p>}{filters.controls}
   {!filters.rows.length?<p className="cx-empty">No campaigns match these filters.</p>:<div className="cx-scroll-x"><table className="cx-table" style={{minWidth:980}}><thead><tr>{headers.map((x,i)=><th key={i}>{x}{filters.button(String(i))}</th>)}</tr></thead><tbody>{shown.map(r=><tr key={r.campaign_id}>
    <td><strong>{r.client_name}</strong>{r.client_active!==1&&<small>Inactive client</small>}</td><td>{r.title}<small>{r.campaign_id} · {human(r.status)}{r.simulation?' · Simulation':''}</small></td><td>{r.research_owner||'Unassigned'}</td><td style={{whiteSpace:'nowrap'}}>{shortDate(r.research_due)}</td>
    <td><span className={'cx-pill '+(late(r)?'overdue':r.research_status==='COMPLETED'?'submitted':r.research_status==='BLOCKED'?'blocked':r.research_status==='IN_PROGRESS'?'progress':'')}>{late(r)?'Overdue':human(r.research_status)}</span></td><td>{amount(r)}</td><td>{fmt(r.mapped_workbooks)}</td><td>{human(r.review_status)}<small>{r.review_owner||'Unassigned'}</small></td><td style={{whiteSpace:'nowrap'}}>{shortDate(r.launch_date)}</td>
    <td><button className={btn} type="button" onClick={()=>onOpen(r.campaign_id)} aria-label={'Open research '+r.campaign_id}>Open →</button></td></tr>)}</tbody></table></div>}
   {pages>1&&<div className="flex items-center justify-end gap-2" style={{marginTop:10}}><span className="cx-note">Page {current+1} / {pages} · {shown.length} of {filters.rows.length}</span><button type="button" className={btn} disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><button type="button" className={btn} disabled={current>=pages-1} onClick={()=>setPage(current+1)}>Next</button></div>}</>}
 </section>;
}

type Mode='work'|'research'|'campaigns'|'team'|'billable'|'cleaner'|'data';
const LINKS=[['/story/work/coe-delivery','Delivery & Accounts'],['/story/work/coe-intelligence','COE Intelligence'],['/DomainEngine','Domain Engine']] as const;
function CoeNav({mode,team,data,onMode,onManage,onLeave,right}:{mode:Mode;team:boolean;data:boolean;onMode:(m:Mode)=>void;onManage:()=>void;/** Resolves false when unsaved work should keep the person here. */onLeave:()=>Promise<boolean>;right:ReactNode}){
 const [more,setMore]=useState(false),box=useRef<HTMLDivElement>(null),tabs=useRef<HTMLDivElement>(null),navigate=useNavigate();
 // On a phone the tabs scroll sideways; keep the open one in view without moving the page.
 useEffect(()=>{const bar=tabs.current,on=bar?.querySelector('[aria-current=page]');if(!bar||!on)return;const a=bar.getBoundingClientRect(),b=on.getBoundingClientRect();if(b.right>a.right)bar.scrollLeft+=b.right-a.right;else if(b.left<a.left)bar.scrollLeft-=a.left-b.left},[mode]);
 useEffect(()=>{if(!more)return;const away=(e:PointerEvent)=>{if(!box.current?.contains(e.target as Node))setMore(false)},esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){setMore(false);box.current?.querySelector('button')?.focus()}};document.addEventListener('pointerdown',away);document.addEventListener('keydown',esc);return()=>{document.removeEventListener('pointerdown',away);document.removeEventListener('keydown',esc)}},[more]);
 const tab=(m:Mode,label:string)=><button key={m} type="button" className="cx-tab" aria-current={mode===m?'page':undefined} onClick={()=>onMode(m)}>{label}</button>,item=(label:string,run:()=>void)=><button type="button" onClick={()=>{setMore(false);run()}}>{label}</button>;
 return <nav className="cx-nav" aria-label="COE workspace sections"><div className="cx-nav-main" ref={tabs}>{tab('work','My Work')}{tab('research','Research')}{tab('campaigns','Campaigns')}{team&&tab('team','Team')}{tab('billable','Billable QBOs')}</div>
  <div className="cx-more" ref={box}><button type="button" aria-expanded={more} data-on={mode==='cleaner'||mode==='data'} onClick={()=>setMore(!more)}>More ▾</button>{more&&<div className="cx-pop">{LINKS.map(([to,label])=><Link key={to} to={to} onClick={e=>{if(e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();setMore(false);void onLeave().then(ok=>{if(ok)navigate(to)})}}>{label}</Link>)}<hr/>{item('Manage Lists',onManage)}{item('Clean a file',()=>onMode('cleaner'))}{data&&item('Bridge, Outreach & Reuse',()=>onMode('data'))}</div>}</div>
  <div className="cx-nav-right">{right}</div></nav>;
}
export function StoryCoeWorkspace(){
 const shell=useOgShell(),identity=shell?.identity,allowed=canUseCoeWorkspace(identity),[params,setParams]=useSearchParams();
 const coeRole=isCoeWorkspaceRole(identity),teamLead=!!identity&&!identity.readOnly&&(['coe_atl','coe_tl'].includes(identity.role)||identity.superAdmin===true);
 const id=campaignIdFromQuery(params.get('campaign')),tab=params.get('tab');
 const mode:Mode=tab==='lists'||tab==='research'?'research':tab==='campaigns'?'campaigns':tab==='team'&&teamLead?'team':tab==='billable'?'billable':tab==='cleaner'?'cleaner':tab==='data'&&coeRole?'data':'work';
 const [data,setData]=useState<ResearchRegister|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const [focus,setFocus]=useState<CoeTaskCard|null>(null),[chosenScope,setScope]=useState<'mine'|'team'|null>(null),[expanded,setExpanded]=useState(false),[cleanFor,setCleanFor]=useState<{client:number;campaign:string}|null>(null);
 const wanted=!!id||mode==='work'||mode==='campaigns'||mode==='team',asked=useRef(false);if(wanted)asked.current=true;const need=asked.current;
 useEffect(()=>{if(!allowed||!need)return;const c=new AbortController();setLoading(true);setError('');
  void getStoryResearchSnapshot({status:'open'},c.signal).then(d=>{if(!c.signal.aborted)setData(d)}).catch(e=>{if(!c.signal.aborted){setData(null);setError(e instanceof Error?e.message:'COE work queue unavailable')}}).finally(()=>{if(!c.signal.aborted)setLoading(false)});
  return()=>c.abort()},[allowed,identity?.id,need,revision]);
 const refresh=useCallback(()=>setRevision(n=>n+1),[]),tasks=useCoeTasks(data,revision),{cards}=tasks;
 const own=cards.some(c=>c.ownerId===data?.viewerUserId),scope=chosenScope||(own||!cards.length?'mine':'team');
 const heroCards=mode==='team'||scope==='team'?cards:cards.filter(c=>c.ownerId===data?.viewerUserId);
 // The first task to work on, chosen once; afterwards the selection only follows fresh data.
 const picked=useRef(false);
 useEffect(()=>{if(tasks.loading||!data||!cards.length)return;if(!picked.current){picked.current=true;const mine=[...cards].sort(queueOrder),me=(c:CoeTaskCard)=>c.ownerId===data.viewerUserId&&!c.completed;setFocus(mine.find(c=>me(c)&&c.date===data.today)||mine.find(me)||mine.find(c=>!c.completed)||mine[0]);return}
  setFocus(f=>f&&cards.find(c=>c.key===f.key)||f)},[tasks.loading,data,cards]);

 // Every page change asks the open page first, so unsaved edits are sent or the person decides.
 const research=useRef<(()=>Promise<boolean>)|null>(null),draft=useRef<(()=>Promise<boolean>)|null>(null),detail=useRef({busy:false,dirty:false}),recordGuard=useCallback((v:{busy:boolean;dirty:boolean})=>{detail.current=v},[]);
 const leave=async()=>{if(detail.current.busy||detail.current.dirty&&!window.confirm('Discard unsaved research changes?'))return false;return (await research.current?.()??true)&&(await draft.current?.()??true)};
 const visit=(next:Mode,extra:Record<string,string>={})=>void leave().then(ok=>{if(!ok)return;setExpanded(false);setParams(p=>{const q=new URLSearchParams(p);for(const k of ['campaign','tab','client','for','list','open'])q.delete(k);if(next!=='work')q.set('tab',next);for(const [k,v] of Object.entries(extra))if(v)q.set(k,v);return q})});
 const goto=(next:Mode)=>{if(next===mode&&!id)return;setCleanFor(null);visit(next)};
 const select=(campaign:string|null)=>setParams(p=>{const q=new URLSearchParams(p);if(campaign)q.set('campaign',campaign);else q.delete('campaign');return q});
 const openTask=async(card:CoeTaskCard)=>{if(focus?.key!==card.key&&!await leave())return false;setFocus(card);return true};
 const openList=(ref:ListRef|null,client?:number,campaign?:string|null)=>visit('research',{client:client?String(client):'',for:campaign||'',list:listParam(ref)});
 const library=useLibrary(focus?.clientId??null,mode==='work'||mode==='team');
 if(!allowed)return <main className="ss-page"><p role="alert">Verified COE or Super Admin access required.</p></main>;
 const failed=error&&<p role="alert" className="cx-alert">{error} <button type="button" className="cx-link" onClick={refresh}>Retry</button></p>,waiting=loading&&!data&&<p role="status" className="cx-note">Loading research tasks…</p>;
 const showHero=!id&&(mode==='work'||mode==='campaigns'||mode==='team');
 return <main className={'coe-studio'+(mode==='research'&&!id?' cx-research':'')} data-story-section="coe-workspace"><h1 className="sr-only">COE Workspace</h1>
  <CoeNav mode={mode} team={teamLead} data={coeRole&&!teamLead} onMode={goto} onManage={()=>visit('research',{open:'manage',client:params.get('client')||'',for:params.get('for')||'',list:params.get('list')||''})} onLeave={leave} right={<>{data?.canAdmin&&showHero&&<span title="All clients, including inactive-client history, archived campaigns and private simulations.">Super Admin · all clients</span>}{mode!=='research'&&mode!=='billable'&&<button type="button" className="cx-link" disabled={loading} onClick={()=>{refresh();library.library.refresh()}}><RefreshCw size={12} style={{display:'inline',verticalAlign:'-2px'}}/> Refresh</button>}</>}/>
  <CampaignUpdates onDone={refresh}/>
  {params.has('campaign')&&!id?<p role="alert" className="cx-alert">Invalid campaign identifier. <button type="button" className="cx-link" onClick={()=>select(null)}>Return to the workspace</button></p>
  :id?data?<CampaignResearchDetail key={id} id={id} viewer={data} onBack={()=>select(null)} onChanged={refresh} onGuardChange={recordGuard}/>:failed||waiting
  :<>
   {showHero&&<CoeHero cards={heroCards} team={mode==='team'||scope==='team'} today={data?.today}/>}
   {mode==='work'&&(data?<><CoeQueue research={data} cards={cards} loading={tasks.loading} error={tasks.error} schedule={tasks.schedule} selected={focus} scope={scope} onScope={setScope} onOpen={openTask}/>
    {library.error&&<p role="alert" className="cx-alert">{library.error}</p>}
    {focus&&<CampaignResearchDetail key={focus.key} id={focus.campaignId} viewer={data} focus={focus} onBack={()=>setFocus(null)} onFull={()=>void leave().then(ok=>{if(ok)select(focus.campaignId)})} onGuardChange={recordGuard} onChanged={refresh}
     tools={{siblings:cards.filter(c=>c.campaignId===focus.campaignId).sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')),library:library.library,ready:library.ready,dataTools:coeRole,expanded,draftGuard:draft,onExpand:setExpanded,onSelect:c=>void openTask(c),onResearch:ref=>openList(ref,focus.clientId,focus.campaignId),onCleaner:()=>{setCleanFor({client:focus.clientId,campaign:focus.campaignId});visit('cleaner')}}}/>}</>:waiting)}
   {mode!=='research'&&mode!=='billable'&&mode!=='cleaner'&&mode!=='data'&&failed}
   {mode==='campaigns'&&<CampaignRegister base={data} cards={cards} revision={revision} onOpen={select} onHome={()=>goto('work')}/>}
   {mode==='team'&&(data?<StoryCoeTeam cards={cards} library={library.library} ready={library.ready} error={library.error} dataTools={coeRole} onOpenList={openList} onOpenTask={card=>{setScope('team');setFocus(card);goto('work')}} onOpenCampaign={select}/>:waiting)}
   {/* Someone with a COE role sees their own scope, even as a Super Admin; the preview is for a Super Admin without one. */}
   {mode==='billable'&&<BillableQbos role="COE" preview={coeRole?undefined:{role:'COE'}}/>}
   {mode==='research'&&<StoryCoeResearch guard={research}/>}
   {mode==='cleaner'&&<StoryCoeCleaner client={cleanFor?.client} campaign={cleanFor?.campaign} expanded={expanded} onExpand={setExpanded} onOpenList={(listId,clientId)=>openList({kind:'contacts',id:listId},clientId)}/>}
   {mode==='data'&&<section className="cx-panel space-y-4"><div className="cx-work-head"><div><span className="cx-eyebrow">COE / Data</span><h2>Bridge, Outreach & Reuse</h2></div></div><StoryCoeData/></section>}
  </>}
 </main>;
}
