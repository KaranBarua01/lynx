import {compareMeetingSlots,formatMeetingClock,formatMeetingWallDateTime,formatMeetingInstant} from '../../lib/meeting-time-display.ts'
import {useEffect,useMemo,useState,type ReactNode,type CSSProperties} from 'react'
import {ArrowDownUp,Columns3,GripVertical,Search,Download} from 'lucide-react'
import {useOgShell} from '../lynx-og/shell'
import {useOgLogoAppearance} from '../lynx-og/appearance'
import {ogStoragePrefix} from '../lynx-og/preview-client'
import {appearancePalette} from '../lynx-og/theme'
import {meetingStatusTone,semanticPalette,normalizeRegisterLayout,moveRegisterColumn,pinRegisterColumns,exportableColumns} from './story-register-model'
import {useStoryColumnFilters,downloadStoryCsv} from './story-column-filters'
import type {FilterKind,FilterMode} from './story-column-filter-model.ts'
import './story-workbench.css'
export type RegisterRow={id:string;[key:string]:string|number|null}
/** exportable:false keeps a column out of CSV downloads (for example prospect contact details or recordings). */
export type Column={key:string;label:string;width?:number;editable?:boolean;group?:string;filterKind?:FilterKind;filter?:FilterMode;exportable?:boolean}
export const PAGE_SIZES=[10,25,50,100,0] as const
type MeetingSchedule={dateKey:string;timeKey:string;clockKeys?:string[];wallDateTimeKeys?:string[];instantKeys?:Record<string,string>}
const meetingValue=(r:RegisterRow,key:string,s?:MeetingSchedule)=>!s?r[key]:key===s.timeKey||s.clockKeys?.includes(key)?formatMeetingClock(r[key]):s.wallDateTimeKeys?.includes(key)?formatMeetingWallDateTime(r[key]):s.instantKeys?.[key]?formatMeetingInstant(r[key],s.instantKeys[key]):r[key]
type BulkSelection={scope:string;limit:number;disabled?:boolean;eligible:(row:RegisterRow)=>boolean;onOpen:(rows:RegisterRow[])=>void}
type Props={actionWidth?:number;compact?:boolean;bulkSelection?:BulkSelection;meetingSchedule?:MeetingSchedule;title:string;description?:string;rows:RegisterRow[];columns:Column[];filterKey?:string;filterLabel?:string;action?:(r:RegisterRow)=>ReactNode;truncated?:boolean;initialHidden?:string[];layoutVersion?:string;customTools?:boolean;renderCell?:(r:RegisterRow,c:Column)=>ReactNode|undefined}
export function DenseRegister(props:Props){
 const identity=useOgShell()?.identity
 // No row contents, filters, contact information or auth tokens enter presentation storage.
 const scope=identity?.id?ogStoragePrefix+':register-layout-v1:'+JSON.stringify([identity.id,identity.role,props.title,props.layoutVersion??props.columns.map(c=>c.key).sort()]):null
 return <DenseRegisterView key={scope??'anonymous:'+props.title+':'+props.columns.map(c=>c.key).join(',')} {...props} storageKey={scope}/>
}
function DenseRegisterView({actionWidth=110,compact=false,title,description,rows,columns,filterKey,filterLabel='Filter',action,truncated=false,initialHidden=[],renderCell,meetingSchedule,storageKey,customTools=false,bulkSelection}:Props&{storageKey:string|null}){
 const keys=columns.map(c=>c.key)
 const [layout,setLayout]=useState(()=>{let raw:unknown=null;try{if(storageKey)raw=JSON.parse(localStorage.getItem(storageKey)||'null')}catch{/* optional browser storage */}return normalizeRegisterLayout(keys,initialHidden,raw)})
 const {hidden,widths,order}=layout
 const setHidden=(fn:(v:string[])=>string[])=>setLayout(v=>{const hidden=fn(v.hidden);return {...v,hidden,...(customTools?{pinned:(v.pinned??[]).filter(k=>!hidden.includes(k))}:{})}})
 const setWidths=(fn:(v:Record<string,number>)=>Record<string,number>)=>setLayout(v=>({...v,widths:fn(v.widths)}))
 const [dragging,setDragging]=useState<string|null>(null)
 const move=(from:string,to:string)=>setLayout(v=>({...v,order:moveRegisterColumn(v.order,from,to)}))
 const appearance=useOgLogoAppearance()
 const tones=useMemo(()=>{const p=appearancePalette(appearance);return semanticPalette(p.paper,p.text,p.isDark)},[appearance])
 useEffect(()=>{try{if(storageKey)localStorage.setItem(storageKey,JSON.stringify(layout))}catch{/* optional browser storage */}},[storageKey,layout])
 const [search,setSearch]=useState(''),[filter,setFilter]=useState('all'),[size,setSize]=useState(25),[page,setPage]=useState(0),[sort,setSort]=useState<{key:string;direction:1|-1}|null>(()=>meetingSchedule?{key:meetingSchedule.timeKey,direction:1}:null),[columnsOpen,setColumnsOpen]=useState(false)
 // The same safe display projection drives dropdown choices and export. Respect explicit
 // masks (for example, peer contact details), without extracting opaque editing widgets.
 const displayedValue=(r:RegisterRow,key:string)=>{
  const col=columns.find(c=>c.key===key),custom=col?renderCell?.(r,col):undefined
  return typeof custom==='string'||typeof custom==='number'?custom:meetingValue(r,key,meetingSchedule)
 }
 const term=search.trim().toLowerCase()
 const sourceRows=!term&&(!filterKey||filter==='all')?rows:rows.filter(r=>(!filterKey||filter==='all'||String(r[filterKey]??'Not recorded')===filter)&&(!term||columns.some(c=>String(displayedValue(r,c.key)??'').toLowerCase().includes(term))))
 const columnFilters=useStoryColumnFilters(sourceRows,columns,displayedValue)
 const ordered=order.map(key=>columns.find(c=>c.key===key)).filter((c):c is Column=>!!c)
 const pinned=customTools?(layout.pinned??[]).filter(k=>!hidden.includes(k)):[]
 const visibleKeys=pinRegisterColumns(ordered.filter(c=>!hidden.includes(c.key)).map(c=>c.key),pinned)
 const visible=visibleKeys.map(key=>ordered.find(c=>c.key===key)!)
 const totalWidth=visible.reduce((n,c)=>n+(widths[c.key]||c.width||130),(action?actionWidth:0)+(bulkSelection?44:0))
 const pinStyle=(key:string):CSSProperties|undefined=>pinned.includes(key)?{left:visible.slice(0,visible.findIndex(c=>c.key===key)).reduce((n,c)=>n+(widths[c.key]||c.width||130),bulkSelection?44:0)}:undefined
 const togglePin=(key:string)=>setLayout(v=>{const old=v.pinned??[];return {...v,pinned:old.includes(key)?old.filter(k=>k!==key):old.length<3&&!v.hidden.includes(key)?[...old,key]:old}})
 const groups=customTools?[...new Set(columns.map(c=>c.group||'Other'))]:[]
 const options=useMemo(()=>filterKey?[...new Set(rows.map(r=>String(r[filterKey]??'Not recorded')))].sort():[],[rows,filterKey])
 const result=useMemo(()=>{const list=columnFilters.rows
  return sort?[...list].sort((a,b)=>meetingSchedule&&(sort.key===meetingSchedule.dateKey||sort.key===meetingSchedule.timeKey)?compareMeetingSlots({date:a[meetingSchedule.dateKey],time:a[meetingSchedule.timeKey],id:a.id},{date:b[meetingSchedule.dateKey],time:b[meetingSchedule.timeKey],id:b.id},sort.direction):(typeof a[sort.key]==='number'&&typeof b[sort.key]==='number'?Number(a[sort.key])-Number(b[sort.key]):String(a[sort.key]??'').localeCompare(String(b[sort.key]??''),undefined,{numeric:true,sensitivity:'base'}))*sort.direction||a.id.localeCompare(b.id,undefined,{numeric:true})):list
 },[columnFilters.rows,sort,meetingSchedule])
 const exportRows=()=>downloadStoryCsv(title,exportableColumns(visible),result,displayedValue,truncated)
 const columnOption=(c:Column)=>{
  const i=ordered.findIndex(x=>x.key===c.key),isPinned=pinned.includes(c.key)
  return <div className="swb-column-option" key={c.key}><label><input type="checkbox" checked={!hidden.includes(c.key)} disabled={c.key===columns[0]?.key} onChange={e=>setHidden(v=>e.target.checked?v.filter(x=>x!==c.key):[...v,c.key])}/>{c.label}</label><div>{customTools&&<button type="button" aria-label={(isPinned?'Unpin ':'Pin ')+c.label} aria-pressed={isPinned} disabled={hidden.includes(c.key)||(!isPinned&&pinned.length>=3)} onClick={()=>togglePin(c.key)}>{isPinned?'Unpin':'Pin'}</button>}<button type="button" aria-label={'Move '+c.label+' earlier'} disabled={i===0} onClick={()=>move(c.key,ordered[i-1].key)}>↑</button><button type="button" aria-label={'Move '+c.label+' later'} disabled={i===ordered.length-1} onClick={()=>move(c.key,ordered[i+1].key)}>↓</button></div></div>
 }
 const pageSize=size||Math.max(1,result.length)
 const pages=Math.max(1,Math.ceil(result.length/pageSize)),current=Math.min(page,pages-1),start=current*pageSize
 useEffect(()=>setPage(0),[search,filter,size,sort,rows.length,columnFilters.revision])
 const [selectedIds,setSelectedIds]=useState<string[]>([])
 const selectionScope=bulkSelection?.scope
 useEffect(()=>setSelectedIds([]),[selectionScope,search,filter,columnFilters.revision])
 const selectable=bulkSelection?result.filter(bulkSelection.eligible):[]
 const selectedRows=selectable.filter(r=>selectedIds.includes(r.id)).slice(0,bulkSelection?.limit??0)
 const selectedSet=new Set(selectedRows.map(r=>r.id))
 const pageEligible=bulkSelection?result.slice(start,start+pageSize).filter(bulkSelection.eligible):[]
 const pageSelected=pageEligible.length>0&&pageEligible.every(r=>selectedSet.has(r.id))
 const toggleSelection=(ids:string[],checked:boolean)=>{
  if(!bulkSelection||bulkSelection.disabled)return
  setSelectedIds(old=>{const next=new Set(old.filter(id=>selectable.some(r=>r.id===id)));for(const id of ids){if(checked&&next.size<bulkSelection.limit)next.add(id);if(!checked)next.delete(id)}return [...next]})
 }
 const chooseSort=(key:string)=>setSort(s=>s?.key!==key?{key,direction:1}:s.direction===1?{key,direction:-1}:null)
 return <section className={'swb-register'+(compact?' swb-compact':'')} aria-label={title}>{compact?null:<div className="swb-register-head"><div><span className="p2-eyebrow">Operational register</span><h2>{title}</h2>{description&&<p>{description}</p>}</div><span className="swb-count">{result.length} records</span></div>}
 <div className="swb-toolbar"><label className="swb-search"><Search size={15}/><input aria-label={'Search '+title} placeholder="Search all columns…" value={search} onChange={e=>setSearch(e.target.value)}/></label>{filterKey&&<label>{filterLabel}<select aria-label={'Filter '+title} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">{filterLabel==='Filter'?'All statuses / types':'All'}</option>{options.map(v=><option key={v}>{v}</option>)}</select></label>}<label>Rows<select aria-label={'Rows per page — '+title} value={size} onChange={e=>setSize(Number(e.target.value))}>{PAGE_SIZES.map(n=><option key={n} value={n}>{n||'All'}</option>)}</select></label><button type="button" onClick={()=>setColumnsOpen(v=>!v)} aria-expanded={columnsOpen}><Columns3 size={15}/> Columns</button><button type="button" disabled={!result.length} onClick={exportRows} title={truncated?'Download matching returned rows and visible columns; source coverage is incomplete':'Download all matching rows, filtered and sorted as shown, with only visible columns'}><Download size={15}/>Export CSV{truncated?' (partial)':''}</button>{compact&&<span className="swb-count">{result.length} records</span>}{bulkSelection&&<><button type="button" disabled={bulkSelection.disabled||!selectedRows.length} onClick={()=>bulkSelection.onOpen(selectedRows)}>Bulk Update{selectedRows.length?' ('+selectedRows.length+')':''}</button>{selectedRows.length>0&&<button type="button" onClick={()=>setSelectedIds([])}>Clear selection</button>}<small aria-live="polite">{selectedRows.length} selected · Max {bulkSelection.limit}</small></>}</div>
 {columnsOpen&&<div className={'swb-column-picker swb-layout-picker'+(customTools?' swb-grouped-picker':'')}>{customTools?<div className="swb-column-groups">{groups.map(group=><fieldset key={group}><legend>{group}</legend>{ordered.filter(c=>(c.group||'Other')===group).map(columnOption)}</fieldset>)}</div>:ordered.map(columnOption)}<div className="swb-layout-actions"><button type="button" onClick={()=>setHidden(()=>[])}>Show all</button><button type="button" onClick={()=>setLayout(normalizeRegisterLayout(keys,initialHidden,null))}>Reset layout</button>{customTools&&<button type="button" onClick={()=>setColumnsOpen(false)}>Done</button>}</div><small>Drag a column handle to reorder, or use the arrows. {customTools?'Pin up to three visible columns. ':''}Export includes only visible columns and matching rows. Layout is saved in this browser for your account.</small></div>}
 {columnFilters.controls}
 {truncated&&<p className="swb-warning" role="status">Source coverage is truncated. Narrow the date range; counts represent returned records only.</p>}
 <div className="swb-scroll"><table className={"swb-table"+(customTools?" swb-custom-table":"")} style={{minWidth:totalWidth,...(pinned.length?{width:totalWidth}:{})}}><colgroup>{bulkSelection&&<col style={{width:44}}/>}{visible.map(c=><col key={c.key} style={{width:widths[c.key]||c.width||130}}/>)}{action&&<col style={{width:actionWidth}}/>}</colgroup><thead><tr>{bulkSelection&&<th scope="col" className="swb-select-cell"><input type="checkbox" aria-label="Select eligible meetings on this page" checked={pageSelected} disabled={bulkSelection.disabled||!pageEligible.length||(!pageSelected&&selectedRows.length>=bulkSelection.limit)} onChange={e=>toggleSelection(pageEligible.map(r=>r.id),e.target.checked)}/></th>}{visible.map(c=><th key={c.key} scope="col" data-pinned={pinned.includes(c.key)?'true':undefined} style={pinStyle(c.key)} data-editable={c.editable?'true':undefined} data-dragging={dragging===c.key?'true':undefined} onDragOver={e=>{if(dragging){e.preventDefault();e.dataTransfer.dropEffect='move'}}} onDrop={e=>{if(dragging){e.preventDefault();move(dragging,c.key);setDragging(null)}}} aria-sort={sort?.key===c.key?(sort.direction===1?'ascending':'descending'):'none'}><div className="swb-column-heading"><span className="swb-column-grip" draggable onDragStart={e=>{setDragging(c.key);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',c.key)}} onDragEnd={()=>setDragging(null)} title={'Drag to move '+c.label} aria-hidden="true"><GripVertical size={13}/></span><button type="button" onClick={()=>chooseSort(c.key)}>{c.label}<ArrowDownUp size={12}/></button>{columnFilters.button(c.key)}</div><span className="swb-resize" role="separator" aria-label={'Resize '+c.label} aria-orientation="vertical" tabIndex={0} onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();setWidths(v=>({...v,[c.key]:Math.max(80,Math.min(460,(v[c.key]||c.width||130)+(e.key==='ArrowRight'?12:-12)))}))}}} onPointerDown={e=>{e.preventDefault();const start=e.clientX,w=e.currentTarget.parentElement?.getBoundingClientRect().width||130,el=e.currentTarget;el.setPointerCapture(e.pointerId);const move=(ev:PointerEvent)=>setWidths(v=>({...v,[c.key]:Math.max(80,Math.min(460,w+ev.clientX-start))}));const stop=()=>{el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',stop);el.removeEventListener('pointercancel',stop)};el.addEventListener('pointermove',move);el.addEventListener('pointerup',stop);el.addEventListener('pointercancel',stop)}}/></th>)}{action&&<th scope="col" className="swb-action">Action</th>}</tr></thead><tbody>{result.slice(start,start+pageSize).map(r=><tr key={r.id}>{bulkSelection&&<td className="swb-select-cell"><input type="checkbox" aria-label={'Select meeting '+r.id} checked={selectedSet.has(r.id)} disabled={bulkSelection.disabled||!bulkSelection.eligible(r)||(!selectedSet.has(r.id)&&selectedRows.length>=bulkSelection.limit)} onChange={e=>toggleSelection([r.id],e.target.checked)}/></td>}{visible.map(c=><td key={c.key} data-pinned={pinned.includes(c.key)?'true':undefined} style={pinStyle(c.key)} data-editable={c.editable?'true':undefined} title={String(meetingValue(r,c.key,meetingSchedule)??'')}>{(()=>{const custom=renderCell?.(r,c);if(custom!=null)return custom;const value=meetingValue(r,c.key,meetingSchedule),tone=meetingSchedule?meetingStatusTone(c.key,value):null;return tone?<span className="lynx-semantic-status" data-tone={tone} style={tones[tone]}>{value}</span>:value??'—'})()}</td>)}{action&&<td className="swb-action">{action(r)}</td>}</tr>)}</tbody></table>{!result.length&&<div className="swb-empty">No matching recorded rows.</div>}</div><div className="swb-pagination"><span>{result.length?start+1:0}–{Math.min(start+pageSize,result.length)} of {result.length} · {size?size+' per page':'all rows'}</span><div><button type="button" disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>{current+1} / {pages}</span><button type="button" disabled={current>=pages-1} onClick={()=>setPage(current+1)}>Next</button></div></div></section>
}
