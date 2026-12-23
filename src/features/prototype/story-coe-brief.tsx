import {useEffect,useState,type ReactNode} from 'react';
import {getCampaignDetail,type CampaignDetail,type CampaignRecord} from '../operations/campaign-client';
import {legacyBrief,type Brief} from '../../integrations/operations/campaign-content.ts';
import {pickDelivery} from '../operations/coe-cleaner-model';

/** A brief that is safe to read: missing fields come from the legacy defaults and list fields are always lists. */
export const briefOf=(c:CampaignRecord):Brief=>{
 const base=legacyBrief(c.payload,c.due_date||''),raw=c.payload.brief;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return base;
 const merged:Record<string,unknown>={...base,...(raw as Record<string,unknown>)};
 for(const [k,v] of Object.entries(base))if(Array.isArray(v)&&!Array.isArray(merged[k]))merged[k]=typeof merged[k]==='string'&&merged[k]?[merged[k]]:[];
 return merged as unknown as Brief;
};
export const shortDate=(d:string|null|undefined)=>d?new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(d.slice(0,10)+'T12:00:00Z')):'No date';
export function useCampaign(id:string|null|undefined):{detail:CampaignDetail|null;error:string}{
 const [state,setState]=useState<{id:string;detail:CampaignDetail|null;error:string}>({id:'',detail:null,error:''});
 useEffect(()=>{if(!id)return;const c=new AbortController();
  getCampaignDetail(id,c.signal).then(detail=>{if(!c.signal.aborted)setState({id,detail,error:''})}).catch(e=>{if(!c.signal.aborted)setState({id,detail:null,error:e instanceof Error?e.message:'The brief could not be loaded.'})});
  return()=>c.abort()},[id]);
 return id&&state.id===id?state:{detail:null,error:''};
}
/** The weekly delivery a list belongs to, or the one that is next for the campaign. */
export function deliveryOf(detail:CampaignDetail,deliveryId?:string|null){
 const cycles=detail.schedule?.cycles||[],id=deliveryId||pickDelivery(cycles)?.deliveryId;
 for(const {cycle} of cycles){const d=cycle.deliveries.find(x=>x.id===id);if(d)return {week:d.week,due:d.forecastDue?.date||d.originalDue?.date||null,status:d.status,target:cycle.policy==='FIXED_WEEKLY'?null:cycle.contactBenchmark}}
 return null;
}
/** Brief & links: the campaign requirements and the lists connected to the open one, on demand. */
export function BriefPanel({campaignId,deliveryId,clientName,workbook,links,onClose,onManage}:{campaignId:string|null;deliveryId?:string|null;clientName:string;workbook:string;links:{label:string;items:{key:string;name:string;open?:()=>void}[]}[];onClose:()=>void;onManage:()=>void}){
 const {detail,error}=useCampaign(campaignId),b=detail?briefOf(detail.campaign):null,d=detail?deliveryOf(detail,deliveryId):null,research=detail?.tasks.find(t=>t.payload.taskCode==='LIST-01');
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('.cx-backdrop,.cx-menu')){e.preventDefault();e.stopPropagation();onClose()}};window.addEventListener('keydown',k,true);return()=>window.removeEventListener('keydown',k,true)},[onClose]);
 const part=(title:string,value:ReactNode)=>value?<><b className="t">{title}</b><p>{value}</p></>:null,list=(...v:string[][])=>v.flat().filter(Boolean).join(' · ');
 return <aside className="cx-briefpanel" aria-label="Brief and links">
  <button type="button" className="cx-link" style={{float:'right',fontSize:14}} aria-label="Close brief and links" onClick={onClose}>✕</button>
  <small className="cx-eyebrow">Campaign brief</small><h3>{clientName}</h3>
  {!campaignId?<p className="cx-sub">This list is not linked to a campaign yet. Use Task draft or Manage to link it.</p>:!detail?<p role="status" className="cx-sub">{error||'Loading the brief…'}</p>:<>
   <p className="cx-sub">{detail.campaign.title}</p>
   {part('Delivery',d?['Week '+d.week,shortDate(d.due),research?.owner_name||''].filter(Boolean).join(' · '):[shortDate(research?.due_date),research?.owner_name||'Unassigned'].join(' · '))}
   {part('Target',[d?.target?d.target.toLocaleString('en-IN')+' rows':'',b!.targetCompanies?b!.targetCompanies.toLocaleString('en-IN')+' companies':'',b!.targetContacts?b!.targetContacts.toLocaleString('en-IN')+' contacts':'',list(b!.geographies)].filter(Boolean).join(' · '))}
   {part('Industry',list(b!.industries,b!.subIndustries))}{part('Product',list(b!.products))}{part('Processes / applications',list(b!.applications))}
   {part('Company profile',list(b!.companyTypes,[b!.companySize]))}{part('Designations',list(b!.buyerFunctions,b!.designations))}
   {part('Qualification',b!.qualification)}{part('Restrictions',b!.exclusions)}{part('Notes',[b!.objective,b!.clientInstructions].filter(Boolean).join('\n\n'))}
  </>}
  <b className="t">Connections</b>
  {links.map(l=><div key={l.label}><p className="cx-sub">{l.label}</p>{l.items.length?l.items.map(i=><button key={i.key} type="button" className="cx-listlink" disabled={!i.open} onClick={i.open}>{i.name} ↗</button>):<p>None yet</p>}</div>)}
  <b className="t">Workbook</b><p className="cx-sub">{workbook}</p>
  <div style={{marginTop:14}}><button type="button" className="cx-btn" onClick={onManage}>Manage lists</button></div>
 </aside>;
}
