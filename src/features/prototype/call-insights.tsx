import {Component,useEffect,useState,type ReactNode} from 'react'
import {useOgShell} from '@/features/lynx-og/shell'
import {CallInsightsError,FRESH_CLOSED_MS,FRESH_TODAY_MS,fetchCallInsights,recallView,rememberView} from './call-insights-load.ts'
import {chicagoDay,dayOffset} from './story-simple-model.ts'
import {BURST_CALLS_PER_MINUTE,CONVERSATION_OVER_SECONDS,dayRange,hourOfDayLabel,istHourLabel,type BusiestHour,type BusiestMinute,type CallInsights as Insights,type ClientSplit,type Positives} from './call-insights-model.ts'
import type {ManagementRole} from './story-sdr-management-model.ts'
import './call-insights.css'
import {DenseRegister,type Column} from './story-dense-register'

type Focus={type:'department'|'cluster'|'atl'|'sdr'|'client';id:number|null;name:string|null}
type Options={atls:{id:number;name:string;sdrs:number}[];sdrs:{id:number;name:string;atlId:number|null}[];clients:{id:number;name:string}[]}
type ContactCounts={dials:number;contacts:number;reached:number}
type Comparison={atlName:string|null;sdrs:number;calls:number;busiestMinuteCalls:number;busiestHourCalls:number;connected:number;conversations:number;talkSeconds:number;wrongNumbers:number;positives:number;meetings:number;connectionRate:number|null;conversationRate:number|null;blankRate:number|null;callsPerActiveHour:number|null}
type ViewerRole=ManagementRole|'SDR'
type Payload=Insights&{comparison?:Comparison|null;contacts:{team:ContactCounts;sdrs:Record<string,ContactCounts>}|null;ok:true;role:ViewerRole;preview:boolean;root:{id:number;name:string|null};focus:Focus;options:Options;today:string;partialDay:boolean;freshness:{lastCallUtc:string|null;lastSyncUtc:string|null}}
const fmt=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('en-US')
const pct=(part:number,whole:number)=>whole>0?Math.round(part/whole*1000)/10+'%':'—'
const rate=(part:number,whole:number)=>whole>0?Math.round(part/whole*1000)/10:null
const positiveLabels:[keyof Positives,string][]=[['meeting','Meetings'],['presentation','Presentations'],['interested','Interested'],['callback','Call backs / follow ups'],['nda_rfq','NDA / RFQ / RFI / QBO']]
const outcomeLabels:Record<string,string>={connected:'Connected',not_connected:'Not Connected',wrong_number:'Wrong Number',unclassified:'Unclassified'}
const bestHours=(d:Payload)=>{const min=Math.max(30,Math.round(d.team.calls*0.02));return d.hours.filter(h=>h.calls>=min).map(h=>({label:h.label,rate:h.connected/h.calls,calls:h.calls})).sort((a,b)=>b.rate-a.rate).slice(0,3)}
function duration(seconds:number){
 const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60
 return h?h+'h '+String(m).padStart(2,'0')+'m':m?m+'m '+String(s).padStart(2,'0')+'s':s+'s'
}
const ist=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Kolkata',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
const istTime=(iso:string|null)=>iso?ist.format(new Date(iso))+' IST':'Not recorded'
const IST_MINUTES=330
const absMinute=(key:string)=>Date.parse(key+':00.000Z')/60000
const focusKey=(f:Focus)=>f.id===null?'':f.type+':'+f.id
const MAX_DAYS=31
const dayLabel=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short'})
const yearLabel=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'})
const shortDay=(d:string)=>dayLabel.format(new Date(d+'T12:00:00Z'))
const longDay=(d:string)=>yearLabel.format(new Date(d+'T12:00:00Z'))
const rangeText=(from:string,to:string)=>from===to?longDay(from):(from.slice(0,4)===to.slice(0,4)?shortDay(from):longDay(from))+' – '+longDay(to)
type Range={from:string;to:string}
type Preset='today'|'yesterday'|'last7'|'week'|'month'|'custom'
function presetRange(p:Exclude<Preset,'custom'>,today:string):Range{
 if(p==='today')return {from:today,to:today}
 if(p==='yesterday'){const d=dayOffset(today,-1);return {from:d,to:d}}
 if(p==='last7')return {from:dayOffset(today,-6),to:today}
 if(p==='week'){const dow=(new Date(today+'T12:00:00Z').getUTCDay()+6)%7;return {from:dayOffset(today,-dow),to:today}}
 return {from:today.slice(0,8)+'01',to:today}
}
const presetLabels:Record<Preset,string>={today:'Today',yesterday:'Yesterday',last7:'Last 7 days',week:'This week',month:'This month',custom:'Custom'}
function RangePicker({range,today,onChange,loading,onRefresh}:{range:Range;today:string;onChange:(r:Range)=>void;loading:boolean;onRefresh:()=>void}){
 const match=(['today','yesterday','last7','week','month'] as const).find(p=>{const r=presetRange(p,today);return r.from===range.from&&r.to===range.to})
 const [custom,setCustom]=useState(!match),[draft,setDraft]=useState(range)
 useEffect(()=>setDraft(range),[range.from,range.to])
 const span=dayRange(draft.from<=draft.to?draft.from:draft.to,draft.from<=draft.to?draft.to:draft.from).length
 const valid=!!draft.from&&!!draft.to&&draft.from<=draft.to&&draft.to<=today&&span<=MAX_DAYS
 return <div className="cin-range" role="group" aria-label="Call activity dates">
  <div className="ss-period cin-controls">{(['today','yesterday','last7','week','month'] as const).map(p=><button key={p} type="button" aria-pressed={!custom&&match===p} onClick={()=>{setCustom(false);onChange(presetRange(p,today))}}>{presetLabels[p]}</button>)}<button type="button" aria-pressed={custom} onClick={()=>setCustom(true)}>Custom</button><button type="button" disabled={loading} onClick={onRefresh}>Refresh</button></div>
  {custom&&<div className="cin-custom"><label>From<input type="date" aria-label="From (US Central day)" value={draft.from} max={today} onChange={e=>setDraft(d=>({...d,from:e.target.value}))}/></label><label>To<input type="date" aria-label="To (US Central day)" value={draft.to} max={today} onChange={e=>setDraft(d=>({...d,to:e.target.value}))}/></label><button type="button" disabled={!valid} onClick={()=>onChange(draft)}>Apply</button>{!valid&&draft.from&&draft.to&&<small className="cin-muted">{draft.from>draft.to?'From must be on or before To.':span>MAX_DAYS?'Choose at most '+MAX_DAYS+' days.':'Choose days up to today.'}</small>}</div>}
  <p className="cin-range-label"><b>{rangeText(range.from,range.to)}</b> · US Central {range.from===range.to?'day':'days ('+dayRange(range.from,range.to).length+')'}</p>
 </div>
}

function Stat({label,value,detail}:{label:string;value:ReactNode;detail?:ReactNode}){return <div className="ss-stat"><span>{label}</span><b>{value}</b>{detail&&<small>{detail}</small>}</div>}

function HourChart({d}:{d:Payload}){
 if(!d.hours.length)return <p role="status" className="cin-empty">No calls matched {d.multiDay?'in this period':'on this day'}.</p>
 const first=d.hours[0].key,last=d.hours[d.hours.length-1].key,max=Math.max(...d.hours.map(h=>h.calls))
 return <div className="cin-hours" role="img" aria-label="Calls per hour, IST">{Array.from({length:last-first+1},(_,i)=>{
  const key=first+i,h=d.hours.find(x=>x.key===key),label=hourOfDayLabel(key)
  return <div className="cin-hour" key={key} title={label+' IST · '+(h?fmt(h.calls)+' calls, '+fmt(h.connected)+' connected, '+fmt(h.conversations)+' conversations':'no calls')}>
   <span className="cin-hour-value">{h?fmt(h.calls):''}</span>
   <div className="cin-hour-bar" style={{height:h?Math.max(2,h.calls/max*100)+'%':'0'}}><i style={{height:h&&h.calls?h.connected/h.calls*100+'%':'0'}}/></div>
   <span className="cin-axis">{label}</span>{h&&<span className="cin-axis cin-axis-rate">{pct(h.connected,h.calls)}</span>}
  </div>})}</div>
}

function MinuteChart({d}:{d:Payload}){
 if(!d.minutes.length)return <p role="status" className="cin-empty">No calls matched on this day.</p>
 const firstIst=absMinute(d.minutes[0].key)+IST_MINUTES,lastIst=absMinute(d.minutes[d.minutes.length-1].key)+IST_MINUTES
 const start=Math.floor(firstIst/60)*60,end=Math.ceil((lastIst+1)/60)*60
 const byMinute=new Map(d.minutes.map(m=>[absMinute(m.key)+IST_MINUTES,m])),max=Math.max(...d.minutes.map(m=>m.calls))
 return <div className="cin-minutes-wrap"><div className="cin-minutes" role="img" aria-label="Calls per minute, IST" style={{gridTemplateColumns:'repeat('+(end-start)+',minmax(0,1fr))'}}>{Array.from({length:end-start},(_,i)=>{
  const m=byMinute.get(start+i)
  return <span key={i} className="cin-minute" data-burst={m&&m.burstSdrs>0?'true':undefined} title={m?m.ist+' IST ('+m.ct+' CT) · '+m.calls+' calls by '+m.sdrs+' SDR'+(m.sdrs===1?'':'s')+(m.burstSdrs?' · '+m.burstSdrs+' bursting':''):undefined} style={{height:m?Math.max(3,m.calls/max*100)+'%':'0'}}/>})}</div>
  <div className="cin-minute-axis" style={{gridTemplateColumns:'repeat('+(end-start)/60+',minmax(0,1fr))'}}>{Array.from({length:(end-start)/60},(_,i)=><span key={i}>{istHourLabel(start/60+i)}</span>)}</div></div>
}

function DailyChart({d}:{d:Payload}){
 const days=dayRange(d.day,d.to),byDay=new Map(d.daily.map(x=>[x.day,x])),max=Math.max(1,...d.daily.map(x=>x.calls+x.ownPhoneCalls))
 if(!d.daily.length)return <p role="status" className="cin-empty">No calls matched in this period.</p>
 return <div className="cin-hours cin-days" role="img" aria-label="Calls per US Central day">{days.map(day=>{const x=byDay.get(day),total=x?x.calls+x.ownPhoneCalls:0
  return <div className="cin-hour" key={day} title={shortDay(day)+' · '+(x?fmt(total)+' calls, '+fmt(x.connected)+' connected, '+fmt(x.conversations)+' conversations, '+x.sdrs+' SDRs':'no calls')}>
   <span className="cin-hour-value">{x?fmt(total):''}</span>
   <div className="cin-hour-bar" style={{height:x?Math.max(2,total/max*100)+'%':'0'}}><i style={{height:x&&total?x.connected/total*100+'%':'0'}}/></div>
   <span className="cin-axis">{days.length>14&&days.indexOf(day)%2?'':shortDay(day)}</span>
  </div>})}</div>
}

function ClientTable({clients,showSdrs,onClient,title='Calls by client'}:{clients:ClientSplit[];showSdrs?:boolean;onClient?:(id:number)=>void;title?:string}){
 if(!clients.length)return <p className="cin-empty">No calls matched.</p>
 const columns:Column[]=[{key:'client',label:'Client',width:220},{key:'calls',label:'Calls',width:90},{key:'connected',label:'Connected',width:110},{key:'connectedPct',label:'Connected %',width:120},{key:'conversations',label:'Conversations',width:120},{key:'conversationsPct',label:'Conversations %',width:130},{key:'talk',label:'Talk time (s)',width:120},{key:'wrong',label:'Wrong numbers',width:120},{key:'wrongPct',label:'Wrong %',width:100},{key:'positive',label:'Positive outcomes',width:140},...(showSdrs?[{key:'sdrs',label:'SDRs',width:80}]:[])]
 return <DenseRegister compact title={title} layoutVersion="cin-clients-v2" columns={columns} rows={clients.map(c=>({id:c.key,client:c.name,clientId:c.clientId,calls:c.calls,connected:c.connected,connectedPct:rate(c.connected,c.calls),conversations:c.conversations,conversationsPct:rate(c.conversations,c.calls),talk:c.talkSeconds,wrong:c.wrongNumbers,wrongPct:rate(c.wrongNumbers,c.calls),positive:Object.values(c.positives).reduce((n,x)=>n+x,0),sdrs:c.sdrs}))} renderCell={(r,c)=>c.key==='client'?(r.clientId!==null&&onClient?<button type="button" className="cin-link" onClick={()=>onClient(Number(r.clientId))}>{r.client}</button>:<span className={r.clientId===null?'cin-muted':undefined}>{r.client}</span>):c.key==='talk'?duration(Number(r.talk)):undefined}/>
}

function SdrTable({d,showAtl,onSelect}:{d:Payload;showAtl:boolean;onSelect:(id:number)=>void}){
 const clientsCol=d.level!=='CLIENT',matched=d.sdrs.filter(s=>s.matched),unmatched=d.sdrs.filter(s=>!s.matched)
 const columns:Column[]=[{key:'sdr',label:'SDR',width:200},...(showAtl?[{key:'atl',label:'ATL',width:160}]:[]),{key:'calls',label:'Calls',width:90},{key:'inbound',label:'Inbound',width:90},{key:'connected',label:'Connected',width:110},{key:'connectedPct',label:'Connected %',width:120},{key:'conversations',label:'Conversations',width:120},{key:'conversationsPct',label:'Conversations %',width:130},{key:'talk',label:'Talk time (s)',width:120},{key:'perHour',label:'Calls / active hour',width:140},{key:'activeHours',label:'Active hours',width:110},{key:'peak',label:'Busiest minute (calls)',width:160},{key:'burst',label:'Burst minutes',width:120},{key:'wrong',label:'Wrong numbers',width:120},{key:'wrongPct',label:'Wrong %',width:100},{key:'blankPct',label:'Left blank %',width:110},{key:'longMiss',label:'Over 2 min marked no answer',width:190},{key:'meetings',label:'Meetings',width:100},{key:'presentations',label:'Presentations',width:120},{key:'interested',label:'Interested',width:100},{key:'callbacks',label:'Call backs',width:100},{key:'ndaRfq',label:'NDA / RFQ',width:100},{key:'prospects',label:'Prospects dialed',width:130},{key:'attempts',label:'Attempts / prospect',width:150},{key:'reached',label:'Prospects reached',width:140},...(d.multiDay?[{key:'activeDays',label:'Days active',width:110}]:[{key:'first',label:'First call (IST)',width:130,filter:'pick' as const},{key:'last',label:'Last call (IST)',width:130,filter:'pick' as const}]),...(clientsCol?[{key:'clients',label:'Clients',width:300,filter:'contains' as const}]:[])]
 return <>{matched.length>0?<DenseRegister compact title="SDR call activity" layoutVersion="cin-sdrs-v2" initialHidden={['inbound','activeHours','presentations','interested','callbacks','ndaRfq','attempts','longMiss']} columns={columns} rows={matched.map(s=>({id:String(s.id),sdr:s.name,atl:s.atlName??'No verified ATL',calls:s.calls+s.ownPhoneCalls,inbound:s.inbound,connected:s.connected,connectedPct:rate(s.connected,s.calls),conversations:s.conversations,conversationsPct:rate(s.conversations,s.calls),talk:s.talkSeconds,perHour:s.callsPerActiveHour,activeHours:s.activeHours,peak:s.busiestMinute?.calls??null,burst:s.burstMinutes,first:s.firstCall?.ist??null,last:s.lastCall?.ist??null,activeDays:s.activeDays,wrong:s.wrongNumbers,wrongPct:rate(s.wrongNumbers,s.calls),blankPct:rate(s.blank,s.calls),longMiss:s.longNotConnected,meetings:s.positives.meeting,presentations:s.positives.presentation,interested:s.positives.interested,callbacks:s.positives.callback,ndaRfq:s.positives.nda_rfq,prospects:d.contacts?.sdrs[s.id]?.contacts??null,attempts:d.contacts?.sdrs[s.id]?.contacts?Math.round(d.contacts.sdrs[s.id].dials/d.contacts.sdrs[s.id].contacts*10)/10:null,reached:d.contacts?.sdrs[s.id]?.reached??null,clients:s.clients.map(c=>c.name+' '+c.calls).join(', ')}))} renderCell={(r,c)=>c.key==='sdr'?<button type="button" className="cin-link" aria-label={'Open '+r.sdr+' call activity'} onClick={()=>onSelect(Number(r.id))}>{r.sdr}</button>:c.key==='talk'?duration(Number(r.talk)):c.key==='burst'&&Number(r.burst)>0?<span data-warning="true">{r.burst}</span>:undefined}/>:<p className="cin-empty">No calls matched {d.multiDay?'in this period':'on this day'}.</p>}
 {unmatched.length>0&&<div className="cin-unmatched"><div className="cin-name">No calls {d.multiDay?'in this period':'on this day'}<small>{unmatched.length} of {d.sdrs.length} SDRs</small></div><p>{unmatched.map((s,i)=><span key={s.id}>{i>0&&' · '}<button type="button" className="cin-link" onClick={()=>onSelect(s.id)}>{s.name}</button>{showAtl&&s.atlName?' ('+s.atlName+')':''}</span>)}</p><p>No SAGI calls under their name {d.multiDay?'in this period':'on this day'}. They may not have dialed, their SAGI caller name may differ, or calls are not synced yet. Not counted as zero.</p></div>}</>
}

function HourlyGrid({d,onSdr,onClient,canOpenClient}:{d:Payload;onSdr:(id:number)=>void;onClient:(id:number)=>void;canOpenClient:(id:number)=>boolean}){
 const [by,setBy]=useState<'sdr'|'client'>(d.level==='SDR'?'client':'sdr')
 const g=d.grid,rows=by==='sdr'?g.sdrs.map(r=>({key:'s'+r.id,name:r.name,cells:r.cells,open:()=>onSdr(r.id),muted:false})):g.clients.map(r=>({key:r.key,name:r.name,cells:r.cells,open:r.clientId!==null&&canOpenClient(r.clientId)?()=>onClient(r.clientId!):null,muted:r.clientId===null}))
 const max=Math.max(1,...rows.flatMap(r=>r.cells.map(c=>c[0])))
 const columns:Column[]=[{key:'name',label:by==='sdr'?'SDR':'Client',width:200},...g.hours.map(h=>({key:'h'+h.key,label:h.label,width:76})),{key:'total',label:'Total',width:90},{key:'connected',label:'Connected',width:100}]
 const byKey=new Map(rows.map(r=>[r.key,r]))
 return <>
  <div className="ss-period cin-grid-toggle" role="group" aria-label="Hourly grid rows"><button type="button" aria-pressed={by==='sdr'} onClick={()=>setBy('sdr')}>SDRs</button><button type="button" aria-pressed={by==='client'} onClick={()=>setBy('client')}>Clients</button></div>
  {!g.hours.length||!rows.length?<p className="cin-empty">No calls matched.</p>:<DenseRegister compact key={by} title={by==='sdr'?'Calls per hour by SDR':'Calls per hour by client'} layoutVersion={'cin-grid-'+by+'-'+g.hours.map(h=>h.key).join('.')} columns={columns} rows={rows.map(r=>({id:r.key,name:r.name,...Object.fromEntries(g.hours.map((h,i)=>['h'+h.key,r.cells[i]?.[0]??0])),total:r.cells.reduce((n,c)=>n+c[0],0),connected:r.cells.reduce((n,c)=>n+c[1],0)}))} renderCell={(r,c)=>{const row=byKey.get(r.id);if(!row)return undefined
   if(c.key==='name')return row.open?<button type="button" className="cin-link" onClick={row.open}>{row.name}</button>:<span className={row.muted?'cin-muted':undefined}>{row.name}</span>
   const i=g.hours.findIndex(h=>'h'+h.key===c.key);if(i<0)return undefined
   const cell=row.cells[i]??[0,0]
   return cell[0]?<span className="cin-cell" style={{display:'block',background:'color-mix(in srgb,var(--og-accent-read) '+Math.round(8+cell[0]/max*42)+'%,transparent)'}} title={g.hours[i].label+' IST · '+cell[0]+' calls, '+cell[1]+' connected'}>{cell[0]}<small> {cell[1]} conn.</small></span>:<span className="cin-muted">·</span>}}/>}
 </>
}

const dispositionText=(p:BusiestMinute|BusiestHour)=>p.dispositions?p.dispositions.map(x=>x.label+' '+x.calls).join(', '):'Unavailable'
/** Connection rate over every other hour of the selection, to judge whether the rush paid off. */
const otherHours=(s:{calls:number;connected:number},h:BusiestHour)=>({calls:s.calls-h.calls,connected:s.connected-h.connected})
function BusiestCard({title,p,multi,hour,rest}:{title:string;p:BusiestMinute|BusiestHour;multi:boolean;hour?:boolean;rest?:{calls:number;connected:number}}){
 const max=Math.max(1,...(p.dispositions??[]).map(x=>x.calls))
 return <section className="cin-panel cin-busiest"><header><h3>{title}</h3><p>{multi?shortDay(p.day)+', ':''}{p.ist} IST · {p.ct} CT</p></header>
  <p className="cin-busiest-total"><b>{fmt(p.calls)}</b> call{p.calls===1?'':'s'}{hour?' in '+p.activeMinutes+' different minute'+(p.activeMinutes===1?'':'s'):''}</p>
  {p.dispositions===null?<p className="cin-note">Details for this minute are unavailable. Refresh to try again.</p>:<>
  <h4>Dispositions used</h4>
  <ul className="cin-disps">{p.dispositions.map(x=><li key={x.label}><span>{x.label}<small>{outcomeLabels[x.outcome]}</small></span><i aria-hidden="true"><b style={{width:x.calls/max*100+'%'}}/></i><span className="cin-num"><b>{fmt(x.calls)}</b><em>{pct(x.calls,p.calls)}</em></span></li>)}</ul>
  <dl className="cin-recon">
   <div><dt>Connected</dt><dd>{fmt(p.connected)} <small>{pct(p.connected,p.calls)}</small></dd></div>
   {rest&&<div><dt>Connection rate in other hours<small>{fmt(rest.calls)} calls outside this hour</small></dt><dd>{pct(rest.connected,rest.calls)}</dd></div>}
   <div><dt>Conversations</dt><dd>{fmt(p.conversations)}</dd></div>
   <div><dt>Talk time</dt><dd>{duration(p.talkSeconds)}</dd></div>
   <div><dt>Left blank</dt><dd>{fmt(p.blank)} <small>{pct(p.blank,p.calls)}</small></dd></div>
   <div className="cin-recon-total"><dt>Clients called<small>{p.clients.map(c=>c.name+' '+c.calls).join(', ')}</small></dt><dd>{fmt(p.clients.length)}</dd></div>
  </dl></>}
 </section>
}
function BusiestTable({d,showAtl,onSelect}:{d:Payload;showAtl:boolean;onSelect:(id:number)=>void}){
 const rows=d.sdrs.flatMap(s=>s.busiestMinute&&s.busiestHour?[{s,m:s.busiestMinute,h:s.busiestHour,rest:otherHours(s,s.busiestHour)}]:[]).sort((a,b)=>b.h.calls-a.h.calls||a.s.name.localeCompare(b.s.name))
 const when=(p:BusiestMinute|BusiestHour)=>(d.multiDay?shortDay(p.day)+', ':'')+p.ist
 const columns:Column[]=[{key:'sdr',label:'SDR',width:170},...(showAtl?[{key:'atl',label:'ATL',width:150}]:[]),
  {key:'m',label:'Busiest minute (calls)',width:110},{key:'mWhen',label:'Busiest minute (IST)',width:140},{key:'mDisp',label:'Dispositions in that minute',width:250,filter:'contains'},
  {key:'h',label:'Busiest hour (calls)',width:110},{key:'hWhen',label:'Busiest hour (IST)',width:170},{key:'hDisp',label:'Dispositions in that hour',width:380,filter:'contains'},
  {key:'hConn',label:'Connected in hour',width:120},{key:'hRate',label:'Connected % in hour',width:130},{key:'oRate',label:'Connected % other hours',width:140},{key:'hConv',label:'Conversations in hour',width:130},{key:'hTalk',label:'Talk time in hour (s)',width:130},{key:'hBlank',label:'Left blank % in hour',width:130},{key:'hClients',label:'Clients in hour',width:240,filter:'contains'}]
 return rows.length?<DenseRegister compact title="Busiest minute and hour by SDR" layoutVersion="cin-busiest-v1" initialHidden={['atl']} columns={columns} rows={rows.map(({s,m,h,rest})=>({id:String(s.id),sdr:s.name,atl:s.atlName??'No verified ATL',m:m.calls,mWhen:when(m),mDisp:dispositionText(m),h:h.calls,hWhen:when(h),hDisp:dispositionText(h),hConn:h.connected,hRate:rate(h.connected,h.calls),oRate:rate(rest.connected,rest.calls),hConv:h.conversations,hTalk:h.talkSeconds,hBlank:rate(h.blank,h.calls),hClients:h.clients.map(c=>c.name+' '+c.calls).join(', ')}))} renderCell={(r,c)=>c.key==='sdr'?<button type="button" className="cin-link" aria-label={'Open '+r.sdr+' busiest minute and hour'} onClick={()=>onSelect(Number(r.id))}>{r.sdr}</button>:c.key==='hTalk'?duration(Number(r.hTalk)):undefined}/>:<p className="cin-empty">No calls matched.</p>
}
/** Pooled over every SDR's own busiest hour, against all their other hours. */
function busiestSummary(d:Payload){
 const h={calls:0,connected:0},rest={calls:0,connected:0}
 for(const s of d.sdrs)if(s.busiestHour){h.calls+=s.busiestHour.calls;h.connected+=s.busiestHour.connected;const o=otherHours(s,s.busiestHour);rest.calls+=o.calls;rest.connected+=o.connected}
 return h.calls&&rest.calls?' Across these SDRs, '+pct(h.connected,h.calls)+' of busiest-hour calls connected, against '+pct(rest.connected,rest.calls)+' in their other hours.':''
}
function CompareRow({label,you,team,format=fmt,higherIsBetter=true}:{label:string;you:number|null|undefined;team:number|null|undefined;format?:(n:number|null|undefined)=>string;higherIsBetter?:boolean|null}){
 const diff=you==null||team==null?null:you-team,tone=diff===null||higherIsBetter===null||Math.abs(diff)<1e-9?undefined:(diff>0)===higherIsBetter?'up':'down'
 return <tr><td>{label}</td><td className="cin-num"><b>{format(you)}</b></td><td className="cin-num">{format(team)}</td><td className="cin-num" data-tone={tone}>{diff===null?'—':(diff>0?'+':diff<0?'−':'')+format(Math.abs(Math.round(diff*10)/10))}</td></tr>
}
function TeamComparison({d,c}:{d:Payload;c:Comparison}){
 const me=d.sdrs[0],t=d.team,pctOf=(n:number|null|undefined)=>n==null?'—':n+'%',rateOf=(a:number,b:number)=>b?Math.round(a/b*1000)/10:null,mins=(n:number|null|undefined)=>n==null?'—':duration(Math.round(n))
 const myPositives=me?Object.values(me.positives).reduce((a,x)=>a+x,0):0
 return <section className="cin-panel"><header><h3>You vs your team average</h3><p>Your figures beside the average per SDR in {c.atlName?c.atlName+'’s':'your'} cluster ({c.sdrs} SDRs with calls {d.multiDay?'in this period':'on this day'}). No other SDR’s calls are shown.</p></header>
  <div className="cin-tablewrap"><table className="cin-table cin-compare"><thead><tr><th>Measure</th><th className="cin-num">You</th><th className="cin-num">Team average</th><th className="cin-num">Difference</th></tr></thead><tbody>
   <CompareRow label="Calls" you={t.calls+t.ownPhoneCalls} team={c.calls}/>
   <CompareRow label="Connections" you={t.connected} team={c.connected}/>
   <CompareRow label="Connection rate" you={rateOf(t.connected,t.calls)} team={c.connectionRate} format={pctOf}/>
   <CompareRow label="Conversations (over 2 min)" you={t.conversations} team={c.conversations}/>
   <CompareRow label="Conversation rate" you={rateOf(t.conversations,t.calls)} team={c.conversationRate} format={pctOf}/>
   <CompareRow label="Talk time" you={t.talkSeconds} team={c.talkSeconds} format={mins}/>
   <CompareRow label="Calls per active hour" you={me?.callsPerActiveHour} team={c.callsPerActiveHour}/>
   <CompareRow label="Calls in busiest minute" you={me?.busiestMinute?.calls} team={c.busiestMinuteCalls} higherIsBetter={null}/>
   <CompareRow label="Calls in busiest hour" you={me?.busiestHour?.calls} team={c.busiestHourCalls} higherIsBetter={null}/>
   <CompareRow label="Positive outcomes" you={myPositives} team={c.positives}/>
   <CompareRow label="Meetings" you={me?.positives.meeting} team={c.meetings}/>
   <CompareRow label="Wrong numbers" you={t.wrongNumbers} team={c.wrongNumbers} higherIsBetter={false}/>
   <CompareRow label="Left blank" you={rateOf(t.blank,t.calls)} team={c.blankRate} format={pctOf} higherIsBetter={false}/>
  </tbody></table></div>
 </section>
}

function FocusPicker({role,options,value,onChange,disabled}:{role:ViewerRole;options:Options|null;value:string;onChange:(v:string)=>void;disabled:boolean}){
 if(role==='SDR'){const me=options?.sdrs[0];return <div className="cin-focus" role="group" aria-label="Call activity scope"><label>View<select aria-label="Call activity view" value="me" disabled><option value="me">{me?.name??'Your calls'}</option></select></label><span className="cin-muted">Locked to your own calls</span></div>}
 const home=role==='TL'?'Department':'My cluster',atlName=(id:number|null)=>options?.atls.find(a=>a.id===id)?.name
 return <div className="cin-focus" role="group" aria-label="Call activity scope">
  <label>View<select aria-label="Call activity view" value={value} disabled={disabled||!options} onChange={e=>onChange(e.target.value)}>
   <option value="">{home}{role==='TL'?' · all ATLs':' · all my SDRs'}</option>
   {role==='TL'&&!!options?.atls.length&&<optgroup label="ATL clusters">{options.atls.map(a=><option key={a.id} value={'atl:'+a.id}>{a.name} · {a.sdrs} SDRs</option>)}</optgroup>}
   {!!options?.sdrs.length&&<optgroup label="SDRs">{options.sdrs.map(x=><option key={x.id} value={'sdr:'+x.id}>{x.name}{role==='TL'&&atlName(x.atlId)?' · '+atlName(x.atlId):''}</option>)}</optgroup>}
   {!!options?.clients.length&&<optgroup label={role==='TL'?'Clients in your department':'Clients in your cluster'}>{options.clients.map(c=><option key={c.id} value={'client:'+c.id}>{c.name}</option>)}</optgroup>}
  </select></label>
  {value&&<button type="button" disabled={disabled} onClick={()=>onChange('')}>← Back to {home.toLowerCase()}</button>}
 </div>
}

class CallInsightsBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){
  if(!this.state.failed)return this.props.children
  return <section className="ss-section cin-root" aria-label="SAGI call activity"><p role="alert" className="ss-error">SAGI calls could not be shown. The rest of your workspace is not affected. <button type="button" onClick={()=>this.setState({failed:false})}>Try again</button> <button type="button" onClick={()=>window.location.reload()}>Reload page</button></p></section>
 }
}
type CallInsightsProps={role:ViewerRole;preview?:{role:ManagementRole;manager:number};atlFocus?:''|'unassigned'|number}
export function CallInsights(props:CallInsightsProps){return <CallInsightsBoundary><CallInsightsView {...props}/></CallInsightsBoundary>}
function CallInsightsView({role,preview,atlFocus=''}:CallInsightsProps){
 const viewer=useOgShell()?.identity?.id??'',today=chicagoDay(),[range,setRange]=useState<Range>({from:today,to:today}),[data,setData]=useState<{query:string;p:Payload}|null>(null),[failure,setFailure]=useState<{query:string;message:string;needsReload:boolean}|null>(null),[loading,setLoading]=useState(true),[reload,setReload]=useState(0)
 const [focus,setFocus]=useState(()=>typeof atlFocus==='number'?'atl:'+atlFocus:''),[options,setOptions]=useState<Options|null>(null)
 useEffect(()=>{setFocus(typeof atlFocus==='number'?'atl:'+atlFocus:'')},[atlFocus])
 const query=new URLSearchParams({from:range.from,to:range.to,...(focus?{focus}:{}),...(preview?{preview:preview.role,manager:String(preview.manager)}:{})}).toString()
 useEffect(()=>{
  const c=new AbortController(),key=JSON.stringify([viewer,role,query]),show=(p:Payload)=>{setData({query,p});setOptions(p.options);setLoading(false)}
  setFailure(null)
  const kept=reload===0||data?.query!==query?recallView<Payload>(key,range.to<today?FRESH_CLOSED_MS:FRESH_TODAY_MS):null
  if(kept){show(kept);return}
  setLoading(true)
  fetchCallInsights(query,{signal:c.signal}).then(b=>{
   const p=b as unknown as Payload
   if(p.day!==range.from||p.to!==range.to||!Array.isArray(p.sdrs)||!Array.isArray(p.minutes)||!p.grid||!p.focus||(role==='SDR'?p.focus.type!=='sdr':focusKey(p.focus)!==focus))throw new CallInsightsError('Unexpected call insights response')
   if(!c.signal.aborted){rememberView(key,p);show(p)}
  }).catch(e=>{if(!c.signal.aborted){setData(null);setFailure({query,message:e instanceof CallInsightsError?e.message:'SAGI call source unavailable',needsReload:e instanceof CallInsightsError&&e.needsReload});setLoading(false)}})
  return()=>c.abort()
 },[query,reload,viewer])
 // While a new selection loads, the previous one stays visible but dimmed and labelled with its own dates.
 const error=failure?.query===query?failure:null,d=error?null:data?.p??null,stale=!!d&&data?.query!==query,t=d?.team,r=d?.reconciliation,multi=!!d?.multiDay,when=multi?'in this period':'on this day'
 const sdrView=d?.level==='SDR',clientView=d?.level==='CLIENT',one=sdrView?d?.sdrs[0]:undefined
 const scopeLabel=!d?(role==='TL'?'Department':role==='SDR'?'My calls':'Cluster'):role==='SDR'?'My calls':({department:'Department',cluster:'Cluster',atl:'Cluster · '+(d.focus.name??'ATL'),sdr:'SDR · '+(d.focus.name??'SDR'),client:'Client · '+(d.focus.name??'Client')} as const)[d.focus.type]
 const who=sdrView?'this SDR':clientView?'your SDRs for this client':d?.level==='ATL'?'this cluster':'the department'
 const canOpenClient=(id:number)=>!!options?.clients.some(c=>c.id===id)
 const openClient=(id:number)=>{if(canOpenClient(id))setFocus('client:'+id)}
 return <section className="ss-section cin-root" aria-label="SAGI call activity" aria-busy={loading}>
  <FocusPicker role={role} options={options} value={focus} disabled={loading&&!options} onChange={setFocus}/>
  <div className="ss-split"><div><span className="ss-kicker">{scopeLabel} / SAGI calls · times in IST</span><h2>Call activity{d&&d.focus.name?' · '+d.focus.name:''}</h2><p className="ss-foot">{role==='SDR'?'Your own SAGI calls, with your team’s average for comparison. Planned allocation is separate.':<>Observed dialing for {d?who:'your current verified '+(role==='TL'?'department':'cluster')}, within your verified team. Planned allocation is separate.</>}</p></div>
   <RangePicker range={range} today={today} loading={loading} onChange={setRange} onRefresh={()=>setReload(n=>n+1)}/></div>
  {d&&<p className="cin-fresh" role="status">{rangeText(d.day,d.to)} · US Central {multi?'days':'day'}{d.partialDay?' · today in progress':''} · last synced call {istTime(d.freshness.lastCallUtc)} · SAGI syncs hourly{d.preview?' · Super Admin preview, read only':''}{d.truncated?' · result truncated, figures are incomplete':''}</p>}
  {loading&&!d&&<p role="status" className="ss-status">Loading SAGI call activity…</p>}
  {stale&&d&&<p role="status" className="cin-updating">Loading your new selection… Still showing {d.focus.name?d.focus.name+', ':''}{rangeText(d.day,d.to)}.</p>}
  {error&&<p role="alert" className="ss-error">{error.message} {error.needsReload?<button type="button" onClick={()=>window.location.reload()}>Reload page</button>:<button type="button" onClick={()=>setReload(n=>n+1)}>Retry</button>}</p>}
  {d&&t&&<div className="cin-results" data-stale={stale||undefined} inert={stale}>
   <div className="ss-stats cin-stats">
    <Stat label="Calls" value={fmt(t.calls+t.ownPhoneCalls)} detail={sdrView?(one?.matched?fmt(one.outbound)+' outbound · '+fmt(one.inbound)+' inbound':'No calls '+when):clientView?fmt(t.matchedSdrs)+' of your SDRs called for this client':t.matchedSdrs+' of '+t.sdrs+' SDRs with SAGI calls'}/>
    <Stat label="Connections" value={fmt(t.connected)} detail={<>{pct(t.connected,t.calls)} of calls · {fmt(t.wrongNumbers)} wrong numbers<span className="cin-ct">SuperAGI answered: {fmt(t.answered)}</span></>}/>
    <Stat label="Conversations" value={fmt(t.conversations)} detail={pct(t.conversations,t.calls)+' · connected, over '+CONVERSATION_OVER_SECONDS/60+' minutes'}/>
    <Stat label="Talk time" value={duration(t.talkSeconds)} detail={t.talkUnknown?t.talkUnknown+' connected calls without duration':'Connected calls only'}/>
    <Stat label="Busiest minute" value={fmt(t.peakMinute?.calls)} detail={t.peakMinute?<>{sdrView?'':t.peakMinute.sdrName+' · '}{multi?shortDay(t.peakMinute.day)+', ':'at '}{t.peakMinute.ist} IST<span className="cin-ct">{t.peakMinute.ct} CT{sdrView?'':' · most calls by one SDR in a minute'}</span></>:'No calls'}/>
    <Stat label="Busiest hour" value={fmt(t.peakHour?.calls)} detail={t.peakHour?<>{sdrView?'':t.peakHour.sdrName+' · '}{multi?shortDay(t.peakHour.day)+', ':''}{t.peakHour.ist} IST<span className="cin-ct">{pct(t.peakHour.connected,t.peakHour.calls)} connected{sdrView?'':' · most calls by one SDR in an hour'}</span></>:'No calls'}/>
    <Stat label="Burst minutes" value={fmt(t.burstMinutes)} detail={(sdrView?'Minutes':'SDR-minutes')+' with more than '+BURST_CALLS_PER_MINUTE+' calls'}/>
    {sdrView&&multi?<Stat label="Days active" value={fmt(one?.activeDays)} detail={'of '+d.days+' US Central days · '+fmt(t.activeMinutes)+' active minutes'}/>:sdrView?<Stat label="First – last call" value={t.firstCall?t.firstCall.ist+' – '+t.lastCall!.ist:'—'} detail={t.firstCall?<>IST · {fmt(t.activeMinutes)} active minutes<span className="cin-ct">{t.firstCall.ct} – {t.lastCall!.ct} CT</span></>:'No calls on this day'}/>:<Stat label="Missed inbound" value={fmt(d.missedInbound.team)} detail={(clientView?'This client’s workspaces':d.level==='ATL'?'This cluster’s client workspaces':'Your clients’ workspaces')+(d.missedInbound.org===null?'':' · '+fmt(d.missedInbound.org)+' org-wide')}/>}
   </div>
   {role==='SDR'&&d.comparison&&<TeamComparison d={d} c={d.comparison}/>}
   {role==='SDR'&&!d.comparison&&<p className="cin-note">Team average unavailable: no verified ATL cluster for these days.</p>}
   <div className="cin-grid">
    <section className="cin-panel"><header><h3>Calls per hour</h3><p>Calls by {who}, by IST hour{multi?' of the day, added across '+d.days+' days':''}. Darker share is connected; the percentage under each hour is its connection rate.{bestHours(d).length?' Best hours to reach people: '+bestHours(d).map(h=>h.label+' ('+Math.round(h.rate*1000)/10+'%)').join(', ')+'.':''}</p></header><HourChart d={d}/></section>
    {r?<section className="cin-panel"><header><h3>Where the calls came from</h3><p>Every SAGI call {when}, so nothing is hidden.</p></header>
     <dl className="cin-recon">
      <div><dt>Your team, exact name match</dt><dd>{fmt(r.team)}</dd></div>
      <div><dt>Other employees</dt><dd>{fmt(r.otherEmployees)}</dd></div>
      <div data-warning={r.unattributed>0?'true':undefined}><dt>Unattributed<small>{r.unattributedNames} caller name{r.unattributedNames===1?'':'s'} match no employee{r.ambiguous?' · '+fmt(r.ambiguous)+' calls match several':''} · {pct(r.unattributed,r.total)} of all calls</small></dt><dd>{fmt(r.unattributed)}</dd></div>
      <div><dt>No agent<small>Inbound calls nobody answered</small></dt><dd>{fmt(r.noAgent)}</dd></div>
      <div><dt>Excluded non-SDR<small>BDM calls</small></dt><dd>{fmt(r.excludedNonSdr)}</dd></div>
      <div className="cin-recon-total"><dt>All SAGI calls</dt><dd>{fmt(r.total)}</dd></div>
     </dl>
     {d.unattributed&&<p className="cin-note">Unattributed calls may include your team. They stay out of SDR rows until a name is confirmed; {fmt(d.unattributed.connected)} connected, {fmt(d.unattributed.conversations)} conversations.</p>}
    </section>:sdrView&&one?<section className="cin-panel"><header><h3>SDR summary</h3><p>Only {one.name}’s own SAGI calls {when}.</p></header>
     <dl className="cin-recon"><div><dt>Reporting ATL</dt><dd>{one.atlName??'Not verified'}</dd></div><div><dt>Calls per active hour<small>{one.activeHours} IST hours with calls</small></dt><dd>{fmt(one.callsPerActiveHour)}</dd></div><div><dt>Connection rate</dt><dd>{pct(one.connected,one.calls)}</dd></div><div><dt>Conversation rate</dt><dd>{pct(one.conversations,one.calls)}</dd></div><div><dt>Wrong numbers</dt><dd>{fmt(one.wrongNumbers)}</dd></div><div><dt>Left blank</dt><dd>{pct(one.blank,one.calls)}</dd></div><div className="cin-recon-total"><dt>Clients called</dt><dd>{fmt(one.clients.length)}</dd></div></dl>
     <p className="cin-note">{one.matched?'Prospect contact details and recordings are not shown here.':'No SAGI calls under this name '+when+'. They may not have dialed, their SAGI caller name may differ, or calls are not synced yet. Not counted as zero.'}</p>
    </section>:clientView?<section className="cin-panel"><header><h3>Client summary</h3><p>Calls by your SDRs on {d.focus.name}’s SAGI workspace{d.missedInbound.workspaces.length===1?'':'s'}.</p></header>
     <dl className="cin-recon"><div><dt>SDRs who called</dt><dd>{fmt(t.matchedSdrs)}</dd></div><div><dt>Connection rate</dt><dd>{pct(t.connected,t.calls)}</dd></div><div><dt>Conversation rate</dt><dd>{pct(t.conversations,t.calls)}</dd></div>{multi?<div className="cin-recon-total"><dt>Days with calls</dt><dd>{fmt(d.daily.length)} of {d.days}</dd></div>:<div className="cin-recon-total"><dt>First – last call</dt><dd>{t.firstCall?t.firstCall.ist+' – '+t.lastCall!.ist:'—'}</dd></div>}</dl>
     <p className="cin-note">Client comes from the SAGI workspace mapping. Calls by callers outside your team are not included.</p>
    </section>:<section className="cin-panel"><header><h3>Cluster scope</h3><p>Every figure here counts only calls by {d.focus.type==='atl'?(d.focus.name??'this ATL')+'’s':'your own'} SDRs.</p></header>
     <dl className="cin-recon"><div><dt>SDRs in this cluster<small>Current verified reporting lines</small></dt><dd>{fmt(t.sdrs)}</dd></div><div><dt>With SAGI calls {when}</dt><dd>{fmt(t.matchedSdrs)}</dd></div><div className="cin-recon-total"><dt>Calls by these SDRs</dt><dd>{fmt(t.calls)}</dd></div></dl>
     <p className="cin-note">Other teams’ calls, and calls whose SAGI caller name matches no employee, are not shown in a cluster view. {d.role==='TL'?'Choose Department for the full reconciliation.':'Your TL sees the department reconciliation.'}</p>
    </section>}
   </div>
   {multi?<section className="cin-panel"><header><h3>Calls per day</h3><p>Calls by {who} on each US Central day. Darker share is connected. Days without bars had no calls recorded.</p></header><DailyChart d={d}/></section>:<section className="cin-panel"><header><h3>Calls per minute</h3><p>Calls by {who} in each minute, axis in IST. Highlighted minutes include an SDR placing more than {BURST_CALLS_PER_MINUTE} calls. Busiest minute by one SDR: {t.peakMinute?t.peakMinute.calls+' calls at '+t.peakMinute.ist+(sdrView?'':' ('+t.peakMinute.sdrName+')'):'—'}; active {fmt(t.activeMinutes)} minutes, {t.firstCall?.ist??'—'} – {t.lastCall?.ist??'—'} IST.</p></header><MinuteChart d={d}/></section>}
   {sdrView&&one?.busiestMinute&&one.busiestHour&&<div className="cin-grid2"><BusiestCard title="Busiest minute" p={one.busiestMinute} multi={multi}/><BusiestCard title="Busiest hour" p={one.busiestHour} multi={multi} hour rest={otherHours(one,one.busiestHour)}/></div>}
   {!sdrView&&<section className="cin-panel"><header><h3>Busiest minute and hour by SDR</h3><p>The minute and the IST clock hour in which each SDR started the most calls {when}, and how those calls were marked. Select an SDR for the full breakdown.{busiestSummary(d)}</p></header><BusiestTable d={d} showAtl={d.role==='TL'&&(d.focus.type==='department'||clientView)} onSelect={id=>setFocus('sdr:'+id)}/></section>}
   <div className="cin-grid3">
    <section className="cin-panel"><header><h3>Call outcomes</h3><p>From the SDR’s disposition. Blank under 45 s counts as no answer; blank 45 s or more as connected.</p></header>
     <dl className="cin-recon"><div><dt>Connected</dt><dd>{fmt(t.connected)} <small>{pct(t.connected,t.calls)}</small></dd></div><div><dt>Not connected</dt><dd>{fmt(t.calls-t.connected-t.wrongNumbers-t.unclassified)} <small>{pct(t.calls-t.connected-t.wrongNumbers-t.unclassified,t.calls)}</small></dd></div><div data-warning={t.wrongNumbers>0?'true':undefined}><dt>Wrong numbers<small>Bad or disconnected numbers</small></dt><dd>{fmt(t.wrongNumbers)} <small>{pct(t.wrongNumbers,t.calls)}</small></dd></div>{t.unclassified>0&&<div><dt>Unclassified<small>Disposition not in the mapping</small></dt><dd>{fmt(t.unclassified)}</dd></div>}<div className="cin-recon-total"><dt>SuperAGI answered<small>Status completed, for comparison</small></dt><dd>{fmt(t.answered)}</dd></div></dl>
    </section>
    <section className="cin-panel"><header><h3>Marking and reach</h3><p>How calls were marked, and how many prospects were dialed and reached.</p></header>
     <dl className="cin-recon"><div data-warning={t.calls&&t.blank/t.calls>0.5?'true':undefined}><dt>Left blank<small>No disposition chosen</small></dt><dd>{fmt(t.blank)} <small>{pct(t.blank,t.calls)}</small></dd></div><div data-warning={t.longNotConnected>0?'true':undefined}><dt>Over 2 min but marked no answer<small>No Answer, Voicemail, Busy and similar</small></dt><dd>{fmt(t.longNotConnected)}</dd></div>{d.contacts?<><div><dt>Prospects dialed<small>Unique numbers</small></dt><dd>{fmt(d.contacts.team.contacts)}</dd></div><div><dt>Attempts per prospect</dt><dd>{d.contacts.team.contacts?Math.round(d.contacts.team.dials/d.contacts.team.contacts*10)/10:'—'}</dd></div><div className="cin-recon-total"><dt>Prospects reached<small>At least one connected call</small></dt><dd>{fmt(d.contacts.team.reached)} <small>{pct(d.contacts.team.reached,d.contacts.team.contacts)}</small></dd></div></>:<p className="cin-note">Prospect counts unavailable.</p>}</dl>
    </section>
    <section className="cin-panel"><header><h3>Positive outcomes</h3><p>Calls marked with a positive disposition {when}.</p></header>
     <dl className="cin-recon">{positiveLabels.map(([k,l])=><div key={k}><dt>{l}</dt><dd>{fmt(t.positives[k])}</dd></div>)}</dl>
    </section>
   </div>
   <section className="cin-panel"><header><h3>Dispositions</h3><p>Every disposition used {when}, with how long those calls lasted. Use it to spot, for example, long calls marked Not Interested or No Answer.</p></header>
    {d.dispositions.length?<DenseRegister compact title="Dispositions" layoutVersion="cin-dispositions-v1" columns={[{key:'label',label:'Disposition',width:220},{key:'outcome',label:'Outcome',width:130,filter:'pick'},{key:'calls',label:'Calls',width:90},{key:'share',label:'Share %',width:90},{key:'b1',label:'Under 45 s',width:100},{key:'b2',label:'45 s – 2 min',width:110},{key:'b3',label:'2 – 5 min',width:100},{key:'b4',label:'Over 5 min',width:100},{key:'avg',label:'Avg length (s)',width:120},{key:'sdrs',label:'SDRs',width:80}]} rows={d.dispositions.map(x=>({id:x.label,label:x.label,outcome:outcomeLabels[x.outcome],calls:x.calls,share:rate(x.calls,t.calls),b1:x.bands[0],b2:x.bands[1],b3:x.bands[2],b4:x.bands[3],avg:x.calls?Math.round(x.seconds/x.calls):null,sdrs:x.sdrs}))} renderCell={(r,c)=>c.key==='outcome'&&r.outcome==='Unclassified'?<span data-warning="true">{r.outcome}</span>:undefined}/>:<p className="cin-empty">No calls matched.</p>}
   </section>
   <section className="cin-panel"><header><h3>Hourly distribution</h3><p>Calls in each IST hour{multi?' of the day, added across '+d.days+' days':''}, with connected calls underneath, for {who}.{role==='SDR'?'':' Select a name to open it.'}</p></header><HourlyGrid key={focus} d={d} onSdr={id=>{if(role!=='SDR')setFocus('sdr:'+id)}} onClient={openClient} canOpenClient={canOpenClient}/></section>
   {sdrView&&one?.matched&&<section className="cin-panel"><header><h3>Calls by client</h3><p>{one.name}’s calls {when}, by the client mapped to each SAGI workspace.</p></header><ClientTable clients={one.clients} onClient={openClient}/></section>}
   {!sdrView&&<section className="cin-panel"><header><h3>{clientView?'SDRs who called for '+(d.focus.name??'this client'):'By SDR'}</h3><p>Select an SDR to open their own calls and their calls by client. SAGI caller name to your current team, exact after ignoring case, spacing and punctuation.</p></header><SdrTable d={d} showAtl={d.role==='TL'&&(d.focus.type==='department'||clientView)} onSelect={id=>setFocus('sdr:'+id)}/></section>}
   {!sdrView&&<section className="cin-panel"><header><h3>Missed inbound calls</h3><p>Inbound calls not completed, by workspace mapped to {clientView?'this client':d.level==='ATL'?'this cluster’s clients':'your clients'}. Workspaces can be shared or reused, so treat client names as indicative.</p></header>
    {d.missedInbound.workspaces.length?<DenseRegister compact title="Missed inbound calls" layoutVersion="cin-missed-v1" columns={[{key:'client',label:'Client',width:220},{key:'workspace',label:'Workspace',width:220},{key:'missed',label:'Missed',width:100},{key:'inbound',label:'Inbound',width:100}]} rows={d.missedInbound.workspaces.map(w=>({id:w.workspace,client:w.client,workspace:w.workspace,missed:w.missed,inbound:w.inbound}))} renderCell={(r,c)=>c.key==='missed'&&Number(r.missed)>0?<span data-warning="true">{fmt(Number(r.missed))}</span>:undefined}/>:<p className="cin-empty">No inbound calls on these workspaces.</p>}
    {d.missedInbound.org!==null&&<p className="cin-note">Org-wide: {fmt(d.missedInbound.org)} missed of {fmt(d.missedInbound.orgInbound)} inbound{d.missedInbound.unmappedWorkspaces?' · '+d.missedInbound.unmappedWorkspaces+' workspaces with missed calls have no client mapping':''}.</p>}
   </section>}
   <p className="ss-foot">Times are IST in 12-hour format, with US Central (CT) in small text where useful. Dates are US Central days, so one day’s calls run across IST midnight. Client = the SAGI workspace’s mapped client; unmapped workspaces show as “Unmapped”. Connected, Not Connected and Wrong Number come from the SDR’s disposition (Karan’s mapping); a blank disposition under 45 s counts as no answer and 45 s or more as connected. Conversation = connected and over {CONVERSATION_OVER_SECONDS/60} minutes. Talk time = seconds on connected calls. “SuperAGI answered” is SuperAGI’s own completed status, which also counts voicemail and bot pickups. Attribution matches caller names exactly after ignoring case, spacing and punctuation, with no fuzzy matching, so missing or unmatched activity is not zero.</p>
  </div>}
 </section>
}
