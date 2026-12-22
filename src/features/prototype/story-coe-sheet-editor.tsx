import {useMemo,useRef,useState,type ReactNode} from 'react';
import {Download,Redo2,Undo2} from 'lucide-react';
import {qualityFlags,flaggedRows,laterDuplicates,findReplace,cleanText,setCell,sortSheet,fillDown,filterRows,addRow,deleteRows,appendSheet,pastedSheet,readSheet,sheetToXlsx,displayColumns,acceptedCleanerFile,SOURCE_LABEL,ACCEPTED_CLEANER_FILES,type SheetState} from '../operations/coe-cleaner-model';

const btn='inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold disabled:opacity-40';
const ghost='inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const PAGE=50;

/** The combined contact sheet as a small spreadsheet: ours and Seamless rows together,
 * edited before the Cleaner runs. Every change goes through onChange so the caller can save it. */
export function CoeSheetEditor({state,onChange,fileLabel,status}:{state:SheetState;onChange:(s:SheetState)=>void;fileLabel:string;status?:ReactNode}){
 const {sheet,excluded}=state;
 const [past,setPast]=useState<SheetState[]>([]),[future,setFuture]=useState<SheetState[]>([]);
 const [page,setPage]=useState(0),[selected,setSelected]=useState<[number,number]|null>(null),[cellValue,setCellValue]=useState('');
 const [query,setQuery]=useState(''),[queryCol,setQueryCol]=useState('-1'),[onlyFlagged,setOnlyFlagged]=useState(false);
 const [sort,setSort]=useState<{col:number;dir:1|-1}|null>(null);
 const [panel,setPanel]=useState<''|'find'|'dupes'|'paste'|'more'>(''),[find,setFind]=useState(''),[replace,setReplace]=useState(''),[findCol,setFindCol]=useState('-1'),[dupCols,setDupCols]=useState<number[]>([]),[paste,setPaste]=useState('');
 const [note,setNote]=useState('');
 const fileRef=useRef<HTMLInputElement>(null);
 const flags=useMemo(()=>qualityFlags(sheet,excluded),[sheet,excluded]);
 const flagged=useMemo(()=>flaggedRows(flags),[flags]);
 const cols=displayColumns(sheet.headers),src=sheet.headers.indexOf('Source');
 const visible=useMemo(()=>{const f=new Set(filterRows(sheet,query,Number(queryCol)));return sheet.rows.map((_,i)=>i).filter(i=>f.has(i)&&(!onlyFlagged||flagged.has(i)))},[sheet,query,queryCol,onlyFlagged,flagged]);
 const shown=visible.slice(page*PAGE,(page+1)*PAGE);
 const pages=Math.max(1,Math.ceil(visible.length/PAGE));
 const apply=(next:SheetState,message=''):void=>{setPast(p=>[...p.slice(-29),state]);setFuture([]);onChange(next);if(message)setNote(message)};
 const undo=()=>{const last=past.at(-1);if(!last)return;setFuture(f=>[state,...f]);setPast(p=>p.slice(0,-1));onChange(last)};
 const redo=()=>{const next=future[0];if(!next)return;setPast(p=>[...p,state]);setFuture(f=>f.slice(1));onChange(next)};
 const toggle=(r:number)=>{const n=new Set(excluded);if(n.has(r))n.delete(r);else n.add(r);apply({sheet,excluded:n})};
 const sortBy=(col:number)=>{const dir:1|-1=sort?.col===col&&sort.dir===1?-1:1;setSort({col,dir});apply(sortSheet(state,col,dir),'Sorted by '+(sheet.headers[col]||'column '+(col+1))+(dir===1?' (A→Z)':' (Z→A)')+'.')};
 const importFile=async(f:File|undefined)=>{if(!f)return;const bad=acceptedCleanerFile(f.name,f.size);if(bad){setNote(bad);return}
  try{const r=appendSheet(sheet,readSheet(await f.arrayBuffer(),f.name));apply({sheet:r.sheet,excluded},r.count+' row(s) added from '+f.name+(r.unmatched.length?'. Columns not in this sheet were left out: '+r.unmatched.slice(0,5).join(', ')+(r.unmatched.length>5?'…':''):'.'))}
  catch(e){setNote(e instanceof Error?e.message:'Could not read the file.')}finally{if(fileRef.current)fileRef.current.value=''}};
 const exportFile=()=>{const blob=new Blob([sheetToXlsx(sheet,excluded)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=fileLabel.replace(/\.[^.]+$/,'')+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
 const headerName=(i:number)=>sheet.headers[i]||'Column '+(i+1);
 const flagBoxes=([['Missing company',flags.missingCompany],['Missing website',flags.missingDomain],['Missing email',flags.missingEmail],['Invalid email',flags.invalidEmail],['Duplicate email',flags.duplicateEmail],...(flags.doNotCall.length?[['Do-Not-Call phone',flags.doNotCall] as const]:[])] as const);
 return <div className="space-y-3" data-sheet-editor>
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">{fileLabel}</h3><p className="text-xs text-muted-foreground">{sheet.rows.length-excluded.size} of {sheet.rows.length} rows kept · {flagged.size} flagged{status?<> · {status}</>:null}</p></div></div>
  <div className="grid gap-2 sm:grid-cols-6 text-xs">{flagBoxes.map(([k,v])=><div key={k} className="rounded-xl border border-border p-2"><div className="text-muted-foreground">{k}</div><strong>{v.length}</strong></div>)}</div>
  <div className="relative flex flex-wrap items-center gap-1 rounded-xl border border-border bg-card p-1" role="toolbar" aria-label="Sheet tools">
   <button className={ghost} type="button" onClick={undo} disabled={!past.length}><Undo2 size={13}/>Undo</button>
   <button className={ghost} type="button" onClick={redo} disabled={!future.length}><Redo2 size={13}/>Redo</button>
   <button className={ghost} type="button" aria-expanded={panel==='find'} onClick={()=>setPanel(panel==='find'?'':'find')}>Find &amp; replace</button>
   <button className={ghost} type="button" aria-expanded={panel==='dupes'} onClick={()=>setPanel(panel==='dupes'?'':'dupes')}>Remove duplicates</button>
   <button className={ghost} type="button" aria-expanded={panel==='paste'} onClick={()=>setPanel(panel==='paste'?'':'paste')}>Paste rows</button>
   <button className={ghost} type="button" aria-haspopup="menu" aria-expanded={panel==='more'} onClick={()=>setPanel(panel==='more'?'':'more')}>More ▾</button>
   <span className="ml-auto flex flex-wrap items-center gap-1">
    <label className="sr-only" htmlFor="sheet-filter">Filter rows</label><input id="sheet-filter" className={field+' py-1.5 w-44'} placeholder="Filter rows…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>
    <label className="sr-only" htmlFor="sheet-filter-col">Filter in column</label><select id="sheet-filter-col" className={field+' py-1.5'} value={queryCol} onChange={e=>{setQueryCol(e.target.value);setPage(0)}}><option value="-1">All columns</option>{sheet.headers.map((_,i)=><option key={i} value={i}>{headerName(i)}</option>)}</select>
    <label className="text-xs flex items-center gap-1 px-1"><input type="checkbox" checked={onlyFlagged} onChange={e=>{setOnlyFlagged(e.target.checked);setPage(0)}}/>Flagged only</label>
   </span>
   {panel==='more'&&<div role="menu" aria-label="More sheet tools" className="absolute right-1 top-11 z-20 grid min-w-56 rounded-xl border border-border bg-card p-1 shadow-lg">
    <button role="menuitem" className={ghost+' justify-start'} type="button" disabled={!selected} onClick={()=>{if(!selected)return;const r=fillDown(sheet,selected[1]);setPanel('');if(r.count)apply({sheet:r.sheet,excluded},r.count+' empty cell(s) in '+headerName(selected[1])+' filled from the row above.');else setNote('Nothing to fill in '+headerName(selected[1])+'.')}}>↓ Fill down {selected?'('+headerName(selected[1])+')':'(select a cell first)'}</button>
    <button role="menuitem" className={ghost+' justify-start'} type="button" onClick={()=>{const r=cleanText(sheet);setPanel('');if(r.count)apply({sheet:r.sheet,excluded},r.count+' cell(s) tidied.');else setNote('Text is already tidy.')}}>Aa Clean text (trim spaces)</button>
    <button role="menuitem" className={ghost+' justify-start'} type="button" onClick={()=>{setPanel('');apply(addRow(state),'Row added at the bottom.');setPage(Math.floor(sheet.rows.length/PAGE))}}>＋ Add row</button>
    <button role="menuitem" className={ghost+' justify-start'} type="button" disabled={!excluded.size} onClick={()=>{setPanel('');apply(deleteRows(state,excluded),excluded.size+' unticked row(s) deleted.')}}>− Delete unticked rows ({excluded.size})</button>
    <button role="menuitem" className={ghost+' justify-start'} type="button" onClick={()=>{setPanel('');fileRef.current?.click()}}>⇪ Import XLSX or CSV (add rows)</button>
    <button role="menuitem" className={ghost+' justify-start'} type="button" onClick={()=>{setPanel('');exportFile()}}><Download size={13}/>Export XLSX</button>
   </div>}
  </div>
  <input ref={fileRef} type="file" accept={ACCEPTED_CLEANER_FILES} className="hidden" aria-label="Import rows from XLSX or CSV" onChange={e=>void importFile(e.target.files?.[0])}/>
  {panel==='find'&&<div className="flex flex-wrap items-end gap-2 rounded-xl border border-border p-2">
   <label className="grid gap-1 text-xs">Find<input className={field+' w-40'} value={find} onChange={e=>setFind(e.target.value)}/></label>
   <label className="grid gap-1 text-xs">Replace with<input className={field+' w-40'} value={replace} onChange={e=>setReplace(e.target.value)}/></label>
   <label className="grid gap-1 text-xs">In<select className={field} value={findCol} onChange={e=>setFindCol(e.target.value)}><option value="-1">All columns</option>{sheet.headers.map((_,i)=><option key={i} value={i}>{headerName(i)}</option>)}</select></label>
   <button className={btn} type="button" disabled={!find} onClick={()=>{const r=findReplace(sheet,find,replace,Number(findCol));if(r.count)apply({sheet:r.sheet,excluded},r.count+' match(es) replaced.');else setNote('No matches.')}}>Replace all</button>
  </div>}
  {panel==='dupes'&&<div className="flex flex-wrap items-end gap-2 rounded-xl border border-border p-2">
   <button className={btn} type="button" disabled={!flags.duplicateEmail.length} onClick={()=>apply({sheet,excluded:new Set([...excluded,...flags.duplicateEmail])},flags.duplicateEmail.length+' duplicate email row(s) unticked.')}>Untick duplicate emails ({flags.duplicateEmail.length})</button>
   <label className="grid gap-1 text-xs">Or duplicates on these columns<select multiple className={field+' h-20'} value={dupCols.map(String)} onChange={e=>setDupCols([...e.target.selectedOptions].map(o=>Number(o.value)))}>{sheet.headers.map((_,i)=><option key={i} value={i}>{headerName(i)}</option>)}</select></label>
   <button className={btn} type="button" disabled={!dupCols.length} onClick={()=>{const later=laterDuplicates(sheet,dupCols,excluded);if(later.length)apply({sheet,excluded:new Set([...excluded,...later])},later.length+' later duplicate row(s) unticked.');else setNote('No duplicates on those columns.')}}>Untick later duplicates</button>
  </div>}
  {panel==='paste'&&<div className="grid gap-2 rounded-xl border border-border p-2">
   <label className="grid gap-1 text-xs">Paste rows from Excel or Google Sheets (a header row is matched by column name)<textarea className={field} rows={3} value={paste} onChange={e=>setPaste(e.target.value)}/></label>
   <div className="flex gap-2"><button className={btn} type="button" disabled={!paste.trim()} onClick={()=>{const r=appendSheet(sheet,pastedSheet(sheet,paste));setPaste('');setPanel('');apply({sheet:r.sheet,excluded},r.count+' row(s) pasted.')}}>Add rows</button><button className={btn} type="button" onClick={()=>setPanel('')}>Cancel</button></div>
  </div>}
  {note&&<p role="status" className="text-xs">{note}</p>}
  <div className="flex flex-wrap items-end gap-2">
   {selected&&selected[0]<sheet.rows.length?<><span className="text-xs">Row {selected[0]+1} · {headerName(selected[1])}</span><label className="sr-only" htmlFor="cell-value">Cell value</label><input id="cell-value" className={field+' flex-1 min-w-40'} value={cellValue} onChange={e=>setCellValue(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')apply({sheet:setCell(sheet,selected[0],selected[1],cellValue),excluded})}}/><button className={btn} type="button" onClick={()=>apply({sheet:setCell(sheet,selected[0],selected[1],cellValue),excluded})}>Apply</button></>:<span className="text-xs text-muted-foreground">Click a cell to edit it. Untick a row to leave it out of cleaning.</span>}
  </div>
  <div className="overflow-auto max-h-[480px] rounded-xl border border-border"><table className="min-w-full text-left text-xs"><caption className="sr-only">Combined contact sheet</caption>
   <thead className="sticky top-0 bg-card z-10"><tr><th scope="col" className="p-2 border-b border-border">Keep</th><th scope="col" className="p-2 border-b border-border">#</th>{cols.map(i=>{const on=sort?.col===i;return <th key={i} scope="col" aria-sort={on?(sort!.dir===1?'ascending':'descending'):'none'} className="border-b border-border whitespace-nowrap p-0"><button type="button" className="flex w-full items-center gap-1 p-2 text-left font-semibold" aria-label={'Sort by '+headerName(i)+(on?(sort!.dir===1?', sorted A to Z':', sorted Z to A'):'')} onClick={()=>sortBy(i)}>{headerName(i)}<span aria-hidden="true" className="text-muted-foreground">{on?(sort!.dir===1?'↑':'↓'):'↕'}</span></button></th>})}</tr></thead>
   <tbody>{shown.map(r=><tr key={r} className={'border-b border-border'+(excluded.has(r)?' opacity-40 line-through':flagged.has(r)?' bg-amber-50 dark:bg-amber-950/30':'')}>
    <td className="p-2"><input type="checkbox" aria-label={'Keep row '+(r+1)} checked={!excluded.has(r)} onChange={()=>toggle(r)}/></td><td className="p-2 text-muted-foreground">{r+1}</td>
    {cols.map(c=><td key={c} className={'p-2 whitespace-nowrap max-w-[220px] overflow-hidden text-ellipsis cursor-cell'+(selected?.[0]===r&&selected?.[1]===c?' outline outline-2 outline-indigo-500':'')} onClick={()=>{setSelected([r,c]);setCellValue(String(sheet.rows[r][c]??''))}}>{c===src?<span className={'rounded-full px-2 py-0.5 font-semibold '+(String(sheet.rows[r][c])==='Seamless API'?'bg-amber-100 text-amber-900':'bg-emerald-100 text-emerald-900')}>{SOURCE_LABEL[String(sheet.rows[r][c]??'')]??String(sheet.rows[r][c]??'')}</span>:String(sheet.rows[r][c]??'')}</td>)}
   </tr>)}</tbody></table>{!shown.length&&<p className="p-3 text-xs text-muted-foreground">{sheet.rows.length?'No rows match the filter.':'No rows yet. Paste or import rows.'}</p>}</div>
  <div className="flex flex-wrap items-center gap-2 text-xs"><button className={btn} type="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {Math.min(page+1,pages)} of {pages} · {visible.length} row(s) shown</span><button className={btn} type="button" disabled={page+1>=pages} onClick={()=>setPage(p=>p+1)}>Next</button></div>
 </div>;
}
