import {useEffect,useLayoutEffect,useRef,type ReactNode} from 'react';
import {createPortal} from 'react-dom';

const host=()=>document.querySelector('.og-shell')||document.body;
const FOCUSABLE='button:not(:disabled),a[href],input:not(:disabled):not([type=hidden]),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';
export const clock=(iso:string)=>new Date(iso).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
export const dayTime=(iso:string)=>new Date(iso).toLocaleString([], {day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
export const fileName=(name:string,fallback='list')=>name.replace(/[^A-Za-z0-9 ._&()-]+/g,'').trim()||fallback;
export function saveFile(name:string,parts:BlobPart[],type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(parts,{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000);
}

/** The one COE dialog: keeps focus inside, closes on Esc, and returns focus where it was. */
export function Dialog({title,label,subtitle,wide,busy=false,onClose,children,mark}:{title:ReactNode;label:string;subtitle?:ReactNode;wide?:boolean;busy?:boolean;onClose:()=>void;children:ReactNode;mark?:Record<`data-${string}`,string>}){
 const root=useRef<HTMLDivElement>(null),close=useRef(onClose),locked=useRef(busy);close.current=onClose;locked.current=busy;
 useEffect(()=>{
  const before=document.activeElement as HTMLElement|null,el=root.current;
  if(el&&!el.contains(document.activeElement))(el.querySelector<HTMLElement>('[data-autofocus]')||el.querySelector<HTMLElement>('.cx-dialog'))?.focus();
  const top=()=>[...document.querySelectorAll('.cx-backdrop')].at(-1)===el;
  const key=(e:KeyboardEvent)=>{
   if(!top())return;
   if(e.key==='Escape'){e.stopPropagation();if(!locked.current)close.current();return}
   if(e.key!=='Tab'||!el)return;
   const items=[...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x=>x.offsetParent!==null);if(!items.length)return;
   const at=items.indexOf(document.activeElement as HTMLElement);
   if(e.shiftKey?at<=0:at===items.length-1||at<0){e.preventDefault();items[e.shiftKey?items.length-1:0].focus()}
  };
  window.addEventListener('keydown',key,true);
  return()=>{window.removeEventListener('keydown',key,true);if(before?.isConnected)before.focus({preventScroll:true})};
 },[]);
 return createPortal(<div ref={root} className="cx-backdrop" role="dialog" aria-modal="true" aria-label={label} {...mark} onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}>
  <div className={'cx-dialog'+(wide?' wide':'')} tabIndex={-1} style={{outline:'none'}}>
   <header><div style={{minWidth:0}}><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div><button type="button" className="cx-x" aria-label="Close" disabled={busy} onClick={onClose}>✕</button></header>
   {children}
  </div>
 </div>,host());
}

export type MenuItem={label:string;hint?:string;disabled?:boolean;run:()=>void}|'-'|{title:string};
/** A menu at a point, moved so that it always stays inside the window. */
export function FloatingMenu({x,y,items,label,onClose}:{x:number;y:number;items:MenuItem[];label:string;onClose:()=>void}){
 const ref=useRef<HTMLDivElement>(null),close=useRef(onClose);close.current=onClose;
 useLayoutEffect(()=>{const el=ref.current;if(!el)return;const r=el.getBoundingClientRect();
  el.style.left=Math.max(8,Math.min(x,window.innerWidth-r.width-8))+'px';el.style.top=Math.max(8,Math.min(y,window.innerHeight-r.height-8))+'px';
  el.querySelector<HTMLElement>('button:not(:disabled)')?.focus({preventScroll:true})},[x,y,items.length]);
 useEffect(()=>{
  const away=(e:Event)=>{if(!ref.current?.contains(e.target as Node))close.current()};
  const scroll=(e:Event)=>{if(!ref.current?.contains(e.target as Node))close.current()};
  window.addEventListener('pointerdown',away,true);window.addEventListener('resize',scroll);window.addEventListener('scroll',scroll,true);
  return()=>{window.removeEventListener('pointerdown',away,true);window.removeEventListener('resize',scroll);window.removeEventListener('scroll',scroll,true)};
 },[]);
 const step=(d:number)=>{const all=[...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled)')||[])];const at=all.indexOf(document.activeElement as HTMLElement);all[(at+d+all.length)%all.length]?.focus()};
 return createPortal(<div ref={ref} className="cx-menu" role="menu" aria-label={label} style={{left:x,top:y}} onContextMenu={e=>e.preventDefault()}
  onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();onClose()}else if(e.key==='ArrowDown'){e.preventDefault();step(1)}else if(e.key==='ArrowUp'){e.preventDefault();step(-1)}}}>
  {items.map((it,i)=>it==='-'?<hr key={i}/>:'title' in it?<div key={i} className="cx-menu-title">{it.title}</div>:<button key={i} type="button" role="menuitem" disabled={it.disabled} onClick={()=>{onClose();it.run()}}><span>{it.label}</span>{it.hint&&<kbd>{it.hint}</kbd>}</button>)}
 </div>,host());
}
