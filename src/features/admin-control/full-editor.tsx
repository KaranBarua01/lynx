import {OgSectionTitle,OgFocusLine} from '@/features/lynx-og/core-work'
import {useEffect,useMemo,useState} from 'react'
import {useSessionRevision,VerifySessionButton} from '@/features/lynx-otp/session-continuity'
import {LockKeyhole,RefreshCw} from 'lucide-react'
import {isApprovedSuperAdminSlackIdentity} from '../../integrations/lynx-otp/superadmin-policy'
import {SdrOnboardingPanel} from '../sdrtl-control/sdr-onboarding'
import {LoginRepairPanel} from './login-repair'
import {InsightsAccessPanel} from './insights-access'

type Kind='person.update'|'person.access'|'account.update'|'account.create'
type Cell=string|number|null
type Person={member_id:string;name:string;email:string|null;role:string;team:string|null;
 manager_member_id:string|null;active:number;updated_at:string|null;
 accessRole?:string;accessVersion?:string|null;roles?:string[];otpReady?:boolean;loginIdentityStatus?:string;insightsScope?:string;insightsAtlMemberId?:string|null;insightsAccessVersion?:string|null}
type Account={account:string;coe_member_id:string|null;sdr_member_id:string|null;
 apm_member_id:string|null;pm_member_id:string|null;sagi_workspace_label:string|null;
 active:number;updated_at:string|null}
type Caps={ok:true;hasFullAccess:boolean;canManageGrants:boolean;previewAvailable:boolean;roleEditingReady:boolean;canApply:boolean;
 requiresFreshOtp:boolean;writeFlagEnabled:boolean;reason:string}
type Field={key:string;label:string;type:'text'|'email'|'role'|'app-role'|'member'|'active';ownerRole?:string}
type Preview={ok:true;before:Record<string,unknown>|null;after:Record<string,unknown>;
 differences:Record<string,{before:unknown;after:unknown}>;ticket:string;
 expiresInSeconds:number;canApply:boolean;destructive:boolean;reason:string}
const roles=['SDR','ATL','TL','COE','COE_ATL','COE_TL','APM','PM']
const managerFor:Record<string,string>={
 SDR:'ATL',ATL:'TL',COE:'COE_ATL',COE_ATL:'COE_TL',APM:'PM'
}
const persons:Field[]=[
 {key:'name',label:'Employee name',type:'text'},
 {key:'email',label:'Email address',type:'email'},
 {key:'role',label:'Operational role / transfer',type:'role'},
 {key:'manager_member_id',label:'Reporting manager',type:'member'},
 {key:'active',label:'Employee status',type:'active'}
]
const accessFields:Field[]=[
 {key:'access_role',label:'Administrative role (second slot)',type:'app-role'}
]
const accounts:Field[]=[
 {key:'coe_member_id',label:'COE owner',type:'member',ownerRole:'COE'},
 {key:'sdr_member_id',label:'SDR owner',type:'member',ownerRole:'SDR'},
 {key:'apm_member_id',label:'APM owner',type:'member',ownerRole:'APM'},
 {key:'pm_member_id',label:'PM owner',type:'member',ownerRole:'PM'},
 {key:'sagi_workspace_label',label:'SAGI workspace label',type:'text'},
 {key:'active',label:'Account status',type:'active'}
]
const input='w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900'
const fmt=(v:unknown)=>v===null||v===undefined||v===''?'None':String(v)
async function api<T>(path:string,body?:Record<string,unknown>):Promise<T>{
 const response=await fetch('/api/lynx-auth/admin/full/'+path,{
  credentials:'same-origin',cache:'no-store',
  ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
 })
 const value=await response.json().catch(()=>({ok:false})) as {ok:boolean;error?:string}
 if(!response.ok||value.ok!==true)throw Error(value.error||(
  response.status===403?'Full administrator permission is required.':'Administrator service unavailable'))
 return value as T
}
const fromRow=(row:Record<string,unknown>|null,fields:Field[])=>Object.fromEntries(
 fields.map(f=>[f.key,(f.key==='access_role'?row?.accessRole:row?.[f.key])===undefined||
 (f.key==='access_role'?row?.accessRole:row?.[f.key])===null?
  (f.key==='active'?1:null):(f.key==='access_role'?row?.accessRole:row?.[f.key]) as Cell])
) as Record<string,Cell>

export function AdminFullEditor({people,accountRows,onCommitted}:{
 people:Person[];accountRows:Account[];onCommitted:()=>Promise<void>
}){
 const sessionRevision=useSessionRevision()
 const [kind,setKind]=useState<Kind>('person.update')
 const [id,setId]=useState('')
 const [draft,setDraft]=useState<Record<string,Cell>>({})
 const [reason,setReason]=useState('')
 const [confirmation,setConfirmation]=useState('')
 const [preview,setPreview]=useState<Preview|null>(null)
 const [caps,setCaps]=useState<Caps|null>(null)
 const [capError,setCapError]=useState('')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const fieldSet=kind==='person.access'?accessFields:kind==='person.update'?persons:accounts
 const base=useMemo(()=>{
  if(kind==='person.update'||kind==='person.access')return people.find(x=>x.member_id===id)||null
  if(kind==='account.update')return accountRows.find(x=>x.account===id)||null
  return null
 },[kind,id,people,accountRows])
 useEffect(()=>{
  setPreview(null);setConfirmation('')
  let active=true
  void api<Caps>('capabilities').then(x=>{
   if(active){setCaps(x);setCapError('')}
  }).catch(e=>{if(active)setCapError(e instanceof Error?e.message:'Full administrator access unavailable')})
  return()=>{active=false}
 },[sessionRevision])
 function reset(kindNext:Kind,key:string,source:Record<string,unknown>|null){
  setKind(kindNext);setId(key);setDraft(fromRow(source,
   kindNext==='person.access'?accessFields:kindNext==='person.update'?persons:accounts))
  setReason('');setPreview(null);setConfirmation('');setError('');setSuccess('')
 }
 const setField=(field:string,value:Cell)=>{
  setDraft(x=>({...x,[field]:value}));setPreview(null);setConfirmation('');setSuccess('')
 }
 const nextRole=kind==='person.update'?
  String(draft.role||(base&&'role' in base?base.role:'')||''):''
 const requestedManagerRole=managerFor[nextRole]||''
 const changes=useMemo(()=>{
  const result:Record<string,Cell>={}
  if(kind==='person.access'){
   if(!base||!('accessRole' in base)||!base.accessRole||
      base.accessRole==='UNAVAILABLE')return result
   const next=draft.access_role
   if(next==='NONE'||next==='ADMIN'||next==='SUPER_ADMIN'){
    if(next!==base.accessRole)result.access_role=next
   }
   return result
  }
  for(const field of fieldSet){
   let newValue=draft[field.key]
   if(newValue===undefined)continue
   if(field.type==='member'||field.type==='email'||(field.key==='sagi_workspace_label')){
    if(newValue==='')newValue=null
   }
   const oldValue=base?(base as unknown as Record<string,unknown>)[field.key]:undefined
   if(kind==='account.create'){
    if(field.key==='active'||newValue!==null&&newValue!=='')result[field.key]=newValue
   }else if(newValue!==oldValue)result[field.key]=newValue
  }
  return result
 },[draft,base,kind,fieldSet])
 async function check(){
  if(!id.trim()||reason.trim().length<12||Object.keys(changes).length===0)return
  setBusy(true);setError('');setPreview(null);setConfirmation('');setSuccess('')
  try{
   const data=await api<Preview>('preview',{
    kind,key:id.trim(),patch:changes,
    expectedUpdatedAt:kind==='account.create'?null:
     kind==='person.access'&&base&&'accessVersion' in base?
      base.accessVersion??null:base?.updated_at??null,
    reason:reason.trim()
   })
   setPreview(data)
  }catch(e){setError(e instanceof Error?e.message:'Unable to validate edit')}
  finally{setBusy(false)}
 }
 async function apply(){
  if(!preview||confirmation!=='APPLY'||!caps?.canApply||busy)return
  setBusy(true);setError('');setSuccess('')
  try{
   const result=await api<{ok:true;applied:boolean}>('apply',{
    ticket:preview.ticket,confirmation:'APPLY'
   })
   if(!result.applied)throw Error('The change was not committed')
   setSuccess('Saved with employee attribution, version guard and immutable audit.')
   setPreview(null);setConfirmation('');setReason('')
   await onCommitted()
  }catch(e){setError(e instanceof Error?e.message:'Unable to save change');try{setCaps(await api<Caps>('capabilities'))}catch{setCaps(null)}}
  finally{setBusy(false)}
 }
 function field(field:Field){
  const value=draft[field.key]??''
  const selectMembers=people.filter(p=>Number(p.active)===1&&(
   field.key==='manager_member_id'?p.role===requestedManagerRole:
   field.key==='coe_member_id'?(p.role==='COE'||p.role==='COE_ATL'):
   p.role===field.ownerRole
  ))
  return <label key={field.key} className="block rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs font-semibold text-slate-700">
   <span>{field.label}</span>
   {field.type==='app-role'?<select className={input+' mt-2'} value={String(value)}
    onChange={e=>setField(field.key,e.target.value)}>
    <option value="NONE">None (operational role only)</option>
    <option value="ADMIN">Admin (read-only Admin Control)</option>
    <option value="SUPER_ADMIN" disabled={!isApprovedSuperAdminSlackIdentity(id)}>
     Super Admin (approved verified identities only)
    </option>
    {value==='UNAVAILABLE'&&<option value="UNAVAILABLE" disabled>Role-grant schema unavailable</option>}
   </select>:field.type==='role'?<select className={input+' mt-2'} value={String(value)}
    onChange={e=>setField(field.key,e.target.value)}>
    <option value="">Choose role</option>{roles.map(x=><option key={x} value={x}>{x.replaceAll('_',' ')}</option>)}
   </select>:field.type==='active'?<select className={input+' mt-2'}
    value={String(value)} onChange={e=>setField(field.key,Number(e.target.value))}>
    <option value="1">Active</option><option value="0">Inactive</option>
   </select>:field.type==='member'?<select className={input+' mt-2'}
    value={String(value)} onChange={e=>setField(field.key,e.target.value||null)}>
    <option value="">{field.key==='manager_member_id'&&!requestedManagerRole?
     'No manager for this role':'Not assigned'}</option>
    {selectMembers.map(x=><option key={x.member_id} value={x.member_id}>
     {x.name} · {x.role} · {x.member_id}
    </option>)}
    {value&& !selectMembers.some(x=>x.member_id===value)&&<option value={String(value)}>
     Current: {String(value)} (validate before saving)
    </option>}
   </select>:<input type={field.type==='email'?'email':'text'}
    className={input+' mt-2'} value={String(value)}
    maxLength={field.key==='sagi_workspace_label'?140:field.type==='email'?200:120}
    onChange={e=>setField(field.key,e.target.value)}/>}
   <p className="mt-1 text-[10px] font-normal text-slate-500">
    Current: {fmt(base?(field.key==='access_role'&&'accessRole' in base?
     base.accessRole:(base as unknown as Record<string,unknown>)[field.key]):null)}
   </p>
  </label>
 }
 // Base Admin may inspect and preview. Only an approved verified Super Admin
 // can apply privileged business writes or change administrative roles.
 if(capError)return null
 return <section className="og-control-editor og-performance-card mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Full-access granular Admin Control">
  <OgSectionTitle number="01" title="Audited business editor" description="Choose an operation, review the affected identity or account, and validate the change." actions={<span className="rounded-lg border px-3 py-1 text-[11px] font-semibold og-core-muted">{caps?.canApply?'Audited changes available':'Read / preview by default'}</span>}/>
  <p className="mb-3 text-xs leading-5 text-slate-600">
   Edit operational roles, employee details, reporting managers, account owners and statuses.
   Only an approved verified Super Admin may apply changes or modify administrative privileges; CHUCK validates reporting dependencies.
   Slack IDs, record identities, audit history and system timestamps cannot be overwritten.
  </p>
  {capError&&<p role="alert" className="mb-3 text-xs text-amber-800">{capError}</p>}
  {caps&&<p className="mb-4 text-xs text-slate-600">{caps.reason}
   {caps.requiresFreshOtp&&' Verify your session here before applying changes.'}
  </p>}
  {caps?.hasFullAccess&&caps.writeFlagEnabled&&<div className="mb-3"><VerifySessionButton disabled={busy}>Verify administrative session</VerifySessionButton></div>}
  <OgFocusLine>Operation & target</OgFocusLine><div className="grid gap-3 sm:grid-cols-2">
   <label className="text-xs font-semibold">Edit operation
    <select className={input+' mt-2'} value={kind}
     onChange={e=>reset(e.target.value as Kind,'',null)}>
     <option value="person.update">Edit operational role / employee details</option>
     {caps?.canManageGrants&&<option value="person.access">Edit second role · Admin / Super Admin</option>}
     <option value="account.update">Edit account · individual fields</option>
     <option value="account.create">Create new account</option>
    </select>
   </label>
   <label className="text-xs font-semibold">Target
    {kind==='account.create'?<input className={input+' mt-2'}
     placeholder="New account name" value={id} maxLength={120}
     onChange={e=>{setId(e.target.value);setPreview(null);setConfirmation('')}}/>:
     <select className={input+' mt-2'} value={id} onChange={e=>{
      const key=e.target.value
      const source=(kind==='person.update'||kind==='person.access')?people.find(x=>x.member_id===key):
       accountRows.find(x=>x.account===key)
      reset(kind,key,source?Object.fromEntries(Object.entries(source)):null)
     }}>
      <option value="">Select {kind.startsWith('person.')?'employee':'account'}</option>
      {(kind.startsWith('person.')?people.map(p=>({key:p.member_id,label:p.name+' · '+p.role})):
       accountRows.map(c=>({key:c.account,label:c.account})))
       .map(x=><option key={x.key} value={x.key}>{x.label}</option>)}
     </select>}
   </label>
  </div>
  {kind==='person.access'&&base&&'role' in base&&
   <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
    <p className="font-semibold text-slate-800">Two-role assignment</p>
    <p className="mt-1">Role 1 · Operational: <strong>{base.role.replaceAll('_',' ')}</strong> (unchanged by this action)</p>
    <p className="mt-1">Role 2 · Administrative: <strong>{
     base.accessRole==='UNAVAILABLE'?'Schema not installed':base.accessRole||'None'
    }</strong></p>
    <p className="mt-2 text-slate-600">
     Administrative access requires independently verified Slack OTP enrollment.
     TL and ATL do not gain editing permission from their operational role.
    </p>
   </div>}
  {kind==='person.access'&&caps&&!caps.roleEditingReady&&
   <p role="status" className="mt-3 text-xs font-semibold text-amber-800">
    Second-role editing requires the audited D1 role-version migration.
   </p>}
  {(kind==='account.create'||base)&&<div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
   {fieldSet.map(field)}
  </div>}
  <OgFocusLine>Change justification</OgFocusLine><label className="mt-4 block text-xs font-semibold text-slate-800">
   Mandatory change reason (12–500 characters)
   <textarea className={input+' mt-2'} rows={2} minLength={12} maxLength={500}
    value={reason} onChange={e=>{
     setReason(e.target.value);setPreview(null);setConfirmation('')
    }}/>
  </label>
  <div className="mt-3 flex flex-wrap items-center gap-3">
   <button type="button" onClick={()=>void check()}
    disabled={busy||!caps?.previewAvailable||
     (kind==='person.access'&&(!caps.canManageGrants||!caps.roleEditingReady))||
     !id.trim()||reason.trim().length<12||
     Object.keys(changes).length===0}
    className="rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40">
    Preview {Object.keys(changes).length} field change(s)
   </button>
   <span className="text-[11px] text-slate-500">All changes require a signed preview.</span>
  </div>
  {error&&<p role="alert" className="mt-3 text-xs text-rose-700">{error}</p>}
  {success&&<p role="status" className="mt-3 text-xs text-emerald-800">{success}</p>}
  {preview&&<div className="og-control-signed-preview mt-4 rounded-lg border border-indigo-200 bg-indigo-50 p-4">
   <h3 className="text-xs font-bold">Verified before → after preview</h3>
   {Object.entries(preview.differences).map(([name,change])=>
    <p key={name} className="mt-2 break-words text-xs">
     <strong>{name.replaceAll('_',' ')}:</strong> {fmt(change.before)} → {fmt(change.after)}
    </p>)}
   {preview.destructive&&<p className="mt-2 text-xs font-semibold text-amber-900">
    Deactivation will affect current access/ownership; historical QBO records are preserved.
   </p>}
   <label className="mt-3 block text-xs font-semibold">
    Type APPLY to confirm the reviewed changes
    <input className={input+' mt-2'} value={confirmation}
     onChange={e=>setConfirmation(e.target.value.toUpperCase())}
     maxLength={5} placeholder="APPLY"/>
   </label>
   <button type="button" className="mt-3 flex items-center gap-2 rounded-lg border border-indigo-300 bg-white px-4 py-2.5 text-xs font-bold text-indigo-800 disabled:opacity-40"
    disabled={busy||!caps?.canApply||!preview.canApply||confirmation!=='APPLY'}
    onClick={()=>void apply()}>
    {busy?<RefreshCw className="h-4 w-4 animate-spin"/>:<LockKeyhole className="h-4 w-4"/>}
    {caps?.canApply?'Apply verified change & audit':'Apply locked until approved deployment'}
   </button>
  </div>}
  {caps?.canManageGrants&&<div className="mt-7 border-t border-slate-100 pt-6">
   <SdrOnboardingPanel mode="admin" onCommitted={onCommitted}
    atls={people.filter(p=>p.role==='ATL'&&p.active===1)
     .map(p=>({memberId:p.member_id,name:p.name}))}/>
   <InsightsAccessPanel people={people} canApply={caps.canApply} onCommitted={onCommitted}/>
   <LoginRepairPanel people={people} canApply={caps.canApply} onCommitted={onCommitted}/>
  </div>}
 </section>
}
