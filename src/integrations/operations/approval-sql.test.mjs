import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {approvalLabelSql,decisionPendingSql} from './approval-sql.ts'
import {qboMetrics} from '../../features/prototype/story-simple-model.ts'
import {measure} from '../../features/prototype/story-model.ts'
import {meetingStatusTone} from '../../features/prototype/story-register-model.ts'

const approved="q.is_approved=1 AND a.approval_status='APPROVED'"

test('Decision Pending is its own approval label and count, separate from Pending, Approved and Rejected',()=>{
 const db=new DatabaseSync(':memory:')
 db.exec("CREATE TABLE qbo_records(id INTEGER PRIMARY KEY,qbo TEXT,approved TEXT,is_approved INTEGER,canonical_status TEXT);"+
  "CREATE TABLE qbo_activity(response_id INTEGER PRIMARY KEY,approval_status TEXT)")
 const add=(id,qbo,approvedFlag,isApproved,status,activity)=>{
  db.prepare('INSERT INTO qbo_records VALUES(?,?,?,?,?)').run(id,qbo,approvedFlag,isApproved,status)
  if(activity)db.prepare('INSERT INTO qbo_activity VALUES(?,?)').run(id,activity)
 }
 add(1,'Meeting','Yes',1,'Approved','APPROVED')
 add(2,'Meeting','No',0,'Rejected','REJECTED')
 add(3,'Meeting',null,0,'Pending','PENDING')
 add(4,'Meeting',null,0,'Decision Pending','PENDING')
 // A later Approve overwrites canonical_status; a stale label must never win over the decision.
 add(5,'Meeting','Yes',1,'Decision Pending','APPROVED')
 add(6,'Meeting',null,0,'Decision Pending',null)
 const labels=db.prepare('SELECT q.id,'+approvalLabelSql(approved)+' approval FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id ORDER BY q.id').all().map(r=>r.approval)
 assert.deepEqual(labels,['Approved','Rejected','Pending / unverified','Decision Pending','Approved','Decision Pending'])
 const count=db.prepare('SELECT sum(CASE WHEN '+decisionPendingSql+' THEN 1 ELSE 0 END) n FROM qbo_records q LEFT JOIN qbo_activity a ON a.response_id=q.id').get().n
 assert.equal(count,2)
 db.close()
})

test('booking metrics split Decision Pending out of Pending',()=>{
 const rows=['Approved','Rejected','Pending / unverified','Decision Pending','Decision Pending'].map((approval,i)=>({type:'Meeting',booked:'2026-12-22',approval,qualifying:0,id:String(i)}))
 const m=qboMetrics(rows,{from:'2026-12-01',to:'2026-12-31'},'2026-12-23',false)
 assert.deepEqual([m.booked,m.approved,m.rejected,m.decisionPending,m.pending],[5,1,1,2,1])
 const records=rows.map((r,i)=>({qbo:'Meeting',booked_date:r.booked,approval:r.approval,eligible:0,response_id:i}))
 const s=measure({from:'2026-12-01',to:'2026-12-31'},records,[],null)
 assert.deepEqual([s.approved,s.rejected,s.decisionPending,s.pending],[1,1,2,1])
 assert.equal(meetingStatusTone('approval','Decision Pending'),'waiting')
})
