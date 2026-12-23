import {useState} from 'react';
import {History} from 'lucide-react';
import type {ContactList} from '../operations/coe-cleaner-model';
import {getRevision,restoreRevision,type Revision} from './story-coe-contact-lists';

const btn='inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2 py-1 text-xs font-semibold disabled:opacity-40';
const when=(iso:string)=>new Date(iso).toLocaleString([], {day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
const ACTION:Record<string,string>={CREATED:'Created',SAVED:'Saved',ARCHIVED:'Archived',RESTORED:'Restored from archive',SUBMITTED:'Submitted delivery',RESTORED_REVISION:'Restored an earlier version',SPLIT_FROM_COMPANY_SHEET:'Split from a company sheet',COMPANY_IDS_CORRECTED:'Company IDs corrected'};

/** The list's own history and its kept versions. Restoring a version is a new save; the rows
 * it replaces are kept as a version first, so nothing is lost. */
export function ListHistory({list,busy,onRestored}:{list:ContactList;busy:boolean;onRestored:(l:ContactList)=>void}){
 const [open,setOpen]=useState(false),[view,setView]=useState<Revision|null>(null),[working,setWorking]=useState(0),[error,setError]=useState('');
 const revisions=[...(list.revisions||[])].reverse(),history=[...(list.history||[])].reverse();
 const show=async(v:number)=>{setWorking(v);setError('');try{setView(await getRevision(list.listId,v))}catch(e){setError(e instanceof Error?e.message:'Could not open that version')}finally{setWorking(0)}};
 const restore=async(v:number)=>{if(!window.confirm('Restore version '+v+'? The current rows are kept as a version first, and the restore is a new save.'))return;
  setWorking(v);setError('');try{onRestored(await restoreRevision(list,v));setView(null)}catch(e){setError(e instanceof Error?e.message:'Could not restore')}finally{setWorking(0)}};
 return <div className="rounded-2xl border border-border bg-card p-4 space-y-3" data-list-history>
  <button className={btn} type="button" aria-expanded={open} onClick={()=>setOpen(!open)}><History size={12}/>History and versions ({revisions.length} kept)</button>
  {open&&<div className="grid gap-4 lg:grid-cols-2">
   <div><h4 className="text-xs font-semibold">Kept versions</h4>
    {!revisions.length?<p className="text-xs text-muted-foreground">No earlier versions yet. A copy is kept when rows change (at most every 10 minutes), before every submit and before every restore.</p>:
    <ul className="mt-1 space-y-1 text-xs">{revisions.map(r=><li key={r.version} className="flex flex-wrap items-center gap-2"><span>Version {r.version} · {r.contacts} contacts · {when(r.savedAt||r.at)}{r.by?' · '+r.by:''} · <span className="text-muted-foreground">{r.reason}</span></span>
     <button className={btn} type="button" disabled={!!working} onClick={()=>void show(r.version)}>View</button>
     {list.canEdit&&!list.archived&&<button className={btn} type="button" disabled={!!working||busy} onClick={()=>void restore(r.version)}>Restore</button>}</li>)}</ul>}
   </div>
   <div><h4 className="text-xs font-semibold">History</h4><ul className="mt-1 max-h-[220px] space-y-1 overflow-auto text-xs">{history.map((h,i)=><li key={i}>{when(h.at)} · {h.by||'—'} · {ACTION[h.action]||h.action}{h.fields?.length?' ('+h.fields.join(', ')+')':''}</li>)}</ul></div>
  </div>}
  {error&&<p role="alert" className="ss-error">{error}</p>}
  {view&&<div className="space-y-2" data-revision-view><p className="text-xs"><strong>Version {view.version}</strong> · {view.rows.length} rows ({view.excluded.length} unticked) · read only</p>
   <div className="max-h-[260px] overflow-auto rounded-xl border border-border"><table className="min-w-full text-xs" aria-label={'Version '+view.version}><thead className="sticky top-0 bg-card"><tr>{view.headers.map((h,i)=><th key={i} className="p-1 text-left whitespace-nowrap">{h}</th>)}</tr></thead><tbody>{view.rows.slice(0,200).map((r,i)=><tr key={i} className={'border-t border-border '+(view.excluded.includes(i)?'text-muted-foreground line-through':'')}>{view.headers.map((_,c)=><td key={c} className="p-1 whitespace-nowrap">{String(r[c]??'')}</td>)}</tr>)}</tbody></table></div>
   <button className={btn} type="button" onClick={()=>setView(null)}>Close version</button></div>}
 </div>;
}
