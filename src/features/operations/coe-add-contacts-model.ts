import {CONTACT_RAW_HEADERS,normalizeDomain,type Cell,type Sheet} from './coe-cleaner-model.ts'

/** Add Contacts: every source is turned into RAW rows (CONTACT_RAW_HEADERS), checked against
 * the Cleaner's removal rules, DNP and the destination list, then appended without repeats. */
const text=(v:Cell|undefined)=>String(v??'').trim()
const norm=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]/g,'')
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export const FILE_SOURCE='File Import'
export const SOURCE_NAMES=['COE Master','Seamless API',FILE_SOURCE,'Manual Entry'] as const

const ALIASES:Record<string,string[]>={
 'First Name':['First Name','FirstName','First','Given Name'],
 'Last Name':['Last Name','LastName','Last','Surname','Family Name'],
 Title:['Title','Job Title','Designation','Position'],
 'Company Name':['Company Name','Company','Account Name','Organization','Organisation'],
 Website:['Website','Company Website','Company Domain','Company Domain Name','Domain','Web Address'],
 'Email 1':['Email 1','Email1','Email','Email ID','Email Address','Primary Email','Work Email','Business Email'],
 'Contact Phone 1':['Contact Phone 1','Contact Phone','Direct Phone','Phone','Mobile','Mobile Phone','Phone Number'],
 'Company Phone 1':['Company Phone 1','Company Phone','Office Phone','HQ Phone'],
 'Contact City':['Contact City','City'],
 'Contact State':['Contact State','State','Region'],
 'Contact Country':['Contact Country','Country'],
 'LinkedIn URL':['LinkedIn URL','LinkedIn','LinkedIn Profile','Li Profile Url'],
 Source:['Source']
}

/** For each RAW header, the file column it comes from (-1 when none). Exact RAW names win. */
export function detectMapping(headers:readonly string[]):number[]{
 const keys=headers.map(h=>norm(h)),used=new Set<number>()
 return CONTACT_RAW_HEADERS.map(h=>{
  for(const a of [h,...(ALIASES[h]||[])]){const i=keys.indexOf(norm(a));if(i>=0&&!used.has(i)){used.add(i);return i}}
  return -1
 })
}

/** File rows in RAW layout. A row's own Source is kept, so a re-imported Seamless export stays Seamless. */
export function mappedRows(sheet:Sheet,mapping:readonly number[],source:string=FILE_SOURCE):Cell[][]{
 const src=CONTACT_RAW_HEADERS.indexOf('Source')
 return sheet.rows
  .map(r=>CONTACT_RAW_HEADERS.map((_,h)=>mapping[h]>=0?r[mapping[h]]??'':''))
  .filter(r=>r.some(v=>text(v)))
  .map(r=>{if(!text(r[src]))r[src]=source;return r})
}

const idx=(headers:readonly string[],name:string)=>headers.indexOf(name)
/** One identity per contact: the email, else first and last name at the website. */
export function contactIdentity(headers:readonly string[],row:readonly Cell[]):string{
 const email=text(row[idx(headers,'Email 1')]).toLowerCase()
 if(EMAIL.test(email))return 'e:'+email
 const first=text(row[idx(headers,'First Name')]).toLowerCase(),last=text(row[idx(headers,'Last Name')]).toLowerCase(),site=normalizeDomain(text(row[idx(headers,'Website')]))
 return first||last?'n:'+first+'|'+last+'|'+site:''
}

export type Reason='qbo'|'dnp'|'duplicate'|'repeat'|'wrong-number'|'bounced'|'unreachable'
export const REASON_LABEL:Record<Reason,string>={qbo:'QBO (Meeting, NDA or RFQ)',dnp:'Do not prospect',duplicate:'Already in this list',repeat:'Repeated in this batch','wrong-number':'Wrong number on record',bounced:'Email bounced before',unreachable:'No usable email or phone'}
/** Headline order: each contact is counted once, under its first reason in this order. */
type Headline='qbo'|'dnp'|'duplicate'|'repeat'|'unreachable'
export const HEADLINE:Headline[]=['qbo','dnp','duplicate','repeat','unreachable']
export type Checked={reasons:Reason[];eligible:boolean}
export type Breakdown={original:number;qbo:number;dnp:number;duplicate:number;repeat:number;unreachable:number;eligible:number}
export type EligibilityFacts={qbo:ReadonlySet<string>;wrongNumber:ReadonlySet<string>;bounced:ReadonlySet<string>;dnpDomains:ReadonlySet<string>;destination:ReadonlySet<string>}

/** Per-row reasons plus non-overlapping totals. Wrong number and bounced are shown on the row,
 * but only exclude a contact when no usable email or phone is left (the Cleaner removes the
 * bad channel itself). */
export function checkEligibility(rows:readonly Cell[][],facts:EligibilityFacts,headers:readonly string[]=CONTACT_RAW_HEADERS):{rows:Checked[];totals:Breakdown}{
 const e=idx(headers,'Email 1'),p=idx(headers,'Contact Phone 1'),w=idx(headers,'Website'),seen=new Set<string>()
 const totals:Breakdown={original:rows.length,qbo:0,dnp:0,duplicate:0,repeat:0,unreachable:0,eligible:0}
 const out=rows.map(row=>{
  const reasons:Reason[]=[],email=text(row[e]).toLowerCase(),key=contactIdentity(headers,row)
  if(email&&facts.qbo.has(email))reasons.push('qbo')
  if(facts.dnpDomains.has(normalizeDomain(text(row[w]))))reasons.push('dnp')
  if(key&&facts.destination.has(key))reasons.push('duplicate')
  else if(key&&seen.has(key))reasons.push('repeat')
  if(key)seen.add(key)
  const wrong=!!email&&facts.wrongNumber.has(email),bounced=!!email&&facts.bounced.has(email)
  if(wrong)reasons.push('wrong-number')
  if(bounced)reasons.push('bounced')
  const emailOk=EMAIL.test(email)&&!bounced,phoneOk=!!text(row[p])&&!wrong
  if(!emailOk&&!phoneOk)reasons.push('unreachable')
  const head=HEADLINE.find(r=>reasons.includes(r))
  if(head)totals[head]++;else totals.eligible++
  return {reasons,eligible:!head}
 })
 return {rows:out,totals}
}

/** Appends RAW rows to the list in its own column order, adding any RAW column it lacks.
 * Contacts already in the list (same identity) are skipped, so repeating an add changes nothing. */
export function appendContacts(dest:Sheet,rows:readonly Cell[][]):{sheet:Sheet;added:number;alreadyPresent:number}{
 const headers=[...dest.headers]
 for(const h of CONTACT_RAW_HEADERS)if(!headers.includes(h))headers.push(h)
 const widen=(r:readonly Cell[])=>headers.map((_,i)=>i<r.length?r[i]:'')
 const existing=dest.rows.map(widen),keys=new Set(existing.map(r=>contactIdentity(headers,r)).filter(Boolean))
 const at=CONTACT_RAW_HEADERS.map(h=>headers.indexOf(h))
 let added=0,alreadyPresent=0
 for(const r of rows){
  const row:Cell[]=headers.map(()=>'' as Cell);at.forEach((to,from)=>{row[to]=r[from]??''})
  const key=contactIdentity(headers,row)
  if(key&&keys.has(key)){alreadyPresent++;continue}
  if(key)keys.add(key)
  existing.push(row);added++
 }
 return {sheet:{...dest,headers,rows:existing},added,alreadyPresent}
}

export const destinationKeys=(sheet:Sheet)=>new Set(sheet.rows.map(r=>contactIdentity(sheet.headers,r)).filter(Boolean))
export const rawDomains=(rows:readonly Cell[][])=>[...new Set(rows.map(r=>normalizeDomain(text(r[CONTACT_RAW_HEADERS.indexOf('Website')]))).filter(Boolean))]
