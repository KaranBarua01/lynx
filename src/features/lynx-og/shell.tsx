import {createContext,useContext,useEffect,useId,useMemo,useRef,useState,type ReactNode,type CSSProperties} from 'react'
import {Link,useLocation,useNavigate} from 'react-router-dom'
import {ArrowRight,Clock3,Compass,LayoutGrid,LogOut,Search,Star,X,BarChart3,Users,Home,Moon,Sun} from 'lucide-react'
import {OgAppearanceStudio,OgSurface,useOgAppearance} from './appearance'
import {referenceVariables} from './reference-palette'
import {LynxLogo} from '@/components/lynx-logo'
import {isOgPreview,ogStoragePrefix} from './preview-client'
import {StoryNavigator} from '@/features/prototype/story-navigation'
import './workspace-layout.css'
import {isStoryPath,storyChapter,storyDockPrimary} from '@/features/prototype/story-paths'
import {CATEGORIES,employeeDestinations,legacyDestinations,uniqueDestinations,isDestination,workspaceKind,currentDestination,visibleSavedPaths,searchDestinations,type Destination,type Identity,type Category} from './navigation'
import {storyRedirectFor} from '@/features/lynx-otp/story-only'

type Saved={favorites:string[];recent:string[]}
const emptySaved=():Saved=>({favorites:[],recent:[]})
function loadSaved(key:string):Saved{
 try{const p=JSON.parse(localStorage.getItem(key)||'null');return {favorites:Array.isArray(p?.favorites)?p.favorites.filter((x:unknown)=>typeof x==='string').slice(0,20):[],recent:Array.isArray(p?.recent)?p.recent.filter((x:unknown)=>typeof x==='string').slice(0,20):[]}}catch{return emptySaved()}
}
/** 'unknown' means the check itself failed. The tab stays hidden, and the page asks the API again. */
type MarketAccess='checking'|'allowed'|'denied'|'unknown'
type ShellContext={destinations:Destination[];identity?:Identity;marketIntelligence?:MarketAccess}
const Shell=createContext<ShellContext|null>(null)
export const useOgShell=()=>useContext(Shell)
type Group=Category|'Favorites'|'Recently Opened'
function MotionHub({destinations,storageScope,showLauncher=true}:{destinations:Destination[];storageScope:string;showLauncher?:boolean}){
 const location=useLocation(),navigate=useNavigate()
 const {prefs}=useOgAppearance()
 const key=ogStoragePrefix+'-navigation-v1:'+storageScope
 const [saved,setSaved]=useState(()=>loadSaved(key))
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[group,setGroup]=useState<Group>('Core Work')
 const dialog=useRef<HTMLDialogElement>(null),search=useRef<HTMLInputElement>(null),launcher=useRef<HTMLButtonElement>(null)
 const resultRefs=useRef<(HTMLAnchorElement|null)[]>([])
 const titleId=useId()
 const favorites=visibleSavedPaths(saved.favorites,destinations)
 const recent=visibleSavedPaths(saved.recent,destinations)
 const groups:Group[]=['Favorites',...CATEGORIES,'Recently Opened']
 const matches=useMemo(()=>searchDestinations(destinations,query),[destinations,query])
 const inGroup=(d:Destination,g:Group)=>g==='Favorites'?favorites.includes(d.href):g==='Recently Opened'?recent.includes(d.href):d.category===g
 const results=query.trim()?matches:destinations.filter(d=>inGroup(d,group))
 const shown=group==='Recently Opened'&&!query.trim()?recent.map(path=>results.find(d=>d.href===path)).filter((d):d is Destination=>!!d):results
 useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(saved))}catch{/* optional presentation */}},[key,saved])
 useEffect(()=>{
  const current=currentDestination(location.pathname,destinations)
  if(current)setSaved(s=>s.recent[0]===current.href?s:{...s,recent:[current.href,...s.recent.filter(x=>x!==current.href)].slice(0,12)})
 },[location.pathname,destinations])
 useEffect(()=>{
  setOpen(false);setQuery('')
 },[location.pathname,location.search])
 useEffect(()=>{
  if(!open)return
  const el=dialog.current;if(!el)return
  if(!el.open)el.showModal()
  search.current?.focus()
  return ()=>{if(el.open)el.close()}
 },[open])
 useEffect(()=>{
  const keyboard=(e:KeyboardEvent)=>{
   if(e.key==='Escape'&&dialog.current?.open){e.preventDefault();close();return}
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setOpen(v=>!v)}
  }
  document.addEventListener('keydown',keyboard)
  return ()=>document.removeEventListener('keydown',keyboard)
 },[])
 function close(){setOpen(false);if(dialog.current?.open)dialog.current.close();if(launcher.current?.getClientRects().length)launcher.current.focus();else document.querySelector<HTMLButtonElement>('.og-shell-header .search-btn')?.focus()}
 function go(d:Destination){setOpen(false);navigate(d.href)}
 function toggleFavorite(href:string){
  setSaved(s=>({...s,favorites:s.favorites.includes(href)?s.favorites.filter(x=>x!==href):[href,...s.favorites].slice(0,20)}))
 }
 const categoryInfo:Record<Group,{hint:string;description:string;icon:typeof Compass}>={
  Favorites:{hint:'Your shortcuts',description:'Your favorite places, one click away.',icon:Star},
  'Core Work':{hint:'Prospecting and delivery',description:'From research to the SDR handoff.',icon:LayoutGrid},
  Intelligence:{hint:'Research and account fit',description:'Make decisions using evidence and context.',icon:Compass},
  Performance:{hint:'QBOs, calls and racing',description:'Measure the work and celebrate verified outcomes.',icon:BarChart3},
  'Team & Control':{hint:'People and governance',description:'Conversations, roles and auditability.',icon:Users},
  Personal:{hint:'Your workspace',description:'Your verified identity and tools.',icon:Home},
  'Recently Opened':{hint:'Pick up where you left off',description:'Return to your last workspaces.',icon:Clock3}
 }
 const GroupIcon=categoryInfo[group].icon
 const title=group==='Favorites'?'Pinned':group
 return <div className="og-ref-mono og-global-motion" data-motion={prefs.motion} style={referenceVariables(prefs,'mono') as CSSProperties}>
  {showLauncher&&<div className="nav-launch"><button ref={launcher} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}><span className="launch-mark"><Compass size={15}/></span> Navigate LYNX <kbd className="launch-kbd">Ctrl K</kbd></button></div>}
  <dialog ref={dialog} className="launcher hub-dialog" aria-labelledby={titleId} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===dialog.current)close()}}>
   <div className="launcher-head"><div className="hub-title-block"><div className="kicker">LYNX / MOTION HUB</div><h2 id={titleId}>Where to <span className="hub-title-question">next?</span></h2><div className="hub-heading-sub">Your workspaces, one movement away.</div></div><button type="button" className="icon-btn hub-close" aria-label="Close navigation" onClick={close}><X size={18}/></button></div>
   <div className="launcher-search"><Search size={18}/><input ref={search} className="input" type="search" value={query} placeholder="Search any workspace..." aria-label="Search workspace shortcuts" onChange={e=>{setQuery(e.target.value)}} onKeyDown={e=>{if(e.key==='ArrowDown'&&shown.length){e.preventDefault();resultRefs.current[0]?.focus()}if(e.key==='Enter'&&shown.length){e.preventDefault();go(shown[0])}}}/><kbd>Ctrl K</kbd></div>
   <div className="launch-body"><div className="hub-layout">
    <nav className="hub-categories" aria-label="Workspace categories"><div className="hub-rail-overline">WORKSPACE COLLECTIONS</div><div className="hub-rail-list">{groups.map((g,i)=>{const Icon=categoryInfo[g].icon;return <button key={g} type="button" className={'hub-cat'+(!query.trim()&&group===g?' is-active':'')} aria-pressed={!query.trim()&&group===g} onClick={()=>{setGroup(g);setQuery('')}} onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const next=groups[(i+(e.key==='ArrowDown'?1:groups.length-1))%groups.length];setGroup(next);setQuery('');const buttons=e.currentTarget.parentElement?.querySelectorAll('button');buttons?.[(i+(e.key==='ArrowDown'?1:groups.length-1))%groups.length]?.focus()}}}><span className="hub-cat-icon"><Icon size={17}/></span><span className="hub-cat-text"><strong>{g==='Favorites'?'Pinned':g}</strong><small>{categoryInfo[g].hint}</small></span><span className="hub-cat-count">{destinations.filter(d=>inGroup(d,g)).length}</span></button>})}</div><div className="hub-rail-bottom"><span className="hub-rail-pulse"/> Workspace collections</div></nav>
    <section className="hub-work" aria-label={query.trim()?'Search results':group}><div className="hub-work-heading"><div><div className="hub-eyebrow">{query.trim()?'SEARCH RESULTS':'YOUR COLLECTION'}</div><h3>{query.trim()?'Find your workspace':title}</h3><p>{query.trim()?shown.length+' workspace shortcuts':categoryInfo[group].description}</p></div><div className="hub-work-decoration"><GroupIcon size={21}/></div></div>
    {shown.length===0?<div className="hub-empty"><Compass size={28}/><strong>No workspaces here yet</strong><p>{group==='Favorites'&&!query.trim()?'Star a workspace shortcut to pin it here.':'Try another search or category.'}</p></div>:<div className="hub-tiles" key={query.trim()?'search':group}>{shown.map((d,i)=>{const Icon=categoryInfo[d.category].icon;return <div className={'hub-tile'+(isDestination(location.pathname,d)?' is-current':'')} style={{'--tile-index':i} as CSSProperties} key={d.href} onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();e.currentTarget.style.setProperty('--spot-x',(e.clientX-r.left)+'px');e.currentTarget.style.setProperty('--spot-y',(e.clientY-r.top)+'px')}}>
     <Link className="hub-tile-link" ref={el=>{resultRefs.current[i]=el}} to={d.href} onClick={()=>setOpen(false)} onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();resultRefs.current[(i+(e.key==='ArrowDown'?1:shown.length-1))%shown.length]?.focus()}}} aria-current={isDestination(location.pathname,d)?'page':undefined}><span className="hub-tile-icon"><Icon size={19}/></span><span className="hub-tile-copy"><strong>{d.title}</strong><small>{d.description}</small></span><span className="hub-tile-arrow"><ArrowRight size={16}/></span></Link><button type="button" className={'hub-tile-pin'+(favorites.includes(d.href)?' is-pinned':'')} aria-label={(favorites.includes(d.href)?'Remove favorite: ':'Pin: ')+d.title} aria-pressed={favorites.includes(d.href)} onClick={()=>toggleFavorite(d.href)}><Star size={16}/></button>
    </div>})}</div>}
    </section>
   </div></div>
   <footer className="launch-foot"><span>Existing access checks apply to every workspace.</span><span><kbd className="hub-shortcut">Enter</kbd> Open · <kbd className="hub-shortcut">Esc</kbd> Close</span></footer>
  </dialog>
 </div>
}

function OgShell({children,destinations,storageScope,identity,onLogout,onSwitch,marketIntelligence='denied'}:{marketIntelligence?:MarketAccess;children:ReactNode;destinations:Destination[];storageScope:string;identity?:Identity;onLogout?:()=>void;onSwitch?:()=>void}){
 const {pathname}=useLocation()
 const {prefs,update}=useOgAppearance()
 const storyPath=pathname,kind=workspaceKind(storyPath),story=isStoryPath(storyPath)
 const workspaceHome=identity&&!isOgPreview?'/story/workspace':'/MyWorkspace'
 const fluid=story||!!identity&&!['home','selector','chat'].includes(kind)
 const globalNav=story||fluid&&!!identity&&!isOgPreview&&!pathname.toLowerCase().startsWith('/prototype')
 const hubDestinations=useMemo(()=>globalNav?uniqueDestinations([...storyDockPrimary(identity).map(d=>({...d,category:'Core Work' as const,description:'Open your verified Story workspace.'})),...destinations]):destinations,[globalNav,identity,destinations])
 const [profile,setProfile]=useState(false),profileRef=useRef<HTMLDivElement>(null),profileButton=useRef<HTMLButtonElement>(null)
 const current=currentDestination(pathname,destinations)
 useEffect(()=>setProfile(false),[pathname])
 useEffect(()=>{
  if(!profile)return
  const close=(e:PointerEvent)=>{if(e.target instanceof Node&&!profileRef.current?.contains(e.target))setProfile(false)}
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setProfile(false);profileButton.current?.focus()}}
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',key)
  return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key)}
 },[profile])
 return <Shell.Provider value={{destinations,identity,marketIntelligence}}><OgSurface className="og-shell">
  <header className={'og-shell-header og-ref-mono'+(globalNav?' og-story-header':'')} data-motion={prefs.motion} style={referenceVariables(prefs,'mono') as CSSProperties}><div className="top-inner">
   <Link to={identity?workspaceHome:'/Workspaces'} className="brand"><LynxLogo full className="og-header-logo"/></Link>
   <span className="crumb"><span>{story?'Story':'Workspace'}</span><i>/</i><strong>{story?storyChapter(storyPath):current?.title||pathname.split('/').filter(Boolean)[0]||'Home'}</strong></span>
   {globalNav&&<StoryNavigator identity={identity} destinations={destinations} placement="header" marketIntelligence={marketIntelligence==='allowed'}/>}
   <div className="top-right"><button className="search-btn" type="button" aria-label="Search workspaces" onClick={()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true}))}><Search size={16}/><span>Search anything...</span><span className="key">Ctrl K</span></button><button className="icon-btn" type="button" aria-label="Toggle light and deep darkness" onClick={()=>update({darkness:prefs.darkness>=50?0:100})}>{prefs.darkness>=50?<Sun size={17}/>:<Moon size={17}/>}</button><OgAppearanceStudio/>
    <div className="og-profile-wrap" ref={profileRef}><button type="button" ref={profileButton} className="og-profile" aria-expanded={profile} aria-label="Workspace profile" onClick={()=>setProfile(v=>!v)}><span className="og-profile-initial">{identity?identity.name.split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase():'LX'}</span><span><strong>{identity?identity.name:'Legacy workspace'}</strong><small>{identity?(identity.readOnly?'Management viewer':identity.role.toUpperCase()):'Existing access rules'}</small></span></button>
    {profile&&<div className="og-profile-menu"><strong>{identity?.name||'Existing workspace'}</strong><p>{identity?'Verified employee session':'Legacy workspace selection is not authentication.'}</p><Link to={workspaceHome}>My Workspace<ArrowRight size={14}/></Link>{identity&&!isOgPreview&&identity.superAdmin===true&&<Link to="/MyWorkspace">Existing tools<ArrowRight size={14}/></Link>}{story&&destinations.some(d=>d.href==='/AdminControl')&&<Link to="/AdminControl">Administration<ArrowRight size={14}/></Link>}{onSwitch?<button type="button" onClick={()=>{setProfile(false);onSwitch()}}>Switch workspace<ArrowRight size={14}/></button>:(identity&&['pm','apm'].includes(identity.role)&&!identity.admin&&!identity.readOnly)?null:<Link to="/Workspaces">Existing workspace selector<ArrowRight size={14}/></Link>}{onLogout&&<button type="button" onClick={onLogout}>Log out<LogOut size={14}/></button>}</div>}</div>
   </div>
  </div></header>
  <div className="og-shell-content og-workspace" data-og-workspace={kind} data-og-layout={fluid?'fluid':'focused'}>{isOgPreview&&<div className="og-preview-banner" role="status">LYNX OG PREVIEW · Owner only · Business writes disabled</div>}<div className="og-stage2-body">{children}</div></div>
  {story&&<StoryNavigator identity={identity} destinations={destinations} placement="mobile" marketIntelligence={marketIntelligence==='allowed'}/>}
  <MotionHub key={storageScope} destinations={hubDestinations} storageScope={storageScope} showLauncher={!story}/>
 </OgSurface></Shell.Provider>
}
export function OgAuthenticatedShell({person,children,onLogout}:{person:Identity;children:ReactNode;onLogout:()=>void}){
 const [access,setAccess]=useState<{id:string;allowed:boolean}|null>(null)
 const [insights,setInsights]=useState<{id:string;allowed:boolean}|null>(null)
 const {pathname}=useLocation()
 useEffect(()=>{
  let alive=true
  void fetch('/api/lynx-auth/sdrtl/access',{credentials:'same-origin',cache:'no-store'})
   .then(r=>{if(alive)setAccess({id:person.id,allowed:r.ok})}).catch(()=>{if(alive)setAccess({id:person.id,allowed:false})})
  return ()=>{alive=false}
 },[person.id])
 useEffect(()=>{
  let alive=true
  setInsights(null)
  void fetch('/api/chuck-insights/session',{credentials:'same-origin',cache:'no-store'})
   .then(r=>{if(alive)setInsights({id:person.id,allowed:r.ok})}).catch(()=>{if(alive)setInsights({id:person.id,allowed:false})})
  return ()=>{alive=false}
 },[person.id,pathname])
 const [market,setMarket]=useState<{id:string;access:MarketAccess}|null>(null)
 useEffect(()=>{
  if(isOgPreview)return
  let alive=true
  const set=(access:MarketAccess)=>{if(alive)setMarket({id:person.id,access})}
  void fetch('/api/lynx-market-signals/access',{credentials:'same-origin',cache:'no-store'})
   .then(async r=>{const body=await r.json() as {ok?:unknown;allowed?:unknown}|null;set(!r.ok||body?.ok!==true?'unknown':body.allowed===true?'allowed':'denied')}).catch(()=>set('unknown'))
  return ()=>{alive=false}
 },[person.id])
 const allowed=access!==null&&access.id===person.id&&access.allowed
 const insightsAllowed=insights?.id===person.id&&insights.allowed
 // Story-only workspace: non-Super-Admins see Story plus the older pages that stay open.
 const destinations=useMemo(()=>employeeDestinations(person,allowed,insightsAllowed).filter(d=>isOgPreview||!storyRedirectFor(d.href,'',person.superAdmin===true)),[person,allowed,insightsAllowed])
 return <OgShell key={person.id} identity={person} marketIntelligence={isOgPreview?'denied':market?.id===person.id?market.access:'checking'} destinations={destinations} storageScope={'employee:'+person.id} onLogout={onLogout}>{children}</OgShell>
}
export function OgLegacyShell({mode,children,onSwitch}:{mode:'sir'|'sdr'|null;children:ReactNode;onSwitch:()=>void}){
 const outer=useOgShell()
 const destinations=useMemo(()=>legacyDestinations(mode),[mode])
 if(outer)return <>{children}</>
 return <OgShell destinations={destinations} storageScope={'legacy:'+(mode||'sir')} onSwitch={onSwitch}>{children}</OgShell>
}
