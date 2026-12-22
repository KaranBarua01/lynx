import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {Navigate,useLocation,useNavigate} from 'react-router-dom'
import {OgLoginStatus,OgLoginView} from '@/features/lynx-og/magnetic-login'
import {OgAuthenticatedShell} from '@/features/lynx-og/shell'
import {canViewCoeIntelligence} from '@/features/lynx-og/navigation'
import {isOgPreview} from '@/features/lynx-og/preview-client'
import {storyRedirectFor} from './story-only.ts'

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
 const lastActivity=useRef(0)
 const check=useCallback(async()=>{
  const r=await fetch('/api/lynx-auth/session',{credentials:'same-origin',cache:'no-store'})
  if(!r.ok)return null
  const data=await json(r),u=data.user
  if(!u||typeof u!=='object'||Array.isArray(u))return null
  const user=u as Record<string,unknown>
  if(typeof user.id!=='string'||typeof user.name!=='string'||
    !['sdr','atl','tl','coe','coe_atl','coe_tl','apm','pm','management'].includes(String(user.role)))return null
  return {id:user.id,name:user.name,role:user.role,admin:user.admin===true,readOnly:user.readOnly===true,superAdmin:user.superAdmin===true} as Self
 },[])
 useEffect(()=>{
  let active=true
  void (async()=>{
   try{
    const who=await check()
    if(!active)return
    if(who){setSelf(who);setMode('ready');return}
    const r=await fetch('/api/lynx-auth/directory',{cache:'no-store'})
    const data=await json(r)
    if(!r.ok||!Array.isArray(data.people))throw Error('Directory unavailable')
    const names=data.people.filter((p):p is Person=>
     !!p&&typeof p==='object'&&typeof p.id==='string'&&typeof p.name==='string')
    if(active){setPeople(names);setSelected('');setMode('ready')}
   }catch{if(active){setMode('error');setError('Secure login is temporarily unavailable.')}}
  })()
  return ()=>{active=false}
 },[check])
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
 useEffect(()=>{
  if(!self)return
  // A session is extended only by meaningful user interactions, never by
  // a background timer that keeps an unattended computer signed in.
  const event=()=>{
   const now=Date.now()
   if(now-lastActivity.current<5*60*1000)return
   lastActivity.current=now
   void fetch('/api/lynx-auth/activity',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:'{}',credentials:'same-origin',cache:'no-store'
   }).then(r=>{if(r.status===401)setSelf(null)}).catch(()=>{})
  }
  const visible=()=>{
   if(document.visibilityState==='visible')
    void check().then(u=>{if(!u)setSelf(null)}).catch(()=>setSelf(null))
  }
  document.addEventListener('pointerdown',event)
  document.addEventListener('keydown',event)
  document.addEventListener('visibilitychange',visible)
  return ()=>{
   document.removeEventListener('pointerdown',event)
   document.removeEventListener('keydown',event)
   document.removeEventListener('visibilitychange',visible)
  }
 },[self,check])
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
   setSelf(who);setChallenge(null);setCode('')
  }catch{setError('Unable to verify the code.')}
  finally{setBusy(false)}
 }
 async function logout(){
  try{
   await fetch('/api/lynx-auth/logout',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:'{}',credentials:'same-origin'
   })
  }finally{
   setSelf(null);setChallenge(null);setCode('')
   navigate('/',{replace:true})
  }
 }
 if(mode==='loading')return <OgLoginStatus message="Checking your LYNX session…"/>
 if(mode==='error')return <OgLoginStatus message={error} error/>
 if(self&&requireCoeIntelligence&&!canViewCoeIntelligence(self))return <main className="grid min-h-dvh place-items-center bg-slate-50 px-5 text-center text-sm text-slate-700"><section><h1 className="text-lg font-semibold">COE Intelligence access restricted</h1><p className="mt-2">Active, verified COE team membership or an Admin grant is required.</p><button type="button" className="mt-4 text-indigo-700 underline" onClick={()=>navigate(workspaceHome)}>Back to my workspace</button></section></main>
 if(self && allowedRoles && !allowedRoles.includes(self.role) && !(allowSuperAdmin&&self.superAdmin))return <main className="grid min-h-dvh place-items-center bg-slate-50 px-5 text-center text-sm text-slate-700"><section><h1 className="text-lg font-semibold">Operations Hub access restricted</h1><p className="mt-2">Your verified role does not have access to this workspace.</p><button type="button" className="mt-4 text-indigo-700 underline" onClick={()=>navigate(workspaceHome)}>Back to my workspace</button></section></main>
 // Story-only workspace: signed-in non-Super-Admins opening an older page go to Story.
 const storyOnly=self&&!isOgPreview?storyRedirectFor(location.pathname,location.search,self.superAdmin===true):null
 if(storyOnly)return <Navigate to={storyOnly} replace/>
 // Verified default entry only.
 if(self&&['/','/login'].includes(location.pathname.toLowerCase().replace(/\/+$/,'')||'/'))return <Navigate to={workspaceHome} replace/>
 if(self)return <OgAuthenticatedShell person={self} onLogout={()=>void logout()}>{children}</OgAuthenticatedShell>
 return <OgLoginView people={people} selected={selected} search={search} challenge={challenge} code={code} busy={busy} error={error}
  onSearch={value=>{setSearch(value);setSelected('')}}
  onSelect={id=>{if(people.some(p=>p.id===id))setSelected(id)}}
  onCode={setCode} onStart={e=>void start(e)} onVerify={e=>void verify(e)}
  onChangeIdentity={()=>{setSelected('');setError('')}} onBack={()=>{setChallenge(null);setCode('');setError('')}}/>
}
