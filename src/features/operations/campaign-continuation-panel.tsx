import {useEffect,useRef,useState} from 'react';
import {changeCampaignSchedule,type CampaignDetail,type ScheduleMutation} from './campaign-client';
import {MAX_CYCLE_WEEKS} from '../../integrations/operations/campaign-schedule-v2.ts';

const btn='inline-flex rounded-xl border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40';
const field='w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';

export function CampaignContinuationPanel({detail,readOnly=false,onChanged,onBusyChange,onDirtyChange}:{detail:CampaignDetail;readOnly?:boolean;onChanged:()=>void;onBusyChange?:(busy:boolean)=>void;onDirtyChange?:(dirty:boolean)=>void}){
 const schedule=detail.schedule,first=schedule?.cycles[0],latest=schedule?.cycles.at(-1);
 const fixed=first?.cycle.policy==='FIXED_WEEKLY',open=!['CLOSED','ARCHIVED'].includes(detail.campaign.status),active=['LIVE','IN_REVIEW'].includes(detail.campaign.status);
 const [weeks,setWeeks]=useState('1'),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const retry=useRef<{key:string;id:string}|null>(null),lock=useRef(false);
 useEffect(()=>{onBusyChange?.(busy);return()=>onBusyChange?.(false)},[busy,onBusyChange]);
 useEffect(()=>{onDirtyChange?.(reason.trim().length>0||weeks!=='1');return()=>onDirtyChange?.(false)},[weeks,reason,onDirtyChange]);
 const manage=!readOnly&&open&&(fixed?!!schedule?.permissions.manage:!!detail.weeklyAdoptionAllowed);
 const validWeeks=/^\d+$/.test(weeks)&&Number(weeks)>=1&&Number(weeks)<=MAX_CYCLE_WEEKS;
 const act=async(action:'ADOPT'|'START'|'EXTEND'|'END')=>{
  if(!manage||busy||lock.current||action==='EXTEND'&&(!active||!validWeeks))return;
  if(action==='END'&&!window.confirm('Stop this campaign? Completed work and attribution will be preserved.'))return;
  if(action==='START'&&!window.confirm('Record the campaign as started today? Missing responsibilities will remain open.'+(detail.readinessWarnings?.length?'\n\nOutstanding readiness:\n'+detail.readinessWarnings.map(w=>'• '+w).join('\n'):detail.readinessWarnings===null?'\n\nReadiness evidence is unavailable.':'') ))return;
  const entry=action==='START'?first:latest;
  const body={action,cycleNumber:entry?.cycle.cycleNumber??1,expectedVersion:entry?.recordVersion??detail.campaign.record_version,reason:reason.trim(),...(action==='EXTEND'?{durationWeeks:Number(weeks)}:{})};
  const key=JSON.stringify(body),id=retry.current?.key===key?retry.current.id:crypto.randomUUID();retry.current={key,id};lock.current=true;setBusy(true);setNotice('');
  try{await changeCampaignSchedule(detail.campaign.campaign_id,{...body,requestId:id} as ScheduleMutation);retry.current=null;setReason('');setWeeks('1');setNotice('Campaign updated.');onChanged()}
  catch(e){setNotice(e instanceof Error?e.message:'Campaign action failed')}finally{lock.current=false;setBusy(false)}
 };
 if(!fixed&&!detail.weeklyAdoptionAllowed)return <section className="cs-surface"><p className="text-xs text-muted-foreground">Historical campaign. Existing work and results remain available.</p></section>;
 return <section className="cs-surface space-y-3" aria-label="Campaign lifecycle"><div className="flex flex-wrap items-center justify-between gap-3"><div><span className="cs-kicker">Campaign lifecycle</span><h3 className="font-semibold">{fixed?(active?'Running':open?'Not started':'Stopped'):'Existing draft'}</h3><p className="text-xs text-muted-foreground">{fixed?(schedule?.cycles.reduce((n,x)=>n+x.cycle.durationWeeks,0)??0)+' weeks · independent responsibilities':'Adopt weekly deliveries without changing existing campaign ID or completed work.'}</p></div>{manage&&<div className="flex flex-wrap items-center gap-2">{!fixed?<button className={btn} type="button" disabled={busy} onClick={()=>void act('ADOPT')}>Enable weekly deliveries</button>:<>{!active&&<button className="ss-primary" type="button" disabled={busy} onClick={()=>void act('START')}>Start campaign</button>}{active&&<><label className="flex gap-1 items-center text-xs">Additional weeks<input className={field+' max-w-20'} type="number" min={1} max={MAX_CYCLE_WEEKS} value={weeks} onChange={e=>setWeeks(e.target.value)} disabled={busy}/></label><button className="ss-primary" type="button" disabled={busy||!validWeeks} onClick={()=>void act('EXTEND')}>Extend campaign</button></>}<button className={btn} type="button" disabled={busy} onClick={()=>void act('END')}>Stop campaign</button></>}</div>}</div>{manage&&fixed&&!active&&detail.readinessWarnings&&detail.readinessWarnings.length>0&&<div className="rounded-xl border border-border p-3 text-xs"><strong>Outstanding preparation (advisory)</strong>{detail.readinessWarnings.map(w=><p key={w}>• {w}</p>)}<p className="text-muted-foreground">You can still start. Open responsibilities remain assigned and the launch audit records these gaps.</p></div>}{manage&&fixed&&<label className="grid gap-1 text-xs">Optional lifecycle note<input className={field} value={reason} maxLength={1000} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>}{notice&&<p role="status" className="text-xs">{notice}</p>}</section>;
}
