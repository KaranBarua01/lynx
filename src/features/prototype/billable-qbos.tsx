import {Component,useEffect,useState,type ReactNode} from 'react'
import {chicagoDay} from './story-simple-model.ts'
import {BILLABLE_SCHEMA,FIRST_BILLABLE_MONTH,shiftMonth,validMonth,type BillableRecord,type BillableSummary,type QboDetails,type WaitingKind,type WaitingQbo,WAITING_LABELS} from './billable-qbos-model.ts'
import {CallInsightsError,fetchCallInsights} from './call-insights-load.ts'
import type {ManagementRole} from './story-sdr-management-model.ts'
import {DenseRegister,type Column} from './story-dense-register'
import './call-insights.css'

export type BillableViewer=ManagementRole|'SDR'|'COE'
type Payload=BillableSummary&{ok:true;schema:number;role:string;preview:boolean;root:{id:number;name:string|null};month:string;from:string;to:string;today:string;partialMonth:boolean;basis:'meeting'|'achievement';scope:string;contactsShown:boolean;awaiting:number;waitingBy:Record<WaitingKind,number>;waiting:WaitingQbo[];records:BillableRecord[]}
const fmt=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('en-US')
const monthLabel=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',month:'long',year:'numeric'})
const monthName=(m:string)=>monthLabel.format(new Date(m+'-15T12:00:00Z'))
const dayLabel=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short'})
const day=(d:string|null)=>d?dayLabel.format(new Date(d+'T12:00:00Z')):'—'

const WAITING_SHORT:Record<WaitingKind,string>={held:'held, no outcome',upcoming:'coming up',approval:'awaiting ATL/TL approval',rescheduled:'rescheduled'}
function Stat({label,value,detail}:{label:string;value:ReactNode;detail?:ReactNode}){return <div className="ss-stat"><span>{label}</span><b>{value}</b>{detail&&<small>{detail}</small>}</div>}

class Boundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?<section className="ss-section cin-root" aria-label="Billable QBOs"><p role="alert" className="ss-error">Billable QBOs could not be shown. The rest of your workspace is not affected. <button type="button" onClick={()=>this.setState({failed:false})}>Try again</button></p></section>:this.props.children}
}
/** Owner previews: ATL or TL as a named manager; COE shows every COE-assigned client, with no manager. */
export type BillablePreview={role:ManagementRole;manager:number}|{role:'COE'}
type Props={role:BillableViewer;preview?:BillablePreview}
export function BillableQbos(props:Props){return <Boundary><BillableView {...props}/></Boundary>}

function BillableView({role,preview}:Props){
 const thisMonth=chicagoDay().slice(0,7),[month,setMonth]=useState(thisMonth),[data,setData]=useState<Payload|null>(null),[failure,setFailure]=useState<{message:string;needsReload:boolean}|null>(null),[loading,setLoading]=useState(true),[reload,setReload]=useState(0)
 const query=new URLSearchParams({month,...(preview?{preview:preview.role,...('manager' in preview?{manager:String(preview.manager)}:{})}:{})}).toString()
 useEffect(()=>{
  const c=new AbortController();setLoading(true);setFailure(null)
  fetchCallInsights(query,{signal:c.signal,path:'/api/lynx-billable-qbos',schema:BILLABLE_SCHEMA,label:'Billable QBOs'}).then(b=>{
   const p=b as unknown as Payload
   if(p.month!==month||!Array.isArray(p.records)||!Array.isArray(p.waiting)||!p.totals||!Array.isArray(p.byClient)||!Array.isArray(p.bySdr))throw new CallInsightsError('Unexpected billable QBO response')
   if(!c.signal.aborted){setData(p);setLoading(false)}
  }).catch(e=>{if(!c.signal.aborted){setData(null);setFailure({message:e instanceof CallInsightsError?e.message:'Billable QBOs unavailable',needsReload:e instanceof CallInsightsError&&e.needsReload});setLoading(false)}})
  return()=>c.abort()
 },[query,reload])
 const d=data?.month===month?data:null,stale=loading&&!!data&&!d,shown=d??(stale?data:null),own=role==='SDR'
 const go=(m:string)=>{if(validMonth(m)&&m>=FIRST_BILLABLE_MONTH&&m<=thisMonth)setMonth(m)}
 // Widths fit each heading with its sort and filter icons at 1280 px and up.
 const contactCols:Column[]=shown?.contactsShown?[{key:'email',label:'Prospect email',width:220},{key:'phone',label:'Prospect phone',width:185}]:[]
 const detailCols:Column[]=[{key:'client',label:'Client',width:200,filter:'pick'},{key:'company',label:'Company',width:200},{key:'prospect',label:'Prospect',width:180},{key:'title',label:'Job title',width:180},...contactCols,...(own?[]:[{key:'sdr',label:'SDR',width:170,filter:'pick' as const},{key:'atl',label:'ATL',width:150,filter:'pick' as const}]),{key:'booked',label:'Booked date',width:140},{key:'meeting',label:'Meeting date',width:145},{key:'time',label:'Meeting time (CT)',width:200},{key:'channel',label:'Channel',width:120,filter:'pick'},{key:'approval',label:'Approval',width:130,filter:'pick'}]
 const detailRow=(r:QboDetails&{client:string;company:string;sdr:string|null;meetingDate?:string|null})=>({client:r.client,company:r.company||'—',prospect:r.prospect||'—',title:r.jobTitle||'—',email:r.email,phone:r.phone,sdr:r.sdr??'Unattributed',atl:r.atl||'—',booked:r.bookedDate,meeting:r.meetingDate??null,time:r.meetingTime,channel:r.channel,approval:r.approval})
 const columns:Column[]=[{key:'id',label:'QBO ID',width:135},{key:'type',label:'Type',width:100,filter:'pick'},{key:'date',label:'Billing date',width:135},{key:'reason',label:'Why billable',width:340,filter:'contains'},...detailCols,{key:'achievement',label:'Achievement date',width:170}]
 const waitingColumns:Column[]=[{key:'id',label:'QBO ID',width:135},{key:'status',label:'Status',width:250,filter:'pick'},{key:'waiting',label:'Waiting for',width:380,filter:'contains'},...detailCols]
 const countColumns=(first:Column):Column[]=>[first,{key:'meetings',label:'Meetings shown',width:160},{key:'ndas',label:'NDA',width:95},{key:'rfqs',label:'RFQ',width:95},{key:'total',label:'Billable QBOs',width:145}]
 return <section className="ss-section cin-root" aria-label="Billable QBOs" aria-busy={loading}>
  <div className="ss-split"><div><span className="ss-kicker">{shown?.scope??(own?'Your billable QBOs':'Billable QBOs')} / {monthName(month)}</span><h2>Billable QBOs</h2>
   <p className="ss-foot">Every NDA and RFQ, and every Meeting where the prospect showed. A Meeting later changed to an NDA or RFQ counts once, as that type. Meetings bill in the month they happened (US Central); NDAs and RFQs in their achievement month.</p></div>
   <div className="ss-period" role="group" aria-label="Billable month"><button type="button" disabled={month<=FIRST_BILLABLE_MONTH} onClick={()=>go(shiftMonth(month,-1))}>Previous month</button><label>Month<input type="month" aria-label="Billable month" min={FIRST_BILLABLE_MONTH} max={thisMonth} value={month} onChange={e=>go(e.target.value)}/></label><button type="button" disabled={month>=thisMonth} onClick={()=>go(shiftMonth(month,1))}>Next month</button><button type="button" onClick={()=>setMonth(thisMonth)} aria-pressed={month===thisMonth}>This month</button><button type="button" disabled={loading} onClick={()=>setReload(n=>n+1)}>Refresh</button></div></div>
  {loading&&!shown&&<p role="status" className="ss-status">Loading billable QBOs…</p>}
  {stale&&shown&&<p role="status" className="cin-updating">Loading {monthName(month)}… Still showing {monthName(shown.month)}.</p>}
  {failure&&<p role="alert" className="ss-error">{failure.message} {failure.needsReload?<button type="button" onClick={()=>window.location.reload()}>Reload page</button>:<button type="button" onClick={()=>setReload(n=>n+1)}>Retry</button>}</p>}
  {shown&&<div className="cin-results" data-stale={stale||undefined} inert={stale}>
   {shown.partialMonth&&<p className="cin-fresh">Month in progress, up to {day(shown.today)}. Totals grow as meetings happen and outcomes are recorded.</p>}
   <div className="ss-stats cin-stats bq-stats">
    <Stat label="Billable QBOs" value={fmt(shown.totals.total)} detail={own?'Your QBOs':shown.bySdr.filter(s=>s.sdrId!==null).length+' SDRs · '+shown.byClient.length+' clients'}/>
    <Stat label="Meetings shown" value={fmt(shown.totals.meetings)} detail="Prospect attended"/>
    <Stat label="NDA" value={fmt(shown.totals.ndas)}/>
    <Stat label="RFQ" value={fmt(shown.totals.rfqs)}/>
    <Stat label="Not yet billable" value={fmt(shown.awaiting)} detail={(Object.keys(WAITING_SHORT) as WaitingKind[]).filter(k=>shown.waitingBy[k]).map(k=>fmt(shown.waitingBy[k])+' '+WAITING_SHORT[k]).join(' · ')||'Nothing waiting'}/>
   </div>
   {!own&&<div className="cin-grid">
    <section className="cin-panel"><header><h3>By SDR</h3><p>Billable QBOs credited to each SDR {shown.bySdr.some(s=>s.sdrId===null)?'· Unattributed: no verified SDR owner, never assigned by guesswork':''}</p></header><DenseRegister compact title="Billable QBOs by SDR" layoutVersion="bq-sdrs-v2" columns={countColumns({key:'sdr',label:'SDR',width:200})} rows={shown.bySdr.map(s=>({id:s.key,sdr:s.sdr,meetings:s.meetings,ndas:s.ndas,rfqs:s.rfqs,total:s.total}))}/></section>
    <section className="cin-panel"><header><h3>By client</h3><p>Billable QBOs for each client {monthName(shown.month)}.</p></header><DenseRegister compact title="Billable QBOs by client" layoutVersion="bq-clients-v2" columns={countColumns({key:'client',label:'Client',width:200})} rows={shown.byClient.map(c=>({id:c.key,client:c.client,meetings:c.meetings,ndas:c.ndas,rfqs:c.rfqs,total:c.total}))}/></section>
   </div>}
   {own&&<section className="cin-panel"><header><h3>By client</h3><p>Your billable QBOs for each client.</p></header><DenseRegister compact title="Billable QBOs by client" layoutVersion="bq-clients-v2" columns={countColumns({key:'client',label:'Client',width:200})} rows={shown.byClient.map(c=>({id:c.key,client:c.client,meetings:c.meetings,ndas:c.ndas,rfqs:c.rfqs,total:c.total}))}/></section>}
   <section className="cin-panel"><header><h3>Billable QBO register</h3><p>One row per billable QBO, with its QBO and prospect details{shown.contactsShown?'':' (prospect email and phone are shown to the SDR, ATL and TL only)'}. Every Show, NDA and RFQ is its own billable QBO, even for the same company or prospect. The totals above and per SDR and client are exactly the count of these rows. Use Columns to show booked date, channel, approval and achievement date.</p></header>
    {shown.records.length?<DenseRegister title="Billable QBO register" layoutVersion="bq-register-v2" columns={columns} initialHidden={['achievement','booked','channel','approval']} rows={shown.records.map(r=>({...detailRow(r),converted:r.converted?1:0,id:r.id,type:r.type,date:r.billableDate,reason:r.reason,achievement:r.achievementDate}))} renderCell={(r,c)=>c.key==='reason'&&r.converted?<>{r.reason} <span data-warning="true">Converted</span></>:undefined}/>:<p className="cin-empty">No billable QBOs in {monthName(shown.month)}{own?' for you':''}.</p>}
   </section>
   <section className="cin-panel" aria-label="Not yet billable"><header><h3>Not yet billable · waiting for something</h3><p>Meetings this month that could still become billable. They are <b>not billable and not counted</b> above. Each row says what it is waiting for; a Meeting bills only once a Show is recorded{shown.basis==='meeting'?', in the month the meeting happened':''}. No Shows, cancelled, declined and rejected meetings are not listed.</p></header>
    {shown.waiting.length?<DenseRegister title="Not yet billable QBOs" layoutVersion="bq-waiting-v1" columns={waitingColumns} initialHidden={['booked','channel']} rows={shown.waiting.map(w=>({...detailRow(w),id:w.id,status:WAITING_LABELS[w.kind],waiting:w.waitingFor}))}/>:<p className="cin-empty">Nothing waiting. Every meeting {own?'of yours ':''}this month has an outcome.</p>}
   </section>
  </div>}
 </section>
}
