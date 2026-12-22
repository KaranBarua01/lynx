import {ALL_QBO_COLUMNS,resolveQboExportColumns,type QboExportColumnId,type QboExportRow,type QboExportCell} from '../../features/exports/qbo-export-columns.ts'
import {qboLegacyDataQuality} from '../../features/exports/qbo-export-policy.ts'
import {normalizeMeetingOutcome} from '../../features/sdr-insights/model.ts'
import {NEEDS_RESCHEDULING_LABEL} from '../../features/prototype/meeting-outcome-label.ts'

export type RawQboExportRow=Record<string,unknown>
const withheld=new Set<string>(['call_summary','pm_notes',...Array.from({length:5},(_,i)=>'followup_'+(i+1)),...Array.from({length:3},(_,i)=>'reschedule_'+(i+1))])
// Free-form notes and individual raw event fields stay withheld until their
// shapes and privacy rules are reviewed. Counts/status/dates remain available.
export const DIRECT_QBO_COLUMNS=ALL_QBO_COLUMNS.filter(id=>!withheld.has(id))

const dateParams=new Set(['date_basis','from','to'])

export function parseQboDownloadColumns(url:URL):QboExportColumnId[]{
 const params=url.searchParams
 let selection:string[]
 if(params.has('download')){
  // Native GET form. A marker distinguishes a Response-ID-only download
  // from opening the selector. Never accept an actor or scope parameter.
  if(params.getAll('download').length!==1||params.get('download')!=='1'||
   [...params.keys()].some(k=>k!=='download'&&k!=='field'&&!dateParams.has(k)))throw Error('Unsupported export parameter')
  selection=params.getAll('field')
 }else{
  if([...params.keys()].some(k=>k!=='columns'&&!dateParams.has(k))||params.getAll('columns').length>1)throw Error('Unsupported export parameter')
  const raw=params.get('columns')
  if(raw===null)return [...DIRECT_QBO_COLUMNS]
  if(raw.length>4096)throw Error('Invalid export columns')
  selection=raw===''?[]:raw.split(',')
 }
 const ids=resolveQboExportColumns(selection)
 if(ids.some(id=>withheld.has(id)))throw Error('Restricted export column')
 return ids
}
const text=(v:unknown)=>typeof v==='string'?v.trim():''
const clean=(v:unknown):QboExportCell=>{
 if(v===null||v===undefined||v==='')return null
 if(typeof v==='number')return Number.isFinite(v)?v:null
 if(typeof v==='boolean')return v
 if(typeof v!=='string')return null
 // Free-form structured values, explicit member identifiers and contact data
 // are not part of this download. Field-level allowlists below further limit activity.
 if(/^\s*[\[{]/u.test(v)||/\b(?:slack_member_id|member_id|user_id|token|api[_ -]?key|session[_ -]?hash)\s*[:=]/i.test(v))return '[Redacted]'
 return v.replace(/\b[UW][A-Z0-9]{8,16}\b/g,'[Redacted]')
  .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[Redacted]')
  .replace(/(?:\+?\d[\d ().-]{7,}\d)/g,(m)=>/^\d{4}-\d{2}-\d{2}$/.test(m.trim())?m:'[Redacted]')
}
const label=(v:unknown)=>text(v)?clean(v):'Unresolved'
const status=(v:unknown)=>text(v).toLowerCase().replace(/[_-]/g,' ')
const flag=(v:unknown)=>v===1||v===true||v==='1'
const yesNo=(v:unknown)=>flag(v)?'Yes':v===0||v===false||v==='0'?'No':'Unknown'
const approval=(v:unknown)=>['yes','approved'].includes(status(v))?'Approved':['no','rejected'].includes(status(v))?'Rejected':'Unrecorded'
const workflow=(v:unknown,present:boolean,meeting:boolean)=>{
 if(!present)return meeting?'Unrecorded':'N/A'
 const s=status(v)
 return ['approved','rejected','pending','unverified'].includes(s)?s[0].toUpperCase()+s.slice(1):'Unrecorded'
}
const day=(v:unknown):string|null=>{
 const s=text(v)
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null
 const d=new Date(s+'T00:00:00Z')
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:null
}

export type QboExportDateRange={basis:'reference'|'achievement'|'booked'|'scheduled';from:string|null;to:string|null}
export function parseQboExportDateRange(url:URL):QboExportDateRange{
 const params=url.searchParams
 for(const key of dateParams)if(params.getAll(key).length>1)throw Error('Duplicate date parameter')
 const basis=params.get('date_basis')??'reference'
 if(basis!=='reference'&&basis!=='achievement'&&basis!=='booked'&&basis!=='scheduled')throw Error('Invalid date basis')
 const bound=(key:string)=>{
  const raw=params.get(key)
  if(raw===null||raw==='')return null
  if(day(raw)!==raw)throw Error('Invalid date')
  return raw
 }
 const from=bound('from'),to=bound('to')
 if(from&&to&&from>to)throw Error('Invalid date range')
 return {basis,from,to}
}
export function qboExportDate(row:QboExportRow,basis:QboExportDateRange['basis']):string|null{
 if(basis==='achievement')return day(row.achievement_date)
 if(basis==='booked')return day(row.booked_date)
 if(basis==='scheduled')return day(row.scheduled_date)
 return day(row.achievement_date)??day(row.booked_date)??day(row.scheduled_date)
}
/** Date filtering only removes already-authorized rows. Preserve unknown dates
 * when no range is supplied, and never overwrite recorded source dates. */
export function selectQboRowsByDate(rows:readonly QboExportRow[],range:QboExportDateRange):QboExportRow[]{
 const {basis,from,to}=range
 return rows.map(row=>({row,date:qboExportDate(row,basis)}))
  .filter(({date})=>!from&&!to||date!==null&&(!from||date>=from)&&(!to||date<=to))
  .sort((a,b)=>(a.date??'9999-99-99').localeCompare(b.date??'9999-99-99')||a.row.response_id.localeCompare(b.row.response_id))
  .map(({row})=>row)
}

// Only date/time shaped source values; avoid treating arbitrary JSON as history.
const dateTime=(v:unknown):QboExportCell=>{
 const s=text(v)
 return s&&/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(s)&&day(s.slice(0,10))?s:null
}
const activityStatus=(v:unknown):QboExportCell=>{
 if(v===null||v===undefined||v==='')return null
 if(v===0||v===1)return v
 const d=dateTime(v)
 if(d!==null)return d
 const s=status(v)
 return ['pending','approved','rejected','unverified','scheduled','completed','done','not started','in progress','reported','booked','confirmed','cancelled','canceled','rescheduled','overdue','sent','skipped','open','closed','yes','no','due','not due'].includes(s)?s:'Unresolved'
}
const number=(v:unknown):QboExportCell=>typeof v==='number'&&Number.isFinite(v)?v:null
const time=(v:unknown)=>/^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:\s?[AP]M)?$/i.test(text(v))?text(v):null

export function normalizeQboExportRow(raw:RawQboExportRow,today:string):QboExportRow{
 const rawId=raw.response_id
 const id=typeof rawId==='number'&&Number.isSafeInteger(rawId)&&rawId>0?String(rawId):rawId
 if(typeof id!=='string'||!id.trim())throw Error('Invalid Response ID')
 const meeting=raw.qbo_type==='Meeting'
 if(!meeting&&raw.qbo_type!=='NDA'&&raw.qbo_type!=='RFQ')throw Error('Invalid QBO type')
 const present=raw.activity_present===1
 const master=approval(raw.master_approval),flow=workflow(raw.workflow_approval,present,meeting)
 const date=day(raw.scheduled_date)
 const canonical=normalizeMeetingOutcome(raw.source_verdict,raw.source_event,date,today)
 const cancelled=flag(raw.is_cancelled)||canonical==='cancelled'
 const rescheduled=flag(raw.is_rescheduled)||canonical==='rescheduled'
 const show=flag(raw.is_show)||canonical==='show'
 const noShow=flag(raw.is_no_show)||canonical==='no_show'
 const conflict=(cancelled&&rescheduled)||(!cancelled&&!rescheduled&&show&&noShow)
 let outcome='N/A'
 if(meeting)outcome=conflict?'Unresolved':cancelled?'Cancelled':rescheduled?'Rescheduled':
  date&&date>today?'Unresolved':show?'Show':noShow?'No Show':'Unresolved'
 // A recorded PM attendance (prospect present) on a Show wins over the old reschedule flag.
 if(meeting&&!cancelled&&show&&!noShow&&Number(raw.pm_prospect_showed)===1)outcome=Number(raw.pm_client_showed)===0?NEEDS_RESCHEDULING_LABEL:'Show'
 const name=label(raw.sdr_name),recordedAtl=label(raw.recorded_atl_name),recordedTl=label(raw.recorded_tl_name)
 const basis=raw.attribution_basis==='INTAKE_RECORDED_SDR'?'Historical record':
  raw.attribution_basis==='CURRENT_EMAIL_CANDIDATE_ONLY'?'Current email candidate':
  raw.attribution_basis==='FORMER_SDR_EMAIL'?'Former SDR email (team of record date)':
  raw.attribution_basis==='UNRESOLVED_OR_CONFLICTING'?'SDR attribution unresolved or conflicting':'Recorded TL; SDR unresolved'
 const quality=name==='Unresolved'?'Unresolved':basis==='Historical record'?'Verified':'Candidate'
 const gap=name==='Unresolved'||recordedAtl==='Unresolved'||recordedTl==='Unresolved'||master==='Unrecorded'||
  (meeting&&(!present||outcome==='Unresolved'||flow==='Unrecorded'))
 const discrepancy=present&&flow!=='N/A'&&master!==flow
 const out:QboExportRow={response_id:id}
 for(const key of ['account','company','prospect','title','qbo_type','record_type','source','time_zone','client_invited','invite_accepted','source_verdict','source_event','material','volume','commodity','specific_part','urgency'] as const)out[key]=clean(raw[key])
 for(const key of ['achievement_date','booked_date','scheduled_date'] as const)out[key]=day(raw[key])
 for(const key of ['meeting_datetime_ct','meeting_datetime_ist','pm_update_date','next_followup_due','next_action_due','source_record_updated','activity_updated'] as const)out[key]=dateTime(raw[key])
 for(const key of ['sdr_rating','tl_rating','pm_rating','followup_count','reschedule_count'] as const)out[key]=number(raw[key])
 for(const key of ['sdr_booking','atl_approval','tl_review','sdr_scheduling','reporting','next_followup_status'] as const)out[key]=activityStatus(raw[key])
 return {...out,sdr_name:name,recorded_atl_name:recordedAtl,recorded_tl_name:recordedTl,
  current_atl_name:label(raw.current_atl_name),current_tl_name:label(raw.current_tl_name),
  attribution_basis:basis,attribution_quality:quality,
  metrics_eligible:!meeting||master==='Approved'?'Yes':'No',
  meeting_time:time(raw.meeting_time),master_approval:master,workflow_approval:flow,
  approval_discrepancy:discrepancy?'Yes':'No',meeting_outcome:outcome,
  cancelled:meeting?yesNo(raw.is_cancelled):'N/A',rescheduled:meeting?yesNo(raw.is_rescheduled):'N/A',
  pm_prospect_showed:meeting?yesNo(raw.pm_prospect_showed):'N/A',pm_client_showed:meeting?yesNo(raw.pm_client_showed):'N/A',
  activity_present:present?'Yes':'No',legacy_data_quality:qboLegacyDataQuality(out.achievement_date,gap,out.booked_date,out.scheduled_date),
  status_quality:conflict?'Conflicting outcome evidence':discrepancy?'Approval discrepancy':meeting&&outcome==='Unresolved'?'Outcome unresolved':'No flagged status conflict'}
}
