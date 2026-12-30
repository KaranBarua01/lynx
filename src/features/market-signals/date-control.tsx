import {useEffect,useId,useRef,useState,type KeyboardEvent} from 'react'
import {ChevronDown,ChevronLeft,ChevronRight} from 'lucide-react'
import {formatDay,isTest,type EditionMeta,type FeedPolicy} from './edition.ts'

const shift=(day:string,days:number)=>new Date(Date.parse(day+'T00:00:00Z')+days*86400000).toISOString().slice(0,10)
const monthStart=(day:string)=>day.slice(0,8)+'01'
const addMonth=(first:string,n:number)=>{const d=new Date(first+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,10)}
const monthName=(first:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',month:'long',year:'numeric'}).format(new Date(first+'T00:00:00Z'))
const WEEKDAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']

type Props={day:string|null;today:string;editions:EditionMeta[];policy:FeedPolicy;previous:EditionMeta|null;next:EditionMeta|null;latest:EditionMeta|null;onChoose:(day:string)=>void}

export function DateControl({day,today,editions,policy,previous,next,latest,onChoose}:Props){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),panelId=useId()
 useEffect(()=>{
  if(!open)return
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!root.current?.contains(e.target))setOpen(false)}
  document.addEventListener('pointerdown',outside)
  return ()=>document.removeEventListener('pointerdown',outside)
 },[open])
 const note=[!previous&&!next&&editions.length===1&&'This is the only edition, so Previous and Next are off.',!latest&&'Latest is off because it only opens regular editions, and there are none yet.'].filter(Boolean).join(' ')
 const choose=(value:string)=>{setOpen(false);trigger.current?.focus();onChoose(value)}
 return <div className="msr-dates" ref={root} role="group" aria-label="Edition date" onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setOpen(false);trigger.current?.focus()}}}>
  <button type="button" className="msr-control msr-step" aria-label="Previous edition" disabled={!previous} onClick={()=>previous&&onChoose(previous.edition_date)} title={previous?formatDay(previous.edition_date):'No earlier edition'}><ChevronLeft size={16} aria-hidden="true"/><span>Previous edition</span></button>
  <button type="button" className="msr-control msr-date-trigger" ref={trigger} aria-haspopup="dialog" aria-expanded={open} aria-controls={open?panelId:undefined} onClick={()=>setOpen(v=>!v)}><span className="msr-quiet">Edition date: </span>{day?formatDay(day,'short'):'Choose a date'}<ChevronDown size={15} aria-hidden="true"/></button>
  <button type="button" className="msr-control msr-step" aria-label="Next edition" disabled={!next} onClick={()=>next&&onChoose(next.edition_date)} title={next?formatDay(next.edition_date):'No later edition'}><span>Next edition</span><ChevronRight size={16} aria-hidden="true"/></button>
  <button type="button" className="msr-control" disabled={!latest||latest.edition_date===day} onClick={()=>latest&&onChoose(latest.edition_date)} title={latest?formatDay(latest.edition_date):'No regular edition yet'}>Latest</button>
  {open&&<Calendar id={panelId} day={day} today={today} editions={editions} policy={policy} onChoose={choose} note={note}/>}
 </div>
}

function Calendar({id,day,today,editions,policy,note,onChoose}:{note:string;id:string;day:string|null;today:string;editions:EditionMeta[];policy:FeedPolicy;onChoose:(day:string)=>void}){
 const start=day&&day<=today?day:editions.at(-1)?.edition_date??today
 const [cursor,setCursor]=useState(start),grid=useRef<HTMLDivElement>(null),moveFocus=useRef(true)
 const first=monthStart(cursor),offset=(new Date(first+'T00:00:00Z').getUTCDay()+6)%7
 const days=Array.from({length:Number(shift(addMonth(first,1),-1).slice(8))},(_,i)=>shift(first,i))
 const byDay=new Map(editions.map(m=>[m.edition_date,m]))
 useEffect(()=>{if(moveFocus.current)grid.current?.querySelector<HTMLButtonElement>('[data-cursor=true]')?.focus();moveFocus.current=false},[cursor])
 const go=(value:string,focus:boolean)=>{moveFocus.current=focus;setCursor(value>today?today:value)}
 const keys=(e:KeyboardEvent)=>{
  const step:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}
  if(e.key in step){e.preventDefault();go(shift(cursor,step[e.key]),true)}
 }
 return <div className="msr-calendar" id={id} role="dialog" aria-label="Choose an edition date">
  <div className="msr-calendar-head">
   <button type="button" aria-label="Previous month" onClick={()=>go(addMonth(first,-1),false)}><ChevronLeft size={16} aria-hidden="true"/></button>
   <strong aria-live="polite">{monthName(first)}</strong>
   <button type="button" aria-label="Next month" disabled={addMonth(first,1)>today} onClick={()=>go(addMonth(first,1),false)}><ChevronRight size={16} aria-hidden="true"/></button>
  </div>
  <div className="msr-calendar-grid" ref={grid} onKeyDown={keys}>
   {WEEKDAYS.map(w=><span key={w} className="msr-weekday" aria-hidden="true">{w.slice(0,2)}</span>)}
   {days.map((d,i)=>{const m=byDay.get(d),kind=!m?'none':isTest(m,policy)?'test':'edition'
    return <button key={d} type="button" style={i===0?{gridColumnStart:offset+1}:undefined} data-kind={kind} data-cursor={d===cursor} tabIndex={d===cursor?0:-1} aria-disabled={!m} aria-current={d===day?'date':undefined}
     aria-label={formatDay(d)+(kind==='edition'?', edition available':kind==='test'?', test edition available':', no edition')} onClick={()=>m&&onChoose(d)}>{Number(d.slice(8))}</button>})}
  </div>
  <p className="msr-calendar-key">{editions.some(m=>!isTest(m,policy))&&<span><i data-kind="edition"/>Edition</span>}{editions.some(m=>isTest(m,policy))&&<span><i data-kind="test"/>Test edition</span>}<span>India dates</span></p>
  {note&&<p className="msr-calendar-note">{note}</p>}
 </div>
}
