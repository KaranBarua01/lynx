import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {getCampaignSchedule} from '../operations/campaign-client';
import {pickDelivery} from '../operations/coe-cleaner-model';

const btn='inline-flex items-center gap-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold disabled:opacity-40';
type Target={label:string;deliveryId:string|null;blocked:string};

/** What Submit delivery will complete, read from the campaign's live schedule with the same
 * rule that completes it (the active weekly delivery, else "Prepare prospect list"). */
async function deliveryTarget(campaignId:string):Promise<Target>{
 if(!campaignId)return {label:'No campaign linked: the workbook is posted and imported, and no campaign task changes.',deliveryId:null,blocked:''};
 const schedule=await getCampaignSchedule(campaignId).catch(()=>null);
 if(schedule&&schedule.cycles.length){
  if(!schedule.permissions.submit)return {label:'',deliveryId:null,blocked:'You cannot submit deliveries for this campaign.'};
  const t=pickDelivery(schedule.cycles);
  if(!t)return {label:'',deliveryId:null,blocked:'This campaign has no active weekly delivery.'};
  return {label:'Week '+t.week+' delivery of '+campaignId+(t.cycleNumber>1?' (cycle '+t.cycleNumber+')':'')+' is recorded as delivered'+(t.week===1?' and the research task completes':'')+'.',deliveryId:t.deliveryId,blocked:''};
 }
 return {label:'The workbook is mapped to '+campaignId+' and "Prepare prospect list" completes.',deliveryId:null,blocked:''};
}

export function SubmitDeliveryDialog({name,campaignId,callRows,emailRows,workbookFileName,csvFileName,busy,onConfirm,onCancel}:{name:string;campaignId:string;callRows:number;emailRows:number;workbookFileName:string;csvFileName:string;busy:boolean;onConfirm:(deliveryId:string|null)=>void;onCancel:()=>void}){
 const [target,setTarget]=useState<Target|null>(null);
 useEffect(()=>{let live=true;void deliveryTarget(campaignId).then(t=>{if(live)setTarget(t)});return()=>{live=false}},[campaignId]);
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)onCancel()};window.addEventListener('keydown',k);return()=>window.removeEventListener('keydown',k)},[busy,onCancel]);
 return createPortal(<div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Submit delivery" data-submit-dialog>
  <div className="w-full max-w-lg space-y-3 rounded-2xl border border-border bg-background p-5 shadow-2xl">
   <h2 className="text-lg font-semibold">Submit delivery</h2>
   <p className="text-sm"><strong>{name}</strong> · {callRows} CALL_DATA and {emailRows} EMAIL_DATA rows</p>
   <ul className="list-disc space-y-1 pl-5 text-xs">
    <li>Posts to <strong>#new_sheet</strong> and adds the workbook to the COE database.</li>
    <li>Files: <code>{workbookFileName}</code> and <code>{csvFileName}</code>.</li>
    <li data-submit-target>{target===null?'Checking the campaign delivery…':target.blocked||target.label}</li>
   </ul>
   <p className="text-xs text-muted-foreground">This is the only step that completes a delivery. Saving, cleaning and downloading never do. Submitting the same clean twice does nothing the second time.</p>
   <div className="flex flex-wrap justify-end gap-2"><button className={btn} type="button" disabled={busy} onClick={onCancel}>Cancel</button><button className="ss-primary" type="button" disabled={busy||!target||!!target.blocked} onClick={()=>onConfirm(target?.deliveryId??null)}>{busy?'Submitting…':'Submit delivery'}</button></div>
  </div>
 </div>,document.querySelector('.og-shell')||document.body);
}
