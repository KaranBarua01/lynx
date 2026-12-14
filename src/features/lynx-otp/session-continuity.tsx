import {createContext,useContext,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {LockKeyhole} from 'lucide-react'

type Continuity={revision:number;verifySession:()=>void}
const SessionContinuity=createContext<Continuity|null>(null)
export const SessionContinuityProvider=SessionContinuity.Provider
export function useSessionContinuity(){return useContext(SessionContinuity)}
export function useSessionRevision(){return useSessionContinuity()?.revision??0}
export function VerifySessionButton({children='Verify session',disabled=false,className=''}:{children?:ReactNode;disabled?:boolean;className?:string}){
 const continuity=useSessionContinuity()
 if(!continuity)return null
 return <button type="button" disabled={disabled} onClick={continuity.verifySession} className={className||'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-40'}><LockKeyhole size={14}/>{children}</button>
}

async function otpRequest(path:'start'|'verify',input:Record<string,unknown>){
 const res=await fetch('/api/lynx-auth/'+path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,reauthenticate:true})})
 const body=await res.json().catch(()=>({ok:false})) as {ok?:boolean;challengeId?:string;error?:string}
 if(!res.ok||!body.ok)throw Error(res.status===429?'Too many requests. Wait before trying again.':res.status===401?(path==='verify'?'Invalid or expired code, or your verified session changed.':'Your verified session is no longer available.'):body.error||'Verification is temporarily unavailable. Your draft has not been changed.')
 return body
}
/** The dialog never changes employee identity, navigates, logs out or repeats a write. */
export function SessionVerificationDialog({employee,onClose,onVerified}:{employee:{id:string;name:string};onClose:()=>void;onVerified:()=>Promise<void>}){
 const dialog=useRef<HTMLDialogElement>(null),codeInput=useRef<HTMLInputElement>(null)
 const [challenge,setChallenge]=useState<string|null>(null),[code,setCode]=useState('')
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[verified,setVerified]=useState(false)
 useEffect(()=>{
  const el=dialog.current
  if(el&&!el.open)el.showModal()
  return()=>{if(el?.open)el.close()}
 },[])
 useEffect(()=>{if(challenge)codeInput.current?.focus()},[challenge])
 async function send(){
  if(busy)return
  setBusy(true);setError('')
  try{
   const response=await otpRequest('start',{employeeId:employee.id})
   if(typeof response.challengeId!=='string')throw Error('Verification unavailable')
   setChallenge(response.challengeId);setCode('')
  }catch(e){setError(e instanceof Error?e.message:'Unable to request a code')}
  finally{setBusy(false)}
 }
 async function verify(e:FormEvent){
  e.preventDefault()
  if(busy||!challenge||!/^[0-9]{8}$/.test(code))return
  setBusy(true);setError('')
  try{
   await otpRequest('verify',{challengeId:challenge,code})
   setVerified(true);setCode('')
   await onVerified()
  }catch(e){setError(e instanceof Error?e.message:'Unable to verify session')}
  finally{setBusy(false)}
 }
 async function finish(){
  if(busy)return
  setBusy(true);setError('')
  try{await onVerified()}catch(e){setError(e instanceof Error?e.message:'Could not confirm the verified session. Please retry.')}
  finally{setBusy(false)}
 }
 return <dialog ref={dialog} aria-labelledby="lynx-session-verification-title" onCancel={e=>{e.preventDefault();if(!busy)onClose()}} className="og-performance-card w-[min(92vw,420px)] rounded-2xl border p-6 shadow-2xl backdrop:bg-black/50" style={{background:'var(--og-paper)',color:'var(--og-text)',borderColor:'var(--og-line)',margin:'auto'}}>
  <div className="mb-3 flex items-center gap-2"><LockKeyhole size={18}/><h2 id="lynx-session-verification-title" className="text-lg font-semibold">Verify your session</h2></div>
  <p className="text-sm leading-6">Confirm your identity as <strong>{employee.name}</strong> with a new CHUCK OTP. Your page and unsaved edits stay here. Protected changes still require the existing permissions, signed preview and audit.</p>
  {error&&<p role="alert" className="mt-3 text-xs font-semibold" style={{color:'var(--og-danger-text,#b91c1c)'}}>{error}</p>}
  {verified?<button type="button" disabled={busy} onClick={()=>void finish()} className="mt-4 rounded-xl border px-4 py-2 text-sm font-semibold">Retry session check</button>:challenge?<form onSubmit={e=>void verify(e)} className="mt-4 space-y-3">
   <p className="text-xs">Enter the eight-digit code delivered in your CHUCK direct message. Codes expire after five minutes; rate limits still apply.</p>
   <label className="block text-sm font-medium">Verification code<input ref={codeInput} autoComplete="one-time-code" inputMode="numeric" maxLength={8} value={code} disabled={busy} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,'').slice(0,8))} className="mt-2 block w-full rounded-xl border bg-transparent px-4 py-3 font-mono text-lg tracking-widest" aria-label="Session verification code"/></label>
   <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy||code.length!==8} className="rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-40">{busy?'Verifying…':'Verify and continue'}</button><button type="button" disabled={busy} onClick={()=>void send()} className="rounded-xl border px-3 py-2 text-xs">Request another code</button></div>
  </form>:<button type="button" disabled={busy} onClick={()=>void send()} className="mt-4 rounded-xl border px-4 py-2 text-sm font-semibold">{busy?'Requesting…':'Send verification code'}</button>}
  <button type="button" disabled={busy} onClick={onClose} className="mt-4 block text-xs underline">{verified?'Close':'Cancel'}</button>
 </dialog>
}
