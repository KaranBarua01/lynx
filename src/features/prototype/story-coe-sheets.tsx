import {useCallback,useEffect,useState} from 'react';
import {Archive,Copy,Download,FolderOpen,RotateCcw} from 'lucide-react';
import {companyIdLine,SHEET_STATUS_LABEL,type SheetSummary,type SavedSheet} from '../operations/coe-cleaner-model';
import {getSavedSheet} from './story-coe-company-list';

const btn='inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2 py-1 text-xs font-semibold disabled:opacity-40';
const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';

export async function listSheets(archived:boolean):Promise<SheetSummary[]>{
 const r=await fetch('/api/coe-cleaner/sheets/list'+(archived?'?archived=1':''),{cache:'no-store',credentials:'same-origin'});
 let d:{ok?:boolean;error?:string;sheets?:SheetSummary[]}={};try{d=await r.json()}catch{/* handled below */}
 if(!r.ok||d.ok!==true)throw Error(d.error||'Sheets unavailable (HTTP '+r.status+')');
 return d.sheets||[];
}
const csvCell=(v:string|number)=>/[",\n]/.test(String(v))?'"'+String(v).replace(/"/g,'""')+'"':String(v);

/** "My sheets": saved company sheets CHUCK lets this person see (their clients' COE team,
 * COE ATL/TL and Super Admins). Archive hides a sheet; nothing is deleted. */
export function MySheets({reload,onOpen}:{reload:number;onOpen:(sheetId:number)=>void}){
 const [archived,setArchived]=useState(false),[sheets,setSheets]=useState<SheetSummary[]|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(0);
 const load=useCallback(()=>{setError('');listSheets(archived).then(setSheets).catch(e=>{setSheets([]);setError(e instanceof Error?e.message:'Sheets unavailable')})},[archived]);
 useEffect(load,[load,reload]);
 const toggleArchive=async(s:SheetSummary)=>{setBusy(s.sheetId);setError('');
  try{const full=await getSavedSheet(s.sheetId);
   const r=await fetch('/api/coe-cleaner/sheets/'+(s.status==='archived'?'restore':'archive'),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({sheetId:full.sheetId,expectedVersion:full.version})});
   const d:{ok?:boolean;error?:string;sheet?:SavedSheet}=await r.json().catch(()=>({})) as {ok?:boolean;error?:string;sheet?:SavedSheet};if(!r.ok||d.ok!==true)throw Error(d.error||'Could not change the sheet');load()}
  catch(e){setError(e instanceof Error?e.message:'Could not change the sheet')}finally{setBusy(0)}
 };
 const exportList=()=>{if(!sheets?.length)return;
  const lines=[['Sheet | Company IDs','Sheet ID','Client','Campaign','Companies','Status','Prospected by','Last edited (UTC)'],...sheets.map(s=>[companyIdLine(s.name,s.companyIds),s.sheetId,s.clientName+' #'+s.clientId,s.campaignId||'',s.companyCount,SHEET_STATUS_LABEL[s.status],s.prospectedBy,s.updatedAt])];
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([lines.map(l=>l.map(csvCell).join(',')).join('\n')],{type:'text/csv'}));a.download='coe-company-sheets.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 };
 return <div className={panel} data-story-section="coe-my-sheets">
  <div className="ss-split"><div><h3 className="font-semibold">My sheets</h3><p className="text-xs text-muted-foreground">Company sheets saved in LYNX. Open one to carry on where it was left; contacts already found stay with the sheet.</p></div>
   <div className="flex flex-wrap items-center gap-2"><label className="text-xs flex items-center gap-1"><input type="checkbox" checked={archived} onChange={e=>setArchived(e.target.checked)}/>Show archived</label><button className={btn} type="button" disabled={!sheets?.length} onClick={exportList}><Download size={12}/>Export list</button></div></div>
  {error&&<p role="alert" className="ss-error">{error}</p>}
  {sheets===null?<p role="status" className="text-xs">Loading sheets…</p>:!sheets.length?<p className="text-xs text-muted-foreground">{archived?'No archived sheets.':'No saved sheets yet. Choose "Start a company sheet" below to create one.'}</p>:
  <div className="overflow-auto max-h-[360px] rounded-xl border border-border"><table className="min-w-full text-left text-xs" aria-label="My sheets"><thead className="sticky top-0 bg-card"><tr>{['Sheet | Company IDs','Client','Campaign','Companies','Status','Prospected by','Last edited',''].map(h=><th key={h} className="p-2 border-b border-border whitespace-nowrap">{h}</th>)}</tr></thead>
   <tbody>{sheets.map(s=><tr key={s.sheetId} className="border-b border-border">
    <td className="p-2 max-w-[320px]"><span className="font-semibold break-all">{companyIdLine(s.name,s.companyIds)}</span></td>
    <td className="p-2 whitespace-nowrap">{s.clientName} · #{s.clientId}</td><td className="p-2 whitespace-nowrap">{s.campaignId||'—'}</td><td className="p-2">{s.companyCount}</td>
    <td className="p-2 whitespace-nowrap">{SHEET_STATUS_LABEL[s.status]}{s.cleanedWorkbookId?' · #'+s.cleanedWorkbookId:''}</td><td className="p-2 whitespace-nowrap">{s.prospectedBy||'—'}</td>
    <td className="p-2 whitespace-nowrap">{new Date(s.updatedAt).toLocaleString([], {day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})}</td>
    <td className="p-2 whitespace-nowrap"><div className="flex gap-1">
     <button className={btn} type="button" onClick={()=>onOpen(s.sheetId)}><FolderOpen size={12}/>Open</button>
     <button className={btn} type="button" title="Copy the sheet line" onClick={()=>void navigator.clipboard?.writeText(companyIdLine(s.name,s.companyIds))}><Copy size={12}/></button>
     <button className={btn} type="button" disabled={busy===s.sheetId} onClick={()=>void toggleArchive(s)}>{s.status==='archived'?<><RotateCcw size={12}/>Restore</>:<><Archive size={12}/>Archive</>}</button>
    </div></td></tr>)}</tbody></table></div>}
 </div>;
}
