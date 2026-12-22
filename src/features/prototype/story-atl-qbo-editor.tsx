import {useEffect,useState,type FormEvent} from 'react'
import {Link} from 'react-router-dom'
type RecordData={history?:{recorded_at:string;actor_member_id:string;reason:string;action:string}[];record:Record<string,string|number|null>;fields:string[];canEdit:boolean;canReplaceRecording:boolean;audioAvailable:boolean;recordingLink:string|null;slackSync:string|null;reason:string}
const labels:Record<string,string>={company_name:'Company',prospect_name:'Prospect name',prospect_email:'Prospect email',job_title:'Job title',phone_number:'Phone number',source:'Source',material:'Material',volume:'Volume',commodity_offered:'Commodity',specific_part:'Specific part',urgency:'Urgency',call_summary:'Call summary'}
const root='/api/lynx-auth/atl/qbo/'
async function call(id:string,action:string,body?:Record<string,unknown>){
 const r=await fetch(root+action+'?id='+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
 const raw:unknown=await r.json()
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Unexpected QBO response')
 const x=raw as Record<string,unknown>
 if(!r.ok||x.ok!==true)throw Error(typeof x.error==='string'?x.error:'QBO request failed')
 return x
}
const syncLabel=(s:unknown)=>s==='SYNCED'?'Slack cards updated':s==='NO_LINKED_MESSAGES'?'No existing linked Slack cards':s==='LEGACY_REVIEW_REQUIRED'?'Historical message needs manual review':s==='PENDING'?'Saved in D1; Slack update pending':s==='NO_PENDING_CHANGE'?'No pending Slack changes':'No correction sync recorded'
export function AtlQboEditor({id,onCommitted,section='all',onBusyChange}:{id:string;onCommitted:(notice?:string)=>void;section?:'all'|'details'|'recording'|'history';onBusyChange?:(busy:boolean)=>void}){
 const [data,setData]=useState<RecordData|null>(null),[draft,setDraft]=useState<Record<string,string>>({}),[reason,setReason]=useState(''),[replacement,setReplacement]=useState(''),[recordingReason,setRecordingReason]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0)
 useEffect(()=>{onBusyChange?.(busy);return()=>onBusyChange?.(false)},[busy,onBusyChange])
 const [preview,setPreview]=useState<{ticket:string;payload:Record<string,unknown>;before:Record<string,unknown>;after:Record<string,unknown>}|null>(null)
 async function load(){
  const raw=await call(id,'record'),d=raw as unknown as RecordData
  if(!d.record||String(d.record.id)!==id||!Array.isArray(d.fields))throw Error('Invalid scoped record')
  setData(d);setDraft(Object.fromEntries(d.fields.map(k=>[k,String(d.record[k]??'')])));setPreview(null);setRevision(n=>n+1)
 }
 useEffect(()=>{let active=true;setLoading(true);setData(null);setError('');void load().catch(e=>{if(active)setError(e instanceof Error?e.message:'Record unavailable')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[id])
 const d=data,approved=d?.record.is_approved===1||d?.record.approved==='Yes'
 const patch=d?Object.fromEntries(d.fields.filter(k=>draft[k]!==String(d.record[k]??'')).map(k=>[k,draft[k]||null])):{}
 const editable=d?.canEdit===true&&!busy
 const identityLocked=(key:string)=>approved&&['prospect_name','prospect_email'].includes(key)
 async function review(e:FormEvent){
  e.preventDefault();if(!d||!editable||!Object.keys(patch).length)return
  setBusy(true);setError('');setNotice('')
  try{const payload={id,expectedUpdatedAt:d.record.updated_at,patch,reason:reason.trim()},r=await call(id,'preview',payload)
   if(typeof r.ticket!=='string'||!r.before||!r.after)throw Error('Signed preview unavailable')
   setPreview({ticket:r.ticket,payload,before:r.before as Record<string,unknown>,after:r.after as Record<string,unknown>})
  }catch(e){setError(e instanceof Error?e.message:'Preview failed')}finally{setBusy(false)}
 }
 async function commit(){
  if(!preview||!editable)return;setBusy(true);setError('')
  try{const r=await call(id,'edit',{...preview.payload,ticket:preview.ticket,confirmation:'APPLY'})
   if(r.applied!==true)throw Error('Save not confirmed')
   const message='QBO correction saved. '+syncLabel(r.slackSync);setNotice(message);setReason('');setData(null);try{await load()}finally{onCommitted(message)}
  }catch(e){setError(e instanceof Error?e.message:'Save not confirmed; refresh first')}finally{setBusy(false)}
 }
 async function replace(e:FormEvent){
  e.preventDefault();if(!d?.canReplaceRecording||busy)return
  if(!window.confirm('Replace the current recording? Confirm that the selected recording belongs to this meeting. The earlier source remains in the audit history.'))return
  setBusy(true);setError('');setNotice('')
  try{const r=await call(id,'replace-recording',{expectedUpdatedAt:d.record.updated_at,replacement:replacement.trim(),reason:recordingReason.trim(),requestId:crypto.randomUUID().replaceAll('-',''),confirmation:'REPLACE_RECORDING'})
   if(r.applied!==true)throw Error('Replacement not confirmed')
   const message='Recording replaced. '+syncLabel(r.slackSync);setNotice(message);setReplacement('');setRecordingReason('');setData(null);try{await load()}finally{onCommitted(message)}
  }catch(e){setError(e instanceof Error?e.message:'Replacement not confirmed; reload before retrying')}finally{setBusy(false)}
 }
 async function retry(){
  setBusy(true);setError('')
  try{const r=await call(id,'sync',{});setNotice(syncLabel(r.slackSync));await load()}catch(e){setError(e instanceof Error?e.message:'Sync unavailable')}finally{setBusy(false)}
 }
 return <section className="smg-atl-qbo-editor" aria-busy={busy||loading}>
 {loading&&<p role="status">Loading authorized QBO…</p>}{error&&<p role="alert">{error}</p>}{notice&&<p className="smg-save-notice" role="status">{notice}</p>}
 {d&&<><p><b>{d.record.account}</b> · {d.record.qbo} · {approved?'Approved':d.record.approved==='No'?'Rejected':d.record.canonical_status==='Decision Pending'?'Decision Pending':'Pending / unverified'}</p>
 <p className="ss-foot">Corrections update the master record without changing the Response ID, SDR attribution, approval decision, schedule or PM outcome. Approved prospect identity changes use the existing meeting identity workflow.</p>
 {section!=='history'&&!d.canEdit&&<p className="smg-auth-hint">{d.reason} <Link to="/Login">Sign in again</Link></p>}
 {(section==='all'||section==='details')&&<><form className="smg-qbo-form" onSubmit={review}><h3>Submitted details</h3><div className="smg-details">{d.fields.map(key=><label key={key}>{labels[key]||key}{key==='call_summary'?<textarea rows={5} maxLength={4000} disabled={!editable||!!preview||identityLocked(key)} value={draft[key]||''} onChange={e=>setDraft(x=>({...x,[key]:e.target.value}))}/>:<input disabled={!editable||!!preview||identityLocked(key)} maxLength={500} value={draft[key]||''} onChange={e=>setDraft(x=>({...x,[key]:e.target.value}))}/>}</label>)}</div>
 <label>Reason for correction<textarea rows={2} minLength={12} maxLength={500} required disabled={!editable||!!preview} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 {!preview&&<button type="submit" disabled={!editable||!Object.keys(patch).length||reason.trim().length<12}>Review changes</button>}
 </form>
 {preview&&<div className="smg-qbo-preview"><h3>Confirm exact changes</h3>{Object.entries(preview.after).map(([k,v])=><p key={k}><b>{labels[k]||k}</b><span>{String(preview.before[k]??'Not recorded')} → {String(v??'Not recorded')}</span></p>)}<button type="button" disabled={busy} onClick={()=>void commit()}>Save correction</button> <button type="button" disabled={busy} onClick={()=>setPreview(null)}>Back</button></div>}</>}
 {d.record.qbo==='Meeting'&&(section==='all'||section==='recording')&&<div className="smg-recording"><h3>Call recording</h3>{d.audioAvailable?<audio key={revision} controls preload="none" src={root+'recording?id='+encodeURIComponent(id)}/>:<p>No private audio reference is available.</p>}{d.recordingLink&&<p><a href={d.recordingLink} target="_blank" rel="noopener noreferrer">Open supplied recording link</a></p>}
 {d.canReplaceRecording&&<form className="smg-qbo-form" onSubmit={replace}><label>New recording — Slack audio file ID, Slack file link or HTTPS recording URL<input value={replacement} maxLength={2000} required onChange={e=>setReplacement(e.target.value)} disabled={busy||!!preview}/></label><p className="ss-foot">Select any supported Slack audio that CHUCK can access. You are responsible for confirming it belongs to this QBO; reuse across QBOs is allowed. External HTTPS links may require separate sign-in.</p><label>Reason for replacement<textarea value={recordingReason} minLength={12} maxLength={500} required disabled={busy||!!preview} onChange={e=>setRecordingReason(e.target.value)}/></label><button type="submit" disabled={busy||!!preview||!replacement.trim()||recordingReason.trim().length<12}>Replace recording</button></form>}
 </div>}{section!=='history'&&<div className="smg-save-notice"><b>Slack status: </b>{syncLabel(d.slackSync)} {d.slackSync==='PENDING'&&<button type="button" disabled={!editable} onClick={()=>void retry()}>Retry sync</button>}</div>}
 {(section==='all'||section==='history')&&<details open={section==='history'||undefined}><summary>Correction history ({d.history?.length||0})</summary>{(d.history||[]).map((h,i)=><p key={i}><b>{h.recorded_at}</b> · {h.actor_member_id}<br/>{h.reason}</p>)}</details>}
 </>}</section>
}
