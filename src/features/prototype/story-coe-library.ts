import {useCallback,useEffect,useMemo,useState} from 'react';
import {getResearchRegister,type ResearchRow} from '../operations/campaign-client';
import type {ContactListSummary,SheetSummary} from '../operations/coe-cleaner-model';
import {contactListsOff,listContactLists} from './story-coe-contact-lists';
import {cleanerClients,listSheets,type ClientOption,type ListRef} from './story-coe-lists';
import type {CampaignOption} from './story-coe-list-dialogs';
import type {Library} from './story-coe-workbooks';

const problem=(e:unknown,fallback:string)=>e instanceof Error?e.message:fallback;
async function openCampaigns(clientId:number,signal:AbortSignal):Promise<ResearchRow[]>{
 const rows:ResearchRow[]=[];let after:string|undefined;
 for(let page=0;page<5;page++){const d=await getResearchRegister({status:'open',clientId,...(after?{after}:{})},signal);rows.push(...d.rows.filter(r=>r.client_id===clientId&&!r.simulation));if(!d.next||d.next===after)break;after=d.next}
 return rows;
}
export const campaignOptions=(rows:readonly ResearchRow[],lists:readonly {campaignId:string|null}[]):CampaignOption[]=>{const m=new Map(rows.map(r=>[r.campaign_id,r.title]));for(const l of lists)if(l.campaignId&&!m.has(l.campaignId))m.set(l.campaignId,l.campaignId);return [...m].map(([id,title])=>({id,title}))};
/** A client's open campaigns; null while they load. */
export function useCampaigns(clientId:number|null):readonly ResearchRow[]|null{
 const [state,setState]=useState<{clientId:number|null;rows:ResearchRow[]}>({clientId:null,rows:[]});
 useEffect(()=>{if(!clientId)return;const c=new AbortController();openCampaigns(clientId,c.signal).then(rows=>{if(!c.signal.aborted)setState({clientId,rows})}).catch(()=>{if(!c.signal.aborted)setState({clientId,rows:[]})});return()=>c.abort()},[clientId]);
 return state.clientId===clientId?state.rows:null;
}
/** Everything the list pickers need: my clients, their lists and the client's open campaigns. */
export function useLibrary(clientId:number|null,/** Load the lists only where a page needs them. */on=true):{library:Library;rows:readonly ResearchRow[];ready:boolean;error:string}{
 const [clients,setClients]=useState<ClientOption[]|null>(null),[sheets,setSheets]=useState<SheetSummary[]|null>(null),[contacts,setContacts]=useState<ContactListSummary[]|null>(null),[error,setError]=useState(''),[round,setRound]=useState(0);
 useEffect(()=>{if(!on)return;let live=true;cleanerClients().then(c=>{if(live)setClients(c)}).catch(e=>{if(live){setClients([]);setError(problem(e,'Clients unavailable'))}});return()=>{live=false}},[on]);
 useEffect(()=>{if(!on)return;let live=true;
  listSheets(false).then(l=>{if(live)setSheets(l)}).catch(e=>{if(live){setSheets(s=>s||[]);setError(problem(e,'Company lists unavailable'))}});
  listContactLists({}).then(l=>{if(live)setContacts(l)}).catch(e=>{if(live){setContacts(c=>c||[]);if(!contactListsOff(e))setError(problem(e,'Contact lists unavailable'))}});
  return()=>{live=false}},[round,on]);
 const refresh=useCallback(()=>setRound(n=>n+1),[]),found=useCampaigns(on?clientId:null),rows=useMemo(()=>found||[],[found]);
 const library=useMemo<Library>(()=>{const s=sheets||[],l=contacts||[];return {clients:clients||[],sheets:s,contacts:l,campaigns:campaignOptions(rows,[...s,...l].filter(x=>x.clientId===clientId)),refresh}},[clients,sheets,contacts,rows,clientId,refresh]);
 return {library,rows,ready:!!clients&&!!sheets&&!!contacts,error};
}

export const listParam=(r:ListRef|null)=>r?r.kind+'-'+r.id:'';
export function parseListParam(v:string|null):ListRef|null{const m=/^(companies|contacts)-([1-9][0-9]{0,11})$/.exec(v||'');return m?{kind:m[1] as ListRef['kind'],id:Number(m[2])}:null}
