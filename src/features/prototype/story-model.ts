/** OG 3.0 narrative derives facts from the existing read-only role projection. */
import {ROLES,periodScope,clientScope,production,choosePerspective,type Person,type Line,type Assignment,type Qbo} from './role-model.ts'
import type {DatedRole,DatedLine} from './dated-membership.ts'
import {dateOffset,percentage} from './presentation.ts'
import {prototypePathForStory} from './story-paths.ts'
export type Client={client_id:number;client_name:string}
export type Campaign={client_id:number;campaign_id:string;title:string;status:string;due_date:string|null;owner:string|null;objective:string|null;hypothesis:string|null;industry:string|null;geography:string|null}
export type Task={client_id:number;campaign_id:string;record_id:string;title:string;status:string;due_date:string|null;owner_user_id:number|null;owner:string|null;stage:string|null}
export type Meeting={response_id:number;client_id:number|null;client_name:string;company:string|null;date_ct:string;time_ct:string|null;pm_user_id:number|null;pm:string;approval:string;outcome:string;outcome_source:string;rating:number|null}
export type Book={workbook_id:number|null;client_id:number|null;client_name:string|null;workbook_name:string|null;processed_at:string|null;total_rows:number|null;sharing_status:string|null;verification_status:string|null}
export type Delivery={client_id:number;client_name:string;next_due:string|null}
export type Followup={response_id:number;client_id:number|null;client_name:string;company:string|null;owner_user_id:number;due_at:string}
export type StoryData={ok:true;from:string;to:string;today:string;generated_at:string;viewer_user_id:number|null;people:Person[];lines:Line[];dated_roles?:DatedRole[]|null;dated_lines?:DatedLine[]|null;clients:Client[];assignments:Assignment[];qbos:Qbo[];followups:Followup[];meetings:Meeting[];campaigns:Campaign[];tasks:Task[];workbooks:Book[]|null;delivery:Delivery[]|null;qbo_truncated:boolean;meeting_truncated:boolean;followup_truncated:boolean}
export const INTENTIONS=['Today','Work','Clients','Performance','Intelligence'] as const
export type Intention=typeof INTENTIONS[number]
export function storyRoute(pathname:string):{section:Intention;clientId:number|null}|null{
 const path=prototypePathForStory(pathname).replace(/\/+$/,'').toLowerCase()
 if(path==='/prototype')return {section:'Today',clientId:null}
 for(const section of INTENTIONS)if(path==='/prototype/'+section.toLowerCase())return {section,clientId:null}
 const m=/^\/prototype\/clients\/([1-9]\d*)$/.exec(path)
 if(m&&Number.isSafeInteger(Number(m[1])))return {section:'Clients',clientId:Number(m[1])}
 return null
}
export const dateIn=(s:string|null,from:string,to:string)=>!!s&&s.slice(0,10)>=from&&s.slice(0,10)<=to
export type Priority={key:string;kind:'Follow-up'|'Review'|'Meeting'|'Delivery'|'Campaign';title:string;detail:string;clientId:number|null;when:string;source:string;priority:number;urgent:boolean}
export function perspective(d:StoryData,requested:string|null,person:string|null){
 const viewer=d.people.find(p=>p.user_id===d.viewer_user_id)
 const role=requested==='business'?null:ROLES.find(r=>r.code===requested)||ROLES.find(r=>r.code===viewer?.role)||null
 const selected=role?choosePerspective(d.people,role,d.viewer_user_id,person):null
 const ids=role?periodScope(role,d,selected):new Set(d.people.map(p=>p.user_id))
 const actor=d.people.find(p=>p.user_id===selected)
 return {role,selected,ids,actor,viewer,self:!!actor&&actor.user_id===d.viewer_user_id}
}
export type Perspective=ReturnType<typeof perspective>
const nameOf=(d:StoryData,id:number|null)=>d.clients.find(c=>c.client_id===id)?.client_name||'Unresolved client'
export const openTask=(t:Task)=>t.status!=='COMPLETED'
const roleLink=(p:Perspective,days:number|'lastMonth')=>p.role?'/prototype/'+p.role.path+'?days='+days+'&person='+(p.selected??'all'):'/prototype/Explore'
const byPriority=(a:Priority,b:Priority)=>a.priority-b.priority||a.when.localeCompare(b.when)||a.key.localeCompare(b.key)
export function deriveStory(d:StoryData,p:Perspective,days:number|'lastMonth'){
 const ids=p.ids,role=p.role,all=!role,personOutput=role?.group==='SDR'
 const assigned=role?clientScope(role,ids,d.assignments):new Set(d.clients.map(c=>c.client_id))
 const prod=production(d.qbos,ids,d.from,d.to)
 const ownedTasks=d.tasks.filter(t=>all||(t.owner_user_id!==null&&ids.has(t.owner_user_id)))
 const assignedMeetings=d.meetings.filter(m=>all||(m.pm_user_id!==null&&ids.has(m.pm_user_id)))
 const context=new Set(assigned)
 if(role?.group==='SDR')for(const r of prod.matched)if(r.client_id!==null)context.add(r.client_id)
 if(role?.code==='PM')for(const m of assignedMeetings)if(m.client_id!==null)context.add(m.client_id)
 for(const t of ownedTasks)context.add(t.client_id)
 // Keep scope labels honest: observed clients are context, not inferred ownership.
 const clientIds=new Set(d.clients.filter(c=>context.has(c.client_id)).map(c=>c.client_id))
 const accountQbos=d.qbos.filter(q=>q.client_id!==null&&clientIds.has(q.client_id))
 const records=all?d.qbos:personOutput?prod.matched:accountQbos
 const meetings=all||role?.code==='PM'?assignedMeetings:d.meetings.filter(m=>m.client_id!==null&&clientIds.has(m.client_id))
 const todayMeetings=meetings.filter(m=>m.date_ct===d.today)
 const unassigned=(all||role?.code==='PM')?d.meetings.filter(m=>m.approval==='Approved'&&m.pm_user_id===null&&dateIn(m.date_ct,d.today,dateOffset(d.today,6))&&!['Cancelled','Rescheduled'].includes(m.outcome)):[]
 const outcomeReviews=(all||role?.group==='APM')?meetings.filter(m=>m.approval==='Approved'&&m.date_ct<d.today&&dateIn(m.date_ct,d.from,d.to)&&m.outcome==='Pending / other'):[]
 const upcoming=meetings.filter(m=>dateIn(m.date_ct,d.today,dateOffset(d.today,6)))
 const bookRecords=d.workbooks?.filter(w=>w.client_id!==null&&clientIds.has(w.client_id)&&dateIn(w.processed_at,d.from,d.to))??null
 const deliveries=d.delivery?.filter(x=>clientIds.has(x.client_id))??null
 const followups=d.followups.filter(f=>all||ids.has(f.owner_user_id))
 const due=followups.filter(f=>Number.isFinite(Date.parse(f.due_at))&&Date.parse(f.due_at)<=Date.parse(d.generated_at))
 const reviews=prod.bookings.filter(q=>q.approval_status==='PENDING')
 const tasks=ownedTasks.filter(openTask)
 const priority:Priority[]=[]
 if(all||personOutput){
  for(const f of followups){
   const now=due.includes(f)
   priority.push({key:'f'+f.response_id,kind:'Follow-up',title:f.company||f.client_name,detail:'Recorded pending SDR follow-up · '+f.client_name+' · #'+f.response_id,clientId:f.client_id,when:f.due_at,source:roleLink(p,days),priority:now?0:4,urgent:now})
  }
  if(all||role?.kind==='lead')for(const q of (all?d.qbos.filter(q=>q.qbo==='Meeting'&&dateIn(q.booked_date,d.from,d.to)&&q.approval_status==='PENDING'):reviews))priority.push({key:'r'+q.response_id,kind:'Review',title:q.company||q.client_name,detail:'Recorded pending approval · '+q.client_name+' · #'+q.response_id,clientId:q.client_id,when:q.booked_date||'',source:all?'/prototype/Explore':roleLink(p,days),priority:1,urgent:true})
 }
 for(const m of unassigned)priority.push({key:'assign'+m.response_id,kind:'Meeting',title:m.company||m.client_name,detail:'Approved meeting awaiting recorded PM assignment · '+m.client_name+' · #'+m.response_id,clientId:m.client_id,when:m.date_ct+'T'+(m.time_ct||'99:99'),source:'/prototype/PM/ClientManagement/Meetings?from='+m.date_ct+'&to='+m.date_ct,priority:1,urgent:true})
 for(const m of outcomeReviews)priority.push({key:'outcome'+m.response_id,kind:'Meeting',title:m.company||m.client_name,detail:'Past approved meeting with pending / other recorded outcome · '+m.client_name+' · #'+m.response_id,clientId:m.client_id,when:m.date_ct+'T'+(m.time_ct||'99:99'),source:'/prototype/PM/ClientManagement/Meetings?from='+m.date_ct+'&to='+m.date_ct,priority:1,urgent:true})
 if(all||role?.group==='APM')for(const m of upcoming.filter(m=>!unassigned.some(x=>x.response_id===m.response_id)))priority.push({key:'m'+m.response_id,kind:'Meeting',title:m.company||m.client_name,detail:m.client_name+' · '+m.pm+' · '+m.approval+' · #'+m.response_id,clientId:m.client_id,when:m.date_ct+'T'+(m.time_ct||'99:99'),source:'/prototype/PM/ClientManagement/Meetings?from='+m.date_ct+'&to='+m.date_ct,priority:m.date_ct===d.today?2:5,urgent:m.date_ct===d.today})
 if(all||role?.group==='COE'||role?.code==='APM')for(const x of deliveries||[])if(x.next_due&&dateIn(x.next_due,d.today,dateOffset(d.today,6)))priority.push({key:'d'+x.client_id,kind:'Delivery',title:x.client_name,detail:'Recorded delivery date; completion not inferred',clientId:x.client_id,when:x.next_due,source:'/prototype/COEOps',priority:x.next_due===d.today?2:5,urgent:x.next_due===d.today})
 for(const t of tasks){
  const urgent=t.status==='BLOCKED'||!!t.due_date&&t.due_date<=d.today
  priority.push({key:'t'+t.record_id,kind:'Campaign',title:t.title,detail:nameOf(d,t.client_id)+' · '+(t.stage||'Stage not recorded')+' · '+t.status.replaceAll('_',' ').toLowerCase()+(t.owner?' · '+t.owner:''),clientId:t.client_id,when:t.due_date||'',source:'/prototype/Campaigns?campaign='+encodeURIComponent(t.campaign_id),priority:urgent?1:6,urgent})
 }
 const work=priority.sort(byPriority),metrics=measure(d,records,meetings,bookRecords)
 return {role,clientIds,assigned,records,meetings,todayMeetings,upcoming,unassigned,outcomeReviews,books:bookRecords,deliveries,due,followups,reviews,tasks,work,urgent:work.filter(x=>x.urgent),metrics,recorded:personOutput?prod.recorded:null,directory:personOutput?prod.directory:null,source:roleLink(p,days)}
}
export function measure(d:StoryData,records:Qbo[],meetings:Meeting[],books:Book[]|null){
 const earned=records.filter(q=>q.eligible===1),bookings=records.filter(q=>q.qbo==='Meeting'&&dateIn(q.booked_date,d.from,d.to)),approved=bookings.filter(q=>q.approval==='Approved').length,rejected=bookings.filter(q=>q.approval==='Rejected').length,decisionPending=bookings.filter(q=>q.approval==='Decision Pending').length
 const history=meetings.filter(m=>m.approval==='Approved'&&dateIn(m.date_ct,d.from,d.to)),shows=history.filter(m=>m.outcome==='Show').length,noShows=history.filter(m=>m.outcome==='No Show').length
 return {earned,bookings,approved,rejected,decisionPending,pending:bookings.length-approved-rejected-decisionPending,approvalRate:percentage(approved,approved+rejected),shows,noShows,other:history.length-shows-noShows,showRate:percentage(shows,shows+noShows),rows:books&&!books.some(b=>b.total_rows===null)?books.reduce((s,b)=>s+(b.total_rows||0),0):null,workbooks:books?.length??null,nda:earned.filter(q=>q.qbo==='NDA').length,rfq:earned.filter(q=>q.qbo==='RFQ').length,meetingQbos:earned.filter(q=>q.qbo==='Meeting').length}
}
export function clientStory(d:StoryData,id:number){
 const client=d.clients.find(c=>c.client_id===id)
 if(!client)return null
 const assignments=d.assignments.filter(a=>a.client_id===id),campaigns=d.campaigns.filter(c=>c.client_id===id),tasks=d.tasks.filter(t=>t.client_id===id),records=d.qbos.filter(q=>q.client_id===id),meetings=d.meetings.filter(m=>m.client_id===id),books=d.workbooks?.filter(b=>b.client_id===id&&dateIn(b.processed_at,d.from,d.to))??null,delivery=d.delivery?.find(x=>x.client_id===id)
 const metrics=measure(d,records,meetings,books)
 const events=[
  ...metrics.earned.filter(q=>q.achievement_date).map(q=>({id:'q'+q.response_id,date:q.achievement_date!,type:'Production',title:q.qbo+' QBO · #'+q.response_id,detail:q.company||'Prospect company not recorded'})),
  ...(books||[]).filter(b=>b.processed_at).map((b,i)=>({id:'b'+(b.workbook_id??i),date:b.processed_at!.slice(0,10),type:'Research',title:b.workbook_name||'Completed workbook',detail:(b.total_rows??'Unknown')+' prepared rows'})),
  ...meetings.filter(m=>dateIn(m.date_ct,d.from,d.to)&&m.approval==='Approved'&&['Show','No Show'].includes(m.outcome)).map(m=>({id:'m'+m.response_id,date:m.date_ct,type:'Meeting',title:m.outcome+' · #'+m.response_id,detail:m.outcome_source+' · scheduled CT date'}))
 ].sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id))
 return {client,assignments,campaigns,tasks,records,meetings,books,delivery,metrics,events}
}
export function dailySummary(d:StoryData,p:Perspective,story:ReturnType<typeof deriveStory>){
 const role=p.role
 if(!role)return story.urgent.length+' recorded work items need attention or are scheduled today across the selected business scope.'
 if(role.code==='SDR')return story.due.length+' recorded follow-ups are due now. '+story.metrics.earned.length+' qualifying QBOs are matched to this perspective in the selected period.'
 if(role.group==='SDR')return story.reviews.length+' booked meetings are awaiting review in the selected period. '+story.due.length+' recorded follow-ups are due in the current reporting scope.'
 if(role.group==='COE')return story.clientIds.size+' clients are in current assignment scope. '+(story.deliveries===null?'Delivery dates are unavailable.':story.deliveries.filter(x=>x.next_due&&dateIn(x.next_due,d.today,dateOffset(d.today,6))).length+' recorded delivery dates fall in the next seven days.')
 if(role.code==='PM')return story.todayMeetings.length+' assigned meetings are scheduled today in Central Time. '+story.tasks.length+' explicitly owned campaign tasks remain open.'
 return story.assigned.size+' clients are currently assigned to this perspective. '+story.todayMeetings.length+' meetings are scheduled for those accounts or recorded context today.'
}

/** Nonexclusive, deterministic observations; not an inferred health or churn score. */
export function clientHealth(d:StoryData,c:NonNullable<ReturnType<typeof clientStory>>){
 const labels:string[]=[]
 if(c.metrics.earned.length)labels.push('Commercial activity')
 if(c.books?.length)labels.push('Research active')
 if(c.campaigns.some(x=>x.status==='LIVE'))labels.push('Campaign active')
 if(c.tasks.some(t=>t.status==='BLOCKED'||(openTask(t)&&!!t.due_date&&t.due_date<d.today)))labels.push('Needs attention')
 if(!c.metrics.earned.length&&!d.qbo_truncated)labels.push('No qualifying QBO recorded in period')
 if(d.qbo_truncated||d.meeting_truncated||c.books===null)labels.push('Incomplete evidence')
 return labels.length?labels:['No recorded activity in selected sources']
}
export function achievementHighlights(d:StoryData,p:Perspective,s:ReturnType<typeof deriveStory>){
 const by=new Map<number,{dates:Set<string>;total:number;recorded:number}>()
 if(d.qbo_truncated||p.role&&p.role.group!=='SDR')return []
 for(const q of s.metrics.earned){if(q.sdr_user_id===null||!q.achievement_date||!dateIn(q.achievement_date,d.from,d.to)||!['RECORDED','CURRENT_DIRECTORY'].includes(q.sdr_evidence)||!p.ids.has(q.sdr_user_id))continue;const row=by.get(q.sdr_user_id)||{dates:new Set<string>(),total:0,recorded:0};row.total++;if(q.sdr_evidence==='RECORDED')row.recorded++;row.dates.add(q.achievement_date);by.set(q.sdr_user_id,row)}
 return [...by].flatMap(([userId,row])=>{const person=d.people.find(x=>x.user_id===userId&&x.role==='SDR');if(!person)return [];let best=0,streak=0,prev='';for(const day of [...row.dates].sort()){streak=prev&&dateOffset(prev,1)===day?streak+1:1;best=Math.max(best,streak);prev=day}return [{userId,name:person.display_name,total:row.total,recorded:row.recorded,bestStreak:best}]}).sort((a,b)=>b.total-a.total||b.bestStreak-a.bestStreak||a.name.localeCompare(b.name))
}
export function compareStoryPeriods(d:StoryData,p:Perspective,prior:StoryData){
 const days=Math.round((Date.parse(d.to)-Date.parse(d.from))/86400000)+1
 if(days<1||prior.to!==dateOffset(d.from,-1)||prior.from!==dateOffset(prior.to,1-days))return null
 const prev=perspective(prior,p.role?.code||'business',p.selected===null?'all':String(p.selected))
 if(p.role&&(!prev.role||prev.role.code!==p.role.code||prev.selected!==p.selected))return null
 const now=deriveStory(d,p,days).metrics,before=deriveStory(prior,prev,days).metrics
 return [{label:'Qualifying QBOs',current:d.qbo_truncated?null:now.earned.length,previous:prior.qbo_truncated?null:before.earned.length},{label:'Recorded meeting shows',current:d.meeting_truncated?null:now.shows,previous:prior.meeting_truncated?null:before.shows},{label:'Prepared rows (client context)',current:now.rows,previous:before.rows}]
}
