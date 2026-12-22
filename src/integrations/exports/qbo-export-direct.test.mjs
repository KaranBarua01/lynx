import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseQboDownloadColumns,parseQboExportDateRange,selectQboRowsByDate,DIRECT_QBO_COLUMNS,normalizeQboExportRow} from './qbo-export-model.ts'
import {handleQboExport,readScopedQboRows} from './qbo-export.ts'
import {QBO_EXPORT_QUERY,QBO_EXPORT_FIRST_PAGE_QUERY,QBO_EXPORT_ADMIN_QUERY,QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY,QBO_EXPORT_ATL_QUERY,QBO_EXPORT_ATL_FIRST_PAGE_QUERY} from './qbo-export-query.ts'
import {QBO_EXPORT_COLUMNS} from '../../features/exports/qbo-export-columns.ts'
import {QBO_EXPORT_HISTORY_QUERY,QBO_EXPORT_HISTORY_FIRST_PAGE_QUERY} from './qbo-export-query.ts'
import {datedRolesSql,datedLinesSql} from '../operations/dated-membership-sql.ts'
// Dated-history reads answered empty: these mocks exercise authorization and paging only.
const historyReads=new Set([QBO_EXPORT_HISTORY_QUERY,QBO_EXPORT_HISTORY_FIRST_PAGE_QUERY,datedRolesSql,datedLinesSql])
const allowHistory=db=>{const inner=db.prepare.bind(db);db.prepare=sql=>historyReads.has(sql)?{bind(){return {async all(){return {success:true,results:[]}},async first(){return null}}}}:inner(sql);return db}

test('direct route runs through Worker, not frontend; no additional binding',()=>{
 const worker=readFileSync(new URL('../../worker.ts',import.meta.url),'utf8')
 const config=readFileSync(new URL('../../../wrangler.jsonc',import.meta.url),'utf8')
 assert.match(worker,/return handleQboExport\(request,env\)/)
 assert.match(config,/"run_worker_first":\s*\[[^\]]*"\/exports"/)
 assert.ok(!worker.includes('/api/exports/qbo'))
})
test('disabled endpoint fails closed and never contacts D1',async()=>{
 const r=await handleQboExport(new Request('https://example.com/exports'),{injcoedb:{prepare(){throw Error('must not query')}}})
 assert.equal(r.status,404)
 assert.equal(r.headers.get('Cache-Control'),'private, no-store')
})
test('missing OTP session and non-GET requests cannot download',async()=>{
 const env={LYNX_QBO_EXPORTS_ENABLED:'true',injcoedb:{prepare(){throw Error('must not query')}}}
 assert.equal((await handleQboExport(new Request('https://example.com/exports'),env)).status,403)
 assert.equal((await handleQboExport(new Request('https://example.com/exports',{method:'POST'}),env)).status,405)
})
test('plain URL chooses approved columns; optional columns do not expand access',()=>{
 const u=s=>new URL('https://example.com/exports'+s)
 assert.deepEqual(parseQboDownloadColumns(u('')),DIRECT_QBO_COLUMNS)
 assert.deepEqual(parseQboDownloadColumns(u('?columns=sdr_name,qbo_type')),['response_id','sdr_name','qbo_type'])
 for(const q of ['?user_id=12','?columns=prospect_email','?columns=pm_notes','?columns=call_summary','?columns=followup_1','?columns=sdr_name&columns=account','?columns=slack_member_id'])assert.throws(()=>parseQboDownloadColumns(u(q)))
})
test('unknowns, cancellations, future meetings and nonmeeting activity retain distinct values',()=>{
 const raw={response_id:'M-1',qbo_type:'Meeting',achievement_date:'2026-06-30',scheduled_date:'2026-06-29',is_cancelled:1,is_no_show:1,activity_present:1,master_approval:'Yes',workflow_approval:'PENDING',attribution_basis:'CURRENT_EMAIL_CANDIDATE_ONLY',sdr_name:'Sam'}
 const row=normalizeQboExportRow(raw,'2026-11-30')
 assert.equal(row.meeting_outcome,'Cancelled')
 assert.equal(row.pm_prospect_showed,'Unknown')
 assert.equal(row.approval_discrepancy,'Yes')
 assert.equal(row.legacy_data_quality,'Legacy incomplete')
 assert.equal(normalizeQboExportRow({...raw,is_cancelled:0,is_no_show:1,scheduled_date:'2026-12-01'},'2026-11-30').meeting_outcome,'Unresolved')
 assert.equal(normalizeQboExportRow({...raw,qbo_type:'NDA',activity_present:0,master_approval:null},'2026-11-30').workflow_approval,'N/A')
 assert.equal(normalizeQboExportRow({...raw,qbo_type:'RFQ'},'2026-11-30').meeting_outcome,'N/A')
})
test('SQL is read-only, scoped, uses left activity join and archive guard',()=>{
 assert.match(QBO_EXPORT_QUERY,/LEFT JOIN qbo_activity a ON a.response_id=q.id/)
 assert.match(QBO_EXPORT_QUERY,/FROM actor t/)
 assert.match(QBO_EXPORT_QUERY,/l\.evidence_status IN \('CURRENT_SOURCE_ONLY','VERIFIED_EFFECTIVE_DATE'\)/)
 assert.match(QBO_EXPORT_QUERY,/ar.restored_at IS NULL/)
 assert.ok(!/\b(?:INSERT|UPDATE|DELETE|CREATE|DROP|ALTER)\s+(?:INTO|TABLE|FROM|qbo)/i.test(QBO_EXPORT_QUERY))
})
test('pagination preserves authorized records and rejects duplicate IDs',async()=>{
 let calls=0
 const data=Array.from({length:251},(_,i)=>({response_id:'Q-'+String(i).padStart(4,'0'),qbo_type:i%2?'NDA':'RFQ',achievement_date:'2026-06-30',activity_present:0}))
 const db={prepare(sql){if(historyReads.has(sql))return {bind(){return {async all(){return {success:true,results:[]}}}}};assert.ok(sql===QBO_EXPORT_FIRST_PAGE_QUERY||sql===QBO_EXPORT_QUERY);return {bind(actor,...args){assert.equal(actor,123);const first=sql===QBO_EXPORT_FIRST_PAGE_QUERY;const last=first?null:args[0],limit=first?args[0]:args[2];assert.equal(args.length,first?1:3);if(!first)assert.equal(last,args[1]);assert.equal(limit,250);return {async all(){calls++;return {success:true,results:data.filter(r=>last===null||r.response_id>last).slice(0,limit)}}}}}}}
 assert.equal((await readScopedQboRows(db,123,'2026-11-30')).length,251)
 assert.equal(calls,2)
 const duplicate={prepare(){return {bind(){return {async all(){return {results:[data[0],data[0]]}}}}}}}
 await assert.rejects(readScopedQboRows(duplicate,123,'2026-11-30'),/Duplicate/)
})

test('legacy labels use the recorded booking date without inventing achievement dates',()=>{
 const raw={response_id:'L-1',qbo_type:'NDA',achievement_date:null,booked_date:'2026-06-30',scheduled_date:'2026-07-02',activity_present:0,attribution_basis:'CURRENT_EMAIL_CANDIDATE_ONLY',sdr_name:'Sam'}
 const row=normalizeQboExportRow(raw,'2026-11-30')
 assert.equal(row.achievement_date,null)
 assert.equal(row.booked_date,'2026-06-30')
 assert.equal(row.scheduled_date,'2026-07-02')
 assert.equal(row.legacy_data_quality,'Legacy incomplete; achievement date unrecorded (booking date used)')
 assert.equal(row.meeting_outcome,'N/A')
 assert.equal(normalizeQboExportRow({...raw,booked_date:null,scheduled_date:'2026-06-29'},'2026-11-30').legacy_data_quality,'Legacy incomplete; achievement date unrecorded (scheduled date used)')
})

test('native field form shares the same canonical allowlist and required Response ID',()=>{
 const u=s=>new URL('https://example.com/exports'+s)
 assert.deepEqual(parseQboDownloadColumns(u('?download=1&field=qbo_type&field=sdr_name')),['response_id','sdr_name','qbo_type'])
 assert.deepEqual(parseQboDownloadColumns(u('?download=1')),['response_id'])
 for(const q of ['?download=2','?download=1&download=1','?field=sdr_name','?download=1&columns=sdr_name','?download=1&field=pm_notes','?download=1&field=sdr_name&field=sdr_name','?download=1&actor=7'])assert.throws(()=>parseQboDownloadColumns(u(q)))
})

test('authenticated SDR TL sees only approved checkbox fields; submit downloads selected CSV',async()=>{
 const expires=Date.now()+600000
 let qboReads=0
 let allowTl=true
 let active=true
 let data=[{response_id:'Q-1',qbo_type:'NDA',sdr_name:'Example SDR',booked_date:'2026-06-30'}]
 const env={
  LYNX_QBO_EXPORTS_ENABLED:'true',LYNX_SLACK_OTP_ENABLED:'true',
  LYNX_OTP_HASH_SECRET:'x'.repeat(40),LYNX_OTP_DISPATCH_TOKEN:'x'.repeat(40),
  LYNX_OTP_RATE_LIMITER:{limit:async()=>({success:true})},CHUCK_OTP_DELIVERY:{fetch:async()=>new Response()},
  injcoedb:{prepare(sql){return {bind(...values){return {
   async first(){
    assert.match(sql,/SELECT s\.\*,i\.slack_member_id/)
    return active?{role:allowTl?'tl':'sdr',idle_expires_ms:expires,absolute_expires_ms:expires}:null
   },
   async all(){
    if(sql.startsWith('SELECT DISTINCT i.public_id'))return {success:true,results:[]}
    if(sql.startsWith('SELECT DISTINCT u.user_id')){
     assert.match(sql,/p\.role IN \('TL','ATL'\) AND p\.team='SDR'/)
     return {success:true,results:allowTl?[{user_id:1,role:'TL'}]:[]}
    }
    assert.equal(sql,QBO_EXPORT_FIRST_PAGE_QUERY)
    assert.deepEqual(values,[1,250])
    qboReads++
    return {success:true,results:data}
   }
  }}}}}
 }
 const request=(q='')=>new Request('https://example.com/exports'+q,{headers:{Cookie:'__Host-lynx-otp='+'a'.repeat(43)}})
 allowHistory(env.injcoedb)
 const page=await handleQboExport(request(),env)
 assert.equal(page.status,200)
 assert.match(page.headers.get('Content-Type'),/^text\/html/)
 assert.equal(page.headers.get('Cache-Control'),'private, no-store')
 assert.equal(page.headers.get('Content-Disposition'),null)
 assert.match(page.headers.get('Content-Security-Policy'),/form-action 'self'/)
 const html=await page.text()
 assert.match(html,/<form method="get" action="\/exports">/)
 assert.match(html,/Response ID \(required\)/)
 assert.match(html,/Download CSV/)
 assert.match(html,/name="date_basis"/)
 assert.match(html,/type="date" name="from"/)
 assert.match(html,/type="date" name="to"/)
 assert.equal((await handleQboExport(request('?utm_source=chatgpt.com'),env)).status,200)
 const offered=[...html.matchAll(/name="field" value="([^"]+)"/g)].map(m=>m[1])
 assert.deepEqual(offered,DIRECT_QBO_COLUMNS.filter(id=>id!=='response_id'))
 const checked=[...html.matchAll(/name="field" value="([^"]+)" data-standard="true" checked/g)].map(m=>m[1])
 assert.deepEqual(checked,QBO_EXPORT_COLUMNS.filter(c=>c.standard&&!c.required&&DIRECT_QBO_COLUMNS.includes(c.id)).map(c=>c.id))
 assert.equal(qboReads,0,'selector must not read QBO rows')
 const download=await handleQboExport(request('?download=1&field=qbo_type&field=sdr_name'),env)
 assert.equal(download.status,200)
 assert.match(download.headers.get('Content-Disposition'),/^attachment;/)
 assert.equal((await download.text()).replace(/^\uFEFF/,''),'"Response ID","SDR Name","QBO Type"\r\n"Q-1","Example SDR","NDA"\r\n')
 assert.equal(qboReads,1)
 const direct=await handleQboExport(request('?columns=qbo_type'),env)
 assert.equal(direct.status,200)
 assert.match(await direct.text(),/"Response ID","QBO Type"/)
 const dated=await handleQboExport(request('?download=1&field=booked_date&date_basis=reference&from=2026-06-30&to=2026-06-30'),env)
 assert.equal(dated.status,200)
 assert.match(await dated.text(),/"Q-1","2026-06-30"/)
 const outOfRange=await handleQboExport(request('?download=1&field=booked_date&from=2026-07-01'),env)
 assert.equal(outOfRange.status,422)
 assert.equal(outOfRange.headers.get('Content-Disposition'),null)
 data=[]
 const empty=await handleQboExport(request('?download=1'),env)
 assert.equal(empty.status,409)
 assert.equal(empty.headers.get('Content-Disposition'),null)
 allowTl=false
 for(const suffix of ['', '?download=1&field=qbo_type'])assert.equal((await handleQboExport(request(suffix),env)).status,403)
 allowTl=true;active=false
 assert.equal((await handleQboExport(request(),env)).status,403)
 assert.equal(qboReads,5)
})

test('date selection is inclusive, defaults to all dates and preserves legacy blanks',()=>{
 const u=s=>new URL('https://example.com/exports'+s)
 const rows=[
  {response_id:'Z',achievement_date:null},
  {response_id:'C',achievement_date:'2026-08-01',booked_date:'2026-06-01'},
  {response_id:'B',achievement_date:null,booked_date:'2026-06-30'},
  {response_id:'A',achievement_date:null,booked_date:null,scheduled_date:'2026-06-29'}
 ]
 const pick=q=>selectQboRowsByDate(rows,parseQboExportDateRange(u(q))).map(r=>r.response_id)
 assert.deepEqual(pick(''),['A','B','C','Z'])
 assert.deepEqual(pick('?from=2026-06-29&to=2026-06-30'),['A','B'])
 assert.deepEqual(pick('?date_basis=booked&to=2026-06-30'),['C','B'])
 assert.deepEqual(pick('?date_basis=achievement&from=2026-06-01'),['C'])
 assert.deepEqual(pick('?date_basis=scheduled&from=2026-06-29&to=2026-06-29'),['A'])
 assert.deepEqual(pick('?from=&to='),['A','B','C','Z'])
 assert.equal(rows[2].achievement_date,null)
 for(const q of ['?date_basis=anything','?from=2026-02-30','?from=2026-07-01&to=2026-06-30','?from=2026-01-01&from=2026-02-01','?date_basis=reference&date_basis=booked'])assert.throws(()=>parseQboExportDateRange(u(q)))
 assert.deepEqual(parseQboDownloadColumns(u('?download=1&field=sdr_name&from=2026-06-01&to=&date_basis=booked')),['response_id','sdr_name'])
})
test('invalid D1 result cannot masquerade as an empty CSV',async()=>{
 const db={prepare(){return {bind(){return {async all(){return {success:true}}}}}}}
 await assert.rejects(readScopedQboRows(db,1,'2026-11-30'),/Invalid D1 result/)
})

test('verified Admin and Super Admin share the TL-union export; deny absent/revoked grants, including in-flight revocation',async()=>{
 const expires=Date.now()+600000
 let active=true,grant=true,verified=true,orgActive=true,managementOnly=false,revokeDuringRead=false
 let publicId='admin-one',reads=0
 const data=Array.from({length:251},(_,i)=>({response_id:'Q-'+String(i).padStart(4,'0'),qbo_type:'NDA'}))
 const env={
  LYNX_QBO_EXPORTS_ENABLED:'true',LYNX_SLACK_OTP_ENABLED:'true',
  LYNX_OTP_HASH_SECRET:'x'.repeat(40),LYNX_OTP_DISPATCH_TOKEN:'x'.repeat(40),
  LYNX_OTP_RATE_LIMITER:{limit:async()=>({success:true})},CHUCK_OTP_DELIVERY:{fetch:async()=>new Response()},
  injcoedb:{prepare(sql){return {bind(...values){return {
   async first(){
    if(sql.includes('lynx_management_read_grants'))return managementOnly?{permitted:1}:null
    assert.match(sql,/SELECT s\.\*,i\.slack_member_id/)
    return active?{role:managementOnly?'management':'coe',public_id:publicId,idle_expires_ms:expires,absolute_expires_ms:expires}:null
   },
   async all(){
    if(sql.startsWith('SELECT DISTINCT i.public_id')){
     assert.match(sql,/a\.permission='lynx.admin' AND a\.revoked_at_utc IS NULL/)
     assert.match(sql,/i\.verified_at_utc IS NOT NULL/)
     assert.match(sql,/length\(trim\(i\.verified_by\)\)>0 AND p\.active=1/)
     assert.match(sql,/s\.revoked_ms IS NULL/)
     assert.equal(values.length,3)
     return {success:true,results:grant&&verified&&orgActive&&!managementOnly?[{public_id:publicId}]:[]}
    }
    if(sql.startsWith('SELECT DISTINCT u.user_id'))return {success:true,results:[]}
    assert.ok(sql===QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY||sql===QBO_EXPORT_ADMIN_QUERY)
    const first=sql===QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY
    const last=first?null:values[0]
    assert.deepEqual(values,first?[250]:[last,last,250])
    reads++
    if(revokeDuringRead)grant=false
    return {success:true,results:data.filter(row=>last===null||row.response_id>last).slice(0,250)}
   }
  }}}}}
 }
 const req=(q='')=>new Request('https://example.com/exports'+q,{headers:{Cookie:'__Host-lynx-otp='+'a'.repeat(43)}})
 for(const identity of ['admin-one','owner-super-admin']){
  publicId=identity
  allowHistory(env.injcoedb)
  assert.equal((await handleQboExport(req(),env)).status,200)
  const before=reads
  const download=await handleQboExport(req('?columns=qbo_type'),env)
  assert.equal(download.status,200)
  assert.match(download.headers.get('Content-Disposition'),/^attachment;/)
  assert.equal((await download.text()).split('\r\n').length,253)
  assert.equal(reads-before,2)
 }
 for(const change of [
  ()=>{grant=false},()=>{grant=true;verified=false},
  ()=>{verified=true;orgActive=false},()=>{orgActive=true;managementOnly=true},
  ()=>{managementOnly=false;active=false}
 ]){
  change()
  const before=reads
  assert.equal((await handleQboExport(req(),env)).status,403)
  assert.equal((await handleQboExport(req('?download=1'),env)).status,403)
  assert.equal(reads,before)
 }
 active=true;revokeDuringRead=true
 const revoked=await handleQboExport(req('?download=1'),env)
 assert.equal(revoked.status,403)
 assert.equal(revoked.headers.get('Content-Disposition'),null)
})


test('verified SDR ATL can export organization-wide rows; role change during export denies attachment',async()=>{
 const expires=Date.now()+600000
 let role='ATL',orgRole='ATL',team='SDR',verified=true,active=true,revokeDuringRead=false,reads=0
 const data=Array.from({length:251},(_,i)=>({response_id:'Q-'+String(i).padStart(4,'0'),qbo_type:'NDA'}))
 const env={LYNX_QBO_EXPORTS_ENABLED:'true',LYNX_SLACK_OTP_ENABLED:'true',
  LYNX_OTP_HASH_SECRET:'x'.repeat(40),LYNX_OTP_DISPATCH_TOKEN:'x'.repeat(40),
  LYNX_OTP_RATE_LIMITER:{limit:async()=>({success:true})},CHUCK_OTP_DELIVERY:{fetch:async()=>new Response()},
  injcoedb:{prepare(sql){return {bind(...values){return {
   async first(){return active?{role:role.toLowerCase(),idle_expires_ms:expires,absolute_expires_ms:expires}:null},
   async all(){
    if(sql.startsWith('SELECT DISTINCT i.public_id'))return {success:true,results:[]}
    if(sql.startsWith('SELECT DISTINCT u.user_id')){
     assert.match(sql,/p\.role IN \('TL','ATL'\) AND p\.team='SDR'/)
     assert.match(sql,/u\.primary_role_code=p\.role/)
     assert.match(sql,/i\.verified_at_utc IS NOT NULL/)
     assert.match(sql,/s\.revoked_ms IS NULL/)
     return {success:true,results:verified&&active&&team==='SDR'&&role===orgRole&&['ATL','TL'].includes(role)?[{user_id:2,role}]:[]}
    }
    assert.ok(sql===QBO_EXPORT_ATL_FIRST_PAGE_QUERY||sql===QBO_EXPORT_ATL_QUERY)
    const first=sql===QBO_EXPORT_ATL_FIRST_PAGE_QUERY,last=first?null:values[1]
    assert.deepEqual(values,first?[2,250]:[2,last,last,250])
    reads++
    if(revokeDuringRead){role='TL';orgRole='TL'}
    return {success:true,results:data.filter(x=>last===null||x.response_id>last).slice(0,250)}
   }
  }}}}}
 }
 const req=(suffix='')=>new Request('https://example.com/exports'+suffix,{headers:{Cookie:'__Host-lynx-otp='+'a'.repeat(43)}})
 allowHistory(env.injcoedb)
 assert.equal((await handleQboExport(req(),env)).status,200)
 assert.equal(reads,0)
 const download=await handleQboExport(req('?columns=qbo_type'),env)
 assert.equal(download.status,200);assert.match(download.headers.get('Content-Disposition'),/^attachment;/);assert.equal(reads,2)
 for(const change of [()=>{team='COE'},()=>{team='SDR';orgRole='SDR'},()=>{orgRole='ATL';verified=false},()=>{verified=true;active=false}]){
  change();assert.equal((await handleQboExport(req(),env)).status,403)
  assert.equal((await handleQboExport(req('?download=1'),env)).status,403)
  assert.equal(reads,2)
 }
 active=true;revokeDuringRead=true
 const changed=await handleQboExport(req('?download=1'),env)
 assert.equal(changed.status,403);assert.equal(changed.headers.get('Content-Disposition'),null)
})

test('organization-wide export labels unresolved SDR attribution without claiming a recorded TL',()=>{
 const row=normalizeQboExportRow({response_id:'HIST-1',qbo_type:'NDA',attribution_basis:'UNRESOLVED_OR_CONFLICTING'},'2026-12-04')
 assert.equal(row.sdr_name,'Unresolved')
 assert.equal(row.attribution_quality,'Unresolved')
 assert.equal(row.attribution_basis,'SDR attribution unresolved or conflicting')
})
test('a recorded Show with the client absent exports as Show (needs rescheduling), even after an earlier reschedule',()=>{
 const raw={response_id:'261209020',qbo_type:'Meeting',achievement_date:'2026-12-09',scheduled_date:'2026-12-21',is_show:1,is_no_show:0,is_cancelled:0,is_rescheduled:1,source_verdict:'Show',activity_present:1,master_approval:'Yes',workflow_approval:'APPROVED',attribution_basis:'INTAKE_RECORDED_SDR',sdr_name:'Sunil Gupta',pm_prospect_showed:1,pm_client_showed:0}
 assert.equal(normalizeQboExportRow(raw,'2026-12-22').meeting_outcome,'Show (needs rescheduling)')
 assert.equal(normalizeQboExportRow({...raw,pm_client_showed:1},'2026-12-22').meeting_outcome,'Show')
 assert.equal(normalizeQboExportRow({...raw,pm_prospect_showed:null,pm_client_showed:null},'2026-12-22').meeting_outcome,'Rescheduled')
})
