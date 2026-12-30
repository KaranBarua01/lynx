import {useEffect,useId,useRef,useState,type ReactNode} from 'react'
import type {LinkProps} from 'react-router-dom'
import {Link as RouterLink,useLocation} from 'react-router-dom'
import {ArrowRight,ArrowUpRight,BookOpen,ClipboardList,Users,Search,ChevronDown,CalendarDays,FolderKanban,Check,Newspaper} from 'lucide-react'
import type {Destination,Identity} from '../lynx-og/navigation'
import {storyDockPrimary,withMarketIntelligence,STORY_MARKET_INTELLIGENCE,canUseStoryCampaigns,isCoeWorkspaceRole,workspaceRegisterLinks,pmWorkspaceRegister,STORY_CHAPTERS,storySpaces,searchStory,isStoryPath,isStoryRolePath,toStoryHref,toRoleStoryHref,type Chapter,type Space} from './story-paths.ts'
import './story-navigation.css'
export function StoryLink(props:LinkProps){
 const {pathname}=useLocation()
 return <RouterLink {...props} to={isStoryPath(pathname)&&typeof props.to==='string'?(isStoryRolePath(pathname)?toRoleStoryHref(props.to):toStoryHref(props.to)):props.to}/>
}
const withPeriod=(path:string,search:string,currentPath='')=>{
 if(isStoryRolePath(currentPath)&&STORY_CHAPTERS.some(ch=>ch.href===path)){
  const q=new URLSearchParams(search);for(const key of [...q.keys()])if(!['role','person','days'].includes(key))q.delete(key)
  return path.replace(/^\/story\//,'/story/roles/')+(q.size?'?'+q.toString():'')
 }
 if(!isStoryPath(path))return path
 const period=new URLSearchParams(search).get('days')
 if(!period||!['7','30','90'].includes(period)||path.includes('?'))return path
 return path+'?days='+period
}
type Props={identity?:Identity;destinations:Destination[]}
/** Role-aware workspace disclosure; authorization still belongs to each destination. */
function WorkspaceMenu({active,identity,placement}:{active:boolean;identity:Identity|undefined;placement:'header'|'mobile'}){
 const {pathname,search,key}=useLocation()
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),menuId=useId()
 const here=['/story/workspace','/story/work'].includes(pathname.toLowerCase().replace(/\/+$/,''))
 const coePath=pathname.toLowerCase().replace(/\/+$/,'')==='/story/work/coe';
 const pm=identity?.role==='pm'&&canUseStoryCampaigns(identity);
 const selected=coePath&&isCoeWorkspaceRole(identity)?'overview':here?(pm?pmWorkspaceRegister(search,true):'overview'):pathname.toLowerCase().replace(/\/+$/,'')==='/story/work/coe-delivery'?'coe':pathname.toLowerCase().replace(/\/+$/,'')==='/story/work/coe-intelligence'?'coe-intelligence':null;
 const links=workspaceRegisterLinks(identity,here&&pm?search:'');
 const close=(focus=false)=>{setOpen(false);if(focus)trigger.current?.focus()}
 useEffect(()=>{setOpen(false)},[key])
 useEffect(()=>{
  if(!open)return
  const pointer=(e:PointerEvent)=>{if(e.target instanceof Node&&!root.current?.contains(e.target))setOpen(false)}
  const keyboard=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setOpen(false);trigger.current?.focus()}}
  document.addEventListener('pointerdown',pointer);document.addEventListener('keydown',keyboard)
  return()=>{document.removeEventListener('pointerdown',pointer);document.removeEventListener('keydown',keyboard)}
 },[open])
 return <div ref={root} className="story-workspace-split" data-active={active?'true':'false'} onBlur={e=>{if(e.relatedTarget instanceof Node&&!e.currentTarget.contains(e.relatedTarget))close()}}>
  <RouterLink to="/story/workspace" state={pm?{pmRegisterNavigation:true}:undefined} title="My Workspace" aria-label="My Workspace" aria-current={active?'page':undefined}><ClipboardList size={21} strokeWidth={1.8} aria-hidden="true"/><span className={placement==='header'?'story-header-label':'story-dock-tooltip'} aria-hidden="true">My Workspace</span></RouterLink>
  <button type="button" className="story-workspace-chevron" ref={trigger} aria-label="Choose workspace register" aria-expanded={open} aria-controls={menuId} onClick={()=>setOpen(v=>!v)}><ChevronDown size={14} aria-hidden="true"/></button>
  {open&&<div className="story-workspace-popover" id={menuId} role="group" aria-label="Workspace registers">{links.map(r=>{const Icon=r.id==='meetings'?CalendarDays:r.id==='overview'?ClipboardList:FolderKanban;return <RouterLink key={r.id} to={r.href} state={pm&&r.id!=='coe'?{pmRegisterNavigation:true}:undefined} onClick={()=>close()} aria-current={selected===r.id?'page':undefined}><Icon size={16} aria-hidden="true"/><span>{r.title}</span>{selected===r.id&&<Check size={14} aria-hidden="true"/>}</RouterLink>})}</div>}
 </div>
}
export function StoryNavigator({identity,placement='mobile',marketIntelligence=false}:Props&{placement?:'header'|'mobile';marketIntelligence?:boolean}){
 const {pathname,search}=useLocation(),path=pathname.replace(/\/+$/,'').toLowerCase()
 const clients=path==='/story/account-intelligence'||path==='/story/clients'||path.startsWith('/story/clients/')||path.startsWith('/story/client/')||path==='/story/targets';
 const management=identity?.role==='tl'&&clients&&(new URLSearchParams(search).get('workspace')==='management'||/^\/story\/clients?\/[1-9]\d*$/.test(path));
 const active=path==='/story'||path==='/story/today'?'/story/':path===STORY_MARKET_INTELLIGENCE.href?STORY_MARKET_INTELLIGENCE.href:management?'/story/clients?workspace=management':clients?'/story/clients':'/story/workspace'
 const split=(placement==='header'&&identity?.role==='pm'&&canUseStoryCampaigns(identity))||isCoeWorkspaceRole(identity)
 return <div className={placement==='header'?'story-header-navigation':'story-floating-launcher story-mobile-navigation'}><nav className="story-direct-dock" aria-label="Story navigation">{withMarketIntelligence(storyDockPrimary(identity),marketIntelligence).map((item,i)=>{if(split&&item.href==='/story/workspace')return <WorkspaceMenu key={item.href} active={active===item.href} identity={identity} placement={placement}/>;const Icon=item.href===STORY_MARKET_INTELLIGENCE.href?Newspaper:i===0?BookOpen:i===1?ClipboardList:Users;return <RouterLink key={item.href} to={item.href} title={item.title} aria-label={item.title} aria-current={active===item.href?'page':undefined}><Icon size={21} strokeWidth={1.8} aria-hidden="true"/><span className={placement==='header'?'story-header-label':'story-dock-tooltip'} aria-hidden="true">{item.title}</span></RouterLink>})}</nav></div>
}
function Group({title,children}:{title:string;children:ReactNode}){return <section className="story-space-group"><h2>{title}</h2>{children}</section>}
function SpaceRow({s,search}:{s:Space;search:string}){return <RouterLink className="story-space-row" to={withPeriod(s.href,search)}><div><strong>{s.title}</strong><small>{s.description}</small></div><span>{s.legacy?'Open LYNX':['/story/work/campaigns','/story/work/coe'].includes(s.href)?'Open Story workspace':'Read-only Story'} <ArrowUpRight size={13}/></span></RouterLink>}
export function StoryTools({identity,destinations,chapter,legacyOnly=false}:Props&{chapter:Chapter;legacyOnly?:boolean}){
 const {search}=useLocation(),spaces=storySpaces(identity,destinations).filter(s=>s.chapter===chapter&&(!legacyOnly||s.legacy))
 if(!spaces.length)return null
 return <div className="story-tools"><Group title={legacyOnly?'Continue in LYNX':'Related spaces'}>{spaces.map(s=><SpaceRow key={s.href} s={s} search={search}/>)}</Group><p>Story evidence is read-only except for explicitly authorized native workspaces. Campaigns and client targets retain their existing server-side permissions.</p></div>
}
export function StorySpaces({identity,destinations}:Props){
 const {search}=useLocation(),[query,setQuery]=useState(''),spaces=storySpaces(identity,destinations)
 const shown=searchStory(spaces,query)
 return <main className="prototype-main p2-main story-spaces"><span className="p2-eyebrow">LYNX STORY / Directory</span><h1>All spaces.</h1><p>Five permanent chapters. Detailed tools are organized by the work they support, not by feature names.</p><label className="story-command-search"><Search size={17}/><input type="search" aria-label="Search Story directory" placeholder="Find a tool or space…" value={query} onChange={e=>setQuery(e.target.value)}/></label>{STORY_CHAPTERS.map(ch=>{const items=shown.filter(s=>s.chapter===ch.title);if(query.trim()&&!items.length)return null;return <Group key={ch.title} title={ch.title}><RouterLink className="story-space-chapter" to={withPeriod(ch.href,search)}>{ch.description}<ArrowRight size={17}/></RouterLink>{items.map(s=><SpaceRow key={s.href} s={s} search={search}/>)}</Group>})}<p>Administrative tools remain in the verified LYNX workspace. Unreleased research and Championship tools are not promoted into Story. <RouterLink to="/MyWorkspace">Existing tools</RouterLink>.</p></main>
}
