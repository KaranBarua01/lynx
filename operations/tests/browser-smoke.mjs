import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
const base = 'http://lynx-ops.test:4173'
// Serve the real local production bundle on a synthetic hosted origin so
// the secure OTP path is exercised, not the deliberately unauthenticated
// localhost demo path. Every API request is intercepted; no live writes.
await page.route(base+'/**',async route=>{
  const url=new URL(route.request().url())
  if(url.pathname.startsWith('/api/'))return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({ok:false,error:'Unmocked test API'})})
  const response=await route.fetch({maxRetries:route.request().method()==='GET'?2:0,url:'http://127.0.0.1:4173'+url.pathname+url.search,headers:{...route.request().headers(),host:'127.0.0.1:4173'}})
  return route.fulfill({response})
})
const account = { account_id:'2002', client_name:'Sample A', sir_name:'SIR Example', atl_name:'ATL Example',
  next_delivery_due_date:null,delivery_schedule_note:null,record_version:1 }
const verificationFile = { workbook_id:'verification-123',client_name:'Sample B',assigned_member_id:'U123',
  uploaded_by:'U456',original_filename:'Original Domain File.xlsx',stored_filename:'stored-file.xlsx',
  size_bytes:1000,uploaded_at_utc:'2026-11-26T11:00:00Z',expires_at_utc:'2026-12-26T11:00:00Z',
  notification_channel:'C01',notification_ts:'111.222',sent_at_utc:'2026-11-26T12:00:00Z',
  followup_at_utc:'2026-11-29T11:00:00Z' }
let sheet = { canonical_workbook_id:2002261102001,workbook_id:'8f5b2486-ea85-46e8-8d33-64a876c87118',
  workbook_name:'Sample A_2026_November_1_Industry.csv', processed_at:'2026-11-02T16:00:00Z',
  total_leads:398,account_id:'2002',client_name:'Sample A',sir_name:'SIR Example',atl_name:'ATL Example',
  campaign:'Industry',year:2026,month:'November',week:1,mapping_status:'MATCHED',
  sdr_sharing_status:null,sdr_shared_date:null,shared_to_atl_name:null,
  client_verification_status:null,client_shared_date:null,client_response_date:null,
  client_followup_due_date:null,campaign_focus:null,priority_notes:null,manager_notes:null,record_version:0 }
await page.route('**/api/lynx-auth/status',route =>
  route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,enabled:true})}))
await page.route('**/api/lynx-auth/session',route =>
  route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,user:{
    id:'test-employee',name:'Example Super Admin',role:'coe_atl',admin:true,superAdmin:true,readOnly:false,
  }})}))
await page.route('**/api/lynx-auth/activity',route=>route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'}))
await page.route('**/api/ops-campaigns/clients',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,canCreate:false,clients:[{client_id:2002,client_name:'Sample A',coe_name:'SIR Example',atl_name:'ATL Example'}]})}))
await page.route('**/api/operations/**',async route=>{
  const req=route.request(),url=new URL(req.url())
  if(req.method()!=='GET')throw Error('Read-only Operations Hub attempted to write')
  const json=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)})
  if(url.pathname==='/api/operations/accounts')return json({ok:true,accounts:[account]})
  if(url.pathname==='/api/operations/summary')return json({ok:true,today:'2026-11-02',
    cleaned_today:1,total_leads_today:398,shared:0,not_shared:0,
    unrecorded:1,awaiting_reply:0,scan_truncated:false})
  if(url.pathname==='/api/operations/sheets')return json({ok:true,total:1,sheets:[sheet],scan_truncated:false})
  if(url.pathname==='/api/operations/verifications')return json({ok:true,total:1,verifications:[verificationFile],scan_truncated:false})
  return route.fulfill({status:404,body:'Not found'})
})
try {
  await page.goto(base+'/COEOps',{waitUntil:'domcontentloaded'})
  await page.getByRole('heading',{name:'Operations Hub'}).waitFor()
  await page.getByText('398',{exact:true}).first().waitFor()
  await page.getByRole('button',{name:'Cleaned workbooks'}).click()
  await page.getByText('Sample A',{exact:true}).first().waitFor()
  await page.getByText('Workbook ID: 2002261102001',{exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:/Update Sample A/i}).count(),0)
  assert.equal(await page.getByText('Sample B',{exact:true}).count(),0)
  await page.getByRole('button',{name:'Client verification'}).click()
  await page.getByText('Sample B',{exact:true}).first().waitFor()
  await page.getByText('Original Domain File.xlsx',{exact:true}).first().waitFor()
  assert.equal(await page.getByText('Sample A',{exact:true}).count(),0)
  await page.getByRole('button',{name:'Accounts & due dates'}).click()
  assert.equal(await page.getByRole('button',{name:'Set date'}).count(),0)
  await page.screenshot({path:'operations/tests/operations-preview.png',fullPage:true})
  assert.deepEqual(errors,[])
  // Story-only workspace: a non-Super-Admin opening the older Operations Hub lands on Story.
  const story=await browser.newPage({viewport:{width:1440,height:900}})
  await story.route(base+'/**',async route=>{
    const url=new URL(route.request().url())
    if(url.pathname==='/api/lynx-auth/status')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,enabled:true})})
    if(url.pathname==='/api/lynx-auth/session')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,user:{id:'test-coe-atl',name:'Example COE ATL',role:'coe_atl',admin:false,readOnly:false}})})
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({ok:false,error:'Unmocked test API'})})
    const response=await route.fetch({maxRetries:2,url:'http://127.0.0.1:4173'+url.pathname+url.search,headers:{...route.request().headers(),host:'127.0.0.1:4173'}})
    return route.fulfill({response})
  })
  await story.goto(base+'/COEOps',{waitUntil:'domcontentloaded'})
  await story.waitForURL(u=>new URL(u).pathname==='/story/work/operations',{timeout:30000})

} finally { await browser.close() }
