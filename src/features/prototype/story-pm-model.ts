import {dayOffset,weekdayCount,percentage,growth} from './story-simple-model.ts'
export type Client={client_id:number;client_name:string}
export type Assignment={client_id:number;user_id?:number;responsibility:string;display_name:string}
export type PortfolioPerson={user_id:number;display_name:string;role:string;team:string}
export type PortfolioLine={user_id:number;manager_user_id:number;relation_scope:string}
export type Production={client_id:number;month:string;qbos:number;approved_meetings:number;ndas:number;rfqs:number}
export type Booking={client_id:number;booked:number;approved:number;rejected:number}
export type Outcome={client_id:number;outcome:string;n:number;client_no_shows?:number|null;rebookings_needed?:number|null}
export type Campaign={client_id:number;campaign_id:string;title:string;status:string;due_date:string|null;owner:string|null;objective:string|null;hypothesis:string|null;industry:string|null;geography:string|null;created_at?:string|null;updated_at?:string|null}
export type Task={client_id:number;campaign_id:string;record_id:string;title:string;status:string;due_date:string|null;owner:string|null;stage:string|null}
export type Meeting={assigned?:number;assignment_version?:number|null;assignment_updated_at?:string|null;followup_state?:string|null;response_id:number;client_id:number;client_name:string;company:string|null;contact_number?:string|null;date_ct:string;time_ct:string|null;pm:string;approval:string;outcome:string;client_no_show?:number|null;rebooking_needed?:number|null;outcome_source:string;rating:number|null;invite_confirmation?:string;call_confirmation?:string;followup_count?:number;reschedule_count?:number;next_followup?:string|null;prospect_name?:string|null;prospect_title?:string|null;prospect_email?:string|null;sdr_name?:string|null;recorded_sdr_email?:string|null;recorded_atl?:string|null;recorded_tl?:string|null;prospect_rsvp?:string|null;client_rsvp?:string|null;sdr_update?:string|null;viktor_update?:string|null;readiness?:string|null;conflict?:string|null;last_call_at?:string|null;last_call_notes?:string|null;confirmation_at?:string|null;viktor_at?:string|null;prospect_rsvp_at?:string|null;client_rsvp_at?:string|null;original_date?:string|null;reschedule_reason?:string|null;material?:string|null;commodity_offered?:string|null;specific_part?:string|null;volume?:string|null;urgency?:string|null;prospect_attendance?:string|null;client_attendance?:string|null;pm_notes?:string|null;legacy_confirmation?:string|null;sdr_rating?:number|null;tl_rating?:number|null}
export type Target={client_id:number;target_qbos:number|null;actual:number;version:number}
export type Evidence={response_id:number;client_id:number;company:string|null;qbo:string;booked_date:string|null;achievement_date:string|null;approval:string;eligible:number}
export type Workbook={workbook_id:number|null;client_id:number|null;workbook_name:string|null;processed_at:string|null;total_rows:number|null;sharing_status:string|null;verification_status:string|null}
export type Portfolio={ok:true;from:string;to:string;today:string;generated_at:string;prior_from:string;prior_to:string;meeting_from:string;meeting_to:string;clients:Client[];assignments:Assignment[];people?:PortfolioPerson[];lines?:PortfolioLine[];qbos:Production[];prior_qbos:Production[];bookings:Booking[];prior_bookings:Booking[];outcomes:Outcome[];prior_outcomes:Outcome[];trend:Production[];trend_from:string;campaigns:Campaign[];tasks:Task[];meetings:Meeting[];meeting_truncated:boolean;targets:Target[]|null;target_month:string|null;evidence:Evidence[];evidence_truncated:boolean;excluded_qbos:number;workbooks?:Workbook[]|null}
/** Register label: a client no-show is a Show for the SDR, marked for rebooking. */
export const meetingOutcomeLabel=(m:Pick<Meeting,'outcome'|'client_no_show'|'rebooking_needed'>)=>m.rebooking_needed?'Show (client absent): rebooking needed':m.client_no_show&&m.outcome==='Show'?'Show (client absent)':m.outcome??null
const total=<T>(items:T[],f:(r:T)=>number)=>items.reduce((n,r)=>n+f(r),0)
export const openTask=(t:Task)=>!['COMPLETED','CANCELLED','CANCELED'].includes(t.status)
export function campaignProgress(d:Portfolio,c:Campaign){const tasks=d.tasks.filter(t=>t.client_id===c.client_id&&t.campaign_id===c.campaign_id);return {tasks,done:tasks.filter(t=>t.status==='COMPLETED').length,overdue:tasks.filter(t=>openTask(t)&&t.due_date!==null&&t.due_date<d.today).length,blocked:tasks.filter(t=>t.status==='BLOCKED').length}}
export function cohort(production:Production[],bookings:Booking[],outcomes:Outcome[]){
 const qbos=total(production,x=>x.qbos),meetings=total(production,x=>x.approved_meetings),nda=total(production,x=>x.ndas),rfq=total(production,x=>x.rfqs)
 const booked=total(bookings,x=>x.booked),approved=total(bookings,x=>x.approved),rejected=total(bookings,x=>x.rejected)
 const clientNoShows=total(outcomes,x=>Number(x.client_no_shows??0)),rebookingsNeeded=total(outcomes,x=>Number(x.rebookings_needed??0))
 const scheduled=total(outcomes,x=>x.n),shows=total(outcomes.filter(x=>x.outcome==='Show'),x=>x.n),noShows=total(outcomes.filter(x=>x.outcome==='No Show'),x=>x.n),cancelled=total(outcomes.filter(x=>x.outcome==='Cancelled'),x=>x.n)
 return {qbos,meetings,nda,rfq,booked,approved,rejected,pending:Math.max(0,booked-approved-rejected),scheduled,shows,noShows,clientNoShows,rebookingsNeeded,cancelled,other:Math.max(0,scheduled-shows-noShows-cancelled),approvalRate:percentage(approved,approved+rejected),showRate:percentage(shows,shows+noShows),cancellationRate:percentage(cancelled,scheduled)}
}
export function clientStats(d:Portfolio,ids:number[]){
 const scope=new Set(ids),filter=<T extends {client_id:number}>(v:T[])=>v.filter(x=>scope.has(x.client_id))
 const current=cohort(filter(d.qbos),filter(d.bookings),filter(d.outcomes)),prior=cohort(filter(d.prior_qbos),filter(d.prior_bookings),filter(d.prior_outcomes))
 const weekdays=weekdayCount(d.from,d.to),priorDays=weekdayCount(d.prior_from,d.prior_to),pace=weekdays?current.qbos/weekdays:null,priorPace=priorDays?prior.qbos/priorDays:null
 const targetRows=d.targets?filter(d.targets):null,configured=targetRows?.filter(x=>x.target_qbos!==null)??[],target=targetRows&&ids.length>0&&configured.length===ids.length?total(configured,x=>x.target_qbos??0):null
 const targetActual=target!==null?total(configured,x=>x.actual):null
 const month=d.target_month,last=month?new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10):null
 const monthThrough=last&&last<d.today?last:d.today
 const elapsed=month?weekdayCount(month+'-01',monthThrough):0,remaining=last?weekdayCount(dayOffset(monthThrough,1),last):0
 const required=target!==null&&targetActual!==null&&remaining?Math.max(0,target-targetActual)/remaining:null
 const projection=month===d.today.slice(0,7)&&targetActual!==null&&last&&elapsed?targetActual/elapsed*weekdayCount(month+'-01',last):null
 const campaigns=filter(d.campaigns),tasks=filter(d.tasks),overdue=tasks.filter(t=>openTask(t)&&t.due_date!==null&&t.due_date<d.today).length,blocked=tasks.filter(t=>t.status==='BLOCKED').length
 return {current,prior,weekdays,priorDays,pace,priorPace,change:growth(current.qbos,prior.qbos),target,targetActual,targetSourceAvailable:targetRows!==null&&month!==null,targetCoverage:configured.length,required,projection,remaining,achievement:target!==null&&targetActual!==null?percentage(targetActual,target):null,campaigns:campaigns.length,live:campaigns.filter(c=>c.status==='LIVE').length,overdue,blocked}
}
export type Stats=ReturnType<typeof clientStats>
/** Provisional explainable review signals; no composite score or causal inference.
 * Compare pace only when both periods have >=5 weekdays and >=5 prior QBOs.
 * Rate alerts require at least five observations in the relevant denominator. */
export function health(s:Stats){
 const reasons:string[]=[],positive:string[]=[],c=s.current,p=s.prior
 let severe=false
 if(s.pace!==null&&s.priorPace!==null&&s.weekdays>=5&&s.priorDays>=5&&p.qbos>=5&&s.priorPace>0){
  const drop=1-s.pace/s.priorPace
  if(drop>=.3){reasons.push('QBO pace fell at least 30%');if(drop>=.5)severe=true}
  else if(drop<=-.2)positive.push('QBO pace improved at least 20%')
 }
 if(c.approved+c.rejected>=5&&c.approvalRate!==null&&c.approvalRate<70)reasons.push('Approval below 70% (at least 5 decisions)')
 if(c.scheduled>=5&&c.cancellationRate!==null&&c.cancellationRate>=25){reasons.push('Cancellation at least 25% (at least 5 approved scheduled meetings)');if(c.cancellationRate>=40)severe=true}
 if(c.shows+c.noShows>=5&&c.showRate!==null&&c.showRate<60)reasons.push('Show rate below 60% (at least 5 outcomes)')
 if(c.clientNoShows)reasons.push(c.clientNoShows+(c.clientNoShows===1?' client no-show':' client no-shows')+(c.rebookingsNeeded?' ('+c.rebookingsNeeded+' rebooking'+(c.rebookingsNeeded===1?'':'s')+' needed)':''))
 if(s.weekdays>=5&&c.qbos===0)reasons.push('No qualifying QBOs in at least 5 weekdays')
 if(s.target!==null&&s.targetActual!==null&&s.target>0&&s.projection!==null&&s.weekdays>=5&&s.projection<s.target*.8)reasons.push('Projected monthly production below 80% of target')
 if(s.blocked)reasons.push(s.blocked+' blocked campaign tasks')
 if(s.overdue)reasons.push(s.overdue+' overdue campaign tasks')
 if(c.approved+c.rejected>=5&&c.approvalRate!==null&&c.approvalRate>=90)positive.push('Approval at least 90%')
 if(c.shows+c.noShows>=5&&c.showRate!==null&&c.showRate>=80)positive.push('Show rate at least 80%')
 if(s.target!==null&&s.target>0&&s.targetActual!==null&&s.targetActual>=s.target)positive.push('Monthly target achieved')
 const sufficient=s.weekdays>=5||c.approved+c.rejected>=5||c.scheduled>=5||c.shows+c.noShows>=5
 return {status:severe||reasons.length>=3?'At risk':reasons.length?'Watch':positive.length?'Strong':sufficient?'Stable':'Insufficient data',reasons,positive}
}
export function trendSeries(d:Portfolio,id:number){
 const list:{month:string;qbos:number;meetings:number;nda:number;rfq:number}[]=[]
 const start=new Date(d.trend_from+'T00:00:00Z')
 for(let i=0;i<6;i++){const m=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+i,1)).toISOString().slice(0,7);const rows=d.trend.filter(x=>x.client_id===id&&x.month===m);list.push({month:m,qbos:total(rows,x=>x.qbos),meetings:total(rows,x=>x.approved_meetings),nda:total(rows,x=>x.ndas),rfq:total(rows,x=>x.rfqs)})}
 return list
}

export type AccountScope={clients:number[];atl:string;tl:string;apm:string;coe:string;health:string;target:string;campaign:string}
export const emptyAccountScope=():AccountScope=>({clients:[],atl:'',tl:'',apm:'',coe:'',health:'',target:'',campaign:''})
/** Only use explicit current assignments and unique verified typed reporting
 * relationships. No inference of employee contribution or ownership history. */
export function accountMembership(d:Portfolio,id:number){
 const active=new Map((d.people||[]).map(p=>[p.user_id,p]))
 const assignments=d.assignments.filter(a=>a.client_id===id&&a.user_id!==undefined&&active.has(a.user_id))
 const atl=[...new Set(assignments.filter(a=>a.responsibility==='ATL'&&active.get(a.user_id!)?.role==='ATL').map(a=>a.user_id!))]
 const tl=[...new Set(atl.flatMap(a=>{const managers=[...new Set((d.lines||[]).filter(l=>l.user_id===a&&l.relation_scope==='ATL_TL'&&active.get(l.manager_user_id)?.role==='TL').map(l=>l.manager_user_id))];return managers.length===1?managers:[]}))]
 return {atl,tl,apm:[...new Set(assignments.filter(a=>a.responsibility==='APM'&&active.get(a.user_id!)?.role==='APM').map(a=>a.user_id!))],coe:[...new Set(assignments.filter(a=>a.responsibility==='COE'&&['COE','COE_ATL','COE_TL'].includes(active.get(a.user_id!)?.role||'')).map(a=>a.user_id!))]}
}
export function deliveryOutlook(s:Stats){
 if(!s.targetSourceAvailable)return 'Not assessed'
 if(s.target===null||s.targetActual===null)return 'No target'
 if(s.targetActual>=s.target)return 'Achieved'
 if(s.projection===null)return 'Not assessed'
 return s.projection>=s.target?'On track':'Behind pace'
}
export function accountScopeIds(d:Portfolio,scope:AccountScope){
 const matches=(value:string,ids:number[])=>!value||(value==='unassigned'?ids.length===0:ids.includes(Number(value)))
 return d.clients.filter(c=>{const id=c.client_id,m=accountMembership(d,id),s=clientStats(d,[id])
 return (!scope.clients.length||scope.clients.includes(id))&&matches(scope.atl,m.atl)&&matches(scope.tl,m.tl)&&matches(scope.apm,m.apm)&&matches(scope.coe,m.coe)&&(!scope.health||health(s).status===scope.health)&&(!scope.target||deliveryOutlook(s)===scope.target)&&(!scope.campaign|| (scope.campaign==='none'?!d.campaigns.some(x=>x.client_id===id):d.campaigns.some(x=>x.client_id===id&&x.status===scope.campaign)))
 }).map(c=>c.client_id)
}
export function accountDistribution(d:Portfolio,ids:number[]){
 const unique=[...new Set(ids)],stats=unique.map(id=>({id,s:clientStats(d,[id])})),productive=stats.filter(x=>x.s.current.qbos>0).length,totalQbos=total(stats,x=>x.s.current.qbos),topFive=total([...stats].sort((a,b)=>b.s.current.qbos-a.s.current.qbos).slice(0,5),x=>x.s.current.qbos)
 return {productive,zero:unique.length-productive,coverage:percentage(productive,unique.length),concentration:percentage(topFive,totalQbos),unassigned:unique.filter(id=>accountMembership(d,id).atl.length===0).length,delivery:stats.map(x=>({id:x.id,outlook:deliveryOutlook(x.s)}))}
}

/** Preserve unknown category totals instead of converting missing evidence to zero. */
export function sumLabels<T>(rows:readonly T[],label:(r:T)=>string,value:(r:T)=>number|null):{label:string;value:number|null}[]{const m=new Map<string,number|null>();for(const r of rows){const k=label(r),v=value(r),old=m.get(k);m.set(k,v===null||old===null?null:(old??0)+v)}return [...m].map(([label,value])=>({label,value})).sort((a,b)=>(b.value??-1)-(a.value??-1)||a.label.localeCompare(b.label))}
