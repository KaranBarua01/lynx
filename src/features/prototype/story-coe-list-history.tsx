import {useState} from 'react';
import type {ContactList} from '../operations/coe-cleaner-model';
import {getRevision,type Revision} from './story-coe-contact-lists';

const btn='cx-btn';
const when=(iso:string)=>new Date(iso).toLocaleString([], {day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
const ACTION:Record<string,string>={CREATED:'Created',SAVED:'Saved',ARCHIVED:'Archived',RESTORED:'Restored from archive',SUBMITTED:'Submitted delivery',RESTORED_REVISION:'Restored an earlier version',SPLIT_FROM_COMPANY_SHEET:'Split from a company sheet',COMPANY_IDS_CORRECTED:'Company IDs corrected'};

/** The list's own history and its kept versions. Restoring a version is a new save; the rows
 * it replaces are kept as a version first, so nothing is lost. */
export function ListHistory({list,busy,restore:apply}:{list:ContactList;busy:boolean;/** Saves open edits first, then restores that version. */restore:(version:number)=>Promise<void>}){
 const [view,setView]=useState<Revision|null>(null),[working,setWorking]=useState(0),[error,setError]=useState('');
 const revisions=[...(list.revisions||[])].reverse(),history=[...(list.history||[])].reverse();
 const show=async(v:number)=>{setWorking(v);setError('');try{setView(await getRevision(list.listId,v))}catch(e){setError(e instanceof Error?e.message:'Could not open that version')}finally{setWorking(0)}};
 const restore=async(v:number)=>{if(!window.confirm('Restore version '+v+'? The current rows are kept as a version first, and the restore is a new save.'))return;
  setWorking(v);setError('');try{await apply(v);setView(null)}catch(e){setError(e instanceof Error?e.message:'Could not restore')}finally{setWorking(0)}};
 return <div className="space-y-3" data-list-history>
  <div className="grid gap-4 lg:grid-cols-2">
   <div><h4 className="text-xs font-semibold">Kept versions</h4>
    {!revisions.length?<p className="text-xs text-muted-foreground">No earlier versions yet. A copy is kept when rows change (at most every 10 minutes), before every submit and before every restore.</p>:
    <ul className="mt-1 space-y-1 text-xs">{revisions.map(r=><li key={r.version} className="flex flex-wrap items-center gap-2"><span>Version {r.version} · {r.contacts} contacts · {when(r.savedAt||r.at)}{r.by?' · '+r.by:''} · <span className="text-muted-foreground">{r.reason}</span></span>
     <button className={btn} type="button" disabled={!!working} onClick={()=>void show(r.version)}>View</button>
     {list.canEdit&&!list.archived&&<button className={btn} type="button" disabled={!!working||busy} onClick={()=>void restore(r.version)}>Restore</button>}</li>)}</ul>}
   </div>
   <div><h4 className="text-xs font-semibold">History</h4><ul className="mt-1 max-h-[220px] space-y-1 overflow-auto text-xs">{history.map((h,i)=><li key={i}>{when(h.at)} · {h.by||'—'} · {ACTION[h.action]||h.action}{h.fields?.length?' ('+h.fields.join(', ')+')':''}</li>)}</ul></div>
  </div>
  {error&&<p role="alert" className="cx-alert">{error}</p>}
  {view&&<div className="space-y-2" data-revision-view><p className="text-xs"><strong>Version {view.version}</strong> · {view.rows.length} rows ({view.excluded.length} excluded) · read only</p>
   <div className="cx-tablebox"><table className="cx-table" aria-label={'Version '+view.version}><thead><tr>{view.headers.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{view.rows.slice(0,200).map((r,i)=><tr key={i} className={view.excluded.includes(i)?'text-muted-foreground line-through':undefined}>{view.headers.map((_,c)=><td key={c}>{String(r[c]??'')}</td>)}</tr>)}</tbody></table></div>
   <button className={btn} type="button" onClick={()=>setView(null)}>Close version</button></div>}
 </div>;
}
