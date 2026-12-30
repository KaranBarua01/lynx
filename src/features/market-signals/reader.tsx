import {useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent,type MouseEvent,type ReactNode,type RefObject} from 'react'
import {Link,useLocation,useNavigationType,useSearchParams} from 'react-router-dom'
import {ArrowLeft,ArrowRight,ArrowUpRight,ChevronDown,Clock3,CornerUpLeft,FlaskConical,Info,ListFilter,Search,TriangleAlert,X} from 'lucide-react'
import {DateControl} from './date-control'
import {SIGNAL_TYPES,articleSignals,articleSources,countType,dayFromParam,dayToId,deadlineNotice,distinctSources,filterEdition,formatDay,indiaToday,industriesOf,isTest,latestNormal,markWords,neighbours,olderAnnouncements,searchWords,unconfirmedDeadlines,checkEdition,validMeta,visibleEditions,type Article,type Edition,type EditionMeta,type FeedPolicy,type Filters,type Hit,type Signal,type Source} from './edition.ts'
import './reader.css'

/** Where editions come from. The reader has no built-in source and no fallback content. */
export type EditionSource={list:(signal:AbortSignal)=>Promise<readonly unknown[]>;read:(id:number,signal:AbortSignal)=>Promise<{meta:unknown;edition:unknown}>}
/** Thrown by a source to say why an edition can't be shown. Any other error counts as a temporary failure. */
export class EditionProblem extends Error{
 kind:'missing'|'invalid'
 constructor(kind:'missing'|'invalid'){super(kind);this.kind=kind}
}
type Archive={state:'loading'}|{state:'failed'}|{state:'ready';editions:EditionMeta[]}
type Content={state:'loading';id:number|null}|{state:'failed';id:number}|{state:'invalid';id:number}|{state:'missing';id:number}|{state:'ready';id:number;edition:Edition}

const plural=(n:number,one:string,many=one+'s')=>n+' '+(n===1?one:many)
const link=(day:string)=>'?date='+dayToId(day)

export function MarketSignalsReader({source,policy}:{source:EditionSource;policy:FeedPolicy}){
 const [params,setParams]=useSearchParams(),rawDate=params.get('date'),today=indiaToday()
 const [archive,setArchive]=useState<Archive>({state:'loading'}),[content,setContent]=useState<Content>({state:'loading',id:null}),[attempt,setAttempt]=useState(0)
 useEffect(()=>{
  const ctrl=new AbortController();setArchive({state:'loading'})
  source.list(ctrl.signal).then(rows=>{if(!ctrl.signal.aborted)setArchive({state:'ready',editions:visibleEditions(rows,policy)})})
   .catch(()=>{if(!ctrl.signal.aborted)setArchive({state:'failed'})})
  return ()=>ctrl.abort()
 },[source,policy,attempt])

 const editions=useMemo(()=>archive.state==='ready'?archive.editions:[],[archive])
 const latest=latestNormal(editions,policy),day=rawDate===null?null:dayFromParam(rawDate)
 const meta=day?editions.find(m=>m.edition_date===day)??null:null
 const near=day?neighbours(editions,day):{previous:null,next:null}
 const latestDay=latest?.edition_date
 useEffect(()=>{if(rawDate===null&&latestDay)setParams({date:String(dayToId(latestDay))},{replace:true})},[rawDate,latestDay,setParams])
 useEffect(()=>{
  if(!meta)return
  const ctrl=new AbortController(),id=meta.id;setContent({state:'loading',id})
  source.read(id,ctrl.signal).then(r=>{
   if(ctrl.signal.aborted)return
   // The row read with the edition is the newer one if it was revised after the list loaded.
   const checked=validMeta(r.meta)&&r.meta.id===id&&r.meta.run_type===meta.run_type?checkEdition(r.edition,r.meta):null
   setContent(checked?.ok?{state:'ready',id,edition:checked.edition}:{state:'invalid',id})
  }).catch(e=>{if(!ctrl.signal.aborted)setContent({state:e instanceof EditionProblem?e.kind:'failed',id})})
  return ()=>ctrl.abort()
 },[source,meta,attempt])

 const choose=(value:string)=>{setParams({date:String(dayToId(value))});window.scrollTo({top:0})}
 const retry=()=>setAttempt(n=>n+1)
 const leftDrawer=useRef(false),narrow=useNarrow(),ready=meta&&content.state==='ready'&&content.id===meta.id?content.edition:null
 const labels=ready&&meta&&<EditionLabels edition={ready} test={isTest(meta,policy)}/>
 const dates=(inDrawer:boolean)=><DateControl day={day} today={today} editions={editions} policy={policy} previous={near.previous} next={near.next} latest={latest} onChoose={value=>{if(inDrawer&&value===day)return;leftDrawer.current=inDrawer;choose(value)}}/>
 // On a phone with a story to read, the date and filters live in the headline drawer. Other states have no drawer, so they keep the date control.
 const compact=narrow&&!!meta&&(ready?ready.articles.length>0:content.id!==meta.id||content.state==='loading')
 const nearby=<Nearby previous={near.previous} next={near.next} policy={policy}/>
 const noEdition=(day:string)=><State title={'No edition for '+formatDay(day)} action={nearby}>{day>today?'That date hasn’t arrived yet in India.':'Nothing is available for this date. That is different from a quiet day, when an edition says there was little to report.'}</State>
 let body:ReactNode
 if(archive.state==='loading')body=<Loading>Loading the archive…</Loading>
 else if(archive.state==='failed')body=<State kind="problem" title="The archive can’t be reached right now" action={<Retry onClick={retry}/>}>This is a temporary read problem. It doesn’t mean there are no editions.</State>
 else if(!editions.length)body=<State title="No editions have been published yet">The first edition will appear here once it is published.</State>
 else if(rawDate===null)body=latest?<Loading>Opening the latest edition…</Loading>:<State title="No regular edition has been published yet" action={<Nearby previous={editions.at(-1)??null} next={null} policy={policy}/>}>Only test editions are available. Latest never opens one, so choose it here or in the date picker.</State>
 else if(!day)body=<State title="That isn’t a valid date" action={<Nearby previous={editions.at(-1)??null} next={null} policy={policy}/>}>The link should contain a date such as 20261230.</State>
 else if(!meta)body=noEdition(day)
 else if(content.id!==meta.id||content.state==='loading')body=<Loading>Loading the edition…</Loading>
 else if(content.state==='failed')body=<State kind="problem" title={'The edition for '+formatDay(day)+' can’t be loaded right now'} action={<Retry onClick={retry}/>}>The edition exists, but reading it failed. Please try again.</State>
 else if(content.state==='missing')body=noEdition(day)
 else if(content.state==='invalid')body=<State kind="problem" title={'The edition for '+formatDay(day)+' is unavailable'} action={nearby}>Its content didn’t pass our checks, so we aren’t showing it.</State>
 else if(!content.edition.articles.length)body=<State title={'A quiet day: '+formatDay(day)} action={nearby}>This edition was published with no stories. {content.edition.collection_note}</State>
 else body=<EditionView key={content.id} edition={content.edition} day={day} narrow={narrow} leftDrawer={leftDrawer} controls={inDrawer=><>{labels}{dates(inDrawer)}</>}/>

 return <main className="msr-page"><div className="msr-inner">
  <header className="msr-masthead">
   <div className="msr-title"><h1>Daily Manufacturing Signals</h1>{compact&&day?<p>{[formatDay(day,'short'),meta&&isTest(meta,policy)&&'Test edition',ready?.coverage==='partial'&&'Partial coverage'].filter(t=>!!t).map(t=><span key={t as string}>{t}</span>)}</p>:labels}</div>
   {archive.state==='ready'&&editions.length>0&&!compact&&dates(false)}
  </header>
  {body}
 </div></main>
}

/** Small labels that open one shared note about how the edition was made. */
function EditionLabels({edition,test}:{edition:Edition;test:boolean}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),opener=useRef<HTMLButtonElement|null>(null),wasOpen=useRef(false),quiet=useRef(false),id=useId()
 const labels=[test&&{text:'Test edition',test:true},edition.coverage==='partial'&&{text:'Partial coverage',test:false}].filter(l=>!!l)
 if(!labels.length)labels.push({text:'About this edition',test:false})
 return <div className="msr-labels" ref={root} onBlur={e=>{if(!(e.relatedTarget instanceof Node)||!root.current?.contains(e.relatedTarget))setOpen(false)}}
  onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setOpen(false);if(document.activeElement!==opener.current){quiet.current=true;opener.current?.focus();quiet.current=false}}}}>
  {labels.map(l=><button key={l.text} type="button" data-test={l.test} aria-expanded={open} aria-controls={open?id:undefined} aria-describedby={open?id:undefined} onPointerDown={()=>{wasOpen.current=open}}
   onFocus={e=>{opener.current=e.currentTarget;if(!quiet.current)setOpen(true)}} onClick={e=>{e.currentTarget.focus();setOpen(e.detail===0?v=>!v:!wasOpen.current)}}>{l.test?<FlaskConical size={13} aria-hidden="true"/>:<Info size={13} aria-hidden="true"/>}{l.text}</button>)}
  {open&&<div className="msr-about" id={id} role="dialog" aria-label="About this edition" tabIndex={-1}>
   {test&&<p><strong>Why it isn’t in the regular feed</strong>This is a one-off manual test. It opens only when chosen here and never counts as Latest.</p>}
   <p><strong>Reporting window</strong>{edition.lookback_hours?'The last '+edition.lookback_hours+' hours':'Not stated'}{edition.prepared_on&&', prepared on '+formatDay(edition.prepared_on)+' (India date)'}</p>
   <p><strong>Sources</strong>{plural(distinctSources(edition),'source')} across {plural(edition.articles.length,'article')}</p>
   <p><strong>Collection note</strong>{edition.collection_note||'None'}</p>
  </div>}
 </div>
}

function Loading({children}:{children:ReactNode}){return <p className="msr-loading" role="status">{children}</p>}
function Retry({onClick}:{onClick:()=>void}){return <button type="button" className="msr-control" onClick={onClick}>Try again</button>}
export function State({title,children,action,kind='plain'}:{title:string;children:ReactNode;action?:ReactNode;kind?:'plain'|'problem'}){
 return <section className="msr-state" data-kind={kind} role={kind==='problem'?'alert':'status'}><h2>{title}</h2><p>{children}</p>{action&&<div className="msr-state-actions">{action}</div>}</section>
}
function Nearby({previous,next,policy}:{previous:EditionMeta|null;next:EditionMeta|null;policy:FeedPolicy}){
 const name=(m:EditionMeta)=>formatDay(m.edition_date)+(isTest(m,policy)?' (test edition)':'')
 return <>{previous&&<Link to={link(previous.edition_date)}><ArrowLeft size={15} aria-hidden="true"/>{name(previous)}</Link>}
  {next&&<Link to={link(next.edition_date)}>{name(next)}<ArrowRight size={15} aria-hidden="true"/></Link>}</>
}

/** Same breakpoint as the LYNX mobile header. */
const NARROW='(max-width:760px)'
function useNarrow(){
 const [narrow,setNarrow]=useState(()=>window.matchMedia(NARROW).matches)
 useEffect(()=>{const m=window.matchMedia(NARROW),change=()=>setNarrow(m.matches);m.addEventListener('change',change);return()=>m.removeEventListener('change',change)},[])
 return narrow
}
const NO_FILTERS:Filters={type:null,industry:null,query:''}
function resultText(hits:readonly Hit[],query:string){
 const signals=new Set(hits.flatMap(h=>h.signals.map(s=>s.candidate_key))).size
 return plural(hits.length,'article')+(!hits.length?'':signals?' · '+plural(signals,'matching signal'):searchWords(query).length?' · matched in the text':'')
}

function EditionView({edition,day,narrow,leftDrawer,controls}:{edition:Edition;day:string;narrow:boolean;leftDrawer:RefObject<boolean>;controls:(inDrawer:boolean)=>ReactNode}){
 const [params,setParams]=useSearchParams(),{key}=useLocation(),arrival=useNavigationType()
 const wanted=params.get('article'),type=SIGNAL_TYPES.find(t=>t.id===params.get('type'))?.id??null,query=(params.get('q')??'').slice(0,200)
 const industries=useMemo(()=>industriesOf(edition),[edition]),industry=industries.find(i=>i===params.get('industry'))??null
 const filters=useMemo<Filters>(()=>({type,industry,query}),[type,industry,query]),filtering=!!type||!!industry||searchWords(query).length>0
 const hits=useMemo(()=>filterEdition(edition,filters),[edition,filters])
 const index=Math.max(0,hits.findIndex(h=>h.article.id===wanted)),article=hits[index]?.article??null
 const missing=wanted!==null&&!edition.articles.some(a=>a.id===wanted)

 // The box keeps its own text so typing never waits for the URL. Back and forward put the URL's text back.
 const [typed,setTyped]=useState(query),search=useRef<HTMLInputElement>(null)
 useEffect(()=>{if(arrival==='POP')setTyped(query)},[key,arrival,query])
 const address=(id:string|null,f:Filters)=>{
  const q=new URLSearchParams({date:String(dayToId(day))})
  if(id)q.set('article',id);if(f.type)q.set('type',f.type);if(f.industry)q.set('industry',f.industry);if(f.query.trim())q.set('q',f.query)
  return q
 }
 // The URL updates a moment after each choice, so a quick second choice must build on the first rather than on the page.
 const chosen=useRef({filters,id:article?.id??wanted})
 useLayoutEffect(()=>{chosen.current={filters,id:article?.id??wanted}},[filters,article,wanted])
 const change=(patch:Partial<Filters>,replace=false)=>{
  const before=chosen.current,next={...before.filters,...patch},found=filterEdition(edition,next)
  const id=found.some(h=>h.article.id===before.id)?before.id:found[0]?.article.id??before.id
  setTyped(next.query);chosen.current={filters:next,id}
  if(address(id,next).toString()!==address(before.id,before.filters).toString())setParams(address(id,next),{replace})
 }
 // One history entry per search, not one per key.
 const typeQuery=(value:string)=>change({query:value},chosen.current.filters.query.trim()!==''||value.trim()==='')
 const clear=(focus:RefObject<HTMLElement|null>)=>{change(NO_FILTERS);requestAnimationFrame(()=>focus.current?.focus({preventScroll:true}))}

 const heading=useRef<HTMLHeadingElement>(null),story=useRef<HTMLElement>(null),drawer=useRef<HTMLDialogElement>(null),allTypes=useRef<HTMLButtonElement>(null)
 // Chrome's own Escape would empty the search box first and leave the drawer open.
 const closeOnEscape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();drawer.current?.close()}}
 const [open,setOpen]=useState(false),opening=useRef(false),shown=useRef(article?.id)
 // A new date replaces the drawer it was chosen in, so focus moves on to the new edition's story.
 useEffect(()=>{if(leftDrawer.current){leftDrawer.current=false;heading.current?.focus({preventScroll:true})}},[leftDrawer])
 const openStory=(e:MouseEvent)=>{opening.current=!(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)}
 useEffect(()=>{if(shown.current!==article?.id){shown.current=article?.id;window.scrollTo({top:0})}},[article?.id])
 useEffect(()=>{
  if(!opening.current)return
  opening.current=false;drawer.current?.close();setOpen(false)
  if(narrow)story.current?.scrollIntoView({block:'start'})
  heading.current?.focus({preventScroll:true})
 },[key,narrow])
 useEffect(()=>{if(!narrow)setOpen(false);else if(open&&!drawer.current?.open)drawer.current?.showModal()},[open,narrow])

 const active=[type,industry,searchWords(query).length>0].filter(Boolean).length
 const summary=<div className="msr-summary">
  <p><strong>{plural(edition.articles.length,'article')} · {plural(edition.signals.length,'signal')}</strong></p>
  <div className="msr-types" role="group" aria-label="Filter by type">
   <button type="button" ref={allTypes} aria-pressed={!type} onClick={()=>change({type:null})}>All</button>
   {SIGNAL_TYPES.map(t=><button key={t.id} type="button" aria-pressed={type===t.id} onClick={()=>change({type:t.id})}>{t.label} <span>{countType(edition,t.id)}</span></button>)}
  </div>
 </div>
 // Clearing on a phone must not open the keyboard, so focus goes to All instead of the search box.
 const finder=<Finder types={narrow?summary:null} edition={edition} hits={hits} current={article?.id??null} filters={filters} filtering={filtering} industries={industries} typed={typed} search={search} onType={typeQuery} onIndustry={value=>change({industry:value})} onClear={()=>clear(narrow?allTypes:search)} to={id=>'?'+address(id,filters)} onOpen={openStory}/>
 return <>
  {!narrow&&summary}
  {narrow&&<button type="button" className="msr-control msr-drawer-button" data-filtered={filtering} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}><ListFilter size={17} aria-hidden="true"/><span>In this edition</span>
   <small>{filtering?<><strong>{plural(active,'filter')} on</strong> {hits.length} of {plural(edition.articles.length,'article')}</>:plural(edition.articles.length,'article')}</small></button>}
  {narrow&&open&&<dialog ref={drawer} className="msr-drawer" aria-label="Find a story" onKeyDown={closeOnEscape} onClose={()=>setOpen(false)} onClick={e=>{if(e.target===drawer.current)drawer.current.close()}}><div>
   <div className="msr-drawer-head"><strong>Find a story</strong><button type="button" aria-label="Close" onClick={()=>drawer.current?.close()}><X size={19} aria-hidden="true"/></button></div><div className="msr-drawer-edition">{controls(true)}</div>{finder}</div></dialog>}
  <div className="msr-layout">
   {!narrow&&<aside className="msr-index" aria-label="Find a story">{finder}</aside>}
   {article?<Reading key={article.id} edition={edition} article={article} query={query} heading={heading} story={story} notice={missing?'That story isn’t in this edition, so this is the first one that is.':null}>
     <nav className="msr-turn" aria-label="Articles">
      <Turn hit={hits[index-1]} to={id=>'?'+address(id,filters)} onOpen={openStory}/>
      <p>Article {index+1} of {hits.length}</p>
      <Turn forward hit={hits[index+1]} to={id=>'?'+address(id,filters)} onOpen={openStory}/>
     </nav>
    </Reading>
   :<section className="msr-empty" ref={story} role="status"><h2>No stories match these filters</h2><p>Try fewer words, or another type or industry.</p><button type="button" className="msr-control" onClick={()=>{opening.current=true;change(NO_FILTERS)}}>Clear all</button></section>}
  </div>
 </>
}
function Turn({hit,forward=false,to,onOpen}:{hit:Hit|undefined;forward?:boolean;to:(id:string)=>string;onOpen:(e:MouseEvent)=>void}){
 const label=forward?<>Next article<ArrowRight size={15} aria-hidden="true"/></>:<><ArrowLeft size={15} aria-hidden="true"/>Previous article</>
 return hit?<Link to={to(hit.article.id)} data-forward={forward} onClick={onOpen}><span>{label}</span>{forward&&<strong>{hit.article.headline}</strong>}</Link>:<span role="link" aria-disabled="true" data-forward={forward}><span>{label}</span></span>
}

type FinderProps={types:ReactNode;edition:Edition;hits:Hit[];current:string|null;filters:Filters;filtering:boolean;industries:string[];typed:string;search:RefObject<HTMLInputElement|null>
 onType:(value:string)=>void;onIndustry:(value:string|null)=>void;onClear:()=>void;to:(id:string)=>string;onOpen:(e:MouseEvent)=>void}
function Finder({types,edition,hits,current,filters:{query,industry},filtering,industries,typed,search,onType,onIndustry,onClear,to,onOpen}:FinderProps){
 const list=useRef<HTMLOListElement>(null)
 // Moves the list only when the open story's row is out of view, so its position is otherwise kept.
 useLayoutEffect(()=>{
  const box=list.current,row=box?.querySelector<HTMLElement>('[aria-current]')
  if(!box||!row)return
  if(row.offsetTop<box.scrollTop)box.scrollTop=row.offsetTop
  else if(row.offsetTop+row.offsetHeight>box.scrollTop+box.clientHeight)box.scrollTop=row.offsetTop+row.offsetHeight-box.clientHeight
 },[current])
 return <div className="msr-finder">
  <div className="msr-find" data-chosen={!!industry}>
   <label className="msr-search"><Search size={16} aria-hidden="true"/><input ref={search} type="search" value={typed} maxLength={200} placeholder="Search this edition" aria-label="Search this edition" onChange={e=>onType(e.target.value)}/>{typed&&<button type="button" aria-label="Clear search" onClick={()=>{onType('');search.current?.focus()}}><X size={15} aria-hidden="true"/></button>}</label>
   <label className="msr-industry"><span className="msr-quiet">Industry</span><select value={industry??''} onChange={e=>onIndustry(e.target.value||null)}><option value="">All industries</option>{industries.map(i=><option key={i}>{i}</option>)}</select><ChevronDown size={14} aria-hidden="true"/></label>
  </div>
  {types}
  <div className="msr-list-head"><h2 role={filtering?'status':undefined}>{filtering?resultText(hits,query):'In this edition'}</h2>{filtering&&<button type="button" className="msr-clear" onClick={onClear}>Clear all</button>}</div>
  <ol className="msr-list" ref={list}>{hits.map(({article:a,excerpt})=><li key={a.id}><Link to={to(a.id)} aria-current={a.id===current?'true':undefined} onClick={onOpen}>
   <small>{a.section}</small><strong><Marked text={a.headline} query={query}/></strong>{excerpt&&<span><Marked text={excerpt} query={query}/></span>}<ListNote signals={articleSignals(edition,a)}/></Link></li>)}</ol>
  {types&&!hits.length&&<p className="msr-none">No stories match these filters</p>}
 </div>
}
function ListNote({signals}:{signals:Signal[]}){
 const older=olderAnnouncements(signals).length,dates=unconfirmedDeadlines(signals).length
 return older||dates?<em>{[dates&&plural(dates,'date')+' to confirm',older&&(older===1?'Earlier announcement':older+' earlier announcements')].filter(Boolean).join(' · ')}</em>:null
}
function Marked({text,query}:{text:string;query:string}){return <>{markWords(text,query).map((p,i)=>p.hit?<mark key={i}>{p.text}</mark>:p.text)}</>}

type ReadingProps={edition:Edition;article:Article;query:string;heading:RefObject<HTMLHeadingElement|null>;story:RefObject<HTMLElement|null>;notice:string|null;children:ReactNode}
function Reading({edition,article,query,heading,story,notice,children}:ReadingProps){
 const signals=articleSignals(edition,article),{list,cited}=useMemo(()=>articleSources(edition,article),[edition,article]),older=olderAnnouncements(signals),due=deadlineNotice(signals)
 const [active,setActive]=useState<{n:number;paragraph:number}|null>(null),sources=useRef<HTMLOListElement>(null),place=useRef(0)
 const inView=(el:Element)=>{const r=el.getBoundingClientRect();return r.top>=70&&r.bottom<=window.innerHeight-70}
 const show=(n:number,paragraph:number)=>{
  const item=sources.current?.children[n-1]
  if(!(item instanceof HTMLElement))return
  place.current=window.scrollY;setActive({n,paragraph})
  item.focus({preventScroll:true});item.scrollIntoView({block:inView(item)?'nearest':'center'})
 }
 const back=(e:MouseEvent)=>{
  e.preventDefault()
  if(!active)return
  const ref=story.current?.querySelector<HTMLElement>('[data-ref="'+active.paragraph+'-'+active.n+'"]')
  if(ref&&!inView(ref))window.scrollTo({top:place.current})
  ref?.focus({preventScroll:true});setActive(null)
 }
 return <>
  <article className="msr-article" ref={story} aria-labelledby="msr-headline">
   {notice&&<p className="msr-notice" role="status">{notice}</p>}
   <p className="msr-section">{article.section}</p>
   <h2 id="msr-headline" ref={heading} tabIndex={-1}><Marked text={article.headline} query={query}/></h2>
   <p className="msr-deck"><Marked text={article.deck} query={query}/></p>
   {due&&<div className="msr-callout" data-tone="warn" role="note"><TriangleAlert size={18} aria-hidden="true"/><div><strong>{due.title}</strong><p>{due.text}</p><ul>{due.items.map(i=><li key={i.key}>{i.label}{i.reference&&<> <code>{i.reference}</code></>}{i.date&&': '+formatDay(i.date)}</li>)}</ul></div></div>}
   {older.length>0&&<div className="msr-callout" role="note"><Clock3 size={18} aria-hidden="true"/><div><strong>{older.length===1?'Earlier announcement':'Earlier announcements'}</strong><ul>{older.map(s=><li key={s.candidate_key}>{s.subject.company_name}: {s.event_on?'announced '+formatDay(s.event_on):'original date not recorded'}</li>)}</ul></div></div>}
   {article.paragraphs.map((p,i)=>{const cut=p.text.lastIndexOf(' ')+1
    return <p className="msr-paragraph" key={i}><Marked text={p.text.slice(0,cut)} query={query}/><span className="msr-cited"><Marked text={p.text.slice(cut)} query={query}/>{cited[i].map((c,k)=>c?<button key={k} type="button" data-ref={i+'-'+c.n} aria-label={'Source '+c.n+': '+c.evidence.publisher} aria-current={active?.n===c.n&&active.paragraph===i?'true':undefined} onClick={()=>show(c.n,i)}>{c.n}</button>:<em key={k}>Source unavailable</em>)}</span></p>})}
   <section className="msr-watch"><h3>What to watch</h3><p>{article.what_to_watch}</p></section>
   <Details signals={signals} sources={list}/>
  </article>
  <aside className="msr-sources" aria-labelledby="msr-sources-title"><div>
   <h3 id="msr-sources-title">Sources <span>{list.length}</span></h3>
   <ol ref={sources}>{list.map(s=><li key={s.evidence.source_id} tabIndex={-1} data-active={active?.n===s.n}><span className="msr-number" aria-hidden="true">{s.n}</span><div>
    <a href={s.evidence.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{s.name.slice(0,s.name.lastIndexOf(' ')+1)}<span className="msr-link-end">{s.name.slice(s.name.lastIndexOf(' ')+1)}<ArrowUpRight size={14} aria-hidden="true"/></span><span className="msr-quiet">{s.detail?' '+s.detail:''} (opens in a new tab)</span></a>
    {s.detail&&<span aria-hidden="true">{s.detail}</span>}<small>{s.evidence.published_on?'Published '+formatDay(s.evidence.published_on):'Publication date unknown'}</small>
    {active?.n===s.n&&<button type="button" onClick={back}><CornerUpLeft size={14} aria-hidden="true"/>Back to paragraph {active.paragraph+1}</button>}</div></li>)}</ol>
  </div></aside>
  {children}
 </>
}
/** Keeps what a source reported apart from our own reading of it, one linked event at a time. */
function Details({signals,sources}:{signals:Signal[];sources:Source[]}){
 return <details className="msr-details"><summary>Reported facts and supplier ideas</summary>{signals.map(s=>{
  const {reason,possible_needs:needs}=s.assessment
  return <section key={s.candidate_key}><h3>{s.subject.company_name}{s.product&&': '+s.product}{s.external_reference&&<> <code>{s.external_reference}</code></>}</h3>
   <h4>Reported</h4><ul>{s.evidence.map(e=><li key={e.source_id}>{e.fact} <small>Source {sources.find(x=>x.evidence.source_id===e.source_id)?.n}</small></li>)}
    {s.event_on&&<li>Event date: {formatDay(s.event_on)}</li>}{s.deadline.date&&<li>Response date: {formatDay(s.deadline.date)}, not confirmed</li>}</ul>
   {s.unknowns.length>0&&<><h4>Still unknown</h4><ul>{s.unknowns.map(u=><li key={u}>{u}</li>)}</ul></>}
   {(reason||needs.length>0)&&<><h4>Our reading</h4>{reason&&<p>{reason}</p>}{needs.length>0&&<p>Possible supplier needs, not confirmed by the sources: {needs.join(', ')}</p>}</>}
  </section>})}</details>
}
