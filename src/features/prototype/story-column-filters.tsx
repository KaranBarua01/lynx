import {Children,isValidElement,useEffect,useMemo,useRef,useState,type ReactNode,type MouseEvent,type CSSProperties} from 'react'
import {useLocation} from 'react-router-dom'
import {isStoryPath} from './story-paths.ts'
import {columnFilterOptions,emptyColumnFilter,filterMode,filterTableRows,inferFilterKind,rangeFilter,relevantColumnValues,validColumnFilter,type ColumnFilter,type FilterColumn,type FilterValue} from './story-column-filter-model.ts'
import {registerSnapshotCsv,registerExportFilename} from './story-register-model.ts'
import './story-column-filters.css'

/** A Story-only opt-in for shared legacy components. Never stores values or changes access scope. */
export function useStoryFiltersEnabled(){return isStoryPath(useLocation().pathname)}
export function storyCellText(value:ReactNode):FilterValue{
 if(value==null||typeof value==='boolean')return null
 if(typeof value==='string'||typeof value==='number')return value
 if(isValidElement<{children?:ReactNode}>(value))return storyCellText(value.props.children)
 if(Array.isArray(value))return Children.toArray(value).map(storyCellText).filter(x=>x!=null&&x!=='').join(' ')
 return null
}
export const storyTextColumns=(headers:readonly string[]):FilterColumn[]=>headers.flatMap((label,i)=>!label.trim()||/^action(?:s)?$/i.test(label.trim())?[]:[{key:String(i),label}])
/** Client-side download only. Never requests records outside the caller's verified snapshot. */
export function downloadStoryCsv<T>(title:string,columns:readonly FilterColumn[],rows:readonly T[],get:(row:T,key:string)=>FilterValue,truncated=false){
 if(!columns.length||!rows.length)return
 const csv=registerSnapshotCsv(columns,rows,get)
 const blob=new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8;'})
 const url=URL.createObjectURL(blob),a=document.createElement('a')
 a.href=url;a.download=registerExportFilename(title,new Date().toISOString().slice(0,10),truncated);document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export function useStoryColumnFilters<T>(rows:readonly T[],columns:readonly FilterColumn[],get:(row:T,key:string)=>FilterValue,enabled=true){
 const [filters,setFilters]=useState<Record<string,ColumnFilter>>({}),[opened,setOpened]=useState<{key:string;anchor:DOMRect;trigger:HTMLButtonElement}|null>(null)
 // Filter only known columns and current authorized rows; never widen a server query.
 const active=useMemo(()=>Object.fromEntries(Object.entries(filters).filter(([key,f])=>columns.some(c=>c.key===key)&&validColumnFilter(f))),[columns,filters])
 const result=useMemo(()=>enabled?filterTableRows(rows,active,get):[...rows],[rows,active,get,enabled])
 const close=()=>{const trigger=opened?.trigger;setOpened(null);if(trigger?.isConnected)trigger.focus()}
 const clear=(key?:string)=>setFilters(old=>{if(!key)return {};const next={...old};delete next[key];return next})
 const column=enabled&&opened?columns.find(c=>c.key===opened.key):undefined
 const button=(key:string)=>{
  const c=columns.find(c=>c.key===key)
  if(!enabled||!c||c.filter==='none')return null
  return <button className="story-col-filter-trigger" type="button" title={'Filter '+c.label} aria-label={'Filter '+c.label} aria-haspopup="dialog" aria-pressed={!!active[key]} onClick={(e:MouseEvent<HTMLButtonElement>)=>{e.stopPropagation();setOpened({key,anchor:e.currentTarget.getBoundingClientRect(),trigger:e.currentTarget})}}><svg width="13" height="13" viewBox="0 0 24 24" fill={active[key]?'currentColor':'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg></button>
 }
 const activeKeys=enabled?Object.keys(active):[]
 const controls=enabled?<>{activeKeys.length>0&&<div className="story-col-filter-summary" aria-label="Active column filters"><span>{result.length} of {rows.length} rows · {activeKeys.length} {activeKeys.length===1?'column':'columns'} filtered</span>{activeKeys.map(k=><button key={k} type="button" title={'Clear '+columns.find(c=>c.key===k)?.label+' filter'} onClick={()=>clear(k)}>{columns.find(c=>c.key===k)?.label} ×</button>)}<button className="story-col-filter-clear" type="button" onClick={()=>clear()}>Clear all column filters</button></div>}{column&&opened&&<FilterMenu key={column.key} column={column} values={relevantColumnValues(rows,active,get,column.key)} previous={active[column.key]} anchor={opened.anchor} onClose={close} onClear={()=>{clear(column.key);close()}} onApply={f=>{setFilters(old=>({...old,[column.key]:f}));close()}}/>}</>:null
 const exportButton=(title:string,truncated=false)=>enabled?<div className="story-table-export"><button type="button" disabled={!result.length||!columns.length} title={truncated?'Download matching returned rows; source coverage is incomplete':'Download all matching rows, not just this page'} onClick={()=>downloadStoryCsv(title,columns,result,get,truncated)}>Export CSV{truncated?' (partial)':''}</button></div>:null
 return {rows:result,button,controls,exportButton,revision:filters,activeCount:activeKeys.length}
}
/** Every header uses the same compact, contextual list of actual distinct values. */
function FilterMenu({column,values,previous,anchor,onClose,onApply,onClear}:{column:FilterColumn;values:FilterValue[];previous?:ColumnFilter;anchor:DOMRect;onClose:()=>void;onApply:(f:ColumnFilter)=>void;onClear:()=>void}){
 const kind=inferFilterKind(column,values),options=columnFilterOptions(values,kind),availableKeys=new Set(options.map(x=>x.key))
 const mode=filterMode(column,kind,options.length)
 const [selected,setSelected]=useState<string[]>(()=>previous?.operator==='values'?previous.values.filter(key=>availableKeys.has(key)):[]),[search,setSearch]=useState('')
 const [text,setText]=useState(()=>previous?.operator==='contains'?previous.from:'')
 const [from,setFrom]=useState(()=>previous?.operator==='range'||previous?.operator==='atLeast'?previous.from:'')
 const [to,setTo]=useState(()=>previous?.operator==='range'?previous.to:previous?.operator==='atMost'?previous.from:'')
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const el=ref.current;if(!el)return;el.showModal();const r=el.getBoundingClientRect();el.style.left=Math.max(8,Math.min(anchor.left,window.innerWidth-r.width-8))+'px';el.style.top=Math.max(8,Math.min(anchor.bottom+6,window.innerHeight-r.height-8))+'px';return()=>{if(el.open)el.close()}},[anchor])
 const term=search.trim().toLowerCase(),matching=options.filter(x=>x.label.toLowerCase().includes(term)),shown=matching.slice(0,200)
 const available=selected.filter(key=>availableKeys.has(key)),chosen=new Set(available),allShown=shown.length>0&&shown.every(x=>chosen.has(x.key))
 const changeSelection=(keys:readonly string[],checked:boolean)=>setSelected(old=>{const next=new Set(old);for(const k of keys)if(checked)next.add(k);else next.delete(k);return [...next]})
 const style={left:8,top:8} as CSSProperties
 const shell=(body:ReactNode)=><dialog ref={ref} className="story-col-filter-menu" style={style} aria-label={'Filter '+column.label} onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget){const b=e.currentTarget.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)onClose()}}}>
  <div className="story-col-filter-head"><strong>{column.label}</strong><button type="button" aria-label="Close column filter" onClick={onClose}>×</button></div>{body}</dialog>
 if(mode==='contains')return shell(<form onSubmit={e=>{e.preventDefault();if(text.trim())onApply({operator:'contains',values:[],from:text.trim(),to:'',kind:'text'})}}>
  <label className="story-col-filter-field"><span>Contains</span><input autoFocus type="search" aria-label={column.label+' contains'} placeholder={'Type part of '+column.label.toLowerCase()+'…'} value={text} onChange={e=>setText(e.target.value)}/></label>
  <div className="story-col-filter-actions"><button type="button" onClick={onClear}>Clear filter</button><button className="story-col-filter-apply" type="submit" disabled={!text.trim()}>Apply filter</button></div></form>)
 if(mode==='range'){
  const type=kind==='date'?'date':kind==='number'?'number':'text',range=rangeFilter(kind,from,to)
  return shell(<form onSubmit={e=>{e.preventDefault();if(range)onApply(range)}}>
   <div className="story-col-filter-range"><label className="story-col-filter-field"><span>From</span><input autoFocus type={type} step="any" aria-label={column.label+' from'} value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="story-col-filter-field"><span>To</span><input type={type} step="any" aria-label={column.label+' to'} value={to} onChange={e=>setTo(e.target.value)}/></label></div>
   <small>Leave one side blank for "at least" or "at most".{kind==='time'?' Times use the shown clock format.':''}</small>
   <div className="story-col-filter-actions"><button type="button" onClick={onClear}>Clear filter</button><button className="story-col-filter-apply" type="submit" disabled={!range}>Apply filter</button></div></form>)
 }
 return shell(<>
  {options.length>8&&<label className="story-col-filter-field"><input autoFocus type="search" aria-label="Search values" placeholder={'Search '+column.label.toLowerCase()+'…'} value={search} onChange={e=>setSearch(e.target.value)}/></label>}
  {shown.length>1&&<label className="story-col-filter-choice story-col-filter-all"><input type="checkbox" checked={allShown} onChange={e=>changeSelection(shown.map(x=>x.key),e.target.checked)}/><span>Select all shown</span></label>}
  <div className="story-col-filter-values">{shown.map(x=><label className="story-col-filter-choice" key={x.key}><input type="checkbox" aria-label={x.label} checked={chosen.has(x.key)} onChange={e=>changeSelection([x.key],e.target.checked)}/><span>{x.label}</span><small aria-hidden="true">{x.count}</small></label>)}{!shown.length&&<p>{options.length?'No matching values.':'No values match the other filters.'}</p>}</div>
  {matching.length>shown.length&&<small>Showing {shown.length} of {matching.length} values. Search to narrow the list.</small>}
  {previous?.operator==='values'&&previous.values.some(key=>!availableKeys.has(key))&&<small>Some previous selections are unavailable under the current filters. Clear or apply a new selection.</small>}
  <div className="story-col-filter-actions"><button type="button" onClick={onClear}>Clear filter</button><button className="story-col-filter-apply" type="button" disabled={!available.length} onClick={()=>onApply({...emptyColumnFilter(kind),values:available})}>Apply filter</button></div>
 </>)
}
