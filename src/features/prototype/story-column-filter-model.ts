import {meetingClockMinutes} from '../../lib/meeting-time-display.ts'

export type FilterValue=string|number|null|undefined
export type FilterKind='text'|'number'|'date'|'time'
export type FilterOperator='values'|'contains'|'equals'|'excludes'|'blank'|'notBlank'|'atLeast'|'atMost'|'range'
export type ColumnFilter={operator:FilterOperator;values:string[];from:string;to:string;kind:FilterKind}
/** contains: free text (names); pick: list of actual values (status, ATL); range: min/max (numbers, dates). */
export type FilterMode='contains'|'pick'|'range'|'none'
export type FilterColumn={key:string;label:string;filterKind?:FilterKind;filter?:FilterMode}
export const PICK_LIMIT=25
export function filterMode(column:FilterColumn,kind:FilterKind,distinct:number):FilterMode{
 if(column.filter)return column.filter
 if(kind!=='text')return 'range'
 return distinct>PICK_LIMIT?'contains':'pick'
}
export const filterKey=(value:FilterValue)=>value==null||String(value).trim()==='—'?'':String(value).trim()
export const filterLabel=(key:string)=>key||'(Blank)'
const day=(key:string)=>/^\d{4}-\d{2}-\d{2}(?:$|[T ·])/.test(key)?key.slice(0,10):null
const numeric=(key:string)=>{const s=key.replaceAll(',','').replace(/%$/,'');return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)&&Number.isFinite(Number(s))?Number(s):null}
export function inferFilterKind(column:FilterColumn,values:readonly FilterValue[]):FilterKind{
 if(column.filterKind)return column.filterKind
 const actual=values.map(filterKey).filter(Boolean)
 if(!actual.length)return 'text'
 if(actual.every(x=>day(x)!==null))return 'date'
 if(actual.every(x=>meetingClockMinutes(x)!==null))return 'time'
 if(/\b(?:id|phone|mobile|number|code)\b/i.test(column.label)&&!values.some(x=>typeof x==='number'))return 'text'
 return actual.every(x=>numeric(x)!==null)?'number':'text'
}
export const emptyColumnFilter=(kind:FilterKind):ColumnFilter=>({operator:'values',values:[],from:'',to:'',kind})
/** A min/max filter; either bound may be blank. null when both are blank or the range is invalid. */
export function rangeFilter(kind:FilterKind,from:string,to:string):ColumnFilter|null{
 const a=from.trim(),b=to.trim()
 const f:ColumnFilter={operator:a&&b?'range':a?'atLeast':'atMost',values:[],from:a||b,to:a&&b?b:'',kind}
 return (a||b)&&validColumnFilter(f)?f:null
}
const comparable=(kind:FilterKind,key:string):number|string|null=>kind==='date'?day(key):kind==='time'?meetingClockMinutes(key):kind==='number'?numeric(key):key.toLocaleLowerCase()
function compare(a:string|number,b:string|number){return typeof a==='number'&&typeof b==='number'?a-b:String(a).localeCompare(String(b))}
export function validColumnFilter(f:ColumnFilter):boolean{
 if(f.operator==='blank'||f.operator==='notBlank')return true
 if(f.operator==='values')return f.values.length>0
 if(['contains','equals','excludes'].includes(f.operator))return !!f.from.trim()
 if(f.kind==='text')return false
 const a=f.from.trim()?comparable(f.kind,f.from):null,b=f.to.trim()?comparable(f.kind,f.to):null
 return a!==null&&(f.operator!=='range'||b!==null&&compare(a,b)<=0)
}
export function matchesColumnFilter(value:FilterValue,f:ColumnFilter):boolean{
 if(!validColumnFilter(f))return true
 const key=filterKey(value)
 if(f.operator==='values')return f.values.includes(key)
 if(f.operator==='blank')return !key
 if(f.operator==='notBlank')return !!key
 const text=key.toLocaleLowerCase(),query=f.from.trim().toLocaleLowerCase()
 if(f.operator==='contains')return text.includes(query)
 if(f.operator==='equals')return text===query
 if(f.operator==='excludes')return !text.includes(query)
 if(!key)return false
 const a=comparable(f.kind,key),b=comparable(f.kind,f.from)
 if(a===null||b===null)return false
 const order=compare(a,b)
 if(f.operator==='atLeast')return order>=0
 if(f.operator==='atMost')return order<=0
 const end=comparable(f.kind,f.to)
 return end!==null&&order>=0&&compare(a,end)<=0
}
export function filterTableRows<T>(rows:readonly T[],filters:Readonly<Record<string,ColumnFilter>>,get:(row:T,key:string)=>FilterValue):T[]{
 const active=Object.entries(filters).filter(([,f])=>validColumnFilter(f))
 if(!active.length)return [...rows]
 const tests=active.map(([key,f])=>({key,f,selected:f.operator==='values'?new Set(f.values):null}))
 return rows.filter(row=>tests.every(({key,f,selected})=>selected?selected.has(filterKey(get(row,key))):matchesColumnFilter(get(row,key),f)))
}
export function columnFilterOptions(values:readonly FilterValue[],kind:FilterKind='text'){
 const counts=new Map<string,number>()
 for(const value of values){const key=filterKey(value);counts.set(key,(counts.get(key)||0)+1)}
 return [...counts].map(([key,count])=>({key,label:filterLabel(key),count})).sort((a,b)=>{if(kind!=='text'&&a.key&&b.key){const av=comparable(kind,a.key),bv=comparable(kind,b.key);if(av!==null&&bv!==null)return compare(av,bv)||a.key.localeCompare(b.key)}return a.key.localeCompare(b.key,undefined,{numeric:true,sensitivity:'base'})})
}

/** Available dropdown values respect every other active column filter, but never the
 * current column's own selection. Users can therefore change or expand a selection. */
export function relevantColumnValues<T>(rows:readonly T[],filters:Readonly<Record<string,ColumnFilter>>,get:(row:T,key:string)=>FilterValue,key:string):FilterValue[]{
 const other=Object.fromEntries(Object.entries(filters).filter(([k])=>k!==key))
 return filterTableRows(rows,other,get).map(row=>get(row,key))
}
