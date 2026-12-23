import {forwardRef,useEffect,useImperativeHandle,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent as ReactKeyboardEvent,type ReactNode} from 'react';
import {colLetter,cellIssue,cellName,rectOf,inRect,type Pos,type Rect} from '../operations/coe-grid-model';
import {SOURCE_LABEL,type Cell,type Sheet} from '../operations/coe-cleaner-model';

export const ROW_H=33;
const HEAD_H=33,NUM_W=44,TICK_W=42,EDGE=NUM_W+TICK_W,OVERSCAN=10;
/** Read-only columns LYNX adds after the list's own columns, such as saved contacts per company. */
export type ExtraColumn={id:string;header:string;width:number;cell:(row:number)=>ReactNode};
export type GridHandle={focus:()=>void;select:(rect:Rect)=>void;edit:()=>void};
type Props={
 sheet:Sheet;rows:readonly number[];order:readonly number[];widths:Record<number,number>;frozen:number;extras?:readonly ExtraColumn[];
 excluded:ReadonlySet<number>;flags:ReadonlyMap<number,string[]>;duplicates?:ReadonlySet<number>;checked:ReadonlySet<number>;protectedCols:ReadonlySet<number>;readOnly:boolean;ghost:boolean;
 sort:{col:number;dir:1|-1}|null;empty:ReactNode;
 /** Row `rows.length` and later are the blank rows shown under the list. */
 onEdit:(at:Pos,value:string)=>void;onClear:()=>void;onFill:(dir:'down'|'right')=>void;onCopy:()=>string;onPaste:(text:string,at:Pos)=>void;onCut:()=>void;
 onUndo:()=>void;onRedo:()=>void;onFind:()=>void;onSave:()=>void;onSelection:(focus:Pos,rect:Rect)=>void;onMenu:(x:number,y:number)=>void;onColumnMenu:(col:number,x:number,y:number)=>void;
 onOrder:(order:number[])=>void;onWidth:(col:number,w:number)=>void;onCheck:(rows:number[],on:boolean)=>void;onNote:(text:string)=>void;
};
const text=(v:Cell|undefined)=>String(v??'');
const WIDE:Record<string,number>={Company:230,'Company Name':230,Website:170,Title:190,'Email 1':230,'Email 2':200,'LinkedIn URL':220,Source:104,Notes:260};
/** On a narrower screen the columns up to the added ones shrink to stay in view, but not below this. */
const SNUG=.62,LEAST:Record<string,number>={Source:92,'Contact Phone 1':116};

/** The COE spreadsheet, shared by company lists and contact lists. It draws only the rows in
 * view, keeps headers and identification columns in place, and changes nothing itself: every
 * edit is reported to the editor. */
export const CoeGrid=forwardRef<GridHandle,Props>(function CoeGrid(p,ref){
 const {sheet,rows,order,widths,flags,protectedCols}=p,extras=p.extras||[];
 const box=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null);
 const [view,setView]=useState({top:0,height:480,width:0});
 const [anchor,setAnchor]=useState<Pos>({r:0,c:0}),[focus,setFocus]=useState<Pos>({r:0,c:0});
 const [editing,setEditing]=useState<string|null>(null),[drag,setDrag]=useState<number|null>(null),[over,setOver]=useState<number|null>(null);
 const selecting=useRef(false),lastCheck=useRef<number|null>(null);
 const rect=useMemo(()=>rectOf(anchor,focus),[anchor,focus]);
 const blank=!p.ghost?0:Math.max(1,Math.ceil((view.height-HEAD_H)/ROW_H)-rows.length);
 const count=rows.length+blank,maxR=Math.max(0,count-1),maxC=Math.max(0,order.length-1),frozen=Math.min(p.frozen,order.length);
 const clamp=(x:Pos):Pos=>({r:Math.min(Math.max(0,x.r),maxR),c:Math.min(Math.max(0,x.c),maxC)});

 const {cols,lefts,total}=useMemo(()=>{
  const base=[...order.map(c=>({w:widths[c]??WIDE[sheet.headers[c]]??145,own:widths[c]!==undefined})),...extras.map(e=>({w:e.width,own:true}))];
  // The added columns stand right after Source where a list has one, otherwise at the end.
  const source=order.findIndex(c=>sheet.headers[c]==='Source'),at=source<0?order.length:Math.max(source+1,frozen),room=view.width-EDGE-1;
  if(view.width&&extras.length&&source>=0){const lead=base.slice(0,at),fixed=[...lead.filter(b=>b.own),...base.slice(order.length)].reduce((n,b)=>n+b.w,0),wish=lead.reduce((n,b)=>n+(b.own?0:b.w),0),k=wish?Math.max(SNUG,(room-fixed)/wish):1;
   if(k<1)lead.forEach((b,i)=>{if(!b.own)b.w=Math.max(LEAST[sheet.headers[order[i]]]||0,Math.floor(b.w*k))})}
  // A narrow list fills the sheet; a column the person sized keeps its size.
  const spare=view.width-EDGE-base.reduce((n,b)=>n+b.w,0),free=base.filter(b=>!b.own).length;
  const cols=base.map(b=>spare>0&&free&&!b.own?b.w+Math.floor(spare/free):b.w),lefts:number[]=[];let x=EDGE;
  const seq=[...order.keys()];seq.splice(at,0,...extras.map((_,i)=>order.length+i));
  for(const i of seq){lefts[i]=x;x+=cols[i]}
  return {cols,lefts,total:x};
 },[order,widths,sheet.headers,extras,view.width,frozen]);

 useLayoutEffect(()=>{const el=box.current;if(!el)return;const measure=()=>setView(v=>({...v,height:el.clientHeight,width:el.clientWidth}));measure();const ro=new ResizeObserver(measure);ro.observe(el);return()=>ro.disconnect()},[]);
 useLayoutEffect(()=>{p.onSelection(focus,rect)},[rect]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(focus.r>maxR||focus.c>maxC||anchor.r>maxR||anchor.c>maxC){setFocus(clamp(focus));setAnchor(clamp(anchor))}},[maxR,maxC]);// eslint-disable-line react-hooks/exhaustive-deps
 useLayoutEffect(()=>{if(editing!==null&&document.activeElement!==input.current)input.current?.focus({preventScroll:true})},[editing]);

 const refocus=()=>box.current?.focus({preventScroll:true});
 const reveal=(x:Pos)=>{const el=box.current;if(!el)return;
  const top=x.r*ROW_H,room=el.clientHeight-HEAD_H;
  if(top<el.scrollTop)el.scrollTop=top;else if(top+ROW_H>el.scrollTop+room)el.scrollTop=top+ROW_H-room;
  if(x.c<frozen)return;const edge=frozen?lefts[frozen-1]+cols[frozen-1]:EDGE,l=lefts[x.c],r=l+cols[x.c];
  if(l-edge<el.scrollLeft)el.scrollLeft=l-edge;else if(r>el.scrollLeft+el.clientWidth)el.scrollLeft=r-el.clientWidth};
 const move=(x:Pos,extend=false)=>{const n=clamp(x);setFocus(n);if(!extend)setAnchor(n);reveal(n)};
 useImperativeHandle(ref,()=>({focus:refocus,select:r=>{setAnchor(clamp({r:r.r0,c:r.c0}));setFocus(clamp({r:r.r1,c:r.c1}))},edit:()=>startEdit()}));

 const value=(at:Pos)=>rows[at.r]!=null?text(sheet.rows[rows[at.r]]?.[order[at.c]]):'';
 const locked=(c:number)=>p.readOnly||protectedCols.has(order[c]);
 const startEdit=(initial?:string)=>{if(!order.length)return;if(p.readOnly){p.onNote('This list is read only.');return}if(locked(focus.c)){p.onNote(sheet.headers[order[focus.c]]+' is set by LYNX and cannot be edited.');return}open.current=true;setEditing(initial??value(focus))};
 // Moving the focus out of the cell fires blur before React renders again, so an edit ends once: saved or cancelled.
 const open=useRef(false);
 const end=(save:boolean)=>{if(!open.current)return;open.current=false;const v=editing;setEditing(null);if(save&&v!==null&&v!==value(focus))p.onEdit(focus,v)};
 const commit=(next?:Pos)=>{end(true);if(next)move(next);refocus()};
 const selectAll=()=>{setAnchor({r:0,c:0});setFocus({r:Math.max(0,rows.length-1),c:maxC})};
 const onKey=(e:ReactKeyboardEvent<HTMLDivElement>)=>{
  if(editing!==null||e.target!==e.currentTarget)return;
  const mod=e.ctrlKey||e.metaKey,k=e.key.length===1?e.key.toLowerCase():e.key,done=()=>{e.preventDefault();e.stopPropagation()};
  if(mod){
   if(k==='z'){done();if(e.shiftKey)p.onRedo();else p.onUndo()}
   else if(k==='y'){done();p.onRedo()}
   else if(k==='a'){done();selectAll()}
   else if(k==='f'||k==='h'){done();p.onFind()}
   else if(k==='d'){done();p.onFill('down')}
   else if(k==='r'&&!e.shiftKey){done();p.onFill('right')}
   else if(k==='s'){done();p.onSave()}
   else if(k==='Home'){done();move({r:0,c:0},e.shiftKey)}
   else if(k==='End'){done();move({r:Math.max(0,rows.length-1),c:maxC},e.shiftKey)}
   else if(k==='ArrowDown'||k==='ArrowUp'){done();move({r:k==='ArrowUp'?0:Math.max(0,rows.length-1),c:focus.c},e.shiftKey)}
   else if(k==='ArrowRight'||k==='ArrowLeft'){done();move({r:focus.r,c:k==='ArrowLeft'?0:maxC},e.shiftKey)}
   return;
  }
  const step=(dr:number,dc:number)=>{done();move({r:focus.r+dr,c:focus.c+dc},e.shiftKey)},page=Math.max(1,Math.floor((view.height-HEAD_H)/ROW_H)-1);
  if(k==='ArrowDown')return step(1,0);if(k==='ArrowUp')return step(-1,0);if(k==='ArrowRight')return step(0,1);if(k==='ArrowLeft')return step(0,-1);
  if(k==='PageDown')return step(page,0);if(k==='PageUp')return step(-page,0);
  if(k==='Home'){done();move({r:focus.r,c:0},e.shiftKey);return}if(k==='End'){done();move({r:focus.r,c:maxC},e.shiftKey);return}
  if(k==='Tab'){done();move({r:focus.r,c:focus.c+(e.shiftKey?-1:1)});return}
  if(k==='Enter'){done();move({r:focus.r+(e.shiftKey?-1:1),c:focus.c});return}
  if(k==='F2'){done();startEdit();return}
  if(k==='Delete'){done();p.onClear();return}
  if(k==='Backspace'){done();if(rect.r0===rect.r1&&rect.c0===rect.c1)startEdit('');else p.onClear();return}
  if(k==='ContextMenu'||(k==='F10'&&e.shiftKey)){done();const r=e.currentTarget.querySelector('.cx-c.focus')?.getBoundingClientRect();p.onMenu(r?r.left+12:200,r?r.bottom:200);return}
  if(e.key.length===1&&!e.altKey){done();startEdit(e.key)}
 };
 const clip=(fn:(e:React.ClipboardEvent<HTMLDivElement>)=>void)=>(e:React.ClipboardEvent<HTMLDivElement>)=>{if(editing!==null||e.target!==e.currentTarget)return;e.preventDefault();fn(e)};
 const resize=(c:number,ev:React.PointerEvent)=>{ev.preventDefault();ev.stopPropagation();const x0=ev.clientX,w0=cols[c],col=order[c];
  const mv=(m:PointerEvent)=>p.onWidth(col,Math.max(48,Math.min(640,Math.round(w0+m.clientX-x0)))),up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up)};
  window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up)};
 const fit=(c:number)=>{const col=order[c];let n=text(sheet.headers[col]).length+4;for(const r of rows.slice(0,1000))n=Math.max(n,text(sheet.rows[r]?.[col]).length);p.onWidth(col,Math.max(60,Math.min(480,Math.round(n*6.9+26))))};
 const pickColumn=(c:number,extend:boolean)=>{const end=Math.max(0,rows.length-1);if(extend){setFocus({r:end,c})}else{setAnchor({r:0,c});setFocus({r:end,c})}refocus()};
 const pickRow=(r:number,extend:boolean)=>{if(extend)setFocus({r,c:maxC});else{setAnchor({r,c:0});setFocus({r,c:maxC})}refocus()};
 const check=(r:number,on:boolean,extend:boolean)=>{const from=extend&&lastCheck.current!=null?lastCheck.current:r;lastCheck.current=r;p.onCheck(rows.slice(Math.min(from,r),Math.max(from,r)+1) as number[],on)};

 const first=Math.max(0,Math.floor(view.top/ROW_H)-OVERSCAN),last=Math.min(count,Math.ceil((view.top+view.height)/ROW_H)+OVERSCAN);
 const wholeRow=(r:number)=>rect.c0===0&&rect.c1===maxC&&r>=rect.r0&&r<=rect.r1;
 const allChecked=rows.length>0&&rows.every(r=>p.checked.has(r)),frozenW=frozen?lefts[frozen-1]+cols[frozen-1]:EDGE;

 const header=(c:number)=>{const col=order[c],on=p.sort?.col===col,name=sheet.headers[col]||'Column '+colLetter(c);
  return <div key={col} role="columnheader" aria-sort={on?(p.sort!.dir===1?'ascending':'descending'):'none'} className={'cx-h'+(c>=rect.c0&&c<=rect.c1?' mark':'')+(over===c&&drag!==null&&drag!==c?' drop':'')} style={{left:lefts[c],width:cols[c]}} draggable
   onDragStart={e=>{e.dataTransfer.effectAllowed='move';setDrag(c)}} onDragOver={e=>{if(drag!==null){e.preventDefault();setOver(c)}}} onDragEnd={()=>{setDrag(null);setOver(null)}}
   onDrop={e=>{e.preventDefault();if(drag!==null&&drag!==c){const o=[...order];const [m]=o.splice(drag,1);o.splice(c,0,m);p.onOrder(o)}setDrag(null);setOver(null)}}
   onContextMenu={e=>{e.preventDefault();p.onColumnMenu(col,e.clientX,e.clientY)}}>
   <button type="button" className="pick" title={name+(protectedCols.has(col)?' · set by LYNX':'')} aria-label={'Select column '+colLetter(c)+', '+name} onClick={e=>pickColumn(c,e.shiftKey)}><i aria-hidden="true">{colLetter(c)}</i><span>{name}</span></button>
   <button type="button" className="open" aria-haspopup="menu" aria-label={'Sort and filter '+name} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();p.onColumnMenu(col,r.left,r.bottom+2)}}>{on?(p.sort!.dir===1?'▲':'▼'):'▾'}</button>
   <span className="grip" role="separator" aria-orientation="vertical" aria-label={'Resize '+name} onPointerDown={e=>resize(c,e)} onDoubleClick={()=>fit(c)} draggable onDragStart={e=>{e.preventDefault();e.stopPropagation()}}/>
  </div>};
 const cell=(d:number|undefined,r:number,c:number)=>{
  const col=order[c],v=d===undefined?'':text(sheet.rows[d]?.[col]),isFocus=focus.r===r&&focus.c===c,sel=inRect(rect,r,c),h=sheet.headers[col],issue=v?cellIssue(h,v):'';
  return <span key={col} role="gridcell" aria-selected={sel} aria-colindex={c+1} title={issue||(v.length>18?v:undefined)}
   className={'cx-c'+(c===0?' main':'')+(c===frozen-1?' last':'')+(protectedCols.has(col)?' set':'')+(issue?' issue':'')+(sel?' mark':'')+(isFocus?' focus':'')} style={{left:lefts[c],width:cols[c]}}
   onMouseDown={e=>{if(e.button===2){if(!sel){setAnchor({r,c});setFocus({r,c})}return}if(e.button!==0||(isFocus&&editing!==null))return;e.preventDefault();if(editing!==null)commit();refocus();if(e.shiftKey)setFocus({r,c});else{setAnchor({r,c});setFocus({r,c})}selecting.current=true}}
   onMouseEnter={()=>{if(selecting.current)setFocus({r,c})}} onDoubleClick={()=>{if(editing===null)startEdit()}}>
   {isFocus&&editing!==null?<input ref={input} className="cx-celledit" aria-label={'Edit '+cellName({r,c})} value={editing} maxLength={500} onFocus={e=>{const n=e.currentTarget.value.length;e.currentTarget.setSelectionRange(n,n)}} onChange={e=>setEditing(e.target.value)}
     onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();commit({r:r+(e.shiftKey?-1:1),c})}else if(e.key==='Tab'){e.preventDefault();commit({r,c:c+(e.shiftKey?-1:1)})}else if(e.key==='Escape'){e.preventDefault();end(false);refocus()}}} onBlur={()=>end(true)}/>
   :h==='Source'&&v?<span className={'cx-badge'+(v==='COE Master'?' ours':'')}>{SOURCE_LABEL[v]??v}</span>:v}
  </span>};

 return <div ref={box} className="cx-grid" tabIndex={0} role="grid" aria-label="Spreadsheet" aria-rowcount={rows.length+1} aria-colcount={order.length+extras.length} aria-multiselectable="true" aria-readonly={p.readOnly} data-coe-grid
  onScroll={e=>{const el=e.currentTarget;setView(v=>v.top===el.scrollTop?v:{...v,top:el.scrollTop})}} onKeyDown={onKey} onPaste={clip(e=>p.onPaste(e.clipboardData.getData('text/plain'),{r:rect.r0,c:rect.c0}))} onCopy={clip(e=>e.clipboardData.setData('text/plain',p.onCopy()))} onCut={clip(e=>{e.clipboardData.setData('text/plain',p.onCopy());p.onCut()})}
  onMouseUp={()=>{selecting.current=false}} onMouseLeave={()=>{selecting.current=false}} onContextMenu={e=>{if((e.target as Element).closest('[role=gridcell],.num')){e.preventDefault();p.onMenu(e.clientX,e.clientY)}}}>
  <div role="presentation" style={{position:'relative',height:HEAD_H+count*ROW_H,width:Math.max(total,view.width)}}>
   <div role="row" aria-rowindex={1} className="cx-head" style={{height:HEAD_H,width:total}}>
    <div role="presentation" className="cx-frozen" style={{width:frozenW,zIndex:30}}>
     <button type="button" className="cx-h num" style={{left:0,border:0}} aria-label="Select all cells" onClick={()=>{selectAll();refocus()}}>#</button>
     <span className="cx-h tick" style={{left:NUM_W,width:TICK_W}}><input type="checkbox" aria-label="Tick all visible rows" checked={allChecked} disabled={!rows.length} onChange={()=>p.onCheck([...rows],!allChecked)} style={{accentColor:'var(--cx-accent)',width:15,height:15}}/></span>
     {order.slice(0,frozen).map((_,c)=>header(c))}
    </div>
    {order.slice(frozen).map((_,i)=>header(i+frozen))}
    {extras.map((x,i)=><div key={x.id} role="columnheader" className="cx-h plain" style={{left:lefts[order.length+i],width:cols[order.length+i]}}>{x.header}</div>)}
   </div>
   {Array.from({length:Math.max(0,last-first)},(_,i)=>{const r=first+i,d=rows[r],why=d===undefined?undefined:flags.get(d),ticked=d!==undefined&&p.checked.has(d);
    return <div key={d===undefined?'blank'+r:d} role="row" aria-rowindex={r+2} className={'cx-row'+(ticked||wholeRow(r)?' on':'')+(d!==undefined&&p.excluded.has(d)?' off':'')+(d!==undefined&&p.duplicates?.has(d)?' dup':'')} style={{top:HEAD_H+r*ROW_H,height:ROW_H,width:total}}>
     <div role="presentation" className="cx-frozen" style={{width:frozenW}}>
      <span role="rowheader" className={'cx-c num'+(why?' flag':'')} style={{left:0}} title={why?.join(' · ')} aria-label={'Row '+(r+1)+(why?', '+why.join(', '):'')} onMouseDown={e=>{if(e.button===2&&wholeRow(r))return;e.preventDefault();pickRow(r,e.shiftKey)}}>{r+1}{why?' !':''}</span>
      <span className="cx-c tick" style={{left:NUM_W,width:TICK_W}}>{d!==undefined&&<input type="checkbox" aria-label={'Tick row '+(r+1)} checked={ticked} onChange={()=>{}} onClick={e=>check(r,!ticked,e.shiftKey)}/>}</span>
      {order.slice(0,frozen).map((_,c)=>cell(d,r,c))}
     </div>
     {order.slice(frozen).map((_,c)=>cell(d,r,c+frozen))}
     {extras.map((x,n)=><span key={x.id} role="gridcell" aria-readonly="true" className="cx-c set" style={{left:lefts[order.length+n],width:cols[order.length+n]}}>{d===undefined?null:x.cell(d)}</span>)}
    </div>})}
   {!rows.length&&p.empty&&<div className="cx-gridempty" style={{top:0,transform:'translateY('+ROW_H*(p.ghost?1:0)+'px)',zIndex:12,background:'var(--cx-paper)'}}>{p.empty}</div>}
  </div>
 </div>;
});
