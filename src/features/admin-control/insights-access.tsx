import {useSessionRevision,VerifySessionButton} from '@/features/lynx-otp/session-continuity'
import {OgSectionTitle,OgFocusLine} from '@/features/lynx-og/core-work'
import {useEffect,useState} from 'react'
import {ShieldCheck} from 'lucide-react'
import {isApprovedSuperAdminSlackIdentity} from '../../integrations/lynx-otp/superadmin-policy'
type Scope='DEFAULT'|'NONE'|'ALL'|'CLUSTER'
type Person={member_id:string;name:string;role:string;team:string|null;active:number;otpReady?:boolean;insightsScope?:string;insightsAtlMemberId?:string|null;insightsAccessVersion?:string|null}
type Preview={ok:true;ticket:string;canApply:boolean;before:{scope:string;atl_member_id:string|null};after:{scope:string;atl_member_id:string|null;cluster?:string|null}}
const labels:Record<Scope,string>={DEFAULT:'Follow current role / reporting hierarchy',NONE:'No private Insights access',ALL:'Company-wide Insights (read only)',CLUSTER:'Specific ATL cluster'}
const field='mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900'
async function api<T>(endpoint:'preview'|'apply',body:Record<string,unknown>):Promise<T>{
 const res=await fetch('/api/lynx-auth/admin/full/'+endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const data=await res.json().catch(()=>({ok:false})) as {ok:boolean;error?:string}
 if(!res.ok||data.ok!==true)throw Error(data.error||'Insights access service unavailable')
 return data as T
}
/** The UI is mounted only by the owner grant. CHUCK independently enforces
 * the live owner, target, version, cluster and immutable audit transaction. */
export function InsightsAccessPanel({people,canApply,onCommitted}:{people:Person[];canApply:boolean;onCommitted:()=>Promise<void>}){
 const [member,setMember]=useState(''),[scope,setScope]=useState<Scope>('DEFAULT'),[atl,setAtl]=useState('')
 const [reason,setReason]=useState(''),[confirmation,setConfirmation]=useState(''),[preview,setPreview]=useState<Preview|null>(null)
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('')
 const eligible=people.filter(p=>p.active===1&&p.otpReady===true&&!isApprovedSuperAdminSlackIdentity(p.member_id)&&p.insightsScope&&p.insightsScope!=='UNAVAILABLE')
 const clusters=people.filter(p=>p.active===1&&p.role==='ATL'&&p.team==='SDR')
 const sessionRevision=useSessionRevision()
 useEffect(()=>{setPreview(null);setConfirmation('')},[sessionRevision])
 const person=eligible.find(p=>p.member_id===member)
 const clear=()=>{setPreview(null);setConfirmation('');setError('');setSuccess('')}
 const clusterName=(id:string|null|undefined)=>clusters.find(p=>p.member_id===id)?.name??id??'None'
 const valid=!!person&&!!canApply&&reason.trim().length>=12&&(scope!=='CLUSTER'||clusters.some(p=>p.member_id===atl))&&
  (scope!==person.insightsScope||(scope==='CLUSTER'&&atl!==person.insightsAtlMemberId))
 async function check(){
  if(!valid||!person||busy)return
  clear();setBusy(true)
  try{
   const p=await api<Preview>('preview',{kind:'person.insights.access',key:person.member_id,patch:{scope,atl_member_id:scope==='CLUSTER'?atl:null},expectedUpdatedAt:person.insightsAccessVersion??null,reason:reason.trim()})
   if(!p.ticket||!p.canApply)throw Error('Fresh Super Admin login required')
   setPreview(p)
  }catch(e){setError(e instanceof Error?e.message:'Could not preview Insights access')}
  finally{setBusy(false)}
 }
 async function save(){
  if(!preview?.canApply||!canApply||busy||confirmation!=='APPLY')return
  setBusy(true);setError('')
  try{
   const result=await api<{ok:true;applied:boolean}>('apply',{ticket:preview.ticket,confirmation:'APPLY'})
   if(!result.applied)throw Error('Access was not updated')
   setPreview(null);setConfirmation('');setMember('');setReason('')
   setSuccess('Insights permissions updated. New requests use the new scope immediately.')
   try{await onCommitted()}catch{setSuccess(s=>s+' Refresh the directory to see the saved setting.')}
  }catch(e){setError(e instanceof Error?e.message:'Could not update access')}
  finally{setBusy(false)}
 }
 return <section className="og-control-editor og-performance-card mt-6 rounded-2xl border border-slate-200 bg-white p-5" aria-label="Workspace Access Management">
  <OgSectionTitle title="Workspace Access Management" description="Insights permissions by verified employee identity. Super Admin only." actions={<ShieldCheck className="size-5 text-indigo-600"/>}/>
  <p className="mb-4 text-xs leading-5 text-slate-600">One read scope governs Management Overview, Compare &amp; Forecast, Client Intelligence, People &amp; Clusters and their record details. It does not change employee roles or grant admin rights. The General Leaderboard stays available without private Insights access.</p>
  {!canApply&&<div className="mb-3 space-y-2 text-xs font-semibold text-amber-800"><p>Verify your existing Super Admin session to change access.</p><VerifySessionButton disabled={busy}>Verify session</VerifySessionButton></div>}
  {eligible.length===0?<p className="text-xs text-slate-600">No eligible verified employees, or the Insights access migration is unavailable.</p>:<>
   <OgFocusLine>Employee and data scope</OgFocusLine>
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-xs font-semibold">Select employee
     <select className={field} value={member} disabled={busy} onChange={e=>{const p=eligible.find(x=>x.member_id===e.target.value);setMember(e.target.value);setScope((p?.insightsScope as Scope)||'DEFAULT');setAtl(p?.insightsAtlMemberId||'');clear()}}>
      <option value="">Choose verified employee</option>{eligible.map(p=><option key={p.member_id} value={p.member_id}>{p.name} · {p.role}</option>)}
     </select>
    </label>
    <label className="text-xs font-semibold">Private Insights access
     <select className={field} disabled={!person||busy} value={scope} onChange={e=>{setScope(e.target.value as Scope);clear()}}>
      {Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
     </select>
    </label>
    {scope==='CLUSTER'&&<label className="text-xs font-semibold">ATL cluster
     <select className={field} disabled={busy} value={atl} onChange={e=>{setAtl(e.target.value);clear()}}><option value="">Choose active ATL</option>{clusters.map(p=><option value={p.member_id} key={p.member_id}>{p.name}</option>)}</select>
    </label>}
   </div>
   {person&&<p className="mt-3 text-xs text-slate-600">Current setting: <strong>{labels[(person.insightsScope as Scope)||'DEFAULT']}</strong>{person.insightsScope==='CLUSTER'?' · '+clusterName(person.insightsAtlMemberId):''}</p>}
   <label className="mt-4 block text-xs font-semibold">Audit reason
    <textarea className={field} disabled={busy} minLength={12} maxLength={500} rows={2} value={reason} onChange={e=>{setReason(e.target.value);clear()}} placeholder="Explain why this employee needs the selected scope"/>
   </label>
   <button type="button" className="mt-3 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40" disabled={!valid||busy} onClick={()=>void check()}>Review Insights access</button>
   {preview&&<div className="og-control-signed-preview mt-4 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
    <h3 className="text-xs font-bold">Verified scope change · {person?.name}</h3>
    <p className="mt-2 text-xs">{labels[preview.before.scope as Scope]}{preview.before.scope==='CLUSTER'?' · '+clusterName(preview.before.atl_member_id):''} → {labels[preview.after.scope as Scope]}{preview.after.scope==='CLUSTER'?' · '+(preview.after.cluster||clusterName(preview.after.atl_member_id)):''}</p>
    <label className="mt-3 block text-xs font-semibold">Type APPLY to confirm
     <input className={field} maxLength={5} value={confirmation} disabled={busy} onChange={e=>setConfirmation(e.target.value.toUpperCase())} placeholder="APPLY"/>
    </label>
    <button type="button" className="mt-3 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40" disabled={busy||!canApply||!preview.canApply||confirmation!=='APPLY'} onClick={()=>void save()}>Apply verified access &amp; audit</button>
   </div>}
  </>}
  {error&&<p role="alert" className="mt-3 text-xs text-rose-700">{error}</p>}
  {success&&<p role="status" className="mt-3 text-xs text-emerald-800">{success}</p>}
 </section>
}
