import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {rowFlags,filledRows,findReplace,cleanText,sortSheet,appendSheet,readSheet,displayColumns,acceptedCleanerFile,normalizeDomain,SOURCE_LABEL,ACCEPTED_CLEANER_FILES,type Sheet,type SheetState} from '../operations/coe-cleaner-model';
import {blockWithHeaders,cellName,clearRect,colLetter,deleteRows,duplicateRows,duplicatesOn,fillDownRect,fillRightRect,filteredRows,insertRows,orderFromPrefs,parseClipboard,pasteBlock,readColumnPrefs,rectStats,rectToTsv,transformRect,type ColumnFilter,type ColumnPrefs,type Pos,type Rect,type TextOp} from '../operations/coe-grid-model';
import {CoeGrid,type ExtraColumn,type GridHandle} from './story-coe-grid';
import {LookupModal} from './story-coe-lookup';
import {Dialog,FloatingMenu,type MenuItem} from './story-coe-ui';

const PROTECTED=new Set(['Source']);
const NO_PREFS:ColumnPrefs={order:[],hidden:[],widths:{},frozen:1};
const RULES:[ColumnFilter['kind'],string][]=[['contains','contains'],['equals','equals'],['blank','is blank'],['notblank','is not blank'],['duplicate','is a duplicate']];
/** What the workbook header can ask the editor for. `picked` is the ticked rows, or null for the whole list. */
export type EditorTools={importRows:()=>void;picked:number[]|null};
type Props={
 kind:'companies'|'contacts';state:SheetState;onChange:(s:SheetState)=>void;maxRows:number;readOnly?:boolean;
 /** Where this person's column layout is remembered. */
 prefsKey:string;lookup?:{clientId:number;listId?:number};extras?:readonly ExtraColumn[];
 head:(tools:EditorTools)=>ReactNode;tabs?:ReactNode;foot?:ReactNode;panel?:ReactNode;empty?:ReactNode;
 expanded:boolean;onExpand:(on:boolean)=>void;onSave:()=>void;embedded?:boolean;
};
const plural=(n:number,one:string,many=one+'s')=>n.toLocaleString('en-IN')+' '+(n===1?one:many);

/** The research workbook: one spreadsheet editor for company lists and contact lists. Every
 * change goes through onChange as a new state, so the caller saves it and undo restores it. */
export function CoeSheetEditor({kind,state,onChange,maxRows,readOnly=false,prefsKey,lookup,extras,head,tabs,foot,panel:side,empty,expanded,onExpand,onSave,embedded}:Props){
 const {sheet,excluded}=state,contacts=kind==='contacts';
 const [past,setPast]=useState<SheetState[]>([]),[future,setFuture]=useState<SheetState[]>([]);
 const [prefs,setPrefs]=useState<ColumnPrefs>(()=>{try{return readColumnPrefs(JSON.parse(localStorage.getItem(prefsKey)||'null'))||NO_PREFS}catch{return NO_PREFS}});
 const [query,setQuery]=useState(''),[queryCol,setQueryCol]=useState(-1),[filters,setFilters]=useState<ColumnFilter[]>([]),[onlyFlagged,setOnlyFlagged]=useState(false);
 const [sort,setSort]=useState<{col:number;dir:1|-1}|null>(null),[focus,setFocus]=useState<Pos>({r:0,c:0}),[rect,setRect]=useState<Rect>({r0:0,c0:0,r1:0,c1:0}),[checked,setChecked]=useState<Set<number>>(new Set());
 const [panel,setPanel]=useState<''|'find'|'dupes'|'paste'>(''),[find,setFind]=useState(''),[replace,setReplace]=useState(''),[findCol,setFindCol]=useState(-1),[dupCols,setDupCols]=useState<number[]>([]),[marked,setMarked]=useState<Set<number>|null>(null),[pasted,setPasted]=useState('');
 const [note,setNote]=useState(''),[dialog,setDialog]=useState<''|'lookup'|'filters'>(''),[menu,setMenu]=useState<{x:number;y:number;col?:number}|null>(null),[compact,setCompact]=useState(false),[bar,setBar]=useState('');
 const last=useRef(state);
 const file=useRef<HTMLInputElement>(null),findInput=useRef<HTMLInputElement>(null),grid=useRef<GridHandle>(null),pageScroll=useRef(0);

 const savePrefs=(next:ColumnPrefs)=>{setPrefs(next);try{localStorage.setItem(prefsKey,JSON.stringify(next))}catch{/* private mode: the layout lasts for this visit */}};
 const order=useMemo(()=>orderFromPrefs(sheet.headers,contacts?displayColumns(sheet.headers):sheet.headers.map((_,i)=>i),prefs),[sheet.headers,prefs,contacts]);
 const hidden=useMemo(()=>new Set(prefs.hidden),[prefs]);
 const cols=useMemo(()=>{const shown=order.filter(c=>!hidden.has(sheet.headers[c]));return shown.length?shown:order},[order,hidden,sheet.headers]);
 const widths=useMemo(()=>Object.fromEntries(sheet.headers.flatMap((h,i)=>prefs.widths[h]?[[i,prefs.widths[h]]]:[])) as Record<number,number>,[sheet.headers,prefs]);
 const protectedCols=useMemo(()=>new Set(sheet.headers.flatMap((h,i)=>PROTECTED.has(h)?[i]:[])),[sheet.headers]);
 const flags=useMemo(()=>rowFlags(sheet,excluded),[sheet,excluded]);
 const active=useMemo(()=>[...filters,...(queryCol>=0&&query.trim()?[{col:queryCol,kind:'contains' as const,value:query}]:[])],[filters,query,queryCol]);
 const filtering=active.length>0||!!query.trim()||onlyFlagged;
 const rows=useMemo(()=>filtering?filteredRows(sheet,active,queryCol<0?query:'',SOURCE_LABEL).filter(i=>!onlyFlagged||flags.has(i)):sheet.rows.map((_,i)=>i),[sheet,active,filtering,query,queryCol,onlyFlagged,flags]);
 const name=(c:number)=>sheet.headers[c]||'Column '+colLetter(c);
 const value=rows[focus.r]!=null&&cols[focus.c]!=null?String(sheet.rows[rows[focus.r]]?.[cols[focus.c]]??''):'';
 useEffect(()=>setBar(value),[value,focus.r,focus.c]);

 /** Rows added from outside the editor (Add contacts) are one undo step too. */
 useEffect(()=>{const before=last.current;if(before.sheet===sheet&&before.excluded===excluded)return;last.current={sheet,excluded};setPast(p=>[...p.slice(-59),before]);setFuture([]);setChecked(new Set());setMarked(null)},[sheet,excluded]);
 const send=(next:SheetState)=>{last.current=next;onChange(next)};
 const apply=(next:SheetState,message='',moved=false)=>{setPast(p=>[...p.slice(-59),state]);setFuture([]);if(moved){setChecked(new Set());setMarked(null)}send(next);setNote(message)};
 const undo=()=>{const to=past.at(-1);if(!to)return;setFuture(f=>[state,...f]);setPast(p=>p.slice(0,-1));setChecked(new Set());setMarked(null);send(to);setNote('Undone.')};
 const redo=()=>{const next=future[0];if(!next)return;setPast(p=>[...p,state]);setFuture(f=>f.slice(1));setChecked(new Set());setMarked(null);send(next);setNote('Redone.')};
 /** Columns set by LYNX keep their values whatever a bulk edit tried to write. */
 const guard=(next:Sheet):Sheet=>protectedCols.size?{...next,rows:next.rows.map((r,i)=>sheet.rows[i]&&r!==sheet.rows[i]?r.map((v,c)=>protectedCols.has(c)?sheet.rows[i][c]:v):r)}:next;
 const area=():Rect|null=>rows.length&&rect.r0<rows.length?{...rect,r1:Math.min(rect.r1,rows.length-1)}:null;
 const selected=()=>{const a=area();return a?rows.slice(a.r0,a.r1+1):[]};
 const targets=()=>checked.size?rows.filter(r=>checked.has(r)):selected();
 const editAt=(at:Pos,v:string)=>{const col=cols[at.c];if(readOnly||col==null||protectedCols.has(col))return;
  const data=sheet.rows.slice();let d=rows[at.r];
  if(d==null){const extra=at.r-rows.length+1;if(data.length+extra>maxRows){setNote('A list holds up to '+maxRows.toLocaleString('en-IN')+' rows.');return}for(let i=0;i<extra;i++)data.push(sheet.headers.map(()=>''));d=data.length-1}
  data[d]=data[d].slice();data[d][col]=v;apply({sheet:{...sheet,rows:data},excluded})};
 const pasteAt=(raw:string,at:Pos|null)=>{if(readOnly){setNote('This list is read only.');return}
  const block=parseClipboard(raw);if(!block.length)return;
  const named=blockWithHeaders(sheet.headers,block);
  if(named||!at){
   if(sheet.rows.length+block.length>maxRows){setNote('That paste would go past '+maxRows.toLocaleString('en-IN')+' rows. Nothing was pasted.');return}
   const base:Sheet={...sheet,rows:sheet.rows.filter(r=>r.some(v=>String(v??'').trim()))},ex=new Set<number>();let n=0;sheet.rows.forEach((r,i)=>{if(r.some(v=>String(v??'').trim())){if(excluded.has(i))ex.add(n);n++}});
   const from=named||{name:'',headers:cols.filter(c=>!protectedCols.has(c)).slice(0,Math.max(...block.map(l=>l.length))).map(c=>sheet.headers[c]),rows:block};
   const r=appendSheet(base,from);
   apply({sheet:r.sheet,excluded:ex},plural(r.count,'row')+' added'+(named?' by column name':'')+(r.unmatched.length?'. Not in this list, left out: '+r.unmatched.slice(0,4).join(', '):'')+'. Ctrl+Z undoes it.',true);
   grid.current?.select({r0:base.rows.length,c0:0,r1:base.rows.length+r.count-1,c1:cols.length-1});return;
  }
  const width=Math.max(...block.map(l=>l.length)),lead=Math.max(0,at.r-rows.length);
  if(sheet.rows.length+lead+Math.max(0,at.r+block.length-rows.length-lead)>maxRows){setNote('That paste would go past '+maxRows.toLocaleString('en-IN')+' rows. Nothing was pasted.');return}
  // One copied cell pasted over a selection fills the selection, as in Excel.
  const a=area(),fill=block.length===1&&width===1&&a&&(a.r1>a.r0||a.c1>a.c0)?Array.from({length:a.r1-a.r0+1},()=>Array.from({length:a.c1-a.c0+1},()=>block[0][0])):block;
  const padded=lead?insertRows(state,sheet.rows.length,lead):state,view=lead?[...rows,...Array.from({length:lead},(_,i)=>sheet.rows.length+i)]:rows;
  const r=pasteBlock(padded.sheet,view,cols,at,fill),skipped=at.c+width>cols.length,locked=fill.some(l=>l.some((_,j)=>protectedCols.has(cols[at.c+j])));
  apply({sheet:guard(r.sheet),excluded},'Pasted '+plural(r.written,'cell')+(r.added?', '+plural(r.added,'new row'):'')+'.'+(skipped?' Columns past the last one were left out.':'')+(locked?' Source is set by LYNX and was kept.':'')+' Ctrl+Z undoes it.');
  grid.current?.select({r0:at.r,c0:at.c,r1:at.r+fill.length-1,c1:Math.min(cols.length-1,at.c+Math.max(...fill.map(l=>l.length))-1)});
 };
 // Blur fires before the next render, so what was typed in the value bar is saved once or dropped.
 const typed=useRef(false),saveBar=()=>{if(!typed.current)return;typed.current=false;if(bar!==value)editAt(focus,bar)};
 const copyText=()=>{const a=area();return a?rectToTsv(sheet,rows,cols,a):''};
 const clear=(label='Cleared')=>{const a=area();if(!a||readOnly)return;apply({sheet:guard(clearRect(sheet,rows,cols,a)),excluded},label+' '+plural((a.r1-a.r0+1)*(a.c1-a.c0+1),'cell')+'.')};
 const fill=(dir:'down'|'right')=>{const a=area();if(!a||readOnly)return;const next=(dir==='down'?fillDownRect:fillRightRect)(sheet,rows,cols,a);if(next!==sheet)apply({sheet:guard(next),excluded},dir==='down'?'Filled down.':'Filled right.')};
 const transform=(op:TextOp,label:string)=>{const a=area();if(!a||readOnly)return;const r=transformRect(sheet,rows,cols,a,op);if(r.count)apply({sheet:guard(r.sheet),excluded},label+': '+plural(r.count,'cell')+' changed.');else setNote(label+': nothing to change.')};
 const tidy=()=>{if(rect.r0!==rect.r1||rect.c0!==rect.c1){transform('trim','Clean text');return}const r=cleanText(sheet);if(r.count)apply({sheet:guard(r.sheet),excluded},'Clean text: '+plural(r.count,'cell')+' tidied in the whole list.');else setNote('Text is already tidy.')};
 const insert=(where:'above'|'below'|'end')=>{if(readOnly)return;const a=area(),n=where==='end'||!a?1:a.r1-a.r0+1;
  if(sheet.rows.length+n>maxRows){setNote('A list holds up to '+maxRows.toLocaleString('en-IN')+' rows.');return}
  const at=where==='end'||!a?sheet.rows.length:where==='above'?rows[a.r0]:rows[a.r1]+1,view=where==='end'||!a?rows.length:where==='above'?a.r0:a.r1+1;
  apply(insertRows(state,at,n),plural(n,'row')+' added.',true);if(!filtering)grid.current?.select({r0:view,c0:0,r1:view+n-1,c1:0});grid.current?.focus()};
 const duplicate=()=>{const t=targets();if(!t.length||readOnly)return;if(sheet.rows.length+t.length>maxRows){setNote('A list holds up to '+maxRows.toLocaleString('en-IN')+' rows.');return}apply(duplicateRows(state,t),plural(t.length,'row')+' duplicated.',true)};
 const remove=()=>{const t=targets();if(!t.length||readOnly)return;apply(deleteRows(state,new Set(t)),plural(t.length,'row')+' removed from this list. The saved company and contact records are not touched. Ctrl+Z undoes it.',true)};
 const exclude=(on:boolean)=>{const t=targets();if(!t.length||readOnly)return;const n=new Set(excluded);for(const r of t)if(on)n.add(r);else n.delete(r);apply({sheet,excluded:n},plural(t.length,'row')+(on?' excluded from cleaning and export. Restore brings them back.':' restored.'))};
 const sortBy=(col:number,dir:1|-1)=>{if(readOnly){setNote('This list is read only.');return}setSort({col,dir});apply(sortSheet(state,col,dir),'Sorted by '+name(col)+(dir===1?' (A→Z)':' (Z→A)')+'. Whole rows move together.',true)};
 const openFind=()=>{setPanel('find');setTimeout(()=>findInput.current?.focus(),0)};
 const toggle=(p:typeof panel)=>{setPanel(panel===p?'':p);if(p!=='dupes')setMarked(null)};
 const clearFilters=()=>{setFilters([]);setQuery('');setQueryCol(-1);setOnlyFlagged(false)};
 const readClip=async(at:Pos|null)=>{try{const t=await navigator.clipboard.readText();if(t.trim()){pasteAt(t,at);grid.current?.focus();return}}catch{/* the browser needs a real paste */}setPanel('paste')};
 const writeClip=(cut:boolean)=>{const t=copyText();void navigator.clipboard?.writeText(t).then(()=>{if(cut)clear('Cut');else setNote('Copied '+plural((rect.r1-rect.r0+1)*(rect.c1-rect.c0+1),'cell')+'.')},()=>setNote('Your browser blocked the clipboard. Use Ctrl+C.'))};
 const importFile=async(f:File|undefined)=>{if(!f)return;const bad=acceptedCleanerFile(f.name,f.size);if(bad){setNote(bad);return}
  try{const got=readSheet(await f.arrayBuffer(),f.name),named=blockWithHeaders(sheet.headers,[got.headers,...(got.rows.length?got.rows.map(r=>r.map(v=>String(v??''))):[got.headers.map(()=>'')])]);
   const r=appendSheet(sheet,named||got);if(r.sheet.rows.length>maxRows){setNote('That file would take this list past '+maxRows.toLocaleString('en-IN')+' rows. Nothing was added.');return}
   if(!r.count){setNote('No rows found in '+f.name+'.');return}
   apply({sheet:r.sheet,excluded},plural(r.count,'row')+' added from '+f.name+(r.unmatched.length?'. Columns not in this list were left out: '+r.unmatched.slice(0,5).join(', ')+(r.unmatched.length>5?'…':''):'')+'.',true)}
  catch(e){setNote(e instanceof Error?e.message:'Could not read the file.')}finally{if(file.current)file.current.value=''}};
 const expand=(on:boolean)=>{if(on)pageScroll.current=window.scrollY;onExpand(on);if(!on)requestAnimationFrame(()=>window.scrollTo({top:pageScroll.current}))};
 useEffect(()=>{if(!expanded)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented)expand(false)};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[expanded]);// eslint-disable-line react-hooks/exhaustive-deps

 const stats=useMemo(()=>{const kept=sheet.rows.filter((_,i)=>!excluded.has(i)),email=sheet.headers.findIndex(h=>/^email\s*1$|^email$/i.test(h)),site=sheet.headers.findIndex(h=>/^website$/i.test(h));
  const uniq=(c:number,key:(v:string)=>string)=>c<0?null:new Set(kept.map(r=>key(String(r[c]??'').trim().toLowerCase())).filter(Boolean)).size;
  return {total:filledRows(sheet),emails:uniq(email,v=>v),domains:uniq(site,v=>normalizeDomain(v))}},[sheet,excluded]);
 const a=area(),sum=a&&(a.r1>a.r0||a.c1>a.c0)&&(a.r1-a.r0+1)*(a.c1-a.c0+1)<=20000?rectStats(sheet,rows,cols,a):null,rowTotal=rect.r1-rect.r0+1;
 const dupes=useMemo(()=>panel==='dupes'?duplicatesOn(sheet,dupCols,excluded):null,[panel,sheet,dupCols,excluded]);
 const nRows=targets().length;
 const menuItems=():MenuItem[]=>{
  if(menu?.col!==undefined){const c=menu.col,at=cols.indexOf(c),only=(f:ColumnFilter)=>setFilters(l=>[...l.filter(x=>x.col!==c),f]);
   return [{title:name(c)},{label:'Sort A → Z',disabled:readOnly,run:()=>sortBy(c,1)},{label:'Sort Z → A',disabled:readOnly,run:()=>sortBy(c,-1)},'-',{label:'Filter…',run:()=>{setFilters(l=>l.some(f=>f.col===c)?l:[...l,{col:c,kind:'contains',value:''}]);setDialog('filters')}},{label:'Only blank',run:()=>only({col:c,kind:'blank'})},{label:'Only not blank',run:()=>only({col:c,kind:'notblank'})},{label:'Only duplicates',run:()=>only({col:c,kind:'duplicate'})},...(filters.some(f=>f.col===c)?[{label:'Clear this filter',run:()=>setFilters(l=>l.filter(f=>f.col!==c))}]:[]),'-',
    {label:prefs.frozen===at+1?'Unfreeze columns':'Freeze up to here',disabled:at>2,run:()=>savePrefs({...prefs,frozen:prefs.frozen===at+1?0:at+1})},{label:'Hide column',disabled:cols.length<2,run:()=>savePrefs({...prefs,hidden:[...prefs.hidden,sheet.headers[c]]})},{label:'Reset layout',run:()=>savePrefs(NO_PREFS)}];
  }
  const off=readOnly,none=!a,multi=(targetsNow:number)=>targetsNow>1?' '+targetsNow+' rows':' row';
  return [{label:'Copy',hint:'Ctrl C',disabled:none,run:()=>writeClip(false)},{label:'Cut',hint:'Ctrl X',disabled:off||none,run:()=>writeClip(true)},{label:'Paste values',hint:'Ctrl V',disabled:off,run:()=>void readClip({r:rect.r0,c:rect.c0})},'-',
   {label:'Insert '+(rowTotal>1&&a?a.r1-a.r0+1+' rows':'row')+' above',disabled:off||none,run:()=>insert('above')},{label:'Insert '+(rowTotal>1&&a?a.r1-a.r0+1+' rows':'row')+' below',disabled:off||none,run:()=>insert('below')},{label:'Duplicate'+multi(nRows),hint:undefined,disabled:off||!nRows,run:duplicate},{label:'Delete'+multi(nRows),disabled:off||!nRows,run:remove},'-',
   {label:'Clear cells',hint:'Del',disabled:off||none,run:()=>clear()},{label:'Fill down',hint:'Ctrl D',disabled:off||none,run:()=>fill('down')},{label:'Fill right',hint:'Ctrl R',disabled:off||none,run:()=>fill('right')},'-',
   {label:'Trim spaces',disabled:off||none,run:()=>transform('trim','Trim')},{label:'UPPERCASE',disabled:off||none,run:()=>transform('upper','UPPERCASE')},{label:'lowercase',disabled:off||none,run:()=>transform('lower','lowercase')},{label:'Proper Case',disabled:off||none,run:()=>transform('proper','Proper Case')},{label:'Website to domain',disabled:off||none,run:()=>transform('domain','Website to domain')},
   ...(contacts?['-' as const,{label:'Exclude'+multi(nRows),disabled:off||!targets().some(r=>!excluded.has(r)),run:()=>exclude(true)},{label:'Restore'+multi(nRows),disabled:off||!targets().some(r=>excluded.has(r)),run:()=>exclude(false)}]:[]),'-',{label:'Import rows from a file…',disabled:off,run:()=>file.current?.click()}];
 };
 const range=cellName({r:rect.r0,c:rect.c0})+(rect.r0===rect.r1&&rect.c0===rect.c1?'':' : '+cellName({r:rect.r1,c:rect.c1}));
 const ruleCount=filters.length+(onlyFlagged?1:0);

 return <section className={'cx-book'+(compact?' compact':'')+(embedded?' embedded':'')} aria-label={contacts?'Contact workbook':'Company workbook'} data-sheet-editor={kind}>
  {head({importRows:()=>file.current?.click(),picked:checked.size?rows.filter(r=>checked.has(r)):null})}
  <div className="cx-tools" role="toolbar" aria-label="Sheet tools">
   <button type="button" aria-label="Collapse the toolbar" title="Collapse the toolbar" onClick={()=>setCompact(true)}>⌃</button>
   <button type="button" disabled={readOnly} onClick={()=>insert(a&&rect.r0<rows.length-1?'below':'end')}>＋ Row</button>
   <button type="button" disabled={readOnly} aria-expanded={panel==='paste'} onClick={()=>void readClip(null)}>Paste rows</button>
   <button type="button" disabled={!past.length} title="Ctrl+Z" onClick={undo}>↶ Undo</button>
   <button type="button" disabled={!future.length} title="Ctrl+Y" onClick={redo}>↷ Redo</button>
   {lookup&&<button type="button" disabled={readOnly} data-lookup-open onClick={()=>setDialog('lookup')}>Lookup</button>}
   <button type="button" aria-expanded={panel==='find'} title="Ctrl+F or Ctrl+H" onClick={()=>panel==='find'?setPanel(''):openFind()}>Find &amp; replace</button>
   <button type="button" aria-expanded={panel==='dupes'} onClick={()=>{if(!dupCols.length){const at=sheet.headers.indexOf(contacts?'Email 1':'Website');if(at>=0)setDupCols([at])}toggle('dupes')}}>Duplicates</button>
   <button type="button" disabled={readOnly||!nRows} title={checked.size?'Remove the ticked rows from this list':'Remove the selected rows from this list'} onClick={remove}>− {nRows>1?nRows+' rows':'Rows'}</button>
   <button type="button" aria-haspopup="menu" aria-expanded={!!menu&&menu.col===undefined} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();setMenu({x:r.left,y:r.bottom+4})}}>Edit ▾</button>
   <button type="button" aria-haspopup="dialog" aria-pressed={ruleCount>0} onClick={()=>setDialog('filters')}>Filter{ruleCount?' · '+ruleCount:''} ▾</button>
   {filtering&&<button type="button" onClick={clearFilters}>Clear filters</button>}
   <button type="button" disabled={readOnly} title="Ctrl+S" onClick={onSave}>Save</button>
   <button type="button" aria-pressed={onlyFlagged} title="Show only the rows that need a look" onClick={()=>setOnlyFlagged(f=>!f)}>Flags · {flags.size}</button>
   <label className="sr-only" htmlFor={'cx-col-'+kind}>Search in</label><select id={'cx-col-'+kind} className="cx-push" value={queryCol} onChange={e=>setQueryCol(Number(e.target.value))}><option value={-1}>All columns</option>{order.map(c=><option key={c} value={c}>{name(c)}</option>)}</select>
   <input type="search" aria-label="Search this list" placeholder="Search" value={query} onChange={e=>setQuery(e.target.value)}/>
  </div>
  <div className="cx-ranges" role="group" aria-label="Selected range">
   <strong>{rect.r0===rect.r1&&rect.c0===rect.c1?'Range':range}</strong>
   <button type="button" disabled={!a} onClick={()=>writeClip(false)}>Copy</button><button type="button" disabled={readOnly||!a} onClick={()=>clear()}>Clear cells</button><button type="button" disabled={readOnly||!a} onClick={()=>fill('down')}>Fill selection ↓</button><button type="button" disabled={readOnly||!sheet.rows.length} onClick={tidy}>Clean text</button>
   <span className="cx-hint">Drag or Shift+click to select · right-click for more</span>
  </div>
  <div className="cx-ranges cx-fx">
   <button type="button" aria-label={compact?'Show the toolbar':'Hide the toolbar'} aria-pressed={compact} title={compact?'Show the toolbar':'Hide the toolbar'} onClick={()=>setCompact(!compact)}>☰</button><strong aria-label="Active cell">{cellName(focus)}</strong><i aria-hidden="true">fx</i>
   <input aria-label={'Value of '+cellName(focus)} value={bar} maxLength={500} disabled={readOnly||protectedCols.has(cols[focus.c])} onChange={e=>{typed.current=true;setBar(e.target.value)}}
    onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();saveBar();grid.current?.select({r0:focus.r+1,c0:focus.c,r1:focus.r+1,c1:focus.c});grid.current?.focus()}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();typed.current=false;setBar(value);grid.current?.focus()}}} onBlur={saveBar}/>
   <button type="button" data-expand aria-pressed={expanded} title={expanded?'Back to the workspace (Esc)':'Use the whole window'} onClick={()=>expand(!expanded)}>{expanded?'↙ Exit':'⤢ Expand'}</button>
  </div>
  {panel==='find'&&<form className="cx-panelrow" aria-label="Find and replace" onSubmit={e=>{e.preventDefault();if(!find||readOnly)return;const r=findReplace(sheet,find,replace,findCol);if(r.count)apply({sheet:guard(r.sheet),excluded},plural(r.count,'match','matches')+' replaced.');else setNote('No matches.')}}>
   <label>Find<input ref={findInput} className="cx-field" value={find} onChange={e=>{setFind(e.target.value);setQueryCol(findCol);setQuery(e.target.value)}}/></label><label>Replace with<input className="cx-field" value={replace} onChange={e=>setReplace(e.target.value)}/></label>
   <label>In<select className="cx-field" value={findCol} onChange={e=>{setFindCol(Number(e.target.value));setQueryCol(Number(e.target.value))}}><option value={-1}>All columns</option>{order.filter(c=>!protectedCols.has(c)).map(c=><option key={c} value={c}>{name(c)}</option>)}</select></label>
   <span className="cx-note">{find?plural(rows.length,'matching row'):''}</span><button className="cx-btn" type="submit" disabled={readOnly||!find}>Replace all</button><button className="cx-btn" type="button" onClick={()=>{setPanel('');setQuery('');setQueryCol(-1)}}>Close</button>
  </form>}
  {panel==='dupes'&&dupes&&<div className="cx-panelrow" role="group" aria-label="Duplicates">
   <label>Same<select multiple size={3} className="cx-field" value={dupCols.map(String)} onChange={e=>{setMarked(null);setDupCols([...e.target.selectedOptions].map(o=>Number(o.value)))}}>{order.map(c=><option key={c} value={c}>{name(c)}</option>)}</select></label>
   <span className="cx-note">{dupes.later.length?plural(dupes.later.length,'row')+' repeat an earlier row':'No duplicates on '+(dupCols.map(name).join(' + ')||'these columns')}</span>
   <button className="cx-btn" type="button" aria-pressed={!!marked} disabled={!dupes.all.size} onClick={()=>setMarked(marked?null:dupes.all)}>{marked?'Stop highlighting':'Highlight'}</button>
   {contacts&&<button className="cx-btn" type="button" disabled={readOnly||!dupes.later.length} onClick={()=>apply({sheet,excluded:new Set([...excluded,...dupes.later])},plural(dupes.later.length,'later duplicate')+' excluded.')}>Exclude later ones</button>}
   <button className="cx-btn" type="button" disabled={readOnly||!dupes.later.length} onClick={()=>apply(deleteRows(state,new Set(dupes.later)),plural(dupes.later.length,'later duplicate')+' removed from this list. Ctrl+Z undoes it.',true)}>Remove later ones</button>
   <button className="cx-btn" type="button" onClick={()=>toggle('dupes')}>Close</button>
  </div>}
  {panel==='paste'&&<form className="cx-panelrow" aria-label="Paste rows" onSubmit={e=>{e.preventDefault();pasteAt(pasted,null);setPasted('');setPanel('')}}>
   <label style={{flex:1,minWidth:240}}>Paste rows from Excel, Google Sheets or ChatGPT. With a header row, columns are matched by name.<textarea className="cx-field" aria-label="Rows to paste" autoFocus rows={3} value={pasted} onChange={e=>setPasted(e.target.value)}/></label>
   <button className="cx-btn primary" type="submit" disabled={!pasted.trim()}>Add rows</button><button className="cx-btn" type="button" onClick={()=>setPanel('')}>Close</button>
  </form>}
  {note&&<div className="cx-toast" role="status"><span>{note}</span><button type="button" className="cx-link" aria-label="Dismiss message" onClick={()=>setNote('')}>✕</button></div>}
  <input ref={file} type="file" accept={ACCEPTED_CLEANER_FILES} hidden aria-label="Import rows from XLSX or CSV" onChange={e=>void importFile(e.target.files?.[0])}/>
  <CoeGrid ref={grid} sheet={sheet} rows={rows} order={cols} widths={widths} frozen={prefs.frozen} extras={extras} excluded={excluded} flags={flags} duplicates={marked??undefined} checked={checked} protectedCols={protectedCols} readOnly={readOnly} ghost={!readOnly&&!filtering} sort={sort}
   empty={filtering&&sheet.rows.length?<><span>No rows match. Filters never remove rows from the list.</span><button type="button" className="cx-btn" onClick={clearFilters}>Clear filters</button></>:empty}
   onEdit={editAt} onClear={()=>clear()} onFill={fill} onCopy={copyText} onPaste={pasteAt} onCut={()=>clear('Cut')} onUndo={undo} onRedo={redo} onFind={openFind} onSave={onSave}
   onSelection={(f,r)=>{setFocus(f);setRect(r)}} onMenu={(x,y)=>setMenu({x,y})} onColumnMenu={(col,x,y)=>setMenu({x,y,col})} onNote={setNote}
   onOrder={o=>savePrefs({...prefs,order:[...o,...order.filter(c=>!o.includes(c))].map(c=>sheet.headers[c])})} onWidth={(c,w)=>savePrefs({...prefs,widths:{...prefs.widths,[sheet.headers[c]]:w}})}
   onCheck={(list,on)=>setChecked(s=>{const n=new Set(s);for(const r of list)if(on)n.add(r);else n.delete(r);return n})}/>
  <div className="cx-bottom">{tabs||<span/>}
   <div className="cx-status" role="status" aria-label="Sheet status"><span><b>{filtering?rows.length.toLocaleString('en-IN')+' / ':''}{stats.total.toLocaleString('en-IN')}</b> rows</span>{checked.size>0&&<span><b>{checked.size}</b> selected</span>}{excluded.size>0&&<span><b>{excluded.size}</b> excluded</span>}{stats.domains!=null&&<span><b>{stats.domains}</b> domains</span>}{contacts&&stats.emails!=null&&<span><b>{stats.emails}</b> emails</span>}{sum&&sum.numbers>1&&<span>Sum <b>{sum.sum.toLocaleString('en-IN')}</b></span>}</div></div>
  {foot}{side}
  {menu&&<FloatingMenu x={menu.x} y={menu.y} items={menuItems()} label={menu.col===undefined?'Edit cells and rows':'Column '+name(menu.col)} onClose={()=>{setMenu(null);grid.current?.focus()}}/>}
  {dialog==='lookup'&&lookup&&<LookupModal sheet={sheet} clientId={lookup.clientId} listId={lookup.listId} onClose={()=>setDialog('')} onApply={(next,message)=>apply({sheet:guard(next),excluded},message)}/>}
  {dialog==='filters'&&<FiltersDialog order={order} name={name} filters={filters} hidden={hidden} headers={sheet.headers} frozen={prefs.frozen} onClose={()=>setDialog('')}
   onApply={(f,h,z)=>{setFilters(f);savePrefs({...prefs,hidden:h,frozen:z});setDialog('')}} onReset={()=>{clearFilters();savePrefs(NO_PREFS);setDialog('')}}/>}
 </section>;
}

function FiltersDialog({order,name,filters,hidden,headers,frozen,onApply,onReset,onClose}:{order:readonly number[];name:(c:number)=>string;filters:ColumnFilter[];hidden:ReadonlySet<string>;headers:readonly string[];frozen:number;onApply:(f:ColumnFilter[],hidden:string[],frozen:number)=>void;onReset:()=>void;onClose:()=>void}){
 const [rules,setRules]=useState<ColumnFilter[]>(()=>filters.length?filters:[{col:order[0]??0,kind:'contains',value:''}]),[hide,setHide]=useState(()=>new Set(hidden)),[keep,setKeep]=useState(frozen);
 const set=(i:number,x:Partial<ColumnFilter>)=>setRules(l=>l.map((r,n)=>n===i?{...r,...x}:r)),needs=(k:ColumnFilter['kind'])=>k==='contains'||k==='equals';
 return <Dialog label="Filters and columns" title="Filters & columns" subtitle="Every filter must match. Filtering never removes rows from the list." onClose={onClose}>
  <form onSubmit={e=>{e.preventDefault();onApply(rules.filter(r=>!needs(r.kind)||r.value?.trim()),[...hide],keep)}}>
   <div style={{display:'grid',gap:7}}>{rules.map((r,i)=><div key={i} style={{display:'flex',gap:6,flexWrap:'wrap'}}>
    <select className="cx-field" aria-label={'Filter '+(i+1)+' column'} style={{flex:'1 1 150px'}} value={r.col} onChange={e=>set(i,{col:Number(e.target.value)})}>{order.map(c=><option key={c} value={c}>{name(c)}</option>)}</select>
    <select className="cx-field" aria-label={'Filter '+(i+1)+' rule'} value={r.kind} onChange={e=>set(i,{kind:e.target.value as ColumnFilter['kind']})}>{RULES.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
    {needs(r.kind)&&<input className="cx-field" aria-label={'Filter '+(i+1)+' value'} data-autofocus={i===rules.length-1?'':undefined} style={{flex:'1 1 120px'}} placeholder="Value" value={r.value||''} onChange={e=>set(i,{value:e.target.value})}/>}
    <button type="button" className="cx-btn" aria-label={'Remove filter '+(i+1)} onClick={()=>setRules(l=>l.filter((_,n)=>n!==i))}>✕</button></div>)}</div>
   <div style={{marginTop:8}}><button type="button" className="cx-btn" onClick={()=>setRules(l=>[...l,{col:order[0]??0,kind:'contains',value:''}])}>＋ Add filter</button></div>
   <div className="cx-aside"><strong>Visible columns</strong><div style={{display:'flex',flexWrap:'wrap',gap:'7px 14px',marginTop:8}}>{order.map(c=><label key={c} style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={!hide.has(headers[c])} onChange={e=>setHide(h=>{const n=new Set(h);if(e.target.checked)n.delete(headers[c]);else n.add(headers[c]);return n})}/>{name(c)}</label>)}</div>
    <label style={{display:'flex',gap:7,alignItems:'center',marginTop:12}}>Keep in place while scrolling<select className="cx-field" value={keep} onChange={e=>setKeep(Number(e.target.value))}><option value={0}>Row numbers only</option><option value={1}>First column</option><option value={2}>First 2 columns</option><option value={3}>First 3 columns</option></select></label>
    <p style={{marginTop:8,color:'var(--cx-muted)'}}>Drag a column header to move it. Drag its right edge to resize, or double-click the edge to fit. Your layout is remembered for you.</p></div>
   <div className="cx-actions"><button type="button" className="cx-btn" onClick={onReset}>Reset filters &amp; layout</button><button type="submit" className="cx-btn primary" disabled={order.every(c=>hide.has(headers[c]))}>Apply</button></div>
  </form>
 </Dialog>;
}
