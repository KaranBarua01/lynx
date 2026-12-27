import {storyFollowupIndicator} from './story-sdr-workbench.ts'
import {projectRegisterResponsibility} from './meeting-responsibility.ts'
/** Read-only PM register projection. Only current-attempt, identity-matched evidence
 * drives call confirmation and RSVP. Raw journey/participant data never leaves this module. */
type Row=Record<string,unknown>
const clean=(v:unknown)=>typeof v==='string'?v.trim():''
const obj=(v:unknown):Row=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:{}
const stamp=(v:unknown)=>Date.parse(clean(v))
const statusLabels:Record<string,string>={CONFIRMED:'Confirmed',DECLINED:'Declined',CANCELLED:'Cancelled',NO_ANSWER:'No answer',DNP:'No answer',CALLBACK_REQUESTED:'Callback requested',RESCHEDULE_REQUESTED:'Reschedule requested',OTHER:'Other update',ACCEPTED:'Accepted',NO_RSVP:'No response',TENTATIVE:'Tentative',UNKNOWN:'Unknown',MIXED:'Mixed responses',CONFLICT:'Conflicting responses',CANNOT_ATTEND:'Cannot attend',CANCEL_REQUESTED:'Cancellation requested',RESCHEDULED:'Rescheduled',SENT:'Sent',REPLY_RECEIVED:'Reply received',INFORMATION_SHARED:'Information shared',FAILED:'Failed',UNVERIFIED:'Unverified',CONFLICT_REVIEW:'Review required',RESOLVED:'Resolved',CORRECTED:'Corrected',INVITED:'Invited',SKIPPED:'Skipped'}
const label=(v:unknown)=>statusLabels[clean(v).toUpperCase()]||null
const bounded=(v:unknown,n=1000)=>clean(v).slice(0,n)||null
const parse=(v:unknown):unknown=>{try{return typeof v==='string'?JSON.parse(v):v}catch{return null}}
const latest=(events:Row[])=>events.reduce<Row|undefined>((last,e)=>!last||stamp(e.happened_at_utc)>=stamp(last.happened_at_utc)?e:last,undefined)
const validSlot=(v:unknown)=>{
 const s=clean(v).replace(' ','T')
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?$/.test(s))return null
 const d=new Date(s+'+05:30')
 return Number.isFinite(d.getTime())?d.toISOString():null
}
const negative=(v:unknown)=>['DECLINED','CANCELLED','RESCHEDULE_REQUESTED','CANNOT_ATTEND','CANCEL_REQUESTED'].includes(clean(v))
const decisive=(v:unknown)=>clean(v)==='CONFIRMED'||negative(v)
const attendance=(v:unknown)=>v===1?'Attended':v===0?'Did not attend':null
export function projectPmMeetingRegister(row:Row){
 const {_journey,_schedule_ist,_source_date,_last_reschedule,_legacy_confirmation,_prospect_showed,_client_showed,...visible}=row
 const raw=parse(_journey),key=validSlot(_schedule_ist)
 const all=(Array.isArray(raw)?raw:[]).map(x=>({origin:clean(obj(x).origin),data:obj(obj(x).data)}))
 const moves=all.filter(x=>['RESCHEDULED','QFR_SCHEDULE_OBSERVED'].includes(clean(x.data.event_type))&&Number.isFinite(stamp(x.data.happened_at_utc??x.data.observed_at_utc)))
 const lastMove=Math.max(0,...moves.map(x=>stamp(x.data.happened_at_utc??x.data.observed_at_utc)),Number.isFinite(stamp(obj(parse(_last_reschedule)).happened_at_utc))?stamp(obj(parse(_last_reschedule)).happened_at_utc):0)
 const sameId=(d:Row)=>String(d.meeting_id??d.response_id??'')===String(visible.response_id??'')
 const current=key?all.filter(x=>sameId(x.data)&&x.data.schedule_key===key&&x.data.history_only!==true&&Number.isFinite(stamp(x.data.happened_at_utc))&&stamp(x.data.happened_at_utc)>=lastMove):[]
 const sdrEvents=current.filter(x=>x.origin==='CHUCK_RUNTIME'&&x.data.event_type==='SDR_FOLLOWUP_UPDATE'&&!!label(x.data.status)).map(x=>x.data)
 const lastCall=latest(sdrEvents),decision=latest(sdrEvents.filter(e=>decisive(e.status)))
 const sdr=label(lastCall?.status)||'Not recorded'
 const call=label(decision?.status)||sdr
 const vk=current.map(x=>x.data).filter(e=>e.event_type==='VIKTOR_MEETING_UPDATE'&&e.source_system==='VIKTOR'&&e.actor_member_id==='U0C0FJBDRGC')
 const corrected=new Set(vk.filter(e=>e.category==='VERIFICATION'&&['CORRECTED','RESOLVED'].includes(clean(e.status))).map(e=>clean(e.correction_event_id)).filter(Boolean))
 const live=vk.filter(e=>!corrected.has(clean(e.external_event_id)))
 const snap=latest(current.map(x=>x.data).filter(e=>e.event_type==='VIKTOR_RSVP_SNAPSHOT'&&e.source_system==='VIKTOR'&&e.actor_member_id==='U0C0FJBDRGC'&&e.observation_basis==='SLACK_REPORTED'))
 const party=(name:'PROSPECT'|'CLIENT')=>{
  const fromSnap=obj(snap?.[name==='PROSPECT'?'prospect_rsvp':'client_rsvp'])
  const direct=latest(live.filter(e=>e.category==='INVITATION'&&(e.party===name||e.party==='BOTH')&&['ACCEPTED','DECLINED','NO_RSVP','TENTATIVE','UNKNOWN','INVITED','MIXED','CONFLICT'].includes(clean(e.status))))
  const useDirect=!!direct&&(!label(fromSnap.status)||!snap||stamp(direct.happened_at_utc)>=stamp(snap.happened_at_utc))
  const v=useDirect?direct?.status:fromSnap.status
  return {status:label(v)||'Not recorded',raw:clean(v),at:useDirect?bounded(direct?.happened_at_utc):label(v)?bounded(snap?.happened_at_utc):null}
 }
 const prospect=party('PROSPECT'),client=party('CLIENT')
 const action=latest(live.filter(e=>['MEETING','COMMUNICATION','VERIFICATION'].includes(clean(e.category))&&e.status!=='LINK_UPDATED'&&!!label(e.status)))
 const prospectMeeting=latest(live.filter(e=>e.category==='MEETING'&&['PROSPECT','BOTH'].includes(clean(e.party))&&decisive(e.status)))
 const conflict=(decision?.status==='CONFIRMED'&&(negative(prospect.raw)||negative(prospectMeeting?.status)))||(negative(decision?.status)&&prospectMeeting?.status==='CONFIRMED')||[prospect.raw,client.raw].some(v=>['MIXED','CONFLICT'].includes(v))||action?.status==='CONFLICT'||action?.status==='CONFLICT_REVIEW'
 const terminal=['Show','No Show','Cancelled','Declined'].includes(clean(visible.outcome))
 const readiness=terminal?'Outcome recorded':visible.approval!=='Approved'?'Awaiting approval':conflict?'Conflicting evidence':negative(decision?.status)||negative(prospect.raw)||negative(client.raw)||negative(prospectMeeting?.status)?'At risk':prospect.raw==='ACCEPTED'&&client.raw==='ACCEPTED'&&call==='Confirmed'?'Ready':prospect.status==='Not recorded'&&client.status==='Not recorded'&&sdr==='Not recorded'&&!action?'Unverified':'Needs attention'
 const firstMove=moves.slice().sort((a,b)=>stamp(a.data.happened_at_utc??a.data.observed_at_utc)-stamp(b.data.happened_at_utc??b.data.observed_at_utc))[0]?.data
 const old=obj(firstMove?.old)
 const lastReschedule=obj(parse(_last_reschedule))
 const originalDate=bounded(old.date??old.actual_date,30)||(!moves.length&&Number(visible.reschedule_count)===0?bounded(_source_date,30):null)
 const rsvpText=[prospect.status!=='Not recorded'?'Prospect: '+prospect.status:'',client.status!=='Not recorded'?'Client: '+client.status:'',action?(clean(action.party)&&action.party!=='BOTH'?clean(action.party).toLowerCase()+' ':'')+clean(action.category).toLowerCase()+': '+label(action.status):''].filter(Boolean).join(' · ')
 const lastVk=latest([...vk,...(snap?[snap]:[])])
 return {...visible,call_confirmation:call,sdr_update:sdr,prospect_rsvp:prospect.status,client_rsvp:client.status,
  readiness,conflict:conflict?'Conflicting evidence':null,viktor_update:rsvpText||'Not recorded',
  last_call_at:bounded(lastCall?.happened_at_utc),last_call_notes:bounded(lastCall?.notes,2000),
  confirmation_at:decision?.status==='CONFIRMED'?bounded(decision.happened_at_utc):null,viktor_at:bounded(lastVk?.happened_at_utc),
  prospect_rsvp_at:prospect.at,client_rsvp_at:client.at,original_date:originalDate,
  reschedule_reason:bounded(lastReschedule.reason??lastReschedule.notes,1000),
  prospect_attendance:attendance(_prospect_showed),client_attendance:attendance(_client_showed),
  legacy_confirmation:_legacy_confirmation===1?'Confirmed':null}
}


/** Shared manager/AM projection: canonical current-attempt evidence and actionable
 * SDR task state, derived together. Never return raw task payloads or owner IDs. */
export function projectUniversalMeetingRegister(row:Row,now=Date.now()):Row{
 const {_scheduled_actions_json,_owner_member_id,_am_id,_am_name,_am_ok,_client_am,_fallback_am,_delivery,...source}=row
 const meeting:Row=projectPmMeetingRegister(source)
 const owner=clean(_owner_member_id)
 const task=storyFollowupIndicator({approval:meeting.approval,outcome:meeting.outcome,followups:meeting.followup_count,_schedule_ist:source._schedule_ist,_scheduled_actions_json:owner?_scheduled_actions_json:null},owner||'__unresolved__',now)
 const confirmed=meeting.call_confirmation==='Confirmed'
 const adverse=['Declined','Cancelled','Reschedule requested','Cannot attend','Cancellation requested'].includes(clean(meeting.call_confirmation))
 const open=meeting.approval==='Approved'&&['Pending / other','Rescheduled'].includes(clean(meeting.outcome))
 return {...meeting,...projectRegisterResponsibility({_am_id,_am_name,_am_ok,_client_am,_fallback_am,_delivery},source._journey,open),
  followup_state:confirmed&&open&&task.followup_state!=='Meeting date passed'?'Call confirmed':task.followup_state,
  next_followup:confirmed||adverse||!owner?null:task.next_followup,
  due_today:confirmed||adverse||!owner?0:task.due_today,
  overdue:confirmed||adverse||!owner?0:task.overdue,
  upcoming_callback:confirmed||adverse||!owner?0:task.upcoming_callback,
  followup_exhausted:confirmed||adverse||!owner?0:task.followup_exhausted,
  awaiting_confirmation:open&&!confirmed&&!adverse?task.awaiting_confirmation:0,
  followup_unknown:owner?task.followup_unknown:1}
}

/** Structured operational facts are shared; private free-text fields remain AM-only
 * on the register. This is not an additional write or session authorization grant. */
export function restrictMeetingRegisterNotes(row:Row,includePrivateNotes:boolean):Row{
 if(includePrivateNotes)return row
 const {pm_notes,last_call_notes,reschedule_reason,assignment_version,assignment_updated_at,...safe}=row
 return safe
}
