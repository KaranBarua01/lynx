import {OgFocusLine,OgToolbar} from '@/features/lynx-og/core-work'
import {useCallback,useEffect,useMemo,useState,type FormEvent} from 'react'
import {useSessionRevision,VerifySessionButton} from '@/features/lynx-otp/session-continuity'
import {Archive,ChevronLeft,ChevronRight,Database,Eye,FileSearch,LockKeyhole,Pencil,RefreshCw,RotateCcw,ShieldAlert,Trash2} from 'lucide-react'
type Field={name:string;type:'text'|'integer'|'real';mode:'standard'|'advanced'|'system';nullable:boolean;description:string}
type RecordRow={id:string;[name:string]:unknown}
type Listing={ok:true;readOnly:true;records:Array<{id:string;account:string|null;qbo:string;recordType:string;status:string|null;achievementDate:string|null;source:string;updatedAt:string}>;hasMore:boolean;offset:number;limit:number}
type Detail={ok:true;readOnly:true;record:RecordRow;source:string;fields:Field[]}
type Preview={before:Record<string,unknown>;after:Record<string,unknown>;warnings:string[];advancedFields:string[];applied:false;ticket:string}
type Capabilities={ok:true;canEdit:boolean;canArchive:boolean;canRestore:boolean;enabled:boolean;requiresFreshOtp:boolean;sourceGuardsReady?:boolean;reason:string}
type Archived={record_id:string;archived_at:string;reason:string}
type ArchivedList={ok:true;records:Archived[];hasMore:boolean;offset:number}
type Action='view'|'edit'|'archive'|'restore'
type Choice={value:string;label:string}
type OptionList={ok:true;readOnly:true;options:Record<string,Choice[]>;authority:Record<string,string>}
const suggestionFields=new Set(['urgency','volume','material','commodity_offered','slot_ct'])
const staffOrClient=new Set(['account','atl','team_lead'])
const friendlyNames:Record<string,string>={account:'Client',qbo:'QBO type',record_type:'Record classification',atl:'ATL owner',team_lead:'Team lead',time_zone:'Time zone',source:'Source',canonical_status:'Meeting / QBO status'}
const input='rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500'
async function call<T extends {ok:boolean}>(url:string,body?:Record<string,unknown>):Promise<T>{
 const response=await fetch(url,{credentials:'same-origin',cache:'no-store',
  ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
 const payload=await response.json().catch(()=>({ok:false})) as T&{error?:string}
 if(!response.ok||payload.ok!==true)throw Error(
  response.status===401?'Your CHUCK OTP session is unavailable. Verify your session; if it expired, sign in again.':
  response.status===403?(payload.error||'QBO permission is required.'):
  payload.error||'QBO record data unavailable')
 return payload
}
function format(value:unknown){
 if(value===null)return 'NULL'
 if(value===undefined)return '—'
 return String(value)
}
function toValue(field:Field,input:string):string|number|null{
 if(input==='')return field.nullable?null:field.type==='text'?'':0
 if(field.type==='text')return input
 const number=Number(input)
 return Number.isFinite(number)?number:null
}
export function AdminQboRecords({viewerMode=false,apiBase='/api/lynx-auth/admin/qbo',automaticAudit=false}:{viewerMode?:boolean;apiBase?:string;automaticAudit?:boolean}){
 const sessionRevision=useSessionRevision()
 const [action,setAction]=useState<Action>('view')
 const [choiceData,setChoiceData]=useState<OptionList|null>(null)
 const [choiceError,setChoiceError]=useState('')
 const [search,setSearch]=useState('')
 const [actualSearch,setActualSearch]=useState('')
 const [offset,setOffset]=useState(0)
 const [list,setList]=useState<Listing|null>(null)
 const [detail,setDetail]=useState<Detail|null>(null)
 const [draft,setDraft]=useState<Record<string,string|number|null>>({})
 const [preview,setPreview]=useState<Preview|null>(null)
 const [archive,setArchive]=useState<{ticket:string;[key:string]:unknown}|null>(null)
 const [reason,setReason]=useState('')
 const auditReason=automaticAudit?(
  action==='archive'?'Verified SDRTL recoverable QBO archive through signed review':
  action==='restore'?'Verified SDRTL QBO restoration through signed review':
  'Verified SDRTL QBO correction through signed review'):reason
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const [loadingList,setLoadingList]=useState(false)
 const [capabilities,setCapabilities]=useState<Capabilities|null>(null)
 const [advancedAcknowledged,setAdvancedAcknowledged]=useState(false)
 const [confirmation,setConfirmation]=useState('')
 const confirmationCode=automaticAudit?(
  action==='archive'?'ARCHIVE':action==='restore'?'RESTORE':'APPLY'):confirmation
 const [success,setSuccess]=useState('')
 const archiveBlockReason=!capabilities?'Archive permissions could not be verified. Reload the page and try again.':
  !capabilities.enabled?'Archive is disabled by deployment policy.':
  capabilities.sourceGuardsReady===false?'Required database source protections are not ready.':
  capabilities.requiresFreshOtp?'Verify your current CHUCK OTP session to unlock archive. The ten-minute security window remains enforced.':
  !capabilities.canArchive?'Your current account does not have QBO archive permission.':
  auditReason.trim().length<12?'Enter an audit reason of at least 12 characters.':
  !archive?'Preview archive impact to obtain a signed confirmation.':
  confirmationCode!=='ARCHIVE'?'Type ARCHIVE to confirm.':''
 const [archivedList,setArchivedList]=useState<ArchivedList|null>(null)
 const [archivedOffset,setArchivedOffset]=useState(0)
 const [restoreIntent,setRestoreIntent]=useState<{id:string;archivedAt:string;ticket:string}|null>(null)
 const load=useCallback(async(query:string,at:number)=>{
  setLoadingList(true);setError('')
  try{
   const result=await call<Listing>(apiBase+'/search?'+new URLSearchParams({
    query,offset:String(at)
   }))
   setList(result)
  }catch(e){setError(e instanceof Error?e.message:'Record search failed')}
  finally{setLoadingList(false)}
 },[apiBase])
 useEffect(()=>{void load('',0)},[load])
 useEffect(()=>{
  if(viewerMode)return
  let alive=true
  void call<OptionList>(apiBase+'/options')
   .then(v=>{if(alive){setChoiceData(v);setChoiceError('')}})
   .catch(e=>{if(alive)setChoiceError(e instanceof Error?e.message:'Verified choices unavailable')})
  return()=>{alive=false}
 },[viewerMode,apiBase,sessionRevision])
 function chooseAction(next:Action){
  if(viewerMode&&next!=='view')return
  setAction(next);setDraft({});setPreview(null);setArchive(null)
  setConfirmation('');setReason('');setRestoreIntent(null);setAdvancedAcknowledged(false)
  setError('');setSuccess('')
  if(next==='restore'&&capabilities?.canRestore)void loadArchived(0)
 }
 useEffect(()=>{
  // Signed intents belong to a specific session. Keep the draft and selected
  // record, but require a new preview after reauthentication.
  setPreview(null);setArchive(null);setRestoreIntent(null);setConfirmation('');setAdvancedAcknowledged(false)
  let active=true
  void call<Capabilities>(apiBase+'/capabilities')
   .then(v=>{if(active)setCapabilities(v)})
   .catch(()=>{if(active)setCapabilities(null)})
  return()=>{active=false}
 },[apiBase,sessionRevision])
 function submitSearch(event:FormEvent){
  event.preventDefault()
  setOffset(0);setActualSearch(search.trim());setDetail(null)
  setPreview(null);setArchive(null)
  void load(search.trim(),0)
 }
 async function select(id:string){
  setBusy(true);setError('');setSuccess('');setDetail(null);setPreview(null);setArchive(null);setRestoreIntent(null);setDraft({});setConfirmation('');setAdvancedAcknowledged(false)
  try{
   const d=await call<Detail>(apiBase+'/record?'+new URLSearchParams({id}))
   setDetail(d)
  }catch(e){setError(e instanceof Error?e.message:'Record unavailable')}
  finally{setBusy(false)}
 }
 const changed=useMemo(()=>{
  if(!detail)return {}
  return Object.fromEntries(Object.entries(draft).filter(([key,v])=>detail.record[key]!==v))
 },[detail,draft])
 const keys=Object.keys(changed)
 function inputChange(name:string,value:string|number|null){
  setDraft(current=>{
   const update={...current,[name]:value}
   if(name==='qbo'&&typeof value==='string')update.record_type=value==='Meeting'?'Meeting':'NonMeeting'
   if(name==='record_type'&&value==='Meeting')update.qbo='Meeting'
   if(name==='record_type'&&value==='NonMeeting'){
    const currentQbo=String(current.qbo??detail?.record.qbo??'')
    update.qbo=currentQbo==='NDA'||currentQbo==='RFQ'?currentQbo:'NDA'
   }
   return update
  })
  setPreview(null);setArchive(null);setConfirmation('');setAdvancedAcknowledged(false)
 }
 async function validateEdits(){
  if(!detail||keys.length===0||auditReason.trim().length<12)return
  setBusy(true);setError('');setPreview(null);setArchive(null)
  try{
   const v=await call<Preview&{ok:true}>(apiBase+'/preview',{
    id:detail.record.id,expectedUpdatedAt:detail.record.updated_at??null,
    patch:changed,reason:auditReason.trim()
   })
   setPreview(v)
  }catch(e){setError(e instanceof Error?e.message:'Edit validation failed')}
  finally{setBusy(false)}
 }
 async function previewArchive(){
  if(!detail||auditReason.trim().length<12)return
  setBusy(true);setError('');setPreview(null);setArchive(null)
  try{
   const v=await call<{ok:true;ticket:string;[key:string]:unknown}>(apiBase+'/archive-preview',{
    id:detail.record.id,expectedUpdatedAt:detail.record.updated_at??null,reason:auditReason.trim()
   })
   setArchive(v)
  }catch(e){setError(e instanceof Error?e.message:'Archive validation failed')}
  finally{setBusy(false)}
 }
 async function applyEdits(){
  if(!detail||!preview||!capabilities?.canEdit||confirmationCode!=='APPLY'||auditReason.trim().length<12)return
  if(preview.advancedFields.length&&!advancedAcknowledged)return
  setBusy(true);setError('');setSuccess('')
  try{
   const result=await call<{ok:true;applied:boolean}>(apiBase+'/edit',{
    id:detail.record.id,expectedUpdatedAt:detail.record.updated_at??null,
    patch:changed,reason:auditReason.trim(),ticket:preview.ticket,
    confirmation:'APPLY',...(preview.advancedFields.length?{advancedConfirmation:'ACCEPT_REPORTING_IMPACT'}:{})
   })
   if(!result.applied)throw Error('Edit was not applied')
   setConfirmation('');setReason('');setPreview(null);setDraft({})
   await select(detail.record.id)
   setSuccess('Changes saved and audited. Source-sync protection keeps the correction.')
   void load(actualSearch,offset)
  }catch(e){setError(e instanceof Error?e.message:'Unable to apply edit');try{setCapabilities(await call<Capabilities>(apiBase+'/capabilities'))}catch{setCapabilities(null)}}
  finally{setBusy(false)}
 }
 async function applyArchive(){
  if(!detail||!archive||!capabilities?.canArchive||confirmationCode!=='ARCHIVE'||auditReason.trim().length<12)return
  setBusy(true);setError('');setSuccess('')
  try{
   const result=await call<{ok:true;applied:boolean}>(apiBase+'/archive',{
    id:detail.record.id,expectedUpdatedAt:detail.record.updated_at??null,
    reason:auditReason.trim(),ticket:archive.ticket,confirmation:'ARCHIVE'
   })
   if(!result.applied)throw Error('Archive was not applied')
   setSuccess('Record archived. Original snapshot and audit retained; reimport suppressed.')
   setDetail(null);setArchive(null);setConfirmation('');setReason('')
   void load(actualSearch,offset)
  }catch(e){
   setError(e instanceof Error?e.message:'Unable to archive record');setArchive(null)
   try{setCapabilities(await call<Capabilities>(apiBase+'/capabilities'))}catch{setCapabilities(null)}
  }
  finally{setBusy(false)}
 }
 async function loadArchived(at=0){
  setBusy(true);setError('')
  try{
   const result=await call<ArchivedList>(apiBase+'/archived?'+new URLSearchParams({offset:String(at)}))
   setArchivedList(result);setArchivedOffset(at)
  }catch(e){setError(e instanceof Error?e.message:'Archived records unavailable')}
  finally{setBusy(false)}
 }
 async function previewRestore(item:Archived){
  if(!capabilities?.canRestore||auditReason.trim().length<12)return
  setBusy(true);setError('');setRestoreIntent(null);setSuccess('')
  try{
   const v=await call<{ok:true;ticket:string}>(apiBase+'/restore-preview',{
    id:item.record_id,archivedAt:item.archived_at,reason:auditReason.trim()
   })
   setRestoreIntent({id:item.record_id,archivedAt:item.archived_at,ticket:v.ticket})
  }catch(e){setError(e instanceof Error?e.message:'Restore preview unavailable')}
  finally{setBusy(false)}
 }
 async function restore(item:Archived){
  if(!capabilities?.canRestore||confirmationCode!=='RESTORE'||auditReason.trim().length<12||
   !restoreIntent||restoreIntent.id!==item.record_id||
   restoreIntent.archivedAt!==item.archived_at)return
  setBusy(true);setError('');setSuccess('')
  try{
   const result=await call<{ok:true;applied:boolean}>(apiBase+'/restore',{
    id:item.record_id,archivedAt:item.archived_at,reason:auditReason.trim(),
    ticket:restoreIntent.ticket,confirmation:'RESTORE'
   })
   if(!result.applied)throw Error('Restore was not applied')
   setSuccess('Record restored from the saved full-field snapshot and audited.')
   setConfirmation('');setReason('');setRestoreIntent(null)
   await loadArchived(archivedOffset)
   void load(actualSearch,offset)
  }catch(e){setError(e instanceof Error?e.message:'Restore could not complete');try{setCapabilities(await call<Capabilities>(apiBase+'/capabilities'))}catch{setCapabilities(null)}}
  finally{setBusy(false)}
 }
 const partition=(kind:Field['mode'])=>detail?.fields.filter(f=>f.mode===kind)||[]
 const source=detail?.source??'unknown'
 const disabled=!detail||busy
 const renderGroup=(title:string,kind:Field['mode'])=>{
  const fields=partition(kind)
  if(!fields.length)return null
  return <section className="mt-5">
   <h4 className="mb-3 text-sm font-bold text-slate-800">{title} <span className="ml-1 text-xs font-normal text-slate-500">({fields.length} fields)</span></h4>
   <div className="grid gap-3 sm:grid-cols-2">
    {fields.map(f=>{
     const original=detail!.record[f.name]
     const controlled=f.name in draft?draft[f.name]:original
     const value=controlled===null||controlled===undefined?'':String(controlled)
     const modified=f.name in changed
     const options=choiceData?.options[f.name]||[]
     const useSuggestions=suggestionFields.has(f.name)&&options.length>0
     const mustSelect=staffOrClient.has(f.name)||f.name==='qbo'||f.name==='record_type'||f.name.startsWith('is_')
     const useDropdown=!useSuggestions&&(options.length>0||mustSelect)
     const legacy=value!==''&&!options.some(option=>option.value===value)
     const asDate=['booked_date','actual_date','achievement_date','week_start'].includes(f.name)&&
      (!value||/^\\d{4}-\\d{2}-\\d{2}$/.test(value))
     const asTime=f.name==='meeting_time'&&(!value||/^\\d{2}:\\d{2}$/.test(value))
     return <label key={f.name} className={'rounded-xl border p-3 '+(modified?'border-indigo-300 bg-indigo-50':'border-slate-200 bg-white')}>
      <span className="mb-1.5 block break-words text-xs font-semibold text-slate-700">{friendlyNames[f.name]||f.name.replaceAll('_',' ')}</span>
      {viewerMode||action!=='edit'?<div className="break-words rounded-lg bg-slate-50 p-2 text-xs text-slate-700">{format(original)}</div>:
       kind==='system'?<div className="break-words rounded-lg bg-slate-50 p-2 text-xs text-slate-700">{format(original)}</div>:
       useDropdown?
        <select className={input+' w-full'} value={value}
         disabled={busy||!options.length}
         aria-label={friendlyNames[f.name]||f.name.replaceAll('_',' ')}
         onChange={e=>inputChange(f.name,f.type==='text'?(e.target.value||null):toValue(f,e.target.value))}>
         <option value="" disabled={!f.nullable}>Select {friendlyNames[f.name]||f.name.replaceAll('_',' ')}…</option>
         {legacy&&<option value={value} disabled>Existing legacy value: {value}</option>}
         {options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
        </select>:
       f.name==='call_summary'?<textarea rows={3} className={input+' w-full'} value={value}
        onChange={e=>inputChange(f.name,e.target.value)}/>:
       <><input className={input+' w-full'} value={value} disabled={busy}
        type={asDate?'date':asTime?'time':f.type==='text'?'text':'number'}
        list={useSuggestions?'qbo-suggest-'+f.name:undefined}
        step={f.type==='integer'?'1':'any'} maxLength={f.type==='text'?100000:undefined}
        onChange={e=>inputChange(f.name,toValue(f,e.target.value))}/>
        {useSuggestions&&<datalist id={'qbo-suggest-'+f.name}>
         {options.map(option=><option key={option.value} value={option.value}/>)}
        </datalist>}</>}
      {action==='edit'&&!viewerMode&&kind!=='system'&&<div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
       <span>{modified?'Changed from '+format(original):f.nullable?'Nullable':'Required'}
        {staffOrClient.has(f.name)&&<span className="ml-1 text-indigo-700">Verified registry options</span>}
        {useSuggestions&&<span className="ml-1 text-indigo-700">Suggestions; custom text allowed</span>}
       </span>
       <span className="flex gap-2">{f.nullable&&f.name!=='account'&&<button type="button" className="text-indigo-700 underline" onClick={()=>inputChange(f.name,null)}>Set NULL</button>}
        {f.name in draft&&<button type="button" className="text-indigo-700 underline" onClick={()=>{setDraft(x=>{const y={...x};delete y[f.name];return y});setPreview(null)}}>Revert</button>}</span>
      </div>}
     </label>
    })}
   </div>
  </section>
 }
 return <section aria-label="QBO Records administrator" className="og-qbo-editor space-y-5">
  <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-xs leading-5 text-indigo-900">
   <p className="flex items-center gap-2 font-bold"><Database className="h-4 w-4"/>Canonical QBO Records · {viewerMode?'management read only':'action-first editor'}</p>
   <p className="mt-1">{viewerMode?'Search and inspect QBO records. All edits, approvals, archive and restore actions are disabled.':'Search all 51 QBO fields, preview corrections, and review archive impact. Saving requires a separate current grant, source-sync protection and a recent CHUCK OTP login.'}</p>
  </div>
  {!viewerMode&&<section className="rounded-xl border border-slate-200 bg-white p-4" aria-label="Choose QBO action">
   <h3 className="text-sm font-bold text-slate-900">What would you like to do?</h3>
   <p className="mt-1 text-xs text-slate-600">Choose an action first, then select a QBO record below. Delete is a recoverable archive, not an irreversible purge.</p>
   <div className="og-action-grid mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
    {([
     {key:'view' as const,label:'View record',Icon:Eye},
     {key:'edit' as const,label:'Edit details',Icon:Pencil},
     {key:'archive' as const,label:'Delete / Archive',Icon:Trash2},
     {key:'restore' as const,label:'Restore',Icon:RotateCcw}
    ]).map(item=><button key={item.key} type="button"
     aria-pressed={action===item.key} onClick={()=>chooseAction(item.key)}
     className={'flex items-center justify-center gap-2 rounded-lg border px-3 py-3 text-xs font-semibold transition '+(
       action===item.key?'border-indigo-600 bg-indigo-600 text-white':
       'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300'
     )}>
     <item.Icon className="h-4 w-4" aria-hidden="true"/>{item.label}
    </button>)}
   </div>
   {action==='archive'&&<p className="mt-3 text-xs text-amber-800">Policy A: original data, linked intake references and audit trail must remain recoverable. Archive requires a signed preview and the ARCHIVE confirmation.</p>}
   {(action==='edit'||action==='archive'||action==='restore')&&!capabilities?.enabled&&
    <p className="mt-3 text-xs font-medium text-amber-800">Write operations are currently locked by deployment policy. You can inspect or preview permitted changes.</p>}
   {action==='edit'&&choiceError&&<p role="status" className="mt-2 text-xs text-amber-800">Choice catalog unavailable: {choiceError}. Client and employee reassignment controls are locked until verified options load.</p>}
  </section>}
  <OgFocusLine>Find a source record</OgFocusLine><OgToolbar label="Search QBO records"><form onSubmit={submitSearch} className="flex flex-wrap gap-2">
   <input className={input+' min-w-0 flex-1'} value={search} maxLength={40} placeholder="Response ID, account, company or prospect"
    aria-label="Search QBO records" onChange={e=>setSearch(e.target.value)}/>
   <button className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white">Search</button>
  </form></OgToolbar>
  <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700" role="status">
   {capabilities?.canEdit||capabilities?.canArchive?
    'Audited write access available for currently granted actions; each change requires explicit confirmation.':
    capabilities?.reason||'QBO record editing and deletion are unavailable.'}
   {!viewerMode&&capabilities?.enabled&&<div className="mt-2 flex flex-wrap items-center gap-2"><VerifySessionButton disabled={busy}>Verify session with CHUCK OTP</VerifySessionButton>{capabilities.requiresFreshOtp&&<span className="font-semibold text-amber-800">Verify here, then preview the same draft again. No logout required.</span>}</div>}
  </div>
  {success&&<p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</p>}
  {error&&<p role="alert" className="rounded-lg border border-rose-100 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
  <div className="rounded-xl border border-slate-200">
   <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-3 text-xs text-slate-500">
    <span>{loadingList?'Loading records…':(list?.records.length??0)+' records in this page'}</span>
    <div className="flex gap-2">
     <button className="rounded-lg border border-slate-200 p-2 disabled:opacity-30" type="button" disabled={offset===0||loadingList}
      aria-label="Previous QBO page" onClick={()=>{const n=Math.max(0,offset-25);setOffset(n);void load(actualSearch,n)}}><ChevronLeft className="h-4 w-4"/></button>
     <button className="rounded-lg border border-slate-200 p-2 disabled:opacity-30" type="button" disabled={!list?.hasMore||loadingList}
      aria-label="Next QBO page" onClick={()=>{const n=offset+25;setOffset(n);void load(actualSearch,n)}}><ChevronRight className="h-4 w-4"/></button>
    </div>
   </div>
   <div className="max-h-96 overflow-auto">
    <table className="w-full min-w-[620px] text-left text-xs">
     <thead className="sticky top-0 bg-slate-50 text-slate-500"><tr>{['Response ID','Client','QBO','Status','Achievement','Source'].map(v=><th key={v} className="px-3 py-2">{v}</th>)}</tr></thead>
     <tbody>{(list?.records||[]).map(r=><tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50">
      <td className="px-3 py-2"><button type="button" className="font-bold text-indigo-700 underline" onClick={()=>void select(r.id)}>{r.id}</button></td>
      <td className="px-3 py-2">{format(r.account)}</td><td className="px-3 py-2">{r.qbo}</td>
      <td className="px-3 py-2">{format(r.status)}</td><td className="px-3 py-2">{format(r.achievementDate)}</td>
      <td className="px-3 py-2">{r.source}</td>
     </tr>)}</tbody>
    </table>
   </div>
  </div>
  {detail&&<div className="og-control-record-detail rounded-xl border border-slate-200 bg-slate-50 p-4">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <div><h3 className="flex items-center gap-2 font-bold"><FileSearch className="h-4 w-4"/>{detail.record.id}</h3>
     <p className="mt-1 text-xs text-slate-500">Source: {source} · Version: {format(detail.record.updated_at)}</p>
    </div>
    <button type="button" className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" onClick={()=>void select(detail.record.id)}>
     <RefreshCw className="h-4 w-4"/>Reload current record
    </button>
   </div>
   {(action==='view'||action==='edit')&&<>
    {renderGroup('Standard record fields','standard')}
    {renderGroup('Advanced: affects ownership, status or reporting','advanced')}
    {renderGroup('System-managed (read only)','system')}
   </>}
   {!viewerMode&&(action==='edit'||action==='archive')&&<>{!automaticAudit&&<div className="mt-5 space-y-3 rounded-lg border border-slate-200 bg-white p-4">
    <label className="block text-xs font-semibold text-slate-700">Required audit reason (12+ characters)
     <textarea className={input+' mt-2 w-full'} rows={2} maxLength={500}
      value={reason} onChange={e=>{setReason(e.target.value);setConfirmation('');setPreview(null);setArchive(null);setRestoreIntent(null)}}/>
    </label>
    <label className="block text-xs font-semibold text-slate-700">Confirmation text (APPLY, ARCHIVE or RESTORE)
     <input className={input+' mt-2 w-full'} value={confirmation} maxLength={12}
      onChange={e=>setConfirmation(e.target.value.toUpperCase())}
      placeholder="Type the action to confirm"/>
    </label>
   </div>}
   {action==='edit'&&<><div className="mt-5 flex flex-wrap gap-3">
    <button type="button" disabled={disabled||!keys.length||auditReason.trim().length<12} onClick={()=>void validateEdits()}
     className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-40">Preview {keys.length} field changes</button>
    <button type="button" onClick={()=>void applyEdits()}
     disabled={disabled||!capabilities?.canEdit||!preview||confirmationCode!=='APPLY'||auditReason.trim().length<12||
      (preview.advancedFields.length>0&&!advancedAcknowledged)}
     className="flex items-center gap-2 rounded-lg border border-indigo-200 px-4 py-2 text-xs font-semibold text-indigo-700 disabled:text-slate-400 disabled:opacity-50">
     {capabilities?.canEdit?'Apply & audit correction':'Apply changes (locked)'}
     {!capabilities?.canEdit&&<LockKeyhole className="h-4 w-4"/>}
    </button>
   </div>
   {preview&&<div className="mt-4 rounded-xl border border-indigo-200 bg-white p-4 text-xs">
    <h4 className="font-bold text-indigo-800">Validated field changes · not saved</h4>
    {Object.keys(preview.after).map(k=><p key={k} className="mt-2 break-words">{k}: {format(preview.before[k])} → {format(preview.after[k])}</p>)}
    {preview.warnings.map(x=><p key={x} className="mt-2 flex gap-2 text-amber-800"><ShieldAlert className="h-4 w-4 shrink-0"/>{x}</p>)}
    {preview.advancedFields.length>0&&<label className="mt-3 flex items-start gap-2 border-t border-indigo-100 pt-3 text-xs font-semibold text-amber-900">
     <input type="checkbox" checked={advancedAcknowledged} onChange={e=>setAdvancedAcknowledged(e.target.checked)}/>
     I reviewed the changes to QBO attribution, reporting or computed status.
    </label>}
   </div>}</>}
   {action==='archive'&&<section className="mt-6 border-t border-slate-200 pt-5">
    <h4 className="flex items-center gap-2 text-sm font-bold"><Archive className="h-4 w-4"/>Delete / archive (recoverable)</h4>
    <p className="mt-2 text-xs text-slate-600">Archive is the intended administrator deletion path. The underlying data and audit evidence must remain recoverable and must not be reimported by QFR or CHUCK.</p>
    <div className="mt-2 flex gap-3">
     <button type="button" disabled={disabled||auditReason.trim().length<12} onClick={()=>void previewArchive()}
      className="rounded-lg border border-indigo-200 bg-white px-4 py-2 text-xs font-semibold text-indigo-700 disabled:opacity-40">Preview archive impact</button>
     <button type="button" onClick={()=>void applyArchive()}
      disabled={disabled||!capabilities?.canArchive||!archive||confirmationCode!=='ARCHIVE'||auditReason.trim().length<12}
      className="rounded-lg border border-rose-200 bg-white px-4 py-2 text-xs font-semibold text-rose-700 disabled:text-slate-400 disabled:opacity-50">
      {capabilities?.canArchive?'Archive & audit record':'Delete / archive (locked)'}
     </button>
    </div>
    {archiveBlockReason&&<div role="status" className="mt-3 rounded-lg border border-amber-200 bg-white p-3 text-xs text-amber-900">
     <p>{archiveBlockReason}</p>
     {capabilities?.requiresFreshOtp&&capabilities.enabled&&<VerifySessionButton disabled={busy}>Verify session to archive</VerifySessionButton>}
    </div>}
    {archive&&<div className="mt-3 rounded-lg bg-white p-4 text-xs text-slate-700">
     <strong>Archive preview: no changes made</strong>
     <p className="mt-2">Canonical CHUCK submission linked: {format(archive.linkedSubmissionEvidence)}</p>
     <p className="mt-2">{format(archive.effect)}</p>
    </div>}
   </section>}
</>}
  </div>}
  {action==='restore'&&!viewerMode&&<section className="mt-5 rounded-lg border border-slate-200 bg-white p-4">
    <div className="flex items-center justify-between gap-3">
     <h4 className="text-sm font-bold text-slate-800">Restore an archived QBO</h4>
     <button type="button" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold"
      disabled={busy||!capabilities?.canRestore} onClick={()=>void loadArchived(0)}>Load archived records</button>
    </div>
    <p className="mt-1 text-xs text-slate-600">Restore uses the original 51-column snapshot and automatically records the verified actor and the operation.</p>
    {!capabilities?.canRestore&&<p role="status" className="mt-3 text-xs text-amber-800">Restore is unavailable until the approved QBO archive release is activated.</p>}
    {!automaticAudit&&<><label className="mt-4 block text-xs font-semibold">Audit reason (12–500 characters)
     <textarea rows={2} maxLength={500} value={reason}
      onChange={e=>{setReason(e.target.value);setRestoreIntent(null);setConfirmation('')}}
      className={input+' mt-2 w-full'}/>
    </label>
    <label className="mt-3 block text-xs font-semibold">Type RESTORE to confirm
     <input value={confirmation} className={input+' mt-2 w-full'} maxLength={12}
      onChange={e=>setConfirmation(e.target.value.toUpperCase())}/>
    </label></>}
    {archivedList?.records.map(item=><div key={item.record_id} className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
     <div><strong>{item.record_id}</strong>
      <p className="mt-1 text-slate-500">Archived {item.archived_at} · {item.reason}</p>
     </div>
     <div className="flex flex-wrap gap-2">
      <button type="button" onClick={()=>void previewRestore(item)}
       disabled={busy||!capabilities?.canRestore||auditReason.trim().length<12}
       className="rounded-lg border border-indigo-200 px-3 py-2 font-semibold text-indigo-700 disabled:opacity-40">Preview restore</button>
      <button type="button" onClick={()=>void restore(item)}
       disabled={busy||!capabilities?.canRestore||confirmationCode!=='RESTORE'||auditReason.trim().length<12||
        restoreIntent?.id!==item.record_id||restoreIntent?.archivedAt!==item.archived_at}
       className="rounded-lg border border-indigo-200 px-3 py-2 font-semibold text-indigo-700 disabled:opacity-40">Restore & audit</button>
     </div>
    </div>)}
    {archivedList?.hasMore&&<button type="button" className="mt-3 text-xs text-indigo-700 underline"
     onClick={()=>void loadArchived(archivedOffset+25)} disabled={busy}>More archived records</button>}
   </section>}
 </section>
}
