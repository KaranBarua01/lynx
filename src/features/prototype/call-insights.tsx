import {useEffect,useState,type ReactNode} from 'react'
import {chicagoDay,dayOffset} from './story-simple-model.ts'
import {BURST_CALLS_PER_MINUTE,CONVERSATION_SECONDS,type CallInsights as Insights,type SdrInsight} from './call-insights-model.ts'
import type {ManagementRole} from './story-sdr-management-model.ts'
import './call-insights.css'

type Focus={type:'department'|'cluster'|'atl'|'sdr';id:number|null;name:string|null}
type Options={atls:{id:number;name:string;sdrs:number}[];sdrs:{id:number;name:string;atlId:number|null}[]}
type Payload=Insights&{ok:true;role:ManagementRole;preview:boolean;root:{id:number;name:string|null};focus:Focus;options:Options;today:string;partialDay:boolean;freshness:{lastCallUtc:string|null;lastSyncUtc:string|null}}
const fmt=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('en-US')
const pct=(part:number,whole:number)=>whole>0?Math.round(part/whole*1000)/10+'%':'—'
function duration(seconds:number){
 const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60
 return h?h+'h '+String(m).padStart(2,'0')+'m':m?m+'m '+String(s).padStart(2,'0')+'s':s+'s'
}
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
const ctTime=(iso:string|null)=>iso?clock.format(new Date(iso))+' CT':'Not recorded'
const hourLabel=(h:number)=>(h%12||12)+(h<12?' AM':' PM')
const toMinutes=(m:string)=>Number(m.slice(0,2))*60+Number(m.slice(3,5))

function Stat({label,value,detail}:{label:string;value:ReactNode;detail?:ReactNode}){return <div className="ss-stat"><span>{label}</span><b>{value}</b>{detail&&<small>{detail}</small>}</div>}

function HourChart({d}:{d:Payload}){
 if(!d.hours.length)return <p role="status" className="cin-empty">No calls matched on this day.</p>
 const first=d.hours[0].hour,last=d.hours[d.hours.length-1].hour,max=Math.max(...d.hours.map(h=>h.calls))
 const slots=Array.from({length:last-first+1},(_,i)=>d.hours.find(h=>h.hour===first+i)??null)
 return <div className="cin-hours" role="img" aria-label="Team calls per hour, US Central">{slots.map((h,i)=>{
  const hour=first+i,label=hourLabel(hour)+' · '+(h?fmt(h.calls)+' calls, '+fmt(h.connected)+' connected, '+fmt(h.conversations)+' conversations':'no team calls')
  return <div className="cin-hour" key={hour} title={label}>
   <span className="cin-hour-value">{h?fmt(h.calls):''}</span>
   <div className="cin-hour-bar" style={{height:h?Math.max(2,h.calls/max*100)+'%':'0'}}><i style={{height:h&&h.calls?h.connected/h.calls*100+'%':'0'}}/></div>
   <span className="cin-axis">{hourLabel(hour)}</span>
  </div>})}</div>
}

function MinuteChart({d}:{d:Payload}){
 if(!d.minutes.length)return <p role="status" className="cin-empty">No calls matched on this day.</p>
 const start=Math.floor(toMinutes(d.minutes[0].minute)/60)*60,end=Math.ceil((toMinutes(d.minutes[d.minutes.length-1].minute)+1)/60)*60
 const byMinute=new Map(d.minutes.map(m=>[toMinutes(m.minute),m])),max=Math.max(...d.minutes.map(m=>m.calls))
 return <div className="cin-minutes-wrap"><div className="cin-minutes" role="img" aria-label="Team calls per minute, US Central" style={{gridTemplateColumns:'repeat('+(end-start)+',minmax(0,1fr))'}}>{Array.from({length:end-start},(_,i)=>{
  const m=byMinute.get(start+i)
  return <span key={i} className="cin-minute" data-burst={m&&m.burstSdrs>0?'true':undefined} title={m?m.minute+' CT · '+m.calls+' calls by '+m.sdrs+' SDR'+(m.sdrs===1?'':'s')+(m.burstSdrs?' · '+m.burstSdrs+' bursting':''):undefined} style={{height:m?Math.max(3,m.calls/max*100)+'%':'0'}}/>})}</div>
  <div className="cin-minute-axis" style={{gridTemplateColumns:'repeat('+(end-start)/60+',minmax(0,1fr))'}}>{Array.from({length:(end-start)/60},(_,i)=><span key={i}>{hourLabel(start/60+i)}</span>)}</div></div>
}

function SdrTable({d,showAtl,onSelect}:{d:Payload;showAtl:boolean;onSelect:(id:number)=>void}){
 const row=(s:SdrInsight)=>s.matched?<tr key={s.id} className="cin-row-link" onClick={()=>onSelect(s.id)}>
  <td><div className="cin-name"><button type="button" className="cin-link" aria-label={'Open '+s.name+' call activity'} onClick={e=>{e.stopPropagation();onSelect(s.id)}}>{s.name}</button>{showAtl&&<small>{s.atlName??'No verified ATL'}</small>}</div></td>
  <td className="cin-num">{fmt(s.calls)}{s.inbound>0&&<small>{fmt(s.inbound)} inbound</small>}</td>
  <td className="cin-num">{fmt(s.connected)}<small>{pct(s.connected,s.calls)}</small></td>
  <td className="cin-num">{fmt(s.conversations)}<small>{pct(s.conversations,s.calls)}</small></td>
  <td className="cin-num">{duration(s.talkSeconds)}</td>
  <td className="cin-num">{fmt(s.callsPerActiveHour)}<small>{s.activeHours} active h</small></td>
  <td className="cin-num">{fmt(s.peakMinuteCalls)}<small>at {s.peakMinute}</small></td>
  <td className="cin-num" data-warning={s.burstMinutes>0?'true':undefined}>{fmt(s.burstMinutes)}</td>
  <td className="cin-num">{s.firstCall} – {s.lastCall}</td>
 </tr>:null
 const unmatched=d.sdrs.filter(s=>!s.matched)
 return <div className="cin-tablewrap"><table className="cin-table"><thead><tr><th>SDR</th><th>Calls</th><th>Connected</th><th>Conversations</th><th>Talk time</th><th>Calls / active hour</th><th>Peak minute</th><th>Burst minutes</th><th>First – last call (CT)</th></tr></thead><tbody>{d.sdrs.map(row)}{unmatched.length>0&&<tr className="cin-unmatched"><td><div className="cin-name">No calls on this day<small>{unmatched.length} of {d.sdrs.length} SDRs</small></div></td><td colSpan={8}><p>{unmatched.map((s,i)=><span key={s.id}>{i>0&&' · '}<button type="button" className="cin-link" onClick={()=>onSelect(s.id)}>{s.name}</button>{showAtl&&s.atlName?' ('+s.atlName+')':''}</span>)}</p><p>No SAGI calls under their name on this day. They may not have dialed, their SAGI caller name may differ, or calls are not synced yet. Not counted as zero.</p></td></tr>}</tbody></table></div>
}

function FocusPicker({role,options,value,onChange,disabled}:{role:ManagementRole;options:Options|null;value:string;onChange:(v:string)=>void;disabled:boolean}){
 const home=role==='TL'?'Department':'My cluster',atlName=(id:number|null)=>options?.atls.find(a=>a.id===id)?.name
 return <div className="cin-focus" role="group" aria-label="Call activity scope">
  <label>View<select aria-label="Call activity view" value={value} disabled={disabled||!options} onChange={e=>onChange(e.target.value)}>
   <option value="">{home}{role==='TL'?' · all ATLs':' · all my SDRs'}</option>
   {role==='TL'&&!!options?.atls.length&&<optgroup label="ATL clusters">{options.atls.map(a=><option key={a.id} value={'atl:'+a.id}>{a.name} · {a.sdrs} SDRs</option>)}</optgroup>}
   {!!options?.sdrs.length&&<optgroup label="SDRs">{options.sdrs.map(x=><option key={x.id} value={'sdr:'+x.id}>{x.name}{role==='TL'&&atlName(x.atlId)?' · '+atlName(x.atlId):''}</option>)}</optgroup>}
  </select></label>
  {value&&<button type="button" disabled={disabled} onClick={()=>onChange('')}>← Back to {home.toLowerCase()}</button>}
 </div>
}

export function CallInsights({role,preview}:{role:ManagementRole;preview?:{role:ManagementRole;manager:number}}){
 const today=chicagoDay(),[day,setDay]=useState(today),[data,setData]=useState<Payload|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[reload,setReload]=useState(0)
 const [focus,setFocus]=useState(''),[options,setOptions]=useState<Options|null>(null)
 const query=new URLSearchParams({day,...(focus?{focus}:{}),...(preview?{preview:preview.role,manager:String(preview.manager)}:{})}).toString()
 useEffect(()=>{
  const c=new AbortController();setLoading(true);setError('')
  fetch('/api/lynx-call-insights?'+query,{credentials:'same-origin',cache:'no-store',signal:c.signal}).then(async r=>{
   const b=await r.json().catch(()=>null) as Record<string,unknown>|null
   if(!r.ok||!b||b.ok!==true)throw Error(typeof b?.error==='string'?b.error:'SAGI call source unavailable')
   const p=b as unknown as Payload
   if(p.day!==day||!Array.isArray(p.sdrs)||!Array.isArray(p.minutes)||!p.focus||(focus?p.focus.type+':'+p.focus.id!==focus:p.focus.id!==null))throw Error('Unexpected call insights response')
   if(!c.signal.aborted){setData(p);setOptions(p.options)}
  }).catch(e=>{if(!c.signal.aborted){setData(null);setError(e instanceof Error?e.message:'SAGI call source unavailable')}}).finally(()=>{if(!c.signal.aborted)setLoading(false)})
  return()=>c.abort()
 },[query,reload])
 const d=data?.day===day&&(focus?data.focus.type+':'+data.focus.id===focus:data.focus.id===null)?data:null,t=d?.team,r=d?.reconciliation
 const sdrView=d?.level==='SDR',one=sdrView?d?.sdrs[0]:undefined
 const scopeLabel=!d?(role==='TL'?'Department':'Cluster'):d.focus.type==='department'?'Department':d.focus.type==='cluster'?'Cluster':d.focus.type==='atl'?'Cluster · '+(d.focus.name??'ATL'):'SDR · '+(d.focus.name??'SDR')
 const who=sdrView?'this SDR':d?.level==='ATL'?'this cluster':'the department'
 return <section className="ss-section cin-root" aria-label="SAGI call activity" aria-busy={loading}>
  <FocusPicker role={role} options={options} value={focus} disabled={loading&&!options} onChange={setFocus}/>
  <div className="ss-split"><div><span className="ss-kicker">{scopeLabel} / SAGI calls · US Central</span><h2>Call activity{d&&d.focus.name?' · '+d.focus.name:''}</h2><p className="ss-foot">Observed dialing for {d?who:'your current verified '+(role==='TL'?'department':'cluster')}, within your verified team. Planned allocation is separate.</p></div>
   <div className="ss-period cin-controls" role="group" aria-label="Call activity day"><button type="button" aria-pressed={day===today} onClick={()=>setDay(today)}>Today</button><button type="button" aria-pressed={day===dayOffset(today,-1)} onClick={()=>setDay(dayOffset(today,-1))}>Yesterday</button><label>Day<input type="date" aria-label="Call activity day" value={day} max={today} onChange={e=>{if(e.target.value)setDay(e.target.value)}}/></label><button type="button" disabled={loading} onClick={()=>setReload(n=>n+1)}>Refresh</button></div></div>
  {d&&<p className="cin-fresh" role="status">{d.day} CT{d.partialDay?' · day in progress':''} · last synced call {ctTime(d.freshness.lastCallUtc)} · SAGI syncs hourly{d.preview?' · Super Admin preview, read only':''}{d.truncated?' · result truncated, figures are incomplete':''}</p>}
  {loading&&!d&&<p role="status" className="ss-status">Loading SAGI call activity…</p>}
  {error&&<p role="alert" className="ss-error">{error} <button type="button" onClick={()=>setReload(n=>n+1)}>Retry</button></p>}
  {d&&t&&<>
   <div className="ss-stats cin-stats">
    <Stat label="Calls" value={fmt(t.calls)} detail={sdrView?(one?.matched?fmt(one.outbound)+' outbound · '+fmt(one.inbound)+' inbound':'No calls on this day'):t.matchedSdrs+' of '+t.sdrs+' SDRs with SAGI calls'}/>
    <Stat label="Connections" value={fmt(t.connected)} detail={pct(t.connected,t.calls)+' of calls · status completed'}/>
    <Stat label="Conversations" value={fmt(t.conversations)} detail={pct(t.conversations,t.calls)+' · connected ≥ '+CONVERSATION_SECONDS+' s'}/>
    <Stat label="Talk time" value={duration(t.talkSeconds)} detail={t.talkUnknown?t.talkUnknown+' connected calls without duration':'Connected seconds, completed calls'}/>
    <Stat label="Peak minute" value={fmt(t.peakMinute?.calls)} detail={t.peakMinute?'at '+t.peakMinute.minute+' CT'+(sdrView?'':' · '+t.peakMinute.sdrs+' SDRs'):'No calls'}/>
    <Stat label="Peak hour" value={fmt(t.peakHour?.calls)} detail={t.peakHour?hourLabel(t.peakHour.hour)+' CT · '+pct(t.peakHour.connected,t.peakHour.calls)+' connected':'No calls'}/>
    <Stat label="Burst minutes" value={fmt(t.burstMinutes)} detail={(sdrView?'Minutes':'SDR-minutes')+' with more than '+BURST_CALLS_PER_MINUTE+' calls'}/>
    {sdrView?<Stat label="First – last call" value={t.firstCall?t.firstCall+' – '+t.lastCall:'—'} detail={t.firstCall?'CT · '+fmt(t.activeMinutes)+' active minutes':'No calls on this day'}/>:<Stat label="Missed inbound" value={fmt(d.missedInbound.team)} detail={(d.level==='ATL'?'This cluster’s client workspaces':'Your clients’ workspaces')+(d.missedInbound.org===null?'':' · '+fmt(d.missedInbound.org)+' org-wide')}/>}
   </div>
   <div className="cin-grid">
    <section className="cin-panel"><header><h3>Calls per hour</h3><p>Calls by {who}, by US Central hour. Darker share is connected.</p></header><HourChart d={d}/></section>
    {r?<section className="cin-panel"><header><h3>Where the calls came from</h3><p>Every SAGI call on this day, so nothing is hidden.</p></header>
     <dl className="cin-recon">
      <div><dt>Your team, exact name match</dt><dd>{fmt(r.team)}</dd></div>
      <div><dt>Other employees</dt><dd>{fmt(r.otherEmployees)}</dd></div>
      <div data-warning={r.unattributed>0?'true':undefined}><dt>Unattributed<small>{r.unattributedNames} caller name{r.unattributedNames===1?'':'s'} match no employee{r.ambiguous?' · '+fmt(r.ambiguous)+' calls match several':''} · {pct(r.unattributed,r.total)} of all calls</small></dt><dd>{fmt(r.unattributed)}</dd></div>
      <div><dt>No agent<small>Inbound calls nobody answered</small></dt><dd>{fmt(r.noAgent)}</dd></div>
      <div><dt>Excluded non-SDR<small>BDM calls</small></dt><dd>{fmt(r.excludedNonSdr)}</dd></div>
      <div className="cin-recon-total"><dt>All SAGI calls</dt><dd>{fmt(r.total)}</dd></div>
     </dl>
     {d.unattributed&&<p className="cin-note">Unattributed calls may include your team. They stay out of SDR rows until a name is confirmed; {fmt(d.unattributed.connected)} connected, {fmt(d.unattributed.conversations)} conversations.</p>}
    </section>:sdrView&&one?<section className="cin-panel"><header><h3>SDR summary</h3><p>Only {one.name}’s own SAGI calls on this day.</p></header>
     <dl className="cin-recon"><div><dt>Reporting ATL</dt><dd>{one.atlName??'Not verified'}</dd></div><div><dt>Calls per active hour<small>{one.activeHours} clock hours with calls</small></dt><dd>{fmt(one.callsPerActiveHour)}</dd></div><div><dt>Connection rate</dt><dd>{pct(one.connected,one.calls)}</dd></div><div><dt>Conversation rate</dt><dd>{pct(one.conversations,one.calls)}</dd></div><div className="cin-recon-total"><dt>Active minutes</dt><dd>{fmt(one.activeMinutes)}</dd></div></dl>
     <p className="cin-note">{one.matched?'Prospect contact details and recordings are not shown here.':'No SAGI calls under this name on this day. They may not have dialed, their SAGI caller name may differ, or calls are not synced yet. Not counted as zero.'}</p>
    </section>:<section className="cin-panel"><header><h3>Cluster scope</h3><p>Every figure here counts only calls by {d.focus.type==='atl'?(d.focus.name??'this ATL')+'’s':'your own'} SDRs.</p></header>
     <dl className="cin-recon"><div><dt>SDRs in this cluster<small>Current verified reporting lines</small></dt><dd>{fmt(t.sdrs)}</dd></div><div><dt>With SAGI calls on this day</dt><dd>{fmt(t.matchedSdrs)}</dd></div><div className="cin-recon-total"><dt>Calls by these SDRs</dt><dd>{fmt(t.calls)}</dd></div></dl>
     <p className="cin-note">Other teams’ calls, and calls whose SAGI caller name matches no employee, are not shown in a cluster view. {d.role==='TL'?'Choose Department for the full reconciliation.':'Your TL sees the department reconciliation.'}</p>
    </section>}
   </div>
   <section className="cin-panel"><header><h3>Calls per minute</h3><p>Calls by {who} in each US Central minute. Highlighted minutes include an SDR placing more than {BURST_CALLS_PER_MINUTE} calls. Busiest: {t.peakMinute?t.peakMinute.calls+' calls at '+t.peakMinute.minute:'—'}; active {fmt(t.activeMinutes)} minutes, {t.firstCall??'—'} – {t.lastCall??'—'}.</p></header><MinuteChart d={d}/></section>
   {!sdrView&&<section className="cin-panel"><header><h3>By SDR</h3><p>Select an SDR to open their own calls. SAGI caller name to your current team, exact after ignoring case, spacing and punctuation. Calls per active hour divides calls by the clock hours with at least one call.</p></header><SdrTable d={d} showAtl={d.role==='TL'&&d.focus.type==='department'} onSelect={id=>setFocus('sdr:'+id)}/></section>}
   {!sdrView&&<section className="cin-panel"><header><h3>Missed inbound calls</h3><p>Inbound calls not completed, by workspace mapped to {d.level==='ATL'?'this cluster’s':'your'} clients. Workspaces can be shared or reused, so treat client names as indicative.</p></header>
    {d.missedInbound.workspaces.length?<div className="cin-tablewrap"><table className="cin-table"><thead><tr><th>Client</th><th>Workspace</th><th>Missed</th><th>Inbound</th></tr></thead><tbody>{d.missedInbound.workspaces.map(w=><tr key={w.workspace}><td>{w.client}</td><td className="cin-muted">{w.workspace}</td><td className="cin-num" data-warning={w.missed>0?'true':undefined}>{fmt(w.missed)}</td><td className="cin-num">{fmt(w.inbound)}</td></tr>)}</tbody></table></div>:<p className="cin-empty">No inbound calls on workspaces mapped to your clients.</p>}
    {d.missedInbound.org!==null&&<p className="cin-note">Org-wide: {fmt(d.missedInbound.org)} missed of {fmt(d.missedInbound.orgInbound)} inbound{d.missedInbound.unmappedWorkspaces?' · '+d.missedInbound.unmappedWorkspaces+' workspaces with missed calls have no client mapping':''}.</p>}
   </section>}
   <p className="ss-foot">Times are US Central, from each call’s UTC start. Connection = call status completed. Conversation = completed and at least {CONVERSATION_SECONDS} seconds connected. Talk time = connected seconds on completed calls; it can include gatekeepers and excludes ring time. Attribution matches caller names exactly after ignoring case, spacing and punctuation, with no fuzzy matching, so missing or unmatched activity is not zero.</p>
  </>}
 </section>
}
