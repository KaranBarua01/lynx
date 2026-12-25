import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {BILLABLE_QBOS_PATH,candidateSql,coeActorSql,contactSql,handleBillableQbos} from './billable-qbos-api.ts'
import {approvalOf,billingDate,classify,datedClientOwner,dedupe,monthWindow,shiftMonth,summarize,toRecord,toWaiting,validMonth} from '../../features/prototype/billable-qbos-model.ts'
import {SDR_PAGES,sdrPage} from '../../features/prototype/sdr-pages.ts'

const row=(o)=>({id:'1',type:'Meeting',client_id:31,client_name:'Alpha',company:'Acme',achievement_date:'2026-12-01',meeting_date:'2026-12-05',outcome:'Show',client_absent:0,converted:0,is_approved:1,sdr_user_id:31,sdr_name:'Stayer SDR',...o})

test('the billable rule: every NDA and RFQ, Meetings only when the prospect showed',()=>{
 assert.equal(classify(row({type:'NDA',outcome:null}),'2026-12-23'),'billable')
 assert.equal(classify(row({type:'RFQ',outcome:null,converted:1}),'2026-12-23'),'billable')
 assert.equal(classify(row({}),'2026-12-23'),'billable')
 for(const outcome of ['No Show','Cancelled','Declined'])assert.equal(classify(row({outcome}),'2026-12-23'),null,outcome)
 // Not yet billable: each says what it is waiting for.
 assert.equal(classify(row({outcome:'Pending / other'}),'2026-12-23'),'held')
 assert.equal(classify(row({outcome:'Pending / other',meeting_date:'2026-12-24'}),'2026-12-23'),'upcoming')
 assert.equal(classify(row({outcome:'Pending / other',is_approved:0}),'2026-12-23'),'approval')
 assert.equal(classify(row({outcome:'Rescheduled'}),'2026-12-23'),'rescheduled')
 assert.equal(classify(row({outcome:'Pending / other',is_approved:0,approved_raw:'no'}),'2026-12-23'),null,'a rejected meeting cannot bill')
 assert.equal(approvalOf({is_approved:0,approved_raw:' No '}),'Rejected');assert.equal(approvalOf({is_approved:null,approved_raw:null}),'Pending')
 assert.equal(toWaiting(row({outcome:'Pending / other',meeting_date:'2026-12-24'}),'upcoming').waitingFor,'Meeting on 24 Dec 2026; waiting for it to happen')
 assert.equal(toWaiting(row({}),'held').waitingFor,'Meeting held on 5 Dec 2026; waiting for the PM to record Show or No Show')
 assert.equal(billingDate(row({})),'2026-12-05','Karan 23 Dec: a Show bills in the month the meeting happened')
 assert.equal(billingDate(row({}),'achievement'),'2026-12-01')
 assert.equal(billingDate(row({type:'NDA'})),'2026-12-01')
})
test('records count once each, with no de-duplication by company, and conflicting owners stay unattributed',()=>{
 const records=[row({id:'1'}),row({id:'2',type:'NDA'}),row({id:'3',type:'RFQ',converted:1,sdr_user_id:32,sdr_name:'Mover SDR'})].map(r=>toRecord(r))
 const s=summarize(records)
 assert.deepEqual(s.totals,{meetings:1,ndas:1,rfqs:1,total:3},'a Show and an NDA for the same company are both billable (Karan, 23 Dec)')
 assert.deepEqual(s.bySdr.map(x=>[x.sdr,x.total]),[['Stayer SDR',2],['Mover SDR',1]]);assert.deepEqual(s.byClient.map(x=>[x.client,x.total]),[['Alpha',3]])
 assert.equal(records[2].converted,true);assert.ok(!('sameCompany' in records[0]))
 assert.deepEqual(dedupe([row({}),row({sdr_user_id:32})]).map(r=>[r.id,r.sdr_user_id,r.sdr_name]),[['1',null,null]])
 assert.deepEqual(monthWindow('2026-02'),{from:'2026-02-01',to:'2026-02-28'});assert.equal(shiftMonth('2026-01',-1),'2025-12');assert.equal(shiftMonth('2026-12',1),'2027-01')
 for(const m of ['2026-13','2026-1','26-12',null,''])assert.equal(validMonth(m),false,String(m))
})
test('prospect email and phone are read only by the separate, role-gated contact query',()=>{
 for(const sql of [candidateSql(),candidateSql('achievement')]){
  const select=sql.slice(0,sql.indexOf(' FROM qbo_records'))
  for(const col of ['prospect_email','phone_number','call_summary','call_recording','email,'])assert.ok(!select.includes('q.'+col),col)
  assert.doesNotMatch(sql,/SELECT\s+(q\.)?\*/)
 }
 assert.match(coeActorSql,/p\.team='COE'/);assert.match(contactSql,/^SELECT CAST\(q\.id AS TEXT\) id,q\.prospect_email email,q\.phone_number phone FROM qbo_records q WHERE q\.id IN/)
})

/** The real handler over SQLite, signed in as one employee. */
async function signedIn(slack,role,setup=''){
 const db=new DatabaseSync(':memory:'),token='x'.repeat(43),hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex')
 db.exec(`CREATE TABLE lynx_otp_sessions(token_hash TEXT,public_id TEXT,revoked_ms INTEGER,idle_expires_ms INTEGER,absolute_expires_ms INTEGER);
 CREATE TABLE lynx_otp_identities(public_id TEXT,slack_member_id TEXT,display_name TEXT,role TEXT,active INTEGER,verified_at_utc TEXT,verified_by TEXT);
 CREATE TABLE lynx_admin_full_grants(public_id TEXT,revoked_at_utc TEXT);CREATE TABLE lynx_otp_access_grants(public_id TEXT,permission TEXT,revoked_at_utc TEXT);
 CREATE TABLE org_people(member_id TEXT,name TEXT,role TEXT,team TEXT,active INTEGER);
 CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY,display_name TEXT,slack_member_id TEXT,employee_email TEXT,operational_active INTEGER,primary_role_code TEXT,operational_team TEXT);
 CREATE TABLE user_role_assignments(user_id INTEGER,operational_team TEXT,role_code TEXT,effective_from_utc TEXT,effective_to_utc TEXT);
 CREATE TABLE user_reporting_lines(user_id INTEGER,manager_user_id INTEGER,relation_scope TEXT,effective_from_utc TEXT,effective_to_utc TEXT,evidence_status TEXT);
 CREATE TABLE client_registry(client_id INTEGER PRIMARY KEY,display_name TEXT,account_key TEXT,operational_active INTEGER);
 CREATE TABLE v_client_team_assignment_rows(client_assignment_id INTEGER,client_id INTEGER,user_id INTEGER,responsibility TEXT,effective_from_utc TEXT,effective_to_utc TEXT,evidence_status TEXT);
 CREATE TABLE v_canonical_qbo_evidence(response_id INTEGER,historically_recorded_sdr_user_id INTEGER,current_email_candidate_user_id INTEGER,sdr_evidence TEXT);
 CREATE TABLE qbo_admin_archives(record_id INTEGER,restored_at TEXT);
 CREATE TABLE qbo_admin_field_overrides(record_id INTEGER,field_name TEXT,active INTEGER);
 CREATE TABLE qbo_activity(response_id INTEGER,qbo_type TEXT,pm_prospect_showed INTEGER,pm_client_showed INTEGER,pm_attempt_key TEXT,pm_outcome_history TEXT);
 CREATE TABLE qbo_records(id INTEGER PRIMARY KEY,record_type TEXT,qbo TEXT,client_id INTEGER,account TEXT,company_name TEXT,prospect_name TEXT,prospect_email TEXT,phone_number TEXT,email TEXT,job_title TEXT,booked_date TEXT,source TEXT,approved TEXT,atl TEXT,achievement_date TEXT,meeting_datetime_ct TEXT,actual_date TEXT,meeting_time TEXT,time_zone TEXT,verdict TEXT,canonical_status TEXT,is_cancelled INTEGER,is_rescheduled INTEGER,is_approved INTEGER,refresh_run_id TEXT,workflow_source_channel_id TEXT,workflow_sdr_member_id TEXT);
 INSERT INTO user_registry VALUES(10,'Tara TL','U10',NULL,1,'TL','SDR'),(20,'Bea ATL','U20',NULL,1,'ATL','SDR'),(21,'Ravi ATL','U21',NULL,1,'ATL','SDR'),(31,'Stayer SDR','U31',NULL,1,'SDR','SDR'),(32,'Mover SDR','U32',NULL,1,'SDR','SDR'),(33,'Other SDR','U33',NULL,1,'SDR','SDR'),
  (40,'Cora COE','U40',NULL,1,'COE','COE'),(41,'Dev COE','U41',NULL,1,'COE','COE'),(42,'Hana COE ATL','U42',NULL,1,'COE_ATL','COE'),(50,'Pam PM','U50',NULL,1,'PM','PM');
 INSERT INTO org_people SELECT slack_member_id,display_name,primary_role_code,operational_team,1 FROM user_registry;
 INSERT INTO user_role_assignments SELECT user_id,operational_team,primary_role_code,NULL,NULL FROM user_registry;
 INSERT INTO user_reporting_lines VALUES(20,10,'ATL_TL',NULL,NULL,'VERIFIED'),(21,10,'ATL_TL',NULL,NULL,'VERIFIED'),(31,20,'SDR_ATL',NULL,NULL,'VERIFIED'),(32,20,'SDR_ATL',NULL,NULL,'VERIFIED'),(33,21,'SDR_ATL',NULL,NULL,'VERIFIED');
 INSERT INTO client_registry VALUES(31,'Alpha','alpha',1),(32,'Beta','beta',1),(33,'Gamma','gamma',1);
 INSERT INTO v_client_team_assignment_rows VALUES(1,31,40,'COE',NULL,NULL,'VERIFIED'),(2,32,41,'COE',NULL,NULL,'VERIFIED'),(3,31,20,'ATL',NULL,NULL,'VERIFIED'),(4,32,21,'ATL',NULL,NULL,'VERIFIED');`)
 const q=db.prepare('INSERT INTO qbo_records(id,record_type,qbo,client_id,account,company_name,prospect_name,prospect_email,phone_number,achievement_date,meeting_datetime_ct,verdict,is_approved,workflow_sdr_member_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
 const meeting=(id,sdr,client,company,ach,meet,verdict,approved=1)=>q.run(id,'Meeting','Meeting',client,'acct',company,'Pat Prospect','pat@prospect.example','+15550001',ach,meet+'T10:00:00',verdict,approved,sdr)
 const other=(id,type,sdr,client,company,ach)=>q.run(id,'NonMeeting',type,client,'acct',company,'Pat Prospect','pat@prospect.example','+15550001',ach,null,null,1,sdr)
 meeting(1,'U31',31,'Acme','2026-12-01','2026-12-05','Show')
 meeting(2,'U31',31,'Acme','2026-12-01','2026-12-06','No Show')
 other(3,'NDA','U32',32,'Bolt','2026-12-07')
 other(4,'RFQ','U31',31,'Core','2026-12-08');db.exec("INSERT INTO qbo_activity VALUES(4,'Meeting',NULL,NULL,NULL,NULL);INSERT INTO qbo_admin_field_overrides VALUES(4,'qbo',1)")
 meeting(5,'U33',32,'Dune','2026-11-20','2026-12-10','Show')
 meeting(6,'U33',32,'Echo','2026-12-02','2026-11-28','Show')
 meeting(7,'U31',31,'Fern','2026-12-01','2026-12-03',null)
 other(8,'NDA','U31',31,'Gone','2026-12-09');db.exec('INSERT INTO qbo_admin_archives VALUES(8,NULL)')
 other(9,'NDA','U31',31,'Test','2026-12-09')
 other(10,'RFQ',null,31,'Hive','2026-12-11')
 meeting(11,'U32',32,'Bolt','2026-12-02','2026-12-12','Show')
 meeting(12,'U31',31,'Ivy','2026-12-01','2026-12-04',null,0)
 meeting(13,'U31',31,'Jade','2026-12-01','2026-12-04',null,0)
 meeting(14,'U32',32,'Kite','2026-12-01','2026-12-09',null);db.exec("UPDATE qbo_records SET canonical_status='Rescheduled' WHERE id=14")
 db.exec("UPDATE qbo_records SET job_title='Buyer',booked_date=achievement_date,source='Call',atl='Bea ATL',approved=CASE WHEN id=13 THEN 'No' WHEN is_approved=1 THEN 'Yes' END")
 if(setup)db.exec(setup)
 db.prepare('INSERT INTO lynx_otp_sessions VALUES(?,?,NULL,?,?)').run(hash,'me',Date.now()+6e5,Date.now()+12e5)
 db.prepare("INSERT INTO lynx_otp_identities VALUES('me',?,'Me',?,1,'2026-11-01','enrollment')").run(slack,role)
 const log=[],run=(sql,args)=>{assert.match(sql,/^\s*(SELECT|WITH)\b/i,'read only');log.push(sql);return {success:true,results:db.prepare(sql).all(...args)}}
 const prepare=sql=>{const make=args=>({sql,args,bind:(...a)=>make(a),all:async()=>run(sql,args),first:async()=>run(sql,args).results[0]??null});return make([])}
 const env={LYNX_SLACK_OTP_ENABLED:'true',LYNX_OTP_HASH_SECRET:'h'.repeat(32),LYNX_OTP_DISPATCH_TOKEN:'d'.repeat(32),CHUCK_OTP_DELIVERY:{fetch(){}},LYNX_OTP_RATE_LIMITER:{limit:async()=>({success:true})},injcoedb:{prepare,batch:async list=>list.map(s=>run(s.sql,s.args))}}
 const open=async(query='?month=2026-12',headers={})=>{const r=await handleBillableQbos(new Request('https://lynx.example.test'+BILLABLE_QBOS_PATH+query,{headers:{Cookie:'__Host-lynx-otp='+token,...headers}}),env);return {status:r.status,body:await r.json(),headers:r.headers}}
 return {db,open,log}
}
const ids=b=>b.records.map(r=>r.id).sort((a,b)=>a-b),by_id=(b,id)=>b.records.find(r=>r.id===id)
const sorted=list=>[...list].sort((a,b)=>a-b)

test('each role sees exactly its own scope, enforced on the server',async()=>{
 const cases=[['U31','sdr',['1','4'],'Your billable QBOs'],['U20','atl',['1','10','11','3','4'],'Your cluster'],['U21','atl',['5'],'Your cluster'],['U10','tl',['1','10','11','3','4','5'],'Your department'],
  ['U40','coe',['1','10','4'],'Your assigned clients'],['U41','coe',['11','3','5'],'Your assigned clients'],['U42','coe_atl',['1','10','11','3','4','5'],'All COE-assigned clients']]
 for(const [slack,role,expected,scope] of cases){
  const t=await signedIn(slack,role);try{
   const {status,body}=await t.open();assert.equal(status,200,slack+' '+JSON.stringify(body))
   assert.deepEqual(ids(body),sorted(expected),slack+' '+role);assert.equal(body.scope,scope);assert.equal(body.basis,'meeting');assert.equal(body.totals.total,expected.length)
  }finally{t.db.close()}
 }
})
test('totals, labels and awaiting outcomes for a department',async()=>{
 const t=await signedIn('U10','tl');try{
  const {body,headers}=await t.open()
  assert.deepEqual(body.totals,{meetings:3,ndas:1,rfqs:2,total:6})
  // Paid on: totals are exactly the rows, per SDR, per client and for the month.
  assert.equal(body.totals.total,body.records.length)
  for(const group of [body.bySdr,body.byClient]){assert.equal(group.reduce((n,g)=>n+g.total,0),body.records.length);for(const k of ['meetings','ndas','rfqs'])assert.equal(group.reduce((n,g)=>n+g[k],0),body.totals[k],k)}
  for(const s of body.bySdr)assert.equal(s.total,body.records.filter(r=>(r.sdrId===null?'Unattributed':r.sdr)===s.sdr).length,s.sdr)
  assert.deepEqual(body.waiting.map(m=>[m.id,m.kind]),[['7','held'],['12','approval'],['14','rescheduled']],'rejected 13 and No Show 2 are not waiting');assert.equal(body.awaiting,3)
  assert.deepEqual(body.waitingBy,{held:1,upcoming:0,approval:1,rescheduled:1});for(const w of body.waiting)assert.ok(!body.records.some(r=>r.id===w.id),'waiting is never in the billable rows')
  assert.equal(body.waiting.find(w=>w.id==='14').waitingFor,'Rescheduled; waiting for the new meeting (last date 9 Dec 2026)')
  assert.equal(by_id(body,'1').reason,'Prospect showed at the meeting on 5 Dec 2026')
  assert.equal(by_id(body,'3').reason,'NDA achieved on 7 Dec 2026');assert.equal(by_id(body,'4').reason,'RFQ achieved on 8 Dec 2026, changed from a Meeting')
  const by=Object.fromEntries(body.records.map(r=>[r.id,r]))
  assert.equal(by['4'].converted,true,'Meeting edited into an RFQ bills once, as an RFQ');assert.equal(by['4'].type,'RFQ')
  assert.equal(by['5'].billableDate,'2026-12-10','a Show booked in November bills in December, when it happened');assert.ok(!by['6'],'a November Show booked in December is November')
  assert.equal(by['10'].sdr,null,'no verified owner stays unattributed');assert.ok(body.bySdr.some(s=>s.sdr==='Unattributed'))
  assert.ok(by['3']&&by['11'],'a Show and an NDA for the same company both bill')
  for(const gone of ['2','8','9'])assert.ok(!by[gone],gone)
  // Managers see the full QBO and prospect details of their scope.
  assert.deepEqual([by['1'].prospect,by['1'].jobTitle,by['1'].email,by['1'].phone,by['1'].channel,by['1'].approval,by['1'].atl,by['1'].bookedDate,by['1'].meetingTime],['Pat Prospect','Buyer','pat@prospect.example','+15550001','Call','Approved','Bea ATL','2026-12-01','10:00'])
  assert.equal(body.contactsShown,true);assert.equal(body.waiting[0].email,'pat@prospect.example')
  assert.equal(headers.get('Cache-Control'),'private, no-store')
 }finally{t.db.close()}
})
test('an SDR never sees another SDR, and November reads November',async()=>{
 const t=await signedIn('U31','sdr');try{
  const {body}=await t.open();assert.ok(!JSON.stringify(body).match(/Mover SDR|Other SDR|Bolt|Dune|Kite/));assert.deepEqual(body.waiting.map(w=>w.id),['7','12']);assert.equal(body.records[0].email,'pat@prospect.example','an SDR sees contacts on their own QBOs')
  const nov=await t.open('?month=2026-11');assert.deepEqual(ids(nov.body),[])
  const other=await signedIn('U33','sdr');try{assert.deepEqual(ids((await other.open('?month=2026-11')).body),['6'])}finally{other.db.close()}
 }finally{t.db.close()}
})
test('the endpoint refuses other roles, bad months and unexpected queries',async()=>{
 const t=await signedIn('U50','pm');try{
  assert.equal((await t.open()).status,403)
  const sdr=await signedIn('U31','sdr');try{
   for(const q of ['?month=2026-13','?month=2024-10','?month=2099-01','?month=2026-12&sdr=32','?month=2026-12&month=2026-11'])assert.equal((await sdr.open(q)).status,400,q)
   assert.equal((await sdr.open('?month=2026-12',{'Sec-Fetch-Site':'cross-site'})).status,403)
   assert.equal((await sdr.open('?month=2026-12&preview=TL&manager=10')).status,403,'only the verified owner may preview')
   assert.equal((await sdr.open()).body.month,'2026-12')
  }finally{sdr.db.close()}
  const coeSdr=await signedIn('U31','coe',"UPDATE org_people SET role='COE',team='COE' WHERE member_id='U31'");try{assert.equal((await coeSdr.open()).status,403,'a COE org role needs a verified COE employee record too')}finally{coeSdr.db.close()}
 }finally{t.db.close()}
 assert.equal((await handleBillableQbos(new Request('https://lynx.example.test'+BILLABLE_QBOS_PATH+'?month=2026-12'),{})).status,401)
 assert.equal((await handleBillableQbos(new Request('https://lynx.example.test'+BILLABLE_QBOS_PATH,{method:'POST'}),{})).status,405)
})
test('the SDR workspace opens one page at a time, kept in ?view=',()=>{
 assert.deepEqual(SDR_PAGES.map(p=>p.id),['allocation','sagi-calls','production','execution','billable'])
 assert.equal(sdrPage(null),'production');assert.equal(sdrPage('billable'),'billable');assert.equal(sdrPage('nope'),'production')
})

test('the Super Admin owner previews COE without a manager and sees every COE-assigned client',async()=>{
 const ownerSetup="INSERT INTO org_people VALUES('U0AVDCE4CNB','Karan','ADMIN','Management',1);INSERT INTO lynx_admin_full_grants VALUES('me',NULL);INSERT INTO lynx_otp_access_grants VALUES('me','lynx.admin',NULL)"
 const owner=await signedIn('U0AVDCE4CNB','super_admin',ownerSetup);try{
  const {status,body}=await owner.open('?month=2026-12&preview=COE');assert.equal(status,200,JSON.stringify(body))
  assert.deepEqual(ids(body),['1','3','4','5','10','11']);assert.equal(body.scope,'All COE-assigned clients');assert.equal(body.role,'COE');assert.equal(body.preview,true);assert.equal(body.root.name,'Me','the verified owner, from their own login')
  assert.equal((await owner.open('?month=2026-12&preview=COE&manager=42')).status,403,'the COE preview takes no manager')
  assert.equal((await owner.open('?month=2026-12&preview=TL')).status,403,'TL and ATL previews still need a manager')
  assert.equal((await owner.open('?month=2026-12&preview=SDR')).status,403)
  assert.deepEqual(ids((await owner.open('?month=2026-12&preview=TL&manager=10')).body),['1','3','4','5','10','11'])
 }finally{owner.db.close()}
 const coeAtl=await signedIn('U42','coe_atl');try{assert.equal((await coeAtl.open('?month=2026-12&preview=COE')).status,403,'a COE ATL cannot use the owner preview')}finally{coeAtl.db.close()}
})

test('COE sees prospect name and title but never email or phone',async()=>{
 const t=await signedIn('U40','coe');try{
  const {body}=await t.open();assert.equal(body.contactsShown,false);assert.ok(body.records.length>0)
  const text=JSON.stringify(body);assert.ok(text.includes('Pat Prospect'));for(const p of ['pat@prospect.example','+15550001'])assert.ok(!text.includes(p),p)
  assert.ok(!t.log.some(q=>q===contactSql),'the contact query is never run for COE')
 }finally{t.db.close()}
})
test('either approved Super Admin can preview COE; ATL and TL previews stay owner-only',async()=>{
 const grant=id=>"INSERT INTO org_people VALUES('"+id+"','Admin','ADMIN','Management',1);INSERT INTO lynx_admin_full_grants VALUES('me',NULL);INSERT INTO lynx_otp_access_grants VALUES('me','lynx.admin',NULL)"
 const second=await signedIn('U0BGWJ4LFBM','super_admin',grant('U0BGWJ4LFBM'));try{
  const {status,body}=await second.open('?month=2026-12&preview=COE');assert.equal(status,200,JSON.stringify(body));assert.equal(body.scope,'All COE-assigned clients');assert.equal(body.contactsShown,false);assert.equal(body.root.name,'Me')
  assert.equal((await second.open('?month=2026-12&preview=TL&manager=10')).status,403,'TL preview stays owner-only')
  assert.equal((await second.open('?month=2026-12&preview=COE&manager=10')).status,403)
 }finally{second.db.close()}
 const revoked=await signedIn('U0BGWJ4LFBM','super_admin',grant('U0BGWJ4LFBM').replace("VALUES('me','lynx.admin',NULL)","VALUES('me','lynx.admin','2026-12-01')"));try{
  assert.equal((await revoked.open('?month=2026-12&preview=COE')).status,403,'a revoked grant cannot preview')
 }finally{revoked.db.close()}
})

test('the COE owner of a client is the single non-conflicting assignment in effect on the day',()=>{
 const a=(clientId,userId,from,to,evidence='VERIFIED')=>({clientId,userId,from,to,evidence})
 const rows=[a(1,40,null,'2026-12-08T09:00:00Z'),a(1,41,'2026-12-08T09:00:00Z',null),a(2,40,null,null),a(2,41,null,null),a(3,40,null,null,'CONFLICT_REVIEW'),a(4,40,'2026-12-10',null)]
 assert.equal(datedClientOwner(rows,1,'2026-12-07'),40);assert.equal(datedClientOwner(rows,1,'2026-12-08'),41,'handover day belongs to the new owner')
 assert.equal(datedClientOwner(rows,2,'2026-12-01'),null,'two owners at once is ambiguous');assert.equal(datedClientOwner(rows,3,'2026-12-01'),null,'conflict evidence never scopes')
 assert.equal(datedClientOwner(rows,4,'2026-12-09'),null,'before the first assignment');assert.equal(datedClientOwner(rows,4,'2026-12-10'),40);assert.equal(datedClientOwner(rows,9,'2026-12-01'),null)
})
// The invariant: with the same billable events, changing only today's status (client deactivated,
// its COE assignment closed, the COE person gone) never changes earlier months' COE totals.
test('deactivating a client and closing its COE assignment later keeps every earlier billable QBO',async()=>{
 const before={},after={}
 for(const [slack,role] of [['U40','coe'],['U42','coe_atl']]){
  const t=await signedIn(slack,role);try{before[slack]=(await t.open()).body}finally{t.db.close()}
  const d=await signedIn(slack,role,"UPDATE client_registry SET operational_active=0 WHERE client_id=31;"+
   "UPDATE v_client_team_assignment_rows SET effective_to_utc='2026-12-20T00:00:00Z' WHERE client_id=31 AND responsibility='COE';"+
   "UPDATE user_registry SET operational_active=0 WHERE user_id=41")
  try{const r=await d.open();assert.equal(r.status,200,JSON.stringify(r.body));after[slack]=r.body}finally{d.db.close()}
  assert.deepEqual(ids(after[slack]),ids(before[slack]),slack);assert.deepEqual(after[slack].totals,before[slack].totals,slack)
 }
 assert.deepEqual(ids(after.U40),['1','4','10']);assert.deepEqual(after.U42.totals,{meetings:3,ndas:1,rfqs:2,total:6})
 // After the assignment closed, newer records of that client are no longer the COE's.
 const later=await signedIn('U40','coe',"UPDATE v_client_team_assignment_rows SET effective_to_utc='2026-12-04T00:00:00Z' WHERE client_id=31 AND responsibility='COE'")
 try{assert.deepEqual(ids((await later.open()).body),[],'records billing on or after 4 Dec belong to no COE')}finally{later.db.close()}
})
test('a COE handover mid-month credits each record to the COE who owned the client on its billing day',async()=>{
 const handover="UPDATE v_client_team_assignment_rows SET effective_to_utc='2026-12-08T00:00:00Z' WHERE client_id=32 AND responsibility='COE';"+
  "INSERT INTO v_client_team_assignment_rows VALUES(9,32,40,'COE','2026-12-08T00:00:00Z',NULL,'VERIFIED')"
 const cora=await signedIn('U40','coe',handover),dev=await signedIn('U41','coe',handover),lead=await signedIn('U42','coe_atl',handover)
 try{
  assert.deepEqual(ids((await cora.open()).body),['1','4','5','10','11'],'Cora owns Beta from 8 Dec')
  assert.deepEqual(ids((await dev.open()).body),['3'],'Dev keeps the 7 Dec NDA he earned')
  assert.deepEqual(ids((await lead.open()).body),['1','3','4','5','10','11'],'the department total is unchanged and counts each record once')
 }finally{cora.db.close();dev.db.close();lead.db.close()}
})
test('records without a client ID stay outside COE scope; SDR scopes are unchanged',async()=>{
 const setup="INSERT INTO qbo_records(id,record_type,qbo,client_id,account,company_name,achievement_date,is_approved,workflow_sdr_member_id) VALUES(20,'NonMeeting','NDA',NULL,'Legacy','Old Co','2026-12-09',1,'U31')"
 const lead=await signedIn('U42','coe_atl',setup),sdr=await signedIn('U31','sdr',setup)
 try{
  assert.ok(!ids((await lead.open()).body).includes('20'),'no client ID, no COE scope (no backfill)')
  assert.ok(ids((await sdr.open()).body).includes('20'),'the SDR still sees their own record')
 }finally{lead.db.close();sdr.db.close()}
})
test('an unattributed record follows the client ATL on its billing day, after deactivation or handover',async()=>{
 // RFQ 10 (11 Dec) has no SDR on record; it reaches ATL and TL views through client 31's ATL.
 const closed="UPDATE client_registry SET operational_active=0 WHERE client_id=31;UPDATE v_client_team_assignment_rows SET effective_to_utc='2026-12-20T00:00:00Z' WHERE client_id=31 AND responsibility='ATL'"
 for(const [slack,role] of [['U20','atl'],['U10','tl']]){
  const t=await signedIn(slack,role,closed);try{assert.ok(ids((await t.open()).body).includes('10'),slack+' keeps the record after the client is deactivated')}finally{t.db.close()}
 }
 const handover="UPDATE v_client_team_assignment_rows SET effective_to_utc='2026-12-10T00:00:00Z' WHERE client_id=31 AND responsibility='ATL';"+
  "INSERT INTO v_client_team_assignment_rows VALUES(8,31,21,'ATL','2026-12-10T00:00:00Z',NULL,'VERIFIED')"
 const bea=await signedIn('U20','atl',handover),ravi=await signedIn('U21','atl',handover),tara=await signedIn('U10','tl',handover)
 try{
  assert.ok(!ids((await bea.open()).body).includes('10'),'Bea no longer held the client on 11 Dec')
  assert.ok(ids((await ravi.open()).body).includes('10'),'Ravi held it on 11 Dec')
  assert.deepEqual((await tara.open()).body.totals,{meetings:3,ndas:1,rfqs:2,total:6},'the department total is unchanged')
 }finally{bea.db.close();ravi.db.close();tara.db.close()}
})
