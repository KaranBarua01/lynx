import {useMemo,useRef,useState,type ReactNode} from 'react';
import {Download,Redo2,Undo2} from 'lucide-react';
import {qualityFlags,flaggedRows,laterDuplicates,findReplace,cleanText,sortSheet,appendSheet,readSheet,sheetToXlsx,displayColumns,acceptedCleanerFile,SOURCE_LABEL,ACCEPTED_CLEANER_FILES,type SheetState} from '../operations/coe-cleaner-model';
import {pasteBlock,clearRect,fillDownRect,fillRightRect,rectStats,insertRows,duplicateRows,filteredRows,colLetter,type Rect,type ColumnFilter} from '../operations/coe-grid-model';
import {CoeGrid,type GridAction} from './story-coe-grid';
import {LookupModal} from './story-coe-lookup';

const btn='inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold disabled:opacity-40';
const ghost='inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const menu='absolute left-0 top-9 z-40 grid min-w-56 rounded-xl border border-border bg-card p-1 shadow-lg';
const item=ghost+' justify-start';
const PROTECTED=new Set(['Source']);

/** The combined contact sheet as a spreadsheet: ours and Seamless rows together, edited before
 * the Cleaner runs. Every change goes through onChange so the caller can save it. */
export function CoeSheetEditor({state,onChange,fileLabel,status,credits,lookup}:{state:SheetState;onChange:(s:SheetState)=>void;fileLabel:string;status?:ReactNode;credits?:number|null;lookup?:{clientId:number;listId?:number}}){
 const {sheet,excluded}=state;
 const [past,setPast]=useState<SheetState[]>([]),[future,setFuture]=useState<SheetState[]>([]);
 const [order,setOrder]=useState<number[]>(()=>displayColumns(sheet.headers)),[hidden,setHidden]=useState<Set<number>>(new Set()),[widths,setWidths]=useState<Record<number,number>>({});
 const [query,setQuery]=useState(''),[filters,setFilters]=useState<ColumnFilter[]>([]),[onlyFlagged,setOnlyFlagged]=useState(false);
 const [sort,setSort]=useState<{col:number;dir:1|-1}|null>(null),[selection,setSelection]=useState<Rect|null>(null);
 const [panel,setPanel]=useState<''|'find'|'dupes'|'rows'|'cols'|'tools'|'filters'>(''),[find,setFind]=useState(''),[replace,setReplace]=useState(''),[findCol,setFindCol]=useState('-1'),[dupCols,setDupCols]=useState<number[]>([]);
 const [note,setNote]=useState(''),[lookupOpen,setLookupOpen]=useState(false);
 const fileRef=useRef<HTMLInputElement>(null),findRef=useRef<HTMLInputElement>(null);
 if(order.length!==sheet.headers.length)setOrder(displayColumns(sheet.headers));
 const flags=useMemo(()=>qualityFlags(sheet,excluded),[sheet,excluded]);
 const flagged=useMemo(()=>flaggedRows(flags),[flags]);
 const protectedCols=useMemo(()=>new Set(sheet.headers.map((h,i)=>PROTECTED.has(h)?i:-1).filter(i=>i>=0)),[sheet.headers]);
 const cols=useMemo(()=>order.filter(c=>!hidden.has(c)),[order,hidden]);
 const rows=useMemo(()=>filteredRows(sheet,filters,query,SOURCE_LABEL).filter(i=>!onlyFlagged||flagged.has(i)),[sheet,filters,query,onlyFlagged,flagged]);
 const headerName=(i:number)=>sheet.headers[i]||'Column '+(i+1);
 const apply=(next:SheetState,message=''):void=>{setPast(p=>[...p.slice(-49),state]);setFuture([]);onChange(next);setNote(message)};
 const undo=()=>{const last=past.at(-1);if(!last)return;setFuture(f=>[state,...f]);setPast(p=>p.slice(0,-1));onChange(last);setNote('Undone.')};
 const redo=()=>{const next=future[0];if(!next)return;setPast(p=>[...p,state]);setFuture(f=>f.slice(1));onChange(next);setNote('Redone.')};
 const selRows=()=>selection?rows.slice(selection.r0,selection.r1+1):[];
 const selCols=()=>selection?cols.slice(selection.c0,selection.c1+1):[];
 const editable=(c:number)=>!protectedCols.has(c);
 /** System-set columns (Source) keep their values whatever a bulk edit tried to write. */
 const guard=(next:SheetState['sheet'])=>protectedCols.size?{...next,rows:next.rows.map((r,i)=>sheet.rows[i]?r.map((v,c)=>protectedCols.has(c)?sheet.rows[i][c]:v):r)}:next;
 const onAction=(a:GridAction,label:string)=>{
  if(a.kind==='edit'){if(!editable(a.col))return;const r=sheet.rows.slice();r[a.row]=r[a.row].slice();r[a.row][a.col]=a.value;apply({sheet:{...sheet,rows:r},excluded},label+'.');return}
  if(a.kind==='toggleKeep'){const n=new Set(excluded);for(const r of a.rows){if(a.keep)n.delete(r);else n.add(r)}apply({sheet,excluded:n});return}
  if(a.kind==='paste'){const r=pasteBlock(sheet,rows,cols,a.at,a.block);apply({sheet:guard(r.sheet),excluded},'Pasted '+r.written+' cell(s)'+(r.added?', '+r.added+' new row(s)':'')+'. Ctrl+Z undoes the whole paste.');return}
  if(a.kind==='clear'){apply({sheet:guard(clearRect(sheet,rows,cols,a.rect)),excluded},label+'.');return}
  if(a.kind==='fillDown'){apply({sheet:guard(fillDownRect(sheet,rows,cols,a.rect)),excluded},'Filled down.');return}
  if(a.kind==='fillRight'){apply({sheet:guard(fillRightRect(sheet,rows,cols,a.rect)),excluded},'Filled right.');return}
 };
 const sortBy=(col:number)=>{const dir:1|-1=sort?.col===col&&sort.dir===1?-1:1;setSort({col,dir});apply(sortSheet(state,col,dir),'Sorted by '+headerName(col)+(dir===1?' (A→Z)':' (Z→A)')+'. Whole rows move together.')};
 const importFile=async(f:File|undefined)=>{if(!f)return;const bad=acceptedCleanerFile(f.name,f.size);if(bad){setNote(bad);return}
  try{const r=appendSheet(sheet,readSheet(await f.arrayBuffer(),f.name));apply({sheet:r.sheet,excluded},r.count+' row(s) added from '+f.name+(r.unmatched.length?'. Columns not in this sheet were left out: '+r.unmatched.slice(0,5).join(', ')+(r.unmatched.length>5?'…':''):'.'))}
  catch(e){setNote(e instanceof Error?e.message:'Could not read the file.')}finally{if(fileRef.current)fileRef.current.value=''}};
 const exportFile=()=>{const blob=new Blob([sheetToXlsx(sheet,excluded)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=fileLabel.replace(/\.[^.]+$/,'')+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
 const stats=useMemo(()=>{
  const email=sheet.headers.findIndex(h=>/^email\s*1$|^email$/i.test(h)),company=sheet.headers.findIndex(h=>/^company( name)?$/i.test(h)),site=sheet.headers.findIndex(h=>/^website$/i.test(h));
  const kept=sheet.rows.map((_,i)=>i).filter(i=>!excluded.has(i));
  const uniq=(c:number)=>c<0?null:new Set(kept.map(i=>String(sheet.rows[i][c]??'').trim().toLowerCase()).filter(Boolean)).size;
  return {companies:uniq(site>=0?site:company),contacts:uniq(email),kept:kept.length};
 },[sheet,excluded]);
 const sel=selection&&rows.length?rectStats(sheet,rows,cols,selection):null;
 const toggle=(p:typeof panel)=>setPanel(panel===p?'':p);
 const addFilter=()=>setFilters(f=>[...f,{col:cols[selection?.c0??0]??0,kind:'contains',value:''}]);
 const src=sheet.headers.indexOf('Source');
 return <div className="space-y-3" data-sheet-editor>
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">{fileLabel}</h3><p className="text-xs text-muted-foreground">{stats.kept} of {sheet.rows.length} rows kept · {flagged.size} flagged{status?<> · {status}</>:null}</p></div></div>
  {lookupOpen&&lookup&&<LookupModal sheet={sheet} clientId={lookup.clientId} listId={lookup.listId} onClose={()=>setLookupOpen(false)} onApply={(next,message)=>apply({sheet:guard(next),excluded},message)}/>}
  <div className="relative flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card p-1" role="toolbar" aria-label="Sheet tools">
   <button className={ghost} type="button" onClick={undo} disabled={!past.length} title="Ctrl+Z"><Undo2 size={13}/>Undo</button>
   <button className={ghost} type="button" onClick={redo} disabled={!future.length} title="Ctrl+Y"><Redo2 size={13}/>Redo</button>
   <div className="relative"><button className={ghost} type="button" aria-haspopup="menu" aria-expanded={panel==='rows'} onClick={()=>toggle('rows')}>Rows ▾</button>
    {panel==='rows'&&<div role="menu" aria-label="Row actions" className={menu}>
     <button role="menuitem" className={item} type="button" onClick={()=>{setPanel('');const at=selection?rows[selection.r0]??sheet.rows.length:sheet.rows.length;apply(insertRows(state,at,1),'Row inserted above.')}}>Insert row above</button>
     <button role="menuitem" className={item} type="button" onClick={()=>{setPanel('');const at=selection&&rows[selection.r1]!=null?rows[selection.r1]+1:sheet.rows.length;apply(insertRows(state,at,1),'Row inserted below.')}}>Insert row below</button>
     <button role="menuitem" className={item} type="button" onClick={()=>{setPanel('');apply(insertRows(state,sheet.rows.length,10),'10 rows added at the bottom.')}}>Add 10 rows at the bottom</button>
     <button role="menuitem" className={item} type="button" disabled={!selRows().length} onClick={()=>{setPanel('');apply(duplicateRows(state,selRows()),selRows().length+' row(s) duplicated.')}}>Duplicate selected rows</button>
     <button role="menuitem" className={item} type="button" disabled={!selRows().length} onClick={()=>{setPanel('');const n=new Set(excluded);selRows().forEach(r=>n.add(r));apply({sheet,excluded:n},selRows().length+' row(s) excluded from cleaning.')}}>Exclude selected rows</button>
     <button role="menuitem" className={item} type="button" disabled={!selRows().some(r=>excluded.has(r))} onClick={()=>{setPanel('');const n=new Set(excluded);selRows().forEach(r=>n.delete(r));apply({sheet,excluded:n},'Selected rows restored.')}}>Restore selected rows</button>
     <button role="menuitem" className={item} type="button" disabled={!selRows().length} onClick={()=>{setPanel('');const gone=new Set(selRows());const keep=sheet.rows.map((_,i)=>i).filter(i=>!gone.has(i));const map=new Map(keep.map((d,i)=>[d,i]));apply({sheet:{...sheet,rows:keep.map(i=>sheet.rows[i])},excluded:new Set([...excluded].filter(i=>map.has(i)).map(i=>map.get(i)!))},gone.size+' row(s) deleted from this sheet. Nothing in COE Master changes.')}}>Delete selected rows</button>
    </div>}</div>
   <div className="relative"><button className={ghost} type="button" aria-haspopup="menu" aria-expanded={panel==='cols'} onClick={()=>toggle('cols')}>Columns ▾</button>
    {panel==='cols'&&<div role="menu" aria-label="Column actions" className={menu}>
     <button role="menuitem" className={item} type="button" disabled={!selCols().length||selCols().length>=cols.length} onClick={()=>{setPanel('');setHidden(h=>new Set([...h,...selCols()]))}}>Hide selected columns</button>
     <button role="menuitem" className={item} type="button" disabled={!hidden.size} onClick={()=>{setPanel('');setHidden(new Set())}}>Show all columns ({hidden.size} hidden)</button>
     <button role="menuitem" className={item} type="button" onClick={()=>{setPanel('');setOrder(displayColumns(sheet.headers));setHidden(new Set());setWidths({})}}>Reset column arrangement</button>
     <p className="px-2.5 py-1 text-[11px] text-muted-foreground">Drag a column header to move it. Drag its right edge to resize; double-click the edge to fit.</p>
    </div>}</div>
   <button className={ghost} type="button" aria-expanded={panel==='find'} onClick={()=>{toggle('find');setTimeout(()=>findRef.current?.focus(),0)}} title="Ctrl+F, Ctrl+H">Find &amp; replace</button>
   <button className={ghost} type="button" aria-expanded={panel==='dupes'} onClick={()=>toggle('dupes')}>Remove duplicates</button>
   {lookup&&<button className={ghost} type="button" data-lookup-open onClick={()=>{setPanel('');setLookupOpen(true)}}>Lookup…</button>}
   <div className="relative"><button className={ghost} type="button" aria-haspopup="menu" aria-expanded={panel==='tools'} onClick={()=>toggle('tools')}>More ▾</button>
    {panel==='tools'&&<div role="menu" aria-label="More sheet tools" className={menu}>
     <button role="menuitem" className={item} type="button" onClick={()=>{const r=cleanText(sheet);setPanel('');if(r.count)apply({sheet:guard(r.sheet),excluded},r.count+' cell(s) tidied.');else setNote('Text is already tidy.')}}>Aa Clean text (trim spaces)</button>
     <button role="menuitem" className={item} type="button" onClick={()=>{setPanel('');fileRef.current?.click()}}>⇪ Import XLSX or CSV (add rows)</button>
     <button role="menuitem" className={item} type="button" onClick={()=>{setPanel('');exportFile()}}><Download size={13}/>Export XLSX</button>
    </div>}</div>
   <span className="ml-auto flex flex-wrap items-center gap-1">
    <label className="sr-only" htmlFor="sheet-search">Search all columns</label><input id="sheet-search" className={field+' w-44 py-1.5'} placeholder="Search…" value={query} onChange={e=>setQuery(e.target.value)}/>
    <button className={ghost} type="button" aria-expanded={panel==='filters'} onClick={()=>toggle('filters')}>Filters{filters.length?' ('+filters.length+')':''}</button>
    {src>=0&&[['Ours','COE Master'],['Seamless','Seamless API']].map(([l,v])=>{const on=filters.some(f=>f.col===src&&f.kind==='contains'&&f.value===v);return <button key={l} type="button" aria-pressed={on} className={ghost+(on?' bg-muted text-foreground':'')} onClick={()=>setFilters(f=>on?f.filter(x=>!(x.col===src&&x.value===v)):[...f.filter(x=>x.col!==src),{col:src,kind:'contains',value:v}])}>{l}</button>})}
    <label className="flex items-center gap-1 px-1 text-xs"><input type="checkbox" checked={onlyFlagged} onChange={e=>setOnlyFlagged(e.target.checked)}/>Flagged</label>
    {(filters.length||query||onlyFlagged)?<button className={ghost} type="button" onClick={()=>{setFilters([]);setQuery('');setOnlyFlagged(false)}}>Clear filters</button>:null}
   </span>
  </div>
  <input ref={fileRef} type="file" accept={ACCEPTED_CLEANER_FILES} className="hidden" aria-label="Import rows from XLSX or CSV" onChange={e=>void importFile(e.target.files?.[0])}/>
  {panel==='filters'&&<div className="grid gap-2 rounded-xl border border-border p-2" aria-label="Column filters">
   {filters.map((f,i)=><div key={i} className="flex flex-wrap items-end gap-2">
    <label className="grid gap-1 text-xs">Column<select className={field} value={f.col} onChange={e=>setFilters(l=>l.map((x,j)=>j===i?{...x,col:Number(e.target.value)}:x))}>{order.map(c=><option key={c} value={c}>{headerName(c)}</option>)}</select></label>
    <label className="grid gap-1 text-xs">Rule<select className={field} value={f.kind} onChange={e=>setFilters(l=>l.map((x,j)=>j===i?{...x,kind:e.target.value as ColumnFilter['kind']}:x))}><option value="contains">contains</option><option value="blank">is blank</option><option value="notblank">is not blank</option><option value="duplicate">is a duplicate</option></select></label>
    {f.kind==='contains'&&<label className="grid gap-1 text-xs">Text<input className={field} value={f.value||''} onChange={e=>setFilters(l=>l.map((x,j)=>j===i?{...x,value:e.target.value}:x))}/></label>}
    <button className={btn} type="button" onClick={()=>setFilters(l=>l.filter((_,j)=>j!==i))}>Remove</button>
   </div>)}
   <div className="flex gap-2"><button className={btn} type="button" onClick={addFilter}>＋ Add filter</button><span className="self-center text-[11px] text-muted-foreground">All filters apply together. Filtering never removes rows from the list.</span></div>
  </div>}
  {panel==='find'&&<div className="flex flex-wrap items-end gap-2 rounded-xl border border-border p-2">
   <label className="grid gap-1 text-xs">Find<input ref={findRef} className={field+' w-40'} value={find} onChange={e=>{setFind(e.target.value);setQuery(e.target.value)}}/></label>
   <label className="grid gap-1 text-xs">Replace with<input className={field+' w-40'} value={replace} onChange={e=>setReplace(e.target.value)}/></label>
   <label className="grid gap-1 text-xs">In<select className={field} value={findCol} onChange={e=>setFindCol(e.target.value)}><option value="-1">All editable columns</option>{order.filter(editable).map(c=><option key={c} value={c}>{headerName(c)}</option>)}</select></label>
   <button className={btn} type="button" disabled={!find} onClick={()=>{const r=findReplace(sheet,find,replace,Number(findCol));if(r.count)apply({sheet:guard(r.sheet),excluded},r.count+' match(es) replaced.');else setNote('No matches.')}}>Replace all</button>
   <button className={btn} type="button" onClick={()=>{setPanel('');setQuery('')}}>Close</button>
  </div>}
  {panel==='dupes'&&<div className="flex flex-wrap items-end gap-2 rounded-xl border border-border p-2">
   <button className={btn} type="button" disabled={!flags.duplicateEmail.length} onClick={()=>apply({sheet,excluded:new Set([...excluded,...flags.duplicateEmail])},flags.duplicateEmail.length+' duplicate email row(s) excluded.')}>Exclude duplicate emails ({flags.duplicateEmail.length})</button>
   <label className="grid gap-1 text-xs">Or duplicates on these columns<select multiple className={field+' h-20'} value={dupCols.map(String)} onChange={e=>setDupCols([...e.target.selectedOptions].map(o=>Number(o.value)))}>{order.map(c=><option key={c} value={c}>{headerName(c)}</option>)}</select></label>
   <button className={btn} type="button" disabled={!dupCols.length} onClick={()=>{const later=laterDuplicates(sheet,dupCols,excluded);if(later.length)apply({sheet,excluded:new Set([...excluded,...later])},later.length+' later duplicate row(s) excluded.');else setNote('No duplicates on those columns.')}}>Exclude later duplicates</button>
  </div>}
  {note&&<p role="status" className="text-xs">{note}</p>}
  <CoeGrid sheet={sheet} excluded={excluded} rows={rows} order={cols} widths={widths} protectedCols={protectedCols} flagged={flagged}
   onAction={onAction} onOrder={o=>setOrder([...o,...order.filter(c=>hidden.has(c))])} onWidth={(c,w)=>setWidths(x=>({...x,[c]:w}))}
   onUndo={undo} onRedo={redo} onFind={()=>{setPanel('find');setTimeout(()=>findRef.current?.focus(),0)}} onSelection={setSelection} onSort={sortBy} sort={sort}/>
  <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground" role="status" aria-label="Sheet status">
   <span>Rows <b className="text-foreground">{sheet.rows.length}</b></span><span>Visible <b className="text-foreground">{rows.length}</b></span><span>Kept <b className="text-foreground">{stats.kept}</b></span>
   {stats.companies!=null&&<span>Companies <b className="text-foreground">{stats.companies}</b></span>}{stats.contacts!=null&&<span>Unique emails <b className="text-foreground">{stats.contacts}</b></span>}
   <span>Duplicate emails <b className="text-foreground">{flags.duplicateEmail.length}</b></span><span>Flagged <b className="text-foreground">{flagged.size}</b></span>
   {credits!=null&&<span>Seamless credits <b className="text-foreground">{credits}</b></span>}
   {sel&&<span className="ml-auto">Selection {colLetter(selection!.c0)}{selection!.r0+1}:{colLetter(selection!.c1)}{selection!.r1+1} · {sel.cells} cell(s) · {sel.filled} filled{sel.numbers?' · sum '+sel.sum.toLocaleString():''}</span>}
  </div>
 </div>;
}
