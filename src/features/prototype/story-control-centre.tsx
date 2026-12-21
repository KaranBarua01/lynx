import {useMemo,useState,type ReactNode} from 'react'
import {DenseRegister,type Column,type RegisterRow} from './story-dense-register'
import {StoryChart} from './story-charts'
import type {Range} from './story-simple-model.ts'
import {CONTROL_THRESHOLDS as T,DEFINITIONS,ACCOUNT_PRIORITIES,SDR_RISK_LABELS,type AccountPriority,type SdrRisk} from './control-centre-thresholds.ts'
import {accountPriority,coachingHint,firstCallIstMinutes,istMinutes,meetingQuality,nowIstMinutes,pct,planVsActual,projectMonth,sdrRisks,weekdaysBetween,type ControlData,type SdrStats} from './control-centre-model.ts'
import './control-centre.css'

type Rec=Record<string,string|number|null>
export type CentreInput={control:ControlData;today:string;range:Range;qbos:Rec[];sdrs:number[];clients:{client_id:number;client_name:string}[];name:(id:number|null)=>string;clientName:(id:number|null)=>string;sdrAtl:(sdr:number)=>number|null;clientAtl:(client:number)=>number|null}
export type Focus={people?:SdrRisk|'';clients?:AccountPriority|'behind'|'noPlan'|''}

const fmt=(n:number|null|undefined,digits=1)=>n===null||n===undefined||!Number.isFinite(n)?'—':n.toLocaleString('en-US',{maximumFractionDigits:digits})
const pctText=(n:number|null)=>n===null?'—':n+'%'
const col=(key:string,label:string,width:number,filter?:Column['filter']):Column=>({key,label,width,...(filter?{filter}:{})})
const sum=<X,>(list:X[],f:(x:X)=>number)=>list.reduce((n,x)=>n+f(x),0)
const shift=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const weekStart=(day:string)=>shift(day,-((new Date(day+'T00:00:00Z').getUTCDay()+6)%7))
const istClock=(minutes:number)=>{const h=Math.floor(minutes/60)%24,m=minutes%60;return (h%12||12)+':'+String(m).padStart(2,'0')+(h<12?' AM':' PM')}
const istStamp=(utc:unknown)=>{const t=typeof utc==='string'?Date.parse(utc):NaN;if(!Number.isFinite(t))return '—';const d=new Date(t+330*60000);return d.toISOString().slice(5,10)+' '+istClock(d.getUTCHours()*60+d.getUTCMinutes())+' IST'}

/** A clickable headline card; hover shows the configured definition. */
export function Card({label,value,detail,help,tone,onClick,active}:{label:string;value:ReactNode;detail?:string;help?:string;tone?:'red'|'amber'|'green';onClick?:()=>void;active?:boolean}){
 const body=<><span>{label}</span><b>{value}</b>{detail&&<small>{detail}</small>}</>
 return onClick?<button type="button" className="cc-card" data-tone={tone} aria-pressed={active} title={help} onClick={onClick}>{body}</button>:<div className="cc-card" data-tone={tone} title={help}>{body}</div>
}
const Cards=({label,children}:{label:string;children:ReactNode})=><div className="cc-cards" role="group" aria-label={label}>{children}</div>

function qualifying(input:CentreInput){return input.qbos.filter(q=>Number(q.eligible)===1)}
export function sdrStatsFor(input:CentreInput){
 const out=new Map<number,SdrStats&{last?:string}>()
 const get=(sdr:number)=>{let s=out.get(sdr);if(!s){s={sdr,calls:0,connected:0,conversations:0,talk:0,days:0,qbos:0,tlRatings:[],shows:0,resolved:0,last:input.control.lastCall[String(sdr)]};out.set(sdr,s)}return s}
 for(const id of input.sdrs)get(id)
 const days=new Map<number,Set<string>>()
 for(const r of input.control.calls){const s=get(r.sdr);s.calls+=r.calls;s.connected+=r.connected;s.conversations+=r.conversations;s.talk+=r.talk;const d=days.get(r.sdr)??new Set();d.add(r.day);days.set(r.sdr,d)}
 for(const [sdr,d] of days)get(sdr).days=d.size
 for(const q of qualifying(input))if(out.has(Number(q.sdr_user_id)))get(Number(q.sdr_user_id)).qbos++
 for(const m of input.control.meetings)if(m.day>=input.range.from&&m.day<=input.range.to&&out.has(m.sdr)){const s=get(m.sdr);if(typeof m.tlRating==='number')s.tlRatings.push(m.tlRating);if(m.outcome==='Show'){s.shows++;s.resolved++}else if(m.outcome==='No Show')s.resolved++}
 return out
}
export function clientRowsFor(input:CentreInput){
 const actual=new Map<number,number>()
 for(const q of qualifying(input))if(q.client_id!==null)actual.set(Number(q.client_id),(actual.get(Number(q.client_id))??0)+1)
 const calls=new Map<number,{calls:number;connected:number}>()
 for(const r of input.control.calls)if(r.client!==null){const x=calls.get(r.client)??{calls:0,connected:0};x.calls+=r.calls;x.connected+=r.connected;calls.set(r.client,x)}
 const plan=new Map<number,number>()
 for(const p of input.control.todayPlan)plan.set(p.client,(plan.get(p.client)??0)+p.calls)
 const noQboSince=shift(input.today,-T.cards.noQboDays)
 return input.clients.map(c=>{
  const id=c.client_id,done=actual.get(id)??0,target=input.control.clientTargets[String(id)]??null,projected=projectMonth(done,input.range.from,input.range.to,input.today)
  const priority=accountPriority(done,target,projected),daily=plan.get(id)??0,planTarget=input.control.planTargets?.[String(id)]??null,cs=calls.get(id),last=input.control.lastQbo[String(id)]??null
  const next=!input.control.plansAvailable?'—':daily===0?'Add a call plan':priority==='Critical'?'Escalate: review list, messaging and plan':priority==='High'?'Raise call plan or rebalance SDRs':priority==='Watch'?'Watch pace this week':planTarget!==null&&daily<planTarget*T.plan.belowShare?'Plan below call target':'—'
  return {id,name:c.client_name,atl:input.clientAtl(id),actual:done,target,gap:target===null?null:Math.max(0,target-done),projected,priority,daily,planTarget,calls:cs?.calls??0,connect:cs?pct(cs.connected,cs.calls):null,last,stale:!last||last<noQboSince,next}
 })
}
const atlLabel=(input:CentreInput,id:number|null)=>id===null?'Unassigned':input.name(id)

/* 01 Today ------------------------------------------------------------- */
export type Attention={id:string;count:number;title:string;detail:string;action:string;go:'clients'|'people'|'operations'|'sagi';focus?:Focus}
export function controlAttention(input:CentreInput):Attention[]{
 const clients=clientRowsFor(input),stats=[...sdrStatsFor(input).values()],c=input.control
 const atRisk=stats.filter(s=>sdrRisks(s,s.last,input.today).length>0)
 const critical=clients.filter(x=>x.priority==='Critical'),behind=clients.filter(x=>x.target!==null&&x.priority!=='Achieved'&&x.priority!=='On track')
 const noPlan=c.plansAvailable?clients.filter(x=>x.daily===0):[],belowTarget=c.plansAvailable?clients.filter(x=>x.planTarget!==null&&x.daily>0&&x.daily<x.planTarget*T.plan.belowShare):[]
 const noQbo=stats.filter(s=>s.calls>0&&s.qbos===0),missed=sum(c.missedInbound,m=>m.missed-m.calledBack)
 const s=(n:number)=>n===1?'':'s'
 return ([
  {id:'critical',count:critical.length,title:critical.length+' Critical account'+s(critical.length),detail:DEFINITIONS.Critical,action:'Open accounts',go:'clients',focus:{clients:'Critical'}},
  {id:'at-risk',count:atRisk.length,title:atRisk.length+' SDR'+s(atRisk.length)+' at risk',detail:'One or more SDR risk signals this period. Open People for the reasons and coaching hints.',action:'Open people',go:'people'},
  {id:'behind',count:behind.length,title:behind.length+' client'+s(behind.length)+' behind pace',detail:'Projected month-end below the client target (Critical, High or Watch).',action:'Review clients',go:'clients',focus:{clients:'behind'}},
  {id:'no-plan',count:noPlan.length,title:noPlan.length+' active client'+s(noPlan.length)+' without a call plan',detail:'No SDR calls allocated today in Call Allocation.',action:'Open clients',go:'clients',focus:{clients:'noPlan'}},
  {id:'plan-below',count:belowTarget.length,title:belowTarget.length+' call plan'+s(belowTarget.length)+' below target',detail:'Allocated daily calls under '+Math.round(T.plan.belowShare*100)+'% of the client call target.',action:'Open allocation',go:'operations'},
  {id:'no-qbo',count:noQbo.length,title:noQbo.length+' SDR'+s(noQbo.length)+' calling with no QBO',detail:DEFINITIONS.noQbos,action:'Open people',go:'people',focus:{people:'noQbos'}},
  {id:'missed',count:missed,title:missed+' missed inbound call'+s(missed)+' not called back',detail:'Missed or unanswered inbound calls with no outbound call to the same number within 24 hours.',action:'Open SAGI Calls',go:'sagi'}
 ] as Attention[]).filter(a=>a.count>0)
}
export function TodayCards({input,now=Date.now()}:{input:CentreInput;now?:number}){
 const c=input.control,today=input.today,weekday=weekdaysBetween(today,today)===1,covers=input.range.to===today
 const due=nowIstMinutes(now)>=istMinutes(T.cards.notDialingByIst)
 const notDialing=input.sdrs.filter(id=>firstCallIstMinutes(c.calls,id,today)===null)
 const callsToday=sum(c.calls.filter(r=>r.day===today),r=>r.calls),planToday=sum(c.todayPlan.filter(p=>input.sdrs.includes(p.sdr)),p=>p.calls)
 const share=pct(callsToday,planToday)
 return <Cards label="Today summary">
  <Card label="Not dialing yet" value={!covers||!weekday?'—':due?fmt(notDialing.length):'—'} detail={!covers?'Select a period that includes today':!weekday?'Not a working day':due?notDialing.length+' of '+input.sdrs.length+' current SDRs · no call today':'Shown from '+T.cards.notDialingByIst+' IST'} help={DEFINITIONS.notDialing} tone={due&&notDialing.length?'amber':undefined}/>
  <Card label="Calls today vs plan" value={covers?fmt(callsToday,0)+' / '+fmt(planToday,0):'—'} detail={covers?(share===null?'No calls planned today':share+'% of today’s allocation'):'Select a period that includes today'} help="SAGI calls today by current SDRs against today’s Call Allocation." tone={share!==null&&share<T.plan.belowShare*100?'amber':undefined}/>
 </Cards>
}

/* 02 People ------------------------------------------------------------ */
export function PeopleCoaching({input,initial=''}:{input:CentreInput;initial?:SdrRisk|''}){
 const [risk,setRisk]=useState<SdrRisk|''>(initial)
 const rows=useMemo(()=>[...sdrStatsFor(input).values()].map(s=>({s,risks:sdrRisks(s,s.last,input.today),hint:coachingHint(s)})),[input])
 const counts=(Object.keys(SDR_RISK_LABELS) as SdrRisk[]).map(k=>({k,n:rows.filter(r=>r.risks.includes(k)).length}))
 const shown=rows.filter(r=>!risk||r.risks.includes(risk))
 const table:RegisterRow[]=shown.map(({s,risks,hint})=>({id:String(s.sdr),sdr:input.name(s.sdr),atl:atlLabel(input,input.sdrAtl(s.sdr)),calls:s.calls,connect:pct(s.connected,s.calls),conversations:s.conversations,qbos:s.qbos,yield:s.calls?Math.round(s.qbos/s.calls*10000)/10:null,show:pct(s.shows,s.resolved),rating:s.tlRatings.length?Math.round(s.tlRatings.reduce((a,b)=>a+b,0)/s.tlRatings.length*10)/10:null,last:s.last??null,risk:risks.map(k=>SDR_RISK_LABELS[k]).join(', ')||'—',theme:hint.theme,why:hint.why}))
 const themes=[...new Set(rows.map(r=>r.hint.theme))].map(t=>({id:t,label:t,value:rows.filter(r=>r.hint.theme===t).length}))
 return <section className="ss-section cc-section" aria-label="SDR coaching">
  <span className="ss-kicker">02 / Coaching</span><h2>SDR risk and coaching</h2>
  <div className="cc-strip" role="group" aria-label="SDR risk"><button type="button" aria-pressed={risk===''} onClick={()=>setRisk('')}><b>{rows.length}</b><span>All SDRs</span></button>{counts.map(({k,n})=><button key={k} type="button" aria-pressed={risk===k} data-tone={n?'amber':undefined} title={DEFINITIONS[k]} onClick={()=>setRisk(risk===k?'':k)}><b>{n}</b><span>{SDR_RISK_LABELS[k]}</span></button>)}</div>
  <div className="story-chart-grid"><StoryChart title="Coaching themes" description="SDRs by first matching coaching hint this period." items={themes} unit="SDRs" ranked/></div>
  <DenseRegister key={'coach-'+risk} title={'SDR coaching funnel'+(risk?' — '+SDR_RISK_LABELS[risk]:'')} rows={table} columns={[col('sdr','SDR',170),col('atl','ATL',150,'pick'),col('calls','Calls',90,'range'),col('connect','Connect %',100,'range'),col('conversations','Conversations ≥30s',130,'range'),col('qbos','QBOs',80,'range'),col('yield','QBOs / 1k calls',120,'range'),col('show','Show rate %',105,'range'),col('rating','Avg TL rating',110,'range'),col('last','Last SAGI call',120),col('risk','Risk',220,'contains'),col('theme','Coaching theme',170,'pick'),col('why','Why',320,'contains')]}/>
  <p className="ss-foot">Coaching hints are suggestions for TL and ATL conversations, not performance judgments. Calls from {input.control.sagiFrom} (SAGI coverage start). Thresholds are set in one place; hover a risk for its definition.</p>
 </section>
}

/* 03 Clients ----------------------------------------------------------- */
export function ClientTargets({input,initial=''}:{input:CentreInput;initial?:Focus['clients']}){
 const [focus,setFocus]=useState<Focus['clients']>(initial)
 const rows=useMemo(()=>clientRowsFor(input),[input])
 const atls=[...new Set(rows.map(r=>r.atl))]
 const shown=rows.filter(r=>!focus||(focus==='behind'?r.target!==null&&['Critical','High','Watch'].includes(r.priority):focus==='noPlan'?r.daily===0:r.priority===focus))
 const order=(p:AccountPriority)=>ACCOUNT_PRIORITIES.indexOf(p)
 const table:RegisterRow[]=[...shown].sort((a,b)=>order(a.priority)-order(b.priority)||(b.gap??0)-(a.gap??0)).map(r=>({id:String(r.id),client:r.name,atl:atlLabel(input,r.atl),priority:r.priority,actual:r.actual,target:r.target,gap:r.gap,projected:r.projected,daily:input.control.plansAvailable?r.daily:null,plan_target:r.planTarget,calls:r.calls,connect:r.connect,last:r.last,health:r.stale?'No QBO in '+T.cards.noQboDays+' days':'Recent QBO',next:r.next}))
 const overdue=sum(Object.entries(input.control.campaigns).filter(([id])=>rows.some(r=>String(r.id)===id)),([,x])=>x.overdue)
 const stale=rows.filter(r=>r.stale).length
 return <section className="ss-section cc-section" aria-label="Account priority and targets">
  <Cards label="Client summary">
   <Card label={'No QBO in '+T.cards.noQboDays+' days'} value={fmt(stale)} detail={'of '+rows.length+' active clients'} help={DEFINITIONS.noQboRecently} tone={stale?'amber':undefined}/>
   <Card label="Overdue campaign tasks" value={fmt(overdue)} detail="Pending tasks past their due date" tone={overdue?'red':undefined}/>
   <Card label="COE workbooks unmapped" value={input.control.coeAvailable?fmt(input.control.unmappedWorkbooks):'—'} detail={input.control.coeAvailable?'Processed this period, no client match':'COE source unavailable'}/>
  </Cards>
  <span className="ss-kicker">03 / Targets</span><h2>Account priority</h2>
  <div className="cc-strip cc-priority" role="group" aria-label="Account priority"><button type="button" aria-pressed={!focus} onClick={()=>setFocus('')}><b>{rows.length}</b><span>All clients</span></button>{ACCOUNT_PRIORITIES.map(p=>{const list=rows.filter(r=>r.priority===p);return <button key={p} type="button" data-priority={p} aria-pressed={focus===p} title={DEFINITIONS[p]} onClick={()=>setFocus(focus===p?'':p)}><b>{list.length}</b><span>{p}</span><small>{atls.map(a=>[a,list.filter(r=>r.atl===a).length] as const).filter(([,n])=>n>0).map(([a,n])=>atlLabel(input,a)+' '+n).join(' · ')||'—'}</small></button>})}</div>
  {focus==='behind'||focus==='noPlan'?<p className="ss-foot" role="status">Showing {focus==='behind'?'clients behind pace':'clients without a call plan'} · <button type="button" className="cc-link" onClick={()=>setFocus('')}>Show all</button></p>:null}
  <DenseRegister key={'targets-'+focus} title={'Client targets'+(focus?' — '+(focus==='behind'?'behind pace':focus==='noPlan'?'no call plan':focus):'')} rows={table} columns={[col('client','Client',190),col('atl','ATL',150,'pick'),col('priority','Priority',110,'pick'),col('actual','QBOs',80,'range'),col('target','Target',80,'range'),col('gap','Gap',70,'range'),col('projected','Projected',95,'range'),col('daily','Calls planned / day',130,'range'),col('plan_target','Call target / day',125,'range'),col('calls','Calls in period',115,'range'),col('connect','Connect %',95,'range'),col('last','Last QBO',105),col('health','Health',150,'pick'),col('next','Next action',230,'contains')]}/>
  <p className="ss-foot">Priority order: Achieved, Critical, High, Watch, On track (hover each for its rule). Projection = QBOs ÷ elapsed Mon–Fri days × Mon–Fri days in the month, shown only for the current month to date. Targets are client monthly QBO targets for {input.range.to.slice(0,7)}.</p>
 </section>
}
export function CoeDelivery({input}:{input:CentreInput}){
 const c=input.control
 if(!c.coeAvailable)return <p className="ss-foot">COE delivery source unavailable.</p>
 const rows:RegisterRow[]=input.clients.map(x=>{const coe=c.coe[String(x.client_id)],camp=c.campaigns[String(x.client_id)];return {id:String(x.client_id),client:x.client_name,atl:atlLabel(input,input.clientAtl(x.client_id)),workbooks:coe?.workbooks??0,prepared:coe?.prepared??0,live:camp?.live??0,pending:camp?.pending??0,overdue:camp?.overdue??0}})
 return <section className="ss-section cc-section" aria-label="COE delivery by client"><span className="ss-kicker">COE delivery</span><h2>Workbooks and campaigns by client</h2>
  <DenseRegister title="COE delivery" rows={rows} columns={[col('client','Client',200),col('atl','ATL',150,'pick'),col('workbooks','Workbooks',100,'range'),col('prepared','Prepared rows',120,'range'),col('live','Live campaigns',115,'range'),col('pending','Open tasks',100,'range'),col('overdue','Overdue tasks',110,'range')]}/>
  <p className="ss-foot">Workbooks processed {input.range.from} — {input.range.to}. {c.unmappedWorkbooks?c.unmappedWorkbooks+' workbook(s) have no client match.':''}</p></section>
}

/* 04 Operations -------------------------------------------------------- */
export function PlanActual({input}:{input:CentreInput}){
 const c=input.control
 if(!c.plansAvailable)return <p className="ss-foot">Call Allocation history unavailable.</p>
 const pairs=planVsActual(c)
 const state=(p:{planned:number;actual:number;outside:boolean})=>p.outside?'Outside plan':p.planned===0?'—':p.actual<p.planned*T.plan.belowShare?'Below plan':p.actual>p.planned*T.plan.aboveShare?'Above plan':'On plan'
 const rows:RegisterRow[]=pairs.map(p=>({id:p.sdr+'-'+p.client,sdr:input.name(p.sdr),client:input.clientName(p.client),planned:p.planned,actual:p.actual,share:pct(p.actual,p.planned),days:p.plannedDays,outside_calls:p.outsideCalls,status:state(p)}))
 const todayCalls=new Map<number,number>(),todayPlan=new Map<number,number>()
 for(const r of c.calls)if(r.day===input.today)todayCalls.set(r.sdr,(todayCalls.get(r.sdr)??0)+r.calls)
 for(const p of c.todayPlan)todayPlan.set(p.sdr,(todayPlan.get(p.sdr)??0)+p.calls)
 const under=input.sdrs.filter(s=>(todayPlan.get(s)??0)>0&&(todayCalls.get(s)??0)<(todayPlan.get(s)??0))
 const helper:RegisterRow[]=input.sdrs.map(s=>{const cap=c.capacity[String(s)]??c.defaultCapacity,planned=todayPlan.get(s)??0;return {id:String(s),sdr:input.name(s),atl:atlLabel(input,input.sdrAtl(s)),capacity:cap,planned,headroom:cap===null?null:cap-planned,clients:c.todayPlan.filter(p=>p.sdr===s).length,today:todayCalls.get(s)??0,status:cap===null?'—':planned>cap?'Over capacity':planned<cap*T.plan.belowShare?'Has headroom':'Balanced'}})
 const outside=pairs.filter(p=>p.outside)
 return <section className="ss-section cc-section" aria-label="Planned vs actual">
  <Cards label="Plan summary">
   <Card label="SDRs under plan today" value={fmt(under.length)} detail={'of '+input.sdrs.length+' current SDRs'} help={DEFINITIONS.underPlan} tone={under.length?'amber':undefined}/>
   <Card label="Planned vs actual" value={pctText(pct(sum(pairs,p=>p.actual),sum(pairs,p=>p.planned)))} detail={fmt(sum(pairs,p=>p.planned),0)+' calls planned in period'} help="Outbound calls on planned days ÷ planned calls. Planned calls use the allocation as it stood on each weekday, not today’s plan."/>
   <Card label="Calls outside the plan" value={fmt(sum(pairs,p=>p.outsideCalls),0)} detail={outside.length+' SDR–client pairs never planned'} help="Outbound calls on a day when that SDR had no plan for that client, counted from the client’s first recorded plan day."/>
  </Cards>
  <span className="ss-kicker">04 / Plan</span><h2>Planned vs actual</h2>
  <DenseRegister title="Planned vs actual by SDR and client" rows={rows} columns={[col('sdr','SDR',170),col('client','Client',190),col('planned','Planned calls',115,'range'),col('actual','Actual calls',110,'range'),col('share','% of plan',95,'range'),col('days','Planned days',105,'range'),col('outside_calls','Calls outside plan',130,'range'),col('status','Status',120,'pick')]}/>
  <h2>Assignment helper</h2>
  <DenseRegister title="Capacity and today’s plan" rows={helper} columns={[col('sdr','SDR',170),col('atl','ATL',150,'pick'),col('capacity','Capacity / day',115,'range'),col('planned','Planned today',110,'range'),col('headroom','Headroom',95,'range'),col('clients','Clients',80,'range'),col('today','Calls today',100,'range'),col('status','Status',130,'pick')]}/>
  <p className="ss-foot">Weekdays from {c.sagiFrom} only. Capacity is the Call Allocation daily capacity (default {fmt(c.defaultCapacity,0)}).</p>
 </section>
}
export function MeetingQualityCards({input,overdue}:{input:CentreInput;overdue:number}){
 const c=input.control,q=meetingQuality(c.meetings,input.range.from,input.range.to)
 const from=weekStart(input.today),to=shift(from,6),week=c.meetings.filter(m=>m.day>=from&&m.day<=to&&m.outcome!=='Cancelled'&&m.outcome!=='Declined')
 const confirmed=week.filter(m=>m.confirmed).length
 return <>
  <Cards label="Meeting summary">
   <Card label="Meetings this week" value={fmt(confirmed)+' / '+fmt(week.length)} detail={'confirmed · '+(week.length-confirmed)+' unconfirmed ('+from.slice(5)+' to '+to.slice(5)+')'} tone={week.length-confirmed?'amber':undefined}/>
   <Card label="Overdue follow-ups" value={fmt(overdue)} detail="Approved meetings in the register range" tone={overdue?'red':undefined}/>
   <Card label="Show rate" value={pctText(q.showRate)} detail={q.shows+' shows of '+(q.shows+q.noShows)+' resolved'} help={DEFINITIONS.showRate}/>
  </Cards>
  <div className="cc-quality" aria-label="Meeting quality"><span>Attendance <b title={DEFINITIONS.attendance}>{pctText(q.attendance)}</b></span><span>Confirmed show rate <b>{pctText(q.confirmedShowRate)}</b></span><span>Unconfirmed show rate <b>{pctText(q.unconfirmedShowRate)}</b></span><span>Median booking lead <b>{q.medianLead===null?'—':q.medianLead+' days'}</b></span><span>Follow-up tasks done <b>{q.tasks.done} / {q.tasks.planned+q.tasks.done+q.tasks.skipped}</b></span><span>Period <b>{input.range.from} — {input.range.to}</b></span></div>
 </>
}

/* 05 Performance ------------------------------------------------------- */
export function PerformanceTargets({input}:{input:CentreInput}){
 const [basis,setBasis]=useState<'qualifying'|'approved'>('qualifying')
 const inRange=(d:unknown)=>typeof d==='string'&&d>=input.range.from&&d<=input.range.to
 const rows=basis==='qualifying'?qualifying(input):input.qbos.filter(q=>q.qbo==='Meeting'?q.approval_status==='APPROVED'&&inRange(q.booked_date):Number(q.eligible)===1)
 const dayOf=(q:Rec)=>String((basis==='approved'&&q.qbo==='Meeting'?q.booked_date:q.achievement_date)??'')
 const target=sum(input.clients,c=>input.control.clientTargets[String(c.client_id)]??0),targeted=input.clients.filter(c=>input.control.clientTargets[String(c.client_id)]!=null).length
 const projected=projectMonth(rows.length,input.range.from,input.range.to,input.today)
 const booked=input.qbos.filter(q=>q.qbo==='Meeting'&&inRange(q.booked_date)),decided=booked.filter(q=>q.approval_status==='APPROVED'||q.approval_status==='REJECTED')
 const email=rows.filter(q=>q.channel==='Email').length
 const weeks=new Map<string,number>()
 for(const q of rows){const d=dayOf(q);if(d)weeks.set(weekStart(d),(weeks.get(weekStart(d))??0)+1)}
 const weekly=[...weeks.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([w,n])=>({id:w,label:w,value:n}))
 const channels=['Call','Email'].map(ch=>({id:ch,label:ch,value:rows.filter(q=>(q.channel??'Call')===ch).length}))
 return <section className="ss-section cc-section" aria-label="Department targets">
  <div className="ss-split"><div><span className="ss-kicker">05 / Targets</span><h2>Department target</h2></div><div className="ss-period" role="group" aria-label="QBO counting basis"><button type="button" aria-pressed={basis==='qualifying'} onClick={()=>setBasis('qualifying')} title="Qualifying: NDA/RFQ achieved, meetings achieved and approved, by achievement date.">Qualifying</button><button type="button" aria-pressed={basis==='approved'} onClick={()=>setBasis('approved')} title="Approved: meetings approved by booked date, plus qualifying NDA/RFQ.">Approved</button></div></div>
  <Cards label="Performance summary">
   <Card label="QBOs vs target" value={fmt(rows.length,0)+' / '+fmt(target,0)} detail={targeted+' clients with a target'} help="Department target = sum of client monthly QBO targets in scope."/>
   <Card label="Projected month-end" value={fmt(projected)} detail={projected===null?'Current month to date only':pctText(pct(projected,target))+' of target'} help={DEFINITIONS.Watch} tone={projected!==null&&target>0?projected>=target?'green':'amber':undefined}/>
   <Card label="Approval rate" value={pctText(pct(decided.filter(q=>q.approval_status==='APPROVED').length,decided.length))} detail={decided.length+' decided meetings booked in period'}/>
   <Card label="Email share" value={pctText(pct(email,rows.length))} detail={email+' of '+rows.length+' QBOs via email'} help={'Share of QBOs whose source is Email. Goal '+Math.round(T.cards.emailGoalShare*100)+'%.'}/>
  </Cards>
  <div className="story-chart-grid"><StoryChart key={'weekly-'+basis} title="QBOs by week" description={'Weeks starting Monday · '+basis+' basis.'} items={weekly} temporal/><StoryChart key={'channel-'+basis} title="Channel mix" description="QBOs by recorded source." items={channels} ranked/></div>
 </section>
}

/* 06 SAGI Calls -------------------------------------------------------- */
export function SagiMonth({input}:{input:CentreInput}){
 const c=input.control
 if(!c.callsAvailable)return <p className="ss-foot">SAGI call source unavailable.</p>
 const total=sum(c.calls,r=>r.calls),connected=sum(c.calls,r=>r.connected),conv=sum(c.calls,r=>r.conversations),cost=sum(c.calls,r=>r.cost),qbos=qualifying(input).length
 const today=c.calls.filter(r=>r.day===input.today),todayRate=pct(sum(today,r=>r.connected),sum(today,r=>r.calls)),monthRate=pct(connected,total)
 const grid=new Map<string,{calls:number;connected:number}>()
 for(const h of c.hours){const k=h.weekday+'|'+h.hour,x=grid.get(k)??{calls:0,connected:0};x.calls+=h.calls;x.connected+=h.connected;grid.set(k,x)}
 const hourly=new Map<number,{calls:number;connected:number}>()
 for(const h of c.hours){const x=hourly.get(h.hour)??{calls:0,connected:0};x.calls+=h.calls;x.connected+=h.connected;hourly.set(h.hour,x)}
 const hours=[...hourly.keys()].sort((a,b)=>a-b)
 const best=[...hourly.entries()].filter(([,x])=>x.calls>=200).sort((a,b)=>b[1].connected/b[1].calls-a[1].connected/a[1].calls)[0]
 const hourLabel=(utc:number)=>istClock((utc*60+330)%1440)
 const daily=new Map<string,number>()
 for(const r of c.calls)daily.set(r.day,(daily.get(r.day)??0)+r.calls)
 const missed=sum(c.missedInbound,m=>m.missed),notBack=sum(c.missedInbound,m=>m.missed-m.calledBack)
 const missedRows:RegisterRow[]=c.missedInbound.map(m=>({id:String(m.client),client:input.clientName(m.client),missed:m.missed,called_back:m.calledBack,open:m.missed-m.calledBack}))
 const maxRate=Math.max(0.01,...[...grid.values()].filter(x=>x.calls>=20).map(x=>x.connected/x.calls))
 return <section className="ss-section cc-section" aria-label="SAGI month to date">
  <Cards label="SAGI summary">
   <Card label="Connect rate today" value={pctText(todayRate)} detail={'Period '+pctText(monthRate)} tone={todayRate!==null&&monthRate!==null&&todayRate<monthRate?'amber':undefined}/>
   <Card label="Best hour" value={best?hourLabel(best[0])+' IST':'—'} detail={best?pctText(pct(best[1].connected,best[1].calls))+' connected · '+fmt(best[1].calls,0)+' calls':'Needs 200+ calls in an hour'}/>
   <Card label="Missed inbound not called back" value={fmt(notBack,0)} detail={'of '+missed+' missed inbound'} tone={notBack?'red':undefined}/>
   <Card label="Last sync" value={istStamp(c.freshness?.last_sync)} detail={Number(c.freshness?.failing??0)?c.freshness?.failing+' workspace(s) failing':'All workspaces syncing'} tone={Number(c.freshness?.failing??0)?'red':undefined}/>
  </Cards>
  <span className="ss-kicker">06 / Month to date</span><h2>Calling funnel</h2>
  <div className="cc-funnel" aria-label="Calling funnel">{[['Calls',total],['Connected',connected],['Conversations ≥30s',conv],['Qualifying QBOs',qbos]].map(([l,v],i)=><div key={String(l)} style={{width:(total?Math.max(18,100*Number(v)/total):18)+'%'}}><span>{l}</span><b>{fmt(Number(v),0)}</b>{i>0&&<small>{pctText(pct(Number(v),total))} of calls</small>}</div>)}</div>
  <div className="cc-quality"><span>Cost <b title={DEFINITIONS.cost}>{fmt(cost,0)} {c.costUnit}</b></span><span>Per connected call <b>{connected?fmt(cost/connected,2):'—'}</b></span><span>Per QBO <b>{qbos?fmt(cost/qbos,0):'—'}</b></span><span>Calls per QBO <b>{qbos?fmt(total/qbos,0):'—'}</b></span><span>From <b>{c.sagiFrom>input.range.from?c.sagiFrom:input.range.from}</b></span></div>
  <h3>Best hours (connect rate, IST)</h3>
  <div className="cc-heat" role="table" aria-label="Connect rate by weekday and hour"><div role="row"><span role="columnheader"/>{hours.map(h=><span role="columnheader" key={h}>{hourLabel(h).replace(' PM','p').replace(' AM','a')}</span>)}</div>{[1,2,3,4,5].map(w=><div role="row" key={w}><span role="rowheader">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][w]}</span>{hours.map(h=>{const x=grid.get(w+'|'+h);const rate=x&&x.calls>=20?x.connected/x.calls:null;return <span role="cell" key={h} title={x?hourLabel(h)+' IST · '+x.calls+' calls · '+pctText(pct(x.connected,x.calls))+' connected':'No calls'} style={rate===null?undefined:{opacity:0.25+0.75*rate/maxRate}} data-empty={rate===null}>{rate===null?'':Math.round(rate*100)}</span>})}</div>)}</div>
  <div className="story-chart-grid"><StoryChart title="Daily call volume" description="Outbound and inbound SAGI calls per day." items={[...daily.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([d,n])=>({id:d,label:d,value:n}))} temporal unit="calls"/><StoryChart title="Dispositions" description="Outbound calls by recorded disposition." items={c.dispositions.map(x=>({id:x.name,label:x.name,value:x.calls}))} ranked unit="calls"/></div>
  <DenseRegister compact title="Missed inbound by client" rows={missedRows} columns={[col('client','Client',220),col('missed','Missed inbound',120,'range'),col('called_back','Called back ≤24h',130,'range'),col('open','Not called back',120,'range')]}/>
  <DenseRegister compact title="Unattributed SAGI caller names" rows={c.unattributed.map(u=>({id:u.name,name:u.name,calls:u.calls}))} columns={[col('name','Caller name in SAGI',240),col('calls','Calls',100,'range')]}/>
  <p className="ss-foot">SAGI calls from {c.sagiFrom}. Hours are SAGI timestamps converted to IST. Cost is in {c.costUnit}. Unattributed calls are on your clients but not matched to an SDR.</p>
 </section>
}
