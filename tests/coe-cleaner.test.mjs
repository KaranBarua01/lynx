import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import {handleCoeCleaner,coeCleanerUpstreamPath} from '../src/integrations/coe-cleaner/gateway.ts'
import {readSheet,sheetToXlsx,qualityFlags,flaggedRows,laterDuplicates,findReplace,cleanText,setCell,pickDelivery,acceptedCleanerFile,mergePending} from '../src/features/operations/coe-cleaner-model.ts'

const JOB='lynx-00000000-0000-4000-8000-000000000001'
const TOKEN='t'.repeat(40)
const COOKIE='__Host-lynx-otp='+'a'.repeat(43)
function env(calls=[]){
 const now=Date.now()
 return {
  LYNX_SLACK_OTP_ENABLED:'true',LYNX_OTP_HASH_SECRET:'s'.repeat(40),LYNX_OTP_DISPATCH_TOKEN:'d'.repeat(40),
  LYNX_OTP_RATE_LIMITER:{async limit(){return {success:true}}},CHUCK_OTP_DELIVERY:{async fetch(){return new Response('{}')}},
  CHUCK_INSIGHTS_INTERNAL_TOKEN:TOKEN,
  injcoedb:{prepare(){return {bind(){return this},async first(){return {public_id:'emp_1',slack_member_id:'U0COE',display_name:'Test COE',role:'coe',active:1,token_hash:'x',created_ms:now-1000,idle_expires_ms:now+3600000,absolute_expires_ms:now+7200000,last_active_ms:now,revoked_ms:null}}}}},
  CHUCK_DATA_ENGINE:{async fetch(r){calls.push({url:r.url,method:r.method,headers:Object.fromEntries(r.headers),body:r.body?await r.arrayBuffer():null});return r.url.includes('/file?')?new Response('a,b',{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="x.csv"','X-Secret':'no'}}):Response.json({ok:true,job:{jobId:JOB,status:'READY'}})}}
 }
}
const url=p=>'https://lynx.example/api/coe-cleaner/'+p

test('Cleaner gateway only forwards known actions with strict parameters',()=>{
 assert.equal(coeCleanerUpstreamPath('options',new URLSearchParams()),'/v1/coe/lynx-cleaner/options')
 assert.equal(coeCleanerUpstreamPath('status',new URLSearchParams({job:JOB})),'/v1/coe/lynx-cleaner/status?job='+JOB)
 assert.equal(coeCleanerUpstreamPath('file',new URLSearchParams({job:JOB,kind:'csv'})),'/v1/coe/lynx-cleaner/file?job='+JOB+'&kind=csv')
 assert.equal(coeCleanerUpstreamPath('file',new URLSearchParams({job:JOB,kind:'pdf'})),null)
 assert.equal(coeCleanerUpstreamPath('status',new URLSearchParams({job:'../etc'})),null)
 assert.equal(coeCleanerUpstreamPath('status',new URLSearchParams({job:JOB,extra:'1'})),null)
 assert.equal(coeCleanerUpstreamPath('options',new URLSearchParams({x:'1'})),null)
 assert.equal(coeCleanerUpstreamPath('delete',new URLSearchParams()),null)
})

test('Cleaner gateway refuses wrong methods, cross-origin writes and missing sign-in',async()=>{
 assert.equal((await handleCoeCleaner(new Request(url('nope')),env())).status,404)
 assert.equal((await handleCoeCleaner(new Request(url('start')),env())).status,405)
 assert.equal((await handleCoeCleaner(new Request(url('save?job='+JOB),{method:'POST'}),env())).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('save?job='+JOB),{method:'POST',headers:{Origin:'https://evil.example'}}),env())).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('options')),env())).status,401)
 const noEngine={...env(),CHUCK_DATA_ENGINE:undefined}
 assert.equal((await handleCoeCleaner(new Request(url('options'),{headers:{Cookie:COOKIE}}),noEngine)).status,503)
})

test('Cleaner gateway passes the session hash and token to CHUCK, never to the browser',async()=>{
 const calls=[]
 const res=await handleCoeCleaner(new Request(url('status?job='+JOB),{headers:{Cookie:COOKIE}}),env(calls))
 assert.equal(res.status,200)
 assert.equal(calls[0].url,'https://chuck-data-engine.internal/v1/coe/lynx-cleaner/status?job='+JOB)
 assert.equal(calls[0].headers['x-chuck-insights-token'],TOKEN)
 assert.match(calls[0].headers['x-lynx-session-hash'],/^[a-f0-9]{64}$/)
 const body=await res.text()
 assert.doesNotMatch(body,new RegExp(TOKEN))
 assert.equal(res.headers.get('Cache-Control'),'private, no-store')
 const file=await handleCoeCleaner(new Request(url('file?job='+JOB+'&kind=csv'),{headers:{Cookie:COOKIE}}),env())
 assert.equal(file.headers.get('Content-Disposition'),'attachment; filename="x.csv"')
 assert.equal(file.headers.get('X-Secret'),null)
})

test('Cleaner gateway forwards multipart uploads and refuses oversized ones',async()=>{
 const calls=[]
 const form=new FormData();form.set('raw',new File(['a'],'raw.csv'));form.set('mapping',new File(['b'],'map.csv'));form.set('clientId','2001')
 const upload=new Request(url('start'),{method:'POST',body:form,headers:{Origin:'https://lynx.example',Cookie:COOKIE}})
 const res=await handleCoeCleaner(upload,env(calls))
 assert.equal(res.status,200)
 assert.match(calls[0].headers['content-type'],/^multipart\/form-data; boundary=/)
 assert.ok(calls[0].body.byteLength>0)
 const big=new Request(url('start'),{method:'POST',body:'x',headers:{Origin:'https://lynx.example',Cookie:COOKIE,'Content-Type':'multipart/form-data; boundary=x','Content-Length':String(30*1024*1024)}})
 assert.equal((await handleCoeCleaner(big,env())).status,413)
 const json=new Request(url('start'),{method:'POST',body:'{}',headers:{Origin:'https://lynx.example',Cookie:COOKIE,'Content-Type':'application/json'}})
 assert.equal((await handleCoeCleaner(json,env())).status,415)
})

function rawBook(){
 const wb=XLSX.utils.book_new()
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Notes'],['ignore']]),'README')
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
  ['First Name','Company Name','Website','Email 1','Contact Phone 1'],
  ['Ada','  Harbor   Pump ','harborpump.example','ada@harborpump.example',3125550101],
  ['Grace','','ridge.example','not-an-email',2065550102],
  ['Alan','Westfield','','ADA@harborpump.example',''],
  ['Ada','  Harbor   Pump ','harborpump.example','ada@harborpump.example',3125550101]
 ]),'RAW_DATA')
 return new Uint8Array(XLSX.write(wb,{type:'array',bookType:'xlsx'}))
}

test('pre-clean sheet reads RAW_DATA, flags quality issues and keeps cell types on export',()=>{
 const sheet=readSheet(rawBook(),'raw.xlsx')
 assert.equal(sheet.name,'RAW_DATA')
 assert.deepEqual(sheet.headers,['First Name','Company Name','Website','Email 1','Contact Phone 1'])
 const f=qualityFlags(sheet)
 assert.deepEqual(f.missingCompany,[1]);assert.deepEqual(f.missingDomain,[2]);assert.deepEqual(f.invalidEmail,[1]);assert.deepEqual(f.duplicateEmail,[2,3])
 assert.deepEqual([...flaggedRows(qualityFlags(sheet,new Set([3])))].sort(),[1,2])
 const out=readSheet(sheetToXlsx(sheet,new Set([3])),'x.xlsx')
 assert.equal(out.name,'RAW_DATA');assert.equal(out.rows.length,3)
 assert.equal(typeof out.rows[0][4],'number','phone numbers stay numbers')
})

test('pre-clean tools: duplicates, find and replace, clean text and cell edit',()=>{
 const sheet=readSheet(rawBook(),'raw.xlsx')
 assert.deepEqual(laterDuplicates(sheet,[0,3]),[3])
 assert.deepEqual(laterDuplicates(sheet,[]),[])
 const r=findReplace(sheet,'HARBOR','Harbour',1)
 assert.equal(r.count,2);assert.equal(r.sheet.rows[0][1],'  Harbour   Pump ');assert.equal(r.sheet.rows[0][2],'harborpump.example')
 assert.equal(findReplace(sheet,'a.b','x').count,0,'literal, not regex')
 const c=cleanText(sheet)
 assert.equal(c.sheet.rows[0][1],'Harbor Pump');assert.equal(c.sheet.rows[0][4],3125550101)
 assert.equal(setCell(sheet,1,1,'Ridge Valve').rows[1][1],'Ridge Valve');assert.equal(sheet.rows[1][1],'')
})

test('file checks, weekly delivery choice and pending list',()=>{
 assert.equal(acceptedCleanerFile('a.xlsx',10),'')
 assert.match(acceptedCleanerFile('a.pdf',10),/Use an/)
 assert.match(acceptedCleanerFile('a.csv',11*1024*1024),/10 MB/)
 const cycles=[{recordVersion:3,cycle:{cycleNumber:1,state:'COMPLETED',deliveries:[]}},{recordVersion:7,cycle:{cycleNumber:2,state:'ACTIVE',deliveries:[{id:'w3',week:3,status:'PENDING'},{id:'w1',week:1,status:'COMPLETED'},{id:'w2',week:2,status:'IN_PROGRESS'}]}}]
 assert.deepEqual(pickDelivery(cycles),{cycleNumber:2,expectedVersion:7,deliveryId:'w2',week:2})
 cycles[1].cycle.deliveries.forEach(d=>{d.status='COMPLETED'})
 assert.equal(pickDelivery(cycles).deliveryId,'w3','all done: extra sheet on the latest week')
 assert.equal(pickDelivery([{recordVersion:1,cycle:{cycleNumber:1,state:'CANCELLED',deliveries:[]}}]),null)
 const old={jobId:'a',campaignId:null,clientId:1,createdAt:new Date(Date.now()-20*86400000).toISOString()}
 const list=mergePending([old,{jobId:'b',campaignId:'c',clientId:1,createdAt:new Date().toISOString()}],{jobId:'b',campaignId:'c',clientId:1,createdAt:new Date().toISOString(),done:true})
 assert.deepEqual(list.map(x=>[x.jobId,!!x.done]),[['b',true]])
})

import {parseCompanyPaste,checkCompanies,normalizeDomain,coeMasterToRaw,mergeContactRows,CONTACT_RAW_HEADERS,blankCompanySheet} from '../src/features/operations/coe-cleaner-model.ts'

test('company paste: header dropped, empty websites wait, duplicates and bad websites flagged',()=>{
 const s=parseCompanyPaste('Company\tWebsite\nHarbor Pump\thttps://www.HarborPump.com/about\nNo Site Inc\t\nRidge Valve\tridgevalve.com\nHarbor again\tharborpump.com\nBad\tnot a site\n\n')
 assert.deepEqual(s.headers,['Company','Website'])
 assert.equal(s.rows.length,5)
 assert.deepEqual(checkCompanies(s).map(c=>c.state),['ready','no-website','ready','duplicate','bad-website'])
 assert.equal(checkCompanies(s)[0].domain,'harborpump.com')
 assert.equal(parseCompanyPaste('Acme\nBeta').rows[1][1],'','single-column paste keeps the website empty')
 assert.deepEqual(parseCompanyPaste('Company, Website\nHarbor Pump, harborpump.com\nAcme, Inc., https://acme.com\nBeta, Ltd.\nGamma,').rows,[['Harbor Pump','harborpump.com'],['Acme, Inc.','https://acme.com'],['Beta, Ltd.',''],['Gamma','']],'a comma separates only before a website')
 assert.deepEqual(parseCompanyPaste('Website\nacme.com\nhttps://www.beta.com/about').rows,[['','acme.com'],['','https://www.beta.com/about']],'websites only')
 assert.deepEqual(checkCompanies(blankCompanySheet(2)).map(c=>c.state),['blank','blank'])
 assert.equal(normalizeDomain('buyer@WWW.acme.com'),'acme.com')
})

test('COE Master rows map to the RAW layout and merge ahead of Seamless without duplicate emails',()=>{
 const own=coeMasterToRaw({first_name:'Ada',last_name:'L',job_title:'Buyer',company_name:'Harbor',company_domain_name:'harborpump.com',email_id:'ada@harborpump.com',contact_phone:'+1 312 555 0101',company_phone:null,state:'Illinois',country:'United States',linkedin_url:''})
 const at=h=>CONTACT_RAW_HEADERS.indexOf(h)
 assert.equal(own[at('Title')],'Buyer');assert.equal(own[at('Website')],'harborpump.com');assert.equal(own[at('Source')],'COE Master');assert.equal(own[at('Company Phone 1')],'')
 const seamless=[...own];seamless[at('Source')]='Seamless API'
 const other=CONTACT_RAW_HEADERS.map(()=>'');other[at('Email 1')]='new@ridge.com'
 const merged=mergeContactRows([own],[seamless,other])
 assert.equal(merged.name,'RAW_DATA');assert.equal(merged.rows.length,2);assert.equal(merged.rows[0][at('Source')],'COE Master')
 const dncRow=[...other];dncRow[at('Email 1')]='dnc@ridge.com';dncRow[at('Contact Phone 1 Do Not Call')]='Yes'
 assert.deepEqual(qualityFlags(mergeContactRows([],[dncRow])).doNotCall,[0])
 const cleanerPicksUp=readSheet(sheetToXlsx(merged),'x.xlsx')
 assert.deepEqual(cleanerPicksUp.headers,CONTACT_RAW_HEADERS)
})

test('contact routes forward only to the CHUCK contacts service with strict parameters',async()=>{
 const CJ='contacts-00000000-0000-4000-8000-000000000001'
 assert.equal(coeCleanerUpstreamPath('contacts/availability',new URLSearchParams()),'/v1/coe/lynx-contacts/availability')
 assert.equal(coeCleanerUpstreamPath('contacts/start',new URLSearchParams()),'/v1/coe/lynx-contacts/start')
 assert.equal(coeCleanerUpstreamPath('contacts/status',new URLSearchParams({job:CJ})),'/v1/coe/lynx-contacts/status?job='+CJ)
 assert.equal(coeCleanerUpstreamPath('contacts/status',new URLSearchParams({job:JOB})),null)
 assert.equal(coeCleanerUpstreamPath('contacts/delete',new URLSearchParams()),null)
 const calls=[]
 const res=await handleCoeCleaner(new Request(url('contacts/start'),{method:'POST',body:JSON.stringify({clientId:2001,companies:[]}),headers:{Origin:'https://lynx.example',Cookie:COOKIE,'Content-Type':'application/json'}}),env(calls))
 assert.equal(res.status,200)
 assert.equal(calls[0].url,'https://chuck-data-engine.internal/v1/coe/lynx-contacts/start')
 assert.equal(calls[0].headers['content-type'],'application/json')
 const big=new Request(url('contacts/start'),{method:'POST',body:'x'.repeat(60001),headers:{Origin:'https://lynx.example',Cookie:COOKIE,'Content-Type':'application/json'}})
 assert.equal((await handleCoeCleaner(big,env())).status,413)
 assert.equal((await handleCoeCleaner(new Request(url('contacts/start'),{method:'POST',body:'{}',headers:{Origin:'https://evil.example',Cookie:COOKIE,'Content-Type':'application/json'}}),env())).status,403)
})

test('COE data routes forward only known actions with strict parameters',()=>{
 assert.equal(coeCleanerUpstreamPath('data/access',new URLSearchParams()),'/v1/coe/lynx-data/access')
 assert.equal(coeCleanerUpstreamPath('data/bridge/apply',new URLSearchParams()),'/v1/coe/lynx-data/bridge/apply')
 assert.equal(coeCleanerUpstreamPath('data/reuse/prepare',new URLSearchParams({x:'1'})),null)
 const key='cleaner/lynx-files/00000000-0000-4000-8000-000000000001/reuse/Example.csv'
 assert.equal(coeCleanerUpstreamPath('data/file',new URLSearchParams({key})),'/v1/coe/lynx-data/file?'+new URLSearchParams({key}))
 assert.equal(coeCleanerUpstreamPath('data/file',new URLSearchParams({key:'Client Verification Workbooks/x.xlsx'})),null)
 assert.equal(coeCleanerUpstreamPath('data/job',new URLSearchParams({id:'#COE_Data_Upsert_2026-12-22_bridge_lynx_0a1b2c3d'})),'/v1/coe/lynx-data/job?id=%23COE_Data_Upsert_2026-12-22_bridge_lynx_0a1b2c3d')
 assert.equal(coeCleanerUpstreamPath('data/job',new URLSearchParams({id:'#COE_Bridge_Daily_2026-12-22'})),null)
 assert.equal(coeCleanerUpstreamPath('data/delete',new URLSearchParams()),null)
})

test('COE data writes are same-origin JSON and reach CHUCK with the session',async()=>{
 const calls=[]
 const res=await handleCoeCleaner(new Request(url('data/bridge/apply'),{method:'POST',body:JSON.stringify({requestId:'x'}),headers:{Origin:'https://lynx.example',Cookie:COOKIE,'Content-Type':'application/json'}}),env(calls))
 assert.equal(res.status,200)
 assert.equal(calls[0].url,'https://chuck-data-engine.internal/v1/coe/lynx-data/bridge/apply')
 assert.match(calls[0].headers['x-lynx-session-hash'],/^[a-f0-9]{64}$/)
 assert.equal((await handleCoeCleaner(new Request(url('data/bridge/apply'),{method:'POST',body:'{}',headers:{Origin:'https://evil.example',Cookie:COOKIE,'Content-Type':'application/json'}}),env())).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('data/outreach/apply'),{method:'POST',body:'x',headers:{Origin:'https://lynx.example',Cookie:COOKIE,'Content-Type':'text/plain'}}),env())).status,415)
})

function roleEnv(role,superAdmin,calls=[]){
 const base=env(calls),now=Date.now()
 return {...base,injcoedb:{prepare(sql){return {bind(){return this},async first(){
  if(sql.includes('lynx_admin_full_grants'))return superAdmin?{allowed:1}:null
  if(sql.includes('lynx_management_read_grants'))return null
  return {public_id:'emp_1',slack_member_id:superAdmin?'U0AVDCE4CNB':'U0PM',display_name:'X',role,active:1,token_hash:'x',created_ms:now-1000,idle_expires_ms:now+3600000,absolute_expires_ms:now+7200000,last_active_ms:now,revoked_ms:null}
 }}}}}
}
test('server rule: Super Admins may use the Cleaner and Find contacts, not COE data; other roles are refused',async()=>{
 const calls=[]
 assert.equal((await handleCoeCleaner(new Request(url('options'),{headers:{Cookie:COOKIE}}),roleEnv('pm',true,calls))).status,200)
 assert.equal((await handleCoeCleaner(new Request(url('contacts/availability'),{headers:{Cookie:COOKIE}}),roleEnv('pm',true))).status,200)
 assert.equal((await handleCoeCleaner(new Request(url('data/access'),{headers:{Cookie:COOKIE}}),roleEnv('pm',true))).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('options'),{headers:{Cookie:COOKIE}}),roleEnv('pm',false))).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('options'),{headers:{Cookie:COOKIE}}),roleEnv('sdr',false))).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('data/access'),{headers:{Cookie:COOKIE}}),roleEnv('coe_atl',false))).status,200)
 assert.equal(calls.length,1,'refusals never reach CHUCK')
})

import {companyIdLine,storedSeamlessRows,waitingSeamlessJobs,companySheetXlsx} from '../src/features/operations/coe-cleaner-model.ts'

test('saved sheet routes: strict parameters, same-origin JSON writes, COE or Super Admin only',async()=>{
 assert.equal(coeCleanerUpstreamPath('sheets/list',new URLSearchParams()),'/v1/coe/lynx-sheets/list')
 assert.equal(coeCleanerUpstreamPath('sheets/list',new URLSearchParams({archived:'1'})),'/v1/coe/lynx-sheets/list?archived=1')
 assert.equal(coeCleanerUpstreamPath('sheets/list',new URLSearchParams({archived:'yes'})),null)
 assert.equal(coeCleanerUpstreamPath('sheets/get',new URLSearchParams({id:'42'})),'/v1/coe/lynx-sheets/get?id=42')
 for(const id of ['0','-1','4.2','sheet-1','1e3','../x'])assert.equal(coeCleanerUpstreamPath('sheets/get',new URLSearchParams({id})),null,id)
 assert.equal(coeCleanerUpstreamPath('sheets/save',new URLSearchParams({id:'1'})),null)
 assert.equal(coeCleanerUpstreamPath('sheets/delete',new URLSearchParams()),null)
 const calls=[],h={Origin:'https://lynx.example',Cookie:COOKIE,'Content-Type':'application/json'}
 assert.equal((await handleCoeCleaner(new Request(url('sheets/save'),{method:'POST',body:JSON.stringify({sheetId:1,expectedVersion:1,patch:{name:'A'}}),headers:h}),env(calls))).status,200)
 assert.equal(calls[0].url,'https://chuck-data-engine.internal/v1/coe/lynx-sheets/save')
 assert.equal(calls[0].headers['content-type'],'application/json')
 assert.match(calls[0].headers['x-lynx-session-hash'],/^[a-f0-9]{64}$/)
 assert.equal((await handleCoeCleaner(new Request(url('sheets/get?id=1')),env())).status,401)
 assert.equal((await handleCoeCleaner(new Request(url('sheets/save'),{method:'POST',body:'{}',headers:{...h,Origin:'https://evil.example'}}),env())).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('sheets/save'),{method:'POST',body:'x',headers:{...h,'Content-Type':'text/plain'}}),env())).status,415)
 assert.equal((await handleCoeCleaner(new Request(url('sheets/save'),{method:'POST',body:'x',headers:{...h,'Content-Length':String(7*1024*1024)}}),env())).status,413)
 assert.equal((await handleCoeCleaner(new Request(url('sheets/get'),{method:'POST',body:'{}',headers:h}),env())).status,405)
 assert.equal((await handleCoeCleaner(new Request(url('sheets/list'),{headers:{Cookie:COOKIE}}),roleEnv('pm',true))).status,200)
 assert.equal((await handleCoeCleaner(new Request(url('sheets/list'),{headers:{Cookie:COOKIE}}),roleEnv('pm',false))).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('sheets/list'),{headers:{Cookie:COOKIE}}),roleEnv('sdr',false))).status,403)
})

test('sheet line, stored Seamless contacts and export',()=>{
 assert.equal(companyIdLine('Sheet A',[123,324,545]),'Sheet A | 123,324,545')
 assert.equal(companyIdLine('Sheet B',null),'Sheet B | ')
 const at=h=>CONTACT_RAW_HEADERS.indexOf(h)
 const row=(email,site)=>{const r=CONTACT_RAW_HEADERS.map(()=>'');r[at('Email 1')]=email;r[at('Website')]=site;r[at('Source')]='Seamless API';return r}
 const sheet={seamless:{searchedDomains:{},jobs:[{jobId:'j1',at:'',by:'',domains:2},{jobId:'j2',at:'',by:'',domains:1},{jobId:'j3',at:'',by:'',domains:1}],results:{
  j1:{status:'READY',error:'',creditsUsed:7,headers:CONTACT_RAW_HEADERS,rows:[row('a@acme.com','acme.com'),row('b@gone.com','gone.com')],perCompany:[]},
  j2:{status:'FAILED',error:'x',creditsUsed:null,headers:CONTACT_RAW_HEADERS,rows:[row('c@acme.com','acme.com')],perCompany:[]}}}}
 const rows=storedSeamlessRows(sheet,new Set(['acme.com']))
 assert.deepEqual(rows.map(r=>r[at('Email 1')]),['a@acme.com'],'only READY results for websites still on the sheet')
 assert.deepEqual(waitingSeamlessJobs(sheet).map(j=>j.jobId),['j3'])
 const book=XLSX.read(companySheetXlsx({name:'Sheet A',companies:[['Acme','acme.com'],['No site','']],rowCompanyIds:[123,null],companyIds:[123]}),{type:'array'})
 assert.deepEqual(book.SheetNames,['SUMMARY','COMPANIES'])
 assert.equal(book.Sheets.SUMMARY.A2.v,'Sheet A | 123')
 assert.deepEqual(XLSX.utils.sheet_to_json(book.Sheets.COMPANIES,{header:1,defval:''}),[['Company ID','Company','Website'],[123,'Acme','acme.com'],['','No site','']])
})

import {coeMasterPhone,contactSourceLine,displayColumns} from '../src/features/operations/coe-cleaner-model.ts'

test('COE Master phones: scientific-notation and "0" values fall back to a trustworthy e164 copy',()=>{
 assert.equal(coeMasterPhone('(312) 555-0101','13125550101'),'(312) 555-0101','a real stored phone is kept as is')
 assert.equal(coeMasterPhone('3.12556E+9','13125550101'),'+13125550101')
 assert.equal(coeMasterPhone('3.12556E+9','13125560000'),'','e164 rebuilt from the rounded value is not trusted')
 assert.equal(coeMasterPhone('0','13125550101'),'+13125550101')
 assert.equal(coeMasterPhone('0',''),'')
 assert.equal(coeMasterPhone(null,null),'')
 const at=h=>CONTACT_RAW_HEADERS.indexOf(h)
 const raw=coeMasterToRaw({email_id:'a@b.com',contact_phone:'3.12556E+9',contact_e164:'13125550101',company_phone:'1.8005E+10',company_e164:null})
 assert.equal(raw[at('Contact Phone 1')],'+13125550101');assert.equal(raw[at('Company Phone 1')],'')
})

test('contact source headline; the sheet shows the company first and the file keeps the RAW order',()=>{
 const at=h=>CONTACT_RAW_HEADERS.indexOf(h)
 const row=(src,email)=>{const r=CONTACT_RAW_HEADERS.map(()=>'');r[at('Source')]=src;r[at('Email 1')]=email;return r}
 const sheet=mergeContactRows([row('COE Master','a@x.com'),row('COE Master','b@x.com')],[row('Seamless API','c@y.com')])
 assert.equal(contactSourceLine(sheet,57),'3 contacts: 2 from our data, 1 from Seamless · 57 credits')
 assert.equal(contactSourceLine(sheet,null),'3 contacts: 2 from our data, 1 from Seamless')
 const cols=displayColumns(CONTACT_RAW_HEADERS)
 assert.equal(CONTACT_RAW_HEADERS[cols[0]],'Company Name');assert.equal(cols.length,CONTACT_RAW_HEADERS.length)
 assert.deepEqual(readSheet(sheetToXlsx(sheet),'x.xlsx').headers,CONTACT_RAW_HEADERS,'file order unchanged')
 assert.deepEqual(displayColumns(['A','B']),[0,1])
})

import {sortSheet,appendSheet,contactsKey} from '../src/features/operations/coe-cleaner-model.ts'

test('combined sheet tools: sort keeps unticked rows with their data; blanks sort last; numbers sort as numbers',()=>{
 const sheet={name:'RAW_DATA',headers:['Name','Rows','Source'],rows:[['Cy','10','COE Master'],['ada','9','Seamless API'],['','2','COE Master'],['Ben','100','COE Master']]}
 const up=sortSheet({sheet,excluded:new Set([1])},0,1)
 assert.deepEqual(up.sheet.rows.map(r=>r[0]),['ada','Ben','Cy',''])
 assert.deepEqual([...up.excluded],[0],'ada stays unticked')
 const down=sortSheet({sheet,excluded:new Set()},0,-1)
 assert.deepEqual(down.sheet.rows.map(r=>r[0]),['Cy','Ben','ada',''],'blank still last')
 assert.deepEqual(sortSheet({sheet,excluded:new Set()},1,1).sheet.rows.map(r=>r[1]),['2','9','10','100'])
})

test('combined sheet tools: import appends rows by header name',()=>{
 const sheet={name:'RAW_DATA',headers:['Company Name','Email 1','Source'],rows:[['Acme','a@acme.com','COE Master']]}
 const imported=appendSheet(sheet,readSheet(sheetToXlsx({name:'X',headers:['Email 1','Company Name','Extra'],rows:[['i@imp.com','Imp','x']]}),'x.xlsx'))
 assert.equal(imported.count,1);assert.deepEqual(imported.sheet.rows[1],['Imp','i@imp.com','']);assert.deepEqual(imported.unmatched,['Extra'])
 const noHeader=appendSheet(sheet,{name:'X',headers:['a','b','c'],rows:[['Yo','y@yo.com','COE Master']]})
 assert.deepEqual(noHeader.sheet.rows[1],['Yo','y@yo.com','COE Master'],'no matching headers: columns in order')
})

test('contactsKey matches how CHUCK stores a sheet, so a round trip is not a conflict',()=>{
 const rows=[['Ada ',12,'COE Master']]
 assert.equal(contactsKey(['First Name','Phone','Source'],rows,new Set([0])),contactsKey(['First Name','Phone','Source'],[['Ada','12','COE Master']],[0]))
 assert.notEqual(contactsKey(['A'],[['x']]),contactsKey(['A'],[['y']]))
})

test('contact list routes: strict parameters, same-origin JSON writes, COE or Super Admin only',async()=>{
 assert.equal(coeCleanerUpstreamPath('contact-lists/list',new URLSearchParams()),'/v1/coe/lynx-contact-lists/list')
 assert.equal(coeCleanerUpstreamPath('contact-lists/list',new URLSearchParams({clientId:'2015',companyListId:'41',campaignId:'2015-04-12-2026',archived:'1'})),'/v1/coe/lynx-contact-lists/list?clientId=2015&companyListId=41&campaignId=2015-04-12-2026&archived=1')
 for(const bad of [{clientId:'x'},{campaignId:'drop table'},{archived:'yes'},{other:'1'}])assert.equal(coeCleanerUpstreamPath('contact-lists/list',new URLSearchParams(bad)),null,JSON.stringify(bad))
 assert.equal(coeCleanerUpstreamPath('contact-lists/get',new URLSearchParams({id:'7'})),'/v1/coe/lynx-contact-lists/get?id=7')
 assert.equal(coeCleanerUpstreamPath('contact-lists/get',new URLSearchParams({id:'0'})),null)
 assert.equal(coeCleanerUpstreamPath('contact-lists/delete',new URLSearchParams()),null)
 assert.equal(coeCleanerUpstreamPath('contact-lists/lookup-master',new URLSearchParams()),'/v1/coe/lynx-contact-lists/lookup-master')
 assert.equal(coeCleanerUpstreamPath('contact-lists/restore-revision',new URLSearchParams()),'/v1/coe/lynx-contact-lists/restore-revision')
 assert.equal(coeCleanerUpstreamPath('contact-lists/revision',new URLSearchParams({id:'3',version:'12'})),'/v1/coe/lynx-contact-lists/revision?id=3&version=12')
 for(const bad of [{id:'3'},{id:'3',version:'0'},{id:'x',version:'1'},{id:'3',version:'1',extra:'1'}])assert.equal(coeCleanerUpstreamPath('contact-lists/revision',new URLSearchParams(bad)),null,JSON.stringify(bad))
 assert.equal(coeCleanerUpstreamPath('contact-lists/submit',new URLSearchParams()),'/v1/coe/lynx-contact-lists/submit')
 assert.equal((await handleCoeCleaner(new Request(url('contact-lists/submit'),{method:'POST',body:'{}',headers:{Origin:'https://evil.example',Cookie:COOKIE,'Content-Type':'application/json'}}),env())).status,403)
 for(const a of ['confirm','cancel']){assert.equal(coeCleanerUpstreamPath('contacts/'+a,new URLSearchParams()),'/v1/coe/lynx-contacts/'+a);assert.equal(coeCleanerUpstreamPath('contacts/'+a,new URLSearchParams({job:'x'})),null)}
 assert.equal((await handleCoeCleaner(new Request(url('contacts/confirm'),{method:'POST',body:'{}',headers:{Origin:'https://evil.example',Cookie:COOKIE,'Content-Type':'application/json'}}),env())).status,403)
 assert.equal(coeCleanerUpstreamPath('contact-lists/eligibility',new URLSearchParams()),'/v1/coe/lynx-contact-lists/eligibility')
 assert.equal(coeCleanerUpstreamPath('contact-lists/eligibility',new URLSearchParams({x:'1'})),null)
 const calls=[],h={Origin:'https://lynx.example',Cookie:COOKIE,'Content-Type':'application/json'}
 assert.equal((await handleCoeCleaner(new Request(url('contact-lists/save'),{method:'POST',body:JSON.stringify({listId:1,expectedVersion:1,patch:{}}),headers:h}),env(calls))).status,200)
 assert.equal(calls[0].url,'https://chuck-data-engine.internal/v1/coe/lynx-contact-lists/save')
 assert.equal((await handleCoeCleaner(new Request(url('contact-lists/save'),{method:'POST',body:'{}',headers:{...h,Origin:'https://evil.example'}}),env())).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('contact-lists/create'),{method:'POST',body:'x',headers:{...h,'Content-Length':String(9*1024*1024)}}),env())).status,413)
 assert.equal((await handleCoeCleaner(new Request(url('contact-lists/list'),{headers:{Cookie:COOKIE}}),roleEnv('pm',false))).status,403)
 assert.equal((await handleCoeCleaner(new Request(url('contact-lists/list'),{headers:{Cookie:COOKIE}}),roleEnv('pm',true))).status,200)
})

import {linkedContactLists} from '../src/features/operations/coe-cleaner-model.ts'
test('linkedContactLists groups contact lists under every company list they came from',()=>{
 const l=(listId,ids)=>({listId,sourceCompanyListIds:ids})
 const m=linkedContactLists([l(1,[10]),l(2,[10,11]),l(3,[])])
 assert.deepEqual(m.get(10).map(x=>x.listId),[1,2])
 assert.deepEqual(m.get(11).map(x=>x.listId),[2])
 assert.equal(m.has(12),false)
})
