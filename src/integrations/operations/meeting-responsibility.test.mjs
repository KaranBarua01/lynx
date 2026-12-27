import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {meetingResponsibility,lastAssignment,registerResponsibilitySql,projectRegisterResponsibility} from './meeting-responsibility.ts'
import {projectUniversalMeetingRegister} from './pm-meeting-register.ts'
import {getPmMeeting} from '../lynx-otp/pm-workspace.ts'

const BARUCH='U0BFWF3T0H5',SERGIO='U0C3ZASSW81',BENSON='U0BH0RG8DHU',GONE='U0GONE00001'
const event=(event_type,happened_at_utc,extra={})=>({origin:'CHUCK_RUNTIME',data:{event_type,happened_at_utc,...extra}})
const assigned=(id,at='2026-12-28T21:05:00Z',extra={})=>event('PM_ASSIGNED',at,{event_id:'pm-assign:x',actor_member_id:BARUCH,old:{assigned_pm_member_id:null},new:{assigned_pm_member_id:id},...extra})
const receipt=(status,at='2026-12-28T21:00:00Z',extra={})=>JSON.stringify({ATL_CARD:{status:'SENT'},OUTCOME_REMINDER_0123456789abcdef0123456789abcdef:{status,at,first_attempt_at:at,...(status==='SENT'?{state:'ACTIVE',sent_at:at}:{}),channel_id:'C0PRIVATE00',...extra}})
const base={assignedId:'',assignedName:'',assignedEligible:false,clientAm:'',fallbackAm:'Baruch Beltran',pending:true,delivery:null,journey:'[]'}
const of=x=>meetingResponsibility({...base,...x})

test('responsibility order: the meeting’s own AM, then the client’s PM, then Baruch awaiting assignment',()=>{
 const own=of({assignedId:SERGIO,assignedName:'Sergio',assignedEligible:true,clientAm:'Pedro'})
 assert.deepEqual([own.responsibleAm,own.source,own.awaitingAssignment],['Sergio','Meeting override',false])
 const client=of({clientAm:'Pedro'})
 assert.deepEqual([client.responsibleAm,client.source,client.awaitingAssignment],['Pedro','Client AM',false])
 const none=of({})
 assert.deepEqual([none.responsibleAm,none.source,none.awaitingAssignment],['Baruch Beltran','Awaiting assignment',true])
 // An AM who left does not silently hand a meeting to the client PM: it needs a decision, as in CHUCK.
 assert.equal(of({assignedId:GONE,assignedName:'Former AM',clientAm:'Pedro'}).source,'Awaiting assignment')
 const finished=of({assignedId:GONE,assignedName:'Former AM',pending:false})
 assert.deepEqual([finished.responsibleAm,finished.awaitingAssignment],['Former AM',false])
 assert.equal(of({pending:false}).source,'Not assigned')
})
test('reminder status follows CHUCK’s receipt for the current attempt only',()=>{
 for(const [status,label,failed] of [['SENT','Sent',false],['SKIPPED','In the daily list',false],['CLAIMED','Sending',false],['RETRY_PENDING','Retrying',true],['RECONCILE','Retrying',true],['NEEDS_REVIEW','Failed',true]]){
  const r=of({delivery:receipt(status)});assert.deepEqual([r.reminder,r.reminderFailed],[label,failed],status)
 }
 assert.equal(of({delivery:receipt('SENT')}).lastNotifiedAt,'2026-12-28T21:00:00Z')
 assert.equal(of({}).reminder,'Not sent');assert.equal(of({pending:false}).reminder,'Not required')
 assert.equal(of({delivery:receipt('SENT',undefined,{state:'UPDATED'}),pending:false}).reminder,'Sent')
 assert.equal(of({delivery:receipt('NEEDS_REVIEW'),pending:false}).reminderFailed,false,'a finished meeting is not a delivery problem')
 // A reschedule starts a new attempt that has not been reminded yet.
 const moved=JSON.stringify([event('RESCHEDULED','2026-12-28T22:00:00Z')])
 assert.deepEqual([of({delivery:receipt('SENT'),journey:moved}).reminder,of({delivery:receipt('SENT'),journey:moved}).lastNotifiedAt],['Not sent',''])
 assert.equal(of({delivery:receipt('SENT','2026-12-30T21:00:00Z'),journey:moved}).reminder,'Sent')
 for(const bad of ['not json','[]','null',null,'{"OUTCOME_REMINDER_x":5}'])assert.equal(of({delivery:bad}).reminder,'Not sent')
})
test('assigned by comes from the audited event of the current AM',()=>{
 const journey=JSON.stringify([assigned(SERGIO,'2026-12-27T10:00:00Z'),assigned(BENSON,'2026-12-28T10:00:00Z'),assigned(SERGIO,undefined,{source:'SLACK_NOTIFY_AM'})])
 assert.deepEqual(lastAssignment(journey,SERGIO),{actorId:BARUCH,at:'2026-12-28T21:05:00Z',via:'Slack'})
 assert.equal(lastAssignment(journey,BENSON).via,'LYNX');assert.equal(lastAssignment(journey,GONE),null);assert.equal(lastAssignment(journey,''),null)
})
function database(){
 const db=new DatabaseSync(':memory:')
 db.exec(`CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY,slack_member_id TEXT,display_name TEXT,operational_active INTEGER,operational_team TEXT,primary_role_code TEXT);
  CREATE TABLE client_team_assignments(client_id INTEGER PRIMARY KEY,apm_id INTEGER,pm_id INTEGER,current_assignment TEXT NOT NULL DEFAULT '{}');
  CREATE TABLE qbo_records(id INTEGER PRIMARY KEY,client_id INTEGER,workflow_delivery_json TEXT);
  CREATE TABLE qbo_activity(response_id INTEGER PRIMARY KEY,assigned_pm_member_id TEXT,journey_events_json TEXT DEFAULT '[]');
  INSERT INTO user_registry VALUES(1,'${BARUCH}','Baruch Beltran',1,'APM','PM'),(2,'${SERGIO}','Sergio Lopez Valero',1,'APM','PM'),(3,'${BENSON}','Benson',1,'APM','APM'),(4,'${GONE}','Former AM',0,'APM','PM');
  INSERT INTO client_team_assignments VALUES(10,3,NULL,'{}'),(11,3,2,'{}'),(12,NULL,2,'{"PM":{"evidence_status":"CONFLICT_REVIEW"}}'),(13,NULL,4,'{}');
  INSERT INTO qbo_records(id,client_id) VALUES(1,10),(2,11),(3,12),(4,13),(5,11),(6,NULL);INSERT INTO qbo_activity(response_id) VALUES(1),(2),(3),(4),(5),(6);
  UPDATE qbo_activity SET assigned_pm_member_id='${GONE}' WHERE response_id=5;`)
 return db
}
test('register SQL: old APM allocations, conflicts and inactive PMs all fall to Baruch (Karan, 27 Dec 2026)',()=>{
 const db=database()
 db.prepare('UPDATE qbo_records SET workflow_delivery_json=? WHERE id=2').run(receipt('NEEDS_REVIEW'))
 db.prepare('UPDATE qbo_records SET workflow_delivery_json=? WHERE id=1').run('{"ATL_CARD":{"status":"SENT"}}')
 const rows=db.prepare('SELECT q.id,'+registerResponsibilitySql+' FROM qbo_records q JOIN qbo_activity a ON a.response_id=q.id LEFT JOIN user_registry p ON p.slack_member_id=a.assigned_pm_member_id ORDER BY q.id').all()
 assert.equal(rows[0]._delivery,null,'other delivery receipts are not loaded')
 const shown=rows.map(r=>projectRegisterResponsibility(r,'[]',true))
 assert.deepEqual(shown.map(r=>[r.responsible_am,r.responsibility_source]),[['Baruch Beltran','Awaiting assignment'],['Sergio Lopez Valero','Client AM'],
  ['Baruch Beltran','Awaiting assignment'],['Baruch Beltran','Awaiting assignment'],['Baruch Beltran','Awaiting assignment'],['Baruch Beltran','Awaiting assignment']])
 assert.deepEqual([shown[1].outcome_reminder,shown[1].reminder_failed],['Failed',1])
})
test('the register exposes the result and none of the raw receipt',()=>{
 const row=projectUniversalMeetingRegister({response_id:1,approval:'Approved',outcome:'Pending / other',_journey:'[]',_am_id:SERGIO,_am_name:'Sergio',_am_ok:1,_client_am:null,_fallback_am:'Baruch',_delivery:receipt('SENT')})
 assert.deepEqual([row.responsible_am,row.responsibility_source,row.outcome_reminder,row.last_reminder_at,row.awaiting_am],['Sergio','Meeting override','Sent','2026-12-28T21:00:00Z',0])
 assert.ok(!/C0PRIVATE00|_delivery|_am_|_client_am|_fallback_am|U0C3Z/.test(JSON.stringify(row)))
})
test('the meeting drawer gets responsibility, who assigned it and the reminder, by name only',async()=>{
 const sql=database()
 sql.exec(`UPDATE qbo_activity SET assigned_pm_member_id='${SERGIO}' WHERE response_id=1`)
 const row={id:'1',client_id:10,account:'Acro',company_name:'Faith',refresh_run_id:'QFR',is_approved:1,approval_status:'APPROVED',actual_date:'2026-12-28',meeting_time:'2:00 PM',time_zone:'America/Chicago',meeting_datetime_ct:'2026-12-28T14:00:00',
  assigned_pm_member_id:SERGIO,journey_events_json:JSON.stringify([assigned(SERGIO,undefined,{source:'SLACK_NOTIFY_AM'})]),workflow_delivery_json:receipt('SENT'),updated_at:'x',activity_version:2}
 const db={prepare:q=>({args:[],bind(...a){this.args=a;return this},async first(){return row},
  async all(){if(q.startsWith('SELECT member_id,name FROM org_people'))return {results:[{member_id:BARUCH,name:'Baruch Beltran'}]}
   return {results:sql.prepare(q).all(...this.args)}}})}
 const m=(await getPmMeeting(db,'1')).body.meeting
 assert.deepEqual(m.responsibility,{reminder:'Sent',reminderFailed:false,lastNotifiedAt:'2026-12-28T21:00:00Z',responsibleAm:'Sergio Lopez Valero',source:'Meeting override',awaitingAssignment:false,
  assignedBy:'Baruch Beltran',assignedAt:'2026-12-28T21:05:00Z',assignedVia:'Slack'})
 row.assigned_pm_member_id=null
 const open=(await getPmMeeting(db,'1')).body.meeting
 assert.deepEqual([open.responsibility.responsibleAm,open.responsibility.awaitingAssignment,open.responsibility.assignedBy],['Baruch Beltran',true,''])
 sql.exec('DROP TABLE client_team_assignments')
 const degraded=await getPmMeeting(db,'1');assert.equal(degraded.status,200);assert.equal(degraded.body.meeting.responsibility,null,'the meeting still opens')
})
test('the fallback person and the pages stay wired to these fields',()=>{
 const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8')
 const register=read('features/prototype/story-meeting-register.tsx'),story=read('features/prototype/story-pm.tsx'),page=read('features/pm-workspace/page.tsx')
 for(const key of ['responsible_am','responsibility_source','outcome_reminder','last_reminder_at']){assert.ok(register.includes('"key":"'+key+'"'),key);assert.ok(register.includes(key+':m.'+key),key)}
 for(const key of ['awaiting_am','meeting_am','reminder_failed','pending'])assert.ok(story.includes("['"+key+"',"),key)
 assert.match(page,/aria-label="Outcome responsibility"/)
})
