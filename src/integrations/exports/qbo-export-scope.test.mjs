import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {QBO_EXPORT_QUERY,QBO_EXPORT_FIRST_PAGE_QUERY,QBO_EXPORT_ADMIN_QUERY,QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY,QBO_EXPORT_ATL_QUERY,QBO_EXPORT_ATL_FIRST_PAGE_QUERY} from './qbo-export-query.ts'

function fixture(){
 const db=new DatabaseSync(':memory:')
 db.exec(`
 CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY,slack_member_id TEXT,display_name TEXT,primary_role_code TEXT,operational_team TEXT,operational_active INTEGER,employee_email TEXT);
 CREATE TABLE org_people(member_id TEXT,active INTEGER,team TEXT,role TEXT);
 CREATE TABLE user_reporting_lines(user_id INTEGER,manager_user_id INTEGER,relation_scope TEXT,evidence_status TEXT,effective_to_utc TEXT,effective_from_utc TEXT);
 CREATE TABLE v_canonical_qbo_evidence_v3(response_id TEXT,sdr_evidence TEXT,historically_recorded_sdr_user_id INTEGER,current_email_candidate_user_id INTEGER);
 CREATE TABLE qbo_admin_archives(record_id TEXT,restored_at TEXT);
 CREATE TABLE qbo_records(id TEXT PRIMARY KEY,qbo TEXT,record_type,account,company_name,prospect_name,job_title,source,achievement_date,booked_date,actual_date,meeting_time,time_zone,meeting_datetime_ct,meeting_datetime_ist,approved,client_invited,invite_accepted,verdict,event,is_show,is_no_show,is_cancelled,is_rescheduled,material,volume,commodity_offered,specific_part,urgency,sdr_rating,tl_rating,updated_at,email,workflow_sdr_member_id,workflow_atl_member_id,workflow_tl_member_id);
 CREATE TABLE qbo_activity(response_id TEXT PRIMARY KEY,approval_status,pm_prospect_showed,pm_client_showed,pm_rating,pm_update_date_utc,stage1_sdr_booking,stage1_atl_approval,stage1_tl_review,stage1_sdr_scheduling,stage1_reporting,sdr_followup_count,reschedule_count,next_sdr_followup_due_at_utc,next_sdr_followup_status,next_scheduled_action_due_at_utc,updated_at_utc);
 `)
 const user=(id,role,active=1)=>{
  db.prepare('INSERT INTO user_registry VALUES(?,?,?,?,?,?,?)').run(id,'member'+id,'Person '+id,role,'SDR',active,'user'+id+'@example.test')
  db.prepare('INSERT INTO org_people VALUES(?,?,?,?)').run('member'+id,active,'SDR',role)
 }
 for(const [id,role] of [[1,'TL'],[2,'ATL'],[3,'SDR'],[4,'TL'],[5,'ATL'],[6,'SDR'],[7,'SDR'],[8,'SDR'],[10,'SDR'],[11,'SDR']])user(id,role)
 user(9,'SDR',0)
 const edge=(id,manager,scope,evidence='CURRENT_SOURCE_ONLY',end=null,start=null)=>
  db.prepare('INSERT INTO user_reporting_lines VALUES(?,?,?,?,?,?)').run(id,manager,scope,evidence,end,start)
 edge(2,1,'ATL_TL')
 edge(5,4,'ATL_TL')
 edge(3,2,'SDR_ATL')
 edge(6,5,'SDR_ATL')
 edge(7,2,'SDR_ATL','VERIFIED_EFFECTIVE_DATE',null,'2026-01-01')
 edge(8,2,'SDR_ATL')
 edge(8,5,'SDR_ATL') // ambiguous manager: deny both TLs
 edge(9,2,'SDR_ATL') // inactive
 edge(10,2,'SDR_ATL','CONFLICT_REVIEW')
 edge(11,2,'SDR_ATL','VERIFIED') // not a recognized live evidence label
 const row=(id,kind,sdr,{legacy=false,historical=false,recordedTl=null,missing=false,recordedSdr=null}={})=>{
  db.prepare('INSERT INTO qbo_records(id,qbo,achievement_date,email,workflow_sdr_member_id,workflow_tl_member_id) VALUES(?,?,?,?,?,?)').run(id,kind,legacy?'2026-06-10':'2026-11-10',sdr===null?null:'user'+sdr+'@example.test',recordedSdr===null?null:'member'+recordedSdr,recordedTl===null?null:'member'+recordedTl)
  db.prepare('INSERT INTO v_canonical_qbo_evidence_v3 VALUES(?,?,?,?)').run(id,missing?'MISSING_SOURCE_EMAIL':historical?'INTAKE_RECORDED_SDR':'CURRENT_EMAIL_CANDIDATE_ONLY',historical?sdr:null,missing||historical?null:sdr)
 }
 row('M-1','Meeting',3)
 db.prepare('INSERT INTO qbo_activity(response_id,approval_status) VALUES(?,?)').run('M-1','APPROVED')
 row('N-1','NDA',3,{legacy:true})
 db.prepare('UPDATE qbo_records SET booked_date=achievement_date,achievement_date=NULL WHERE id=?').run('N-1')
 row('R-1','RFQ',7)
 row('H-1','Meeting',7,{historical:true,recordedSdr:7,recordedTl:1})
 row('L-1','NDA',null,{legacy:true,missing:true,recordedTl:1})
 row('OTHER','RFQ',6)
 row('ARCHIVED','Meeting',3)
 db.prepare('INSERT INTO qbo_admin_archives VALUES(?,NULL)').run('ARCHIVED')
 row('CONFLICT','Meeting',8)
 row('INACTIVE','Meeting',9)
 row('UNVERIFIED','NDA',10)
 row('OLD-ENUM','NDA',11)
 row('UNOWNED','NDA',null,{legacy:true,missing:true})
 row('WRONG-TL','RFQ',3,{recordedTl:4})
 row('DUP','Meeting',3)
 db.prepare('INSERT INTO v_canonical_qbo_evidence_v3 VALUES(?,?,?,?)').run('DUP','CURRENT_EMAIL_CANDIDATE_ONLY',null,3)
 return db
}
const scoped=(db,id,last=null,limit=100)=>db.prepare(QBO_EXPORT_QUERY).all(id,last,last,limit)

test('live evidence labels allow only unique active current SDR teams; legacy and nonmeetings are retained',()=>{
 const db=fixture()
 try{
  const rows=scoped(db,1)
  assert.deepEqual(db.prepare(QBO_EXPORT_FIRST_PAGE_QUERY).all(1,100),rows)
  assert.deepEqual(db.prepare(QBO_EXPORT_FIRST_PAGE_QUERY).all(4,100),scoped(db,4))
  assert.deepEqual(db.prepare(QBO_EXPORT_FIRST_PAGE_QUERY).all(999,100),[])
  assert.deepEqual(rows.map(r=>r.response_id),['H-1','L-1','M-1','N-1','R-1'])
  assert.equal(rows.find(r=>r.response_id==='N-1').activity_present,0)
  assert.equal(rows.find(r=>r.response_id==='L-1').sdr_name,null)
  assert.equal(rows.find(r=>r.response_id==='L-1').recorded_tl_name,'Person 1')
  assert.deepEqual(scoped(db,4).map(r=>r.response_id),['OTHER'])
  for(const id of [2,3,9,999])assert.equal(scoped(db,id).length,0)
  const first=scoped(db,1,null,2),second=scoped(db,1,first.at(-1).response_id,2),third=scoped(db,1,second.at(-1).response_id,2)
  assert.deepEqual([...first,...second,...third].map(r=>r.response_id),rows.map(r=>r.response_id))
  assert.ok(!Object.keys(rows[0]).some(k=>/member_id|user_id/.test(k)))
 }finally{db.close()}
})

test('aggregate live diagnostic uses exact runtime scope and returns no row contents',()=>{
 const db=fixture()
 try{
  // Git on Windows may check out .sql as CRLF; JS template literals normalize to LF.
  // Normalize only newline encoding, not SQL tokens, so scope parity stays exact.
  const query=readFileSync(new URL('../../../scripts/qbo-export-live-check.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n')
  const expected=QBO_EXPORT_QUERY.replace("user_id=? AND primary_role_code='TL'","user_id=outer_tl.user_id AND primary_role_code='TL'").replace(" AND (? IS NULL OR q.id>?)\n","").replace("ORDER BY q.id LIMIT ?","ORDER BY q.id")
  assert.ok(query.includes('FROM ('+expected+') AS export_rows'))
  const totals=db.prepare(query).all()
  assert.deepEqual(totals.map(r=>[r.tl_name,JSON.parse(r.export_counts).total]),[['Person 1',5],['Person 4',1]])
  const a=JSON.parse(totals[0].export_counts)
  assert.deepEqual([a.distinct_qbos,a.meetings,a.ndas,a.rfqs,a.before_july,a.sdr_name_missing,a.recorded_tl_only],[5,2,2,1,2,1,1])
  assert.deepEqual([a.before_july_achievement,a.before_july_booking_fallback,a.before_july_scheduled_fallback,a.date_missing,a.reference_date_missing],[1,1,0,1,0])
 }finally{db.close()}
})

test('runtime diagnostic mirrors original and revised first pages and reports only aggregates',()=>{
 const db=fixture()
 try{
  const sql=readFileSync(new URL('../../../scripts/qbo-export-runtime-check.sql',import.meta.url),'utf8').replace(/\r\n/g,'\n')
  const actor=QBO_EXPORT_QUERY.replace("user_id=? AND primary_role_code='TL'","user_id=outer_tl.user_id AND primary_role_code='TL'")
  assert.ok(sql.includes('FROM ('+actor.replace('(? IS NULL OR q.id>?)','(NULL IS NULL OR q.id>NULL)').replace('LIMIT ?','LIMIT 250')+') AS original_rows'))
  const first=QBO_EXPORT_FIRST_PAGE_QUERY.replace("user_id=? AND primary_role_code='TL'","user_id=outer_tl.user_id AND primary_role_code='TL'").replace('LIMIT ?','LIMIT 250')
  assert.ok(sql.includes('FROM ('+first+') AS revised_rows'))
  assert.ok(sql.includes('FROM ('+first.replace('LIMIT 250','')+') AS all_rows'))
  const rows=db.prepare(sql).all()
  assert.deepEqual(rows.map(r=>[r.tl_name,r.original_first_page,r.revised_first_page,r.authorized_rows]),[['Person 1',5,5,5],['Person 4',1,1,1]])
 }finally{db.close()}
})

test('admin export equals union of all current TL exports without widening or duplicating rows',()=>{
 const db=fixture()
 try{
  const expected=[...scoped(db,1),...scoped(db,4)].sort((a,b)=>a.response_id.localeCompare(b.response_id))
  const all=db.prepare(QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY).all(100)
  assert.deepEqual(all,expected)
  assert.deepEqual(all.map(r=>r.response_id),['H-1','L-1','M-1','N-1','OTHER','R-1'])
  assert.deepEqual(db.prepare(QBO_EXPORT_ADMIN_QUERY).all(null,null,100),all)
  const first=db.prepare(QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY).all(3)
  const next=db.prepare(QBO_EXPORT_ADMIN_QUERY).all(first.at(-1).response_id,first.at(-1).response_id,3)
  assert.deepEqual([...first,...next],all)
  assert.equal(new Set(all.map(r=>r.response_id)).size,all.length)
  // No current TL -> no administrative export rows, not a raw data dump.
  db.exec("UPDATE org_people SET active=0 WHERE role='TL'")
  assert.deepEqual(db.prepare(QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY).all(100),[])
 }finally{db.close()}
})


test('every verified SDR ATL exports all nonarchived QBOs, with no guessed attribution',()=>{
 const db=fixture()
 try{
  const query=(id)=>db.prepare(QBO_EXPORT_ATL_FIRST_PAGE_QUERY).all(id,100)
  const expected=db.prepare("SELECT id FROM qbo_records WHERE qbo IN ('Meeting','NDA','RFQ') AND NOT EXISTS(SELECT 1 FROM qbo_admin_archives ar WHERE ar.record_id=qbo_records.id AND ar.restored_at IS NULL) ORDER BY id").all().map(r=>r.id)
  const rows=query(2)
  assert.deepEqual(rows.map(r=>r.response_id),expected)
  assert.deepEqual(query(5),rows)
  assert.ok(expected.includes('OTHER'));assert.ok(expected.includes('UNOWNED'));assert.ok(expected.includes('N-1'));assert.ok(!expected.includes('ARCHIVED'))
  for(const id of [1,3,4,9,999])assert.deepEqual(query(id),[])
  for(const id of ['DUP','UNOWNED','WRONG-TL','INACTIVE']){
   const row=rows.find(r=>r.response_id===id)
   assert.equal(row.sdr_name,null,id);assert.equal(row.attribution_basis,'UNRESOLVED_OR_CONFLICTING',id)
  }
  assert.equal(rows.find(r=>r.response_id==='CONFLICT').current_atl_name,null)
  assert.equal(rows.find(r=>r.response_id==='H-1').sdr_name,'Person 7')
  assert.equal(rows.find(r=>r.response_id==='M-1').sdr_name,'Person 3')
  assert.deepEqual(Object.keys(rows[0]),Object.keys(scoped(db,1)[0]))
  const first=db.prepare(QBO_EXPORT_ATL_FIRST_PAGE_QUERY).all(2,2)
  const next=db.prepare(QBO_EXPORT_ATL_QUERY).all(2,first.at(-1).response_id,first.at(-1).response_id,100)
  assert.deepEqual([...first,...next],rows)
  db.exec("DELETE FROM v_canonical_qbo_evidence_v3 WHERE response_id='M-1'")
  assert.deepEqual(query(2).map(r=>r.response_id),expected)
  assert.equal(query(2).find(r=>r.response_id==='M-1').sdr_name,null)
  db.exec("UPDATE org_people SET active=0 WHERE member_id='member2'")
  assert.deepEqual(query(2),[])
  assert.deepEqual(query(5).map(r=>r.response_id),expected)
 }finally{db.close()}
})

test('a former SDR keeps past QBOs in their TL export with that date\'s ATL; work after the exit is out',async()=>{
 const {readScopedQboRows}=await import('./qbo-export.ts')
 const db=fixture()
 try{
  db.exec(`CREATE TABLE user_role_assignments(user_id INTEGER,operational_team TEXT,role_code TEXT,effective_from_utc TEXT,effective_to_utc TEXT);
   INSERT INTO user_role_assignments SELECT user_id,operational_team,primary_role_code,NULL,NULL FROM user_registry WHERE operational_active=1;
   INSERT INTO user_role_assignments VALUES(9,'SDR','SDR',NULL,'2026-11-12T12:00:00.000Z');
   UPDATE user_reporting_lines SET effective_to_utc='2026-11-12T12:00:00.000Z' WHERE user_id=9`)
  const add=(id,day)=>{
   db.prepare("INSERT INTO qbo_records(id,qbo,achievement_date,email,workflow_sdr_member_id) VALUES(?,'NDA',?,'user9@example.test','member9')").run(id,day)
   db.prepare("INSERT INTO v_canonical_qbo_evidence_v3 VALUES(?,'INTAKE_RECORDED_SDR',9,NULL)").run(id)
  }
  add('PAST','2026-11-10');add('AFTER','2026-11-13')
  // Email-only record of the former SDR: the evidence view leaves it unresolved once inactive.
  db.prepare("INSERT INTO qbo_records(id,qbo,achievement_date,email) VALUES('EMAIL-ONLY','RFQ','2026-11-09','user9@example.test')").run()
  db.prepare("INSERT INTO v_canonical_qbo_evidence_v3 VALUES('EMAIL-ONLY','UNRESOLVED_CURRENT_EMAIL',NULL,NULL)").run()
  const d1={prepare(sql){return {bind(...a){return {async all(){return {success:true,results:db.prepare(sql).all(...a)}}}}}}}
  const tl=await readScopedQboRows(d1,1,'2026-12-21')
  const past=tl.find(r=>r.response_id==='PAST')
  assert.ok(past,'past QBO kept for the TL');assert.ok(!tl.some(r=>r.response_id==='AFTER'))
  assert.equal(past.sdr_name,'Person 9');assert.equal(past.current_atl_name,'Person 2');assert.equal(past.current_tl_name,'Person 1')
  const emailOnly=tl.find(r=>r.response_id==='EMAIL-ONLY')
  assert.equal(emailOnly?.sdr_name,'Person 9');assert.equal(emailOnly.attribution_basis,'Former SDR email (team of record date)')
  assert.ok(!(await readScopedQboRows(d1,4,'2026-12-21')).some(r=>r.response_id==='PAST'),'never in another TL export')
  const atl=await readScopedQboRows(d1,2,'2026-12-21','atl')
  assert.equal(atl.find(r=>r.response_id==='PAST').current_atl_name,'Person 2')
  assert.equal(atl.find(r=>r.response_id==='AFTER').current_atl_name,'Unresolved')
  // Active people keep exactly their current rows.
  const before=scoped(db,1).map(r=>r.response_id)
  assert.deepEqual(tl.map(r=>r.response_id).filter(id=>id!=='PAST'&&id!=='EMAIL-ONLY'),before)
 }finally{db.close()}
})
