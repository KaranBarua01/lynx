import {useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {applyMoves,proposeBalance,applyAllocationDraft,allocationDraftChanges,rebaseAllocationDraft,allocationPerformanceKey,globalLoad,effectiveCapacity,clusterLocal,metrics,performanceTotals,ratio,shortfall,total,sum,validCount,type Plan,type Patch,type Account,type Person,type Move,type Performance} from './call-allocation-model.ts'
import {chicagoDay} from './story-simple-model.ts'
import './call-allocation.css'
import {DenseRegister} from './story-dense-register'
import {DailyAllocationView} from './call-allocation-daily'
import type {DailyPlan} from './call-allocation-daily-model.ts'

const fmt=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('en-US')
const pct=(n:number|null)=>n==null?'—':n+'%'
const key=(n:number)=>String(n)
const gap=(a:Account,n=total(a))=>a.target==null?'Target not configured':n<a.target?fmt(a.target-n)+' short':n>a.target?fmt(n-a.target)+' extra':'Target met'
const gapClass=(a:Account,n=total(a))=>a.target==null?'ca-muted':n<a.target?'ca-bad':'ca-good'
type Tab='accounts'|'people'|'performance'|'overview'
type Drawer={type:'account'|'person'|'capacity'|'balance'|'unassigned';id?:number}
type Change=Omit<Patch,'expectedVersion'>
const API='/api/lynx-call-allocation'
class AllocationRequestError extends Error{
 readonly status:number
 readonly retryAfter:number
 constructor(message:string,status:number,retryAfter=0){super(message);this.status=status;this.retryAfter=retryAfter}
}
async function request<T>(query='',patch?:Patch,signal?:AbortSignal):Promise<T>{
 const r=await fetch(API+query,{credentials:'same-origin',cache:'no-store',signal,...(patch?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)}:{})})
 const raw:unknown=await r.json().catch(()=>null)
 const b=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{}
 const delay=Number(r.headers.get('Retry-After'))
 if(!r.ok||b.ok!==true)throw new AllocationRequestError(typeof b.error==='string'?b.error:'Allocation source unavailable',r.status,r.status===429&&Number.isFinite(delay)&&delay>0?Math.min(300,delay):r.status===429?60:0)
 return b as T
}
function Meter({value,max,util=false}:{value:number;max:number|null;util?:boolean}){
 const balance=max===null?null:max-value,percent=max===null?null:ratio(value,max),width=max===null?0:max>0?Math.min(100,value/max*100):value>0?100:0
 return <div className={'ca-cover '+(util?'ca-util':'')}><div className="ca-util-line"><span>{pct(percent)}</span>{util&&balance!==null&&<span className={'ca-balance '+(balance<0?'ca-bad':balance===0?'ca-good':'ca-warn')}>{fmt(Math.abs(balance))} {balance<0?'over':'left'}</span>}</div><div className={'ca-meter '+(balance===null?'':util&&balance<0?'over':balance>0?'low':'high')} role="meter" aria-label={util?'Utilization':'Target coverage'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(width)}><i style={{width:width+'%'}}/></div></div>
}
function Pair({a,b,title}:{a:ReactNode;b:ReactNode;title:string}){return <span className="ca-pair" title={title}><b>{a}</b><i>|</i><span>{b}</span></span>}
function Stat({label,value,note,tone='',edit}:{label:string;value:ReactNode;note:ReactNode;tone?:string;edit?:()=>void}){return <div className="ca-stat"><div className="ca-stat-title">{label}</div>{edit&&<button className="ca-edit" onClick={edit}>Edit ↗</button>}<div className={'ca-stat-value '+tone}>{value}</div><div className="ca-muted ca-small">{note}</div></div>}
function Mini({label,value}:{label:string;value:ReactNode}){return <div className="ca-mini"><small>{label}</small><b>{value}</b></div>}
function Count({value,save,disabled=false,label}:{value:number|null;save:(v:number|null)=>void;disabled?:boolean;label:string}){
 // A clean field renders the current draft directly. Never copy a prop into
 // state in an effect, or blur an untouched stale value back into the draft.
 const [editing,setEditing]=useState<string|null>(null),typed=useRef<string|null>(null)
 const commit=()=>{const raw=typed.current;typed.current=null;setEditing(null);if(raw===null||disabled)return;const n=raw.trim()===''?null:Number(raw);if(n===null||validCount(n)){if(n!==value)save(n)}}
 return <input className="ca-field" aria-label={label} type="number" min={0} max={1000000} value={editing??(value===null?'':String(value))} disabled={disabled} onChange={e=>{typed.current=e.target.value;setEditing(e.target.value)}} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){typed.current=null;setEditing(null);e.currentTarget.blur()}}}/>
}
type CountUpdate=number|((current:number)=>number)
function Step({value,save,disabled,label}:{value:number;save:(n:CountUpdate)=>void;disabled:boolean;label:string}){
 // The operation is a delta, not an absolute count from a rendered closure.
 return <div className="ca-step"><button type="button" disabled={disabled||value===0} onClick={()=>save(current=>Math.max(0,current-25))} aria-label={'Subtract 25 '+label}>−</button><Count value={value} save={n=>save(n??0)} disabled={disabled} label={label}/><button type="button" disabled={disabled||value>999975} onClick={()=>save(current=>Math.min(1000000,current+25))} aria-label={'Add 25 '+label}>+</button></div>
}
function Modal({title,desc,children,close,busy,foot,actions}:{title:string;desc:string;children:ReactNode;close:()=>void;busy:boolean;foot?:ReactNode;actions?:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const d=ref.current;d?.showModal();return()=>d?.close()},[])
 return <dialog className="ca-drawer" ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}} onClick={e=>{if(e.target===e.currentTarget&&!busy)close()}}><div className="ca-drawer-head"><div><div className="ca-kicker">Quick edit</div><h2>{title}</h2><p>{desc}</p></div><button className="ca-quiet" disabled={busy} autoFocus onClick={close} aria-label="Close">×</button></div><div className="ca-drawer-body">{children}</div><div className="ca-drawer-foot" style={{flexWrap:'wrap'}}>{actions}{foot??<button className="ca-secondary" disabled={busy} onClick={close}>Done</button>}</div></dialog>
}
function inverse(plan:Plan,patch:Change):Change{
 const old:Change={}
 if(patch.clients)old.clients=patch.clients.flatMap(c=>{const a=plan.accounts.find(x=>x.id===c.clientId);return a?[{clientId:a.id,atlId:a.cluster,target:a.target,alloc:{...a.alloc}}]:[]})
 if(patch.sdrCapacity)old.sdrCapacity=Object.fromEntries(Object.keys(patch.sdrCapacity).map(id=>[id,plan.people.find(p=>key(p.id)===id)?.override??null]))
 if(patch.atlCapacity)old.atlCapacity=Object.fromEntries(Object.keys(patch.atlCapacity).map(id=>[id,plan.clusters.find(c=>key(c.id)===id)?.override??null]))
 if(patch.standard!==undefined)old.standard=plan.standard
 return old
}
export function CallAllocation({ownerManager,onPendingChange,focusCluster=null}:{ownerManager?:number;onPendingChange?:(pending:boolean)=>void;focusCluster?:number|null}){
 const [mode,setMode]=useState<'standard'|'daily'>('standard'),[pending,setPending]=useState(false),[initialDay,setInitialDay]=useState('')
 const update=useCallback((value:boolean)=>{setPending(value);onPendingChange?.(value)},[onPendingChange])
 const select=(next:typeof mode,day='')=>{if(next===mode||pending&&!window.confirm('Leave with unsaved allocation changes?'))return;setInitialDay(day);setMode(next)}
 return <div><nav className="ss-period" aria-label="Allocation plan mode"><button type="button" aria-pressed={mode==='standard'} onClick={()=>select('standard')}>Standard Plan</button><button type="button" aria-pressed={mode==='daily'} onClick={()=>select('daily')}>Availability &amp; Leave</button></nav>{mode==='standard'?<StandardCallAllocation ownerManager={ownerManager} onPendingChange={update} onDailyPlan={day=>select('daily',day)} focusCluster={focusCluster}/>:<DailyAllocationView ownerManager={ownerManager} onPendingChange={update} initialDay={initialDay}/>}</div>
}
function StandardCallAllocation({ownerManager,onPendingChange,onDailyPlan,focusCluster}:{ownerManager?:number;onPendingChange?:(pending:boolean)=>void;onDailyPlan:(day:string)=>void;focusCluster:number|null}){
 const params=ownerManager?new URLSearchParams({ownerManage:'1',manager:String(ownerManager)}):new URLSearchParams()
 const scope=params.toString(),path=scope?'?'+scope:'',withQuery=(p:Record<string,string>)=>'?'+new URLSearchParams({...Object.fromEntries(params),...p})
 const [plan,setPlan]=useState<Plan|null>(null),[baseline,setBaseline]=useState<Plan|null>(null),[selected,setSelected]=useState<number|null>(null),[tab,setTab]=useState<Tab>('accounts'),[gapsOnly,setGapsOnly]=useState(false),[drawer,setDrawer]=useState<Drawer|null>(null)
 useEffect(()=>{if(focusCluster!==null&&plan?.clusters.some(c=>c.id===focusCluster))setSelected(focusCluster)},[focusCluster,plan])
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[history,setHistory]=useState<Plan[]>([]),[savedUndo,setSavedUndo]=useState<{patch:Change;version:number}|null>(null),[reload,setReload]=useState(0)
 const [conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false),[retryUntil,setRetryUntil]=useState(0)
 const [period,setPeriod]=useState({from:chicagoDay().slice(0,7)+'-01',to:chicagoDay()}),[performance,setPerformance]=useState<Performance|null>(null),[perfError,setPerfError]=useState(''),[perfMode,setPerfMode]=useState<'clients'|'people'>('clients'),[perfReload,setPerfReload]=useState(0)
 const [availability,setAvailability]=useState<{scope:string;plan:DailyPlan}|null>(null),[availabilityDay,setAvailabilityDay]=useState(''),[availabilityError,setAvailabilityError]=useState(''),[availabilityReload,setAvailabilityReload]=useState(0)
 const verifiedAvailability=availability?.scope===scope&&availability.plan.today===chicagoDay()?availability.plan:null
 const lock=useRef(false),alive=useRef(true),draftRef=useRef<Plan|null>(null),baseRef=useRef<Plan|null>(null)
 const perfCache=useRef(new Map<string,{data:Performance;at:number}>())
 const installDraft=(p:Plan|null)=>{draftRef.current=p;setPlan(p)}
 const installBase=(p:Plan|null)=>{baseRef.current=p;setBaseline(p)}
 const changes=useMemo(()=>baseline&&plan?allocationDraftChanges(baseline,plan):{},[baseline,plan])
 const dirty=Object.keys(changes).length>0
 const pending=dirty||busy||uncertain
 const perfVisible=tab==='people'||tab==='performance'||drawer?.type==='person'
 const perfKey=baseline?scope+'|'+allocationPerformanceKey(baseline,period.from,period.to):''
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
 useEffect(()=>{onPendingChange?.(pending);return()=>onPendingChange?.(false)},[pending,onPendingChange])
 useEffect(()=>{
  if(!pending)return
  const leave=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''}
  const follow=(e:MouseEvent)=>{const a=(e.target as Element|null)?.closest('a[href]') as HTMLAnchorElement|null
   if(!a||a.target==='_blank'||a.hasAttribute('download')||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||a.href===location.href)return
   if(!window.confirm('Leave with unsaved allocation changes?')){e.preventDefault();e.stopPropagation()}
  }
  window.addEventListener('beforeunload',leave);document.addEventListener('click',follow,true)
  return()=>{window.removeEventListener('beforeunload',leave);document.removeEventListener('click',follow,true)}
 },[pending])
 useEffect(()=>{if(!retryUntil)return;const id=setTimeout(()=>setRetryUntil(0),Math.max(0,retryUntil-Date.now()));return()=>clearTimeout(id)},[retryUntil])
 useEffect(()=>{
  const c=new AbortController();setLoading(true);setError('');setNotice('');setConflict(false);setUncertain(false);setRetryUntil(0)
  installDraft(null);installBase(null);setDrawer(null);setHistory([]);setSavedUndo(null);perfCache.current.clear()
  request<Plan>(path,undefined,c.signal).then(p=>{if(!c.signal.aborted){installBase(p);installDraft(p);setSelected(focusCluster!==null&&p.clusters.some(c=>c.id===focusCluster)?focusCluster:p.clusters[0]?.id??null)}}).catch(e=>{if(!c.signal.aborted)setError(String(e.message??e))}).finally(()=>{if(!c.signal.aborted)setLoading(false)})
  return()=>c.abort()
 },[scope,reload])
 useEffect(()=>{
  if(!perfKey||!perfVisible)return
  setPerfError('')
  const cached=perfCache.current.get(perfKey)
  if(cached&&Date.now()-cached.at<60000){setPerformance(cached.data);return}
  setPerformance(null)
  const a=Date.parse(period.from+'T00:00:00Z'),b=Date.parse(period.to+'T00:00:00Z')
  if(!Number.isFinite(a)||!Number.isFinite(b)||a>b||b-a>92*86400000||period.to>chicagoDay()){setPerfError('Choose a valid reporting range of at most 93 days.');return}
  const c=new AbortController()
  const id=setTimeout(()=>{request<Performance>(withQuery({view:'performance',...period}),undefined,c.signal).then(p=>{if(!c.signal.aborted){if(perfCache.current.size>=8)perfCache.current.delete(perfCache.current.keys().next().value!);perfCache.current.set(perfKey,{data:p,at:Date.now()});setPerformance(p)}}).catch(e=>{if(!c.signal.aborted)setPerfError(String(e.message??e))})},350)
  return()=>{clearTimeout(id);c.abort()}
 },[perfKey,perfVisible,perfReload])
 // Read the existing daily snapshot once on entry to SDR workload. Changing
 // the selected date is local and cannot alter standard allocations.
 useEffect(()=>{
  if(tab!=='people')return
  const c=new AbortController();setAvailability(null);setAvailabilityError('')
  request<DailyPlan>(withQuery({view:'daily'}),undefined,c.signal).then(p=>{
   if(c.signal.aborted)return
   if(p?.ok!==true||!Array.isArray(p.days)||p.days.length!==3||!Array.isArray(p.people)||p.today!==chicagoDay())throw Error('Leave status unavailable; refresh the daily plan.')
   setAvailability({scope,plan:p});setAvailabilityDay(d=>p.days.includes(d)?d:p.today)
  }).catch(e=>{if(!c.signal.aborted)setAvailabilityError(e instanceof Error?e.message:'Leave status unavailable')})
  return()=>c.abort()
 },[scope,tab,reload,availabilityReload])
 const refreshPerformance=()=>{perfCache.current.delete(perfKey);setPerfReload(n=>n+1)}
 // Every editor and redistribution action updates a local preview. Only the
 // explicit commit below performs an allocation POST.
 const save=async(change:Change)=>{
  const previous=draftRef.current
  if(!previous||lock.current||!previous.canEdit||conflict||uncertain)return
  try{const next=applyAllocationDraft(previous,change);if(!Object.keys(allocationDraftChanges(previous,next)).length)return
   setHistory(h=>[...h.slice(-29),previous]);installDraft(next);setError('');setNotice('')
  }catch(e){setError(String((e as Error).message??e))}
 }
 const undo=()=>{
  if(lock.current||conflict||uncertain)return
  if(history.length){installDraft(history[history.length-1]);setHistory(h=>h.slice(0,-1));setNotice('Last draft edit undone');return}
  if(!dirty&&savedUndo&&baseRef.current?.version===savedUndo.version){void save(savedUndo.patch);setSavedUndo(null);setNotice('Previous saved change staged for review')}
 }
 const commit=async()=>{
  const b=baseRef.current,d=draftRef.current
  if(!b||!d||lock.current||!b.canEdit||conflict||retryUntil>Date.now())return
  const change=allocationDraftChanges(b,d)
  if(!Object.keys(change).length)return
  if((change.clients?.length??0)>100){setError('A save supports up to 100 changed clients. Undo or discard some edits before saving.');return}
  lock.current=true;setBusy(true);setError('');setNotice('')
  try{
   const result=await request<{ok:true;version:number;plan:Plan;already?:boolean}>(path,{...change,expectedVersion:b.version})
   const next=result.plan
   if(!next||next.ok!==true||next.version!==result.version||next.version<b.version||next.version>b.version+1||!Array.isArray(next.accounts)||!Array.isArray(next.people)||!Array.isArray(next.clusters))throw Error('Save confirmation unavailable. Retry the same draft to verify the result.')
   if(!alive.current)return
   installBase(next);installDraft(next);setHistory([]);setConflict(false);setUncertain(false)
   const reversible=!(change.clients??[]).some(c=>!b.accounts.some(a=>a.id===c.clientId))
   setSavedUndo(reversible&&next.version>b.version?{patch:inverse(b,change),version:next.version}:null)
   setNotice(result.already?'Previous save confirmed':'Changes saved')
  }catch(e){
   if(!alive.current)return
   const status=e instanceof AllocationRequestError?e.status:0
   setError(String((e as Error).message??e))
   if(status===429){setRetryUntil(Date.now()+Math.max(1,(e as AllocationRequestError).retryAfter)*1000)}
   else if(status===409){setConflict(true);setUncertain(false)}
   else if(status===401){installBase(null);installDraft(null);setHistory([]);setSavedUndo(null);perfCache.current.clear();setPerformance(null)}
   else if(status===0||status>=500)setUncertain(true)
  }finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 const reviewLatest=async()=>{
  const b=baseRef.current,d=draftRef.current
  if(!b||!d||lock.current||retryUntil>Date.now())return
  lock.current=true;setBusy(true);setError('')
  try{const latest=await request<Plan>(path);if(!alive.current)return
   const next=rebaseAllocationDraft(b,d,latest)
   installBase(latest);installDraft(next);setHistory([]);setSavedUndo(null);setConflict(false);setUncertain(false);setNotice('Latest plan reviewed. Check your draft and save again.')
  }catch(e){if(alive.current){setError(String((e as Error).message??e));if(e instanceof AllocationRequestError&&e.status===429)setRetryUntil(Date.now()+e.retryAfter*1000)}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 const refreshPlan=()=>{if(lock.current)return;if(pending&&!window.confirm('Discard your unsaved draft and load the latest confirmed plan?'))return;setReload(n=>n+1)}
 const discard=()=>{if(lock.current)return;if(conflict||uncertain){refreshPlan();return}if(dirty&&!window.confirm('Discard all unsaved allocation changes?'))return;installDraft(baseRef.current);setHistory([]);setError('');setNotice('Draft discarded')}
 const p=plan
 const suggestion=useMemo(()=>p?proposeBalance(p,selected):[],[p,selected])
 if(!p)return <section className="ca-root"><p role={error?'alert':'status'}>{error||'Loading verified allocation plan…'}</p>{error&&<button className="ca-primary" onClick={()=>setReload(n=>n+1)}>Retry</button>}</section>
 const m=metrics(p,selected),clusterName=(id:number)=>p.clusters.find(c=>c.id===id)?.name??'Shared cluster',personName=(id:number)=>p.people.find(x=>x.id===id)?.name??'SDR #'+id,account=(id:number)=>p.accounts.find(a=>a.id===id)
 const roster=p.people.filter(x=>selected===null||x.home===selected||m.accounts.some(a=>a.alloc[key(x.id)]>0))
 const localLoad=(x:Person)=>sum(m.accounts.map(a=>a.alloc[key(x.id)]||0))
 const blocked=busy||loading||!p.canEdit||conflict||uncertain
 const accounts=m.accounts.filter(a=>!gapsOnly||shortfall(a)>0)
 const people=roster
 const scopedFacts=performance?.facts.filter(f=>selected===null||m.accounts.some(a=>a.id===f.clientId))??[]
 const stats=(id:number,isPerson:boolean,global=false)=>performance?performanceTotals((global?performance.facts:scopedFacts).filter(f=>isPerson?f.sdrId===id:f.clientId===id)):null
 const patchAccount=(a:Account,target:number|null)=>{const current=draftRef.current?.accounts.find(x=>x.id===a.id);if(current)void save({clients:[{clientId:current.id,target,alloc:{...current.alloc}}]})}
 const setCalls=(a:Account,id:number,update:CountUpdate)=>{
  const current=draftRef.current?.accounts.find(x=>x.id===a.id)
  if(!current)return
  const alloc={...current.alloc},previous=alloc[key(id)]??0,n=typeof update==='function'?update(previous):update
  if(!validCount(n))return
  if(n)alloc[key(id)]=n;else delete alloc[key(id)]
  void save({clients:[{clientId:current.id,target:current.target,alloc}]})
 }
 const canChange=(id:number)=>p.role==='TL'||p.clusters.some(c=>c.id===p.people.find(x=>x.id===id)?.home)
 const apply=(moves:Move[])=>{try{void save({clients:applyMoves(p,moves)})}catch(e){setError(String((e as Error).message??e))}}
 const close=()=>{if(!busy)setDrawer(null)}
 const exportPlan=()=>{const rows=[['Cluster','Client','Target calls','Allocated calls','Gap to target','SDR','SDR allocated calls','SDR capacity']];for(const a of m.accounts){const allocations=Object.entries(a.alloc);for(const [id,n] of allocations.length?allocations:[['',0] as [string,number]])rows.push([clusterName(a.cluster),a.name,a.target===null?'':key(a.target),key(total(a)),a.target===null?'':key(a.target-total(a)),id?personName(Number(id)):'',key(n),id?fmt(p.people.find(x=>x.id===Number(id))?.capacity):''])}
  const csv=rows.map(r=>r.map(v=>'"'+(/^[=+@-]/.test(v)?"'"+v:v).replaceAll('"','""')+'"').join(',')).join('\r\n'),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='lynx-call-allocation.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 const balanceRows=(moves:Move[])=>moves.length?moves.slice(0,8).map((move,i)=><div className="ca-suggest" key={i}><div><strong>{personName(move.sdr)} · {fmt(move.calls)} calls</strong><small>{move.from===null?'Use available capacity':account(move.from)?.name} → {account(move.to)?.name}</small></div><button className="ca-move" disabled={blocked} onClick={()=>apply([move])}>Apply</button></div>):<p className="ca-tip">No safe redistribution identified from configured targets and verified available capacity.</p>
 const drawAccount=drawer?.type==='account'?account(drawer.id!):undefined,drawPerson=drawer?.type==='person'?p.people.find(x=>x.id===drawer.id):undefined
 const canUndo=!blocked&&(history.length>0||!dirty&&savedUndo?.version===p.version)
 const status=busy?'Saving verified plan…':conflict?'Plan changed — review required':uncertain?'Save not yet confirmed':retryUntil?'Rate limited — draft retained':dirty?'Unsaved changes':notice||'Live plan'
 const saveActions=<><span className="ca-small ca-muted" role="status">{status}</span>{(conflict||uncertain)&&<button className="ca-secondary" disabled={busy||!!retryUntil} onClick={()=>void reviewLatest()}>Review latest</button>}{dirty&&<button className="ca-quiet" disabled={busy} onClick={discard}>Discard</button>}<button className="ca-primary" disabled={busy||loading||!p.canEdit||conflict||!!retryUntil} onClick={()=>void commit()}>{uncertain?'Verify / retry save':'Save Changes'}</button></>
 const modalActions=<><div className="ca-inline" style={{flex:'1 1 100%',justifyContent:'space-between'}}>{saveActions}</div>{error&&<p className="ca-notice" style={{flex:'1 1 100%',margin:0}} role="alert">{error}</p>}</>
 return <section className="ca-root" aria-busy={busy||loading}>
  <div className="ca-heading"><div><span className="ca-kicker">My workspace / SDR operations</span><h1>Cluster Control Centre</h1><p>Allocate calling capacity. See coverage. Connect effort to outcomes.</p></div><div className="ca-inline">{saveActions}<button className="ca-secondary" disabled={!canUndo} onClick={undo}>↶ Undo</button><button className="ca-primary" disabled={blocked||!suggestion.length} onClick={()=>setDrawer({type:'balance'})}>✧ Balance gaps</button></div></div>
  {error&&<p className="ca-notice" role="alert">{error} <button className="ca-quiet" disabled={busy} onClick={refreshPlan}>{dirty?'Discard & refresh':'Refresh'}</button></p>}
  <nav className="ca-clusters" aria-label="Select cluster">{[...(p.clusters.length>1?[{id:null,name:'All clusters'}]:[]),...p.clusters].map(c=><button key={c.id??'all'} className={'ca-cluster '+(selected===c.id?'selected':'')} onClick={()=>{setSelected(c.id)}} aria-pressed={selected===c.id}><i/><span><strong>{c.name}</strong><small>{p.accounts.filter(a=>c.id===null||a.cluster===c.id).length} clients · {p.people.filter(x=>c.id===null||x.home===c.id).length} SDRs</small></span></button>)}</nav>
  <div className="ca-stats"><Stat label="Effective capacity" value={fmt(m.capacity)} note={roster.filter(x=>selected===null||x.home===selected).length+' home SDRs · '+fmt(sum(m.clusters.map(c=>clusterLocal(p,c))))+' local'} edit={()=>setDrawer({type:'capacity'})}/><Stat label="Client targets" value={m.unknownTargets===m.accounts.length?'—':fmt(m.target)} note={m.unknownTargets?m.unknownTargets+' targets not configured':m.accounts.length+' active client plans'}/><Stat label="Allocated calls" value={fmt(m.allocated)} note={pct(ratio(m.allocated,m.capacity))+' of effective capacity'}/><Stat label="Remaining capacity" value={fmt(m.available)} tone={m.available<0?'ca-bad':''} note="Across selected clusters"/><Stat label="Client shortfall" value={fmt(m.short)} tone={m.short?'ca-bad':'ca-good'} note={m.gaps+' below configured target'}/></div>
  <div className={'ca-attention '+(!m.short&&!m.extra?'neutral':'')}><span><strong>{m.gaps} clients below target</strong> ({fmt(m.short)} calls short) · {fmt(m.extra)} calls above other targets{m.unknownTargets?' · '+m.unknownTargets+' unset targets':''}</span>{p.unassigned?.length?<button className="ca-quiet" onClick={()=>setDrawer({type:'unassigned'})}>Unassigned clients ({p.unassigned.length})</button>:<button className="ca-quiet" disabled={!m.gaps} onClick={()=>{setTab('accounts');setGapsOnly(true)}}>Review gaps →</button>}</div>
  {p.warnings.map(w=><p key={w} className="ca-tip">{w}</p>)}
  <section className="ca-workspace"><div className="ca-workspace-head"><nav className="ca-tabs" aria-label="Allocation views">{([['accounts','Client allocation'],['people','SDR workload'],['performance','Performance'],['overview','Cluster overview']] as [Tab,string][]).map(([id,label])=><button className={tab===id?'active':''} key={id} onClick={()=>{setTab(id)}} aria-pressed={tab===id}>{label}</button>)}</nav><button className="ca-secondary" onClick={exportPlan}>↓ {dirty?'Export draft':'Export plan'}</button></div>
  <div className="ca-toolbar"><div className="ca-inline">{tab==='accounts'&&<button className={'ca-filter '+(gapsOnly?'active':'')} onClick={()=>setGapsOnly(v=>!v)} aria-pressed={gapsOnly}>Below target {m.gaps}</button>}{(tab==='people'||tab==='performance')&&<><label className="ca-small">From <input className="ca-field ca-date" type="date" aria-label="Performance from" max={period.to} value={period.from} onChange={e=>setPeriod(v=>({...v,from:e.target.value}))}/></label><label className="ca-small">To <input className="ca-field ca-date" type="date" aria-label="Performance to" min={period.from} max={chicagoDay()} value={period.to} onChange={e=>setPeriod(v=>({...v,to:e.target.value}))}/></label></>}</div><span className="ca-small ca-muted">{tab==='people'?'Individual budgets across every cluster':tab==='accounts'?'Planned calls · not actual activity':tab==='performance'?'Canonical performance evidence':'Capacity and cross-cluster flow'}</span></div>
  {(tab==='people'||tab==='performance')&&<div className="ca-toolbar"><span className="ca-small ca-muted">{performance?'Observed evidence cached for this reporting range':'Observed performance is separate from the allocation draft.'}</span><button className="ca-quiet" onClick={refreshPerformance}>Refresh performance</button></div>}{(tab==='people'||tab==='performance')&&perfError&&<p className="ca-notice" role="alert">{perfError}</p>}
  {tab==='accounts'&&<DenseRegister compact title="Client allocation" layoutVersion="ca-accounts-v1" columns={[{key:'client',label:'Client',width:210},...(selected===null?[{key:'cluster',label:'Cluster',width:150}]:[]),{key:'target',label:'Target calls',width:110},{key:'sdrs',label:'SDR allocation',width:300,filter:'contains' as const},{key:'allocated',label:'Allocated',width:100},{key:'coverage',label:'Coverage %',width:130},{key:'gap',label:'Gap (calls)',width:140}]} rows={accounts.map(a=>({id:String(a.id),client:a.name,cluster:clusterName(a.cluster),target:a.target,sdrs:Object.entries(a.alloc).map(([id,n])=>personName(Number(id))+' '+n).join(', '),allocated:total(a),coverage:a.target?Math.round(100*total(a)/a.target):null,gap:a.target==null?null:total(a)-a.target}))} renderCell={(r,c)=>{const a=accounts.find(x=>String(x.id)===r.id);if(!a)return undefined;return c.key==='sdrs'?<div className="ca-chips">{Object.entries(a.alloc).map(([id,n])=><button className={'ca-chip '+(p.people.find(x=>key(x.id)===id)?.home!==a.cluster?'shared':'')} key={id} onClick={()=>setDrawer({type:'account',id:a.id})}>{personName(Number(id))} <b>{fmt(n)}</b></button>)}<button className="ca-chip add" onClick={()=>setDrawer({type:'account',id:a.id})}>+ Allocate</button></div>:c.key==='coverage'?<Meter value={total(a)} max={a.target}/>:c.key==='gap'?<span className={gapClass(a)}>{gap(a)}</span>:undefined}} action={r=><button className="ca-rowedit" onClick={()=>setDrawer({type:'account',id:Number(r.id)})}>Manage</button>}/>}
  {tab==='people'&&<div className="ca-toolbar"><div className="ca-inline"><label className="ca-small">Availability date <select className="ca-field" aria-label="SDR availability date" value={verifiedAvailability&&verifiedAvailability.days.includes(availabilityDay)?availabilityDay:''} disabled={!verifiedAvailability} onChange={e=>setAvailabilityDay(e.target.value)}>{!verifiedAvailability&&<option value="">Unavailable</option>}{verifiedAvailability?.days.map(d=><option key={d} value={d}>{d}{d===verifiedAvailability.today?' · Today':''}</option>)}</select></label><button type="button" className="ca-secondary" disabled={busy} onClick={()=>onDailyPlan(verifiedAvailability?.days.includes(availabilityDay)?availabilityDay:chicagoDay())}>Adjust daily calls</button><button type="button" className="ca-quiet" onClick={()=>setAvailabilityReload(n=>n+1)}>Refresh availability</button></div><span className="ca-small ca-muted">Standard call counts remain unchanged by dated leave.</span></div>}
  {tab==='people'&&availabilityError&&<p className="ca-tip" role="status">{availabilityError}</p>}
  {tab==='people'&&<DenseRegister compact title="SDR workload" layoutVersion="ca-people-v1" columns={[{key:'sdr',label:'SDR',width:190},{key:'cluster',label:'Cluster',width:150},{key:'availability',label:'Availability',width:120},{key:'approved',label:'Approved QBOs',width:120},{key:'ndaRfq',label:'NDA + RFQ',width:100},{key:'shows',label:'Shows',width:90},{key:'showRate',label:'Show rate %',width:110},{key:'capacity',label:'Capacity',width:100},{key:'clusterLoad',label:'Assigned (cluster)',width:140},{key:'load',label:'Assigned (total)',width:130},{key:'utilization',label:'Utilization %',width:130},{key:'clients',label:'Client distribution',width:320,filter:'contains' as const}]} rows={people.map(x=>{const s=stats(x.id,true,true),load=globalLoad(p,x.id),leave=verifiedAvailability?.people.find(person=>person.id===x.id)?.leave[availabilityDay];return {id:String(x.id),sdr:x.name,cluster:clusterName(x.home),availability:leave===true?'On leave':leave===false?'Available':'Unknown',approved:s?.approved??null,ndaRfq:s?s.nda+s.rfq:null,shows:s?.shows??null,showRate:s?.showRate??null,capacity:x.capacity,clusterLoad:localLoad(x),load,utilization:x.capacity?Math.round(100*load/x.capacity):null,clients:[...p.accounts.filter(a=>a.alloc[key(x.id)]>0).map(a=>a.name+' '+a.alloc[key(x.id)]),...x.external.map(a=>a.name+' '+a.calls)].join(', ')}})} renderCell={(r,c)=>{const x=people.find(y=>String(y.id)===r.id);if(!x)return undefined;const load=globalLoad(p,x.id);return c.key==='availability'?(r.availability==='On leave'?<strong className="ca-bad">On leave</strong>:<span className="ca-muted">{r.availability}</span>):c.key==='utilization'?<Meter value={load} max={x.capacity} util/>:c.key==='clients'?<div className="ca-chips">{p.accounts.filter(a=>a.alloc[key(x.id)]>0).map(a=><button className={'ca-chip '+(a.cluster!==x.home?'shared':'')} key={a.id} onClick={()=>setDrawer({type:'person',id:x.id})}>{a.name} <b>{fmt(a.alloc[key(x.id)])}</b></button>)}{x.external.map(a=><span key={a.clientId} className="ca-chip shared">{a.name} <b>{fmt(a.calls)}</b></span>)}{x.outsideAssigned>sum(x.external.map(a=>a.calls))&&<span className="ca-chip shared">Other clusters <b>{fmt(x.outsideAssigned-sum(x.external.map(a=>a.calls)))}</b></span>}</div>:undefined}} action={r=><button className="ca-rowedit" onClick={()=>setDrawer({type:'person',id:Number(r.id)})}>Manage</button>}/>}
  {tab==='performance'&&<><div className="ca-toolbar"><div className="ca-inline"><button className="ca-filter" aria-pressed={perfMode==='clients'} onClick={()=>setPerfMode('clients')}>By client</button><button className="ca-filter" aria-pressed={perfMode==='people'} onClick={()=>setPerfMode('people')}>By SDR</button></div><span className="ca-small ca-muted">{performance?'Verified data · '+performance.from+' — '+performance.to:'Loading performance…'}</span></div><DenseRegister compact key={perfMode} title={perfMode==='clients'?'Allocation performance by client':'Allocation performance by SDR'} layoutVersion={'ca-perf-'+perfMode+'-v1'} columns={[{key:'name',label:perfMode==='clients'?'Client':'SDR',width:210},{key:'planned',label:'Planned calls',width:120},{key:'calls',label:'Observed outbound',width:140},{key:'booked',label:'Booked',width:90},{key:'approved',label:'Approved',width:100},{key:'shows',label:'Shows',width:90},{key:'showRate',label:'Show rate %',width:110},{key:'nda',label:'NDA',width:80},{key:'rfq',label:'RFQ',width:80}]} rows={(perfMode==='clients'?accounts:[...people,...(performance?.former??[]).filter(f=>!people.some(x=>x.id===f.id))]).map(x=>{const isPerson=perfMode==='people',s=stats(x.id,isPerson),formerRow=isPerson&&!people.some(y=>y.id===x.id),planned=performance?.planned?(isPerson?performance.planned.sdr[key(x.id)]??0:performance.planned.clients[key(x.id)]??0):formerRow?null:isPerson?localLoad(x as Person):total(x as Account);return {id:String(x.id),name:x.name+(formerRow?' (former)':''),planned,calls:s?.calls??null,booked:s?.booked??null,approved:s?.approved??null,shows:s?.shows??null,showRate:s?.showRate??null,nda:s?.nda??null,rfq:s?.rfq??null}})}/><p className="ca-tip ca-pad">{performance?.callNote||'Observed calls are not planned calls.'} QBOs use achievement date; booked meetings use booked date; show rate uses decided approved meeting outcomes by scheduled date. Former SDRs keep their work under the team they were in on each date{performance?.planned?'; planned calls are the saved plan as of '+performance.planned.asOf:''}.</p></>}
  {tab==='overview'&&<div className="ca-overview">{m.clusters.map(c=>{const x=metrics(p,c.id);return <article className="ca-card" key={c.id}><h3>{c.name}</h3>{[['Local capacity',clusterLocal(p,c)],['Incoming shared',c.incoming],['Outgoing shared',c.outgoing],['Effective capacity',effectiveCapacity(p,c)],['Allocated',x.allocated],['Available',x.available],['Client targets',x.unknownTargets===x.accounts.length?null:x.target],['Shortfall',x.short]].map(([l,n])=><div className="ca-line" key={String(l)}><span>{l}</span><b>{fmt(n as number|null)}</b></div>)}<Meter value={x.allocated} max={x.capacity} util/><button className="ca-primary" onClick={()=>{setSelected(c.id);setTab('accounts')}}>Open cluster →</button></article>})}</div>}
  <footer className="ca-footer"><span>{m.accounts.length} clients · {roster.length} SDRs in this view</span><span>Canonical IDs · confirmed version {p.version}{dirty?' · local draft':''} · full saved history</span></footer></section>
  <p className="ca-tip">Planning allocations are separate from account ownership. Actual calls require verified SAGI identity and workspace matches. Missing targets or activity are not inferred.</p>
  {drawAccount&&<Modal title={drawAccount.name} desc={clusterName(drawAccount.cluster)+' · Client allocation'} close={close} busy={busy} actions={modalActions}><div className="ca-three"><Mini label="Target" value={fmt(drawAccount.target)}/><Mini label="Allocated" value={fmt(total(drawAccount))}/><Mini label="Gap" value={gap(drawAccount)}/></div><div className="ca-workload"><Meter value={total(drawAccount)} max={drawAccount.target}/><div className="ca-capacity"><label>Edit target calls</label><Count value={drawAccount.target} disabled={blocked} label="Target calls" save={n=>patchAccount(drawAccount,n)}/></div></div><h3>Current assignments</h3>{Object.entries(drawAccount.alloc).map(([id,n])=><div className="ca-editor-row" key={id}><div className="ca-who"><strong>{personName(Number(id))}</strong><small>{p.people.find(x=>key(x.id)===id)?.capacity??'—'} capacity</small></div><Step label={personName(Number(id))+' allocation'} value={n} disabled={blocked||!canChange(Number(id))} save={v=>setCalls(drawAccount,Number(id),v)}/></div>)}<h3>Add SDR allocation</h3><Add options={p.people.filter(x=>!drawAccount.alloc[key(x.id)]&&canChange(x.id)).map(x=>({id:x.id,label:x.name+' · '+fmt(x.capacity-globalLoad(p,x.id))+' left'}))} blocked={blocked} onAdd={(id,n)=>setCalls(drawAccount,id,n)}/><h3>Redistribution suggestions</h3>{balanceRows(proposeBalance(p,drawAccount.cluster,undefined,drawAccount.id))}</Modal>}
  {drawPerson&&<Modal title={drawPerson.name} desc={clusterName(drawPerson.home)+' · Manage workload across clusters'} close={close} busy={busy} actions={modalActions}><PersonDrawer p={p} person={drawPerson} fact={stats(drawPerson.id,true,true)} blocked={blocked||!canChange(drawPerson.id)} setCalls={setCalls} save={save} apply={apply} suggestions={balanceRows(proposeBalance(p,null,drawPerson.id))}/></Modal>}
  {drawer?.type==='capacity'&&<Modal title="Edit capacity" desc="Individual budgets and cluster overrides" close={close} busy={busy} actions={modalActions}>{p.canSetDefault&&<div className="ca-editor-row"><div className="ca-who"><strong>Default SDR capacity</strong><small>Applies to employees without individual overrides</small></div><Count value={p.standard} disabled={blocked} label="Default capacity" save={n=>{if(n!==null)void save({standard:n})}}/></div>}{m.clusters.map(c=><div className="ca-editor-row" key={c.id}><div className="ca-who"><strong>{c.name}</strong><small>{fmt(clusterLocal(p,c))} local · {fmt(effectiveCapacity(p,c))} effective</small></div><Count value={c.override??clusterLocal(p,c)} disabled={blocked} label={c.name+' capacity'} save={n=>void save({atlCapacity:{[key(c.id)]:n}})}/><button className="ca-quiet" disabled={blocked||c.override===null} onClick={()=>void save({atlCapacity:{[key(c.id)]:null}})}>Reset</button></div>)}</Modal>}
  {drawer?.type==='balance'&&<Modal title="Balance gaps" desc="Redistribute surplus first, then use available budget" close={close} busy={busy} actions={modalActions} foot={<><span className="ca-small ca-muted">{suggestion.length} suggested transfers or allocations</span><button className="ca-primary" disabled={blocked||!suggestion.length} onClick={()=>apply(suggestion)}>Apply all</button></>}>{balanceRows(suggestion)}{suggestion.length>8&&<p className="ca-tip">Showing first 8 of {suggestion.length} moves. Apply all uses the full previewed algorithm.</p>}</Modal>}
  {drawer?.type==='unassigned'&&<Modal title="Unassigned allocation clients" desc="Allocation cluster only; canonical account ownership is unchanged" close={close} busy={busy} actions={modalActions}>{p.unassigned?.map(c=><div className="ca-editor-row" key={c.id}><div className="ca-who"><strong>{c.name}</strong></div><select className="ca-field" disabled={blocked||!p.canSetDefault} aria-label={'Allocation cluster for '+c.name} value="" onChange={e=>{if(e.target.value)void save({clients:[{clientId:c.id,atlId:Number(e.target.value),target:null,alloc:{}}]})}}><option value="">Choose cluster</option>{p.clusters.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>)}</Modal>}
 </section>
}
function Add({options,blocked,onAdd}:{options:{id:number;label:string}[];blocked:boolean;onAdd:(id:number,n:number)=>void}){
 const [id,setId]=useState(''),[n,setN]=useState('25')
 return <div className="ca-add"><select className="ca-field" aria-label="Choose allocation" value={id} onChange={e=>setId(e.target.value)} disabled={blocked}><option value="">Choose…</option>{options.map(o=><option value={o.id} key={o.id}>{o.label}</option>)}</select><div className="ca-inline"><input className="ca-field" type="number" aria-label="Calls to allocate" min={1} max={1000000} value={n} onChange={e=>setN(e.target.value)} disabled={blocked}/><button className="ca-primary" disabled={blocked||!options.some(o=>key(o.id)===id)||!validCount(Number(n))||Number(n)<1} onClick={()=>{onAdd(Number(id),Number(n));setId('')}}>Add allocation</button></div></div>
}
function PersonDrawer({p,person:x,fact,blocked,setCalls,save,apply,suggestions}:{p:Plan;person:Person;fact:ReturnType<typeof performanceTotals>|null;blocked:boolean;setCalls:(a:Account,id:number,n:CountUpdate)=>void;save:(c:Change)=>Promise<void>;apply:(m:Move[])=>void;suggestions:ReactNode}){
 const id=key(x.id),load=globalLoad(p,x.id),owned=p.accounts.filter(a=>a.alloc[id]>0),sources=owned.filter(a=>a.editable),[from,setFrom]=useState<number|null>(sources[0]?.id??null),[to,setTo]=useState<number|null>(null),[n,setN]=useState(25)
 const source=sources.find(a=>a.id===from)??sources[0],destinations=p.accounts.filter(a=>a.editable&&a.id!==source?.id).sort((a,b)=>shortfall(b)-shortfall(a)||a.name.localeCompare(b.name)),destination=destinations.find(a=>a.id===to)??destinations[0],max=source&&destination?Math.min(source.alloc[id]||0,1000000-(destination.alloc[id]||0)):0,amount=Math.min(max,Math.max(0,Math.round(n||0)))
 const cluster=(a:Account)=>p.clusters.find(c=>c.id===a.cluster)?.name??'Shared cluster'
 return <><div className="ca-three"><Mini label="Capacity" value={fmt(x.capacity)}/><Mini label="QBOs · M / NDA+RFQ" value={fact?<Pair a={fmt(fact.approved)} b={fmt(fact.nda+fact.rfq)} title="Approved meetings | NDA+RFQ"/>:'—'}/><Mini label="Shows · # / %" value={fact?<Pair a={fmt(fact.shows)} b={pct(fact.showRate)} title="Shows | rate"/>:'—'}/></div><div className="ca-workload"><div className="ca-line"><b>{fmt(load)} / {fmt(x.capacity)} calls assigned</b><span>All clusters</span></div><Meter value={load} max={x.capacity} util/><div className="ca-capacity"><label>Edit maximum capacity</label><Count label="Maximum capacity" value={x.capacity} disabled={blocked} save={n=>void save({sdrCapacity:{[id]:n}})}/><button className="ca-quiet" disabled={blocked||x.override===null} onClick={()=>void save({sdrCapacity:{[id]:null}})}>Reset to {p.standard}</button></div></div>
 <div className="ca-sectionhead"><h3>Current assignments</h3><small>{owned.length+x.external.length} clients</small></div>{owned.map(a=><div className="ca-clientrow" key={a.id}><div className="ca-who"><strong>{a.name}</strong><small>{cluster(a)} · <span className={gapClass(a)}>{gap(a)}</span></small></div><Step label={a.name+' calls'} value={a.alloc[id]} disabled={blocked||!a.editable} save={n=>setCalls(a,x.id,n)}/><button className="ca-move" disabled={blocked||!a.editable} onClick={()=>{setFrom(a.id);setTo(null);setN(25);document.getElementById('ca-transfer')?.scrollIntoView({block:'nearest',behavior:'smooth'})}}>Move →</button></div>)}{x.external.map(a=><div className="ca-editor-row" key={a.clientId}><div className="ca-who"><strong>{a.name}</strong><small>Other cluster · read only</small></div><b>{fmt(a.calls)}</b></div>)}
 {source&&destination&&<><div className="ca-sectionhead" id="ca-transfer"><h3>Transfer calls</h3><small>Same SDR · authorized clusters</small></div><div className="ca-transfer"><div className="ca-transfergrid"><label>Move from<select className="ca-field" value={source.id} disabled={blocked} onChange={e=>{setFrom(Number(e.target.value));setTo(null)}}>{sources.map(a=><option key={a.id} value={a.id}>{a.name} · {fmt(a.alloc[id])} assigned</option>)}</select></label><span className="ca-arrow">→</span><label>Move to<select className="ca-field" value={destination.id} disabled={blocked} onChange={e=>setTo(Number(e.target.value))}>{destinations.map(a=><option key={a.id} value={a.id}>{a.name} · {cluster(a)}</option>)}</select></label></div><div className="ca-amount"><label className="ca-small ca-muted">Calls <input className="ca-field" type="number" min={0} max={max} value={amount} disabled={blocked} onChange={e=>setN(Number(e.target.value))}/></label>{[25,50,100].map(v=><button className="ca-move" key={v} disabled={blocked} onClick={()=>setN(Math.min(max,v))}>{v}</button>)}<button className="ca-move" disabled={blocked} onClick={()=>setN(Math.min(max,shortfall(destination)))}>Fill gap</button><button className="ca-move" disabled={blocked} onClick={()=>setN(max)}>All</button></div><div className="ca-preview">{[[source,total(source)-amount],[destination,total(destination)+amount]].map(([a,v])=>{const b=a as Account,t=v as number;return <div key={b.id}><small>{b.name} · client total</small><b>{fmt(total(b))} → {fmt(t)}</b><span className={gapClass(b,t)}>{gap(b,t)}</span></div>})}</div><p className="ca-tip">Total SDR workload remains {fmt(load)} calls.</p><button className="ca-primary" disabled={blocked||amount<=0} onClick={()=>apply([{from:source.id,to:destination.id,sdr:x.id,calls:amount}])}>Transfer {fmt(amount)} calls</button></div></>}
 <h3>Redistribution suggestions</h3>{suggestions}<h3>Add client allocation</h3><Add options={p.accounts.filter(a=>a.editable&&!a.alloc[id]).map(a=>({id:a.id,label:a.name+' · '+gap(a)}))} blocked={blocked} onAdd={(aid,n)=>{const a=p.accounts.find(a=>a.id===aid);if(a)setCalls(a,x.id,n)}}/></>
}
