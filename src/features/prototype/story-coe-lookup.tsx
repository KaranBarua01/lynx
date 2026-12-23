import {useEffect,useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import {coeMasterPhone,type Sheet,type ContactListSummary,type SheetSummary} from '../operations/coe-cleaner-model';
import {applyLookup,methodFor,planLookup,type LookupPair,type LookupPlan,type MatchMethod} from '../operations/coe-lookup-model';
import {listSheets} from './story-coe-sheets';
import {getSavedSheet} from './story-coe-company-list';
import {getContactList,listContactLists} from './story-coe-contact-lists';

const btn='inline-flex items-center gap-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const MASTER_HEADERS=['Email','First Name','Last Name','Title','Company Name','Website','Contact Phone 1','Company Phone 1','LinkedIn URL','Contact State','Contact Country'];
const NEVER_WRITTEN=new Set(['Source']);
type MasterRow={email:string;first_name:string;last_name:string;job_title:string;company_name:string;company_domain_name:string;contact_phone:string;contact_e164:string;company_phone:string;company_e164:string;linkedin_url:string;state:string;country:string};

async function lookupMaster(clientId:number,emails:string[]):Promise<Sheet>{
 const rows:MasterRow[]=[];
 for(let i=0;i<emails.length;i+=5000){
  const r=await fetch('/api/coe-cleaner/contact-lists/lookup-master',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId,emails:emails.slice(i,i+5000)})});
  const d=await r.json().catch(()=>({})) as {ok?:boolean;error?:string;rows?:MasterRow[]};
  if(!r.ok||d.ok!==true)throw Error(d.error||'COE Master lookup unavailable (HTTP '+r.status+')');
  rows.push(...(d.rows||[]));
 }
 return {name:'COE Master',headers:MASTER_HEADERS,rows:rows.map(m=>[m.email,m.first_name,m.last_name,m.job_title,m.company_name,m.company_domain_name,coeMasterPhone(m.contact_phone,m.contact_e164),coeMasterPhone(m.company_phone,m.company_e164),m.linkedin_url,m.state,m.country])};
}
const guessKey=(headers:readonly string[],want:MatchMethod)=>{const i=headers.findIndex(h=>methodFor(h)===want);return i<0?0:i};

/** Lookup: fill cells in this list from COE Master (by email) or the client's own lists.
 * Preview first; applying is one undoable change and only touches the cells shown. */
export function LookupModal({sheet,clientId,listId,onApply,onClose}:{sheet:Sheet;clientId:number;listId?:number;onApply:(next:Sheet,message:string)=>void;onClose:()=>void}){
 const [kind,setKind]=useState<'master'|'contacts'|'companies'>('master'),[contactLists,setContactLists]=useState<ContactListSummary[]>([]),[companyLists,setCompanyLists]=useState<SheetSummary[]>([]),[pick,setPick]=useState('');
 const [source,setSource]=useState<Sheet|null>(null),[destKey,setDestKey]=useState(()=>guessKey(sheet.headers,'email')),[sourceKey,setSourceKey]=useState(0),[method,setMethod]=useState<MatchMethod>('email');
 const [pairs,setPairs]=useState<LookupPair[]>([]),[overwrite,setOverwrite]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{void listContactLists({clientId}).then(l=>setContactLists(l.filter(x=>x.listId!==listId))).catch(()=>{});void listSheets(false).then(s=>setCompanyLists(s.filter(x=>x.clientId===clientId))).catch(()=>{})},[clientId,listId]);
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)onClose()};window.addEventListener('keydown',k);return()=>window.removeEventListener('keydown',k)},[busy,onClose]);
 const useSource=(s:Sheet,want:MatchMethod)=>{
  setSource(s);setMethod(want);setSourceKey(guessKey(s.headers,want));setDestKey(guessKey(sheet.headers,want));
  const keyName=s.headers[guessKey(s.headers,want)];
  setPairs(s.headers.map((h,i)=>({from:i,to:h})).filter(p=>p.to!==keyName&&!NEVER_WRITTEN.has(p.to)&&(sheet.headers.includes(p.to)||kind==='master')));
 };
 const load=()=>{setBusy(true);setError('');setSource(null);
  void (async()=>{try{
   if(kind==='master'){const e=sheet.headers[destKey]&&methodFor(sheet.headers[destKey])==='email'?destKey:guessKey(sheet.headers,'email');
    const emails=[...new Set(sheet.rows.map(r=>String(r[e]??'').trim().toLowerCase()).filter(x=>x.includes('@')))];
    if(!emails.length)throw Error('This list has no emails to look up.');useSource(await lookupMaster(clientId,emails),'email')}
   else if(kind==='contacts'){const l=await getContactList(Number(pick));useSource({name:l.name,headers:l.headers,rows:l.rows},'email')}
   else{const s=await getSavedSheet(Number(pick));useSource({name:s.name,headers:s.headers,rows:s.companies},'website')}
  }catch(err){setError(err instanceof Error?err.message:'Lookup failed')}finally{setBusy(false)}})();
 };
 const plan:LookupPlan|null=useMemo(()=>source&&pairs.length?planLookup({dest:sheet,destKey,source,sourceKey,pairs,method,overwrite}):null,[source,pairs,sheet,destKey,sourceKey,method,overwrite]);
 const targets=[...sheet.headers.filter(h=>!NEVER_WRITTEN.has(h))];
 const st=plan?.stats;
 return createPortal(<div className="fixed inset-0 z-[1000] flex items-start justify-center overflow-auto bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Lookup" data-lookup>
  <div className="w-full max-w-4xl space-y-4 rounded-2xl border border-border bg-background p-5 shadow-2xl">
   <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Lookup</h2><p className="text-xs text-muted-foreground">Fill this list from COE Master (by email) or this client's own lists. Empty cells only, unless you choose to overwrite. Nothing changes until you apply.</p></div><button className={btn} type="button" aria-label="Close" disabled={busy} onClick={onClose}><X size={14}/></button></div>
   {error&&<p role="alert" className="ss-error">{error}</p>}
   <div className="flex flex-wrap items-end gap-2">
    <label className="grid gap-1 text-xs">Look up from<select className={field} aria-label="Look up from" value={kind} onChange={e=>{setKind(e.target.value as 'master');setPick('');setSource(null)}}><option value="master">COE Master (by email)</option><option value="contacts">Another contact list</option><option value="companies">A company list</option></select></label>
    {kind!=='master'&&<label className="grid gap-1 text-xs min-w-[240px]">List<select className={field} aria-label="Lookup list" value={pick} onChange={e=>{setPick(e.target.value);setSource(null)}}><option value="">Choose a list</option>{kind==='contacts'?contactLists.map(l=><option key={l.listId} value={l.listId}>{l.name} · {l.contactCount} contacts</option>):companyLists.map(s=><option key={s.sheetId} value={s.sheetId}>{s.name} · {s.companyCount} companies</option>)}</select></label>}
    <button className="ss-primary" type="button" disabled={busy||(kind!=='master'&&!pick)} onClick={load}>{busy?'Loading…':'Load source'}</button>
   </div>
   {source&&<div className="space-y-3" data-lookup-config>
    <div className="grid gap-2 sm:grid-cols-3">
     <label className="grid gap-1 text-xs">Match this list's column<select className={field} aria-label="Destination match column" value={destKey} onChange={e=>setDestKey(Number(e.target.value))}>{sheet.headers.map((h,i)=><option key={i} value={i}>{h||'Column '+(i+1)}</option>)}</select></label>
     <label className="grid gap-1 text-xs">with {source.name}'s column<select className={field} aria-label="Source match column" value={sourceKey} onChange={e=>{setSourceKey(Number(e.target.value));setMethod(methodFor(source.headers[Number(e.target.value)]||''))}}>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>
     <label className="grid gap-1 text-xs">Matching<select className={field} aria-label="Matching method" value={method} onChange={e=>setMethod(e.target.value as MatchMethod)}><option value="email">Email (case-insensitive)</option><option value="website">Website (normalized domain)</option><option value="text">Text (trimmed, case-insensitive)</option></select></label>
    </div>
    <div><p className="text-xs font-semibold">Bring back</p><div className="grid gap-1 sm:grid-cols-3">{source.headers.map((h,i)=>{if(i===sourceKey)return null;const p=pairs.find(x=>x.from===i);return <div key={i} className="flex items-center gap-2 text-xs"><input type="checkbox" aria-label={'Bring back '+h} checked={!!p} onChange={e=>setPairs(ps=>e.target.checked?[...ps,{from:i,to:sheet.headers.includes(h)&&!NEVER_WRITTEN.has(h)?h:h}]:ps.filter(x=>x.from!==i))}/><span className="w-28 truncate">{h}</span>{p&&<><span>→</span><select className={field+' py-1 text-xs'} aria-label={'Write '+h+' into'} value={p.to} onChange={e=>setPairs(ps=>ps.map(x=>x.from===i?{...x,to:e.target.value}:x))}>{[...new Set([...targets,h])].filter(t=>!NEVER_WRITTEN.has(t)).map(t=><option key={t} value={t}>{sheet.headers.includes(t)?t:t+' (new column)'}</option>)}</select></>}</div>})}</div></div>
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={overwrite} onChange={e=>setOverwrite(e.target.checked)}/>Overwrite cells that already have a value</label>
    {st&&<div className="grid gap-2 text-xs sm:grid-cols-7" data-lookup-stats>{([['Rows',st.total],['Matched',st.matched],['Unmatched',st.unmatched],['Conflicting matches',st.multiple],['No key',st.noKey],['Cells to fill',st.cellsToUpdate],['Values kept',st.protectedCells]] as const).map(([k,v])=><div key={k} className={'rounded-xl border p-2 '+(k==='Cells to fill'?'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40':'border-border')}><div className="text-muted-foreground">{k}</div><strong className="text-base">{v}</strong></div>)}</div>}
    {plan&&(plan.conflictRows.length>0||plan.unmatchedRows.length>0)&&<p className="text-[11px] text-muted-foreground">{plan.conflictRows.length?'Conflicting matches are left as they are (the source disagrees), rows '+plan.conflictRows.slice(0,15).map(i=>i+1).join(', ')+(plan.conflictRows.length>15?'…':'')+'. ':''}{plan.unmatchedRows.length?'Not found: rows '+plan.unmatchedRows.slice(0,15).map(i=>i+1).join(', ')+(plan.unmatchedRows.length>15?'…':'')+'.':''}</p>}
    <div className="flex justify-end gap-2"><button className={btn} type="button" onClick={onClose}>Cancel</button><button className="ss-primary" type="button" disabled={!plan||!plan.changes.length} onClick={()=>{if(!plan)return;onApply(applyLookup(sheet,plan),'Lookup from '+source.name+': '+plan.stats.cellsToUpdate+' cell(s) filled in '+plan.stats.matched+' matched row(s). Ctrl+Z undoes it.');onClose()}}>Fill {plan?.stats.cellsToUpdate??0} cell(s)</button></div>
   </div>}
  </div>
 </div>,document.querySelector('.og-shell')||document.body);
}
