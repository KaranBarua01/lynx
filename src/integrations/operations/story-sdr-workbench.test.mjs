import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readStorySdrRegister,readStorySdrClusterMeetings,readStoryAtlMeetings,readStoryManagementMeetings,readStorySdrMeeting,submitStorySdrReschedule,submitStorySdrFollowup,storyFollowupIndicator} from './story-sdr-workbench.ts'
test('Story SDR register is actor-scoped and includes meetings booked outside the QBO date range',async()=>{
 const s=new DatabaseSync(':memory:')
 try{
  s.exec("CREATE TABLE org_people(member_id TEXT,active INTEGER,role TEXT,team TEXT,email TEXT,name TEXT); CREATE TABLE user_registry(slack_member_id TEXT,user_id INTEGER,operational_active INTEGER,primary_role_code TEXT,operational_team TEXT); CREATE TABLE sdr_reporting_mapping(sdr_member_id TEXT,active INTEGER,sdr_email TEXT); CREATE TABLE client_registry(client_id INTEGER,display_name TEXT); CREATE TABLE v_canonical_qbo_evidence(response_id INTEGER,historically_recorded_sdr_user_id INTEGER); CREATE TABLE qbo_activity(response_id INTEGER,qbo_type TEXT,approval_status TEXT,assigned_pm_member_id TEXT,pm_prospect_showed INTEGER,pm_client_showed INTEGER,pm_attempt_key TEXT,next_sdr_followup_status TEXT,next_sdr_followup_due_at_utc TEXT,sdr_followup_count INTEGER,scheduled_actions_json TEXT,pm_outcome_history TEXT GENERATED ALWAYS AS ('[]') VIRTUAL); CREATE TABLE qbo_records(id INTEGER,client_id INTEGER,account TEXT,company_name TEXT,prospect_name TEXT,qbo TEXT,record_type TEXT,booked_date TEXT,achievement_date TEXT,meeting_datetime_ct TEXT,meeting_datetime_ist TEXT,actual_date TEXT,meeting_time TEXT,time_zone TEXT,is_approved INTEGER,is_confirmed INTEGER,is_rescheduled INTEGER,is_cancelled INTEGER,verdict TEXT,canonical_status TEXT,client_invited TEXT,invite_accepted TEXT,refresh_run_id TEXT,workflow_source_channel_id TEXT,workflow_sdr_member_id TEXT,email TEXT); INSERT INTO org_people VALUES('own',1,'SDR','SDR','own@example.test','Owner'),('other',1,'SDR','SDR','other@example.test','Other'); INSERT INTO user_registry VALUES('own',1,1,'SDR','SDR'),('other',2,1,'SDR','SDR'); INSERT INTO sdr_reporting_mapping VALUES('own',1,'own@example.test'),('other',1,'other@example.test'); INSERT INTO client_registry VALUES(10,'Client');")
  const add=s.prepare("INSERT INTO qbo_records VALUES(?,10,'Client','Company','Prospect','Meeting','Meeting',?,'2026-12-01','2026-12-15T09:00:00','2026-12-15T20:30:00','2026-12-15','9:00 AM','America/Chicago',1,0,0,0,NULL,'Approved','Yes','Yes',?,?,?,?)")
  add.run(1,'2026-12-01','CHUCK_SLACK','production','own','own@example.test')
  add.run(2,'2026-12-01','CHUCK_SLACK','production','other','other@example.test')
  add.run(3,'2026-10-01','Historical','',null,'own@example.test')
  s.exec("UPDATE qbo_records SET achievement_date='2026-10-01' WHERE id=3")
  add.run(4,'2026-12-01','CHUCK_SLACK','test','own','own@example.test')
  add.run(5,'2026-12-01','CHUCK_SLACK','production','own','own@example.test')
  s.exec("INSERT INTO v_canonical_qbo_evidence VALUES(5,2); INSERT INTO qbo_activity(response_id,qbo_type,approval_status) VALUES(1,'Meeting','APPROVED'),(2,'Meeting','APPROVED'),(3,'Meeting','APPROVED'),(4,'Meeting','APPROVED'),(5,'Meeting','APPROVED')")
  s.exec("ALTER TABLE qbo_records ADD COLUMN phone_number TEXT; ALTER TABLE qbo_records ADD COLUMN prospect_email TEXT; ALTER TABLE qbo_records ADD COLUMN job_title TEXT; UPDATE qbo_records SET phone_number='5550100',prospect_email='prospect@example.test',job_title='Buyer' WHERE id=1; ALTER TABLE v_canonical_qbo_evidence ADD COLUMN current_email_candidate_user_id INTEGER; ALTER TABLE v_canonical_qbo_evidence ADD COLUMN sdr_evidence TEXT; INSERT INTO v_canonical_qbo_evidence VALUES(3,NULL,1,'CURRENT_EMAIL_CANDIDATE_ONLY'); ALTER TABLE sdr_reporting_mapping ADD COLUMN atl_member_id TEXT; CREATE TABLE user_reporting_lines(user_id INTEGER,manager_user_id INTEGER,relation_scope TEXT,effective_to_utc TEXT,evidence_status TEXT); INSERT INTO org_people VALUES('atl1',1,'ATL','SDR','atl1@example.test','ATL One'),('atl2',1,'ATL','SDR','atl2@example.test','ATL Two'),('peer',1,'SDR','SDR','peer@example.test','Peer'),('conflict',1,'SDR','SDR','conflict@example.test','Conflict'); INSERT INTO user_registry VALUES('atl1',11,1,'ATL','SDR'),('atl2',12,1,'ATL','SDR'),('peer',3,1,'SDR','SDR'),('conflict',4,1,'SDR','SDR'); UPDATE sdr_reporting_mapping SET atl_member_id=CASE WHEN sdr_member_id='own' THEN 'atl1' ELSE 'atl2' END; INSERT INTO sdr_reporting_mapping VALUES('peer',1,'peer@example.test','atl1'),('conflict',1,'conflict@example.test','atl1'); INSERT INTO user_reporting_lines VALUES(1,11,'SDR_ATL',NULL,'VERIFIED'),(2,12,'SDR_ATL',NULL,'VERIFIED'),(3,11,'SDR_ATL',NULL,'VERIFIED'),(4,11,'SDR_ATL',NULL,'VERIFIED'),(4,12,'SDR_ATL',NULL,'CONFLICT_REVIEW'); INSERT INTO qbo_records SELECT 6,client_id,account,company_name,prospect_name,qbo,record_type,booked_date,achievement_date,meeting_datetime_ct,meeting_datetime_ist,actual_date,meeting_time,time_zone,is_approved,is_confirmed,is_rescheduled,is_cancelled,verdict,canonical_status,client_invited,invite_accepted,refresh_run_id,workflow_source_channel_id,'peer','peer@example.test','5550200','peer-prospect@example.test','Engineer' FROM qbo_records WHERE id=1; INSERT INTO qbo_records SELECT 7,client_id,account,company_name,prospect_name,qbo,record_type,booked_date,achievement_date,meeting_datetime_ct,meeting_datetime_ist,actual_date,meeting_time,time_zone,is_approved,is_confirmed,is_rescheduled,is_cancelled,verdict,canonical_status,client_invited,invite_accepted,refresh_run_id,workflow_source_channel_id,'conflict','conflict@example.test','5550300','conflict-prospect@example.test','Buyer' FROM qbo_records WHERE id=1; INSERT INTO qbo_activity(response_id,qbo_type,approval_status) VALUES(6,'Meeting','APPROVED'),(7,'Meeting','APPROVED')")
  s.exec("ALTER TABLE qbo_records ADD COLUMN workflow_atl_member_id TEXT; ALTER TABLE qbo_records ADD COLUMN atl TEXT; UPDATE qbo_records SET workflow_atl_member_id='atl1',atl='ATL One' WHERE id=1; UPDATE qbo_records SET workflow_atl_member_id='atl2',atl='ATL Two' WHERE id=2; ALTER TABLE user_reporting_lines ADD COLUMN effective_from_utc TEXT; ALTER TABLE user_registry ADD COLUMN display_name TEXT; CREATE TABLE IF NOT EXISTS user_role_assignments(user_id INTEGER,operational_team TEXT,role_code TEXT,effective_from_utc TEXT,effective_to_utc TEXT); INSERT INTO user_role_assignments SELECT user_id,operational_team,primary_role_code,NULL,NULL FROM user_registry WHERE operational_active=1")
  s.exec("ALTER TABLE qbo_records ADD COLUMN approved TEXT; UPDATE qbo_records SET approved='Yes'")
  const db={prepare(sql){const stmt=s.prepare(sql);return {bind(...args){return {async all(){return {results:stmt.all(...args)}},async first(){return stmt.get(...args)||null}}}}}}
  const env={LYNX_PM_TEST_CHANNEL_ID:'test',LYNX_PM_WORKSPACE_ENABLED:'true',LYNX_PM_WORKSPACE_WRITES_ENABLED:'true'}
  const r=await readStorySdrRegister(db,env,'own','2026-12-01','2026-12-02','2026-12-31')
  assert.equal(r.status,200);assert.deepEqual(r.body.qbos.map(x=>x.id),['1']);assert.deepEqual(r.body.meetings.map(x=>x.id),['1','3'])
  assert.equal(r.body.meetings[0].contact_number,'5550100')
  assert.equal(r.body.meetings[0].prospect_email,'prospect@example.test')
  assert.equal(r.body.meetings[0].job_title,'Buyer')
  const shared=await readStoryAtlMeetings(db,env,'2026-12-01','2026-12-31')
  assert.deepEqual(shared.meetings.map(x=>x.id),['1','2','3','5','6','7'])
  assert.equal(shared.meetings.find(x=>x.id==='2').atl_user_id,12)
  assert.equal(shared.meetings.find(x=>x.id==='1').contact_number,'5550100')
  assert.equal(shared.meetings.find(x=>x.id==='6').contact_number,'5550200')
  assert.equal(shared.meetings.find(x=>x.id==='2').contact_number,null)
  const management=await readStoryManagementMeetings(db,env,['own','peer'],'2026-12-01','2026-12-31')
  assert.equal(management.meetings.find(x=>x.id==='1').contact_number,'5550100')
  assert.equal(management.meetings.find(x=>x.id==='6').contact_number,'5550200')
  assert.equal(management.meetings.some(x=>x.id==='2'),false)
  s.exec("UPDATE qbo_records SET approved='' WHERE id=1; UPDATE qbo_activity SET approval_status='REJECTED' WHERE response_id=6")
  const gatedShared=await readStoryAtlMeetings(db,env,'2026-12-01','2026-12-31')
  const gatedManagement=await readStoryManagementMeetings(db,env,['own','peer'],'2026-12-01','2026-12-31')
  assert.ok(!gatedShared.meetings.some(r=>['1','6'].includes(r.id)),'Shared ATL excludes missing yes and rejected conflicts')
  assert.ok(!gatedManagement.meetings.some(r=>['1','6'].includes(r.id)),'Scoped management excludes missing yes and rejected conflicts')
  s.exec("UPDATE qbo_records SET approved=' YeS ' WHERE id=1; UPDATE qbo_activity SET approval_status='APPROVED' WHERE response_id=6")
  assert.ok((await readStoryManagementMeetings(db,env,['own','peer'],'2026-12-01','2026-12-31')).meetings.some(r=>r.id==='1'),'Approved pending outcome remains available')
  assert.equal(shared.meetings.find(x=>x.id==='5').sdr_user_id,null)
  assert.equal(shared.meetings.some(x=>'_owner_member_id' in x||'_scheduled_actions_json' in x),false)
  s.exec("UPDATE user_registry SET operational_active=0 WHERE user_id=2")
  assert.ok((await readStoryAtlMeetings(db,env,'2026-12-01','2026-12-31')).meetings.some(x=>x.id==='2'))
  s.exec("UPDATE user_registry SET operational_active=1 WHERE user_id=2; UPDATE qbo_records SET workflow_source_channel_id='' WHERE id=4")
  assert.ok(!(await readStoryAtlMeetings(db,env,'2026-12-01','2026-12-31')).meetings.some(x=>x.id==='4'))
  s.exec("UPDATE qbo_records SET workflow_source_channel_id='test' WHERE id=4")
  const cluster=await readStorySdrClusterMeetings(db,env,'own','2026-12-01','2026-12-31')
  assert.equal(cluster.status,200)
  assert.equal(cluster.body.cluster_name,'ATL One')
  assert.equal(cluster.body.member_count,2)
  assert.deepEqual(cluster.body.meetings.map(x=>x.id),['1','3','6'])
  const self=cluster.body.meetings.find(x=>x.id==='1'),peer=cluster.body.meetings.find(x=>x.id==='6')
  assert.equal(self.is_own,1);assert.equal(self.contact_number,'5550100')
  assert.equal(peer.is_own,0);assert.equal(peer.sdr,'Peer');assert.equal(peer.contact_number,null);assert.equal(peer.prospect_email,null);assert.equal(peer.reschedulable,0)
  assert.equal('_owner_member_id' in peer,false);assert.equal('_scheduled_actions_json' in peer,false)
  assert.equal((await readStorySdrMeeting(db,env,'own','6')).status,404)
  assert.equal((await readStorySdrClusterMeetings(db,env,'conflict','2026-12-01','2026-12-31')).status,403)
  s.exec("UPDATE sdr_reporting_mapping SET atl_member_id='atl2' WHERE sdr_member_id='peer'")
  assert.deepEqual((await readStorySdrClusterMeetings(db,env,'own','2026-12-01','2026-12-31')).body.meetings.map(x=>x.id),['1','3'])
  s.exec("UPDATE sdr_reporting_mapping SET atl_member_id='atl1' WHERE sdr_member_id='peer'")
  s.exec("UPDATE user_reporting_lines SET effective_to_utc='2026-12-02' WHERE user_id=1")
  assert.equal((await readStorySdrClusterMeetings(db,env,'own','2026-12-01','2026-12-31')).status,403)
  s.exec("UPDATE user_reporting_lines SET effective_to_utc=NULL WHERE user_id=1")
  // A former cluster SDR (left 10 Dec) keeps meetings booked before the exit; later bookings drop off.
  s.exec("INSERT INTO org_people VALUES('gone',0,'SDR','SDR','gone@example.test','Gone'); INSERT INTO user_registry(slack_member_id,user_id,operational_active,primary_role_code,operational_team,display_name) VALUES('gone',5,0,'SDR','SDR','Gone'); INSERT INTO user_reporting_lines(user_id,manager_user_id,relation_scope,effective_to_utc,evidence_status) VALUES(5,11,'SDR_ATL','2026-12-10T12:00:00.000Z','VERIFIED'); INSERT INTO user_role_assignments VALUES(5,'SDR','SDR',NULL,'2026-12-10T12:00:00.000Z')")
  s.exec("INSERT INTO qbo_records SELECT 8,client_id,account,company_name,prospect_name,qbo,record_type,'2026-12-05',achievement_date,meeting_datetime_ct,meeting_datetime_ist,actual_date,meeting_time,time_zone,is_approved,is_confirmed,is_rescheduled,is_cancelled,verdict,canonical_status,client_invited,invite_accepted,refresh_run_id,workflow_source_channel_id,'gone','gone@example.test',phone_number,prospect_email,job_title,workflow_atl_member_id,atl,approved FROM qbo_records WHERE id=6")
  s.exec("INSERT INTO qbo_records SELECT 9,client_id,account,company_name,prospect_name,qbo,record_type,'2026-12-12',achievement_date,meeting_datetime_ct,meeting_datetime_ist,actual_date,meeting_time,time_zone,is_approved,is_confirmed,is_rescheduled,is_cancelled,verdict,canonical_status,client_invited,invite_accepted,refresh_run_id,workflow_source_channel_id,'gone','gone@example.test',phone_number,prospect_email,job_title,workflow_atl_member_id,atl,approved FROM qbo_records WHERE id=6; INSERT INTO qbo_activity(response_id,qbo_type,approval_status) VALUES(8,'Meeting','APPROVED'),(9,'Meeting','APPROVED')")
  const withFormer=await readStorySdrClusterMeetings(db,env,'own','2026-12-01','2026-12-31')
  assert.deepEqual(withFormer.body.meetings.map(x=>x.id),['1','3','6','8'])
  assert.equal(withFormer.body.member_count,2)
  // TL management reads take members from the dated team; a former member's meetings are returned.
  assert.deepEqual((await readStoryManagementMeetings(db,env,['gone'],'2026-12-01','2026-12-31')).meetings.map(x=>x.id).sort(),['8','9'])
  s.exec("DELETE FROM qbo_records WHERE id IN (8,9); DELETE FROM qbo_activity WHERE response_id IN (8,9)")
  assert.equal((await readStorySdrMeeting(db,env,'own','2')).status,404)
  assert.equal((await readStorySdrMeeting(db,env,'own','5')).status,404)
  assert.equal(Object.hasOwn(r.body,'prior_daily'),false)
  const trend=await readStorySdrRegister(db,env,'own','2026-12-02','2026-12-02','2026-12-31','2026-12-02',true)
  assert.equal(trend.status,200);assert.equal(trend.body.prior_total,1);assert.deepEqual(trend.body.prior_daily,[{day:'2026-12-01',total:1}])
  assert.equal((await readStorySdrRegister(db,env,'own','2026-12-02','2026-12-01','2026-12-31')).status,400)
  assert.equal((await submitStorySdrReschedule(db,env,'own',{id:'1',actor:'other'})).status,400)
  assert.equal((await submitStorySdrReschedule(db,{},'own',{})).status,403)
  const call={id:'2',requestId:'12345678-1234-4123-8123-123456789abc',expectedVersion:1,expectedUpdatedAt:'2026-12-02T00:00:00Z',pendingTaskId:'pending',status:'NO_ANSWER',notes:'DNP',callbackChoice:'',callbackDate:'',callbackTime:''}
  assert.equal((await submitStorySdrFollowup(db,env,'own',call)).status,404)
  assert.equal((await submitStorySdrFollowup(db,env,'own',{...call,id:'6'})).status,404)
  assert.equal((await submitStorySdrFollowup(db,env,'own',{...call,id:'1',actor:'other'})).status,400)
  assert.equal((await submitStorySdrFollowup(db,{},'own',call)).status,403)
  const saved=await submitStorySdrFollowup(db,{...env,LYNX_ADMIN_BRIDGE_TOKEN:'test',CHUCK_OTP_DELIVERY:{async fetch(req){assert.equal(new URL(req.url).pathname,'/internal/lynx-pm/sdr-followup');const body=await req.json();assert.equal(body.actor,'own');assert.equal(body.pendingTaskId,'pending');return Response.json({ok:true,saved:true})}}},'own',{...call,id:'1'});assert.equal(saved.body.saved,true)
  assert.deepEqual((await readStorySdrRegister(db,env,'inactive','2026-12-01','2026-12-02','2026-12-31')).body.qbos,[])
 }finally{s.close()}
})

test('SDR meeting window need not overlap the QBO window',async()=>{const calls=[];const db={prepare(sql){return {bind(...args){calls.push(args);return {async all(){return {results:[]}}}}}}};const out=await readStorySdrRegister(db,{LYNX_PM_TEST_CHANNEL_ID:'test'},'own','2026-11-01','2026-11-30','2027-01-31','2027-01-01');assert.equal(out.status,200);assert.deepEqual(calls[0].slice(-4),['2026-11-01','2026-11-30','2026-11-01','2026-11-30']);assert.deepEqual(calls[1].slice(-2),['2027-01-01','2027-01-31'])})

test('Follow-up indicators exclude superseded schedules and private task JSON',()=>{
 const actor='own',key='2026-12-03T16:00:00.000Z',now=Date.parse('2026-12-02T15:00:00Z');
 const t={assigned_member_id:actor,schedule_key:key,task_status:'PLANNED',contact_target:'PROSPECT',contact_method:'CALL',followup_stage:'D1',due_at_utc:'2026-12-02T14:30:00.000Z'};
 const row={id:'101',approval:'Approved',outcome:'Pending / other',followups:1,_schedule_ist:'2026-12-03T21:30:00',_scheduled_actions_json:JSON.stringify([{data:{...t,task_id:'due'}},{data:{...t,task_id:'old',schedule_key:'old'}},{data:{...t,task_id:'future',due_at_utc:'2026-12-03T15:00:00.000Z'}}])};
 const x=storyFollowupIndicator(row,actor,now);assert.equal(x.followup_state,'Overdue');assert.equal(x.due_today,1);assert.equal(x.overdue,1);assert.equal(x.next_followup,t.due_at_utc);assert.equal('_scheduled_actions_json' in x,false);assert.equal('_schedule_ist' in x,false);
 assert.equal(storyFollowupIndicator(row,'other',now).next_followup,null);
 assert.equal(storyFollowupIndicator({...row,_schedule_ist:null},actor,now).followup_unknown,1);
});


test('ATL delegation forwards only verified server actor and requires CHUCK scope before any detail read',async()=>{
 const actor='UATL0000001',id='1171',calls=[];
 const db={prepare(){throw Error('No unverified detail or owner query permitted')}};
 const env={LYNX_PM_WORKSPACE_ENABLED:'true',LYNX_PM_WORKSPACE_WRITES_ENABLED:'true',LYNX_ADMIN_BRIDGE_TOKEN:'test',CHUCK_OTP_DELIVERY:{async fetch(req){calls.push({path:new URL(req.url).pathname,body:await req.json()});return Response.json({ok:false,error:'Outside verified cluster'},{status:404})}}};
 const result=await readStorySdrMeeting(db,env,actor,id,true,true);
 assert.equal(result.status,404);assert.deepEqual(calls[0].body,{id,actor});
 const input={id,requestId:'12345678-1234-4123-8123-123456789abc',expectedVersion:1,expectedUpdatedAt:'2026-12-02T00:00:00Z',pendingTaskId:'pending',status:'NO_ANSWER',notes:'DNP',callbackChoice:'',callbackDate:'',callbackTime:''};
 assert.equal((await submitStorySdrFollowup(db,env,actor,{...input,actor:'forged'},true)).status,400);
 assert.equal((await submitStorySdrFollowup(db,env,actor,input,true)).status,404);
 assert.deepEqual(calls[1].body,{...input,actor});
 assert.equal((await readStorySdrMeeting(db,env,actor,id,false,true)).status,403);
 assert.equal((await submitStorySdrFollowup(db,{},actor,input,true)).status,403);
 assert.equal((await readStorySdrMeeting(db,{...env,CHUCK_OTP_DELIVERY:{async fetch(){return Response.json({ok:true,followup:{}})}}},actor,id,true,true)).status,403);
 assert.equal(calls.length,2);
})
