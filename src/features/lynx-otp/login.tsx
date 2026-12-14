import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {Navigate,useLocation,useNavigate} from 'react-router-dom'
import {OgLoginStatus,OgLoginView} from '@/features/lynx-og/magnetic-login'
import {OgAuthenticatedShell} from '@/features/lynx-og/shell'
import {canViewCoeIntelligence} from '@/features/lynx-og/navigation'
import {isOgPreview} from '@/features/lynx-og/preview-client'
import {SessionContinuityProvider,SessionVerificationDialog} from './session-continuity'

type Person={id:string;name:string;previewAllowed?:boolean}
type Self={id:string;name:string;role:'sdr'|'atl'|'tl'|'coe'|'coe_atl'|'coe_tl'|'apm'|'pm'|'management';admin:boolean;readOnly:boolean;superAdmin:boolean}
type Mode='idle'|'loading'|'error'|'ready'
async function json(res:Response):Promise<Record<string,unknown>>{
 try{
  const data:unknown=await res.json()
  return data&&typeof data==='object'&&!Array.isArray(data)?data as Record<string,unknown>:{}
 }catch{return {}}
}

/** Real session gate; employee selection is never treated as authorization. */
export function SlackOtpGate({children,allowedRoles,allowSuperAdmin=false,requireCoeIntelligence=false}:{children:ReactNode;allowedRoles?:readonly Self['role'][];allowSuperAdmin?:boolean;requireCoeIntelligence?:boolean}){
 const navigate=useNavigate(),location=useLocation()
 const [self,setSelf]=useState<Self|null>(null)
 const workspaceHome=isOgPreview?'/MyWorkspace':'/story/workspace'
 const [mode,setMode]=useState<Mode>('loading')
 const [people,setPeople]=useState<Person[]>([])
 const [selected,setSelected]=useState('')
 const [search,setSearch]=useState('')
 const [challenge,setChallenge]=useState<string|null>(null)
 const [code,setCode]=useState('')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const lastActivity=useRef(0),generation=useRef(0),pending=useRef<Promise<void>|null>(null),identity=useRef<Self|null>(null),verifying=useRef(false)
 const [revision,setRevision]=useState(0),[verificationOpen,setVerificationOpen]=useState(false),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0)
 const remember=useCallback((who:Self|null)=>{
  const before=identity.current
  if(JSON.stringify(before)!==JSON.stringify(who)){
   identity.current=who;setSelf(who)
   if(before&&who)setRevision(n=>n+1)
  }
  if(!who||before&&who.id!==before.id){verifying.current=false;setVerificationOpen(false)}
 },[])
 const check=useCallback(async()=>{
  const r=await fetch('/api/lynx-auth/session',{credentials:'same-origin',cache:'no-store'})
  if(r.status===401)return null
  if(!r.ok)throw Error('Session service temporarily unavailable')
  const data=await json(r),u=data.user
  if(!u||typeof u!=='object'||Array.isArray(u))throw Error('Invalid session response')
  const user=u as Record<string,unknown>
  if(typeof user.id!=='string'||typeof user.name!=='string'||
    !['sdr','atl','tl','coe','coe_atl','coe_tl','apm','pm','management'].includes(String(user.role)))throw Error('Invalid verified identity')
  return {id:user.id,name:user.name,role:user.role,admin:user.admin===true,readOnly:user.readOnly===true,superAdmin:user.superAdmin===true} as Self
 },[])
 useEffect(()=>{
  let active=true
  void (async()=>{
   try{
    const who=await check()
    if(!active)return
    if(who){remember(who);setMode('ready');return}
    const r=await fetch('/api/lynx-auth/directory',{cache:'no-store'})
    const data=await json(r)
    if(!r.ok||!Array.isArray(data.people))throw Error('Directory unavailable')
    const names=data.people.filter((p):p is Person=>
     !!p&&typeof p==='object'&&typeof p.id==='string'&&typeof p.name==='string')
    if(active){setPeople(names);setSelected('');setMode('ready')}
   }catch{if(active){setMode('error');setError('Secure login is temporarily unavailable.')}}
  })()
  return ()=>{active=false}
 },[check,remember,retry])
 useEffect(()=>{
  if(mode!=='ready'||self||people.length)return
  let active=true
  void fetch('/api/lynx-auth/directory',{cache:'no-store'})
   .then(async r=>{
    const data=await json(r)
    if(active&&r.ok&&Array.isArray(data.people)){
     const names=data.people.filter((p):p is Person=>!!p&&
      typeof p==='object'&&typeof p.id==='string'&&typeof p.name==='string')
     setPeople(names);setSelected('')
    }
   }).catch(()=>{})
  return ()=>{active=false}
 },[mode,self,people.length])
 const revalidate=useCallback(async(force=false)=>{
  if(!identity.current||verifying.current||pending.current)return
  const now=Date.now()
  if(!force&&now-lastActivity.current<60_000)return
  lastActivity.current=now
  const stamp=generation.current
  const work=(async()=>{
   try{
    let who=await check()
    if(stamp!==generation.current)return
    // A request started before cookie rotation in another tab may return 401.
    // Confirm with the current browser cookie before dismissing the workspace.
    if(!who)who=await check()
    if(stamp!==generation.current)return
    remember(who);setNotice('')
   }catch{
    if(stamp===generation.current&&identity.current){
     setNotice('Connection interrupted. Your page and draft are retained; protected requests still require a valid session.')
     lastActivity.current=0
    }
   }
  })()
  pending.current=work
  try{await work}finally{if(pending.current===work)pending.current=null}
 },[check,remember])
 const openVerification=useCallback(()=>{
  if(!identity.current||verifying.current)return
  verifying.current=true;generation.current++
  // Drain this gate's outstanding check before requesting a new OTP.
  const stamp=generation.current
  void Promise.resolve(pending.current).then(()=>{if(stamp===generation.current&&identity.current)setVerificationOpen(true)})
 },[])
 const closeVerification=useCallback(()=>{
  generation.current++;verifying.current=false;setVerificationOpen(false)
  lastActivity.current=0
 },[])
 const completeVerification=useCallback(async()=>{
  const who=await check()
  if(!who||who.id!==identity.current?.id)throw Error('Could not confirm the renewed session. Retry the session check.')
  remember(who);setRevision(n=>n+1);setNotice('');lastActivity.current=Date.now();closeVerification()
 },[check,remember,closeVerification])
 useEffect(()=>{
  if(!self)return
  // Recheck only on genuine interaction or foregrounding, not a keepalive timer.
  // The server enforces idle/absolute expiry and revocation on every protected call.
  const event=()=>void revalidate()
  const visible=()=>{if(document.visibilityState==='visible')void revalidate(true)}
  document.addEventListener('pointerdown',event)
  document.addEventListener('keydown',event)
  document.addEventListener('visibilitychange',visible)
  window.addEventListener('focus',visible)
  window.addEventListener('online',visible)
  return ()=>{
   generation.current++
   document.removeEventListener('pointerdown',event)
   document.removeEventListener('keydown',event)
   document.removeEventListener('visibilitychange',visible)
   window.removeEventListener('focus',visible)
   window.removeEventListener('online',visible)
  }
 },[self?.id,revalidate])
 async function start(e:FormEvent){
  e.preventDefault()
  if(busy||!selected||people.find(p=>p.id===selected)?.previewAllowed===false)return
  setBusy(true);setError('')
  try{
   const r=await fetch('/api/lynx-auth/start',{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({employeeId:selected})
   })
   const data=await json(r)
   if(r.status===429){setError('Too many requests. Please try again later.');return}
   if(!r.ok||typeof data.challengeId!=='string')throw Error('Delivery unavailable')
   setChallenge(data.challengeId);setCode('')
  }catch{setError('Unable to request a code at this time.')}
  finally{setBusy(false)}
 }
 async function verify(e:FormEvent){
  e.preventDefault()
  if(busy||!challenge||!/^[0-9]{8}$/.test(code))return
  setBusy(true);setError('')
  try{
   const r=await fetch('/api/lynx-auth/verify',{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({challengeId:challenge,code})
   })
   if(!r.ok){setError(r.status===429?'Too many attempts. Please try again later.':
    'Invalid or expired code. Please check your CHUCK DM.');return}
   const who=await check()
   if(!who){setError('The browser could not retain your secure session.');return}
   remember(who);setChallenge(null);setCode('')
  }catch{setError('Unable to verify the code.')}
  finally{setBusy(false)}
 }
 async function logout(){
  generation.current++;verifying.current=true;setVerificationOpen(false)
  try{
   await fetch('/api/lynx-auth/logout',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:'{}',credentials:'same-origin'
   })
  }finally{
   generation.current++;remember(null);setChallenge(null);setCode('')
   navigate('/',{replace:true})
  }
 }
 if(mode==='loading')return <OgLoginStatus message="Checking your LYNX session…"/>
 if(mode==='error')return <><OgLoginStatus message={error} error/><button type="button" className="fixed bottom-8 left-1/2 z-50 -translate-x-1/2 rounded-xl border bg-white px-5 py-3 text-sm font-semibold text-slate-800" onClick={()=>{setMode('loading');setError('');setRetry(n=>n+1)}}>Retry secure connection</button></>
 if(self&&requireCoeIntelligence&&!canViewCoeIntelligence(self))return <main className="grid min-h-dvh place-items-center bg-slate-50 px-5 text-center text-sm text-slate-700"><section><h1 className="text-lg font-semibold">COE Intelligence access restricted</h1><p className="mt-2">Active, verified COE team membership or an Admin grant is required.</p><button type="button" className="mt-4 text-indigo-700 underline" onClick={()=>navigate(workspaceHome)}>Back to my workspace</button></section></main>
 if(self && allowedRoles && !allowedRoles.includes(self.role) && !(allowSuperAdmin&&self.superAdmin))return <main className="grid min-h-dvh place-items-center bg-slate-50 px-5 text-center text-sm text-slate-700"><section><h1 className="text-lg font-semibold">Operations Hub access restricted</h1><p className="mt-2">Your verified role does not have access to this workspace.</p><button type="button" className="mt-4 text-indigo-700 underline" onClick={()=>navigate(workspaceHome)}>Back to my workspace</button></section></main>
 // Verified default entry only. Direct links retain the original gated destination.
 if(self&&['/','/login'].includes(location.pathname.toLowerCase().replace(/\/+$/,'')||'/'))return <Navigate to={workspaceHome} replace/>
 if(self)return <SessionContinuityProvider value={{revision,verifySession:openVerification}}><OgAuthenticatedShell person={self} onLogout={()=>void logout()}>{notice&&<div role="status" className="mx-4 my-2 flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-xs"><span>{notice}</span><button type="button" className="underline" onClick={()=>void revalidate(true)}>Retry connection</button></div>}{children}{verificationOpen&&<SessionVerificationDialog employee={self} onClose={closeVerification} onVerified={completeVerification}/>}</OgAuthenticatedShell></SessionContinuityProvider>
 return <OgLoginView people={people} selected={selected} search={search} challenge={challenge} code={code} busy={busy} error={error}
  onSearch={value=>{setSearch(value);setSelected('')}}
  onSelect={id=>{if(people.some(p=>p.id===id))setSelected(id)}}
  onCode={setCode} onStart={e=>void start(e)} onVerify={e=>void verify(e)}
  onChangeIdentity={()=>{setSelected('');setError('')}} onBack={()=>{setChallenge(null);setCode('');setError('')}}/>
}
