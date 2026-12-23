import {useCallback,useEffect,useMemo,useState} from 'react';
import {Archive,Download,FolderOpen,Link2,Pencil,Plus,RotateCcw} from 'lucide-react';
import {getResearchRegister,type ResearchRow} from '../operations/campaign-client';
import {companyIdLine,linkedContactLists,CONTACT_LIST_STATUS_LABEL,CONTACT_RAW_HEADERS,SHEET_STATUS_LABEL,type ContactListSummary,type SheetSummary,type SavedSheet} from '../operations/coe-cleaner-model';
import {listSheets} from './story-coe-sheets';
import {getSavedSheet} from './story-coe-company-list';
import {contactListsOff,createContactList,getContactList,listContactLists,saveContactList,setContactListArchived} from './story-coe-contact-lists';

const btn='inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2 py-1 text-xs font-semibold disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';
type Client={clientId:number;name:string}
type Kind='companies'|'contacts'
const csvCell=(v:string|number)=>/[",\n]/.test(String(v))?'"'+String(v).replace(/"/g,'""')+'"':String(v);
const when=(iso:string)=>new Date(iso).toLocaleString([], {day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
function download(name:string,lines:(string|number)[][]){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([lines.map(l=>l.map(csvCell).join(',')).join('\n')],{type:'text/csv'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

/** Research lists: company lists (saved company sheets) and the Prospect contact lists made
 * from them, filtered by client and campaign. Archive hides a list; nothing is deleted. */
export function StoryCoeResearchLists({onOpenCompanyList,onNewCompanyList,onOpenContactList}:{onOpenCompanyList:(sheetId:number)=>void;onNewCompanyList:(clientId:number,campaignId:string)=>void;onOpenContactList:(listId:number,addContacts?:boolean)=>void}){
 const [kind,setKind]=useState<Kind>('companies'),[clients,setClients]=useState<Client[]>([]),[clientId,setClientId]=useState(''),[campaignId,setCampaignId]=useState(''),[campaigns,setCampaigns]=useState<ResearchRow[]>([]);
 const [archived,setArchived]=useState(false),[companyListId,setCompanyListId]=useState(0),[picked,setPicked]=useState('');
 const [sheets,setSheets]=useState<SheetSummary[]|null>(null),[contacts,setContacts]=useState<ContactListSummary[]|null>(null),[off,setOff]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(''),[reload,setReload]=useState(0);

 useEffect(()=>{let live=true;fetch('/api/coe-cleaner/options',{cache:'no-store',credentials:'same-origin'}).then(r=>r.json() as Promise<{ok?:boolean;clients?:Client[]}>).then(d=>{if(live&&d.ok)setClients(d.clients||[])}).catch(()=>{});return()=>{live=false}},[]);
 useEffect(()=>{if(!clientId){setCampaigns([]);return}const c=new AbortController();
  getResearchRegister({status:'open',clientId:Number(clientId)},c.signal).then(d=>{if(!c.signal.aborted)setCampaigns(d.rows.filter(r=>r.client_id===Number(clientId)&&!r.simulation))}).catch(()=>{if(!c.signal.aborted)setCampaigns([])});
  return()=>c.abort()},[clientId]);
 const load=useCallback(()=>{setError('');
  listSheets(archived).then(setSheets).catch(e=>{setSheets([]);setError(e instanceof Error?e.message:'Company lists unavailable')});
  listContactLists({clientId:clientId?Number(clientId):undefined,campaignId:campaignId||undefined,archived}).then(l=>{setOff(false);setContacts(l)}).catch(e=>{setContacts([]);if(contactListsOff(e))setOff(true);else setError(e instanceof Error?e.message:'Contact lists unavailable')});
 },[archived,clientId,campaignId]);
 useEffect(load,[load,reload]);
 useEffect(()=>setPicked(''),[kind,clientId,campaignId,archived]);

 const companyRows=useMemo(()=>(sheets||[]).filter(s=>(!clientId||s.clientId===Number(clientId))&&(!campaignId||s.campaignId===campaignId)),[sheets,clientId,campaignId]);
 const contactRows=useMemo(()=>(contacts||[]).filter(l=>!companyListId||l.sourceCompanyListIds.includes(companyListId)),[contacts,companyListId]);
 const linked=useMemo(()=>linkedContactLists(contacts||[]),[contacts]);
 const sheetName=useMemo(()=>new Map((sheets||[]).map(s=>[s.sheetId,s.name])),[sheets]);
 const campaignOptions=useMemo(()=>{const seen=new Map<string,string>();for(const c of campaigns)seen.set(c.campaign_id,c.title+' · '+c.campaign_id);for(const r of [...companyRows,...(contacts||[])])if(r.campaignId&&!seen.has(r.campaignId))seen.set(r.campaignId,r.campaignId);return [...seen]},[campaigns,companyRows,contacts]);

 const act=async(key:string,fn:()=>Promise<string|void>)=>{setBusy(key);setError('');setNotice('');try{const m=await fn();if(m)setNotice(m);setReload(n=>n+1)}catch(e){setError(e instanceof Error?e.message:'Could not change the list')}finally{setBusy('')}};
 const toggleSheet=(s:SheetSummary)=>act('s'+s.sheetId,async()=>{const full=await getSavedSheet(s.sheetId);
  const r=await fetch('/api/coe-cleaner/sheets/'+(s.status==='archived'?'restore':'archive'),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({sheetId:full.sheetId,expectedVersion:full.version})});
  const d=await r.json().catch(()=>({})) as {ok?:boolean;error?:string;sheet?:SavedSheet};if(!r.ok||d.ok!==true)throw Error(d.error||'Could not change the company list');
  return '"'+s.name+'" '+(s.status==='archived'?'restored.':'archived.')});
 const toggleContact=(l:ContactListSummary)=>act('c'+l.listId,async()=>{const full=await getContactList(l.listId);await setContactListArchived(full,!full.archived);return '"'+l.name+'" '+(full.archived?'restored.':'archived.')});
 const rename=(l:ContactListSummary)=>{const name=window.prompt('Rename the contact list',l.name)?.trim();if(!name||name===l.name)return;
  void act('c'+l.listId,async()=>{const full=await getContactList(l.listId);const next=await saveContactList(full,{name});return 'Renamed to "'+next.name+'".'})};
 const newContactList=(addAfter=false)=>{if(!clientId)return setError('Choose the client first.');
  const campaign=campaigns.find(c=>c.campaign_id===campaignId);
  void act('new',async()=>{const l=await createContactList({clientId:Number(clientId),campaignId:campaignId||undefined,campaignTitle:campaign?.title,headers:[...CONTACT_RAW_HEADERS],rows:[],sourceCompanyListIds:companyListId?[companyListId]:[]});onOpenContactList(l.listId,addAfter)})};
 const addContacts=()=>{if(kind==='contacts'&&picked){onOpenContactList(Number(picked),true);return}newContactList(true)};
 const openPicked=()=>{const id=Number(picked);if(!id)return;if(kind==='companies')onOpenCompanyList(id);else onOpenContactList(id)};
 const showContactsOf=(sheetId:number)=>{setCompanyListId(sheetId);setKind('contacts')};
 const exportList=()=>kind==='companies'
  ?download('coe-company-lists.csv',[['Company list | Company IDs','List ID','Client','Campaign','Companies','Status','Contact lists','Prospected by','Last edited (UTC)'],...companyRows.map(s=>[companyIdLine(s.name,s.companyIds),s.sheetId,s.clientName+' #'+s.clientId,s.campaignId||'',s.companyCount,SHEET_STATUS_LABEL[s.status],(linked.get(s.sheetId)||[]).map(l=>l.name).join('; '),s.prospectedBy,s.updatedAt])])
  :download('coe-prospect-contact-lists.csv',[['Contact list','List ID','Client','Campaign','Contacts','Companies','Status','Company lists','Prospected by','Last edited (UTC)'],...contactRows.map(l=>[l.name,l.listId,l.clientName+' #'+l.clientId,l.campaignId||'',l.contactCount,l.companyCount,CONTACT_LIST_STATUS_LABEL[l.status],l.sourceCompanyListIds.map(id=>sheetName.get(id)||'#'+id).join('; '),l.prospectedBy,l.updatedAt])]);
 const rows=kind==='companies'?companyRows:contactRows;

 return <section className="space-y-4" data-story-section="coe-research-lists">
  <div className={panel}>
   <div className="ss-split"><div><h2 className="text-lg font-semibold">Research lists</h2><p className="text-xs text-muted-foreground">Company lists and the Prospect contact lists made from them. Open a list to carry on; archive hides it, nothing is deleted.</p></div>
    <nav className="cs-tabbar" aria-label="Research list types"><button type="button" aria-pressed={kind==='companies'} onClick={()=>setKind('companies')}>Company lists</button><button type="button" aria-pressed={kind==='contacts'} onClick={()=>setKind('contacts')}>Prospect contacts</button></nav></div>
   <div className="flex flex-wrap items-end gap-2">
    <label className="grid gap-1 text-xs">Client<select className={field} value={clientId} onChange={e=>{setClientId(e.target.value);setCampaignId('');setCompanyListId(0)}}><option value="">All my clients</option>{clients.map(c=><option key={c.clientId} value={c.clientId}>{c.name} · #{c.clientId}</option>)}</select></label>
    <label className="grid gap-1 text-xs">Campaign<select className={field} value={campaignId} onChange={e=>setCampaignId(e.target.value)} disabled={!clientId}><option value="">All campaigns</option>{campaignOptions.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    <label className="grid gap-1 text-xs min-w-[200px]">Saved list<select className={field} aria-label="Saved list" value={picked} onChange={e=>setPicked(e.target.value)}><option value="">Choose a list</option>{kind==='companies'?companyRows.map(s=><option key={s.sheetId} value={s.sheetId}>{s.name}</option>):contactRows.map(l=><option key={l.listId} value={l.listId}>{l.name}</option>)}</select></label>
    <button className={btn+' py-2'} type="button" disabled={!picked||archived} onClick={openPicked}><FolderOpen size={12}/>Open</button>
    <button className={btn+' py-2'} type="button" disabled={busy==='new'||(kind==='contacts'&&off)||!clientId} title={clientId?'':'Choose the client first'} onClick={()=>kind==='companies'?onNewCompanyList(Number(clientId),campaignId):newContactList(false)}><Plus size={12}/>New {kind==='companies'?'company list':'contact list'}</button>
    {kind==='contacts'&&<button className="ss-primary" type="button" data-add-contacts-entry disabled={busy==='new'||off||(!picked&&!clientId)} title={picked||clientId?'':'Choose the client first'} onClick={addContacts}>+ Add contacts</button>}
    <label className="text-xs flex items-center gap-1 pb-2"><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/>Show archived</label>
    <button className={btn+' py-2'} type="button" disabled={!rows.length} onClick={exportList}><Download size={12}/>Export list</button>
   </div>
   {kind==='contacts'&&companyListId>0&&<p className="text-xs" data-company-filter>Contact lists made from <strong>{sheetName.get(companyListId)||'company list #'+companyListId}</strong> <button className={btn} type="button" onClick={()=>setCompanyListId(0)}>Show all</button></p>}
  </div>
  {notice&&<p role="status" className="ss-status">{notice}</p>}{error&&<p role="alert" className="ss-error">{error}</p>}
  {kind==='contacts'&&off&&<p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100" data-contact-lists-off>Prospect contact lists are not switched on yet. Contacts found so far stay with their company list in the Cleaner.</p>}
  <div className={panel}>
   {kind==='companies'?(sheets===null?<p role="status" className="text-xs">Loading company lists…</p>:!companyRows.length?<p className="text-xs text-muted-foreground">{archived?'No archived company lists.':'No company lists for this filter yet.'}</p>:
   <div className="overflow-auto max-h-[520px] rounded-xl border border-border"><table className="min-w-full text-left text-xs" aria-label="Company lists"><thead className="sticky top-0 bg-card"><tr>{['Company list | Company IDs','Client','Campaign','Companies','Status','Contact lists','Prospected by','Last edited',''].map(h=><th key={h} className="p-2 border-b border-border whitespace-nowrap">{h}</th>)}</tr></thead>
    <tbody>{companyRows.map(s=>{const made=linked.get(s.sheetId)||[];return <tr key={s.sheetId} className="border-b border-border">
     <td className="p-2 max-w-[320px]"><span className="font-semibold break-all">{companyIdLine(s.name,s.companyIds)}</span></td>
     <td className="p-2 whitespace-nowrap">{s.clientName} · #{s.clientId}</td><td className="p-2 whitespace-nowrap">{s.campaignId||'—'}</td><td className="p-2">{s.companyCount}</td>
     <td className="p-2 whitespace-nowrap">{SHEET_STATUS_LABEL[s.status]}</td>
     <td className="p-2 whitespace-nowrap">{off?'—':made.length?<button className={btn} type="button" onClick={()=>showContactsOf(s.sheetId)}><Link2 size={12}/>{made.length} contact list{made.length===1?'':'s'}</button>:<span className="text-muted-foreground">None</span>}</td>
     <td className="p-2 whitespace-nowrap">{s.prospectedBy||'—'}</td><td className="p-2 whitespace-nowrap">{when(s.updatedAt)}</td>
     <td className="p-2 whitespace-nowrap"><div className="flex gap-1">
      {s.status!=='archived'&&<button className={btn} type="button" onClick={()=>onOpenCompanyList(s.sheetId)}><FolderOpen size={12}/>Open</button>}
      <button className={btn} type="button" disabled={busy==='s'+s.sheetId} onClick={()=>void toggleSheet(s)}>{s.status==='archived'?<><RotateCcw size={12}/>Restore</>:<><Archive size={12}/>Archive</>}</button>
     </div></td></tr>})}</tbody></table></div>)
   :(off?null:contacts===null?<p role="status" className="text-xs">Loading contact lists…</p>:!contactRows.length?<p className="text-xs text-muted-foreground">{archived?'No archived contact lists.':'No contact lists for this filter yet.'}</p>:
   <div className="overflow-auto max-h-[520px] rounded-xl border border-border"><table className="min-w-full text-left text-xs" aria-label="Prospect contact lists"><thead className="sticky top-0 bg-card"><tr>{['Contact list','Client','Campaign','Contacts','Companies','Status','Company lists','Prospected by','Last edited',''].map(h=><th key={h} className="p-2 border-b border-border whitespace-nowrap">{h}</th>)}</tr></thead>
    <tbody>{contactRows.map(l=><tr key={l.listId} className="border-b border-border">
     <td className="p-2 max-w-[320px]"><span className="font-semibold break-all">{l.name}</span></td>
     <td className="p-2 whitespace-nowrap">{l.clientName} · #{l.clientId}</td><td className="p-2 whitespace-nowrap">{l.campaignId||'—'}</td><td className="p-2">{l.contactCount}</td><td className="p-2">{l.companyCount}</td>
     <td className="p-2 whitespace-nowrap">{CONTACT_LIST_STATUS_LABEL[l.status]}{l.cleanedWorkbookId?' · #'+l.cleanedWorkbookId:''}</td>
     <td className="p-2"><div className="flex flex-wrap gap-1">{l.sourceCompanyListIds.length?l.sourceCompanyListIds.map(id=><button key={id} className={btn} type="button" disabled={!sheetName.has(id)} title={sheetName.has(id)?'Open the company list':'Archived or not visible'} onClick={()=>onOpenCompanyList(id)}><Link2 size={12}/>{sheetName.get(id)||'#'+id}</button>):<span className="text-muted-foreground">None</span>}</div></td>
     <td className="p-2 whitespace-nowrap">{l.prospectedBy||'—'}</td><td className="p-2 whitespace-nowrap">{when(l.updatedAt)}</td>
     <td className="p-2 whitespace-nowrap"><div className="flex gap-1">
      {l.status!=='archived'&&<button className={btn} type="button" onClick={()=>onOpenContactList(l.listId)}><FolderOpen size={12}/>Open</button>}
      {l.status!=='archived'&&<button className={btn} type="button" onClick={()=>onOpenContactList(l.listId,true)}><Plus size={12}/>Add contacts</button>}
      {l.status!=='archived'&&<button className={btn} type="button" disabled={busy==='c'+l.listId} onClick={()=>rename(l)}><Pencil size={12}/>Rename</button>}
      <button className={btn} type="button" disabled={busy==='c'+l.listId} onClick={()=>void toggleContact(l)}>{l.status==='archived'?<><RotateCcw size={12}/>Restore</>:<><Archive size={12}/>Archive</>}</button>
     </div></td></tr>)}</tbody></table></div>)}
  </div>
 </section>;
}
