import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {handlePrototype,ctToday,readAuthorizedMeetingRegister,readOrganizationClientAnalysis} from './prototype.ts'
import {readFileSync} from 'node:fs'
test('prototype fails closed for unauthenticated users and all writes',async()=>{
 assert.equal((await handlePrototype(new Request('https://lynx.example/api/prototype/data'),{})).status,401)
 for(const method of ['POST','PATCH','DELETE','PUT'])assert.equal((await handlePrototype(new Request('https://lynx.example/api/prototype/data',{method}),{})).status,405)
 assert.equal((await handlePrototype(new Request('https://lynx.example/api/prototype/other'),{})).status,404)
})
test('all active OTP roles can read real projections; source data and existing privileges are unchanged',async()=>{
 const db=new DatabaseSync(':memory:')
 try{
  db.exec("CREATE TABLE lynx_otp_sessions(token_hash TEXT PRIMARY KEY,public_id TEXT,revoked_ms INTEGER,idle_expires_ms INTEGER,absolute_expires_ms INTEGER);CREATE TABLE lynx_otp_identities(public_id TEXT PRIMARY KEY,slack_member_id TEXT,display_name TEXT,role TEXT,active INTEGER);CREATE TABLE org_people(member_id TEXT PRIMARY KEY,role TEXT,active INTEGER);CREATE TABLE client_registry(client_id INTEGER PRIMARY KEY,account_key TEXT,display_name TEXT,operational_active INTEGER);CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY,slack_member_id TEXT,display_name TEXT,operational_active INTEGER);CREATE TABLE client_team_assignments(client_id INTEGER,user_id INTEGER,responsibility TEXT,effective_to_utc TEXT,evidence_status TEXT);CREATE TABLE campaign_records(record_id TEXT,campaign_id TEXT,client_id INTEGER,record_type TEXT,title TEXT,status TEXT,due_date TEXT,payload_json TEXT,owner_user_id INTEGER,created_at_utc TEXT);CREATE TABLE qbo_records(id INTEGER,client_id INTEGER,record_type TEXT,qbo TEXT,account TEXT,company_name TEXT,achievement_date TEXT,booked_date TEXT,actual_date TEXT,meeting_time TEXT,time_zone TEXT,meeting_datetime_ct TEXT,verdict TEXT,canonical_status TEXT,is_approved INTEGER,is_rescheduled INTEGER,is_cancelled INTEGER,refresh_run_id TEXT,workflow_source_channel_id TEXT);CREATE TABLE qbo_activity(response_id INTEGER,approval_status TEXT,pm_prospect_showed INTEGER,pm_client_showed INTEGER,pm_attempt_key TEXT,pm_rating INTEGER,assigned_pm_member_id TEXT);CREATE TABLE v_identity_account_key_evidence(normalized_key TEXT,client_id INTEGER)")
  db.exec("CREATE VIEW v_client_team_assignment_rows AS SELECT * FROM client_team_assignments");
  const token='x'.repeat(43),hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex')
  db.prepare('INSERT INTO lynx_otp_sessions VALUES(?,?,?,?,?)').run(hash,'synthetic',null,Date.now()+60000,Date.now()+120000)
  db.exec("INSERT INTO lynx_otp_identities VALUES('synthetic','U0000000001','Synthetic','sdr',1);INSERT INTO org_people VALUES('U0000000001','SDR',1);INSERT INTO client_registry VALUES(2001,'Example','Example',1),(2002,'TEST Manufacturing','Test',1),(2003,'Former','Former',0);INSERT INTO user_registry VALUES(1,'U0000000001','Synthetic',1);INSERT INTO client_team_assignments VALUES(2001,1,'COE',null,'VERIFIED');INSERT INTO v_identity_account_key_evidence VALUES('example',2001);INSERT INTO campaign_records VALUES('2001-01-12-2026','2001-01-12-2026',2001,'CAMPAIGN','Test campaign','DRAFT','2026-12-01','{\"hypothesis\":\"Hypothesis\",\"private_key\":\"not projected\"}',1,'2026-11-30');INSERT INTO campaign_records VALUES('task','2001-01-12-2026',2001,'TASK','Prepare','PENDING','2026-12-01','{\"stage\":\"Planning\"}',1,'2026-11-30')")
  db.exec("INSERT INTO qbo_records VALUES(1,2001,'Meeting','Meeting','Example','Prospect','2026-12-01','2026-12-01','2026-12-01','9:00','CT','2026-12-01T09:00:00','No Show','No Show',1,0,0,'QFR',null),(2,2001,'NonMeeting','RFQ','Example','Prospect','2026-12-01','2026-12-01',null,null,null,null,null,null,0,0,0,'QFR',null),(3,2001,'Meeting','Meeting','Example','Prospect','2026-12-01','2026-12-01','2026-12-01','8:00','CT','2026-12-01T08:00:00','Pending','Pending',0,0,0,'QFR',null),(4,2002,'Meeting','Meeting','TEST Manufacturing','Test','2026-12-01','2026-12-01','2026-12-01','7:00','CT','2026-12-01T07:00:00','Show','Show',1,0,0,'QFR',null)")
  db.exec("INSERT INTO qbo_activity VALUES(1,'APPROVED',1,1,'qfr|2026-12-01|9:00|CT',8,'U0000000001'),(3,'PENDING',null,null,null,null,null)")
  const env={LYNX_SLACK_OTP_ENABLED:'true',LYNX_OTP_HASH_SECRET:'h'.repeat(32),LYNX_OTP_DISPATCH_TOKEN:'d'.repeat(32),CHUCK_OTP_DELIVERY:{fetch:async()=>{throw Error('No OTP dispatch')}},LYNX_OTP_RATE_LIMITER:{limit:async()=>({success:true})},injcoedb:{prepare(sql){assert.match(sql,/^SELECT /i);return {bind(...args){return {async first(){return db.prepare(sql).get(...args)??null},async all(){return {results:db.prepare(sql).all(...args)}}}}}}},OPS_PILOT_SHARED_SECRET:'s'.repeat(32),OPERATIONS_API:{fetch:async req=>{assert.equal(req.method,'GET');assert.equal(req.headers.get('Cookie'),null);assert.equal(req.headers.get('X-Lynx-Ops-Internal'),'s'.repeat(32));const path=new URL(req.url).pathname;return Response.json(path.endsWith('/sheets')?{ok:true,sheets:[{canonical_workbook_id:2001261201001,client_id:2001,workbook_name:'Sheet',total_leads:20,processed_at:'2026-12-01T00:00:00Z',private_email:'never exposed'}],total:1,scan_truncated:false}:path.endsWith('/accounts')?{ok:true,accounts:[{account_id:'2001',client_name:'Example'}]}:{ok:true,verifications:[],total:0})}}}
  const req=(v='portfolio')=>new Request('https://lynx.example/api/prototype/data?view='+v+'&from=2026-12-01&to=2026-12-01',{headers:{Cookie:'__Host-lynx-otp='+token}})
  for(const role of ['SDR','ATL','TL','COE','COE_ATL','COE_TL','PM','APM']){db.prepare('UPDATE org_people SET role=?').run(role);assert.equal((await handlePrototype(req('campaigns'),env)).status,200,role);const trend=await handlePrototype(req('organization-trend'),env);assert.equal(trend.status,200,role);assert.match(trend.headers.get('Cache-Control'),/no-store/);const body=await trend.json();assert.deepEqual(body.daily,[{day:'2026-12-01',total:2}]);assert.deepEqual(Object.keys(body.daily[0]).sort(),['day','total'])}
  const trendReq=req('organization-trend')
  for(const suffix of ['&role=PM','&from=2026-12-01','&clientId=2001'])assert.equal((await handlePrototype(new Request(trendReq.url+suffix,{headers:trendReq.headers}),env)).status,400)
  assert.equal((await handlePrototype(new Request(trendReq.url),env)).status,401)
  assert.equal((await handlePrototype(new Request(trendReq.url,{method:'POST',headers:trendReq.headers}),env)).status,405)
  assert.equal((await handlePrototype(new Request(trendReq.url.replace('to=2026-12-01','to=2099-12-01'),{headers:trendReq.headers}),env)).status,400)
  assert.equal((await handlePrototype(trendReq,{...env,LYNX_OTP_RATE_LIMITER:{limit:async()=>({success:false})}})).status,429)
  const res=await handlePrototype(req(),env);assert.equal(res.status,200);const d=await res.json();assert.equal(d.clients.length,1);assert.equal(d.qbos[0].qbos,2);assert.equal(d.bookings[0].booked,2);assert.equal(d.bookings[0].approved,1);assert.equal(d.outcomes[0].outcome,'Show');assert.equal(d.workbooks[0].total_rows,20);assert.equal(d.campaigns[0].hypothesis,'Hypothesis');assert.equal(d.tasks[0].stage,'Planning');assert.equal(JSON.stringify(d).includes('private_email'),false);assert.equal(JSON.stringify(d).includes('private_key'),false);assert.match(res.headers.get('Cache-Control'),/no-store/)
  const meetings=await (await handlePrototype(req('meetings'),env)).json();assert.deepEqual(meetings.meetings.map(m=>m.response_id),[3,1]);assert.equal(meetings.meetings[1].outcome_source,'PM recorded')
  const degraded=await (await handlePrototype(req('operations'),{...env,OPERATIONS_API:undefined})).json();assert.equal(degraded.workbooks,null)
  // Add production PM projection columns to the older prototype fixture.
  db.exec("ALTER TABLE org_people ADD COLUMN team TEXT; ALTER TABLE qbo_records ADD COLUMN phone_number TEXT; UPDATE qbo_records SET phone_number='+1 202-555-0101' WHERE id=1; ALTER TABLE qbo_records ADD COLUMN invite_accepted TEXT; ALTER TABLE qbo_records ADD COLUMN is_confirmed INTEGER; ALTER TABLE qbo_activity ADD COLUMN sdr_followup_count INTEGER; ALTER TABLE qbo_activity ADD COLUMN reschedule_count INTEGER; ALTER TABLE qbo_activity ADD COLUMN next_sdr_followup_status TEXT; ALTER TABLE qbo_activity ADD COLUMN next_sdr_followup_due_at_utc TEXT; ALTER TABLE campaign_records ADD COLUMN updated_at_utc TEXT; CREATE TABLE story_client_qbo_target_versions(client_id INTEGER,month TEXT,version INTEGER,target_qbos INTEGER,changed_at_utc TEXT); INSERT INTO story_client_qbo_target_versions VALUES(2001,'2026-12',1,8,'2026-12-01T00:00:00Z'); UPDATE qbo_records SET is_cancelled=1,invite_accepted='true',is_confirmed=1 WHERE id=1")
  // Existing canonical employee and reporting-line columns used by the PM account scope.
  db.exec("ALTER TABLE user_registry ADD COLUMN primary_role_code TEXT; ALTER TABLE user_registry ADD COLUMN operational_team TEXT; UPDATE user_registry SET primary_role_code='COE',operational_team='COE'; CREATE TABLE user_reporting_lines(user_id INTEGER,manager_user_id INTEGER,relation_scope TEXT,effective_to_utc TEXT,evidence_status TEXT); INSERT INTO user_registry(user_id,slack_member_id,display_name,operational_active,primary_role_code,operational_team) VALUES(10,'U0000000010','Fixture ATL',1,'ATL','SDR'),(20,'U0000000020','Fixture TL',1,'TL','SDR'); INSERT INTO client_team_assignments VALUES(2001,10,'ATL',null,'VERIFIED'); INSERT INTO user_reporting_lines VALUES(10,20,'ATL_TL',null,'VERIFIED')")
  db.exec("ALTER TABLE qbo_records ADD COLUMN updated_at TEXT; ALTER TABLE qbo_activity ADD COLUMN version INTEGER DEFAULT 1; ALTER TABLE qbo_activity ADD COLUMN scheduled_actions_json TEXT DEFAULT '[]'; ALTER TABLE qbo_records ADD COLUMN meeting_datetime_ist TEXT; ALTER TABLE qbo_records ADD COLUMN workflow_last_reschedule_json TEXT; ALTER TABLE qbo_records ADD COLUMN prospect_name TEXT; ALTER TABLE qbo_records ADD COLUMN job_title TEXT; ALTER TABLE qbo_records ADD COLUMN prospect_email TEXT; ALTER TABLE qbo_records ADD COLUMN atl TEXT; ALTER TABLE qbo_records ADD COLUMN team_lead TEXT; ALTER TABLE qbo_records ADD COLUMN email TEXT; ALTER TABLE qbo_records ADD COLUMN workflow_sdr_member_id TEXT; ALTER TABLE qbo_records ADD COLUMN material TEXT; ALTER TABLE qbo_records ADD COLUMN commodity_offered TEXT; ALTER TABLE qbo_records ADD COLUMN specific_part TEXT; ALTER TABLE qbo_records ADD COLUMN volume TEXT; ALTER TABLE qbo_records ADD COLUMN urgency TEXT; ALTER TABLE qbo_records ADD COLUMN sdr_rating REAL; ALTER TABLE qbo_records ADD COLUMN tl_rating REAL; ALTER TABLE qbo_activity ADD COLUMN journey_events_json TEXT DEFAULT '[]'; ALTER TABLE qbo_activity ADD COLUMN pm_notes TEXT; ALTER TABLE user_registry ADD COLUMN employee_email TEXT; UPDATE qbo_records SET meeting_datetime_ist='2026-12-01T20:30:00',prospect_name='Fixture Buyer',job_title='Buyer',material='Steel' WHERE id=1")
  const sdrEvidence={origin:'CHUCK_RUNTIME',data:{meeting_id:1,event_id:'sdr:fixture',event_type:'SDR_FOLLOWUP_UPDATE',schedule_key:'2026-12-01T15:00:00.000Z',happened_at_utc:'2026-12-01T13:00:00.000Z',status:'CONFIRMED',notes:'Prospect confirmed'}}
  const rsvp={origin:'CHUCK_RUNTIME',data:{response_id:1,event_id:'viktor:fixture',event_type:'VIKTOR_RSVP_SNAPSHOT',source_system:'VIKTOR',actor_member_id:'U0C0FJBDRGC',observation_basis:'SLACK_REPORTED',schedule_key:'2026-12-01T15:00:00.000Z',happened_at_utc:'2026-12-01T12:00:00.000Z',prospect_rsvp:{status:'ACCEPTED',participants:[{attendee:'private-participant-never-exported@example.test'}]},client_rsvp:{status:'NO_RSVP'}}}
  db.prepare('UPDATE qbo_activity SET journey_events_json=? WHERE response_id=1').run(JSON.stringify([sdrEvidence,rsvp]))
  db.exec("ALTER TABLE qbo_records ADD COLUMN approved TEXT; UPDATE qbo_records SET approved=CASE WHEN is_approved=1 THEN 'Yes' ELSE '' END")
  const pmEnv={...env,LYNX_PM_WORKSPACE_ENABLED:'true'}
  const pmReq=(suffix='')=>new Request('https://lynx.example/api/prototype/data?view=pm-story&from=2026-12-01&to=2026-12-01&meetingFrom=2026-12-01&meetingTo=2026-12-02'+suffix,{headers:{Cookie:'__Host-lynx-otp='+token}})
  for(const role of ['SDR','ATL','TL','COE','COE_ATL','COE_TL','APM']){db.prepare("UPDATE org_people SET role=?,team='APM'").run(role);assert.equal((await handlePrototype(pmReq(),pmEnv)).status,403,role)}
  db.exec("UPDATE org_people SET role='PM',team='SDR'")
  assert.equal((await handlePrototype(pmReq(),pmEnv)).status,403)
  db.exec("UPDATE org_people SET team='APM'")
  assert.equal((await handlePrototype(pmReq(),env)).status,404)
  db.exec("UPDATE user_registry SET primary_role_code='PM',operational_team='APM' WHERE user_id=1")
  const pmRes=await handlePrototype(pmReq('&clientId=2001'),pmEnv)
  assert.equal(pmRes.status,200);const pm=await pmRes.json()
  assert.equal(pm.clients.length,1);assert.equal(pm.qbos[0].qbos,2)
  assert.ok(pm.assignments.some(a=>a.client_id===2001&&a.user_id===10&&a.responsibility==='ATL'));assert.ok(pm.people.some(p=>p.user_id===10&&p.role==='ATL'));assert.deepEqual(pm.lines,[{user_id:10,manager_user_id:20,relation_scope:'ATL_TL'}])
  assert.equal(pm.outcomes[0].outcome,'Cancelled');assert.equal(pm.outcomes[0].n,1)
  assert.equal(pm.meetings.find(m=>m.response_id===1).outcome,'Cancelled')
  assert.equal(pm.meetings.find(m=>m.response_id===1).invite_confirmation,'Accepted')
  assert.equal(pm.meetings.find(m=>m.response_id===1).contact_number,'+1 202-555-0101')
  assert.deepEqual(pm.meetings.map(m=>m.response_id),[1],'Pending approval is not register-visible')
  const meeting=pm.meetings.find(m=>m.response_id===1)
  assert.equal(meeting.call_confirmation,'Confirmed')
  assert.equal(meeting.prospect_rsvp,'Accepted')
  assert.equal(meeting.client_rsvp,'No response')
  assert.equal(meeting.prospect_name,'Fixture Buyer')
  assert.equal(meeting.material,'Steel')
  assert.equal(meeting.last_call_notes,'Prospect confirmed')
  assert.equal(meeting.readiness,'Outcome recorded')
  assert.equal(Object.hasOwn(meeting,'_journey'),false)
  assert.equal(Object.hasOwn(meeting,'_schedule_ist'),false)
  assert.equal(JSON.stringify(pm).includes('private-participant-never-exported'),false)
  db.exec("UPDATE qbo_records SET approved=' yes ' WHERE id=3; UPDATE qbo_activity SET approval_status='REJECTED' WHERE response_id=3")
  assert.deepEqual((await (await handlePrototype(pmReq('&clientId=2001'),pmEnv)).json()).meetings.map(m=>m.response_id),[1],'Conflicting yes/rejected approval fails closed')
  assert.deepEqual(await readAuthorizedMeetingRegister(pmEnv.injcoedb,[{id:'3'}]),[],'Recheck approval when resolving authorized IDs')
  db.exec("UPDATE qbo_records SET approved='No',is_approved=1 WHERE id=3; UPDATE qbo_activity SET approval_status='APPROVED' WHERE response_id=3")
  assert.deepEqual((await (await handlePrototype(pmReq('&clientId=2001'),pmEnv)).json()).meetings.map(m=>m.response_id),[1],'Yes is required even if other fields approve')
  db.exec("UPDATE qbo_records SET approved=' YeS ' WHERE id=3")
  assert.deepEqual((await (await handlePrototype(pmReq('&clientId=2001'),pmEnv)).json()).meetings.map(m=>m.response_id),[3,1],'Approved pending outcome remains visible')
  db.exec("UPDATE qbo_records SET approved='',is_approved=0 WHERE id=3; UPDATE qbo_activity SET approval_status='PENDING' WHERE response_id=3")
  const authorized=await readAuthorizedMeetingRegister(pmEnv.injcoedb,[{id:'1'}])
  assert.deepEqual(authorized.map(r=>r.response_id),[1])
  assert.equal(authorized[0].prospect_rsvp,meeting.prospect_rsvp)
  assert.equal(authorized[0].call_confirmation,meeting.call_confirmation)
  assert.equal(Object.hasOwn(authorized[0],'last_call_notes'),false)
  assert.equal(Object.hasOwn(authorized[0],'_scheduled_actions_json'),false)
  assert.equal(Object.hasOwn(authorized[0],'_owner_member_id'),false)
  assert.deepEqual(await readAuthorizedMeetingRegister(pmEnv.injcoedb,[]),[])
  await assert.rejects(()=>readAuthorizedMeetingRegister(pmEnv.injcoedb,[{id:'4'}]),/incomplete/)
  // Same full portfolio and client evidence for the verified SDR managers, without identity substitution.
  for(const role of ['ATL','TL']){
   db.prepare("UPDATE org_people SET role=?,team='SDR'").run(role)
   db.prepare("UPDATE user_registry SET primary_role_code=?,operational_team='SDR' WHERE user_id=1").run(role)
   const res=await handlePrototype(pmReq('&clientId=2001'),pmEnv)
   assert.equal(res.status,200,role);const shared=await res.json()
   assert.deepEqual(shared.clients,pm.clients);assert.deepEqual(shared.meetings.map(m=>m.response_id),pm.meetings.map(m=>m.response_id));assert.equal(shared.meetings.find(m=>m.response_id===1).contact_number,'+1 202-555-0101');const {pm_notes,last_call_notes,reschedule_reason,assignment_version,assignment_updated_at,...publicMeeting}=meeting;assert.deepEqual(shared.meetings.find(m=>m.response_id===1),publicMeeting);assert.equal(shared.meetings.some(m=>Object.hasOwn(m,'pm_notes')||Object.hasOwn(m,'last_call_notes')||Object.hasOwn(m,'assignment_version')),false);assert.deepEqual(shared.evidence,pm.evidence)
   db.exec("UPDATE user_registry SET primary_role_code='SDR' WHERE user_id=1")
   assert.equal((await handlePrototype(pmReq(),pmEnv)).status,403)
  }
  db.exec("UPDATE org_people SET role='PM',team='APM'; UPDATE user_registry SET primary_role_code='PM',operational_team='APM' WHERE user_id=1")
  const general=await (await handlePrototype(req('meetings'),env)).json();assert.equal(general.meetings.some(m=>Object.hasOwn(m,'contact_number')||Object.hasOwn(m,'prospect_rsvp')||Object.hasOwn(m,'prospect_name')),false)
  assert.equal(pm.targets[0].target_qbos,8);assert.equal(pm.targets[0].actual,2)
  assert.equal(pm.evidence.length,3);assert.equal(pm.workbooks.length,1)
  assert.equal(JSON.stringify(pm).includes('private_email'),false)
  assert.equal(JSON.stringify(pm).includes('private_key'),false)
  assert.equal((await handlePrototype(pmReq('&clientId=99999'),pmEnv)).status,404)
  assert.equal((await handlePrototype(pmReq('&clientId=2001&clientId=2001'),pmEnv)).status,400)
  assert.equal((await handlePrototype(pmReq('&role=PM'),pmEnv)).status,400)
  assert.equal((await handlePrototype(new Request(pmReq().url,{method:'POST',headers:{Cookie:'__Host-lynx-otp='+token}}),pmEnv)).status,405)
  db.exec('UPDATE org_people SET active=0');assert.equal((await handlePrototype(req(),env)).status,401)
  db.exec('UPDATE org_people SET active=1;UPDATE lynx_otp_sessions SET revoked_ms=1');assert.equal((await handlePrototype(req(),env)).status,401)
 }finally{db.close()}
})
test('prototype UI is isolated and all child routes are protected by OTP',()=>{
 const app=readFileSync(new URL('../../App.tsx',import.meta.url),'utf8')
 const worker=readFileSync(new URL('../../worker.ts',import.meta.url),'utf8')
 assert.ok(app.includes("route==='/prototype'||route.startsWith('/prototype/')"))
 assert.match(app,/<SlackOtpGate><OgRouteBoundary path=\{pathname\}><Suspense fallback=\{<OgRouteLoading\/>\}><PrototypePage\/>/)
 assert.ok(worker.includes("pathname.startsWith('/api/prototype/')"))
 assert.equal(ctToday(new Date('2026-12-01T02:00:00Z')),'2026-11-30')
})

test('Today client analysis uses exact active IDs, independent date cohorts and verified historical merges',async()=>{
 const db=new DatabaseSync(':memory:')
 try{
  db.exec("CREATE TABLE client_registry(client_id INTEGER PRIMARY KEY,account_key TEXT,display_name TEXT,operational_active INTEGER,profile_source TEXT); CREATE TABLE client_verified_aliases(client_id INTEGER,source_alias TEXT); CREATE TABLE qbo_records(id INTEGER PRIMARY KEY,client_id INTEGER,record_type TEXT,qbo TEXT,account TEXT,company_name TEXT,achievement_date TEXT,booked_date TEXT,actual_date TEXT,meeting_time TEXT,time_zone TEXT,meeting_datetime_ct TEXT,verdict TEXT,canonical_status TEXT,is_approved INTEGER,is_rescheduled INTEGER,is_cancelled INTEGER,refresh_run_id TEXT,workflow_source_channel_id TEXT); CREATE TABLE qbo_activity(response_id INTEGER PRIMARY KEY,approval_status TEXT,pm_prospect_showed INTEGER,pm_client_showed INTEGER,pm_attempt_key TEXT); CREATE TABLE campaign_records(record_id TEXT PRIMARY KEY,campaign_id TEXT,client_id INTEGER,record_type TEXT,status TEXT,due_date TEXT,payload_json TEXT)")
  db.exec("INSERT INTO client_registry VALUES(2041,'Radii Manufacturing','Radii Manufacturing',1,NULL),(2040,'MERGED:2040:2041','Radii (merged into Radii Manufacturing)',0,'owner_approved_duplicate_merge'),(2046,'Swiss Technologies','Swiss Technologies',1,NULL),(2057,'TEST Manufacturing','Test',1,NULL),(2054,'Former','Former',0,NULL),(2062,'Integrity MFG','Integrity MFG',1,NULL); INSERT INTO client_verified_aliases VALUES(2041,'Radii')")
  db.exec("INSERT INTO qbo_records VALUES(1,2041,'Meeting','Meeting','Radii Manufacturing','Prospect','2026-12-01','2026-11-30','2026-12-01','9:00','CT','2026-12-01T09:00:00','Show','Show',1,0,0,'QFR',null),(2,2041,'NonMeeting','RFQ','Radii Manufacturing','Prospect','2026-12-01','2026-12-01',null,null,null,null,null,null,0,0,0,'QFR',null),(3,2041,'Meeting','Meeting','Radii Manufacturing','Prospect',null,'2026-12-01','2026-12-01','8:00','CT','2026-12-01T08:00:00','Pending','Pending',0,0,0,'QFR',null),(4,2041,'NonMeeting','NDA','Radii Manufacturing','Prospect','2026-11-30','2026-11-30',null,null,null,null,null,null,0,0,0,'QFR',null),(5,2057,'NonMeeting','NDA','TEST Manufacturing','Test','2026-12-01','2026-12-01',null,null,null,null,null,null,0,0,0,'QFR',null),(6,2054,'NonMeeting','NDA','Former','Prospect','2026-12-01','2026-12-01',null,null,null,null,null,null,0,0,0,'QFR',null),(7,2046,'Meeting','Meeting','Swiss Technologies','Prospect','2026-12-01','2026-12-01','2026-12-01','9:00','CT','2026-12-01T09:00:00','No Show','No Show',1,0,0,'QFR',null)")
  db.exec("INSERT INTO qbo_activity VALUES(1,'APPROVED',1,1,'qfr|2026-12-01|9:00|CT'),(3,'PENDING',null,null,null),(7,'APPROVED',0,1,'qfr|2026-12-01|9:00|CT'); INSERT INTO campaign_records VALUES('live','live',2041,'CAMPAIGN','LIVE',null,'{}'),('blocked','live',2041,'TASK','BLOCKED','2026-11-30','{}'),('closed','closed',2041,'CAMPAIGN','CLOSED',null,'{}'),('oldtask','closed',2041,'TASK','BLOCKED','2026-11-01','{}'),('sim','sim',2041,'CAMPAIGN','LIVE',null,'{\"simulation\":1}'),('simtask','sim',2041,'TASK','BLOCKED','2026-11-30','{}')")
  const d1={prepare(sql){assert.match(sql,/^SELECT /i);return {bind(...args){return {async all(){return {success:true,results:db.prepare(sql).all(...args)}}}}}}}
  const books=[{canonical_workbook_id:1,client_id:2040,total_leads:20,workbook_name:'private-name'}, {canonical_workbook_id:2,client_id:2041,total_leads:30}, {canonical_workbook_id:3,client_id:2054,total_leads:9}, {canonical_workbook_id:4,client_id:null,total_leads:11}]
  const get=(books)=>readOrganizationClientAnalysis(d1,'2026-12-01','2026-12-01','2026-11-30','2026-11-30','2026-12-01',books)
  const result=await get(books)
  assert.deepEqual(result.rows.map(r=>r.client_id).sort(),[2041,2046,2062])
  const radii=result.rows.find(r=>r.client_id===2041)
  assert.deepEqual(radii,{client_id:2041,client_name:'Radii Manufacturing',total:2,meetings:1,ndas:0,rfqs:1,previous:1,booked:1,approved:0,rejected:0,shows:1,no_shows:0,pending_outcomes:0,workbooks:2,prepared_rows:50,live_campaigns:1,blocked_tasks:1,overdue_tasks:1})
  assert.equal(result.rows.find(r=>r.client_id===2046).no_shows,1)
  assert.equal(result.rows.find(r=>r.client_id===2062).total,0)
  assert.equal(result.unattributed_workbooks,2);assert.equal(result.merged_workbooks,1)
  assert.equal(JSON.stringify(result).includes('private-name'),false)
  const unavailable=await get(null);assert.equal(unavailable.research_available,false);assert.ok(unavailable.rows.every(r=>r.workbooks===null&&r.prepared_rows===null))
  db.exec("DELETE FROM client_verified_aliases")
  const unverified=await get(books);assert.equal(unverified.rows.find(r=>r.client_id===2041).workbooks,1);assert.equal(unverified.merged_workbooks,0)
  assert.equal(db.prepare('SELECT client_id FROM qbo_records WHERE id=1').get().client_id,2041)
 }finally{db.close()}
})
