import {useEffect,useRef,useState} from 'react'
import {DenseRegister,type Column,type RegisterRow} from './story-dense-register'
import type {Meeting} from './story-pm-model.ts'
import {formatMeetingClock,formatMeetingInstant} from '../../lib/meeting-time-display.ts'
import {meetingOutcomeLabel} from './meeting-outcome-label.ts'

/** One catalogue and display mapping for ATL, TL and AM/PM Story registers. */
export const meetingColumns:Column[]=[{"key":"id","label":"Response ID","width":112,"group":"Meeting"},{"key":"client","label":"Client","width":152,"group":"Meeting"},{"key":"company","label":"Prospect company","width":180,"group":"Meeting"},{"key":"date","label":"Meeting date CT","width":122,"group":"Meeting"},{"key":"time","label":"Time CT","width":100,"group":"Meeting"},{"key":"pm","label":"Assigned AM","width":144,"group":"Meeting"},{"key":"prospect_rsvp","label":"Prospect RSVP","width":128,"group":"Meeting"},{"key":"client_rsvp","label":"Client RSVP","width":128,"group":"Meeting"},{"key":"call","label":"SDR confirmation","width":150,"group":"Meeting"},{"key":"outcome","label":"Meeting outcome","width":138,"group":"Meeting"},{"key":"prospect_name","label":"Prospect name","width":175,"group":"Prospect information"},{"key":"prospect_title","label":"Designation","width":180,"group":"Prospect information"},{"exportable":false,"key":"prospect_email","label":"Prospect email","width":220,"group":"Prospect information"},{"exportable":false,"key":"contact_number","label":"Mobile / contact number","width":165,"group":"Prospect information"},{"key":"sdr_name","label":"SDR name","width":160,"group":"SDR ownership"},{"key":"recorded_sdr_email","label":"Recorded SDR email","width":210,"group":"SDR ownership"},{"key":"recorded_atl","label":"Recorded ATL / cluster","width":170,"group":"SDR ownership"},{"key":"recorded_tl","label":"Recorded TL","width":150,"group":"SDR ownership"},{"key":"last_call_at","label":"Last follow-up (CT)","width":175,"group":"Follow-up intelligence"},{"key":"sdr_update","label":"Latest SDR update","width":155,"group":"Follow-up intelligence"},{"key":"last_call_notes","label":"SDR notes","width":300,"group":"Follow-up intelligence"},{"key":"followups","label":"Recorded follow-ups","width":150,"group":"Follow-up intelligence"},{"key":"followup_state","label":"Follow-up status","width":170,"group":"Follow-up intelligence"},{"key":"next","label":"Next SDR follow-up (CT)","width":185,"group":"Follow-up intelligence"},{"key":"readiness","label":"Meeting readiness","width":160,"group":"Meeting intelligence"},{"key":"conflict","label":"Conflicting evidence","width":175,"group":"Meeting intelligence"},{"key":"viktor_update","label":"Latest Viktor update","width":300,"group":"Meeting intelligence"},{"key":"viktor_at","label":"Viktor observation (CT)","width":180,"group":"Meeting intelligence"},{"key":"confirmation_at","label":"Last confirmation (CT)","width":180,"group":"Meeting intelligence"},{"key":"prospect_rsvp_at","label":"Prospect RSVP observation (CT)","width":200,"group":"Meeting intelligence"},{"key":"client_rsvp_at","label":"Client RSVP observation (CT)","width":200,"group":"Meeting intelligence"},{"key":"invite","label":"Legacy invite acceptance","width":175,"group":"Meeting intelligence"},{"key":"legacy_confirmation","label":"Stored confirmation flag","width":175,"group":"Meeting intelligence"},{"key":"original_date","label":"Original meeting date (recorded)","width":205,"group":"Rescheduling"},{"key":"reschedules","label":"Recorded reschedules","width":165,"group":"Rescheduling"},{"key":"reschedule_reason","label":"Reschedule reason","width":260,"group":"Rescheduling"},{"key":"sdr_rating","label":"SDR rating","width":110,"group":"Quality"},{"key":"tl_rating","label":"TL rating","width":110,"group":"Quality"},{"key":"rating","label":"AM rating","width":110,"group":"Quality"},{"key":"approval","label":"Approval status","width":150,"group":"Quality"},{"key":"material","label":"Material","width":155,"group":"Commercial intelligence"},{"key":"commodity_offered","label":"Commodity","width":175,"group":"Commercial intelligence"},{"key":"specific_part","label":"Specific part","width":210,"group":"Commercial intelligence"},{"key":"volume","label":"Volume","width":130,"group":"Commercial intelligence"},{"key":"urgency","label":"Urgency","width":135,"group":"Commercial intelligence"},{"key":"prospect_attendance","label":"Prospect attendance","width":170,"group":"Meeting outcome"},{"key":"client_attendance","label":"Client attendance","width":170,"group":"Meeting outcome"},{"key":"responsible_am","label":"Responsible AM","width":160,"group":"Meeting outcome"},{"key":"responsibility_source","label":"Assignment source","width":165,"group":"Meeting outcome"},{"key":"outcome_reminder","label":"Outcome reminder","width":150,"group":"Meeting outcome"},{"key":"last_reminder_at","label":"Last reminder (CT)","width":180,"group":"Meeting outcome"},{"key":"pm_notes","label":"AM notes","width":300,"group":"Meeting outcome"},{"key":"outcome_source","label":"Outcome source","width":180,"group":"Meeting outcome"}]
export function universalMeetingRows(items:Meeting[]):RegisterRow[]{return items.map(m=>({id:String(m.response_id),client:m.client_name??null,company:m.company??null,date:m.date_ct??null,time:m.time_ct??null,pm:m.pm??null,prospect_rsvp:m.prospect_rsvp??null,client_rsvp:m.client_rsvp??null,call:m.call_confirmation??null,outcome:meetingOutcomeLabel(m.outcome,m.needs_rescheduling),prospect_name:m.prospect_name??null,prospect_title:m.prospect_title??null,prospect_email:m.prospect_email??null,contact_number:m.contact_number??null,sdr_name:m.sdr_name??null,recorded_sdr_email:m.recorded_sdr_email??null,recorded_atl:m.recorded_atl??null,recorded_tl:m.recorded_tl??null,last_call_at:m.last_call_at??null,sdr_update:m.sdr_update??null,last_call_notes:m.last_call_notes??null,followups:m.followup_count??null,next:m.next_followup??null,followup_state:m.followup_state??null,readiness:m.readiness??null,conflict:m.conflict??null,viktor_update:m.viktor_update??null,viktor_at:m.viktor_at??null,confirmation_at:m.confirmation_at??null,prospect_rsvp_at:m.prospect_rsvp_at??null,client_rsvp_at:m.client_rsvp_at??null,invite:m.invite_confirmation??null,legacy_confirmation:m.legacy_confirmation??null,original_date:m.original_date??null,reschedules:m.reschedule_count??null,reschedule_reason:m.reschedule_reason??null,sdr_rating:m.sdr_rating??null,tl_rating:m.tl_rating??null,rating:m.rating??null,approval:m.approval??null,material:m.material??null,commodity_offered:m.commodity_offered??null,specific_part:m.specific_part??null,volume:m.volume??null,urgency:m.urgency??null,prospect_attendance:m.prospect_attendance??null,client_attendance:m.client_attendance??null,responsible_am:m.responsible_am??null,responsibility_source:m.responsibility_source??null,outcome_reminder:m.outcome_reminder??null,last_reminder_at:m.last_reminder_at??null,pm_notes:m.pm_notes??null,outcome_source:m.outcome_source??null,assigned:m.assigned??null,assignment_version:m.assignment_version??null,assignment_updated_at:m.assignment_updated_at??null}))}
const defaults=['id','client','company','date','time','pm','prospect_rsvp','client_rsvp','call','outcome']
const managerDefaults=new Set([...defaults,'sdr_name','recorded_atl','contact_number','approval','followup_state','next'])
const privateColumns=new Set(['pm_notes','last_call_notes','reschedule_reason'])
export const meetingRegisterSchedule={dateKey:'date',timeKey:'time',instantKeys:{next:'America/Chicago',last_call_at:'America/Chicago',last_reminder_at:'America/Chicago',confirmation_at:'America/Chicago',viktor_at:'America/Chicago',prospect_rsvp_at:'America/Chicago',client_rsvp_at:'America/Chicago'}}
export function meetingRegisterValue(r:RegisterRow,c:Column){
 const v=r[c.key]
 if(v==null||v==='')return 'Not recorded'
 if(c.key==='time')return formatMeetingClock(v)||'Not recorded'
 const zone=(meetingRegisterSchedule.instantKeys as Record<string,string>)[c.key]
 return zone?formatMeetingInstant(v,zone)||'Not recorded':v
}
type Rights={canAssignPm:boolean;canReassignPm:boolean}
type Option={value:string;label:string}
type BulkResult={id:string;status:'Saved'|'Unchanged'|'Rejected'|'Unverified'|'Not attempted';detail:string}
// The existing authenticated PM write limiter allows 10 requests per 60 seconds.
// Keep the batch within that limit; earlier individual writes may still yield a safe partial result.
const LIMIT=10
const isEligible=(row:RegisterRow,rights:Rights)=>row.approval==='Approved'&&['Pending / other','Rescheduled'].includes(String(row.outcome))&&Number.isSafeInteger(row.assignment_version)&&Number(row.assignment_version)>0&&typeof row.assignment_updated_at==='string'&&!!row.assignment_updated_at&& (row.assigned===0||row.assigned===1&&rights.canReassignPm)
const safeError=(e:unknown)=>e instanceof Error?e.message:'Request unavailable'
async function request(url:string,options?:RequestInit){
 const r=await fetch(url,{credentials:'same-origin',cache:'no-store',...options})
 const body:unknown=await r.json().catch(()=>null)
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Unexpected server response')
 return {status:r.status,body:body as Record<string,unknown>,ok:r.ok&&(body as Record<string,unknown>).ok===true}
}
function BulkAssignment({rows,options,rights,locked,onClose,onChanged}:{rows:RegisterRow[];options:Option[];rights:Rights;locked:boolean;onClose:()=>void;onChanged:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),running=useRef(false),alive=useRef(true)
 const [target,setTarget]=useState(''),[busy,setBusy]=useState(false),[results,setResults]=useState<BulkResult[]|null>(null)
 useEffect(()=>{alive.current=true;const el=dialog.current;el?.showModal();return()=>{alive.current=false;if(el?.open)el.close()}},[])
 const apply=async()=>{
  if(running.current||results||locked||!rights.canAssignPm||!options.some(o=>o.value===target)||rows.length<1||rows.length>LIMIT||rows.some(r=>!isEligible(r,rights)))return
  running.current=true;setBusy(true)
  const outcome:BulkResult[]=[]
  let stop=false
  for(const r of rows){
   if(!alive.current)break
   if(stop){outcome.push({id:r.id,status:'Not attempted',detail:'Batch stopped. Refresh and review before retrying.'});continue}
   try{
    const response=await request('/api/lynx-auth/pm/assign',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:r.id,expectedVersion:r.assignment_version,expectedUpdatedAt:r.assignment_updated_at,requestId:crypto.randomUUID(),assignedPmMemberId:target}),signal:AbortSignal.timeout(30000)})
    const b=response.body
    if(response.ok&&(b.saved===true||b.already===true||b.notification==='UNCHANGED')){
     const unchanged=b.notification==='UNCHANGED'||b.already===true&&!b.saved
     outcome.push({id:r.id,status:unchanged?'Unchanged':'Saved',detail:unchanged?'Assignment unchanged':b.notification==='SENT'?'Slack DM sent':'Assignment saved; notification pending or unverified'})
    }else{
     const uncertain=response.status>=500||response.ok
     outcome.push({id:r.id,status:uncertain?'Unverified':'Rejected',detail:uncertain?'Refresh to verify before retrying.':response.status===429?'Assignment rate limit reached. Refresh and review before retrying after the rate limit clears.':typeof b.error==='string'?b.error:'Assignment rejected'})
     if(uncertain||[401,403,429].includes(response.status))stop=true
    }
   }catch(e){outcome.push({id:r.id,status:'Unverified',detail:safeError(e)+'. Refresh before retrying.'});stop=true}
  }
  if(alive.current){setResults(outcome);setBusy(false);onChanged()}
  running.current=false
 }
 const assignee=options.find(o=>o.value===target)?.label
 return <dialog ref={dialog} className="story-meeting-bulk" aria-label="Bulk meeting assignment" onCancel={e=>{e.preventDefault();if(!running.current)onClose()}}>
  <header><h2>Bulk Update · Assign / Reassign AM</h2><button type="button" disabled={busy} onClick={onClose}>Close</button></header>
  {!results?<><p>{rows.length} selected meetings. {rights.canReassignPm?'Initial assignments and authorized reassignments.':'Only currently unassigned meetings.'} Each assignment is separately checked and audited by CHUCK.</p>
   <label>Assign to<select aria-label="Assign meetings to" value={target} disabled={busy||locked} onChange={e=>setTarget(e.target.value)}><option value="">Choose an AM</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
   <div className="story-meeting-bulk-list"><table><thead><tr><th>Response ID</th><th>Prospect company</th><th>Current AM</th><th>New AM</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.id}</td><td>{r.company}</td><td>{r.pm}</td><td>{assignee||'—'}</td></tr>)}</tbody></table></div>
   {locked&&<p role="alert">The source snapshot is refreshing or changed. Close and reselect meetings.</p>}
   <footer><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button type="button" disabled={busy||locked||!target} onClick={()=>void apply()}>{busy?'Updating meetings…':'Confirm '+rows.length+' assignments'}</button></footer>
  </>:<><p role="status">{results.filter(r=>r.status==='Saved').length} saved · {results.filter(r=>r.status==='Unchanged').length} unchanged · {results.filter(r=>!['Saved','Unchanged'].includes(r.status)).length} not confirmed. Review individual results; do not blindly retry an unverified write.</p><div className="story-meeting-bulk-list"><table><thead><tr><th>Response ID</th><th>Result</th><th>Detail</th></tr></thead><tbody>{results.map(r=><tr key={r.id}><td>{r.id}</td><td>{r.status}</td><td>{r.detail}</td></tr>)}</tbody></table></div><footer><button type="button" onClick={onClose}>Done</button></footer></>}
 </dialog>
}

export function UniversalMeetingRegister({title='Meeting Register',items,manager=false,allowPrivateNotes=false,allowBulk=false,truncated=false,locked=false,snapshot='',onOpen,onChanged}:{title?:string;items:Meeting[];manager?:boolean;allowPrivateNotes?:boolean;allowBulk?:boolean;truncated?:boolean;locked?:boolean;snapshot?:string;onOpen:(id:string)=>void;onChanged?:()=>void}){
 const [rights,setRights]=useState<Rights|null>(null),[options,setOptions]=useState<Option[]>([]),[bulkError,setBulkError]=useState(''),[bulk,setBulk]=useState<{rows:RegisterRow[];scope:string}|null>(null)
 useEffect(()=>{
  const ctrl=new AbortController()
  setRights(null);setOptions([]);setBulkError('')
  if(!allowBulk)return()=>ctrl.abort()
  void request('/api/lynx-auth/pm/access',{signal:ctrl.signal}).then(async r=>{
   if(!r.ok||r.body.canAssignPm!==true||ctrl.signal.aborted)return
   const list=await request('/api/lynx-auth/pm/pms',{signal:ctrl.signal})
   if(!list.ok||!Array.isArray(list.body.options))throw Error('AM assignment directory unavailable')
   const valid=list.body.options.filter((o:unknown):o is Option=>!!o&&typeof o==='object'&&typeof (o as Option).value==='string'&&typeof (o as Option).label==='string')
   if(!ctrl.signal.aborted){setRights({canAssignPm:true,canReassignPm:r.body.canReassignPm===true});setOptions(valid)}
  }).catch(e=>{if(!ctrl.signal.aborted)setBulkError(safeError(e))})
  return()=>ctrl.abort()
 },[allowBulk])
 const rows=universalMeetingRows(items),columns=meetingColumns.filter(c=>allowPrivateNotes||!privateColumns.has(c.key)),visible=manager?managerDefaults:new Set(defaults)
 const scope=JSON.stringify([snapshot,rows.map(r=>[r.id,r.assignment_version,r.assignment_updated_at])])
 return <><DenseRegister title={title} description="One canonical meeting record: RSVP observations, SDR confirmation, follow-up tasks and AM outcomes remain separate. Open a Response ID for the timeline and permitted actions." rows={rows} columns={columns} meetingSchedule={meetingRegisterSchedule} initialHidden={columns.filter(c=>!visible.has(c.key)).map(c=>c.key)} layoutVersion={allowPrivateNotes?'am-meetings-v2':'universal-meetings-v1'} customTools truncated={truncated} bulkSelection={allowBulk&&rights?.canAssignPm&&options.length?{scope,limit:LIMIT,disabled:locked,eligible:r=>isEligible(r,rights),onOpen:selected=>setBulk({rows:selected,scope})}:undefined} renderCell={(r,c)=>c.key==='id'?<button type="button" className="pm-meeting-id" onClick={()=>onOpen(r.id)}>{r.id}</button>:r[c.key]==null||r[c.key]===''?'Not recorded':undefined} action={r=><button type="button" aria-label={'Manage meeting '+r.id} onClick={()=>onOpen(r.id)}>Open ↗</button>}/>
 {bulkError&&allowBulk&&<p className="ss-error" role="alert">Bulk assignment unavailable: {bulkError}</p>}
 {bulk&&rights&&allowBulk&&<BulkAssignment rows={bulk.rows} options={options} rights={rights} locked={locked||bulk.scope!==scope} onClose={()=>setBulk(null)} onChanged={()=>onChanged?.()}/>}</>
}
