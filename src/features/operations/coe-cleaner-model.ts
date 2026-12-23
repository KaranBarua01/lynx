import * as XLSX from 'xlsx'

/** Pre-clean sheet helpers for the LYNX Cleaner. Saved company sheets are stored by
 * CHUCK; CHUCK's Cleaner remains the authority for cleaning and removals. */
export type Cell=string|number|boolean
export type Sheet={name:string;headers:string[];rows:Cell[][]}
export type QualityFlags={missingCompany:number[];missingDomain:number[];missingEmail:number[];invalidEmail:number[];duplicateEmail:number[];doNotCall:number[]}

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
export function readSheet(bytes:ArrayBuffer|Uint8Array,fileName:string,sheetName?:string):Sheet{
 const wb=XLSX.read(bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),{type:'array',raw:/\.(csv|tsv)$/i.test(fileName),cellDates:false,dense:true})
 const name=sheetName&&wb.SheetNames.includes(sheetName)?sheetName:wb.SheetNames.find(n=>norm(n)==='rawdata')||wb.SheetNames[0]
 if(!name)throw Error('The file has no sheets.')
 const aoa=XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name],{header:1,raw:true,defval:'',blankrows:false})
 if(!aoa.length)throw Error('The sheet is empty.')
 const width=Math.max(...aoa.map(r=>r.length))
 const headers=Array.from({length:width},(_,i)=>text(aoa[0][i]))
 const rows=aoa.slice(1).map(r=>Array.from({length:width},(_,i)=>r[i]??''))
 return {name,headers,rows}
}

export function sheetNames(bytes:ArrayBuffer|Uint8Array,fileName:string):string[]{
 return XLSX.read(bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),{type:'array',raw:/\.(csv|tsv)$/i.test(fileName),bookSheets:true}).SheetNames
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
 const out:QualityFlags={missingCompany:[],missingDomain:[],missingEmail:[],invalidEmail:[],duplicateEmail:[],doNotCall:[]}
 const dnc=sheet.headers.map((h,i)=>/do\s*not\s*call|\bdnc\b/i.test(h)?i:-1).filter(i=>i>=0)
 const seen=new Map<string,number>()
 sheet.rows.forEach((row,i)=>{
  if(excluded.has(i))return
  if(dnc.some(c=>/^(yes|true|1|dnc)$/i.test(text(row[c]))))out.doNotCall.push(i)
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
export const flaggedRows=(f:QualityFlags)=>new Set([...f.missingCompany,...f.missingDomain,...f.missingEmail,...f.invalidEmail,...f.duplicateEmail,...f.doNotCall])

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
export function pickDelivery(cycles:{cycle:ScheduleCycle;recordVersion:number}[]):{cycleNumber:number;expectedVersion:number;deliveryId:string;week:number}|null{
 const entry=[...cycles].reverse().find(c=>c.cycle.state==='ACTIVE')
 if(!entry)return null
 const weeks=[...entry.cycle.deliveries].sort((a,b)=>a.week-b.week)
 const open=weeks.find(d=>d.status!=='COMPLETED'&&d.status!=='CANCELLED')
 const target=open||[...weeks].reverse().find(d=>d.status!=='CANCELLED')
 return target?{cycleNumber:entry.cycle.cycleNumber,expectedVersion:entry.recordVersion,deliveryId:target.id,week:target.week}:null
}

/** Pending task completions survive a closed tab: the import finishes in CHUCK later. */
export type PendingClean={jobId:string;campaignId:string|null;clientId:number;createdAt:string;done?:boolean;error?:string}
export const PENDING_KEY='lynx-coe-cleaner-jobs-v1'
export function mergePending(list:PendingClean[],item:PendingClean,now=Date.now()):PendingClean[]{
 const fresh=list.filter(p=>p.jobId!==item.jobId&&now-Date.parse(p.createdAt)<14*86400000)
 return [item,...fresh].slice(0,20)
}

/** RAW layout shared with CHUCK's contact fill (lynxContacts.js RAW_HEADERS). */
export const CONTACT_RAW_HEADERS=['First Name','Last Name','Title','Company Name','Website','Email 1','Email 1 Validation','Email 1 Total AI','Email 2','Email 2 Validation','Email 2 Total AI','Contact Phone 1','Contact Phone 1 Type','Contact Phone 1 Do Not Call','Contact Phone 2','Contact Phone 2 Type','Contact Phone 2 Do Not Call','Company Phone 1','Contact City','Contact State','Contact Country','LinkedIn URL','Source']
export const COMPANY_HEADERS=['Company','Website']
/** Columns of a new company list. CHUCK needs Company and Website first; the rest are the researcher's. */
export const NEW_COMPANY_HEADERS=['Company','Website','Industry','Product']
export const COE_MASTER_EXPORT_FIELDS=['first_name','last_name','job_title','company_name','company_domain_name','email_id','contact_phone','contact_e164','company_phone','company_e164','state','country','linkedin_url']

/** Domain Engine permanent domain v1 normalization (same as CHUCK normalizeDomain). */
export function normalizeDomain(input:string):string{
 let v=String(input??'').trim().toLowerCase()
 if(!v)return ''
 if(v.includes('@')&&!v.includes('/'))v=v.slice(v.lastIndexOf('@')+1)
 try{const host=new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(v)?v:'https://'+v).hostname.toLowerCase().replace(/\.$/,'').replace(/^www\./,'');return host.includes('.')?host:''}catch{return ''}
}

/** Pasted cells from Excel or Sheets: tab-separated, or one company per line.
 * A header row (Company / Website) is dropped. Column B is the website. */
export function parseCompanyPaste(text:string):Sheet{
 // Without tabs, a comma only separates when a website follows it: "Acme, Inc., acme.com" and "Acme, Inc." both keep their name.
 const cells=(l:string)=>{if(l.includes('\t'))return l.split('\t').map(c=>c.trim());const at=l.lastIndexOf(','),end=at<0?'':l.slice(at+1).trim();if(at>=0&&(!end||/^(website|domain|url)$/i.test(end)||(!/\s/.test(end)&&normalizeDomain(end))))return [l.slice(0,at).trim(),end];const one=l.trim();return !/\s/.test(one)&&normalizeDomain(one)?['',one]:[one,'']}
 const lines=String(text??'').replace(/\r/g,'').split('\n').map(cells).filter(c=>c.some(Boolean))
 if(lines.length&&/^(company|company name|account|website|domain|url)$/i.test(lines[0][0]||'')&&/^(website|domain|company website|url)?$/i.test(lines[0][1]||''))lines.shift()
 return {name:'COMPANIES',headers:[...COMPANY_HEADERS],rows:lines.map(c=>[c[0]||'',c[1]||''])}
}
export function blankCompanySheet(rows=10):Sheet{return {name:'COMPANIES',headers:[...COMPANY_HEADERS],rows:Array.from({length:rows},()=>['',''])}}

export type CompanyCheck={row:number;company:string;website:string;domain:string;state:'ready'|'no-website'|'bad-website'|'duplicate'|'blank'}
/** Rows without a usable website wait: no lookup and no Seamless spend. */
export function checkCompanies(sheet:Sheet):CompanyCheck[]{
 const seen=new Set<string>()
 return sheet.rows.map((r,row)=>{
  const company=text(r[0]),website=text(r[1]),domain=normalizeDomain(website)
  const state:CompanyCheck['state']=!company&&!website?'blank':!website?'no-website':!domain?'bad-website':seen.has(domain)?'duplicate':'ready'
  if(state==='ready')seen.add(domain)
  return {row,company,website,domain,state}
 })
}

/** COE_MASTER rows from the Domain Engine export, in the RAW layout. */
/** COE_MASTER holds some phones as Excel scientific notation ("3.12556E+9") or "0"; their
 * digits are lost. Use the stored phone when it is real, else the normalized e164 copy unless
 * it looks rebuilt from a rounded value (trailing 0000). */
export function coeMasterPhone(phone:unknown,e164:unknown):string{
 const p=String(phone??'').trim(),digits=p.replace(/\D/g,'')
 if(p&&!/e\+?\d+$/i.test(p)&&digits.length>=7)return p
 const e=String(e164??'').replace(/\D/g,'')
 return e.length>=10&&e.length<=15&&!/0000$/.test(e)?'+'+e:''
}
export function coeMasterToRaw(row:Record<string,string|number|null>):Cell[]{
 const v=(k:string)=>row[k]==null?'':String(row[k])
 const map:Record<string,string>={'First Name':v('first_name'),'Last Name':v('last_name'),Title:v('job_title'),'Company Name':v('company_name'),Website:v('company_domain_name'),'Email 1':v('email_id'),'Contact Phone 1':coeMasterPhone(row.contact_phone,row.contact_e164),'Company Phone 1':coeMasterPhone(row.company_phone,row.company_e164),'Contact State':v('state'),'Contact Country':v('country'),'LinkedIn URL':v('linkedin_url'),Source:'COE Master'}
 return CONTACT_RAW_HEADERS.map(h=>map[h]??'')
}

/** One RAW sheet: contacts we hold first, then Seamless; one row per email. */
export function mergeContactRows(own:Cell[][],seamless:Cell[][]):Sheet{
 const email=CONTACT_RAW_HEADERS.indexOf('Email 1'),seen=new Set<string>(),rows:Cell[][]=[]
 for(const r of [...own,...seamless]){const e=text(r[email]).toLowerCase();if(e&&seen.has(e))continue;if(e)seen.add(e);rows.push(r)}
 return {name:'RAW_DATA',headers:[...CONTACT_RAW_HEADERS],rows}
}

export type SheetStatus='DRAFT'|'CONTACTS_FOUND'|'CLEANED'
export type SeamlessResult={status:string;error:string;creditsUsed:number|null;headers:string[];rows:Cell[][];perCompany:{company:string;domain:string;contacts:number}[]}
export type SavedSheet={sheetId:number;version:number;name:string;clientId:number;clientName:string;campaignId:string|null;status:SheetStatus;archived:boolean
 headers:string[];companies:string[][];companyDomains?:(string|null)[];rowCompanyIds?:(number|null)[]|null;companyIds:number[]|null
 contacts:{headers:string[];rows:Cell[][];excluded?:number[];outcomes:{company:string;domain:string;note:string}[];creditsUsed:number|null;foundAt:string}|null
 seamless:{searchedDomains:Record<string,string>;jobs:{jobId:string;at:string;by:string;domains:number}[];results?:Record<string,SeamlessResult>}
 cleanerJobId:string|null;cleanedWorkbookId:number|null;createdAt:string;updatedAt:string;createdBy:{name:string};updatedBy:{name:string};canEdit:boolean;history:{at:string;by:string;action:string}[]}
export type SheetSummary={sheetId:number;name:string;clientId:number;clientName:string;campaignId:string|null;companyIds:number[];companyCount:number;status:'draft'|'contacts_found'|'cleaned'|'archived';prospectedBy:string;createdAt:string;updatedAt:string;cleanedWorkbookId:number|null}

/** Karan's sheet line: "Sheet A | 123,324,545". */
export const companyIdLine=(name:string,ids:readonly number[]|null|undefined)=>name+' | '+(ids||[]).join(',')

/** Seamless contacts already paid for on this sheet, for the websites still on it,
 * laid out in the RAW column order. */
export function storedSeamlessRows(sheet:Pick<SavedSheet,'seamless'>,domains:ReadonlySet<string>):Cell[][]{
 const out:Cell[][]=[]
 for(const r of Object.values(sheet.seamless.results||{})){
  if(r.status!=='READY')continue
  const idx=CONTACT_RAW_HEADERS.map(h=>r.headers.indexOf(h)),web=r.headers.indexOf('Website')
  for(const row of r.rows)if(domains.has(normalizeDomain(String(row[web]??''))))out.push(idx.map(i=>i<0?'':row[i]??''))
 }
 return out
}
/** Seamless runs started from this sheet whose results have not come back yet. */
export const waitingSeamlessJobs=(sheet:Pick<SavedSheet,'seamless'>)=>sheet.seamless.jobs.filter(j=>!sheet.seamless.results?.[j.jobId])

/** Export: a SUMMARY tab with the sheet line and a COMPANIES tab with each row's company ID. */
export function companySheetXlsx(sheet:Pick<SavedSheet,'name'|'companies'|'rowCompanyIds'|'companyIds'>&{headers?:string[]}):Uint8Array{
 const wb=XLSX.utils.book_new()
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Sheet | Company IDs'],[companyIdLine(sheet.name,sheet.companyIds)]]),'SUMMARY')
 const extra=(sheet.headers||[]).slice(2),rows=sheet.companies.map((r,i)=>[sheet.rowCompanyIds?.[i]??'',r[0]??'',r[1]??'',...extra.map((_,c)=>r[c+2]??'')])
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Company ID','Company','Website',...extra],...rows]),'COMPANIES')
 return new Uint8Array(XLSX.write(wb,{type:'array',bookType:'xlsx'}) as ArrayBuffer)
}
export const SHEET_STATUS_LABEL:Record<SheetSummary['status'],string>={draft:'Draft',contacts_found:'Contacts found',cleaned:'Cleaned',archived:'Archived'}

/** Default company list name: CLIENT_CAMPAIGN_DATE (IST date), in the Cleaner's file-name style. */
export function companyListName(client:string,campaign:string,now=new Date()):string{
 const part=(v:string)=>v.trim().replace(/[^A-Za-z0-9&]+/g,'_').replace(/^_+|_+$/g,'')
 return [part(client),part(campaign),new Date(now.getTime()+5.5*3600e3).toISOString().slice(0,10)].filter(Boolean).join('_').slice(0,120)
}
export const SOURCE_LABEL:Record<string,string>={'COE Master':'Ours','Seamless API':'Seamless'}
/** "177 contacts: 168 from our data, 9 from Seamless · 57 credits" */
export function contactSourceLine(sheet:Sheet,creditsUsed:number|null):string{
 const at=sheet.headers.indexOf('Source'),count=(v:string)=>at<0?0:sheet.rows.filter(r=>text(r[at])===v).length
 const ours=count('COE Master'),seamless=count('Seamless API'),other=sheet.rows.length-ours-seamless
 return sheet.rows.length+' contacts: '+ours+' from our data, '+seamless+' from Seamless'+(other>0?', '+other+' other':'')+(creditsUsed!=null?' · '+creditsUsed+' credits':'')
}
/** Grid display order: the columns researchers work in first. The RAW file keeps its own order. */
const FIRST_COLUMNS=['Company Name','Website','First Name','Last Name','Title','Email 1','Contact Phone 1','Source']
export const displayColumns=(headers:readonly string[])=>{const first=FIRST_COLUMNS.map(h=>headers.indexOf(h)).filter(i=>i>=0);return [...first,...headers.map((_,n)=>n).filter(n=>!first.includes(n))]}

/* Spreadsheet tools for the combined contact sheet. Each returns a new sheet and the
 * excluded rows remapped to their new positions. */
export type SheetState={sheet:Sheet;excluded:Set<number>}
const remap=(excluded:ReadonlySet<number>,order:number[])=>{const out=new Set<number>();order.forEach((from,to)=>{if(excluded.has(from))out.add(to)});return out}
export function sortSheet(s:SheetState,column:number,dir:1|-1):SheetState{
 const cmp=(a:number,b:number)=>{
  const x=text(s.sheet.rows[a][column]),y=text(s.sheet.rows[b][column])
  if(!x||!y)return x===y?a-b:x?-1:1
  const nx=Number(x),ny=Number(y)
  const base=Number.isFinite(nx)&&Number.isFinite(ny)?nx-ny:x.localeCompare(y,undefined,{sensitivity:'base'})
  return base*dir||a-b
 }
 const order=s.sheet.rows.map((_,i)=>i).sort(cmp)
 return {sheet:{...s.sheet,rows:order.map(i=>s.sheet.rows[i])},excluded:remap(s.excluded,order)}
}
/** Append rows from another sheet (pasted or imported), matching columns by header name;
 * columns the current sheet lacks are dropped. */
export function appendSheet(sheet:Sheet,other:Sheet):{sheet:Sheet;count:number;unmatched:string[]}{
 const map=sheet.headers.map(h=>other.headers.findIndex(o=>norm(o)===norm(h)))
 const matched=map.some(i=>i>=0)
 const rows=other.rows.filter(r=>r.some(v=>text(v))).map(r=>matched?map.map(i=>i>=0?r[i]??'':''):sheet.headers.map((_,i)=>r[i]??''))
 const unmatched=matched?other.headers.filter(h=>h&&!sheet.headers.some(s=>norm(s)===norm(h))):[]
 return {sheet:{...sheet,rows:[...sheet.rows,...rows]},count:rows.length,unmatched}
}
const blankRow=(r:readonly Cell[])=>r.every(v=>!text(v))
export const filledRows=(sheet:Pick<Sheet,'rows'>)=>sheet.rows.reduce((n,r)=>n+(blankRow(r)?0:1),0)
/** What is saved: rows with something in them. Excluded rows keep pointing at the same contact. */
export function savedRows(sheet:Sheet,excluded:ReadonlySet<number>=new Set()):{rows:Cell[][];excluded:number[]}{
 if(!sheet.rows.some(blankRow))return {rows:sheet.rows,excluded:[...excluded].sort((a,b)=>a-b)}
 const rows:Cell[][]=[],out:number[]=[]
 sheet.rows.forEach((r,i)=>{if(blankRow(r))return;if(excluded.has(i))out.push(rows.length);rows.push(r)})
 return {rows,excluded:out}
}
/** Why a row needs a look, by row. Blank rows and excluded rows are never flagged. */
export function rowFlags(sheet:Sheet,excluded:ReadonlySet<number>=new Set()):Map<number,string[]>{
 const out=new Map<number,string[]>(),add=(rows:number[],why:string)=>{for(const i of rows)if(!blankRow(sheet.rows[i]))out.set(i,[...(out.get(i)||[]),why])}
 if(sheet.headers[0]==='Company'&&sheet.headers[1]==='Website'){
  const why={'no-website':'No website','bad-website':'Website not recognised',duplicate:'Duplicate website'} as Record<string,string>
  for(const c of checkCompanies(sheet))if(why[c.state])add([c.row],why[c.state])
  sheet.rows.forEach((r,i)=>{if(!text(r[0]))add([i],'No company name')})
  return out
 }
 const f=qualityFlags(sheet,excluded)
 add(f.missingCompany,'No company');add(f.missingDomain,'No website');add(f.missingEmail,'No email');add(f.invalidEmail,'Email not valid');add(f.duplicateEmail,'Duplicate email');add(f.doNotCall,'Do not call')
 return out
}
/** A comparable fingerprint of a combined sheet, normalized the way CHUCK stores it
 * (trimmed text, at most 40 columns and 500 characters a cell). */
export function contactsKey(headers:readonly string[],rows:readonly Cell[][],excluded:Iterable<number>=[]):string{
 const cell=(v:Cell|undefined)=>String(v??'').trim().slice(0,500)
 return JSON.stringify([headers.slice(0,40).map(h=>String(h??'').trim().slice(0,60)),rows.map(r=>r.slice(0,40).map(cell)),[...excluded].sort((a,b)=>a-b)])
}

/** CHUCK refuses a contact list with more rows than this (lynxContactLists MAX_ROWS). */
export const MAX_CONTACT_LIST_ROWS=10000
export type ContactListStatus='draft'|'cleaned'|'submitted'|'archived'
export type ContactListSummary={listId:number;name:string;clientId:number;clientName:string;campaignId:string|null;deliveryId:string|null;status:ContactListStatus;contactCount:number;companyCount:number;sourceCompanyListIds:number[];prospectedBy:string;version:number;cleanedWorkbookId:number|null;createdAt:string;updatedAt:string}
export type ContactListClean={jobId:string;rowsKey:string;at:string;by:string;summary:{callRows:number;emailRows:number;workbookFileName:string;csvFileName:string;tag:string}}
export type ContactListSubmission={state:'SUBMITTING'|'SUBMITTED';jobId:string;at:string;by:string;deliveryId:string|null;campaignId:string|null;workbookFileName:string;csvFileName:string;submittedAt?:string}
export type ContactList={listId:number;version:number;name:string;clientId:number;clientName:string;campaignId:string|null;deliveryId:string|null;status:'DRAFT'|'CLEANED'|'SUBMITTED';cleaned?:ContactListClean|null;cleanedCurrent?:boolean;submission?:ContactListSubmission|null;revisions?:{version:number;at:string;savedAt:string;by:string;reason:string;contacts:number}[];archived:boolean;headers:string[];rows:Cell[][];excluded:number[];sourceCompanyListIds:number[];companyIds:number[];companyCount:number;cleanedWorkbookId:number|null;creditsUsed?:number|null;splitFromSheetId?:number;createdBy:{name:string};updatedBy:{name:string};createdAt:string;updatedAt:string;history:{at:string;by:string;action:string;fields?:string[]}[];canEdit:boolean}
export const CONTACT_LIST_STATUS_LABEL:Record<ContactListStatus,string>={draft:'Draft',cleaned:'Cleaned',submitted:'Submitted',archived:'Archived'}
/** Company list id → the contact lists made from it, from one contact-list listing. */
export function linkedContactLists(lists:readonly ContactListSummary[]):Map<number,ContactListSummary[]>{
 const out=new Map<number,ContactListSummary[]>()
 for(const l of lists)for(const id of l.sourceCompanyListIds){const a=out.get(id)||[];a.push(l);out.set(id,a)}
 return out
}

/** What a saved research list keeps, whichever kind it is. */
export type ListDraft={name:string;sheet:Sheet;excluded:Set<number>;links:number[]}
const sameCell=(a:Cell|undefined,b:Cell|undefined)=>a===b||text(a)===text(b)
/** True when both sheets would be saved as the same rows. Rows an edit did not touch are the
 * same objects, so this stays quick on a 10,000-row list. */
export function sameRows(a:{sheet:Sheet;excluded:ReadonlySet<number>},b:{sheet:Sheet;excluded:ReadonlySet<number>}):boolean{
 if(a.sheet===b.sheet&&a.excluded===b.excluded)return true
 if(a.sheet.headers.length!==b.sheet.headers.length||a.sheet.headers.some((h,i)=>h!==b.sheet.headers[i]))return false
 const x=savedRows(a.sheet,a.excluded),y=savedRows(b.sheet,b.excluded)
 return x.rows.length===y.rows.length&&x.excluded.length===y.excluded.length&&x.excluded.every((r,i)=>r===y.excluded[i])&&x.rows.every((r,i)=>r===y.rows[i]||a.sheet.headers.every((_,c)=>sameCell(r[c],y.rows[i][c])))
}
export const sameDraft=(a:ListDraft,b:ListDraft)=>a.name.trim()===b.name.trim()&&a.links.length===b.links.length&&a.links.every(l=>b.links.includes(l))&&sameRows(a,b)
/** Contacts at each website of these contact lists: how many people, and in which lists. */
export function contactsByDomain(lists:readonly Pick<ContactList,'listId'|'headers'|'rows'>[]):Map<string,{contacts:number;lists:number[]}>{
 const out=new Map<string,{contacts:number;lists:number[]}>()
 for(const l of lists){
  const web=findColumn(l.headers,DOMAIN_COLUMNS);if(web<0)continue
  for(const r of l.rows){const d=normalizeDomain(text(r[web]));if(!d)continue;const e=out.get(d)||{contacts:0,lists:[]};e.contacts++;if(!e.lists.includes(l.listId))e.lists.push(l.listId);out.set(d,e)}
 }
 return out
}
/** The rows of a contact list that can go to each channel: a phone for calls, an email for mail. */
export function channelRows(sheet:Sheet,excluded:ReadonlySet<number>,channel:'call'|'email'):Sheet{
 const at=channel==='call'?sheet.headers.flatMap((h,i)=>/^contact phone \d+$/i.test(h)?[i]:[]):[findColumn(sheet.headers,EMAIL_COLUMNS)].filter(i=>i>=0)
 return {name:channel==='call'?'CALL_DATA':'EMAIL_DATA',headers:sheet.headers,rows:sheet.rows.filter((r,i)=>!excluded.has(i)&&!blankRow(r)&&at.some(c=>channel==='email'?EMAIL.test(text(r[c])):text(r[c])))}
}
export function sheetsToXlsx(sheets:readonly Sheet[]):Uint8Array{
 const wb=XLSX.utils.book_new()
 for(const s of sheets)XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([s.headers,...s.rows]),s.name.slice(0,31)||'Sheet')
 return new Uint8Array(XLSX.write(wb,{type:'array',bookType:'xlsx'}) as ArrayBuffer)
}
export function sheetToCsv(sheet:Sheet):string{
 const cell=(v:Cell|undefined)=>{const t=String(v??'');return /[",\r\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t}
 return '\ufeff'+[sheet.headers,...sheet.rows].map(r=>sheet.headers.map((_,i)=>cell(r[i])).join(',')).join('\r\n')
}
