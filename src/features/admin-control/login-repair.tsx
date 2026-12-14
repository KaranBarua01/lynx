import {useSessionRevision,VerifySessionButton} from '@/features/lynx-otp/session-continuity'
import {OgFocusLine,OgSectionTitle} from '@/features/lynx-og/core-work'
import {useEffect,useState} from 'react'
import {ShieldCheck} from 'lucide-react'
import {eligibleForLoginRepair} from './login-repair-eligibility'

type Person={member_id:string;name:string;email:string|null;role:string;team:string|null;active:number;updated_at:string|null;loginIdentityStatus?:string}
type Preview={ok:true;ticket:string;repairCodeSent:boolean;canApply:boolean;after?:{userId:number;name:string;role:string}}
const input='w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900'
async function repairRequest<T>(endpoint:'preview'|'apply',body:Record<string,unknown>):Promise<T>{
 const res=await fetch('/api/lynx-auth/admin/full/'+endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const data=await res.json().catch(()=>({ok:false})) as {ok:boolean;error?:string}
 if(!res.ok||data.ok!==true)throw Error(data.error||'Login repair unavailable')
 return data as T
}

/** Only mounted inside the Super Admin full-grant gate. The backend independently checks the verified owner. */
export function LoginRepairPanel({people,canApply,onCommitted}:{people:Person[];canApply:boolean;onCommitted:()=>Promise<void>}){
 const eligible=people.filter(eligibleForLoginRepair)
 const [memberId,setMemberId]=useState('')
 const [reason,setReason]=useState('Repair missing employee login access after employee confirmation')
 const [preview,setPreview]=useState<Preview|null>(null)
 const [code,setCode]=useState('')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const sessionRevision=useSessionRevision()
 useEffect(()=>{setPreview(null);setCode('')},[sessionRevision])
 const person=eligible.find(p=>p.member_id===memberId)
 const clear=()=>{setPreview(null);setCode('');setError('');setSuccess('')}
 async function start(){
  if(!person||!canApply||busy||reason.trim().length<12)return
  clear();setBusy(true)
  try{
   const result=await repairRequest<Preview>('preview',{kind:'person.login.repair',key:person.member_id,patch:{},expectedUpdatedAt:person.updated_at,reason:reason.trim()})
   if(!result.ticket||!result.repairCodeSent||!result.canApply)throw Error('The repair confirmation was not delivered')
   setPreview(result)
  }catch(e){setError(e instanceof Error?e.message:'Unable to request repair')}
  finally{setBusy(false)}
 }
 async function confirm(){
  if(!person||!canApply||busy||!preview?.repairCodeSent||!preview.canApply||!/^RPR-[A-HJ-NP-Z2-9]{8}$/.test(code))return
  setBusy(true);setError('')
  try{
   const result=await repairRequest<{ok:true;applied:boolean;loginRepaired:boolean}>('apply',{ticket:preview.ticket,confirmation:'APPLY',enrollmentCode:code})
   if(!result.applied||!result.loginRepaired)throw Error('Login repair was not committed')
   setSuccess(person.name+' now has ordinary employee login access. They can find their name on Magnetic Login and sign in independently.')
   setPreview(null);setCode('');setMemberId('')
   try{await onCommitted()}catch{setSuccess(s=>s+' Refresh the directory to update its display.')}
  }catch(e){setError(e instanceof Error?e.message:'Unable to repair login')}
  finally{setBusy(false)}
 }
 return <section className="og-control-editor og-performance-card mt-6 rounded-2xl border border-slate-200 bg-white p-5" aria-label="Repair Login Access">
  <OgSectionTitle title="Repair Login Access" description="Restore a missing login identity for an existing active employee. Super Admin only." actions={<ShieldCheck className="size-5 text-indigo-600"/>}/>
  <p className="mb-4 text-xs leading-5 text-slate-600">Only employees with no login identity appear here. Disabled or existing identities cannot be overwritten. The employee's User ID, joining date, reporting assignments and history remain unchanged.</p>
  {!canApply&&<div className="mb-3 space-y-2 text-xs font-semibold text-amber-800"><p>Verify your existing Super Admin session to perform a repair.</p><VerifySessionButton disabled={busy}>Verify session</VerifySessionButton></div>}
  {eligible.length===0?<p className="text-xs text-slate-600">No active employee with a missing login identity was found in this directory.</p>:<>
   <OgFocusLine>Existing employee</OgFocusLine>
   <label className="block text-xs font-semibold text-slate-700">Select employee
    <select className={input+' mt-2'} disabled={busy} value={memberId} onChange={e=>{setMemberId(e.target.value);clear()}}>
     <option value="">Choose an employee with missing login access</option>
     {eligible.map(p=><option key={p.member_id} value={p.member_id}>{p.name} · {p.role} · {p.email}</option>)}
    </select>
   </label>
   {person&&<p className="mt-2 text-xs text-slate-600">Registered Slack ID: <strong>{person.member_id}</strong> · Work email: <strong>{person.email}</strong></p>}
   <label className="mt-3 block text-xs font-semibold text-slate-700">Audit reason
    <textarea className={input+' mt-2'} disabled={busy} rows={2} minLength={12} maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);clear()}}/>
   </label>
   <button type="button" className="mt-3 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40" disabled={!person||!canApply||busy||reason.trim().length<12} onClick={()=>void start()}>{busy?'Processing…':preview?'Request a new repair code':'Repair Login Access · Send code'}</button>
   {preview&&person&&<div className="og-control-signed-preview mt-4 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
    <h3 className="text-xs font-bold">Employee confirmation — {person.name}</h3>
    <p className="mt-2 text-xs leading-5">CHUCK sent a private, repair-only confirmation code to the selected employee. The code expires after three minutes. It authorizes this repair only and cannot sign in to the employee's account. Never request their normal login OTP.</p>
    <label className="mt-3 block text-xs font-semibold">Repair confirmation code
     <input className={input+' mt-2 font-mono tracking-wide'} autoComplete="off" spellCheck={false} autoCapitalize="characters" maxLength={12} disabled={busy} placeholder="RPR-XXXXXXXX" value={code} onChange={e=>setCode(e.target.value.trim().toUpperCase())}/>
    </label>
    <button type="button" className="mt-3 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40" disabled={!canApply||busy||!preview.canApply||!/^RPR-[A-HJ-NP-Z2-9]{8}$/.test(code)} onClick={()=>void confirm()}>{busy?'Verifying…':'Confirm Repair Login Access'}</button>
   </div>}
  </>}
  {error&&<p role="alert" className="mt-3 text-xs text-rose-700">{error}</p>}
  {success&&<p role="status" className="mt-3 text-xs text-emerald-800">{success}</p>}
 </section>
}
