import {formatMeetingClock,formatMeetingInstant} from '../../lib/meeting-time-display.ts'
import {lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {Link} from 'react-router-dom'
import {createPortal} from 'react-dom'
import {
 ArrowDown,ArrowLeft as BackArrow,ArrowRight,ArrowUpDown,
 CalendarDays,CheckCircle2,ChevronLeft,ChevronRight,Clock3,Columns3,
 Filter,MessageSquareText,RefreshCcw,Search,ShieldCheck,UsersRound,X,ChevronDown
} from 'lucide-react'
import {rangeForPreset,rangeLength,shiftRange,type PmPreset} from './date-range'

type Followup={at:string;status:string;notes:string;actor?:string;number?:number;taskId?:string}
type FollowupResult={attempt:number;status:string;at:string}
type Proposal={requestedDate:string;requestedTimeCt:string;reason:string;requestedAt:string;awaitingSourceConfirmation:boolean}
type Outcome={prospectShowed:boolean;clientShowed:boolean;rating:number|null;notes:string;at:string;actor:string}
type ViktorIntelligence={invitation:string;meeting:string;communication:string;verification:string;observedAt:string;discrepancy:boolean}
type Responsibility={responsibleAm:string;source:string;awaitingAssignment:boolean;reminder:string;reminderFailed:boolean;lastNotifiedAt:string;assignedBy:string;assignedAt:string;assignedVia:string}
type Meeting={
 responsibility?:Responsibility|null;
 viktorIntelligence?:ViktorIntelligence|null;
 id:string;account:string;company:string;prospect:string;prospectEmail:string;prospectPhone?:string;sdrEmail:string;atl:string
 assignedPmMemberId:string;assignedPmName:string
 clientInvited:boolean|null;inviteAccepted:boolean|null;
 inviteAcceptedSource:'QFR_SOURCE'|'LYNX_VERIFIED_UPDATE';inviteAcceptedUpdatedAt:string;
 inviteAcceptedUpdatedBy:string;inviteAcceptedReason:string
 meetingDateCt:string;meetingDateLocal:string;meetingTimeCt:string
 meetingTimeLocal:string;meetingTimezone:string;meetingDatetimeIst:string
 approved:boolean;approval:string;status:string;origin:'CHUCK'|'QFR'
 writable:boolean;rescheduleAllowed:boolean;cancellationAllowed?:boolean;pmUpdateRequired?:boolean;dispositionSource?:string;proposal:Proposal|null
 sourceSync?:{workbookSyncRequired:boolean;sourceDiffers:boolean;observedAt:string;
  sourceDate:string;sourceTime:string;sourceTimezone:string}
 followupCount:number;latestFollowup:Followup|null;followupResults?:FollowupResult[];
 followupConfirmed:boolean;rescheduleCount:number
 pmOutcome:Outcome|null;activityVersion:number;masterUpdatedAt:string
}
type Timeline={eventId:string;type:string;at:string;actor:string;notes:string
 from:Record<string,unknown>|null;to:Record<string,unknown>|null;verdict:string;status:string;attempt?:number|null}
type Detail={meeting:Meeting;timeline:Timeline[];followups:Followup[]}
type MeetingAccess={role:string;readOnly:boolean;canOutcome:boolean;canReschedule:boolean;canUpdateInvite:boolean;canAssignPm:boolean;canReassignPm:boolean}
type AtlOption={value:string;label:string;meetings:number}
type PmOption={value:string;label:string}
type ColumnKey='meeting'|'client'|'prospect'|'atl'|'assignedPm'|'id'|'followup'|'outcome'|'action'|
 'sdr'|'origin'|'localTime'|'rating'|'reschedules'|'clientInvited'|'inviteAccepted'|'prospectPhone'
type SortKey='date'|'client'|'company'|'prospect'|'atl'|'id'|'followup'|'outcome'|'sdr'
const labels:Record<ColumnKey,string>={
 meeting:'Meeting (CT)',client:'Client / Company',prospect:'Prospect',prospectPhone:'Mobile / contact number',atl:'ATL',assignedPm:'Assigned PM',
 id:'Response ID',followup:'Follow-up',outcome:'PM outcome',action:'Action',
 clientInvited:'Client invited',inviteAccepted:'Invite accepted',
 sdr:'SDR email',origin:'Source',localTime:'Prospect local time',
 rating:'PM rating',reschedules:'Reschedules'
}
const columns:ColumnKey[]=['id','meeting','client','prospect','prospectPhone','atl','assignedPm','clientInvited','inviteAccepted','followup','outcome',
 'sdr','origin','localTime','rating','reschedules','action']
const defaults:ColumnKey[]=['id','meeting','client','prospect','prospectPhone','atl','assignedPm','clientInvited','inviteAccepted','followup','outcome','action']
const mandatory=new Set<ColumnKey>(['id','meeting','action'])
const storageKey='lynx-pm-visible-columns-v6'
const previousStorageKey='lynx-pm-visible-columns-v5'
const olderStorageKey='lynx-pm-visible-columns-v4'
const oldestStorageKey='lynx-pm-visible-columns-v3'
// Response ID and Action are non-scrollable bookends; all other columns move
// inside the same horizontal overflow container. Header and body stay aligned.
const columnWidths:Record<ColumnKey,number>={
 id:140,meeting:170,client:220,prospect:205,prospectPhone:190,atl:164,assignedPm:175,clientInvited:140,inviteAccepted:145,
 followup:212,outcome:165,
 sdr:205,origin:124,localTime:194,rating:126,reschedules:136,action:116
}
const pinnedColumnClass=(key:ColumnKey,header=false)=>{
 const surface=header?'bg-[#f8f9fc]':'bg-inherit group-hover:bg-indigo-50'
 if(key==='id')return 'sticky left-0 '+(header?'z-30':'z-10')+
  ' w-[140px] min-w-[140px] max-w-[140px] border-r border-slate-200 '+surface+
  ' shadow-[5px_0_11px_-9px_rgba(15,23,42,0.5)]'
 if(key==='action')return 'sticky right-0 '+(header?'z-30':'z-10')+
  ' w-[116px] min-w-[116px] max-w-[116px] border-l border-slate-200 '+surface+
  ' shadow-[-5px_0_11px_-9px_rgba(15,23,42,0.5)]'
 return ''
}
const columnSort:Partial<Record<ColumnKey,SortKey>>={
 meeting:'date',client:'client',prospect:'prospect',atl:'atl',id:'id',
 followup:'followup',outcome:'outcome',sdr:'sdr'
}
const zones=[
 ['America/New_York','Eastern Time (ET)'],
 ['America/Chicago','Central Time (CT)'],
 ['America/Denver','Mountain Time (MT)'],
 ['America/Los_Angeles','Pacific Time (PT)'],
 ['America/Phoenix','Arizona Time'],
 ['Asia/Kolkata','India Standard Time (IST)']
] as const
const clean=(s:unknown)=>String(s??'').trim()
const short=(day:string)=>day?new Date(day+'T12:00:00Z').toLocaleDateString('en-US',
 {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):'Not scheduled'
const clock=(time:string)=>formatMeetingClock(time)||'Time unavailable'
const tone=(value:string)=>{
 const text=value.toLowerCase()
 if(text==='show'||text.startsWith('show ('))return 'border-emerald-200 bg-emerald-50 text-emerald-800'
 if(text.includes('no show')||text.includes('cancel')||text.includes('declin'))return 'border-rose-200 bg-rose-50 text-rose-800'
 if(text.includes('resched'))return 'border-amber-200 bg-amber-50 text-amber-800'
 return 'border-slate-200 bg-slate-100 text-slate-600'
}
const badge='inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold'
const ctInstant=(value:string)=>{const at=formatMeetingInstant(value,'America/Chicago');return at?at+' CT':''}
/** Label, value and whether it needs attention. Dates are Central Time, like the reminders. */
const responsibilityRows=(m:Meeting,r:Responsibility):[string,string,boolean][]=>[
 ['Responsible AM',r.responsibleAm,r.awaitingAssignment],
 ['Assignment source',r.source,r.awaitingAssignment],
 ...(r.assignedBy?[['Assigned by',[r.assignedBy,ctInstant(r.assignedAt),r.assignedVia==='Slack'?'from Slack':''].filter(Boolean).join(' · '),false] as [string,string,boolean]]:[]),
 ['Outcome',m.approved&&m.pmUpdateRequired?'Pending':m.status,m.approved&&m.pmUpdateRequired===true],
 ['Reminder',r.reminder,r.reminderFailed],
 ...(r.lastNotifiedAt?[['Last notified',ctInstant(r.lastNotifiedAt),false] as [string,string,boolean]]:[])
]
const inviteLabel=(value:boolean|null)=>value===true?'Yes':value===false?'No':'Not recorded'
const followupLabel=(value:string)=>{
 const labels:Record<string,string>={
  NO_ANSWER:'DNP / No Answer',CONFIRMED:'Confirmed',
  CALLBACK_REQUESTED:'Callback requested',RESCHEDULE_REQUESTED:'Reschedule requested',
  DECLINED:'Declined',CANCELLED:'Cancelled',INFORMATION_SHARED:'Information shared',OTHER:'Other'
 }
 return labels[value.toUpperCase()]||value.replaceAll('_',' ')||'Update recorded'
}
const followupTint=(value:string)=>value==='CONFIRMED'?
 'border-emerald-200 bg-emerald-50 text-emerald-800':
 ['DECLINED','CANCELLED'].includes(value)?'border-rose-200 bg-rose-50 text-rose-800':
 'border-slate-200 bg-slate-100 text-slate-700'
const input='w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100'
const control='rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50'
const card='rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgba(22,34,60,0.04)]'
async function call(url:string,options?:RequestInit){
 const r=await fetch(url,{credentials:'same-origin',cache:'no-store',...options})
 const raw:unknown=await r.json().catch(()=>null)
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Unexpected server response')
 const body=raw as Record<string,unknown>
 if(!r.ok||body.ok!==true)throw Error(clean(body.error)||'Request failed')
 return body
}
function savedColumns():ColumnKey[]{
 try{
  // Preserve existing custom columns and reveal new fields on first upgrade.
  // Subsequent manual choices are respected.
  const existing=localStorage.getItem(storageKey)
  const items:unknown=JSON.parse(existing??localStorage.getItem(previousStorageKey)??localStorage.getItem(olderStorageKey)??localStorage.getItem(oldestStorageKey)??'null')
  if(!Array.isArray(items))return defaults
  const allowed=items.filter((item):item is ColumnKey=>
   typeof item==='string'&&columns.includes(item as ColumnKey))
  const upgraded:ColumnKey[]=existing===null?[...allowed,'atl','clientInvited','inviteAccepted','assignedPm','prospectPhone']:allowed
  return [...new Set([...mandatory,...upgraded])].filter(c=>columns.includes(c))
 }catch{return defaults}
}
/** Optional Story handoff. A response ID never grants access; the existing PM
 * detail gateway verifies the authenticated role before any read or write. */
type EmbeddedMeeting={id:string;onClose:()=>void;onChanged:()=>void;ownerManagement?:boolean;sdrName?:string;atlName?:string}
const AtlFollowupActions=lazy(()=>import('../prototype/story-simple').then(m=>({default:m.AtlFollowupDrawer})))
const AtlMeetingEditor=lazy(()=>import('../prototype/story-atl-qbo-editor').then(m=>({default:m.AtlQboEditor})))
const atlSections=[['overview','Overview'],['followups','Follow-ups'],['details','QBO Details'],['recording','Recording'],['history','Activity History']] as const
/** Story mounts the same authorized native action drawer, without a second table. */
export function PmWorkspacePage({embeddedMeeting}:{embeddedMeeting?:EmbeddedMeeting}={}){
 const embedded=!!embeddedMeeting
 const ownerManagement=embeddedMeeting?.ownerManagement===true
 const ownerQuery=ownerManagement?'?ownerManage=1':''
 const ownerDetailQuery=ownerManagement?'&ownerManage=1':''
 const [deepLink]=useState(()=>{
  const params=new URLSearchParams(window.location.search),raw=params.get('responseId')||'',from=params.get('from')||'',to=params.get('to')||''
  const requested=embeddedMeeting?.id??raw
  const id=/^[1-9]\d{0,15}$/.test(requested)&&Number.isSafeInteger(Number(requested))?requested:''
  if(embeddedMeeting)return {id,range:null}
  const day=(d:string)=>/^20\d{2}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d
  return {id,range:id&&day(from)&&day(to)&&from<=to&&Date.parse(to)-Date.parse(from)<=365*86400000?{from,to}:null}
 })
 const deepLinkOpened=useRef(false)
 const [preset,setPreset]=useState<PmPreset>(deepLink.range?'custom':'today')
 const [range,setRange]=useState(()=>deepLink.range||rangeForPreset('today'))
 const [dateMenuOpen,setDateMenuOpen]=useState(false)
 const [draftFrom,setDraftFrom]=useState(()=>rangeForPreset('today').from)
 const [draftTo,setDraftTo]=useState(()=>rangeForPreset('today').to)
 const [calendarError,setCalendarError]=useState('')
 const [advancedFilters,setAdvancedFilters]=useState(false)
 const [searchInput,setSearchInput]=useState('')
 const [clientInput,setClientInput]=useState('')
 const [prospectInput,setProspectInput]=useState('')
 const [idInput,setIdInput]=useState(deepLink.id)
 const [search,setSearch]=useState('')
 const [client,setClient]=useState('')
 const [prospect,setProspect]=useState('')
 const [responseId,setResponseId]=useState(deepLink.id)
 const [outcomeFilter,setOutcomeFilter]=useState('')
 const [followupFilter,setFollowupFilter]=useState('')
 const [originFilter,setOriginFilter]=useState('')
 const [atlFilter,setAtlFilter]=useState('')
 const [assignedPmFilter,setAssignedPmFilter]=useState('')
 const [assignedPmFilterOptions,setAssignedPmFilterOptions]=useState<PmOption[]>([])
 const [atlOptions,setAtlOptions]=useState<AtlOption[]>([])
 const [pmOptions,setPmOptions]=useState<PmOption[]>([])
 const [access,setAccess]=useState<MeetingAccess|null>(null)
 const [sort,setSort]=useState<SortKey>('date')
 const [direction,setDirection]=useState<'asc'|'desc'>('asc')
 const [visible,setVisible]=useState<ColumnKey[]>(savedColumns)
 const [pageSize,setPageSize]=useState(100)
 const [offset,setOffset]=useState(0)
 const [rows,setRows]=useState<Meeting[]>([])
 const [total,setTotal]=useState(0)
 const [hasMore,setHasMore]=useState(false)
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState('')
 const [selected,setSelected]=useState<Detail|null>(null)
 const [atlTab,setAtlTab]=useState<(typeof atlSections)[number][0]>('overview'),[atlChildBusy,setAtlChildBusy]=useState(false)
 // The existing private Story gateway is authoritative for every delegated read/write.
 // This handoff only exposes the existing action to an authenticated, writable ATL in Story.
 const canAtlPanel=!!embeddedMeeting&&!ownerManagement&&access?.role==='atl'
 const canDelegate=canAtlPanel&&!access?.readOnly&&selected?.meeting.approved===true
 const [action,setAction]=useState<'none'|'outcome'|'reschedule'|'invite'|'assign'|'cancel'>('none')
 const [notice,setNotice]=useState('')
 const [saving,setSaving]=useState(false),[detailStale,setDetailStale]=useState(false)
 const [prospectShowed,setProspectShowed]=useState('')
 const [clientShowed,setClientShowed]=useState('')
 const [rating,setRating]=useState('')
 const [notes,setNotes]=useState('')
 const [inviteChoice,setInviteChoice]=useState('')
 const [inviteReason,setInviteReason]=useState('')
 const [assignedMemberId,setAssignedMemberId]=useState('')
 const [newDate,setNewDate]=useState('')
 const [newClock,setNewClock]=useState('')
 const [newAmpm,setNewAmpm]=useState('AM')
 const [newZone,setNewZone]=useState('America/New_York')
 const [prospectName,setProspectName]=useState('')
 const [prospectEmail,setProspectEmail]=useState('')
 const latestRequest=useRef(0)
 useEffect(()=>{
  let alive=true
  void Promise.all([call('/api/lynx-auth/pm/access'+ownerQuery),embedded?Promise.resolve({options:[],assignedPmOptions:[]}):call('/api/lynx-auth/pm/atls')])
   .then(([rights,atlData])=>{
    if(!alive)return
    setAccess(rights as unknown as MeetingAccess)
    setAtlOptions((atlData.options as AtlOption[])||[])
    setAssignedPmFilterOptions((atlData.assignedPmOptions as PmOption[])||[])
    if(rights.canAssignPm===true)void call('/api/lynx-auth/pm/pms').then(pmData=>{
     if(alive)setPmOptions((pmData.options as PmOption[])||[])
    }).catch(()=>{if(alive)setError('PM assignment directory unavailable.')})
   }).catch(()=>{if(alive)setError('Unable to verify your meeting workspace permissions.')})
  return ()=>{alive=false}
 },[embedded,ownerQuery])
 const close=useCallback(()=>{
  if(saving||atlChildBusy)return
  if(embeddedMeeting){embeddedMeeting.onClose();return}
  setSelected(null);setAction('none')
 },[saving,atlChildBusy,embeddedMeeting])
 // The drawer is modal: keep the underlying meeting table from scrolling.
 useEffect(()=>{
  if(!selected&&!embedded)return
  const previous=document.body.style.overflow
  document.body.style.overflow='hidden'
  return ()=>{document.body.style.overflow=previous}
 },[selected?.meeting.id,embedded])
 useEffect(()=>{
  if(!selected&&!embedded)return
  const onEscape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();close()}}
  document.addEventListener('keydown',onEscape)
  return ()=>document.removeEventListener('keydown',onEscape)
 },[selected?.meeting.id,embedded,close])
 const rangeStep=useCallback((delta:number)=>{
  const amount=preset==='custom'?rangeLength(range.from,range.to):
   preset.endsWith('week')?7:1
  setRange(prev=>shiftRange(prev.from,prev.to,delta*amount))
  setPreset('custom');setOffset(0)
 },[preset,range])
 const openDateMenu=()=>{
  setDraftFrom(range.from);setDraftTo(range.to);setCalendarError('')
  setDateMenuOpen(open=>!open)
 }
 const applyCustomRange=()=>{
  const start=Date.parse(draftFrom+'T12:00:00Z'),end=Date.parse(draftTo+'T12:00:00Z')
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>end||end-start>365*86400000){
   setCalendarError('Choose a valid range of up to 366 calendar days.');return
  }
  setRange({from:draftFrom,to:draftTo});setPreset('custom');setOffset(0)
  setCalendarError('');setDateMenuOpen(false)
 }
 const selectPreset=(next:PmPreset)=>{
  setPreset(next)
  if(next!=='custom')setRange(rangeForPreset(next))
  setOffset(0)
 }
 useEffect(()=>{
  if(embedded)return
  const handle=(e:KeyboardEvent)=>{
   if(!e.altKey||!['ArrowLeft','ArrowRight'].includes(e.key))return
   const target=e.target as HTMLElement|null
   if(target?.closest('input,textarea,select,[contenteditable="true"]'))return
   e.preventDefault();rangeStep(e.key==='ArrowRight'?1:-1)
  }
  window.addEventListener('keydown',handle)
  return ()=>window.removeEventListener('keydown',handle)
 },[rangeStep,embedded])
 useEffect(()=>{if(!embedded)try{localStorage.setItem(storageKey,JSON.stringify(visible))}catch{/* optional user preference */}},[visible,embedded])
 useEffect(()=>{
  const timer=window.setTimeout(()=>{
   setSearch(searchInput);setClient(clientInput);setProspect(prospectInput);setResponseId(idInput)
  },420)
  return ()=>window.clearTimeout(timer)
 },[searchInput,clientInput,prospectInput,idInput])
 const load=useCallback(async()=>{
  const id=++latestRequest.current
  setLoading(true);setError('')
  try{
   const params=new URLSearchParams({
    from:range.from,to:range.to,offset:String(offset),pageSize:String(pageSize),
    search,client,prospect,responseId,atl:atlFilter,assignedPm:assignedPmFilter,followup:followupFilter,status:outcomeFilter,
    origin:originFilter,sort,direction
   })
   const result=await call('/api/lynx-auth/pm/meetings?'+params)
   if(id!==latestRequest.current)return
   setRows(result.rows as Meeting[])
   setHasMore(result.hasMore===true)
   setTotal(Number(result.total||0))
  }catch(e){
   if(id!==latestRequest.current)return
   setRows([]);setTotal(0);setError(e instanceof Error?e.message:'Meetings unavailable')
  }finally{if(id===latestRequest.current)setLoading(false)}
 },[range,offset,pageSize,search,client,prospect,responseId,atlFilter,assignedPmFilter,followupFilter,outcomeFilter,originFilter,sort,direction])
 useEffect(()=>{if(!embedded)void load()},[load,embedded])
 const open=async(id:string)=>{
  setAction('none');setNotice('');setError('')
  try{
   const data=await call('/api/lynx-auth/pm/meeting?id='+encodeURIComponent(id)+ownerDetailQuery)
   if(!data.meeting||typeof data.meeting!=='object'||!Array.isArray(data.timeline)||!Array.isArray(data.followups)||String((data.meeting as Meeting).id)!==id)throw Error('Incomplete meeting detail response')
   setSelected(data as unknown as Detail);setDetailStale(false)
  }catch(e){setError(e instanceof Error?e.message:'Meeting details unavailable')}
 }
 useEffect(()=>{
  if(!access||!deepLink.id||deepLinkOpened.current)return
  deepLinkOpened.current=true
  void open(deepLink.id)
 },[access,deepLink.id])
 const beginOutcome=()=>{
  if(!selected||!access?.canOutcome)return
  const prior=selected.meeting.pmOutcome
  setProspectShowed(prior?(prior.prospectShowed?'YES':'NO'):'')
  setClientShowed(prior?(prior.clientShowed?'YES':'NO'):'')
  setRating(prior?.rating?String(prior.rating):'')
  setNotes(prior?.notes||'')
  setNotice('');setAction('outcome')
 }
 const beginInvite=()=>{
  if(!selected||!access?.canUpdateInvite)return
  const v=selected.meeting.inviteAccepted
  setInviteChoice(v===null?'NOT_RECORDED':v?'YES':'NO')
  setInviteReason('')
  setNotice('');setAction('invite')
 }
 const beginAssign=()=>{
  if(!selected||!access?.canAssignPm||(selected.meeting.assignedPmMemberId&&!access.canReassignPm))return
  setAssignedMemberId(selected.meeting.assignedPmMemberId||'')
  setNotice('');setAction('assign')
 }
 const beginReschedule=()=>{
  if(!selected||!selected.meeting.rescheduleAllowed||!access?.canReschedule)return
  const meeting=selected.meeting,matched=meeting.meetingTimeLocal.match(/^(\d{1,2}:\d{2}) (AM|PM)$/i)
  setNewDate(meeting.meetingDateLocal)
  setNewClock(matched?.[1]||'9:00')
  setNewAmpm(matched?.[2]?.toUpperCase()||'AM')
  setNewZone(zones.some(([z])=>z===meeting.meetingTimezone)?meeting.meetingTimezone:'America/New_York')
  setProspectName(meeting.prospect);setProspectEmail(meeting.prospectEmail)
  setNotice('');setAction('reschedule')
 }
 const save=async(e:FormEvent)=>{
  e.preventDefault()
  if(!selected||saving||detailStale||action==='none')return
  if(action==='invite'&&!access?.canUpdateInvite)return
  if(action==='assign'&&(!access?.canAssignPm||!assignedMemberId||(selected.meeting.assignedPmMemberId&&!access.canReassignPm)))return
  if(action==='cancel'&&(!access?.canOutcome||!selected.meeting.cancellationAllowed))return
  if(action==='outcome'&&(!access?.canOutcome||!selected.meeting.writable))return
  if(action==='reschedule'&&(!access?.canReschedule||!selected.meeting.rescheduleAllowed))return
  setSaving(true);setNotice('')
  const m=selected.meeting
  try{
   const common={id:m.id,expectedVersion:m.activityVersion,
    expectedUpdatedAt:m.masterUpdatedAt,requestId:crypto.randomUUID()}
   const payload=action==='cancel'?common:action==='assign'?{...common,assignedPmMemberId:assignedMemberId}:
    action==='invite'?{...common,
    accepted:inviteChoice==='NOT_RECORDED'?null:inviteChoice==='YES',
    reason:inviteReason.trim()}:action==='outcome'?{
    ...common,prospectShowed:prospectShowed==='YES',clientShowed:clientShowed==='YES',
    rating:rating?Number(rating):null,notes}:
    {...common,newDate,newClock,newAmpm,newZone,prospectName,prospectEmail}
   const result=await call('/api/lynx-auth/pm/'+(action==='invite'?'invite-accepted':action)+ownerQuery,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
   })
   setAction('none');setDetailStale(true)
   const msg=action==='assign'?(result.notification==='SENT'?'Assigned PM notified by Slack DM.':
    result.notification==='UNCHANGED'?'PM assignment is unchanged.':
    'PM assignment saved; Slack DM pending or failed. Do not create a duplicate assignment.'):
    action==='invite'?(ownerManagement?'Invite Accepted updated with an audited Super Admin record.':'Invite Accepted updated with an audited ATL/TL record.'):
    action==='cancel'?'Meeting cancelled in CHUCK. Pending follow-up reminders stopped. External calendar not changed.':
    action==='outcome'?'Outcome recorded through CHUCK Ops Meeting Update.':
    'Operational meeting schedule updated through CHUCK.'
   setNotice([msg,result.identityReviewRequired?'Prospect identity change awaits ATL/TL approval.':'',
    clean(result.warning),clean(result.sourceNote)].filter(Boolean).join(' '))
   if(embeddedMeeting)embeddedMeeting.onChanged();else await load()
   const detail=await call('/api/lynx-auth/pm/meeting?id='+encodeURIComponent(m.id)+ownerDetailQuery)
   if(!detail.meeting||typeof detail.meeting!=='object'||!Array.isArray(detail.timeline)||!Array.isArray(detail.followups)||String((detail.meeting as Meeting).id)!==m.id)throw Error('Saved; updated detail could not be verified. Close and reopen before making another change.')
   setSelected(detail as unknown as Detail);setDetailStale(false)
  }catch(err){setNotice(err instanceof Error?err.message:'Save failed; check the current meeting before retrying.')}
  finally{setSaving(false)}
 }
 const setColumn=(key:ColumnKey,show:boolean)=>{
  if(mandatory.has(key))return
  setVisible(previous=>show?
   [...new Set([...previous,key])]:
   previous.filter(value=>value!==key))
 }
 const visibleCols=columns.filter(x=>visible.includes(x))
 const tableWidth=visibleCols.reduce((sum,key)=>sum+columnWidths[key],0)
 const selectSort=(key:SortKey)=>{
  if(sort===key)setDirection(v=>v==='asc'?'desc':'asc')
  else{setSort(key);setDirection('asc')}
  setOffset(0)
 }
 const presetNames:Record<PmPreset,string>={today:'Today',tomorrow:'Tomorrow',yesterday:'Yesterday',
  this_week:'This week',last_week:'Last week',next_week:'Next week',custom:'Custom'}
 const calendarLabel=preset==='custom'?(range.from===range.to?short(range.from):
  short(range.from)+' – '+short(range.to)):
  presetNames[preset]+' · '+(range.from===range.to?short(range.from):
   short(range.from)+' – '+short(range.to))
 const activeFilterCount=[clientInput,prospectInput,idInput,atlFilter,assignedPmFilter,outcomeFilter,followupFilter,originFilter]
  .filter(Boolean).length
 const clearFilters=()=>{
  setSearchInput('');setClientInput('');setProspectInput('');setIdInput('')
  setSearch('');setClient('');setProspect('');setResponseId('')
  setOutcomeFilter('');setFollowupFilter('');setOriginFilter('');setAtlFilter('');setAssignedPmFilter('')
  setSort('date');setDirection('asc');setOffset(0)
 }
 const pageCounts=useMemo(()=>({
  shown:rows.filter(x=>/^show( \(|$)/.test(x.status.toLowerCase())).length,
  noShow:rows.filter(x=>x.status.toLowerCase()==='no show').length,
  closed:rows.filter(x=>['declined','cancelled'].includes(x.status.toLowerCase())).length,
   pending:rows.filter(x=>!/^show( \(|$)/.test(x.status.toLowerCase())&&!['no show','declined','cancelled'].includes(x.status.toLowerCase())).length
 }),[rows])
 const filterFor=(key:ColumnKey):ReactNode=>{
  if(key==='client')return <input aria-label="Filter client or company" className={input}
   placeholder="Filter client/company" value={clientInput} onChange={e=>{setClientInput(e.target.value);setOffset(0)}}/>
  if(key==='atl')return <select aria-label="Filter ATL" className={input}
   value={atlFilter} onChange={e=>{setAtlFilter(e.target.value);setOffset(0)}}>
   <option value="">All ATLs</option>{atlOptions.map(x=><option key={x.value} value={x.value}>
    {x.label} ({x.meetings})</option>)}
  </select>
  if(key==='assignedPm')return <select aria-label="Filter Assigned PM" className={input}
   value={assignedPmFilter} onChange={e=>{setAssignedPmFilter(e.target.value);setOffset(0)}}>
   <option value="">All PMs</option><option value="__unassigned__">Unassigned</option>
   {assignedPmFilterOptions.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}
  </select>
  if(key==='prospect')return <input aria-label="Filter prospect" className={input}
   placeholder="Filter prospect" value={prospectInput} onChange={e=>{setProspectInput(e.target.value);setOffset(0)}}/>
  if(key==='id')return <input aria-label="Filter Response ID" className={input}
   placeholder="Filter ID" value={idInput} onChange={e=>{setIdInput(e.target.value);setOffset(0)}}/>
  if(key==='followup')return <select aria-label="Filter follow-ups" className={input}
   value={followupFilter} onChange={e=>{setFollowupFilter(e.target.value);setOffset(0)}}>
   <option value="">All follow-ups</option><option value="updated">Has update</option>
   <option value="not_updated">No update</option></select>
  if(key==='outcome')return <select aria-label="Filter meeting outcome" className={input}
   value={outcomeFilter} onChange={e=>{setOutcomeFilter(e.target.value);setOffset(0)}}>
   <option value="">All outcomes</option><option value="show">Show</option>
   <option value="no_show">No Show</option><option value="rescheduled">Rescheduled</option>
   <option value="declined">Declined</option><option value="cancelled">Cancelled</option><option value="pending">Pending</option></select>
  if(key==='origin')return <select aria-label="Filter QBO source" className={input}
   value={originFilter} onChange={e=>{setOriginFilter(e.target.value);setOffset(0)}}>
   <option value="">All sources</option><option value="CHUCK">CHUCK</option><option value="QFR">QFR</option></select>
  return <span className="block h-[30px]"/>
 }
 const cell=(key:ColumnKey,row:Meeting):ReactNode=>{
  if(key==='meeting')return <div className="whitespace-nowrap">
   <div className="font-semibold text-slate-800">{short(row.meetingDateCt)}</div>
   <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-500"><Clock3 className="size-3.5"/>{clock(row.meetingTimeCt)} CT</div>
  </div>
  if(key==='client')return <div className="min-w-[175px]">
   <div className="font-semibold text-slate-800">{row.account||'Not recorded'}</div>
   <div className="mt-1 text-xs text-slate-500">{row.company||'Not recorded'}</div>
  </div>
  if(key==='prospect')return <div className="min-w-[145px]">
   <div className="font-medium text-slate-800">{row.prospect||'Not recorded'}</div>
   <div className="mt-1 text-[11px] text-slate-500">{row.prospectEmail||'Email unavailable'}</div>
  </div>
  if(key==='prospectPhone')return <span className="whitespace-nowrap text-xs font-medium">{row.prospectPhone||'Not recorded'}</span>
  if(key==='atl')return <span className="text-xs font-medium text-slate-700">{row.atl||'Unassigned'}</span>
  if(key==='assignedPm')return <span className={'text-xs font-medium '+(row.assignedPmMemberId?'text-indigo-800':'text-slate-400')}>{row.assignedPmName||'Unassigned'}</span>
  if(key==='id')return <button type="button" onClick={()=>void open(row.id)}
   className="font-mono text-xs font-semibold text-indigo-700 hover:underline">{row.id}</button>
  if(key==='clientInvited')return <span className={badge+' '+(row.clientInvited===true?'border-emerald-200 bg-emerald-50 text-emerald-800':row.clientInvited===false?'border-slate-200 bg-slate-100 text-slate-700':'border-slate-200 bg-white text-slate-500')}>{inviteLabel(row.clientInvited)}</span>
  if(key==='inviteAccepted')return <span title={row.inviteAcceptedSource==='LYNX_VERIFIED_UPDATE'?'Verified ATL/TL operational update; external workbook not edited':'QFR source field; not proof of attendance'} className={badge+' '+(row.inviteAccepted===true?'border-emerald-200 bg-emerald-50 text-emerald-800':row.inviteAccepted===false?'border-rose-200 bg-rose-50 text-rose-800':'border-slate-200 bg-white text-slate-500')}>{inviteLabel(row.inviteAccepted)}</span>
  if(key==='followup')return <div className="space-y-1">
   <div className="text-xs font-semibold">{row.followupCount?row.followupCount+' recorded':'No update'}</div>
   {(row.followupResults||[]).length?
    (row.followupResults||[]).map(result=><div key={result.attempt} className="flex items-center gap-1.5 text-[11px]">
     <span className="shrink-0 font-semibold text-slate-500">F{result.attempt}</span>
     <span className={'truncate rounded-md border px-1.5 py-0.5 '+followupTint(result.status)}
      title={followupLabel(result.status)}>{followupLabel(result.status)}</span>
    </div>):
    <div className="text-[11px] text-slate-500">No confirmation</div>}
   {row.followupConfirmed&&<div className="text-[10px] font-semibold text-emerald-800">Confirmed · no next follow-up</div>}
   {row.viktorIntelligence&&<div className="mt-1 border-t border-slate-200 pt-1 text-[11px] text-slate-600"><b>Viktor:</b> {[row.viktorIntelligence.invitation,row.viktorIntelligence.meeting,row.viktorIntelligence.communication&&'Email/communication: '+row.viktorIntelligence.communication].filter(Boolean).join(' · ')||'Evidence recorded'}</div>}
  </div>
  if(key==='outcome')return <div className="whitespace-nowrap">
   <span className={badge+' '+tone(row.status)}>{row.status}</span>
   {row.sourceSync?.sourceDiffers&&<p className="mt-1 text-[10px] text-amber-700">QFR source differs</p>}
   {row.proposal&&<p className="mt-1 text-[11px] text-amber-800">Requested {short(row.proposal.requestedDate)}</p>}
   {row.viktorIntelligence?.discrepancy&&<p className="mt-1 text-[11px] text-amber-800">Viktor / SDR: verification needed</p>}
  </div>
  if(key==='sdr')return <span className="text-xs">{row.sdrEmail||'Not recorded'}</span>
  if(key==='origin')return <span className={badge+' border-slate-200 bg-slate-50 text-slate-700'}>{row.origin}</span>
  if(key==='localTime')return <div><div>{short(row.meetingDateLocal)}</div>
   <div className="text-[11px] text-slate-500">{clock(row.meetingTimeLocal)} {row.meetingTimezone}</div></div>
  if(key==='rating')return <span className="font-semibold">{row.pmOutcome?.rating?row.pmOutcome.rating+'/10':'—'}</span>
  if(key==='reschedules')return <span>{row.rescheduleCount||0}</span>
  return <button type="button" className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
   onClick={()=>void open(row.id)}>Open <ArrowRight className="size-3.5"/></button>
 }
 return <>{!embedded&&<main className="min-h-dvh w-full bg-[#f4f6fa] pb-10 text-[#25324b]">
  <div className="w-full max-w-none px-3 pt-4 sm:px-5 lg:px-7">
   <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
    <Link to="/MyWorkspace" className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-indigo-700"><BackArrow className="size-4"/> My Workspace</Link>
    <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500"><ShieldCheck className="size-4 text-indigo-600"/> {access?access.role.toUpperCase()+' · '+(access.readOnly?'View only':'Verified access'):'Checking permissions…'}</span>
   </div>
   <div className={card+' mb-3 px-4 py-4 sm:px-6'}>
    <div className="flex flex-wrap items-start justify-between gap-4">
     <div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-600">LYNX / PM OPERATIONS</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-[-0.045em] sm:text-3xl">Meeting workspace</h1>
      <p className="mt-1 text-xs text-slate-500">Scheduled meeting date · Central Time · QBO Meeting records only</p></div>
     <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="rounded-lg border border-slate-200 px-3 py-2 font-semibold">{total} matching</span>
      <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">{pageCounts.shown} Show</span>
      <span className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">{pageCounts.noShow} No Show</span>
      <span className="rounded-lg border border-slate-200 px-3 py-2 text-slate-600">{pageCounts.pending} other on page</span><span className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-600">{pageCounts.closed} declined / cancelled</span>
      <button type="button" className={control+' flex items-center gap-2'} onClick={()=>void load()}><RefreshCcw className="size-4"/> Refresh</button>
     </div>
    </div>
   </div>
   <section className={card+' relative z-30 mb-3 px-4 py-3'} aria-label="Scheduled meeting calendar filters">
    <div className="flex flex-wrap items-center gap-3">
     <span className="hidden whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 sm:block">Meetings · CT</span>
     <div className="flex shrink-0 items-center gap-1.5">
      <button type="button" aria-label="Previous meeting period" title="Previous period (Alt+←)"
       onClick={()=>rangeStep(-1)} className={control+' px-2.5'}><ChevronLeft className="size-4"/></button>
      <div className="relative">
       <button type="button" aria-expanded={dateMenuOpen} aria-haspopup="dialog"
        onClick={openDateMenu}
        className="inline-flex min-w-[225px] items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:border-indigo-300">
        <CalendarDays className="size-4 shrink-0 text-indigo-600"/>
        <span className="min-w-0 truncate">{calendarLabel}</span>
        <ChevronDown className="size-4 shrink-0 text-slate-400"/>
       </button>
       {dateMenuOpen&&<div role="dialog" aria-label="Choose meeting dates"
        className="absolute left-0 top-[calc(100%+10px)] z-40 w-[min(380px,calc(100vw-40px))] rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_20px_50px_rgba(20,29,49,0.18)]">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">Quick dates</p>
        <div className="grid grid-cols-3 gap-2">
         {(['today','yesterday','tomorrow','this_week','last_week','next_week'] as PmPreset[]).map(option=>
          <button type="button" key={option}
           className={'rounded-lg border px-2 py-2 text-xs font-medium '+(preset===option?
            'border-indigo-300 bg-indigo-50 text-indigo-800':
            'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}
           onClick={()=>{selectPreset(option);setDateMenuOpen(false)}}>{presetNames[option]}</button>)}
        </div>
        <p className="mt-4 border-t border-slate-100 pt-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">Custom range</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
         <label className="text-xs font-semibold text-slate-600">From (CT)
          <input className={input+' mt-1'} aria-label="Custom range start" type="date" value={draftFrom}
           onChange={e=>setDraftFrom(e.target.value)}/></label>
         <label className="text-xs font-semibold text-slate-600">Through (CT)
          <input className={input+' mt-1'} aria-label="Custom range end" type="date" value={draftTo}
           onChange={e=>setDraftTo(e.target.value)}/></label>
        </div>
        {calendarError&&<p role="alert" className="mt-2 text-xs text-rose-700">{calendarError}</p>}
        <div className="mt-4 flex justify-end gap-2">
         <button type="button" className={control} onClick={()=>setDateMenuOpen(false)}>Cancel</button>
         <button type="button" onClick={applyCustomRange}
          className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white">Apply range</button>
        </div>
       </div>}
      </div>
      <button type="button" aria-label="Next meeting period" title="Next period (Alt+→)"
       onClick={()=>rangeStep(1)} className={control+' px-2.5'}><ChevronRight className="size-4"/></button>
     </div>
     <label className="relative ml-auto block min-w-[220px] max-w-[650px] flex-1">
      <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400"/>
      <input aria-label="Search all meetings" className={input+' h-[39px] pl-10'}
       value={searchInput} placeholder="Search client, company, prospect or Response ID"
       onChange={e=>{setSearchInput(e.target.value);setOffset(0)}}/>
     </label>
    </div>
   </section>
   {error&&<div role="alert" className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
   <section className={card+' overflow-hidden'}>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
     <div><h2 className="flex items-center gap-2 text-sm font-semibold"><Filter className="size-4 text-indigo-600"/> Aligned meetings</h2>
      <p className="mt-1 text-[11px] text-slate-500">Meeting-only register · Sort by column title. Reveal advanced filters when needed.</p></div>
     <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={control+' inline-flex items-center gap-2'}
       aria-expanded={advancedFilters} onClick={()=>setAdvancedFilters(value=>!value)}>
       <Filter className="size-3.5"/> {advancedFilters?'Hide filters':'Filters'}{activeFilterCount?' ('+activeFilterCount+')':''}
      </button>
      {activeFilterCount>0&&<button type="button" className={control} onClick={clearFilters}>Clear filters</button>}
      <details className="relative z-30">
       <summary className={control+' flex cursor-pointer list-none items-center gap-2'}><Columns3 className="size-4"/> Choose columns</summary>
       <div className="absolute right-0 top-10 z-40 min-w-[220px] rounded-xl border border-slate-200 bg-white p-3 shadow-2xl">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Visible columns</div>
        {columns.map(key=><label key={key} className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 text-xs hover:bg-slate-50">
         <input type="checkbox" checked={visible.includes(key)} disabled={mandatory.has(key)}
          onChange={e=>setColumn(key,e.target.checked)} className="accent-indigo-600"/>
         {labels[key]}{mandatory.has(key)&&<span className="ml-auto text-[10px] text-slate-400">{key==='meeting'?'Required':'Frozen'}</span>}
        </label>)}
       </div>
      </details>
      <label className="flex items-center gap-2 text-xs text-slate-500">Rows
       <select className={input+' w-20'} value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setOffset(0)}}>
        <option value={25}>25</option><option value={50}>50</option>
        <option value={100}>100</option><option value={200}>200</option>
       </select>
      </label>
     </div>
    </div>
    <div className="max-h-[calc(100dvh-240px)] min-h-[500px] overflow-auto" aria-label="Meeting table with frozen Response ID and Action columns">
     <table className="w-full table-fixed border-separate border-spacing-0 text-left text-xs" style={{minWidth:tableWidth}}>
      <colgroup>{visibleCols.map(key=><col key={key} style={{width:columnWidths[key]}}/>)}</colgroup>
      <thead className="sticky top-0 z-20 bg-[#f8f9fc] shadow-sm">
       <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
        {visibleCols.map(key=><th key={key} scope="col"
         className={'px-3 pt-3 pb-2 align-top '+pinnedColumnClass(key,true)}>
         {columnSort[key]?<button type="button" className="inline-flex items-center gap-1.5 whitespace-nowrap hover:text-indigo-700"
          title={'Sort by '+labels[key]} onClick={()=>selectSort(columnSort[key]!)}>
          {labels[key]}{sort===columnSort[key]?(direction==='asc'?<ArrowDown className="size-3 rotate-180 text-indigo-600"/>:<ArrowDown className="size-3 text-indigo-600"/>):<ArrowUpDown className="size-3.5 text-slate-400"/>}
         </button>:<span>{labels[key]}</span>}
         {advancedFilters&&<div className="mt-2">{filterFor(key)}</div>}
        </th>)}
       </tr>
      </thead>
      <tbody>
       {loading?<tr><td colSpan={visibleCols.length} className="px-5 py-16 text-center text-sm text-slate-500">Loading scheduled meetings…</td></tr>:
       !rows.length?<tr><td colSpan={visibleCols.length} className="px-5 py-16 text-center text-sm text-slate-500">No meetings match these filters. Try another date or clear filters.</td></tr>:
       rows.map(row=><tr key={row.id} className="group border-b border-slate-100 align-top odd:bg-white even:bg-[#fbfcfe] hover:bg-indigo-50/50">
        {visibleCols.map(key=><td key={key}
         className={'px-3 py-2.5 leading-[1.35] '+pinnedColumnClass(key)}>{cell(key,row)}</td>)}
       </tr>)}
      </tbody>
     </table>
    </div>
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
     <span>{rows.length?offset+1:0}–{offset+rows.length} of {total} matching meetings · {pageSize} per page</span>
     <div className="flex items-center gap-2">
      <button type="button" className={control} disabled={offset===0||loading}
       onClick={()=>setOffset(o=>Math.max(0,o-pageSize))}>Previous</button>
      <span className="rounded-lg bg-slate-100 px-3 py-2">Page {Math.floor(offset/pageSize)+1}</span>
      <button type="button" className={control} disabled={!hasMore||loading}
       onClick={()=>setOffset(o=>o+pageSize)}>Next</button>
     </div>
    </footer>
   </section>
  </div>
 </main>}
  {embedded&&!selected&&createPortal(<div className="fixed inset-0 z-[100] flex justify-end bg-slate-900/35" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><section role="dialog" aria-modal="true" aria-label="Meeting details and PM actions" className="flex h-full w-full max-w-[720px] flex-col gap-4 bg-[#f7f8fb] p-5 text-slate-800 shadow-2xl"><div className="flex items-center justify-between gap-3"><h2 className="text-xl font-semibold">Meeting {deepLink.id||'unavailable'}</h2><button autoFocus type="button" className={control} onClick={close}>Close</button></div>{error||!deepLink.id?<p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error||'Invalid Response ID.'}</p>:<p role="status" className="text-sm text-slate-500">Checking permissions and loading the authoritative meeting history…</p>}{error&&access&&deepLink.id&&<button type="button" className={control} onClick={()=>void open(deepLink.id)}>Retry meeting detail</button>}</section></div>,document.querySelector('.og-shell')??document.body)}
  {selected&&createPortal(<div className="fixed inset-0 z-[100] flex justify-end bg-slate-900/35"
   onMouseDown={e=>{if(e.target===e.currentTarget)close()}}>
   <section role="dialog" aria-modal="true" aria-label="Meeting details and PM actions"
    className="flex h-full w-full max-w-[720px] flex-col overflow-y-auto overscroll-y-contain bg-[#f7f8fb] text-slate-800 shadow-2xl" style={{colorScheme:'light'}}>
    <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4">
     <div><p className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">Meeting · {selected.meeting.id}</p>
      <h2 className="mt-1 text-xl font-semibold text-slate-900">{selected.meeting.account} ↔ {selected.meeting.company}</h2>
      <p className="mt-1 text-xs text-slate-500">{selected.meeting.prospect} · {short(selected.meeting.meetingDateCt)} · {clock(selected.meeting.meetingTimeCt)} CT</p>{canAtlPanel&&<p className="mt-1 text-xs text-slate-600">{embeddedMeeting?.sdrName||selected.meeting.sdrEmail||'SDR not recorded'} · {embeddedMeeting?.atlName||selected.meeting.atl||'ATL unresolved'} · {selected.meeting.status}</p>}
     </div>
     <button type="button" className={control+' inline-flex items-center gap-1'} disabled={saving||atlChildBusy} onClick={close}><X className="size-4"/> Close</button>
    </div>
    {canAtlPanel&&<nav aria-label="Meeting sections" className="flex flex-wrap gap-1 border-b border-slate-200 bg-white px-4 py-3">{atlSections.map(([key,label])=><button key={key} type="button" aria-pressed={atlTab===key} disabled={saving||atlChildBusy||detailStale} className={control+(atlTab===key?' border-indigo-300 bg-indigo-50 font-semibold text-indigo-800':'')} onClick={()=>{setAction('none');setAtlTab(key)}}>{label}</button>)}</nav>}
    <div className="space-y-3 p-4 sm:p-5">
     {(!canAtlPanel||atlTab==='overview')&&<section className={card+' p-4'}>
      <div className="flex flex-wrap items-center gap-2">
       <span className={badge+' '+tone(selected.meeting.status)}>{selected.meeting.status}</span>
       <span className={badge+' border-slate-200 bg-slate-50 text-slate-600'}>{selected.meeting.origin}</span>
       {!selected.meeting.approved&&<span className={badge+' border-amber-200 bg-amber-50 text-amber-700'}>{selected.meeting.approval}</span>}
      </div>
      <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
       <div><p className="text-slate-500">Central Time meeting</p><p className="mt-1 font-semibold">{short(selected.meeting.meetingDateCt)} · {clock(selected.meeting.meetingTimeCt)}</p></div>
       <div><p className="text-slate-500">Original prospect time</p><p className="mt-1 font-semibold">{short(selected.meeting.meetingDateLocal)} · {clock(selected.meeting.meetingTimeLocal)} · {selected.meeting.meetingTimezone}</p></div>
       <div><p className="text-slate-500">Mobile / contact number</p><p className="mt-1 font-semibold">{selected.meeting.prospectPhone||'Not recorded'}</p></div>
       <div><p className="text-slate-500">SDR follow-ups</p><p className="mt-1 font-semibold">{selected.meeting.followupCount} recorded</p></div>
       <div><p className="text-slate-500">PM rating</p><p className="mt-1 font-semibold">{selected.meeting.pmOutcome?.rating?selected.meeting.pmOutcome.rating+'/10':selected.meeting.pmUpdateRequired===false&&['Declined','Cancelled'].includes(selected.meeting.status)?'Not required':'Not recorded'}</p>
        {selected.meeting.pmOutcome?.actor&&<p className="mt-1 text-[11px] text-slate-500">Recorded by {selected.meeting.pmOutcome.actor}</p>}</div>
       <div><p className="text-slate-500">Assigned PM</p><p className="mt-1 font-semibold">{selected.meeting.assignedPmName||'Unassigned'}</p></div>
       <div><p className="text-slate-500">Client invited</p><p className="mt-1 font-semibold">{inviteLabel(selected.meeting.clientInvited)}</p></div>
       <div><p className="text-slate-500">Invite accepted</p><p className="mt-1 font-semibold" title="Invite acceptance is separate from actual meeting attendance">{inviteLabel(selected.meeting.inviteAccepted)}</p>
        {selected.meeting.inviteAcceptedSource==='LYNX_VERIFIED_UPDATE'&&<p className="mt-1 text-[11px] text-slate-500">
         Updated by {selected.meeting.inviteAcceptedUpdatedBy||'ATL/TL'}{selected.meeting.inviteAcceptedUpdatedAt?' · '+new Date(selected.meeting.inviteAcceptedUpdatedAt).toLocaleString(undefined,{hour12:true}):''}</p>}</div>
      </div>
      {selected.meeting.responsibility&&<dl aria-label="Outcome responsibility" className="mt-3 grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
       {responsibilityRows(selected.meeting,selected.meeting.responsibility).map(([label,value,warn])=><div key={label} className="contents"><dt className="text-slate-500">{label}</dt><dd className={'font-semibold '+(warn?'text-amber-700':'')}>{value}</dd></div>)}</dl>}
      {selected.meeting.proposal&&<p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
       Prior request for {short(selected.meeting.proposal.requestedDate)} is pending QFR source confirmation. The original schedule remains authoritative.</p>}
      <div className="mt-4 flex flex-wrap gap-2">
       {access?.canOutcome&&<button type="button" onClick={beginOutcome} disabled={!selected.meeting.writable||saving||detailStale}
        className="rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">Record Show / No Show</button>}
       {access?.canOutcome&&selected.meeting.cancellationAllowed&&<button type="button" onClick={()=>{setNotice('');setAction('cancel')}} disabled={saving||detailStale}
         className="rounded-lg border border-red-200 bg-white px-4 py-2.5 text-xs font-semibold text-red-700 disabled:opacity-40">Cancel meeting</button>}
        {access?.canReschedule&&<button type="button" onClick={beginReschedule} disabled={!selected.meeting.rescheduleAllowed||saving||detailStale}
        className="rounded-lg border border-indigo-200 bg-white px-4 py-2.5 text-xs font-semibold text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40">Reschedule meeting</button>}
       {access?.canAssignPm&&(!selected.meeting.assignedPmMemberId||access.canReassignPm)&&<button type="button" onClick={beginAssign} disabled={saving||detailStale}
        className="rounded-lg border border-indigo-200 bg-white px-4 py-2.5 text-xs font-semibold text-indigo-700 disabled:opacity-40">{selected.meeting.assignedPmMemberId?'Reassign PM':'Assign PM'}</button>}
       {access?.canUpdateInvite&&<button type="button" onClick={beginInvite} disabled={saving||detailStale}
        className="rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">Update Invite Accepted</button>}
       {canDelegate&&<button type="button" onClick={()=>{setAction('none');setAtlTab('followups')}} disabled={saving||detailStale}
        className="rounded-lg bg-indigo-700 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">Update SDR Follow-up</button>}
      </div>
      {access?.readOnly&&<p className="mt-3 text-xs text-slate-600">View only: this role cannot modify meeting outcomes, rescheduling, or invitation acceptance here.</p>}
      {['Declined','Cancelled'].includes(selected.meeting.status)?<p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700"><strong>{selected.meeting.status}</strong> · PM attendance update not required.{selected.meeting.dispositionSource&&(' Reported via '+({SDR_FOLLOWUP:'SDR follow-up',VIKTOR:'Viktor',LYNX_PM:'LYNX PM',SLACK_PM:'Slack PM',SLACK:'Slack'} as Record<string,string>)[selected.meeting.dispositionSource]||'')}</p>:access?.canOutcome&&!selected.meeting.writable&&<p className="mt-3 text-xs text-amber-700">Attendance updates are available only for approved production meetings.</p>}
      {access?.canReschedule&&selected.meeting.origin==='QFR'&&<p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
       CHUCK can update the operational schedule for approved numeric QFR meetings. The source workbook and external calendar still require separate reconciliation.</p>}
     </section>}
     {notice&&<p role="status" className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">{notice}</p>}
     {detailStale&&<div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">A write was accepted. Reload the authoritative meeting before making any further changes. <button type="button" disabled={saving} className={control} onClick={()=>void open(selected.meeting.id)}>Reload meeting</button></div>}
     {action!=='none'&&!detailStale&&<form onSubmit={e=>void save(e)} className={card+' p-4'}>
      <div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">{action==='cancel'?'Confirm meeting cancellation':action==='assign'?(selected.meeting.assignedPmMemberId?'Reassign responsible PM':'Assign responsible PM'):action==='invite'?'Update invitation acceptance':action==='outcome'?'CHUCK Ops Meeting Update':'Original CHUCK Reschedule form'}</h3>
       <button type="button" onClick={()=>setAction('none')} className="text-xs font-semibold text-slate-500">Cancel</button>
      </div>
      {action==='cancel'?<p className="rounded-lg border border-red-100 bg-red-50 p-3 text-xs leading-5 text-red-900">Mark this meeting as Cancelled. No attendance, rating, notes or assigned AM are required. CHUCK will stop pending follow-up reminders and retain the original booking and meeting history. This does not cancel the external calendar invitation.</p>:action==='assign'?<div className="grid gap-3">
       <p className="rounded-lg bg-indigo-50 p-3 text-xs text-indigo-800">All active PMs can assign an unassigned meeting. Only Baruch and Pedro can reassign an existing meeting. APMs are excluded.</p>
       <label className="text-xs font-semibold">Responsible PM
        <select aria-label="Responsible PM" required className={input+' mt-1'} value={assignedMemberId} onChange={e=>setAssignedMemberId(e.target.value)}>
         <option value="">Choose PM</option>{pmOptions.map(pm=><option key={pm.value} value={pm.value}>{pm.label}</option>)}
        </select>
       </label>
      </div>:action==='invite'?<div className="grid gap-3 sm:grid-cols-2">
       <p className="rounded-lg bg-indigo-50 p-3 text-xs leading-5 text-indigo-800 sm:col-span-2">Only verified SDR ATLs/TLs can change this field here. Updates are audited and retained across QFR imports; the original workbook and calendar are not edited.</p>
       <label className="text-xs font-semibold">Invite accepted
        <select aria-label="Invite accepted" required className={input+' mt-1'} value={inviteChoice} onChange={e=>setInviteChoice(e.target.value)}>
         <option value="YES">Yes</option><option value="NO">No</option><option value="NOT_RECORDED">Not recorded</option>
        </select></label>
       <label className="text-xs font-semibold sm:col-span-2">Reason / verification evidence
        <textarea required minLength={3} maxLength={240} className={input+' mt-1 min-h-[72px]'}
         value={inviteReason} onChange={e=>setInviteReason(e.target.value)}
         placeholder="How was the acceptance status verified?"/></label>
      </div>:action==='outcome'?<div className="grid gap-3 sm:grid-cols-2">
       <label className="block text-xs font-semibold">Prospect showed?
        <select aria-label="Prospect showed?" required className={input+' mt-1'} value={prospectShowed} onChange={e=>setProspectShowed(e.target.value)}>
         <option value="">Choose</option><option value="YES">Yes</option><option value="NO">No</option></select>
       </label>
       <label className="block text-xs font-semibold">Client showed?
        <select aria-label="Client showed?" required className={input+' mt-1'} value={clientShowed} onChange={e=>setClientShowed(e.target.value)}>
         <option value="">Choose</option><option value="YES">Yes</option><option value="NO">No</option></select>
       </label>
       <label className="block text-xs font-semibold">Rating (1–10){prospectShowed==='YES'?' · required':''}
        <select aria-label={'Rating (1–10)'+(prospectShowed==='YES'?' · required':'')} required={prospectShowed==='YES'} className={input+' mt-1'} value={rating} onChange={e=>setRating(e.target.value)}>
         <option value="">Not provided</option>{Array.from({length:10},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}</select>
       </label>
       <label className="block text-xs font-semibold sm:col-span-2">Notes (optional)
        <textarea className={input+' mt-1 min-h-[80px] resize-y'} maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)}
         placeholder="Attendance and next steps"/></label>
      </div>:<div className="grid gap-3 sm:grid-cols-2">
       <p className="rounded-lg bg-indigo-50 p-3 text-xs leading-5 text-indigo-800 sm:col-span-2">
        Use the prospect's local date, wall-clock time and time zone, exactly as in CHUCK's original Slack rescheduling form. CHUCK validates DST and converts to CT/IST. CHUCK-origin identity corrections require ATL/TL approval; QFR identity changes remain source-owned.</p>
       <label className="block text-xs font-semibold">New date (prospect local)
        <input required type="date" className={input+' mt-1'} value={newDate} onChange={e=>setNewDate(e.target.value)}/></label>
       <label className="block text-xs font-semibold">Meeting time (h:mm)
        <input required type="text" placeholder="2:30" pattern="(?:1[0-2]|[1-9]):[0-5][0-9]"
         className={input+' mt-1'} value={newClock} onChange={e=>setNewClock(e.target.value)}/></label>
       <label className="block text-xs font-semibold">AM / PM
        <select aria-label="AM / PM" required className={input+' mt-1'} value={newAmpm} onChange={e=>setNewAmpm(e.target.value)}>
         <option value="AM">AM</option><option value="PM">PM</option></select></label>
       <label className="block text-xs font-semibold">Prospect time zone
        <select aria-label="Prospect time zone" required className={input+' mt-1'} value={newZone} onChange={e=>setNewZone(e.target.value)}>
         {zones.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
       <label className="block text-xs font-semibold">Prospect name
        <input required maxLength={250} readOnly={selected.meeting.origin==='QFR'} className={input+' mt-1'} value={prospectName} onChange={e=>setProspectName(e.target.value)}/></label>
       <label className="block text-xs font-semibold">Prospect email
        <input required type="email" maxLength={254} readOnly={selected.meeting.origin==='QFR'} className={input+' mt-1'} value={prospectEmail} onChange={e=>setProspectEmail(e.target.value)}/></label>
      </div>}
      <button type="submit" disabled={saving} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-40">
       <CheckCircle2 className="size-4"/>{saving?'Saving…':action==='cancel'?'Confirm cancellation':action==='assign'?'Save PM assignment':action==='invite'?'Save Invite Accepted':action==='outcome'?'Save original Ops outcome':'Submit original CHUCK reschedule'}</button>
     </form>}
     {canAtlPanel&&atlTab==='followups'&&canDelegate&&!detailStale&&<Suspense fallback={<p role="status">Loading follow-up actions…</p>}><AtlFollowupActions key={selected.meeting.id} embedded id={selected.meeting.id} onBusyChange={setAtlChildBusy} onClose={()=>setAtlTab('overview')} onChanged={()=>{setDetailStale(true);embeddedMeeting?.onChanged();void open(selected.meeting.id).then(()=>setNotice('Follow-up recorded through CHUCK.'))}}/></Suspense>}
     {canAtlPanel&&(atlTab==='details'||atlTab==='recording'||atlTab==='history')&&!detailStale&&<div className="atl-meeting-panel"><Suspense fallback={<p role="status">Loading QBO evidence…</p>}><AtlMeetingEditor key={selected.meeting.id+'-'+atlTab} id={selected.meeting.id} section={atlTab} onBusyChange={setAtlChildBusy} onCommitted={message=>{setDetailStale(true);embeddedMeeting?.onChanged();void open(selected.meeting.id).then(()=>setNotice(message||'QBO correction saved.'))}}/></Suspense></div>}
     {(!canAtlPanel||atlTab==='followups'&&!canDelegate)&&<section className={card+' p-4'}><div className="mb-3 flex items-center gap-2"><MessageSquareText className="size-4 text-indigo-600"/><h3 className="text-sm font-semibold">SDR follow-up updates</h3></div>
      {selected.meeting.followupConfirmed&&<p role="status" className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
       Prospect confirmed · No additional follow-up is planned for this meeting schedule.</p>}
      {!selected.followups.length?<p className="text-xs text-slate-500">No SDR follow-ups recorded for this meeting.</p>:
       <div className="space-y-2">{selected.followups.map((f,i)=><div key={f.taskId||i} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><div className="flex items-center gap-2"><strong>Follow-up {f.number||i+1}</strong>
         <span className={'rounded-md border px-2 py-1 text-[11px] font-semibold '+followupTint(f.status)}>{followupLabel(f.status)}</span></div>
         <span className="text-slate-500">{f.at?new Date(f.at).toLocaleString(undefined,{hour12:true}):'Date unavailable'}</span></div>
        {f.actor&&<p className="mt-1 text-[11px] text-slate-500">Updated by {f.actor}</p>}
        <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600">{f.notes||'No notes recorded'}</p></div>)}</div>}
     </section>}
     {(!canAtlPanel||atlTab==='history')&&<section className={card+' p-4'}><div className="mb-3 flex items-center gap-2"><UsersRound className="size-4 text-indigo-600"/><h3 className="text-sm font-semibold">Meeting event history</h3></div>
      {!selected.timeline.length?<p className="text-xs text-slate-500">No journey events recorded.</p>:
       <ol className="space-y-2">{selected.timeline.map((ev,i)=><li key={ev.eventId||i} className="border-l-2 border-slate-200 pl-3">
        <p className="text-xs font-semibold">{ev.type==='SDR_FOLLOWUP_UPDATE'?
         'SDR follow-up'+(ev.attempt?' '+ev.attempt:'')+' · '+followupLabel(ev.status):
         ev.type==='VIKTOR_MEETING_UPDATE'?'Viktor · '+ev.status.replaceAll('_',' '):ev.type==='VIKTOR_SDR_DISCREPANCY_RESOLVED'?'Viktor / SDR discrepancy resolved · '+ev.status.replaceAll('_',' '):ev.type.replaceAll('_',' ')+(ev.verdict?' · '+ev.verdict:'')}</p>
        <p className="mt-0.5 text-[11px] text-slate-500">{ev.at?new Date(ev.at).toLocaleString(undefined,{hour12:true}):''}{ev.actor?' · '+ev.actor:''}</p>
        {ev.notes&&<p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{ev.notes}</p>}
       </li>)}</ol>}
     </section>}
    </div>
   </section>
  </div>,document.querySelector('.og-shell')??document.body)}
 </>
}
