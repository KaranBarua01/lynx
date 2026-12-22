import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {rescheduleEligible,submitPmAction} from '../lynx-otp/pm-workspace.ts'
import {attemptOutcomeSql,needsReschedulingSql} from './meeting-outcome-sql.ts'

const chuck=(o={})=>({refresh_run_id:'CHUCK_SLACK',actual_date:'2026-12-21',meeting_time:'2:00 PM',time_zone:'America/New_York',is_show:0,verdict:null,pm_prospect_showed:null,pm_client_showed:null,pm_attempt_key:null,...o})

test('reschedule eligibility: Show (needs rescheduling) and non-Shows yes; a real Show no',()=>{
 assert.equal(rescheduleEligible(chuck({is_show:1,verdict:'Show',pm_prospect_showed:1,pm_client_showed:0,pm_attempt_key:'rs-1'})),true)
 assert.equal(rescheduleEligible(chuck({is_show:1,verdict:'Show',pm_prospect_showed:1,pm_client_showed:1,pm_attempt_key:'rs-1'})),false)
 assert.equal(rescheduleEligible(chuck({is_show:0,verdict:'No Show',pm_prospect_showed:0,pm_client_showed:1})),true)
 assert.equal(rescheduleEligible(chuck({is_show:0,verdict:'No Show',pm_prospect_showed:0,pm_client_showed:0})),true)
 assert.equal(rescheduleEligible(chuck()),true)
 assert.equal(rescheduleEligible(chuck({is_show:1,verdict:'Show'})),false)
 // QFR: attendance counts only for the current schedule attempt.
 const qfr={refresh_run_id:'SCHEDULE_1',actual_date:'2026-11-19',meeting_time:'1:00 PM',time_zone:'America/New_York',is_show:1,verdict:'Show',pm_prospect_showed:1,pm_client_showed:0}
 assert.equal(rescheduleEligible({...qfr,pm_attempt_key:'qfr|2026-11-19|1:00 PM|America/New_York'}),true)
 assert.equal(rescheduleEligible({...qfr,pm_attempt_key:'qfr|2026-11-12|1:00 PM|America/New_York'}),false)
})

test('the PM reschedule write is refused on the server for a real Show and never reaches CHUCK',async()=>{
 const row=chuck({id:'261209020',is_approved:1,approval_status:'APPROVED',workflow_source_channel_id:'D0BQ47YPMCK',workflow_submission_id:'s',activity_version:40,updated_at:'2026-12-21T19:14:37.609Z',is_show:1,verdict:'Show',pm_prospect_showed:1,pm_client_showed:1,pm_attempt_key:'rs-1'})
 let called=0
 const db={prepare(){return {bind(){return this},async first(){return row},async all(){return {results:[row]}}}}}
 const env={LYNX_PM_TEST_CHANNEL_ID:'C0CGFMA9E4E',LYNX_ADMIN_BRIDGE_TOKEN:'t'.repeat(48),CHUCK_OTP_DELIVERY:{async fetch(){called++;return Response.json({ok:true})}}}
 const input={id:'261209020',expectedVersion:40,expectedUpdatedAt:'2026-12-21T19:14:37.609Z',requestId:'12345678-1234-4123-8123-123456789abc',newDate:'2026-12-28',newClock:'11:00',newAmpm:'AM',newZone:'America/New_York',prospectName:'Marcio',prospectEmail:'m@kochek.test'}
 const r=await submitPmAction(db,input,'U0CJZUQH7AN','reschedule',env)
 assert.equal(r.status,403);assert.equal(called,0)
 row.pm_client_showed=0
 const ok=await submitPmAction(db,input,'U0CJZUQH7AN','reschedule',env)
 assert.equal(ok.status,200,JSON.stringify(ok.body));assert.equal(called,1)
})

test('SDR register reschedulable: needs-rescheduling Show yes, real Show no, rebooked attempt yes',()=>{
 const sql=new DatabaseSync(':memory:')
 sql.exec("CREATE TABLE qbo_records(id INTEGER PRIMARY KEY,refresh_run_id TEXT,actual_date TEXT,meeting_time TEXT,time_zone TEXT,verdict TEXT,canonical_status TEXT,is_cancelled INTEGER DEFAULT 0,is_rescheduled INTEGER DEFAULT 0);CREATE TABLE qbo_activity(response_id INTEGER PRIMARY KEY,pm_prospect_showed INTEGER,pm_client_showed INTEGER,pm_attempt_key TEXT,pm_outcome_history TEXT DEFAULT '[]')")
 const add=(id,p,c,verdict,status='Approved',rescheduled=0)=>{sql.prepare("INSERT INTO qbo_records VALUES(?,'CHUCK_SLACK','2026-12-21','2:00 PM','America/New_York',?,?,0,?)").run(id,verdict,status,rescheduled);sql.prepare('INSERT INTO qbo_activity VALUES(?,?,?,?,?)').run(id,p,c,p===null?null:'rs-1','[]')}
 add(1,1,0,'Show');add(2,1,1,'Show');add(3,null,null,null,'Rescheduled',1)
 const r=id=>sql.prepare("SELECT CASE WHEN (("+attemptOutcomeSql+")<>'Show' OR ("+needsReschedulingSql+")=1) THEN 1 ELSE 0 END x FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE q.id=?").get(id).x
 assert.deepEqual([1,2,3].map(r),[1,0,1])
})
