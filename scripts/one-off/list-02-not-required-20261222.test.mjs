import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {SELECT_OPEN_SQL,COUNT_RETIRED_SQL,COUNT_EVENTS_SQL,EVENT_TITLE,ROLLBACK_EVENT_TITLE,RUN_ID,buildRetirement,buildRollback} from './list-02-not-required-20261222.mjs'

// Live injcoedb.campaign_records definition, indexes and triggers (read 22 Dec 2026).
const SCHEMA=`
CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY);
CREATE TABLE client_registry(client_id INTEGER PRIMARY KEY);
CREATE TABLE campaign_records (
  record_id TEXT PRIMARY KEY NOT NULL,
  campaign_id TEXT NOT NULL REFERENCES campaign_records(record_id) ON DELETE RESTRICT,
  client_id INTEGER NOT NULL REFERENCES client_registry(client_id) ON DELETE RESTRICT,
  record_type TEXT NOT NULL CHECK(record_type IN ('CAMPAIGN','TASK','NOTE','EVENT','METRIC','MEMBER','DOCUMENT')),
  title TEXT NOT NULL DEFAULT '' CHECK(length(title)<=300),
  owner_user_id INTEGER REFERENCES user_registry(user_id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(length(status) BETWEEN 1 AND 40),
  due_date TEXT CHECK(due_date IS NULL OR (due_date GLOB '[12][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND date(due_date)=due_date)),
  payload_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(payload_json) AND length(payload_json)<=65536),
  record_version INTEGER NOT NULL DEFAULT 0 CHECK(record_version>=0),
  created_by_user_id INTEGER NOT NULL REFERENCES user_registry(user_id) ON DELETE RESTRICT,
  updated_by_user_id INTEGER REFERENCES user_registry(user_id) ON DELETE RESTRICT,
  created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK(record_type!='CAMPAIGN' OR record_id=campaign_id)
);
CREATE TRIGGER campaign_records_client_match BEFORE INSERT ON campaign_records WHEN NEW.record_type!='CAMPAIGN'
BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM campaign_records parent WHERE parent.record_id=NEW.campaign_id AND parent.record_type='CAMPAIGN' AND parent.client_id=NEW.client_id) THEN RAISE(ABORT,'Campaign client mismatch or missing parent') END; END;
CREATE TRIGGER campaign_records_immutable_events BEFORE UPDATE ON campaign_records WHEN OLD.record_type='EVENT'
BEGIN SELECT RAISE(ABORT,'Campaign event history is immutable'); END;
CREATE TRIGGER campaign_records_no_delete BEFORE DELETE ON campaign_records
BEGIN SELECT RAISE(ABORT,'Archive campaigns or tasks; do not delete history'); END;
CREATE TRIGGER campaign_records_protect_identity BEFORE UPDATE ON campaign_records
WHEN OLD.record_id!=NEW.record_id OR OLD.campaign_id!=NEW.campaign_id OR OLD.client_id!=NEW.client_id OR OLD.record_type!=NEW.record_type OR OLD.created_by_user_id!=NEW.created_by_user_id OR OLD.created_at_utc!=NEW.created_at_utc
BEGIN SELECT RAISE(ABORT,'Campaign identity and provenance cannot change'); END;
`
const KARAN=1005
function fixture(){
 const db=new DatabaseSync(':memory:')
 db.exec('PRAGMA foreign_keys=ON;'+SCHEMA)
 db.exec(`INSERT INTO user_registry VALUES (1005),(1020),(1030); INSERT INTO client_registry VALUES (2001),(2002);`)
 const campaign=(id,client,status)=>db.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,status,created_by_user_id) VALUES (?,?,?,'CAMPAIGN','c',?,1020)").run(id,id,client,status)
 const task=(cid,client,code,status,version=0)=>db.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,record_version,created_by_user_id) VALUES (?,?,?,'TASK','t',1030,?,?,?,1020)").run(cid+':TASK:'+code,cid,client,status,JSON.stringify({taskCode:code,responsibility:'ATL',requiresApproval:true}),version)
 campaign('2001-01-12-2026',2001,'LIVE');task('2001-01-12-2026',2001,'LIST-02','PENDING',2);task('2001-01-12-2026',2001,'LIST-01','PENDING')
 campaign('2001-02-12-2026',2001,'CLOSED');task('2001-02-12-2026',2001,'LIST-02','IN_PROGRESS',1)
 campaign('2002-01-12-2026',2002,'LIVE');task('2002-01-12-2026',2002,'LIST-02','COMPLETED',4)
 campaign('2002-02-12-2026',2002,'ARCHIVED');task('2002-02-12-2026',2002,'LIST-02','PENDING')
 return db
}
const run=(db,batch)=>{db.exec('BEGIN');try{for(const s of batch)db.prepare(s.sql).run(...s.params);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}
const task=(db,id)=>{const r=db.prepare('SELECT status,record_version,payload_json,updated_by_user_id FROM campaign_records WHERE record_id=?').get(id);return {...r,payload:JSON.parse(r.payload_json)}}
const AT='2026-12-22T13:00:00.000Z'

test('selects only open LIST-02 on non-archived campaigns',()=>{
 const rows=fixture().prepare(SELECT_OPEN_SQL).all()
 assert.deepEqual(rows.map(r=>r.record_id),['2001-01-12-2026:TASK:LIST-02','2001-02-12-2026:TASK:LIST-02'])
})

test('retires each task with its immutable event in one transaction, then counts match',()=>{
 const db=fixture(),rows=db.prepare(SELECT_OPEN_SQL).all()
 run(db,buildRetirement({rows,actorUserId:KARAN,at:AT}))
 for(const id of ['2001-01-12-2026:TASK:LIST-02','2001-02-12-2026:TASK:LIST-02']){
  const t=task(db,id)
  assert.equal(t.status,'COMPLETED');assert.equal(t.updated_by_user_id,KARAN)
  assert.equal(t.payload.workflowReceipt.completionSource,'NOT_REQUIRED');assert.equal(t.payload.workflowReceipt.runId,RUN_ID)
  assert.equal(t.payload.taskCode,'LIST-02','original payload kept')
 }
 assert.equal(task(db,'2001-01-12-2026:TASK:LIST-02').record_version,3)
 const ev=JSON.parse(db.prepare("SELECT payload_json FROM campaign_records WHERE record_id='2001-02-12-2026:EVENT:LIST02_NOT_REQUIRED:"+RUN_ID+"'").get().payload_json)
 assert.equal(ev.previousStatus,'IN_PROGRESS');assert.equal(ev.decidedBy,'Karan');assert.equal(ev.taskId,'2001-02-12-2026:TASK:LIST-02')
 assert.equal(db.prepare(COUNT_RETIRED_SQL).get(RUN_ID).n,2)
 assert.equal(db.prepare(COUNT_EVENTS_SQL).get(EVENT_TITLE,RUN_ID).n,2)
 assert.equal(db.prepare(SELECT_OPEN_SQL).all().length,0,'none left open')
 assert.equal(task(db,'2001-01-12-2026:TASK:LIST-01').status,'PENDING','other tasks untouched')
 assert.equal(task(db,'2002-02-12-2026:TASK:LIST-02').status,'PENDING','archived campaigns untouched')
 assert.throws(()=>db.prepare("UPDATE campaign_records SET title='x' WHERE record_type='EVENT'").run(),/immutable/)
})

test('refuses anything that is not an open LIST-02, before writing',()=>{
 const db=fixture(),rows=db.prepare(SELECT_OPEN_SQL).all()
 const bad=[{...rows[0],record_id:'2001-01-12-2026:TASK:LIST-01',payload_json:JSON.stringify({taskCode:'LIST-01'})}]
 assert.throws(()=>buildRetirement({rows:bad,actorUserId:KARAN,at:AT}),/Refused/)
 assert.throws(()=>buildRetirement({rows:[{...rows[0],status:'COMPLETED'}],actorUserId:KARAN,at:AT}),/Refused/)
 assert.throws(()=>buildRetirement({rows:[{...rows[0],campaign_status:'ARCHIVED'}],actorUserId:KARAN,at:AT}),/Refused/)
 assert.throws(()=>buildRetirement({rows:[rows[0],rows[0]],actorUserId:KARAN,at:AT}),/duplicate/)
 assert.throws(()=>buildRetirement({rows,actorUserId:0,at:AT}),/actor/)
 // A task that changed after it was read is skipped by the SQL guards: no event, no change.
 db.prepare("UPDATE campaign_records SET record_version=record_version+1 WHERE record_id='2001-01-12-2026:TASK:LIST-02'").run()
 run(db,buildRetirement({rows,actorUserId:KARAN,at:AT}))
 assert.equal(task(db,'2001-01-12-2026:TASK:LIST-02').status,'PENDING')
 assert.equal(db.prepare("SELECT COUNT(*) n FROM campaign_records WHERE record_id='2001-01-12-2026:EVENT:LIST02_NOT_REQUIRED:"+RUN_ID+"'").get().n,0)
 assert.equal(task(db,'2001-02-12-2026:TASK:LIST-02').status,'COMPLETED')
 // Running again on an already completed task writes nothing: no second event, no version change.
 const before=task(db,'2001-02-12-2026:TASK:LIST-02').record_version
 run(db,buildRetirement({rows:[rows[1]],actorUserId:KARAN,at:AT}))
 assert.equal(db.prepare(COUNT_EVENTS_SQL).get(EVENT_TITLE,RUN_ID).n,1)
 assert.equal(task(db,'2001-02-12-2026:TASK:LIST-02').record_version,before)
})

test('rollback restores previous statuses and records a reversal event',()=>{
 const db=fixture(),rows=db.prepare(SELECT_OPEN_SQL).all()
 run(db,buildRetirement({rows,actorUserId:KARAN,at:AT}))
 run(db,buildRollback({actorUserId:KARAN}))
 assert.equal(task(db,'2001-01-12-2026:TASK:LIST-02').status,'PENDING')
 assert.equal(task(db,'2001-02-12-2026:TASK:LIST-02').status,'IN_PROGRESS')
 assert.equal(task(db,'2001-01-12-2026:TASK:LIST-02').payload.workflowReceipt,undefined)
 assert.equal(db.prepare(COUNT_EVENTS_SQL).get(ROLLBACK_EVENT_TITLE,RUN_ID).n,2)
 assert.equal(db.prepare(COUNT_EVENTS_SQL).get(EVENT_TITLE,RUN_ID).n,2,'original events stay')
 assert.equal(task(db,'2002-01-12-2026:TASK:LIST-02').status,'COMPLETED','tasks completed by other means are untouched')
})
