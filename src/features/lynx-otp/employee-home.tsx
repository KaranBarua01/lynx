import {useEffect,useState,type CSSProperties} from 'react'
import {Link} from 'react-router-dom'
import {ArrowRight,BriefcaseBusiness,CheckCircle2,LockKeyhole,UsersRound,Clock3,Compass,LayoutGrid,BarChart3,Trophy} from 'lucide-react'
import {useOgAppearance} from '@/features/lynx-og/appearance'
import {referenceVariables} from '@/features/lynx-og/reference-palette'
import {HOME,employeeDestinations,visibleSavedPaths,type Destination} from '@/features/lynx-og/navigation'
import {isOgPreview,ogStoragePrefix} from '@/features/lynx-og/preview-client'

type Employee = {
 id:string
 name:string
 role:string
 admin:boolean
 readOnly:boolean
 superAdmin?:boolean
}

const roleLabels:Record<string,string>={
 sdr:'Sales Development Representative',atl:'SDR Assistant Team Lead',
 tl:'SDR Team Lead',coe:'Center of Excellence',
 coe_atl:'COE Assistant Team Lead',coe_tl:'COE Team Lead',
 apm:'Account Project Management',pm:'Project Manager',
 management:'Management Viewer'
}

/** Safe post-OTP landing. Authentication DOES NOT assign business permissions. */
export function EmployeeHomePage(){
 const {prefs}=useOgAppearance()
 const [person,setPerson]=useState<Employee|null>(null)
 const [state,setState]=useState<'loading'|'ready'|'error'>('loading')
 const [sdrtlAccess,setSdrtlAccess]=useState(false)
 const [insightsAccess,setInsightsAccess]=useState(false)
 useEffect(()=>{
  let alive=true
  void fetch('/api/lynx-auth/sdrtl/access',{credentials:'same-origin',cache:'no-store'})
   .then(r=>{if(alive)setSdrtlAccess(r.ok)})
   .catch(()=>{if(alive)setSdrtlAccess(false)})
  void fetch('/api/chuck-insights/session',{credentials:'same-origin',cache:'no-store'}).then(r=>{if(alive)setInsightsAccess(r.ok)}).catch(()=>{if(alive)setInsightsAccess(false)})
  void fetch('/api/lynx-auth/session',{credentials:'same-origin',cache:'no-store'})
   .then(async r=>{
    if(!r.ok)throw Error('Session expired')
    const data:unknown=await r.json()
    const u=(data&&typeof data==='object'&&!Array.isArray(data))?
     (data as {user?:unknown}).user:null
    if(!u||typeof u!=='object'||Array.isArray(u))throw Error('Invalid session')
    const user=u as Record<string,unknown>
    if(typeof user.name!=='string'||typeof user.role!=='string'||
      typeof user.id!=='string')throw Error('Missing identity')
    if(alive){
     setPerson({id:user.id,name:user.name,role:user.role,
      admin:user.admin===true,readOnly:user.readOnly===true,
      superAdmin:user.superAdmin===true})
     setState('ready')
    }
   }).catch(()=>{if(alive)setState('error')})
  return ()=>{alive=false}
 },[])
 if(state==='loading')return <main className="og-home og-home-lede">Loading your verified workspace…</main>
 if(state==='error'||!person)return <main className="og-home og-home-lede">Session could not be verified. <Link to="/Login" className="ml-2 font-semibold underline">Sign in again</Link></main>
 const label=roleLabels[person.role]||'Employee'
 const scope=person.superAdmin?'Super Admin':person.readOnly?'Management viewer':person.admin?'Administrator':'Employee'
 const links=employeeDestinations(person,sdrtlAccess,insightsAccess).filter(x=>x.href!==HOME.href)
 const work=links.filter(x=>x.category!=='Personal')
 const date=new Intl.DateTimeFormat('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date())
 const focus=person.readOnly||person.role==='management'?'Operational intelligence':person.role==='sdr'?'Prospects and outcomes':['atl','tl'].includes(person.role)?'Teams and priorities':['coe','coe_atl','coe_tl'].includes(person.role)?'Research and delivery':'Your verified workspace'
 const caption=person.readOnly?'Review the reporting available to your verified management identity.':person.role==='sdr'?'Find qualified prospects, understand results, and stay close to your goals.':['atl','tl'].includes(person.role)?'See team outcomes, outstanding handoffs and the decisions that require attention.':['coe','coe_atl','coe_tl'].includes(person.role)?'Review research, prepare lists, and move completed work toward SDR execution.':'Open the tools and reporting available to your verified identity.'
 let saved:{recent?:unknown;favorites?:unknown}={}
 try{saved=JSON.parse(localStorage.getItem(ogStoragePrefix+'-navigation-v1:employee:'+person.id)||'{}')||{}}catch{/* optional presentation */}
 const recent=visibleSavedPaths(saved.recent,work),pinned=visibleSavedPaths(saved.favorites,work)
 const preferred=[...new Set([...recent,...pinned])].map(path=>work.find(d=>d.href===path)).filter((d):d is Destination=>!!d)
 const actions=[...preferred,...work.filter(d=>!preferred.some(p=>p.href===d.href))].slice(0,4)
 const openHub=()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true}))
 const choices=[{title:'Core Work',copy:'Research, prospecting and delivery.',icon:LayoutGrid},{title:'Intelligence',copy:'Evidence and account context.',icon:Compass},{title:'Performance',copy:'Outcomes and verified reporting.',icon:BarChart3},{title:'Team & Control',copy:'People, roles and governance.',icon:UsersRound}].map(x=>({...x,links:work.filter(d=>d.category===x.title)})).filter(x=>x.links.length)
 const championship=work.find(d=>d.href==='/Championship')
 return <div className="og-ref-mono og-command-center" data-motion={prefs.motion} style={referenceVariables(prefs,'mono') as CSSProperties}><main className="shell">
  <div className="fade-up">
   <div className="home-intro"><div className="spaced wrap"><div className="home-label"><Clock3 size={15}/> {date} <span aria-hidden="true">/</span> {label}</div><span className="chip accent-chip"><CheckCircle2 size={13}/> Verified employee</span></div>
    <h1 className="home-title">Make space for<br/><em>what matters.</em></h1><p className="home-lede">{caption} LYNX brings your work, intelligence and team competition into one quiet, capable workspace.</p>
    <div className="hero-actions">{!isOgPreview&&<Link className="btn" to="/story/workspace">My Workspace <ArrowRight size={16}/></Link>}{actions[0]?<Link className="btn primary" to={actions[0].href}>Continue work <ArrowRight size={16}/></Link>:<Link className="btn primary" to="/Workspaces">Open workspace selector <ArrowRight size={16}/></Link>}<button className="btn" type="button" onClick={openHub}><LayoutGrid size={16}/> Explore workspaces</button></div>
   </div>
   <div className="focus-line"><span className="kicker">{focus}</span><span className="line"/><span className="date-text">YOUR DAILY OVERVIEW</span></div>
   <section className="card"><div className="metric-strip">
    <div className="metric"><div className="label">Workspace shortcuts</div><div className="value number">{String(work.length).padStart(2,'0')}</div><div className="foot">Access checked on entry</div></div>
    <div className="metric"><div className="label">Recently opened</div><div className="value number">{String(recent.length).padStart(2,'0')}</div><div className="foot">This browser only</div></div>
    <div className="metric"><div className="label">Verified access scope</div><div className="value og-scope-value">{scope}</div><div className="foot">Server-enforced privileges</div></div>
   </div></section>
   <div className="section grid2"><section className="card padded"><div className="section-head"><div><h2>Needs your attention</h2><p>Open your workspaces and pick up where you left off.</p></div><button className="btn quiet tiny-btn" type="button" onClick={openHub}>See all <ArrowRight size={13}/></button></div>
    <div className="rowlist">{actions.length?actions.map((d,i)=><div className="task-row" key={d.href}><span className="task-num">{String(i+1).padStart(2,'0')}</span><div className="task-main"><strong>{d.title}</strong><small>{d.description}</small></div><div className="task-side"><Link className="btn tiny-btn" to={d.href}>Open <ArrowRight size={13}/></Link></div></div>):<div className="empty"><UsersRound size={22}/><strong>Your workspace is being prepared</strong><p>Use the existing workspace selector for tools with separate access checks.</p></div>}</div>
   </section><div className="stack">{championship&&<section className="card score-preview"><div className="spaced"><span className="kicker">CHUCK CHAMPIONSHIP</span><Trophy size={19}/></div><h2 className="og-score-heading">The race is on.</h2><p className="small text-muted">Two standings. One monthly season. Every verified achievement counts.</p><div className="spaced mt24"><span className="chip">Verified release required</span><Link className="btn primary tiny-btn" to={championship.href}>View Championship <ArrowRight size={13}/></Link></div></section>}
    <section className="card padded soft"><div className="section-head"><div><h2>Your identity</h2><p>Verified through CHUCK.</p></div><CheckCircle2 size={17}/></div><div className="rowitem"><span className="rowicon"><BriefcaseBusiness size={18}/></span><div className="row-main"><strong>{person.name}</strong><small>{label}</small></div></div><div className="rowitem"><span className="rowicon"><LockKeyhole size={18}/></span><div className="row-main"><strong>{scope}</strong><small>Access is verified on each workspace.</small></div></div></section>
   </div></div>
   <div className="section"><div className="section-head"><div><h2>Your workspaces</h2><p>Only the essentials are visible. Everything else lives behind Navigate.</p></div></div><div className="grid3">{choices.map(c=><Link className="selectable-card og-collection-card" key={c.title} to={c.links[0].href}><span className="ring-icon"><c.icon size={20}/></span><strong className="mt16">{c.title}</strong><small>{c.copy}</small><span className="og-collection-foot">{c.links.length} shortcuts <ArrowRight size={15}/></span></Link>)}</div></div>
  </div>
 </main></div>
}
