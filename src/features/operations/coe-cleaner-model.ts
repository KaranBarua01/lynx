import * as XLSX from 'xlsx'

/** Browser-only pre-clean sheet for the LYNX Cleaner. Nothing here is stored on
 * a server; CHUCK's Cleaner remains the authority for cleaning and removals. */
export type Cell=string|number|boolean
export type Sheet={name:string;headers:string[];rows:Cell[][]}
export type QualityFlags={missingCompany:number[];missingDomain:number[];missingEmail:number[];invalidEmail:number[];duplicateEmail:number[]}

export const MAX_CLEANER_FILE_BYTES=10*1024*1024
export const ACCEPTED_CLEANER_FILES='.xlsx,.xls,.xlsm,.csv,.tsv'
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/
const text=(v:Cell|undefined)=>String(v??'').trim()
const norm=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]/g,'')

export function acceptedCleanerFile(name:string,size:number):string{
 if(!/\.(xlsx|xls|xlsm|csv|tsv)$/i.test(name))return 'Use an .xlsx, .xls, .xlsm, .csv or .tsv file.'
 if(!(size>0))return 'The file is empty.'
 if(size>MAX_CLEANER_FILE_BYTES)return 'Each file must be 10 MB or smaller.'
 return ''
}

/** Reads the RAW_DATA sheet when present, else the first sheet, as the CHUCK Cleaner does. */
export function readSheet(bytes:ArrayBuffer|Uint8Array,fileName:string):Sheet{
 const wb=XLSX.read(bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),{type:'array',raw:/\.(csv|tsv)$/i.test(fileName),cellDates:false,dense:true})
 const name=wb.SheetNames.find(n=>norm(n)==='rawdata')||wb.SheetNames[0]
 if(!name)throw Error('The file has no sheets.')
 const aoa=XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name],{header:1,raw:true,defval:'',blankrows:false})
 if(!aoa.length)throw Error('The sheet is empty.')
 const width=Math.max(...aoa.map(r=>r.length))
 const headers=Array.from({length:width},(_,i)=>text(aoa[0][i]))
 const rows=aoa.slice(1).map(r=>Array.from({length:width},(_,i)=>r[i]??''))
 return {name,headers,rows}
}

/** Same sheet name, headers and untouched cell types, minus excluded rows. */
export function sheetToXlsx(sheet:Sheet,excluded:ReadonlySet<number>=new Set()):Uint8Array{
 const wb=XLSX.utils.book_new()
 const rows=sheet.rows.filter((_,i)=>!excluded.has(i))
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([sheet.headers,...rows]),sheet.name||'RAW_DATA')
 return new Uint8Array(XLSX.write(wb,{type:'array',bookType:'xlsx'}) as ArrayBuffer)
}

export function findColumn(headers:string[],aliases:string[]):number{
 const wanted=aliases.map(norm)
 for(const a of wanted){const i=headers.findIndex(h=>norm(h)===a);if(i>=0)return i}
 return -1
}
export const COMPANY_COLUMNS=['Company Name','Company','Account Name']
export const DOMAIN_COLUMNS=['Website','Company Website','Company Domain','Company Domain Name','Domain']
export const EMAIL_COLUMNS=['Email 1','Email1','Primary Email','Email','Email ID','Email Address']

export function qualityFlags(sheet:Sheet,excluded:ReadonlySet<number>=new Set()):QualityFlags{
 const company=findColumn(sheet.headers,COMPANY_COLUMNS),domain=findColumn(sheet.headers,DOMAIN_COLUMNS),email=findColumn(sheet.headers,EMAIL_COLUMNS)
 const out:QualityFlags={missingCompany:[],missingDomain:[],missingEmail:[],invalidEmail:[],duplicateEmail:[]}
 const seen=new Map<string,number>()
 sheet.rows.forEach((row,i)=>{
  if(excluded.has(i))return
  if(company>=0&&!text(row[company]))out.missingCompany.push(i)
  if(domain>=0&&!text(row[domain]))out.missingDomain.push(i)
  if(email<0)return
  const value=text(row[email]).toLowerCase()
  if(!value){out.missingEmail.push(i);return}
  if(!EMAIL.test(value)){out.invalidEmail.push(i);return}
  if(seen.has(value))out.duplicateEmail.push(i);else seen.set(value,i)
 })
 return out
}
export const flaggedRows=(f:QualityFlags)=>new Set([...f.missingCompany,...f.missingDomain,...f.missingEmail,...f.invalidEmail,...f.duplicateEmail])

/** Later rows whose chosen identity columns repeat an earlier row. Blank identities never match. */
export function laterDuplicates(sheet:Sheet,columns:number[],excluded:ReadonlySet<number>=new Set()):number[]{
 if(!columns.length)return []
 const seen=new Set<string>(),later:number[]=[]
 sheet.rows.forEach((row,i)=>{
  if(excluded.has(i))return
  const parts=columns.map(c=>text(row[c]).toLowerCase())
  if(parts.every(p=>!p))return
  const key=JSON.stringify(parts)
  if(seen.has(key))later.push(i);else seen.add(key)
 })
 return later
}

/** Literal, case-insensitive replace across all columns or one column. */
export function findReplace(sheet:Sheet,find:string,replace:string,column=-1):{sheet:Sheet;count:number}{
 if(!find)return {sheet,count:0}
 const pattern=new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi')
 let count=0
 const rows=sheet.rows.map(row=>row.map((cell,c)=>{
  if((column>=0&&c!==column)||typeof cell!=='string')return cell
  const matches=cell.match(pattern)
  if(!matches)return cell
  count+=matches.length
  return cell.replace(pattern,()=>replace)
 }))
 return {sheet:{...sheet,rows},count}
}

/** Trims and collapses whitespace in text cells; numbers are left alone. */
export function cleanText(sheet:Sheet):{sheet:Sheet;count:number}{
 let count=0
 const rows=sheet.rows.map(row=>row.map(cell=>{
  if(typeof cell!=='string')return cell
  const next=cell.replace(/[\u00a0\s]+/g,' ').trim()
  if(next!==cell)count++
  return next
 }))
 return {sheet:{...sheet,rows},count}
}

export function setCell(sheet:Sheet,row:number,column:number,value:string):Sheet{
 const rows=sheet.rows.slice()
 rows[row]=rows[row].slice();rows[row][column]=value
 return {...sheet,rows}
}

type ScheduleCycle={cycleNumber:number;state:string;deliveries:{id:string;week:number;status:string}[]}
/** The weekly delivery a new workbook belongs to: the earliest open week of the
 * active cycle, otherwise the latest non-cancelled week as an extra sheet. */
export function pickDelivery(cycles:{cycle:ScheduleCycle;recordVersion:number}[]):{cycleNumber:number;expectedVersion:number;deliveryId:string}|null{
 const entry=[...cycles].reverse().find(c=>c.cycle.state==='ACTIVE')
 if(!entry)return null
 const weeks=[...entry.cycle.deliveries].sort((a,b)=>a.week-b.week)
 const open=weeks.find(d=>d.status!=='COMPLETED'&&d.status!=='CANCELLED')
 const target=open||[...weeks].reverse().find(d=>d.status!=='CANCELLED')
 return target?{cycleNumber:entry.cycle.cycleNumber,expectedVersion:entry.recordVersion,deliveryId:target.id}:null
}

/** Pending task completions survive a closed tab: the import finishes in CHUCK later. */
export type PendingClean={jobId:string;campaignId:string|null;clientId:number;createdAt:string;done?:boolean;error?:string}
export const PENDING_KEY='lynx-coe-cleaner-jobs-v1'
export function mergePending(list:PendingClean[],item:PendingClean,now=Date.now()):PendingClean[]{
 const fresh=list.filter(p=>p.jobId!==item.jobId&&now-Date.parse(p.createdAt)<14*86400000)
 return [item,...fresh].slice(0,20)
}
