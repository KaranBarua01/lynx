import {OgPageLead,OgMetricStrip,OgMetric,OgFocusLine} from '@/features/lynx-og/core-work'
import {useCallback,useEffect,useMemo,useState} from 'react'
import {Link} from 'react-router-dom'
import {Activity,ArrowLeft,BarChart3,BriefcaseBusiness,FileSearch,
 History,LockKeyhole,RefreshCw,ShieldCheck,UsersRound} from 'lucide-react'
import {AdminQboRecords} from '@/features/admin-control/qbo-records'
import {SdrtlOrganizationEditor} from './org-editor'
import {SdrOnboardingPanel} from './sdr-onboarding'
import {InlineCell,ColumnsMenu,riskOptions,priorityOptions,outreachOptions} from './inline-cell'
import {organizationWriteMessage,type OrgWriteCapabilities} from './org-access'
import {useSessionRevision,VerifySessionButton} from '@/features/lynx-otp/session-continuity'

type Staff={
 user_id:number;slack_member_id:string;employee_name:string|null;
 employee_email:string|null;joining_date:string|null;role_code:'SDR'|'ATL'|'TL';
 active:number;manager_user_id:number|null;manager_name:string|null;
 atl_user_id:number|null;atl_name:string|null;tl_name:string|null;
 account_capacity:number|null;risk_level:string|null;manager_notes:string|null;
 review_due_date:string|null;plan_version:number|null;
 reporting_sdr_count:number|null;assigned_account_count:number|null;
}
type Client={
 client_id:number;account_key:string;client_name:string|null;active:number;
 canonical_atl_user_id:number|null;canonical_atl_name:string|null;
 canonical_atl_member_id:string|null;canonical_sdr_user_id:number|null;
 canonical_sdr_name:string|null;canonical_sdr_member_id:string|null;
 priority:string|null;risk_level:string|null;outreach_mode:string;
 review_due_date:string|null;plan_version:number|null;source_updated_at:string|null;
 qbo_count:number;approved_count:number;show_count:number;no_show_count:number
}
type Atl={
 atl_user_id:number;atl_name:string;tl_name:string|null;
 reporting_sdr_count:number;combined_capacity:number;
 mapped_client_count:number;email_only_count:number;high_priority_count:number;
 high_risk_count:number;verified_sdr_mappings:number;
 qbo_on_mapped_accounts:number;approved_on_mapped_accounts:number;
 qbo_attribution_note:string;active:number
}
type Summary={
 ok:true;month:string;staff:Staff[];clients:Client[];atlSummaries:Atl[];
 counts:{activeSdrs:number;activeAtls:number;activeTls:number;activeClients:number;
 qboTotal:number;approved:number;shows:number;noShows:number;cancelled:number;rescheduled:number;
 totalSdrCapacity:number;emailOnlyAccounts:number;highPriorityAccounts:number;
 highRiskAccounts:number;missingAtl:number;overdueReviews:number;
 employeeSettings:number;clientSettings:number};
 qboKinds:{qbo:string;count:number}[];assignmentCoverageReady:boolean;warnings:string[]
}
type AuditEvent={event_id:string;actor_user_id:number|null;entity_key:string;
 action:string;reason:string;recorded_at_utc:string}
type OrgPerson={member_id:string;name:string;role:string;manager_member_id:string|null;updated_at:string|null}
type OrgAccount={account:string;sdr_member_id:string|null;atl_member_id:string|null;updated_at:string|null}
type OrgOptions={ok:true;people:OrgPerson[];accounts:OrgAccount[]}
type Tab='overview'|'employees'|'clients'|'organization'|'qbo'|'history'
type Column={id:string;label:string;locked?:boolean}
type Pref={columns:string[];sort:{field?:string;direction?:'asc'|'desc';widths?:Record<string,number>};groupBy:string|null;version:number}
const labels={
 employee_name:'Employee',role_code:'Role',atl_name:'ATL',manager_name:'Reports to',
 joining_date:'Joined',account_capacity:'Account capacity',risk_level:'Risk',
 manager_notes:'Manager notes',review_due_date:'Review date',
 employee_email:'Email',slack_member_id:'Slack member ID',
 client_name:'Client',canonical_atl_name:'ATL owner',canonical_sdr_name:'SDR owner',
 priority:'Priority',outreach_mode:'Outreach',qbo_count:'QBOs this month',
 source_updated_at:'Source updated'
}
const EMP_COLS:Column[]=[
 {id:'employee_name',label:'Employee',locked:true},{id:'role_code',label:'Role'},
 {id:'atl_name',label:'Reporting ATL'},{id:'joining_date',label:'Joining date'},
 {id:'account_capacity',label:'Capacity'},{id:'risk_level',label:'Risk'},
 {id:'manager_notes',label:'Manager notes'},{id:'review_due_date',label:'Review date'},
 {id:'employee_email',label:'Email'},{id:'slack_member_id',label:'Slack ID'}
]
const CLIENT_COLS:Column[]=[
 {id:'client_name',label:'Client',locked:true},{id:'canonical_atl_name',label:'ATL'},
 {id:'canonical_sdr_name',label:'SDR'},{id:'outreach_mode',label:'Outreach mode'},
 {id:'priority',label:'Priority'},{id:'risk_level',label:'Risk'},
 {id:'qbo_count',label:'QBOs this month'},{id:'review_due_date',label:'Review date'},
 {id:'source_updated_at',label:'Last updated'}
]
const EMP_DEFAULT=['employee_name','role_code','atl_name','joining_date','account_capacity','risk_level','review_due_date']
const CLIENT_DEFAULT=['client_name','canonical_atl_name','canonical_sdr_name','outreach_mode',
 'priority','risk_level','qbo_count','review_due_date']
const TABS:{key:Tab;title:string;Icon:typeof Activity}[]=[
 {key:'overview',title:'Department',Icon:BarChart3},
 {key:'employees',title:'SDR teams',Icon:UsersRound},
 {key:'clients',title:'Client management',Icon:BriefcaseBusiness},
 {key:'organization',title:'Roles & account setup',Icon:ShieldCheck},
 {key:'qbo',title:'QBO records',Icon:FileSearch},
 {key:'history',title:'Change history',Icon:History}
]
const monthNow=()=>new Date().toISOString().slice(0,7)
const fmt=(v:unknown,fallback='—')=>v===null||v===undefined||v===''?fallback:String(v)
const control='rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700'
async function api<T,>(route:string,request?:RequestInit):Promise<T>{
 const r=await fetch('/api/lynx-auth/sdrtl/'+route,{credentials:'same-origin',cache:'no-store',...request})
 const v:unknown=await r.json().catch(()=>null)
 if(!r.ok||!v||typeof v!=='object'||Array.isArray(v)||(v as {ok?:unknown}).ok!==true){
  const msg=v&&typeof v==='object'&&!Array.isArray(v)?(v as {error?:unknown}).error:null
  throw Error(typeof msg==='string'?msg:'SDR management unavailable ('+r.status+')')
 }
 return v as T
}
function Metric({label,value,subtitle,onClick}:{label:string;value:number|string;subtitle?:string;onClick?:()=>void}){
 const metric=<OgMetric label={label} value={value} detail={subtitle}/>
 return onClick?<button type="button" onClick={onClick} className="og-control-metric-action text-left">{metric}</button>:metric
}

export function SdrTlControlCenterPage(){
 const sessionRevision=useSessionRevision()
 const [permission,setPermission]=useState<'checking'|'allowed'|'denied'>('checking')
 const [canEdit,setCanEdit]=useState(false)
 const [orgCanEdit,setOrgCanEdit]=useState(false)
 const [orgCaps,setOrgCaps]=useState<OrgWriteCapabilities|null>(null)
 const [orgLoadError,setOrgLoadError]=useState('')
 const [month,setMonth]=useState(monthNow())
 const [summary,setSummary]=useState<Summary|null>(null)
 const [tab,setTab]=useState<Tab>('overview')
 const [atlId,setAtlId]=useState<number|null>(null)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [filter,setFilter]=useState('')
 const [org,setOrg]=useState<OrgOptions|null>(null)
 const [events,setEvents]=useState<AuditEvent[]>([])
 const [prefs,setPrefs]=useState<Record<string,Pref>>({})
 const [prefMessage,setPrefMessage]=useState('')
 const [sortField,setSortField]=useState('')
 const [sortAsc,setSortAsc]=useState(true)
 const [teamSortField,setTeamSortField]=useState('employee_name')
 const [teamSortAsc,setTeamSortAsc]=useState(true)
 const fetchDashboard=useCallback(async()=>{
  setBusy(true);setError('')
  try{setSummary(await api<Summary>('overview?month='+encodeURIComponent(month)))}
  catch(e){setError(e instanceof Error?e.message:'Cannot load department')}
  finally{setBusy(false)}
 },[month])
 const reloadOrg=useCallback(async()=>{
  try{
   const [options,caps]=await Promise.all([
    api<OrgOptions>('org/options'),
    api<OrgWriteCapabilities>('org/capabilities')
   ])
   setOrg(options);setOrgCaps(caps);setOrgLoadError('');setOrgCanEdit(caps.canApply)
  }catch(e){
   setOrg(null);setOrgCaps(null);setOrgCanEdit(false)
   setOrgLoadError(e instanceof Error?e.message:'Organization access unavailable')
  }
 },[])
 useEffect(()=>{
  let mounted=true
  void api<{allowed:boolean;canPlan:boolean}>('access').then(v=>{
   if(mounted){setPermission(v.allowed?'allowed':'denied');setCanEdit(v.canPlan===true)}
  }).catch(()=>{if(mounted)setPermission('denied')})
  return ()=>{mounted=false}
 },[sessionRevision])
 useEffect(()=>{if(permission==='allowed')void fetchDashboard()},[permission,fetchDashboard])
 useEffect(()=>{if(permission==='allowed'&&sessionRevision>0)void reloadOrg()},[permission,sessionRevision,reloadOrg])
 useEffect(()=>{
  if(permission!=='allowed')return
  void reloadOrg()
  void api<{preferences:{view_key:string;columns_json:string;sort_json:string;
   group_by:string|null;version:number}[]}>('preferences').then(v=>{
   const loaded:Record<string,Pref>={}
   for(const p of v.preferences){
    try{
     const columns=JSON.parse(p.columns_json) as string[]
     const sort=JSON.parse(p.sort_json) as Pref['sort']
     if(Array.isArray(columns))loaded[p.view_key]={
      columns,sort,groupBy:p.group_by,version:Number(p.version)}
    }catch{/* Ignore invalid legacy preference payloads */}
   }
   setPrefs(loaded)
  }).catch(()=>{})
 },[permission,reloadOrg])
 useEffect(()=>{
  if(permission!=='allowed'||tab!=='history')return
  void api<{events:AuditEvent[]}>('history').then(v=>setEvents(v.events))
   .catch(e=>setError(e instanceof Error?e.message:'Audit history unavailable'))
 },[permission,tab])
 const prefView=atlId!==null?'atl':tab==='employees'?'employees':'clients'
 useEffect(()=>{
  const sorted=prefs[prefView]?.sort
  setSortField(sorted?.field||'')
  setSortAsc(sorted?.direction!=='desc')
 },[prefView,prefs])
 useEffect(()=>{
  const saved=prefs.employees?.sort
  setTeamSortField(saved?.field||'employee_name')
  setTeamSortAsc(saved?.direction!=='desc')
 },[prefs.employees])
 const visibleCols=(prefs[prefView]?.columns||
  (prefView==='employees'?EMP_DEFAULT:CLIENT_DEFAULT))
 const columns=prefView==='employees'?EMP_COLS:CLIENT_COLS
 async function persistLayout(view:'employees'|'clients'|'atl',
  columns:string[],sort?:Pref['sort']){
  const current=prefs[view]||{version:0,sort:{},groupBy:'ATL',columns:view==='employees'?EMP_DEFAULT:CLIENT_DEFAULT}
  const next:Pref={...current,columns,sort:sort||current.sort}
  setPrefs(p=>({...p,[view]:next}))
  setPrefMessage('Saving layout…')
  try{
   const response=await api<{version:number}>('preferences',{method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({view,columns,sort:next.sort,
     groupBy:next.groupBy||'ATL',expectedVersion:current.version})})
   setPrefs(p=>({...p,[view]:{...next,version:response.version}}))
   setPrefMessage('Layout saved')
  }catch(e){setPrefMessage(e instanceof Error?e.message:'Layout not saved; refresh and retry')}
 }
 async function setColumns(values:string[]){await persistLayout(prefView,values)}
 async function setColumnWidth(view:'employees'|'clients'|'atl',id:string,delta:number){
  const p=prefs[view]
  const widths={...(p?.sort?.widths||{})}
  widths[id]=Math.max(90,Math.min(600,(widths[id]||144)+delta))
  await persistLayout(view,p?.columns||(view==='employees'?EMP_DEFAULT:CLIENT_DEFAULT),
   {...(p?.sort||{}),widths})
 }
 const orgPerson=(memberId:string)=>org?.people.find(p=>p.member_id===memberId)
 const orgAccount=(accountKey:string)=>org?.accounts.find(a=>a.account===accountKey)
 async function applyOrgChange(
  kind:'person.update'|'account.update',key:string,patch:Record<string,string|null>,
  expectedUpdatedAt:string|null){
  if(!orgCanEdit)throw Error(organizationWriteMessage(orgCaps,orgLoadError)||'Organizational edits require a fresh OTP and delegated authorization')
  const operation=Object.keys(patch)[0]||'assignment'
  const input={kind,key,patch,expectedUpdatedAt,
   reason:'Verified SDRTL inline update of '+operation.replaceAll('_',' ')}
  const preview=await api<{ticket:string;differences:Record<string,unknown>}>('org/preview',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)})
  if(kind==='person.update'&&!window.confirm('Confirm this employee role or reporting change?'))
   return
  const applied=await api<{applied:boolean}>('org/apply',{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({ticket:preview.ticket,confirmation:'APPLY'})})
  if(!applied.applied)throw Error('CHUCK did not commit this change')
  await Promise.all([fetchDashboard(),reloadOrg()])
 }
 const applyPicker=async(kind:'person.update'|'account.update',key:string,
  patch:Record<string,string|null>,expected:string|null)=>{
  setError('')
  try{await applyOrgChange(kind,key,patch,expected)}
  catch(e){setError(e instanceof Error?e.message:'Assignment change rejected');void reloadOrg()}
 }
 const currentTl=org?.people.find(p=>p.role==='TL')
 const atls=(org?.people||[]).filter(p=>p.role==='ATL')
 const sdrs=(org?.people||[]).filter(p=>p.role==='SDR')
 const currentAtl=summary?.atlSummaries.find(a=>a.atl_user_id===atlId)||null
 const directTeam=useMemo(()=>summary?.staff.filter(p=>p.active===1&&p.role_code==='SDR'&&
  p.atl_user_id===atlId)||[],[summary,atlId])
 const atlAccounts=useMemo(()=>summary?.clients.filter(c=>c.active===1&&
  c.canonical_atl_user_id===atlId)||[],[summary,atlId])
 const people=useMemo(()=>{
  const raw=(summary?.staff||[]).filter(p=>
   (p.employee_name||'').toLowerCase().includes(filter.toLowerCase())||
   p.role_code.toLowerCase().includes(filter.toLowerCase())||
   (p.atl_name||'').toLowerCase().includes(filter.toLowerCase()))
  return raw.sort((a,b)=>sortField?sortRows(a,b,sortField,sortAsc):
   String(a.employee_name||'').localeCompare(String(b.employee_name||'')))
 },[summary,filter,sortField,sortAsc])
 const clients=useMemo(()=>{
  const raw=(summary?.clients||[]).filter(c=>
   filter==='unassigned'||(c.client_name||c.account_key).toLowerCase().includes(filter.toLowerCase())||
   (c.canonical_atl_name||'').toLowerCase().includes(filter.toLowerCase())||
   (c.canonical_sdr_name||'').toLowerCase().includes(filter.toLowerCase()))
  return raw.sort((a,b)=>sortField?sortRows(a,b,sortField,sortAsc):
   String(a.client_name||'').localeCompare(String(b.client_name||'')))
 },[summary,filter,sortField,sortAsc])
 const groups=useMemo(()=>{
  const m=new Map<string,Staff[]>()
  for(const p of people){
   const name=p.role_code==='TL'?'Department leadership':p.role_code==='ATL'?
    p.employee_name||'ATL':p.atl_name||'ATL unresolved'
   if(!m.has(name))m.set(name,[])
   m.get(name)!.push(p)
  }
  return [...m.entries()].sort(([a],[b])=>a==='Department leadership'?-1:
   b==='Department leadership'?1:a.localeCompare(b))
 },[people])
 const employeeCol=(x:Staff,id:string)=>{
  const save=()=>fetchDashboard()
  if(id==='employee_name')return <strong>{fmt(x.employee_name)}</strong>
  if(id==='employee_email')return fmt(x.employee_email)
  if(id==='slack_member_id')return fmt(x.slack_member_id)
  if(id==='role_code'){
   if(x.role_code==='TL')return 'TL (protected)'
   const row=orgPerson(x.slack_member_id)
   const roleOpts=[
    {value:x.role_code,label:x.role_code},
    ...(x.role_code==='SDR'?[{value:'ATL',label:'Promote to ATL'}]:
     atls.filter(a=>a.member_id!==x.slack_member_id)
      .map(a=>({value:'SDR:'+a.member_id,label:'Move to SDR under '+a.name})))
   ]
   return <select aria-label={'Role for '+fmt(x.employee_name)} className={control}
    disabled={!orgCanEdit||!row} value={x.role_code} onChange={e=>{
     const v=e.target.value
     const newRole=v.startsWith('SDR:')?'SDR':v
     const nextManager=newRole==='ATL'?currentTl?.member_id:v.split(':')[1]
     if(!nextManager)return
     void applyPicker('person.update',x.slack_member_id,
      {role:newRole,manager_member_id:nextManager},row?.updated_at||null)
    }}>{roleOpts.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>
  }
  if(id==='atl_name'){
   if(x.role_code==='ATL')return <button type="button" className="font-semibold text-indigo-700 underline"
    onClick={()=>setAtlId(x.user_id)}>{fmt(x.employee_name)}</button>
   if(x.role_code!=='SDR')return '—'
   const row=orgPerson(x.slack_member_id)
   return <select aria-label={'Reporting ATL for '+fmt(x.employee_name)} className={control}
    value={row?.manager_member_id||''} disabled={!orgCanEdit||!row}
    onChange={e=>void applyPicker('person.update',x.slack_member_id,
     {manager_member_id:e.target.value},row?.updated_at||null)}>
    <option value="">Not assigned</option>
    {atls.map(a=><option key={a.member_id} value={a.member_id}>{a.name}</option>)}
   </select>
  }
  if(id==='manager_name')return fmt(x.manager_name)
  if(id==='joining_date')return <InlineCell kind="identity" id={x.user_id} column="joining_date"
   value={x.joining_date} version={null} canEdit={canEdit} format="date" onSaved={save} placeholder="Unknown"/>
  if(id==='account_capacity')return x.role_code==='SDR'?
   <InlineCell kind="sdr" id={x.user_id} column="account_capacity" value={x.account_capacity}
    version={x.plan_version} canEdit={canEdit} format="number" onSaved={save}/>:
   <span title="ATL capacity is automatically summed from active reporting SDRs">
    {fmt(x.account_capacity,x.role_code==='TL'?'Not applicable':'0')} {x.role_code==='ATL'?'(combined)':''}</span>
  if(id==='risk_level')return ['SDR','ATL'].includes(x.role_code)?
   <InlineCell kind="sdr" id={x.user_id} column="risk_level" value={x.risk_level}
    version={x.plan_version} canEdit={canEdit} options={riskOptions} onSaved={save}/>:'—'
  if(id==='manager_notes')return ['SDR','ATL'].includes(x.role_code)?
   <InlineCell kind="sdr" id={x.user_id} column="manager_notes" value={x.manager_notes}
    version={x.plan_version} canEdit={canEdit} format="textarea" onSaved={save}/>:'—'
  if(id==='review_due_date')return ['SDR','ATL'].includes(x.role_code)?
   <InlineCell kind="sdr" id={x.user_id} column="review_due_date" value={x.review_due_date}
    version={x.plan_version} canEdit={canEdit} format="date" onSaved={save}/>:'—'
  return '—'
 }
 const clientCol=(x:Client,id:string)=>{
  const save=()=>fetchDashboard()
  if(id==='client_name')return <strong title="Original account identity is protected">{fmt(x.client_name||x.account_key)}</strong>
  if(id==='canonical_atl_name'){
   const row=orgAccount(x.account_key)
   return <select className={control} aria-label={'Assigned ATL for '+fmt(x.client_name)}
    value={x.canonical_atl_member_id||''} disabled={!orgCanEdit||!row}
    onChange={e=>void applyPicker('account.update',x.account_key,
     {atl_member_id:e.target.value||null},row?.updated_at||null)}>
    <option value="">Unassigned</option>{atls.map(a=><option value={a.member_id} key={a.member_id}>{a.name}</option>)}
   </select>
  }
  if(id==='canonical_sdr_name'){
   const row=orgAccount(x.account_key)
   const available=sdrs.filter(p=>!x.canonical_atl_member_id||
    p.manager_member_id===x.canonical_atl_member_id)
   return <select className={control} aria-label={'Assigned SDR for '+fmt(x.client_name)}
    value={x.canonical_sdr_member_id||''} disabled={!orgCanEdit||!row}
    onChange={e=>void applyPicker('account.update',x.account_key,
     {sdr_member_id:e.target.value||null},row?.updated_at||null)}>
    <option value="">Unassigned</option>
    {available.map(p=><option value={p.member_id} key={p.member_id}>{p.name}</option>)}
   </select>
  }
  if(id==='priority')return <InlineCell kind="client" id={x.client_id} column="priority"
   value={x.priority} version={x.plan_version} canEdit={canEdit} options={priorityOptions} onSaved={save}/>
  if(id==='risk_level')return <InlineCell kind="client" id={x.client_id} column="risk_level"
   value={x.risk_level} version={x.plan_version} canEdit={canEdit} options={riskOptions} onSaved={save}/>
  if(id==='outreach_mode')return <InlineCell kind="client" id={x.client_id} column="outreach_mode"
   value={x.outreach_mode} version={x.plan_version} canEdit={canEdit}
   options={outreachOptions} onSaved={save}/>
  if(id==='review_due_date')return <InlineCell kind="client" id={x.client_id} column="review_due_date"
   value={x.review_due_date} version={x.plan_version} canEdit={canEdit} format="date" onSaved={save}/>
  if(id==='qbo_count')return <strong title="Exact client-account match in selected booking month">{x.qbo_count}</strong>
  if(id==='source_updated_at')return fmt(x.source_updated_at)
  return '—'
 }
 const chooseSort=(id:string,atlTeam=false)=>{
  if(atlTeam){
   const ascending=teamSortField===id?!teamSortAsc:true
   setTeamSortField(id);setTeamSortAsc(ascending)
   void persistLayout('employees',prefs.employees?.columns||EMP_DEFAULT,{
    ...(prefs.employees?.sort||{}),field:id,direction:ascending?'asc':'desc'})
   return
  }
  const ascending=sortField===id?!sortAsc:true
  setSortField(id);setSortAsc(ascending)
  void persistLayout(prefView,visibleCols,{...(prefs[prefView]?.sort||{}),
   field:id,direction:ascending?'asc':'desc'})
 }
 function employeeTable(rows:Staff[],byAtl:boolean){
  const sortedTeam=byAtl?[...rows].sort((a,b)=>sortRows(a,b,teamSortField,teamSortAsc)):rows
  const order=(byAtl?(prefs.employees?.columns||EMP_DEFAULT):visibleCols)
  .filter(k=>EMP_COLS.some(c=>c.id===k))
  return <div className="max-h-[730px] overflow-auto rounded-xl border border-slate-200 bg-white">
   <table className="w-full min-w-[920px] border-collapse text-left text-xs">
    <thead className="sticky top-0 z-10 bg-slate-100 text-slate-600">
     <tr>{order.map(id=><th key={id} style={{minWidth:(prefs.employees?.sort?.widths?.[id]||144)}} className="whitespace-nowrap border-b px-3 py-3">
      <button type="button" className="font-semibold" onClick={()=>chooseSort(id,byAtl)}>{labels[id as keyof typeof labels]||id}</button>
     </th>)}</tr>
    </thead>
    <tbody>{byAtl?sortedTeam.map(x=><tr key={x.user_id} className="border-b hover:bg-slate-50">
     {order.map(k=><td key={k} className="min-w-[105px] px-3 py-2">{employeeCol(x,k)}</td>)}</tr>):
     groups.flatMap(([group,people])=>[
      <tr key={'heading:'+group} className="bg-indigo-50">
       <td colSpan={order.length} className="px-3 py-2 font-bold text-indigo-900">
        <button type="button" className="hover:underline"
         onClick={()=>{
          const a=summary?.atlSummaries.find(p=>p.atl_name===group)
          if(a)setAtlId(a.atl_user_id)
         }}>{group} · {people.filter(p=>p.role_code==='SDR').length} SDRs</button>
       </td>
      </tr>,
      ...people.map(x=><tr key={x.user_id} className="border-b hover:bg-slate-50">
       {order.map(k=><td key={k} className="min-w-[105px] px-3 py-2">{employeeCol(x,k)}</td>)}
      </tr>)
     ])}</tbody>
   </table>
  </div>
 }
 function clientsTable(rows:Client[]){
  const order=visibleCols.filter(k=>CLIENT_COLS.some(c=>c.id===k))
  return <div className="max-h-[730px] overflow-auto rounded-xl border border-slate-200 bg-white">
   <table className="w-full min-w-[930px] border-collapse text-left text-xs">
    <thead className="sticky top-0 z-10 bg-slate-100 text-slate-600">
     <tr>{order.map(id=><th key={id} style={{minWidth:(prefs[prefView]?.sort?.widths?.[id]||144)}} className="whitespace-nowrap border-b px-3 py-3">
      <button type="button" onClick={()=>chooseSort(id)} className="font-semibold">
       {labels[id as keyof typeof labels]||id}</button></th>)}</tr>
    </thead>
    <tbody>{rows.map(x=><tr key={x.client_id} className="border-b hover:bg-slate-50">
     {order.map(k=><td key={k} className="min-w-[105px] px-3 py-2">{clientCol(x,k)}</td>)}
    </tr>)}</tbody>
   </table>
  </div>
 }
 if(permission==='checking')return <main role="status" className="grid min-h-dvh place-items-center bg-slate-50 text-sm text-slate-700">Verifying SDR leadership access…</main>
 if(permission==='denied')return <main className="grid min-h-dvh place-items-center bg-slate-50 p-8 text-center">
  <div className="text-sm text-rose-800"><LockKeyhole className="mx-auto mb-3 size-8"/>
   <strong>Private SDR TL Control Center</strong><p className="mt-2">A verified Pranil TL or owner-only authorized session is required.</p>
   <Link to="/Login" className="mt-3 inline-block underline">Employee sign-in</Link></div></main>
 return <main className="og-governance-main og-sdrtl-main min-h-dvh bg-[#f6f8fc] px-4 py-6 text-slate-900 sm:px-7">
  <div className="mx-auto max-w-[1520px] space-y-5">
   <Link to="/MyWorkspace" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700"><ArrowLeft className="size-4"/>Employee workspace</Link>
   <OgPageLead eyebrow="Private / SDR leadership" title="SDR TL Control Center" description="Manage employee and client assignments through verified organizational controls. Performance figures are computed, not manually entered." actions={<div className="flex flex-wrap items-end gap-2">
      <label className="text-xs font-semibold text-slate-600">Performance month
       <input className={control+' mt-1 block'} type="month" value={month} onChange={e=>setMonth(e.target.value)}/>
      </label>
      <button type="button" onClick={()=>void Promise.all([fetchDashboard(),reloadOrg()])} disabled={busy}
       className={control+' flex items-center gap-2'}><RefreshCw className="size-4"/>Refresh</button>
     </div>}/>
   <nav aria-label="Control Center sections" className="og-control-tabs og-control-tabbar flex flex-wrap gap-2">
    {TABS.map(item=><button key={item.key} type="button" onClick={()=>{setTab(item.key);setAtlId(null);setFilter('');setSortField('')}}
     aria-pressed={tab===item.key}
     className={'inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold '+
      (tab===item.key?'border-indigo-700 bg-indigo-700 text-white':'border-slate-200 bg-white hover:border-indigo-400')}>
     <item.Icon className="size-4"/>{item.title}</button>)}
   </nav>
   {error&&<p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
   {organizationWriteMessage(orgCaps,orgLoadError)&&<div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"><p>{organizationWriteMessage(orgCaps,orgLoadError)}</p><div className="flex gap-2">{orgCaps?.requiresFreshOtp&&orgCaps.writeFlagEnabled&&<VerifySessionButton>Verify session with Slack OTP</VerifySessionButton>}<button type="button" className="rounded-lg border border-amber-500 px-3 py-1.5 font-semibold hover:bg-amber-100" onClick={()=>void reloadOrg()}>Recheck access</button></div></div>}
   {busy&&!summary&&<p role="status" className="p-4 text-sm">Loading department records…</p>}
   {summary&&<>
    {summary.warnings.map(w=><p key={w} className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">{w}</p>)}
    {atlId!==null&&currentAtl?<div className="space-y-4">
     <button type="button" onClick={()=>setAtlId(null)} className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-700"><ArrowLeft className="size-4"/>Back to {tab==='clients'?'clients':'SDR teams'}</button>
     <div className="rounded-xl border border-slate-200 bg-white p-6">
      <p className="text-[11px] font-bold uppercase text-indigo-700">ATL department view</p>
      <h2 className="mt-1 text-2xl font-bold">{currentAtl.atl_name}</h2>
      <p className="mt-1 text-xs text-slate-500">Team Lead: {fmt(currentAtl.tl_name)} · Account ownership is the current canonical mapping, not historical SDR achievement credit.</p>
     </div>
     <OgFocusLine>ATL capacity & coverage</OgFocusLine><OgMetricStrip label="ATL capacity and coverage">
      <Metric label="Reporting SDRs" value={currentAtl.reporting_sdr_count}/>
      <Metric label="Combined capacity" value={currentAtl.combined_capacity}/>
      <Metric label="Mapped clients" value={currentAtl.mapped_client_count}/>
      <Metric label="Email-only" value={currentAtl.email_only_count}/>
      <Metric label="High priority" value={currentAtl.high_priority_count}/>
      <Metric label="High risk" value={currentAtl.high_risk_count}/>
      <Metric label="QBOs for mapped accounts" value={currentAtl.qbo_on_mapped_accounts} subtitle="Selected month"/>
     </OgMetricStrip>
     <OgFocusLine>Reporting SDRs & current assignments</OgFocusLine><div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap justify-between gap-2"><h3 className="text-base font-bold">Reporting SDRs</h3>
       <ColumnsMenu available={EMP_COLS} visible={(prefs.employees?.columns||EMP_DEFAULT)}
        widths={prefs.employees?.sort?.widths}
        onResize={(id,diff)=>{void setColumnWidth('employees',id,diff)}}
        onChange={values=>{void setColumnsFor('employees',values)}}/></div>
      {employeeTable(directTeam,true)}
     </div>
     <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap justify-between gap-2"><h3 className="text-base font-bold">Client account assignments</h3>
       <ColumnsMenu available={CLIENT_COLS} visible={visibleCols} onChange={values=>void setColumns(values)}
        widths={prefs[prefView]?.sort?.widths} onResize={(id,diff)=>{void setColumnWidth(prefView,id,diff)}}/></div>
      <p className="mb-3 text-xs text-slate-500">Verified SDR assignments: {currentAtl.verified_sdr_mappings} of {currentAtl.mapped_client_count}. A blank SDR is unresolved, not a fabricated allocation.</p>
      {clientsTable(atlAccounts)}
     </div>
    </div>:
    tab==='overview'?<div className="space-y-4">
     <OgFocusLine aside={month}>Department production & capacity</OgFocusLine><OgMetricStrip label="Department production and capacity">
      <Metric label="Active SDRs" value={summary.counts.activeSdrs}/>
      <Metric label="ATLs" value={summary.counts.activeAtls}/>
      <Metric label="Combined SDR capacity" value={summary.counts.totalSdrCapacity}/>
      <Metric label="Active clients" value={summary.counts.activeClients}/>
      <Metric label="QBOs this month" value={summary.counts.qboTotal}/>
      <Metric label="Approved QBOs" value={summary.counts.approved}/>
      <Metric label="Email-only clients" value={summary.counts.emailOnlyAccounts}/>
      <Metric label="High/Critical priority" value={summary.counts.highPriorityAccounts}/>
      <Metric label="High risk clients" value={summary.counts.highRiskAccounts}/>
      <Metric label="Clients lacking ATL" value={summary.counts.missingAtl}/>
      <Metric label="Overdue client reviews" value={summary.counts.overdueReviews}/>
      <Metric label="Shows / no-shows" value={summary.counts.shows+' / '+summary.counts.noShows}/>
     </OgMetricStrip>
     <OgFocusLine>ATL teams</OgFocusLine><section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-base font-bold">ATL teams — open a team to view its entire account mapping</h2>
      <p className="mt-1 text-xs text-slate-500">The four reporting teams are pulled from the current employee hierarchy; client counts come from verified canonical ATL assignments.</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
       {summary.atlSummaries.map(a=><button type="button" onClick={()=>{setTab('employees');setAtlId(a.atl_user_id)}}
        key={a.atl_user_id} className="og-control-team rounded-xl border border-slate-200 p-4 text-left hover:border-indigo-500 hover:bg-indigo-50">
        <strong className="text-sm text-indigo-800">{a.atl_name}</strong>
        <p className="mt-3 text-xs text-slate-600">{a.reporting_sdr_count} SDRs · Capacity {a.combined_capacity}</p>
        <p className="mt-1 text-xs text-slate-600">{a.mapped_client_count} mapped clients · {a.email_only_count} email-only</p>
        <p className="mt-1 text-xs text-slate-600">{a.qbo_on_mapped_accounts} QBOs on current accounts</p>
        <p className="mt-2 text-[11px] font-semibold text-indigo-600">Open ATL detail</p>
       </button>)}
      </div>
     </section>
     <OgFocusLine>Production mix & assignment evidence</OgFocusLine><section className="og-performance-grid grid gap-4 lg:grid-cols-2">
      <div className="rounded-xl border border-slate-200 bg-white p-5"><h3 className="text-sm font-bold">QBO activity by type</h3>
       {summary.qboKinds.map(x=><div className="flex justify-between border-b py-3 text-xs" key={x.qbo}><span>{fmt(x.qbo)}</span><strong>{x.count}</strong></div>)}
       <p className="mt-2 text-xs text-slate-500">Cancelled {summary.counts.cancelled}; rescheduled {summary.counts.rescheduled}. These are status flags, not necessarily mutually exclusive.</p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-5"><h3 className="text-sm font-bold">Mapping and management coverage</h3>
       <p className="mt-3 text-xs">SDR settings recorded: {summary.counts.employeeSettings} of {summary.counts.activeSdrs}</p>
       <p className="mt-3 text-xs">Client classifications recorded: {summary.counts.clientSettings} of {summary.counts.activeClients}</p>
       <p className="mt-3 text-xs">Canonical SDR mapping ready: {summary.assignmentCoverageReady?'Partial — review gaps':'No — attribution withheld'}</p>
       <p className="mt-4 text-xs text-slate-500">Risk values are informational only and do not change allocation, achievement or reporting scores. Email Only classification does not exclude accounts from QBOs; integrating call-expectation exclusions into SAGI is a separate step.</p>
      </div>
     </section>
    </div>:
    (tab==='employees'||tab==='clients')?<div className="space-y-3">
     <div className="og-report-toolbar flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <div><h2 className="text-base font-bold">{tab==='employees'?'SDR teams and employee details':'Client management'}</h2>
       <p className="mt-1 text-xs text-slate-500">Click an editable cell to update it. Successful changes are recorded automatically; computed values are read-only.</p></div>
      <div className="flex flex-wrap items-center gap-2">
       <input aria-label="Filter rows" value={filter} onChange={e=>setFilter(e.target.value)}
        placeholder="Filter employees, ATL, clients…" className={control+' min-w-[220px]'}/>
       <ColumnsMenu available={columns} visible={visibleCols} onChange={values=>void setColumns(values)}
        widths={prefs[prefView]?.sort?.widths} onResize={(id,diff)=>{void setColumnWidth(prefView,id,diff)}}/>
       <span role="status" className="text-[11px] text-slate-500">{prefMessage}</span>
      </div>
     </div>
     {tab==='employees'?employeeTable(people,false):<>
      <div className="flex flex-wrap gap-2">
       <button type="button" className={control} onClick={()=>setFilter('')}>All clients ({summary.clients.length})</button>
       <button type="button" className={control} onClick={()=>setFilter('unassigned')}>Unassigned ATL ({summary.counts.missingAtl})</button>
       {summary.atlSummaries.map(a=><button key={a.atl_user_id} type="button" className={control}
        onClick={()=>setAtlId(a.atl_user_id)}>{a.atl_name} ({a.mapped_client_count})</button>)}
      </div>
      {clientsTable(filter==='unassigned'?clients.filter(x=>x.canonical_atl_user_id===null):clients)}
     </>}
    </div>:
    tab==='organization'?<div className="space-y-4">
     <SdrOnboardingPanel mode="sdrtl" atls={atls.map(a=>({memberId:a.member_id,name:a.name}))}
      onCommitted={async()=>{await Promise.all([fetchDashboard(),reloadOrg()])}}/>
     <SdrtlOrganizationEditor onCommitted={async()=>{await Promise.all([fetchDashboard(),reloadOrg()])}}/>
    </div>:
    tab==='qbo'?<div className="space-y-3">
     <p className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-900">QBO Response IDs and source history remain immutable. Corrections, archives and restores use the separate signed QBO editor and its independent release policy.</p>
     <AdminQboRecords apiBase="/api/lynx-auth/sdrtl/qbo" automaticAudit/>
    </div>:
    tab==='history'?<section className="rounded-xl border border-slate-200 bg-white p-5">
     <h2 className="text-sm font-bold">Recorded department changes</h2>
     <p className="mt-1 text-xs text-slate-500">Every saved operational cell keeps actor identity, old/new values and timestamp. No handwritten audit reason is required.</p>
     {events.length===0?<p className="mt-4 text-xs text-slate-500">No department changes recorded.</p>:
      events.map(event=><div key={event.event_id} className="mt-3 border-t pt-3 text-xs">
       <p className="font-semibold">{event.action.replaceAll('_',' ')} · {event.entity_key}</p>
       <p className="mt-1 text-slate-500">{event.recorded_at_utc} · Actor #{event.actor_user_id??'Unknown'}</p>
      </div>)}
    </section>:null}
   </>}
   <footer className="rounded-xl border border-slate-200 bg-white p-4 text-[11px] text-slate-500">
    Management edits are authenticated, version-checked and audited. ATL capacity is derived from SDR capacities; historical booking credit is not inferred from current account assignments. Role and QBO changes remain separately governed.
   </footer>
  </div>
 </main>
 async function setColumnsFor(view:'employees'|'clients'|'atl',values:string[]){
  await persistLayout(view,values)
 }
}
function sortRows<T extends object>(a:T,b:T,field:string,asc:boolean){
 const x=(a as Record<string,unknown>)[field],y=(b as Record<string,unknown>)[field]
 const result=typeof x==='number'&&typeof y==='number'?x-y:
  String(x??'').localeCompare(String(y??''))
 return asc?result:-result
}
