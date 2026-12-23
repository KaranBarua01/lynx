import {useEffect,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent as ReactKeyboardEvent,type ReactNode} from 'react';
import {colLetter,cellName,rectOf,inRect,rectToTsv,parseTsv,type Pos,type Rect} from '../operations/coe-grid-model';
import {createPortal} from 'react-dom';
import {SOURCE_LABEL,type Cell,type Sheet} from '../operations/coe-cleaner-model';

const ROW_H=30,HEAD_H=52,NUM_W=56,KEEP_W=44,OVERSCAN=12,MAX_ROWS=10000;
export type GridAction=
 |{kind:'edit';row:number;col:number;value:string}
 |{kind:'paste';at:Pos;block:string[][]}
 |{kind:'clear';rect:Rect}
 |{kind:'fillDown'|'fillRight';rect:Rect}
 |{kind:'toggleKeep';rows:number[];keep:boolean};
type Props={
 sheet:Sheet;excluded:ReadonlySet<number>;rows:readonly number[];order:readonly number[];widths:Record<number,number>;protectedCols:ReadonlySet<number>;flagged:ReadonlySet<number>;
 onAction:(a:GridAction,label:string)=>void;onOrder:(order:number[])=>void;onWidth:(col:number,w:number)=>void;
 onUndo:()=>void;onRedo:()=>void;onFind:(replace:boolean)=>void;onSave?:()=>void;onSelection:(rect:Rect|null)=>void;onSort:(col:number)=>void;sort:{col:number;dir:1|-1}|null;
 toolbar?:ReactNode;
};
const text=(v:Cell|undefined)=>String(v??'');

/** The COE spreadsheet: column letters and row numbers, rectangular selection, keyboard
 * shortcuts, Excel/Google Sheets copy and paste, resizable and reorderable columns, and row
 * virtualization for 10,000-row lists. It edits nothing itself; every change is an action. */
export function CoeGrid(p:Props){
 const {sheet,excluded,rows,order,widths,protectedCols,flagged}=p;
 const box=useRef<HTMLDivElement>(null),editRef=useRef<HTMLInputElement>(null);
 const [scroll,setScroll]=useState({top:0,height:480});
 const [anchor,setAnchor]=useState<Pos>({r:0,c:0}),[focus,setFocus]=useState<Pos>({r:0,c:0});
 const [editing,setEditing]=useState<{value:string}|null>(null),[bar,setBar]=useState('');
 const [dragSel,setDragSel]=useState(false),[dragCol,setDragCol]=useState<number|null>(null),[full,setFull]=useState(false),[note,setNote]=useState('');
 const rect=useMemo(()=>rectOf(anchor,focus),[anchor,focus]);
 const maxR=Math.max(0,rows.length-1),maxC=Math.max(0,order.length-1);
 const clamp=(x:Pos):Pos=>({r:Math.min(Math.max(0,x.r),maxR),c:Math.min(Math.max(0,x.c),maxC)});
 const width=(c:number)=>widths[order[c]]??(sheet.headers[order[c]]==='Source'?96:150);
 const lefts=useMemo(()=>{const out:number[]=[];let x=KEEP_W+NUM_W;for(let c=0;c<order.length;c++){out.push(x);x+=width(c)}out.push(x);return out},[order,widths,sheet.headers]);// eslint-disable-line react-hooks/exhaustive-deps
 const total=lefts[lefts.length-1];
 const cur=rows[focus.r]!=null?text(sheet.rows[rows[focus.r]]?.[order[focus.c]]):'';
 useEffect(()=>{if(!editing)setBar(cur)},[cur,editing]);
 useLayoutEffect(()=>{if(editing&&document.activeElement!==editRef.current)editRef.current?.focus()},[editing]);
 useEffect(()=>{p.onSelection(rows.length&&order.length?rect:null)},[rect,rows.length,order.length]);// eslint-disable-line react-hooks/exhaustive-deps
 const lastTop=useRef(0);
 useLayoutEffect(()=>{const el=box.current;if(!el)return;el.scrollTop=lastTop.current;setScroll({top:el.scrollTop,height:el.clientHeight});const ro=new ResizeObserver(()=>setScroll(s=>({...s,height:el.clientHeight})));ro.observe(el);return()=>ro.disconnect()},[full]);
 useEffect(()=>{if(focus.r>maxR||focus.c>maxC){setFocus(clamp(focus));setAnchor(a=>clamp(a))}},[maxR,maxC]);// eslint-disable-line react-hooks/exhaustive-deps
 const first=Math.max(0,Math.floor(scroll.top/ROW_H)-OVERSCAN),last=Math.min(rows.length,Math.ceil((scroll.top+scroll.height)/ROW_H)+OVERSCAN);
 const reveal=(x:Pos)=>{const el=box.current;if(!el)return;const top=x.r*ROW_H,bottom=top+ROW_H+HEAD_H;if(top<el.scrollTop)el.scrollTop=top;else if(bottom>el.scrollTop+el.clientHeight)el.scrollTop=bottom-el.clientHeight;
  const l=lefts[x.c],r=lefts[x.c+1];if(l-KEEP_W-NUM_W<el.scrollLeft)el.scrollLeft=l-KEEP_W-NUM_W;else if(r>el.scrollLeft+el.clientWidth)el.scrollLeft=r-el.clientWidth};
 const move=(x:Pos,extend=false)=>{const n=clamp(x);setFocus(n);if(!extend)setAnchor(n);reveal(n)};
 const protectedAt=(c:number)=>protectedCols.has(order[c]);
 const startEdit=(initial?:string)=>{if(!rows.length||protectedAt(focus.c)){if(protectedAt(focus.c))setNote(sheet.headers[order[focus.c]]+' is set by LYNX and cannot be edited.');return}setEditing({value:initial??cur})};
 const commit=(value:string,next?:Pos)=>{if(rows[focus.r]!=null&&!protectedAt(focus.c)&&value!==cur)p.onAction({kind:'edit',row:rows[focus.r],col:order[focus.c],value},'Edit '+cellName(focus));setEditing(null);if(next)move(next);box.current?.focus({preventScroll:true})};
 const selectAll=()=>{setAnchor({r:0,c:0});setFocus({r:maxR,c:maxC})};
 const copy=()=>rows.length?rectToTsv(sheet,rows,order,rect):'';
 const clearSel=(label='Clear cells')=>{if([...Array(rect.c1-rect.c0+1)].some((_,i)=>protectedAt(rect.c0+i))){setNote('The selection includes a column set by LYNX; only the other columns were cleared.')}p.onAction({kind:'clear',rect},label)};
 const onKey=(e:ReactKeyboardEvent<HTMLDivElement>)=>{
  if(editing)return;
  const mod=e.ctrlKey||e.metaKey,k=e.key;
  if(mod&&(k==='z'||k==='Z')&&!e.shiftKey){e.preventDefault();p.onUndo();return}
  if(mod&&(k==='y'||((k==='z'||k==='Z')&&e.shiftKey))){e.preventDefault();p.onRedo();return}
  if(mod&&k==='a'){e.preventDefault();selectAll();return}
  if(mod&&k==='f'){e.preventDefault();p.onFind(false);return}
  if(mod&&k==='h'){e.preventDefault();p.onFind(true);return}
  if(mod&&k==='d'){e.preventDefault();p.onAction({kind:'fillDown',rect},'Fill down');return}
  if(mod&&k==='r'){e.preventDefault();p.onAction({kind:'fillRight',rect},'Fill right');return}
  if(mod&&k==='s'){e.preventDefault();if(p.onSave)p.onSave();else setNote('This sheet saves automatically.');return}
  if(mod)return;
  const step=(dr:number,dc:number)=>{e.preventDefault();move({r:focus.r+dr,c:focus.c+dc},e.shiftKey)};
  if(k==='ArrowDown')return step(1,0);if(k==='ArrowUp')return step(-1,0);if(k==='ArrowRight')return step(0,1);if(k==='ArrowLeft')return step(0,-1);
  if(k==='PageDown')return step(Math.max(1,Math.floor(scroll.height/ROW_H)-1),0);if(k==='PageUp')return step(-Math.max(1,Math.floor(scroll.height/ROW_H)-1),0);
  if(k==='Home'){e.preventDefault();move({r:focus.r,c:0},e.shiftKey);return}if(k==='End'){e.preventDefault();move({r:focus.r,c:maxC},e.shiftKey);return}
  if(k==='Tab'){e.preventDefault();move({r:focus.r,c:focus.c+(e.shiftKey?-1:1)});return}
  if(k==='Enter'){e.preventDefault();if(e.shiftKey)move({r:focus.r-1,c:focus.c});else startEdit();return}
  if(k==='F2'){e.preventDefault();startEdit();return}
  if(k==='Delete'){e.preventDefault();clearSel();return}
  if(k==='Backspace'){e.preventDefault();if(rect.r0===rect.r1&&rect.c0===rect.c1)startEdit('');else clearSel();return}
  if(k.length===1&&!e.altKey){e.preventDefault();startEdit(k)}
 };
 const onPaste=(e:React.ClipboardEvent<HTMLDivElement>)=>{if(editing)return;e.preventDefault();const block=parseTsv(e.clipboardData.getData('text/plain'));if(!block.length)return;
  const needed=focus.r+block.length;if(needed>rows.length&&sheet.rows.length+(needed-rows.length)>MAX_ROWS){setNote('That paste would go past '+MAX_ROWS.toLocaleString()+' rows. Nothing was pasted.');return}
  const wide=focus.c+Math.max(...block.map(l=>l.length))>order.length;
  if(wide)setNote('Some pasted columns fall past the last column and were not pasted.');
  const hitsProtected=block.some(l=>l.some((_,j)=>protectedAt(focus.c+j)));if(hitsProtected)setNote('Cells in '+[...protectedCols].map(i=>sheet.headers[i]).join(', ')+' are set by LYNX and were left as they were.');
  p.onAction({kind:'paste',at:{...focus},block},'Paste '+block.length+'×'+Math.max(...block.map(l=>l.length)));
  setAnchor(focus);setFocus(clamp({r:focus.r+block.length-1,c:focus.c+Math.max(...block.map(l=>l.length))-1}));
 };
 const onCopy=(e:React.ClipboardEvent<HTMLDivElement>)=>{if(editing)return;e.preventDefault();e.clipboardData.setData('text/plain',copy())};
 const onCut=(e:React.ClipboardEvent<HTMLDivElement>)=>{if(editing)return;e.preventDefault();e.clipboardData.setData('text/plain',copy());clearSel('Cut')};
 const startResize=(c:number,ev:React.PointerEvent)=>{ev.preventDefault();ev.stopPropagation();const x0=ev.clientX,w0=width(c);const mv=(m:PointerEvent)=>p.onWidth(order[c],Math.max(48,Math.min(640,w0+m.clientX-x0)));const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up)};window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up)};
 const autoSize=(c:number)=>{const col=order[c];let n=text(sheet.headers[col]).length;for(const r of rows.slice(0,400))n=Math.max(n,text(sheet.rows[r]?.[col]).length);p.onWidth(col,Math.max(60,Math.min(480,n*7+28)))};
 const sel=(r:number,c:number)=>inRect(rect,r,c);
 const headerCell=(c:number)=>{const col=order[c],on=p.sort?.col===col,colSelected=rect.r0===0&&rect.r1===maxR&&c>=rect.c0&&c<=rect.c1;
  return <div key={col} role="columnheader" aria-sort={on?(p.sort!.dir===1?'ascending':'descending'):'none'} className={'absolute top-0 border-b border-r border-border select-none '+(colSelected?'bg-indigo-100 dark:bg-indigo-950/60':'bg-muted')} style={{left:lefts[c],width:width(c),height:HEAD_H}}
   draggable onDragStart={()=>setDragCol(c)} onDragOver={e=>e.preventDefault()} onDrop={()=>{if(dragCol!=null&&dragCol!==c){const o=[...order];const [m]=o.splice(dragCol,1);o.splice(c,0,m);p.onOrder(o)}setDragCol(null)}}>
   <button type="button" className="block w-full text-center text-[10px] font-bold text-muted-foreground" style={{height:20}} aria-label={'Select column '+colLetter(c)} onClick={e=>{if(e.shiftKey){setFocus({r:maxR,c})}else{setAnchor({r:0,c});setFocus({r:maxR,c})}box.current?.focus({preventScroll:true})}}>{colLetter(c)}</button>
   <button type="button" className="flex w-full items-center gap-1 px-2 text-left text-xs font-semibold" style={{height:HEAD_H-20}} aria-label={'Sort by '+(sheet.headers[col]||'column '+colLetter(c))+(on?(p.sort!.dir===1?', sorted A to Z':', sorted Z to A'):'')} onClick={()=>p.onSort(col)}><span className="truncate">{sheet.headers[col]||'Column '+colLetter(c)}</span>{protectedCols.has(col)&&<span title="Set by LYNX" aria-hidden="true">🔒</span>}<span aria-hidden="true" className="ml-auto text-muted-foreground">{on?(p.sort!.dir===1?'↑':'↓'):'↕'}</span></button>
   <span role="separator" aria-orientation="vertical" aria-label={'Resize column '+colLetter(c)} className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-indigo-400" onPointerDown={ev=>startResize(c,ev)} onDoubleClick={()=>autoSize(c)}/>
  </div>};
const view=<div className={full?'fixed inset-3 z-[1000] flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 shadow-2xl':'flex flex-col gap-2'} data-coe-grid>
  <div className="flex flex-wrap items-center gap-2">
   <span className="min-w-14 rounded-lg border border-border bg-muted px-2 py-1.5 text-center font-mono text-xs" aria-label="Active cell">{rows.length?cellName(focus):'—'}</span>
   <span className="text-xs italic text-muted-foreground" aria-hidden="true">value</span>
   <label className="sr-only" htmlFor="coe-grid-bar">Value of {rows.length?cellName(focus):'the selected cell'}</label>
   <input id="coe-grid-bar" className="min-w-40 flex-1 rounded-lg border border-border bg-card px-2 py-1.5 text-sm" value={bar} disabled={!rows.length||protectedAt(focus.c)} onChange={e=>setBar(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();commit(bar,{r:focus.r+1,c:focus.c})}if(e.key==='Escape'){setBar(cur);box.current?.focus({preventScroll:true})}}} onBlur={()=>{if(bar!==cur&&!editing)commit(bar)}}/>
   {p.toolbar}
   <button type="button" className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold" onClick={()=>setFull(f=>!f)} aria-pressed={full}>{full?'Restore workspace':'⤢ Expand'}</button>
  </div>
  {note&&<p role="status" className="text-xs text-amber-800 dark:text-amber-200">{note} <button type="button" className="underline" onClick={()=>setNote('')}>Dismiss</button></p>}
  <div ref={box} tabIndex={0} role="grid" aria-label="Spreadsheet" aria-rowcount={rows.length+1} aria-colcount={order.length} aria-multiselectable="true"
   className={'relative select-none overflow-auto rounded-xl border border-border bg-card outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 '+(full?'flex-1':'h-[480px]')}
   onScroll={e=>{lastTop.current=e.currentTarget.scrollTop;setScroll({top:e.currentTarget.scrollTop,height:e.currentTarget.clientHeight})}} onKeyDown={onKey} onPaste={onPaste} onCopy={onCopy} onCut={onCut}
   onMouseUp={()=>setDragSel(false)} onMouseLeave={()=>setDragSel(false)}>
   <div style={{height:HEAD_H+rows.length*ROW_H,width:total,position:'relative'}}>
    <div role="row" className="sticky top-0 z-20" style={{height:HEAD_H,width:total}}>
     <div className="sticky left-0 z-30 flex" style={{width:KEEP_W+NUM_W,height:HEAD_H}}>
      <div className="flex items-end border-b border-r border-border bg-muted px-1 pb-1 text-[10px] font-bold text-muted-foreground" style={{width:KEEP_W,height:HEAD_H}}>Keep</div>
      <button type="button" aria-label="Select all" className="border-b border-r border-border bg-muted text-[10px] text-muted-foreground" style={{width:NUM_W,height:HEAD_H}} onClick={()=>{selectAll();box.current?.focus({preventScroll:true})}}>◢</button>
     </div>
     {order.map((_,c)=>headerCell(c))}
    </div>
    {rows.slice(first,last).map((d,i)=>{const r=first+i,off=excluded.has(d),rowSel=rect.c0===0&&rect.c1===maxC&&r>=rect.r0&&r<=rect.r1;
     return <div key={d} role="row" aria-rowindex={r+2} className={'absolute left-0 '+(off?'opacity-40 line-through':flagged.has(d)?'bg-amber-50 dark:bg-amber-950/30':'')} style={{top:HEAD_H+r*ROW_H,height:ROW_H,width:total}}>
      <div className="sticky left-0 z-10 flex" style={{width:KEEP_W+NUM_W,height:ROW_H}}>
       <div className="flex items-center justify-center border-b border-r border-border bg-card" style={{width:KEEP_W,height:ROW_H}}><input type="checkbox" aria-label={'Keep row '+(d+1)} checked={!off} onChange={()=>p.onAction({kind:'toggleKeep',rows:[d],keep:off},off?'Restore row':'Exclude row')}/></div>
       <button type="button" tabIndex={-1} aria-label={'Select row '+(r+1)} className={'border-b border-r border-border pr-2 text-right text-[11px] '+(rowSel?'bg-indigo-100 dark:bg-indigo-950/60':'bg-muted text-muted-foreground')} style={{width:NUM_W,height:ROW_H}} onClick={e=>{if(e.shiftKey)setFocus({r,c:maxC});else{setAnchor({r,c:0});setFocus({r,c:maxC})}box.current?.focus({preventScroll:true})}}>{r+1}</button>
      </div>
      {order.map((col,c)=>{const v=text(sheet.rows[d]?.[col]),isFocus=focus.r===r&&focus.c===c,isSel=sel(r,c);const src=sheet.headers[col]==='Source';
       return <div key={col} role="gridcell" aria-selected={isSel} className={'absolute overflow-hidden text-ellipsis whitespace-nowrap border-b border-r border-border px-2 text-xs leading-[30px] '+(isSel?'bg-indigo-50 dark:bg-indigo-950/40 ':'')+(isFocus?'outline outline-2 -outline-offset-2 outline-indigo-600 ':'')+(protectedCols.has(col)?'text-muted-foreground':'')} style={{left:lefts[c],top:0,width:width(c),height:ROW_H}}
        onMouseDown={e=>{if(e.button!==0)return;box.current?.focus({preventScroll:true});if(e.shiftKey)setFocus({r,c});else{setAnchor({r,c});setFocus({r,c})}setDragSel(true)}} onMouseEnter={()=>{if(dragSel)setFocus({r,c})}} onDoubleClick={()=>{setAnchor({r,c});setFocus({r,c});setTimeout(()=>startEdit(),0)}}>
        {isFocus&&editing?<input ref={editRef} autoFocus onFocus={e=>{const n=e.currentTarget.value.length;e.currentTarget.setSelectionRange(n,n)}} aria-label={'Edit '+cellName({r,c})} className="absolute inset-0 w-full border-0 bg-card px-2 text-xs outline-none" value={editing.value} onChange={e=>setEditing({value:e.target.value})} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();commit(editing.value,{r:r+(e.shiftKey?-1:1),c})}else if(e.key==='Tab'){e.preventDefault();commit(editing.value,{r,c:c+(e.shiftKey?-1:1)})}else if(e.key==='Escape'){setEditing(null);box.current?.focus({preventScroll:true})}}} onBlur={()=>{if(editing)commit(editing.value)}}/>
        :src&&v?<span className={'rounded-full px-2 py-0.5 text-[11px] font-semibold '+(v==='Seamless API'?'bg-amber-100 text-amber-900':'bg-emerald-100 text-emerald-900')}>{SOURCE_LABEL[v]??v}</span>:v}
       </div>})}
     </div>})}
    {!rows.length&&<p className="absolute left-4 text-xs text-muted-foreground" style={{top:HEAD_H+10}}>{sheet.rows.length?'No rows match the filters.':'No rows yet. Paste cells (Ctrl+V), import a file or add rows.'}</p>}
   </div>
  </div>
  <p className="text-[11px] text-muted-foreground">Click or drag to select · Shift+click extends · Ctrl+C/V/X copy, paste, cut · Ctrl+Z/Y undo, redo · Ctrl+D/R fill down, right · Ctrl+F/H find, replace · Enter or F2 edits · Delete clears. Values only, no formulas.</p>
 </div>;
 return full?createPortal(<div className="fixed inset-0 z-[1000] bg-black/20">{view}</div>,document.querySelector('.og-shell')??document.body):view;
}
