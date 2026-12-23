import {useEffect,useId,useMemo,useRef,useState,type PointerEvent as ReactPointerEvent} from 'react';
import {ArrowLeft,ArrowRight,Minus,Plus,LocateFixed} from 'lucide-react';
import type {ResearchRegister} from '../operations/campaign-client';
import {coeStationPages,coeLayout,coeBranchPath,CARD_W,CARD_H,type CoeTaskCard,type CoeTaskFocus} from './coe-linear-canvas-model';
import './coe-linear-canvas.css';
const fmt=(v:number)=>v.toLocaleString('en-IN');
const short=(d:string)=>new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
const weekday=(d:string)=>new Intl.DateTimeFormat('en-IN',{weekday:'short',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
const full=(d:string)=>new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
const states=[['pending','Pending'],['progress','In progress'],['partial','Partial'],['submitted','Submitted'],['blocked','Blocked']] as const;
const clamp=(n:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,n));
function Card({task,selected,onOpen,viewer}:{task:CoeTaskCard;selected:boolean;onOpen:()=>void;viewer:number}){
 const amount=task.rows!==null?(task.benchmark!==null?fmt(task.rows)+' / '+fmt(task.benchmark)+' rows':fmt(task.rows)+' rows'):fmt(task.workbooks)+' workbook'+(task.workbooks===1?'':'s')+' mapped';
 return <button type="button" className={'cl-task '+task.state+(task.overdue?' overdue':'')+(selected?' selected':'')} aria-pressed={selected} data-task-key={task.key} data-campaign-id={task.campaignId} title={task.clientName+' / '+task.title+' · '+(task.ownerName||'Unassigned')+' · '+task.status} aria-label={'Open '+task.clientName+' '+task.label+' '+(task.date||'Unscheduled')} onClick={onOpen}>
  <span className="cl-task-top"><span>{task.label}</span><span className={'cl-task-status '+(task.overdue?'overdue':task.state)}><i className={'cl-dot '+task.state}/>{task.overdue?'Overdue':task.status}</span></span>
  <strong className="cl-client">{task.clientName}</strong><span className="cl-campaign">{task.title}</span>
  <span className="cl-task-foot"><span>{amount}</span>{task.benchmark&&task.rows!==null?<span className="cl-mini-progress"><i style={{width:clamp(task.rows/task.benchmark*100,0,100)+'%'}}/></span>:null}{task.ownerId!==viewer&&<span className="cl-owner" title={task.ownerName||'Unassigned'}>{task.ownerName||'Unassigned'}</span>}</span>
 </button>
}
/** The optional timeline: the same filtered tasks as the queue, laid out by date. */
export function CoeWorkCanvas({research,cards,matches,searching,selected,onOpen,todayRevision=0}:{research:ResearchRegister;cards:CoeTaskCard[];matches:CoeTaskCard[];/** A search or status filter is on. */searching:boolean;selected:CoeTaskFocus|null;onOpen:(task:CoeTaskCard)=>Promise<boolean>;todayRevision?:number}){
 const [zoom,setZoom]=useState(100),[anchor,setAnchor]=useState(''),[scroll,setScroll]=useState({left:0,width:0,total:0}),[roaming,setRoaming]=useState(false);
 const view=useRef<HTMLDivElement>(null),drag=useRef<{id:number;x:number;y:number;left:number;top:number}|null>(null),lastToday=useRef(todayRevision),didCenter=useRef(false),railId=useId();
 const pages=useMemo(()=>coeStationPages(matches,research.today),[matches,research.today]);
 const todayPage=pages.findIndex(p=>p.some(s=>s.date===research.today));
 const anchorPage=pages.findIndex(p=>p.some(s=>s.key===anchor));
 const firstMatchPage=pages.findIndex(p=>p.some(s=>s.cards.length));
 const pageIndex=Math.max(0,anchorPage>=0?anchorPage:searching&&firstMatchPage>=0?firstMatchPage:todayPage);
 const stations=pages[pageIndex]||pages[0],layout=useMemo(()=>coeLayout(stations),[stations]);
 const active=layout.nodes.find(n=>n.key===anchor)||layout.nodes.find(n=>n.date===research.today)||layout.nodes[0];
 const allStations=pages.flat(),stationIndex=allStations.findIndex(s=>s.key===active.key);
 const updateScroll=()=>{const el=view.current;if(el)setScroll({left:el.scrollLeft,width:el.clientWidth,total:el.scrollWidth})};
 const center=(x:number,y=212)=>{const el=view.current;if(el){el.scrollLeft=x*zoom/100-el.clientWidth/2;el.scrollTop=y*zoom/100-el.clientHeight/2;updateScroll()}};
 useEffect(()=>{const el=view.current;if(!el)return;const observer=new ResizeObserver(updateScroll);observer.observe(el);updateScroll();return()=>observer.disconnect()},[]);
 useEffect(()=>{center(active.x);didCenter.current=true},[active.key,pageIndex,active.x]);
 useEffect(()=>{if(!didCenter.current)return;updateScroll()},[zoom,layout.width]);
 const findStation=(key:string)=>allStations.find(s=>s.cards.some(c=>c.key===key));
 const focusStation=(key:string)=>{setAnchor(key);const n=layout.nodes.find(s=>s.key===key);if(n)center(n.x)};
 const open=(t:CoeTaskCard)=>void onOpen(t).then(ok=>{if(!ok)return;const s=findStation(t.key);if(s)focusStation(s.key)});
 const locate=()=>{if(!selected)return;const s=findStation(selected.key);if(s)focusStation(s.key)};
 useEffect(()=>{if(lastToday.current!==todayRevision){lastToday.current=todayRevision;const s=allStations.find(s=>s.date===research.today);if(s)focusStation(s.key)}},[todayRevision]);
 useEffect(()=>{locate()},[selected?.key]);
 const changeZoom=(next:number,fit=false)=>{const el=view.current;if(!el)return;const x=(el.scrollLeft+el.clientWidth/2)/(zoom/100),y=(el.scrollTop+el.clientHeight/2)/(zoom/100);const z=clamp(Math.round(next),fit?5:Math.min(35,zoom),160);setZoom(z);requestAnimationFrame(()=>{el.scrollLeft=x*z/100-el.clientWidth/2;el.scrollTop=y*z/100-el.clientHeight/2;updateScroll()})};
 const onDown=(e:ReactPointerEvent<HTMLDivElement>)=>{if(e.button!==0||e.pointerType!=='mouse'||(e.target as Element).closest('button'))return;const el=e.currentTarget;drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,left:el.scrollLeft,top:el.scrollTop};el.setPointerCapture(e.pointerId);setRoaming(true)};
 const onMove=(e:ReactPointerEvent<HTMLDivElement>)=>{const d=drag.current;if(!d||d.id!==e.pointerId)return;e.currentTarget.scrollLeft=d.left+d.x-e.clientX;e.currentTarget.scrollTop=d.top+d.y-e.clientY};
 const onUp=()=>{drag.current=null;setRoaming(false)};
 const late=matches.filter(c=>c.overdue),unscheduled=matches.filter(c=>!c.date),carry=[...late,...unscheduled.filter(c=>!c.overdue)];
 const [carryLimit,setCarryLimit]=useState(8);
 const scale=zoom/100;
 const ticks=layout.nodes,windowWidth=scroll.total?Math.min(100,scroll.width/scroll.total*100):100,windowLeft=scroll.total?scroll.left/scroll.total*100:0;
 return <section className="coe-linear" aria-label="COE linear task canvas">
  <div className="cl-surface"><div className="cl-toolbar"><div className="cl-week"><button type="button" className="cl-btn icon" aria-label="Previous date station" disabled={stationIndex<=0} onClick={()=>focusStation(allStations[stationIndex-1].key)}><ArrowLeft size={15}/></button><div className="cl-week-title"><strong>{weekday(active.date)} · {short(active.date)}</strong><small>{short(stations[0].date)} — {full(stations.at(-1)!.date)}</small></div><button type="button" className="cl-btn icon" aria-label="Next date station" disabled={stationIndex>=allStations.length-1} onClick={()=>focusStation(allStations[stationIndex+1].key)}><ArrowRight size={15}/></button><button type="button" className="cl-btn" onClick={()=>focusStation(allStations.find(s=>s.date===research.today)!.key)}>Today</button></div>
   <div className="cl-legend">{states.map(([s,l])=><span key={s}><i className={'cl-dot '+s}/>{l}</span>)}</div></div>
   <div ref={view} className={'cl-scroll'+(roaming?' roaming':'')} tabIndex={0} aria-label="Free-pan linear task canvas" onScroll={updateScroll} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onLostPointerCapture={onUp}>
    <div className="cl-wrap" style={{width:layout.width*scale,height:layout.height*scale}}><div className="cl-world" style={{width:layout.width,height:layout.height,transform:'scale('+scale+')'}}>
     <svg className="cl-wires" width={layout.width} height={layout.height} aria-hidden="true"><defs><linearGradient id={railId}><stop offset="0%" stopColor="var(--cl-accent)" stopOpacity=".38"/><stop offset="55%" stopColor="var(--cl-accent)" stopOpacity=".85"/><stop offset="100%" stopColor="var(--cl-accent)" stopOpacity=".38"/></linearGradient></defs><path className="cl-rail-under" d={layout.rail}/><path className="cl-rail" d={layout.rail} stroke={'url(#'+railId+')'}/>{layout.nodes.flatMap(n=>n.cards.map(c=><g key={c.task.key}><path className={'cl-branch '+c.task.state+(c.task.overdue?' overdue':'')+(selected?.key===c.task.key?' selected':'')} d={coeBranchPath(n,c)}/><circle cx={c.x+CARD_W/2} cy={c.above?c.y+CARD_H:c.y} r={2.4} fill="var(--cl-accent-line)"/></g>))}</svg>
     <span className="cl-guide start">Earlier work</span><span className="cl-guide end">Upcoming work →</span>
     {layout.nodes.map(n=><div key={n.key}>{n.cards.map(c=><div className="cl-floating" key={c.task.key} style={{left:c.x,top:c.y}}><Card task={c.task} selected={selected?.key===c.task.key} viewer={research.viewerUserId} onOpen={()=>open(c.task)}/></div>)}<button type="button" className={'cl-station'+(n.date===research.today?' today':'')+(n.key===active.key?' focused':'')} style={{left:n.x,top:n.y}} onClick={()=>focusStation(n.key)} aria-label={'Focus '+full(n.date)+' · '+n.cards.length+' tasks'}><span className="cl-station-dot"/><span><strong>{weekday(n.date)} · {short(n.date)} {n.date===research.today&&<small>TODAY</small>}</strong><span>{n.cards.length} {n.cards.length===1?'task':'tasks'}{n.parts>1?' · '+n.part+'/'+n.parts:''}{n.cards.some(c=>c.task.completed)?' · '+n.cards.filter(c=>c.task.completed).length+' done':''}</span></span></button></div>)}
    </div></div>
   </div>
   <div className="cl-footer"><div><strong>{matches.length} / {cards.length} tasks</strong> · Drag empty space to roam · Select a task to open its brief.{pages.length>1?' · View '+(pageIndex+1)+' / '+pages.length:''}</div><div className="cl-zoom"><button type="button" className="cl-overview" aria-label="Navigate timeline overview" onClick={e=>{const el=view.current;if(!el)return;const r=e.currentTarget.getBoundingClientRect();el.scrollLeft=(e.clientX-r.left)/r.width*el.scrollWidth-el.clientWidth/2}}>{ticks.map(n=><i key={n.key} className={n.date===research.today?'today':''} style={{left:n.x/layout.width*100+'%'}}/>)}<span style={{left:windowLeft+'%',width:windowWidth+'%'}}/></button><button type="button" className="cl-btn icon" aria-label="Zoom out" onClick={()=>changeZoom(zoom-10)}><Minus size={13}/></button><span>{zoom}%</span><button type="button" className="cl-btn icon" aria-label="Zoom in" onClick={()=>changeZoom(zoom+10)}><Plus size={13}/></button><button type="button" className="cl-btn" onClick={()=>changeZoom(Math.min(100,(view.current?.clientWidth||360)/layout.width*100),true)}>Fit canvas</button>{selected&&<button type="button" className="cl-btn icon" aria-label="Locate selected task" onClick={locate}><LocateFixed size={13}/></button>}</div></div>
   <div className="cl-carry"><strong>Carryover · {late.length} overdue{unscheduled.length?' · '+unscheduled.length+' unscheduled':''}</strong>{carry.slice(0,carryLimit).map(t=><button type="button" key={t.key} className={'cl-carry-item'+(selected?.key===t.key?' selected':'')} onClick={()=>open(t)}><i className={'cl-dot '+(t.overdue?'blocked':t.state)}/>{t.clientName} · {t.label} · {t.date?short(t.date):'Unscheduled'}</button>)}{carry.length>carryLimit&&<button type="button" className="cl-btn" onClick={()=>setCarryLimit(n=>n+20)}>Show {Math.min(20,carry.length-carryLimit)} more</button>}<span>Original dates retained; no automatic rescheduling.</span></div>
  </div>
  <p className="cl-caption">Recorded due dates for initial lists and open weekly deliveries; actual completion dates for completed weekly deliveries. Submitted means recorded completion, not ATL approval. Prepared rows are not unique companies or contacts.</p>
 </section>
}
