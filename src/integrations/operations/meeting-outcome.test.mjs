import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {meetingOutcomeSql,attemptOutcomeSql,clientNoShowSql,rebookingNeededSql} from './meeting-outcome-sql.ts'
import {cohort,health,meetingOutcomeLabel} from '../../features/prototype/story-pm-model.ts'
import {meetingMetrics} from '../../features/prototype/story-simple-model.ts'
import {performanceTotals} from '../../features/prototype/call-allocation-model.ts'
import {listPmMeetings} from '../lynx-otp/pm-workspace.ts'

function db(){
 const sql=new DatabaseSync(':memory:')
 sql.exec("CREATE TABLE qbo_records(id INTEGER PRIMARY KEY,refresh_run_id TEXT,actual_date TEXT,meeting_time TEXT,time_zone TEXT,verdict TEXT,canonical_status TEXT,is_cancelled INTEGER DEFAULT 0,is_rescheduled INTEGER DEFAULT 0);"+
  "CREATE TABLE qbo_activity(response_id INTEGER PRIMARY KEY,pm_prospect_showed INTEGER,pm_client_showed INTEGER,pm_attempt_key TEXT,pm_outcome_history TEXT DEFAULT '[]')")
 const add=(id,{p=null,c=null,key='original',history=[],verdict=null,status='Approved',cancelled=0,rescheduled=0,run='CHUCK_SLACK'}={})=>{
  sql.prepare('INSERT INTO qbo_records VALUES(?,?,?,?,?,?,?,?,?)').run(id,run,'2026-12-21','2:00 PM','America/New_York',verdict,status,cancelled,rescheduled)
  sql.prepare('INSERT INTO qbo_activity VALUES(?,?,?,?,?)').run(id,p,c,p===null?null:key,JSON.stringify(history))
 }
 const read=id=>({...sql.prepare("SELECT "+meetingOutcomeSql+" credited,"+attemptOutcomeSql+" attempt,"+clientNoShowSql+" client_no_show,"+rebookingNeededSql+" rebooking FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id WHERE q.id=?").get(id)})
 return {add,read}
}
const h=(key,date,p,c)=>({event_id:key+date,attempt_key:key,date,prospect_showed:p,client_showed:c})

test('all four attendance combinations: Show = prospect attended; client absence flagged separately',()=>{
 const d=db()
 d.add(1,{p:1,c:1,verdict:'Show'});d.add(2,{p:1,c:0,verdict:'Show'});d.add(3,{p:0,c:1,verdict:'No Show'});d.add(4,{p:0,c:0,verdict:'No Show'})
 assert.deepEqual(d.read(1),{credited:'Show',attempt:'Show',client_no_show:0,rebooking:0})
 assert.deepEqual(d.read(2),{credited:'Show',attempt:'Show',client_no_show:1,rebooking:1})
 assert.deepEqual(d.read(3),{credited:'No Show',attempt:'No Show',client_no_show:0,rebooking:0})
 assert.deepEqual(d.read(4),{credited:'No Show',attempt:'No Show',client_no_show:0,rebooking:0})
})

test('stored No Show from the old rule reads as Show when the PM recorded prospect present',()=>{
 const d=db();d.add(261209020,{p:1,c:0,verdict:'No Show',rescheduled:1})
 assert.equal(d.read(261209020).credited,'Show');assert.equal(d.read(261209020).client_no_show,1)
})

test('a rebooked client no-show counts its Show once per Response ID, never twice',()=>{
 const d=db()
 // Rebooked, new attempt not yet held: the SDR keeps the earned Show; the register shows Rescheduled.
 d.add(10,{status:'Rescheduled',rescheduled:1,history:[h('original','2026-12-21T17:00:00Z',1,0)]})
 assert.deepEqual(d.read(10),{credited:'Show',attempt:'Rescheduled',client_no_show:1,rebooking:0})
 // New attempt held with both present: still one meeting, one Show.
 d.add(11,{p:1,c:1,key:'rs-1',verdict:'Show',history:[h('original','2026-12-21T17:00:00Z',1,0)]})
 assert.deepEqual(d.read(11),{credited:'Show',attempt:'Show',client_no_show:1,rebooking:0})
 // New attempt the prospect missed: the earlier attended attempt keeps the single Show.
 d.add(12,{p:0,c:1,key:'rs-1',verdict:'No Show',history:[h('original','2026-12-21T17:00:00Z',1,0)]})
 assert.deepEqual(d.read(12),{credited:'Show',attempt:'No Show',client_no_show:1,rebooking:0})
 // A corrected entry on an earlier attempt: only that attempt's final entry counts.
 d.add(13,{p:0,c:1,key:'rs-1',verdict:'No Show',history:[h('original','2026-12-21T17:00:00Z',1,0),h('original','2026-12-21T18:00:00Z',0,0)]})
 assert.equal(d.read(13).credited,'No Show');assert.equal(d.read(13).client_no_show,0)
 // Superseded entries of the current attempt never count.
 d.add(14,{p:0,c:0,key:'rs-1',verdict:'No Show',history:[h('rs-1','2026-12-21T17:00:00Z',1,0)]})
 assert.equal(d.read(14).credited,'No Show')
 // Cancelled and Declined stay terminal.
 d.add(15,{cancelled:1,history:[h('original','2026-12-21T17:00:00Z',1,0)]})
 assert.equal(d.read(15).credited,'Cancelled');assert.equal(d.read(15).rebooking,0)
 const rows=[10,11,12].map(id=>({approval:'Approved',outcome:d.read(id).credited}))
 assert.equal(rows.filter(r=>r.outcome==='Show').length,3)
})

test('show-rate denominators: a client no-show is a Show for SDR/ATL/TL and its own client count',()=>{
 const outcomes=[{client_id:1,outcome:'Show',n:3,client_no_shows:1,rebookings_needed:1},{client_id:1,outcome:'No Show',n:1,client_no_shows:0,rebookings_needed:0},{client_id:1,outcome:'Cancelled',n:1,client_no_shows:0,rebookings_needed:0}]
 const c=cohort([],[],outcomes)
 assert.equal(c.shows,3);assert.equal(c.noShows,1);assert.equal(c.showRate,75)
 assert.equal(c.clientNoShows,1);assert.equal(c.rebookingsNeeded,1)
 const reasons=health({current:c,prior:cohort([],[],[]),pace:null,priorPace:null,weekdays:0,priorDays:0,target:null,targetActual:null,projection:null,blocked:0,overdue:0}).reasons
 assert.ok(reasons.includes('1 client no-show (1 rebooking needed)'),reasons.join('|'))
 const m=meetingMetrics([{approval:'Approved',outcome:'Show'},{approval:'Approved',outcome:'Show'},{approval:'Approved',outcome:'No Show'}],'2026-12-22',false)
 assert.equal(m.shows,2);assert.equal(m.noShows,1)
 assert.equal(performanceTotals([{sdrId:1,clientId:2,booked:0,approved:0,nda:0,rfq:0,shows:6,noShows:3,calls:null}]).showRate,67)
})

test('meeting register labels the client no-show and asks for rebooking',()=>{
 assert.equal(meetingOutcomeLabel({outcome:'Show',client_no_show:1,rebooking_needed:1}),'Show (client absent): rebooking needed')
 assert.equal(meetingOutcomeLabel({outcome:'Show',client_no_show:1,rebooking_needed:0}),'Show (client absent)')
 assert.equal(meetingOutcomeLabel({outcome:'Rescheduled',client_no_show:1,rebooking_needed:0}),'Rescheduled')
 assert.equal(meetingOutcomeLabel({outcome:'Show',client_no_show:0,rebooking_needed:0}),'Show')
})

test('AM meeting page: Client No Show status, rebooking allowed, separate filter',async()=>{
 const row={id:'261209020',account:'Phillips Precision',company_name:'Kochek',prospect_name:'Marcio',prospect_email:'m@kochek.test',phone_number:null,sdr_email:'sunil.g@x.test',
  client_invited:'Yes',invite_accepted:null,atl:'Karan P',atl_name:'Karan P',actual_date:'2026-12-21',meeting_datetime_ct:'2026-12-21T13:00:00',meeting_datetime_ist:'2026-12-22T00:30:00',
  meeting_time:'2:00 PM',time_zone:'America/New_York',verdict:'Show',canonical_status:'Show',is_approved:1,is_show:1,is_no_show:0,is_cancelled:0,is_rescheduled:1,
  updated_at:'2026-12-21T18:42:11.039Z',refresh_run_id:'CHUCK_SLACK',workflow_source_channel_id:'D0BQ47YPMCK',workflow_submission_id:'s',approval_status:'APPROVED',activity_version:40,
  sdr_followup_count:1,sdr_followup_1:null,sdr_followup_2:null,sdr_followup_3:null,sdr_followup_4:null,sdr_followup_5:null,reschedule_count:1,sdr_reschedule_1:null,sdr_reschedule_2:null,sdr_reschedule_3:null,
  pm_prospect_showed:1,pm_client_showed:0,pm_rating:1,pm_notes:'Client no show',pm_update_date_utc:'2026-12-21T18:42:11.039Z',pm_attempt_key:'rs-schedule:x',pm_actor_member_id:'U1',pm_latest_event_id:'e',
  pm_outcome_history:'[]',journey_events_json:'[]',scheduled_actions_json:'[]',workflow_last_reschedule_json:null,workflow_qfr_source_schedule_json:null}
 const calls=[]
 const d1={prepare(sql){return {sql,args:[],bind(...a){this.args=a;return this},async first(){calls.push(this);return sql.includes('COUNT(*)')?{total:1}:row},async all(){calls.push(this);return {results:sql.startsWith('SELECT member_id')?[]:[row]}}}}}
 const r=await listPmMeetings(d1,{from:'2026-12-21',to:'2026-12-21',pageSize:50,status:'client_no_show'},{LYNX_PM_TEST_CHANNEL_ID:'C0CGFMA9E4E'})
 assert.equal(r.status,200,JSON.stringify(r.body))
 const m=r.body.rows[0]
 assert.equal(m.status,'Client No Show');assert.equal(m.rebookingNeeded,true);assert.equal(m.rescheduleAllowed,true);assert.equal(m.pmUpdateRequired,false)
 const where=calls.find(x=>x.sql.startsWith('SELECT COUNT(*)')).sql
 assert.match(where,/a\.pm_prospect_showed=1 AND a\.pm_client_showed=0/)
 await listPmMeetings(d1,{from:'2026-12-21',to:'2026-12-21',pageSize:50,status:'no_show'},{})
 const noShow=calls.filter(x=>x.sql.startsWith('SELECT COUNT(*)')).at(-1).sql
 assert.doesNotMatch(noShow,/a\.pm_client_showed=0\)\) OR/)
 assert.match(noShow,/AND a\.pm_prospect_showed=0\)/)
})
