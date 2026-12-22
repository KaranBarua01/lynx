import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleCampaignAdmin} from './campaign-admin.ts';
import {handleCampaignEvidence,evidenceMetrics} from './campaign-evidence.ts';
import {updateTask,readableClientIds,canReadCampaign,addTaskNote,createCampaign,saveContent,asJson,campaignClientOptions} from './campaign-api.ts';
import {CAMPAIGN_TASKS,istParts,dateShift,campaignBaseId} from './campaign-core.ts';
import {emptyBrief,emptyCall} from './campaign-content.ts';
import {completionGate,signWorkflow,workflowDigest,workflowOverview} from './campaign-workflow.ts';
const migration=readFileSync(new URL('../../../migrations/lynx-campaign-evidence-20261204.sql',import.meta.url),'utf8');
const foundation=readFileSync(new URL('../../../migrations/lynx-campaign-records-20261127.sql',import.meta.url),'utf8');
const A={campaign_id:'2001-01-12-2026',client_id:2001,status:'DRAFT'},B={campaign_id:'2001-01-12-2026-02',client_id:2001,status:'DRAFT'},C={campaign_id:'2002-01-12-2026',client_id:2002,status:'DRAFT'};
const ATL={role:'atl',user_id:1},TL={role:'tl',user_id:2},COE={role:'coe',user_id:3},PM={role:'pm',user_id:4};
function fixture(install=true){
 const sql=new DatabaseSync(':memory:');
 sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE client_registry(client_id INTEGER PRIMARY KEY,operational_active INTEGER,display_name TEXT,account_key TEXT); CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY,display_name TEXT,primary_role_code TEXT,operational_active INTEGER,slack_member_id TEXT); CREATE TABLE client_team_assignments(client_id INTEGER,user_id INTEGER,responsibility TEXT,effective_to_utc TEXT,evidence_status TEXT); CREATE TABLE user_reporting_lines(user_id INTEGER,manager_user_id INTEGER,relation_scope TEXT,effective_to_utc TEXT,evidence_status TEXT); CREATE TABLE qbo_records(id INTEGER PRIMARY KEY,client_id INTEGER,qbo TEXT,record_type TEXT,account TEXT,company_name TEXT,refresh_run_id TEXT,workflow_source_channel_id TEXT,achievement_date TEXT,booked_date TEXT,workflow_sdr_member_id TEXT,is_approved INTEGER,is_cancelled INTEGER,is_rescheduled INTEGER,actual_date TEXT,meeting_time TEXT,time_zone TEXT,verdict TEXT,canonical_status TEXT,approved TEXT); CREATE TABLE qbo_activity(response_id INTEGER PRIMARY KEY,approval_status TEXT,pm_prospect_showed INTEGER,pm_client_showed INTEGER,pm_attempt_key TEXT,pm_outcome_history TEXT GENERATED ALWAYS AS ('[]') VIRTUAL); CREATE TABLE v_canonical_qbo_evidence(response_id INTEGER PRIMARY KEY,historically_recorded_sdr_user_id INTEGER);");
 sql.exec("INSERT INTO client_registry(client_id,operational_active) VALUES (2001,1),(2002,1); INSERT INTO user_registry VALUES (1,'ATL','ATL',1,'U1'),(2,'TL','TL',1,'U2'),(3,'COE','COE',1,'U3'),(4,'PM','PM',1,'U4'),(5,'SDR','SDR',1,'U5'); INSERT INTO client_team_assignments VALUES (2001,1,'ATL',NULL,'CURRENT_SOURCE_ONLY'),(2001,3,'COE',NULL,'VERIFIED_EFFECTIVE_DATE'); INSERT INTO user_reporting_lines VALUES (1,2,'ATL_TL',NULL,'VERIFIED_EFFECTIVE_DATE');");
 sql.exec("CREATE VIEW v_client_team_assignment_rows AS SELECT * FROM client_team_assignments");
 sql.exec(foundation);if(install)sql.exec(migration);
 for(const root of [A,B,C])sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,created_by_user_id) VALUES(?,?,?,'CAMPAIGN','Fixture campaign',4,'DRAFT',4)").run(root.campaign_id,root.campaign_id,root.client_id);
 sql.exec("INSERT INTO qbo_records(id,client_id,qbo,record_type,account,company_name,achievement_date,booked_date,workflow_sdr_member_id,is_approved,is_cancelled,verdict) VALUES(101,2001,'Meeting','Meeting','Fixture','OEM','2026-01-02','2026-01-01','U5',1,0,'Show'),(102,2001,'RFQ','NonMeeting','Fixture','Supplier','2026-01-03','2026-01-03','U5',NULL,0,NULL),(103,2002,'NDA','NonMeeting','Other','Other','2026-01-03','2026-01-03','U5',NULL,0,NULL),(104,2001,'Meeting','Meeting','Fixture','Pending','2026-01-04','2026-01-04','U5',0,0,NULL),(105,2001,'Meeting','Meeting','Fixture','test','2026-01-04','2026-01-04','U5',1,0,'Show'); INSERT INTO qbo_activity VALUES(101,'APPROVED',NULL,NULL,NULL); INSERT INTO v_canonical_qbo_evidence VALUES(101,5);");
 const statement=(query,args=[])=>({bind:(...next)=>statement(query,next),first:async()=>sql.prepare(query).get(...args)||null,all:async()=>({success:true,results:sql.prepare(query).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(query).run(...args).changes)}}),_run:()=>({meta:{changes:Number(sql.prepare(query).run(...args).changes)}})});
 let beforeBatch=null;
 const db={prepare:query=>statement(query),batch:async statements=>{if(beforeBatch){const hook=beforeBatch;beforeBatch=null;hook()}sql.exec('BEGIN');try{const result=statements.map(s=>s._run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
 let unavailable=false;let books=[{canonical_workbook_id:2001260101001,client_id:2001,workbook_name:'Fixture sheet',processed_at:'2026-01-02T00:00:00Z',total_leads:120,sdr_sharing_status:'SHARED',client_verification_status:'APPROVED'},{canonical_workbook_id:2002260101001,client_id:2002,workbook_name:'Other sheet',total_leads:60},{canonical_workbook_id:null,client_id:2001,workbook_name:'Unverified sheet',total_leads:99}];
 const env={OPS_PILOT_SHARED_SECRET:'fixture-secret-not-production-000000',OPERATIONS_API:{fetch:async()=>unavailable?new Response('',{status:503}):Response.json({ok:true,sheets:books,total:books.length,scan_truncated:false})}};
 const call=async(root,actor,method='GET',value=null,kind=null,filters='')=>{const r=await handleCampaignEvidence(new Request('https://lynx.test/api/ops-campaigns/'+root.campaign_id+'/evidence'+(kind?'/choices?kind='+kind+filters:''),{method,headers:method==='POST'?{'Content-Type':'application/json'}:undefined,body:method==='POST'?JSON.stringify(value):undefined}),env,db,actor,root,!!kind);return {status:r.status,...await r.json()}};
 const map=(kind,sourceId,extra={})=>({kind,sourceId,action:'MAP',previousMappingId:null,previousVersion:null,reason:'',requestId:crypto.randomUUID(),...extra});
 const assignResearch=(root,owner=3)=>sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) VALUES(?,?,?,'TASK','Research',?,'PENDING',?,4)").run(root.campaign_id+':TASK:LIST-01',root.campaign_id,root.client_id,owner,JSON.stringify({taskCode:'LIST-01',responsibility:'COE'}));
 return {sql,db,env,call,map,assignResearch,setUnavailable:v=>unavailable=v,setBooks:v=>books=v,beforeBatch:fn=>beforeBatch=fn};
}
test('unique live QBO attribution, replay safety, scoped correction and immutable history',async()=>{
 const f=fixture();try{
 const first=f.map('QBO',101);
 assert.equal((await f.call(A,{role:'apm',user_id:4},'POST',first)).status,403);
 assert.equal((await f.call(A,COE,'POST',first)).status,403);
 assert.equal((await f.call(A,ATL,'POST',f.map('QBO',999999))).status,400);
 assert.equal((await f.call(A,ATL,'POST',f.map('QBO',105))).status,400);
 assert.equal((await f.call(A,ATL,'POST',first)).status,200);
 assert.equal((await f.call(A,ATL,'POST',first)).already,true);
 const a=await f.call(A,ATL);assert.equal(a.metrics.qualifyingQbos,1);assert.equal(a.metrics.showRate,100);
 assert.equal(a.entries[0].source.owner,'SDR');
 assert.equal((await f.call(B,ATL,'POST',f.map('QBO',101))).status,409);
 const link=a.entries[0].link;
 const move=f.map('QBO',101,{previousMappingId:link.record_id,previousVersion:link.record_version,reason:'Wrong campaign selected'});
 assert.equal((await f.call(B,TL,'POST',move)).status,200);
 assert.equal((await f.call(A,ATL)).metrics.qualifyingQbos,0);
 const b=await f.call(B,ATL);assert.equal(b.metrics.qualifyingQbos,1);
 assert.equal((await f.call(B,TL,'POST',move)).already,true);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM campaign_records WHERE record_type='METRIC' AND status='LINKED'").get().n,1);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM campaign_records WHERE record_type='EVENT'").get().n,3);
 const current=b.entries[0].link;
 const unlink=f.map('QBO',101,{action:'UNLINK',previousMappingId:current.record_id,previousVersion:current.record_version,reason:'Corrected attribution'});
 assert.equal((await f.call(B,ATL,'POST',unlink)).status,200);
 assert.equal((await f.call(B,ATL)).metrics.mappedQbos,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM qbo_records").get().n,5);
 }finally{f.sql.close()}
});
test('Cleaner canonical identity is required, assigned COE can map, admin can correct; unavailable evidence is unknown',async()=>{
 const f=fixture();try{
 f.assignResearch(A);f.assignResearch(B);
 const options=await f.call(A,COE,'GET',null,'WORKBOOK');assert.equal(options.status,200);assert.deepEqual(options.choices.map(x=>x.source.id),[2001260101001]);
 assert.equal((await f.call(A,COE,'POST',f.map('WORKBOOK',2002260101001))).status,400);
 assert.equal((await f.call(A,COE,'POST',f.map('WORKBOOK',2001260101001))).status,200);
 const a=await f.call(A,COE);assert.equal(a.metrics.preparedRows,120);
 const l=a.entries[0].link;const move=f.map('WORKBOOK',l.sourceId,{previousMappingId:l.record_id,previousVersion:l.record_version,reason:'Wrong sheet'});
 assert.equal((await f.call(B,COE,'POST',move)).status,403);
 assert.equal((await f.call(B,ATL,'POST',move)).status,403);
 assert.equal((await f.call(B,{role:'super_admin',user_id:4},'POST',move)).status,200);
 f.setUnavailable(true);const b=await f.call(B,ATL);assert.equal(b.metrics.mappedWorkbooks,1);assert.equal(b.metrics.preparedRows,null);assert.equal(b.workbookUnavailable,true);
 }finally{f.sql.close()}
});
test('uninstalled integrity migration blocks writes and database unique index rejects duplicate links',async()=>{
 const f=fixture(false);try{
 assert.equal((await f.call(A,ATL,'POST',f.map('QBO',101))).status,503);
 f.sql.exec(migration);assert.equal((await f.call(A,ATL,'POST',f.map('QBO',101))).status,200);
 assert.throws(()=>f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,status,payload_json,created_by_user_id) VALUES(?,?,?,'METRIC','duplicate','LINKED',?,1)").run('duplicate',B.campaign_id,2001,JSON.stringify({evidenceKind:'QBO',sourceId:101})));
 assert.throws(()=>f.sql.prepare("UPDATE campaign_records SET payload_json=json_set(payload_json,'$.sourceId',102),status='UNLINKED' WHERE record_type='METRIC'").run());
 }finally{f.sql.close()}
});
test('daily performance counts only explicit qualifying sources; source changes recompute and do not overwrite history',async()=>{
 const f=fixture();try{
 for(const id of [101,102,104])assert.equal((await f.call(A,ATL,'POST',f.map('QBO',id))).status,200);
 const a=await f.call(A,ATL);assert.equal(a.metrics.mappedQbos,3);assert.equal(a.metrics.qualifyingQbos,2);assert.equal(a.metrics.rfqs,1);assert.deepEqual(a.metrics.daily,[{day:'2026-01-02',total:1,cumulative:1},{day:'2026-01-03',total:1,cumulative:2}]);
 f.sql.exec("UPDATE qbo_records SET is_approved=0 WHERE id=101");assert.equal((await f.call(A,ATL)).metrics.qualifyingQbos,1);
 f.sql.exec("UPDATE qbo_records SET client_id=2002 WHERE id=102");const changed=await f.call(A,ATL);assert.equal(changed.metrics.qualifyingQbos,null);assert.equal(changed.metrics.unresolvedQbos,1);
 assert.equal(evidenceMetrics([],true,false).qualifyingQbos,null);
 }finally{f.sql.close()}
});

test('Super Admin controls preserve immutable identity, task ownership audit, archive and restore',async()=>{
 const f=fixture();try{
 const root=()=>f.sql.prepare("SELECT * FROM campaign_records WHERE record_id=?").get(A.campaign_id);
 const admin={role:'super_admin',user_id:4};
 const invoke=async(actor,body)=>{const r=await handleCampaignAdmin(new Request('https://lynx.test/admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),f.db,actor,root());return {status:r.status,...await r.json()}};
 const base=(action,expectedVersion,extra={})=>({action,expectedVersion,requestId:crypto.randomUUID(),reason:'Lifecycle verification',...extra});
 const change=base('UPDATE_CAMPAIGN',0,{title:'Updated fixture',ownerUserId:4,status:'LIVE',launchDate:'2026-01-10',decision:'RETAIN'});
 assert.equal((await invoke(PM,change)).status,403);
 assert.equal((await invoke(admin,{...change,clientId:2002})).status,400);
 assert.equal((await invoke(admin,change)).status,200);
 assert.equal(root().status,'LIVE');assert.equal(root().title,'Updated fixture');
 assert.equal((await invoke(admin,change)).already,true);
 const taskId=A.campaign_id+':TASK:PLAN-01';
 f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,status,owner_user_id,created_by_user_id) VALUES(?,?,2001,'TASK','Original task','BLOCKED',1,4)").run(taskId,A.campaign_id);
 assert.equal((await invoke(admin,base('UPDATE_TASK',0,{taskId,title:'Updated task',ownerUserId:3,status:'COMPLETED',dueDate:'2026-01-08'}))).status,200);
 assert.equal(f.sql.prepare('SELECT status FROM campaign_records WHERE record_id=?').get(taskId).status,'COMPLETED');
 assert.equal((await f.call({...A,status:'LIVE'},ATL,'POST',f.map('QBO',101))).status,200);
 const archive=base('ARCHIVE',1);
 assert.equal((await invoke(admin,archive)).status,200);
 assert.equal(root().status,'ARCHIVED');
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM campaign_records WHERE record_type='METRIC' AND status='LINKED'").get().n,0);
 assert.equal((await invoke(admin,archive)).already,true);
 assert.equal((await invoke(admin,base('RESTORE',2))).status,200);
 assert.equal(root().status,'LIVE');
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM qbo_records").get().n,5);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM campaign_records WHERE record_type='METRIC' AND status='UNLINKED'").get().n,1);
 }finally{f.sql.close()}
});
test('private simulation has independent source uniqueness and rejects non-admin writes',async()=>{
 const f=fixture();try{
 const S={...A,campaign_id:'2001-01-12-2026-03',payload_json:JSON.stringify({simulation:true})};
 f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,status,payload_json,created_by_user_id) VALUES(?,?,2001,'CAMPAIGN','Private simulation','DRAFT',?,4)").run(S.campaign_id,S.campaign_id,S.payload_json);
 const admin={role:'super_admin',user_id:4};
 assert.equal((await f.call(S,ATL,'POST',f.map('QBO',101))).status,403);
 assert.equal((await f.call(A,ATL,'POST',f.map('QBO',101))).status,200);
 assert.equal((await f.call(S,admin,'POST',f.map('QBO',101))).status,200);
 assert.equal((await f.call(A,ATL)).metrics.mappedQbos,1);
 assert.equal((await f.call(S,admin)).metrics.mappedQbos,1);
 assert.throws(()=>f.sql.prepare("UPDATE campaign_records SET payload_json=json_set(payload_json,'$.simulation',0) WHERE record_id=?").run(S.campaign_id));
 }finally{f.sql.close()}
});

test('real campaign completion writes enforce deliverables, authority, concurrency and actual launch',async()=>{
 const f=fixture();try{
 const id=A.campaign_id,root=()=>f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(id);
 const task=code=>f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(id+':TASK:'+code);
 const {year,month,day}=istParts(new Date()),today=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-'),actual=dateShift(today,-22);
 const plan={...emptyBrief(actual.slice(0,7)),type:'NEW',angle:'INDUSTRY',slot:null,objective:'Generate qualified power distribution opportunities',hypothesis:'OEMs need manufacturing partners',products:['Enclosures'],industries:['Electrical equipment']};
 f.sql.prepare('UPDATE campaign_records SET due_date=?,payload_json=? WHERE record_id=?').run(actual,JSON.stringify({launchDate:actual,simulation:false}),id);
 for(const t of CAMPAIGN_TASKS)f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,due_date,payload_json,created_by_user_id) VALUES(?,?,2001,'TASK',?,?,'PENDING',?,?,4)").run(id+':TASK:'+t.code,id,t.title,t.responsibility==='OWNER'?4:t.responsibility==='ATL'?1:3,dateShift(today,t.daysFromLaunch),JSON.stringify({taskCode:t.code,responsibility:t.responsibility,requiresApproval:t.requiresApproval}));
 const change=async(code,actor,extra={},status='COMPLETED')=>{const r=await updateTask(f.db,actor,root(),task(code).record_id,new Request('https://lynx.test/task',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status,reason:'Verified deliverable and reviewed evidence',expectedVersion:task(code).record_version,...extra})}),f.env);return {...await r.json(),status:r.status}};
 assert.match((await change('PLAN-01',PM)).error,/structured brief/);
 f.sql.prepare('UPDATE campaign_records SET payload_json=?,record_version=record_version+1 WHERE record_id=?').run(JSON.stringify({brief:plan,briefVersion:1,simulation:false,launchDate:actual}),id);
 f.sql.exec("INSERT INTO user_registry VALUES (6,'Unassigned PM','PM',1,'U6')");
 assert.equal((await change('PLAN-02',PM,{reason:''})).status,200,'A saved targeting deliverable does not wait on PLAN-01');
 assert.equal((await change('PLAN-01',PM)).status,200);
 assert.equal(task('PLAN-02').owner_user_id,1,'Shared completion preserves the recorded ATL assignment');
 assert.equal(JSON.parse(task('PLAN-02').payload_json).workflowReceipt.actorUserId,4,'Receipt records the AM who actually completed targeting');
 assert.match((await change('LIST-01',COE)).error,/workbook/);
 assert.equal((await f.call(A,COE,'POST',f.map('WORKBOOK',2001260101001))).status,200);
 f.setUnavailable(true);assert.equal((await change('LIST-01',COE)).status,503);f.setUnavailable(false);
 assert.equal((await change('LIST-01',COE)).status,200);
 assert.equal((await change('LIST-02',PM)).status,200);
 assert.equal(task('LIST-02').owner_user_id,1);
 assert.equal(JSON.parse(task('LIST-02').payload_json).workflowReceipt.actorUserId,4);
 assert.match((await change('CONTENT-01',PM)).error,/email drafts/);
 for(const [kind,author,content] of [['EMAIL_SEQUENCE',4,{drafts:[{type:'Intro',subject:'Fixture',body:'Recorded email body',instructions:''}]}],['CALL_PLAYBOOK',1,{...emptyCall(),opening:'Opening',valueProposition:'Value',discoveryQuestions:['What requirements?'],callToAction:'Request a meeting'}]]){
  f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) VALUES(?,?,2001,'DOCUMENT',?,?,'PUBLISHED',?,?)").run(id+':DOCUMENT:CONTENT:'+kind+':1',id,kind,author,JSON.stringify({kind,revision:1,briefVersion:1,content}),author);
 }
 f.sql.prepare('UPDATE campaign_records SET record_version=record_version+1 WHERE record_id=?').run(id);
 assert.equal((await change('CONTENT-01',PM)).status,200);
 assert.equal((await change('CONTENT-02',ATL)).status,200);
 const countEvents=()=>f.sql.prepare("SELECT COUNT(*) n FROM campaign_records WHERE campaign_id=? AND record_type='EVENT' AND title='TASK_DELIVERABLE_CONFIRMED'").get(id).n;
 const before=countEvents();
 f.beforeBatch(()=>f.sql.prepare('UPDATE campaign_records SET record_version=record_version+1 WHERE record_id=?').run(id));
 assert.equal((await change('PREP-01',ATL)).status,409);
 assert.equal(countEvents(),before);assert.equal(task('PREP-01').status,'PENDING');
 assert.equal((await change('PREP-01',ATL)).status,200);
 assert.equal((await change('LAUNCH-01',PM,{actualLaunchDate:dateShift(today,1)})).status,409);
 assert.equal((await change('LAUNCH-01',ATL,{actualLaunchDate:actual})).status,200);
 assert.equal(root().status,'LIVE');assert.equal(JSON.parse(root().payload_json).actualLaunchDate,actual);
 assert.equal(task('REVIEW-01').due_date,dateShift(actual,14));assert.equal(task('REVIEW-02').due_date,dateShift(actual,21));
 assert.equal((await change('REVIEW-02',PM)).status,200,'Day-21 assessment does not wait for day-14');
 assert.equal((await change('REVIEW-01',PM)).status,200);
 assert.equal(root().status,'IN_REVIEW');assert.equal(JSON.parse(root().payload_json).decision,undefined);
 assert.equal(countEvents(),10);
 assert.equal(JSON.parse(task('LAUNCH-01').payload_json).workflowReceipt.fingerprint.length,64);
 assert.equal((await change('PLAN-01',PM,{reason:'Correct strategy'},'IN_PROGRESS')).status,200);
 assert.equal(countEvents(),10);assert.equal(task('PLAN-01').status,'IN_PROGRESS');
 }finally{f.sql.close()}
});

test('historical receipt remains complete after strategy revision; no cross-task blockers',async()=>{
 const base={brief:{objective:'Objective',hypothesis:'Hypothesis'},briefVersion:1,email:null,call:null,workbooks:[],tasks:[{id:'t1',code:'PLAN-01',status:'COMPLETED',version:0}],actualLaunchDate:null,today:'2026-12-04'};
 let s=await signWorkflow(base);assert.equal(workflowOverview(s).t1.historicalGap,true);assert.equal(base.tasks[0].status,'COMPLETED');
 base.tasks[0].receipt={policyVersion:1,completedVersion:0,fingerprint:await workflowDigest('PLAN-01',s)};
 s=await signWorkflow(base);assert.equal(workflowOverview(s).t1.validated,true);
 s=await signWorkflow({...base,brief:{...base.brief,hypothesis:'Changed hypothesis'}});
 assert.equal(workflowOverview(s).t1.validated,true);assert.equal(workflowOverview(s).t1.historicalGap,false);assert.ok(!completionGate('PLAN-02',s).missing.some(m=>m.includes('PLAN-01')));
 const recent={...base,actualLaunchDate:'2026-12-03'};
 assert.ok(completionGate('REVIEW-01',recent).missing.includes('Review is available 2026-12-17'));
 assert.ok(completionGate('REVIEW-02',recent).missing.includes('Review is available 2026-12-24'));
});

test('physical wide assignment projection preserves campaign evidence scope and never grants historical owners',async()=>{
 const f=fixture();
 try{
  f.assignResearch(A);
  const before=await f.call(A,ATL,'GET',null,'QBO');
  assert.equal(before.status,200);
  f.sql.exec("DROP VIEW v_client_team_assignment_rows; DROP TABLE client_team_assignments; CREATE TABLE client_team_assignments(client_id INTEGER PRIMARY KEY,sdr_id INTEGER,atl_id INTEGER,apm_id INTEGER,pm_id INTEGER,coe_id INTEGER,current_assignment TEXT NOT NULL,previous_assignment_1 TEXT,previous_assignment_2 TEXT,previous_assignment_3 TEXT,previous_assignment_4 TEXT,previous_assignment_5 TEXT)");
  const current={ATL:{user_id:1,effective_to_utc:null,evidence_status:'CURRENT_SOURCE_ONLY'},COE:{user_id:3,effective_to_utc:null,evidence_status:'VERIFIED_EFFECTIVE_DATE'}};
  const past={ATL:{user_id:2,effective_to_utc:'2026-01-01T00:00:00Z',evidence_status:'VERIFIED_EFFECTIVE_DATE'}};
  f.sql.prepare("INSERT INTO client_team_assignments(client_id,atl_id,coe_id,current_assignment,previous_assignment_1) VALUES(2001,1,3,?,?)").run(JSON.stringify(current),JSON.stringify(past));
  f.sql.exec("INSERT INTO client_team_assignments(client_id,current_assignment) VALUES(2002,'{}')");
  const slots=['current_assignment',...Array.from({length:5},(_,i)=>'previous_assignment_'+(i+1))];
  f.sql.exec('CREATE VIEW v_client_team_assignment_rows AS '+slots.map(slot=>"SELECT json_extract(j.value,'$.client_assignment_id') AS client_assignment_id,t.client_id,json_extract(j.value,'$.user_id') user_id,j.key responsibility,json_extract(j.value,'$.effective_to_utc') effective_to_utc,json_extract(j.value,'$.evidence_status') evidence_status FROM client_team_assignments t,json_each(t."+slot+") j").join(' UNION ALL '));
  assert.deepEqual((await f.call(A,ATL,'GET',null,'QBO')).choices,before.choices);
  assert.equal((await f.call(A,{role:'atl',user_id:2},'POST',f.map('QBO',101))).status,403);
  assert.equal((await f.call(A,ATL,'POST',f.map('QBO',101))).status,200);
  assert.equal((await f.call(A,COE,'POST',f.map('WORKBOOK',2001260101001))).status,200);
  assert.equal((await f.call(C,ATL,'POST',f.map('QBO',103))).status,200);
 }finally{f.sql.close()}
});

test('PM portfolio collaboration allows completion without claiming assignment',async()=>{
 const f=fixture();try{
  f.sql.exec("INSERT INTO user_registry VALUES (6,'Another PM','PM',1,'U6'); INSERT INTO client_registry(client_id,operational_active) VALUES (2003,0),(2004,1)");
  const pm={role:'pm',user_id:6};
  const root=id=>f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(id);
  assert.deepEqual(await readableClientIds(f.db,pm),[2001,2002,2004]);
  assert.equal(await canReadCampaign(f.db,pm,root(C.campaign_id)),true);
  assert.equal(await canReadCampaign(f.db,pm,{...root(C.campaign_id),status:'CLOSED'}),true);
  assert.equal(await canReadCampaign(f.db,pm,{...root(C.campaign_id),status:'ARCHIVED'}),false);
  assert.equal(await canReadCampaign(f.db,pm,{...root(C.campaign_id),payload_json:'{"simulation":true}'}),false);
  assert.equal(await canReadCampaign(f.db,pm,{...root(C.campaign_id),client_id:2003}),false);
  for(const manager of [ATL,TL]){
   assert.deepEqual(await readableClientIds(f.db,manager),[2001,2002,2004]);
   assert.equal(await canReadCampaign(f.db,manager,root(C.campaign_id)),true);
   assert.equal(await canReadCampaign(f.db,manager,{...root(C.campaign_id),status:'ARCHIVED'}),false);
   assert.equal(await canReadCampaign(f.db,manager,{...root(C.campaign_id),payload_json:'{"simulation":true}'}),false);
   assert.equal((await handleCampaignAdmin(new Request('https://lynx.test/admin'),f.db,manager,root(C.campaign_id))).status,403);
  }
  assert.equal(await canReadCampaign(f.db,{role:'apm',user_id:6},root(C.campaign_id)),false);
  assert.equal((await f.call(C,pm,'POST',f.map('QBO',101))).status,200,'Existing PM portfolio permission allows cross-client QBO attribution');
  assert.equal((await f.call(C,pm)).entries.find(e=>e.link.sourceId===101).link.sourceClientId,2001);
  assert.equal((await f.call(C,pm,'POST',f.map('QBO',103))).status,200);
  assert.equal((await f.call(C,pm,'POST',f.map('WORKBOOK',2002260101001))).status,403);
  assert.equal((await f.call({...C,status:'CLOSED'},pm,'POST',f.map('QBO',103))).status,403);
  assert.equal((await f.call({...C,payload_json:'{"simulation":true}'},pm,'POST',f.map('QBO',103))).status,403);
  const id=C.campaign_id;
  const {year,month,day}=istParts(new Date()),today=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
  const brief={...emptyBrief(today.slice(0,7)),type:'NEW',angle:'INDUSTRY',slot:1,objective:'Qualified buyers',hypothesis:'Relevant OEM demand'};
  f.sql.prepare('UPDATE campaign_records SET due_date=?,payload_json=? WHERE record_id=?').run(today,JSON.stringify({brief,briefVersion:1}),id);
  const taskId=id+':TASK:PLAN-01';
  f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,due_date,payload_json,created_by_user_id) VALUES(?,?,2002,'TASK','Plan',NULL,'PENDING',?,?,4)").run(taskId,id,today,JSON.stringify({taskCode:'PLAN-01',responsibility:'OWNER'}));
  const confirm=()=>updateTask(f.db,pm,root(id),taskId,new Request('https://lynx.test/task',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'COMPLETED',reason:'Reviewed campaign brief and objective',expectedVersion:0})}),f.env);
  // Unassigned work is eligible; active role is rechecked at commit.
  f.beforeBatch(()=>f.sql.exec("UPDATE user_registry SET primary_role_code='APM' WHERE user_id=6"));
  assert.equal((await confirm()).status,409);
  f.sql.exec("UPDATE user_registry SET primary_role_code='PM' WHERE user_id=6");
  assert.equal((await confirm()).status,200);
  const completed=root(taskId);
  assert.equal(completed.owner_user_id,null);
  assert.equal(JSON.parse(completed.payload_json).workflowReceipt.actorUserId,6);
  assert.equal(root(id).owner_user_id,4);
  const admin=await handleCampaignAdmin(new Request('https://lynx.test/admin'),f.db,pm,root(id));
  assert.equal(admin.status,403);
 }finally{f.sql.close()}
});

test('COE team can view assigned campaigns; only responsible COE can map; reassignment during write is denied',async()=>{
 const f=fixture();try{
  f.assignResearch(A);f.assignResearch(B);
  f.sql.exec("INSERT INTO user_registry VALUES(6,'Research ATL','COE_ATL',1,'U6'),(7,'Research TL','COE_TL',1,'U7'),(8,'Other COE','COE',1,'U8'); INSERT INTO user_reporting_lines VALUES(3,6,'ORG_MANAGER',NULL,'CURRENT_SOURCE_ONLY'),(6,7,'ORG_MANAGER',NULL,'CURRENT_SOURCE_ONLY')");
  const lead={role:'coe_atl',user_id:6},tl={role:'coe_tl',user_id:7},other={role:'coe',user_id:8},admin={role:'super_admin',user_id:4};
  const root=f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(A.campaign_id);
  assert.deepEqual(await readableClientIds(f.db,lead),[2001]);assert.deepEqual(await readableClientIds(f.db,tl),[2001]);
  assert.equal(await canReadCampaign(f.db,lead,root),true);assert.equal(await canReadCampaign(f.db,other,root),false);
  assert.equal((await f.call(A,lead,'GET',null,'WORKBOOK')).status,403);
  assert.equal((await f.call(A,lead,'POST',f.map('QBO',101))).status,403);
  assert.equal((await f.call(A,lead,'POST',f.map('WORKBOOK',2001260101001))).status,403);
  assert.equal((await f.call(A,COE,'GET',null,'WORKBOOK')).status,200);
  assert.equal((await f.call(A,COE,'POST',f.map('WORKBOOK',2001260101001))).status,200);
  const mapped=(await f.call(A,lead)).entries[0].link;
  const move=f.map('WORKBOOK',2001260101001,{previousMappingId:mapped.record_id,previousVersion:mapped.record_version,reason:'Reviewed mapping correction'});
  assert.equal((await f.call(B,lead,'POST',move)).status,403);
  assert.equal((await f.call(B,admin,'POST',move)).status,200);
  f.sql.exec("UPDATE client_team_assignments SET user_id=8 WHERE responsibility='COE' AND client_id=2001");
  assert.equal(await canReadCampaign(f.db,COE,root),false);
  assert.equal(await canReadCampaign(f.db,lead,root),false);
  assert.equal((await f.call(A,lead,'GET',null,'WORKBOOK')).status,403);
  f.sql.exec("UPDATE client_team_assignments SET user_id=3 WHERE responsibility='COE' AND client_id=2001");
  assert.equal((await f.call(A,COE,'POST',f.map('WORKBOOK',2001260101001,{previousMappingId:null,previousVersion:null}))).status,409);
  // Use a fresh unlinked workbook to exercise the commit-time scope guard itself.
  f.sql.exec("UPDATE client_team_assignments SET user_id=3 WHERE responsibility='COE' AND client_id=2001");
  f.setBooks([{canonical_workbook_id:2001260101002,client_id:2001,workbook_name:'Second sheet',total_leads:90}]);
  f.beforeBatch(()=>f.sql.exec("UPDATE client_team_assignments SET user_id=8 WHERE responsibility='COE' AND client_id=2001"));
  assert.equal((await f.call(A,COE,'POST',f.map('WORKBOOK',2001260101002))).status,409);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='METRIC' AND status='LINKED' AND json_extract(payload_json,'$.sourceId')=2001260101002").get().n,0);
 }finally{f.sql.close()}
});
test('research feedback and task edits retain actor, assignment and workflow authority',async()=>{
 const f=fixture();try{
  const id=A.campaign_id;
  const get=x=>f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(x);
  const root=()=>get(id);
  for(const [code,owner,responsibility] of [['LIST-01',3,'COE'],['LIST-02',1,'ATL']])f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) VALUES(?,?,2001,'TASK',?,?,'PENDING',?,4)").run(id+':TASK:'+code,id,code,owner,JSON.stringify({taskCode:code,responsibility}));
  const note=(actor,code,category)=>addTaskNote(f.db,actor,root(),id+':TASK:'+code,new Request('https://lynx.test/note',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'Confirm qualification criteria',category})}));
  assert.equal((await note(COE,'LIST-01','CLARIFICATION_REQUEST')).status,201);
  assert.equal((await note(COE,'LIST-01',['CLARIFICATION_REQUEST'])).status,400);
  const n=f.sql.prepare("SELECT * FROM campaign_records WHERE record_type='NOTE'").get();
  assert.equal(n.created_by_user_id,3);assert.equal(JSON.parse(n.payload_json).category,'CLARIFICATION_REQUEST');
  const update=(actor,code,status)=>updateTask(f.db,actor,root(),id+':TASK:'+code,new Request('https://lynx.test/task',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status,reason:'Research update',expectedVersion:get(id+':TASK:'+code).record_version})}),f.env);
  assert.equal((await update(COE,'LIST-02','IN_PROGRESS')).status,403);
  assert.equal((await update(COE,'LIST-01','IN_PROGRESS')).status,200);
  f.sql.exec("INSERT INTO user_registry VALUES(6,'Replacement','COE',1,'U6')");
  f.beforeBatch(()=>f.sql.exec("UPDATE client_team_assignments SET user_id=6 WHERE responsibility='COE' AND client_id=2001"));
  assert.equal((await update(COE,'LIST-01','BLOCKED')).status,409);
  assert.equal(get(id+':TASK:LIST-01').status,'IN_PROGRESS');
  assert.equal((await note(COE,'LIST-01','RESEARCH_UPDATE')).status,403);
  assert.equal((await note({role:'super_admin',user_id:4},'LIST-01','REVIEW_FEEDBACK')).status,201);
 }finally{f.sql.close()}
});

test('SDR collaboration follows verified current ATL scope and cannot execute COE work',async()=>{
 const f=fixture();try{
  const sdr={role:'sdr',user_id:5};
  f.sql.exec("INSERT INTO user_reporting_lines VALUES(5,1,'SDR_ATL',NULL,'CURRENT_SOURCE_ONLY')");
  assert.deepEqual(await readableClientIds(f.db,sdr),[2001]);
  const root=id=>f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(id);
  assert.equal(await canReadCampaign(f.db,sdr,root(C.campaign_id)),false);
  for(const [code,owner,responsibility] of [['PLAN-01',4,'OWNER'],['LIST-01',3,'COE']])f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) VALUES(?,?,2001,'TASK',?,?,'PENDING',?,4)").run(A.campaign_id+':TASK:'+code,A.campaign_id,code,owner,JSON.stringify({taskCode:code,responsibility}));
  const update=(code,status)=>{const task=root(A.campaign_id+':TASK:'+code);return updateTask(f.db,sdr,root(A.campaign_id),task.record_id,new Request('https://lynx.test/task',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status,reason:'Shared execution',expectedVersion:task.record_version})}),f.env)};
  assert.equal((await update('LIST-01','IN_PROGRESS')).status,403);
  assert.equal((await update('PLAN-01','IN_PROGRESS')).status,200);
  assert.equal(root(A.campaign_id+':TASK:PLAN-01').owner_user_id,4);
  assert.equal(root(A.campaign_id+':TASK:PLAN-01').updated_by_user_id,5);
  f.beforeBatch(()=>f.sql.exec("UPDATE user_reporting_lines SET effective_to_utc='2026-12-01' WHERE user_id=5"));
  assert.equal((await update('PLAN-01','BLOCKED')).status,409);
 }finally{f.sql.close()}
});

test('verified PM with full-admin grant creates, submits and revises ordinary campaign work without bypassing COE',async()=>{
 const f=fixture();try{
  const actor={...PM,role:'super_admin',operationalRole:'pm',display_name:'PM',slack_member_id:'U4'};
  const {year,month,day}=istParts(new Date()),today=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
  const brief={...emptyBrief(today.slice(0,7)),type:'NEW',angle:'INDUSTRY',objective:'Generate qualified OEM opportunities',hypothesis:'OEMs need manufacturing partners',products:['Enclosures'],industries:['Electrical equipment']};
  const request=(body,method='POST')=>new Request('https://lynx.test/campaign',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const created=await createCampaign(f.db,actor,request({clientId:2001,name:'Admin PM ordinary campaign',objective:brief.objective,hypothesis:brief.hypothesis,industry:'Electrical equipment',geography:'',launchDate:today,requestId:crypto.randomUUID(),brief,simulation:false}),f.env);
  assert.equal(created.status,201);
  const id=(await created.json()).campaign_id;
  const get=id=>f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(id);
  const task=code=>get(id+':TASK:'+code);
  const root=()=>get(id);
  for(const code of ['PLAN-01','PLAN-02']){
   assert.equal(task(code).status,'COMPLETED',code);
   assert.equal(JSON.parse(task(code).payload_json).workflowReceipt.actorUserId,4);
  }
  assert.equal(task('PLAN-02').owner_user_id,1);
  assert.equal(task('LIST-01').owner_user_id,3);
  assert.equal(task('LIST-01').status,'PENDING');
  const update=(who,code,status='IN_PROGRESS')=>updateTask(f.db,who,root(),task(code).record_id,request({status,reason:'Verified task action',expectedVersion:task(code).record_version},'PATCH'),f.env);
  assert.equal((await update(actor,'LIST-01')).status,403);
  assert.equal((await update({...actor,operationalRole:undefined},'CONTENT-02')).status,403);
  assert.equal((await update(actor,'CONTENT-02')).status,200);
  const revised={...brief,objective:'Generate qualified electrical OEM opportunities'};
  const saved=await saveContent(f.db,actor,root(),request({expectedVersion:root().record_version,requestId:crypto.randomUUID(),content:revised,publish:false,briefScope:'objective'}),'BRIEF',f.env);
  assert.equal(saved.status,200);
  assert.equal(JSON.parse(root().payload_json).contentSubmissions['PLAN-01'].actorRole,'pm');
  assert.equal(JSON.parse(task('PLAN-01').payload_json).workflowReceipt.actorUserId,4);
  assert.equal(task('PLAN-01').status,'COMPLETED');
  assert.equal((await handleCampaignAdmin(new Request('https://lynx.test/admin'),f.db,actor,root())).status,200);
  f.sql.exec("UPDATE user_registry SET primary_role_code='APM' WHERE user_id=4");
  assert.equal((await update(actor,'CONTENT-01')).status,403,'Stale operational role cannot use ordinary task authority');
 }finally{f.sql.close()}
});

test('campaign reads use bounded authorization queries; submission completes atomically despite unavailable workflow read',async t=>{
 const f=fixture();t.mock.method(console,'error',()=>{});
 try{
  const actor={...PM,role:'super_admin',operationalRole:'pm',display_name:'PM',slack_member_id:'U4'};
  const {year,month,day}=istParts(new Date()),today=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
  const brief={...emptyBrief(today.slice(0,7)),type:'NEW',angle:'INDUSTRY',objective:'Generate qualified OEM opportunities',hypothesis:'OEMs need manufacturing partners',products:['Enclosures'],industries:['Electrical equipment']};
  const request=body=>new Request('https://lynx.test/campaign',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const occupied=campaignBaseId(2001,new Date());
  f.sql.prepare("INSERT OR IGNORE INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,created_by_user_id) VALUES(?,?,2001,'CAMPAIGN','Occupied weekly ID',4,'DRAFT',4)").run(occupied,occupied);
  const created=await createCampaign(f.db,actor,request({clientId:2001,name:'Reliability fixture',objective:brief.objective,hypothesis:brief.hypothesis,industry:'Electrical equipment',geography:'',launchDate:today,requestId:crypto.randomUUID(),brief,simulation:false}),f.env);
  assert.equal(created.status,201);
  const id=(await created.json()).campaign_id,get=id=>f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(id),root=()=>get(id),task=code=>get(id+':TASK:'+code);
  assert.ok(id.startsWith(occupied+'-'),'Use a suffixed campaign ID as in the production Acro failure');
  let failWorkflow=false;const queries=[];
  const db={...f.db,prepare(query){
   queries.push(query);
   if(/\brecord_id\s+LIKE\s+\?/i.test(query))throw Error('D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR');
   // SQLite locally permits more compound SELECT terms than hosted D1.
   // Reproduce the live Acro failure instead of allowing an unrealistic mock.
   if(query.startsWith('SELECT ? AS code WHERE')){
    const terms=query.split('SELECT ? AS code WHERE').length-1;
    if(terms>5)throw Error('D1_ERROR: too many terms in compound SELECT: SQLITE_ERROR');
    assert.ok(terms<=4,'Keep authority groups within the tested D1 budget');
   }
   if(failWorkflow&&query.startsWith('WITH workflow_snapshot'))throw Error('D1 temporary database timeout');
   return f.db.prepare(query);
  }};
  let detail=await asJson(db,root(),f.env,actor);
  assert.equal(detail.workflow[task('PLAN-01').record_id].validated,true);
  assert.equal(detail.workflow[task('PLAN-02').record_id].validated,true);
  assert.equal(detail.taskPermissions[task('LIST-01').record_id],false);
  assert.equal(detail.taskPermissions[task('CONTENT-01').record_id],true);
  const snapshots=queries.filter(q=>q.startsWith('WITH workflow_snapshot'));
  assert.equal(snapshots.length,1);
  assert.match(snapshots[0],/instr\(record_id,\?\)=1/);
  assert.doesNotMatch(readFileSync(new URL('./campaign-api.ts',import.meta.url),'utf8'),/\brecord_id\s+LIKE\s+/i,'Campaign reads and content history must use literal ID prefixes');
  const authorityQueries=queries.filter(q=>q.startsWith('SELECT ? AS code WHERE'));
  assert.equal(authorityQueries.length,3);
  assert.equal(Object.values(detail.taskPermissions).filter(Boolean).length,9,'Every existing authorized non-COE checkpoint must remain available');
  const body={expectedVersion:root().record_version,requestId:crypto.randomUUID(),content:{drafts:[{type:'',subject:'Introduction',body:'Qualified OEM introduction',instructions:''}]},publish:true};
  f.beforeBatch(()=>{failWorkflow=true});
  const saved=await saveContent(db,actor,root(),request(body),'EMAIL_SEQUENCE',f.env);
  assert.equal(saved.status,200);
  const first=await saved.json();assert.deepEqual(first.automatic.completed,['CONTENT-01']);
  assert.deepEqual(first.automatic.pending,[]);
  assert.equal(task('CONTENT-01').status,'COMPLETED');
  detail=await asJson(db,root(),f.env,actor);assert.equal(detail.workflow,null);assert.ok(detail.workflowError.reference);
  assert.equal(detail.tasks.find(t=>t.record_id===task('PLAN-01').record_id).status,'COMPLETED');
  failWorkflow=false;
  const retry=await saveContent(db,actor,root(),request(body),'EMAIL_SEQUENCE',f.env);
  assert.equal(retry.status,200);assert.equal((await retry.json()).already,true);
  assert.equal(task('CONTENT-01').status,'COMPLETED');
  assert.equal(JSON.parse(task('CONTENT-01').payload_json).workflowReceipt.actorUserId,4);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE campaign_id=? AND record_type='DOCUMENT' AND status='PUBLISHED'").get(id).n,1);
  detail=await asJson(db,root(),f.env,actor);
  assert.equal(detail.workflow[task('CONTENT-01').record_id].validated,true);
  assert.equal(detail.workflow[task('LIST-01').record_id].validated,false);
 }finally{f.sql.close()}
});


test('structured campaign creation commits planning receipts and audit atomically without workflow reconciliation',async()=>{
 const f=fixture();try{
  const {year,month,day}=istParts(new Date()),today=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
  const brief={...emptyBrief(today.slice(0,7)),type:'NEW',angle:'INDUSTRY',objective:'Generate qualified OEM opportunities',hypothesis:'OEMs need manufacturing partners',products:['Enclosures'],industries:['Electrical equipment']};
  const body={clientId:2001,name:'Atomic planning fixture',objective:brief.objective,hypothesis:brief.hypothesis,industry:'Electrical equipment',geography:'',launchDate:today,requestId:crypto.randomUUID(),brief,simulation:false};
  const actor={...PM,display_name:'PM',slack_member_id:'U4'};
  const request=(input=body)=>new Request('https://lynx.test/campaign',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  let workflowReads=0;
  const db={...f.db,prepare(query){
   if(query.startsWith('WITH workflow_snapshot')){workflowReads++;throw Error('Fixture post-save workflow outage')}
   return f.db.prepare(query);
  }};
  const created=await createCampaign(db,actor,request(),f.env);
  assert.equal(created.status,201);const id=(await created.json()).campaign_id;
  const task=code=>f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(id+':TASK:'+code);
  assert.equal(workflowReads,0);
  for(const code of ['PLAN-01','PLAN-02']){
   const row=task(code),p=JSON.parse(row.payload_json),r=p.workflowReceipt;
   assert.equal(row.status,'COMPLETED');assert.equal(row.record_version,1);
   assert.equal(r.completedVersion,1);assert.equal(r.actorUserId,actor.user_id);
   assert.equal(r.fingerprint,await workflowDigest(code,{brief,briefVersion:1,tasks:[],email:null,call:null,workbooks:[],actualLaunchDate:null,today}));
   assert.equal(p.requiresApproval,false);
  }
  assert.equal(task('PLAN-02').owner_user_id,1,'Original ATL assignment remains distinct from AM contributor');
  assert.equal(task('CONTENT-01').status,'PENDING');
  assert.equal(task('LIST-01').status,'PENDING');
  const counts=()=>f.sql.prepare("SELECT record_type,count(*) n FROM campaign_records WHERE campaign_id=? GROUP BY record_type ORDER BY record_type").all(id);
  const initialCounts=counts();
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE campaign_id=? AND title='TASK_DELIVERABLE_CONFIRMED' AND record_type='EVENT'").get(id).n,3,'two content receipts plus LIST-02 not required');
  assert.equal(JSON.parse(task('LIST-02').payload_json).workflowReceipt.completionSource,'NOT_REQUIRED');assert.equal(task('LIST-02').status,'COMPLETED');
  const replay=await createCampaign(db,actor,request(),f.env);
  assert.equal(replay.status,200);assert.equal((await replay.json()).campaign_id,id);assert.deepEqual(counts(),initialCounts);
  // A D1 statement failure during initial completion must roll back the entire root,
  // tasks and audit, rather than leave a half-created campaign.
  const total=()=>f.sql.prepare('SELECT count(*) n FROM campaign_records').get().n;
  const before=total();
  f.sql.exec("CREATE TRIGGER test_fail_initial_planning BEFORE INSERT ON campaign_records WHEN NEW.record_type='EVENT' AND NEW.title='TASK_DELIVERABLE_CONFIRMED' BEGIN SELECT RAISE(ABORT,'fixture initial receipt failure'); END");
  await assert.rejects(()=>createCampaign(f.db,actor,request({...body,requestId:crypto.randomUUID()}),f.env),/fixture initial receipt failure/);
  assert.equal(total(),before);
 }finally{f.sql.close()}
});

test('minimal drafts and simulation creation do not fabricate initial planning completion',async()=>{
 const f=fixture();try{
  const {year,month,day}=istParts(new Date()),today=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
  const brief={...emptyBrief(today.slice(0,7)),type:'NEW',angle:'INDUSTRY',objective:'Generate qualified OEM opportunities',hypothesis:'OEMs need manufacturing partners',products:['Enclosures'],industries:['Electrical equipment']};
  const request=body=>new Request('https://lynx.test/campaign',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const base={clientId:2001,name:'Unattested planning fixture',objective:brief.objective,hypothesis:brief.hypothesis,industry:'Electrical equipment',geography:'',launchDate:today,requestId:crypto.randomUUID()};
  for(const [actor,body] of [
   [{...PM,display_name:'PM',slack_member_id:'U4'},base],
   [{...PM,role:'super_admin',operationalRole:'pm',display_name:'PM',slack_member_id:'U4'},{...base,requestId:crypto.randomUUID(),brief,simulation:true}],
   [{...PM,role:'super_admin',display_name:'PM',slack_member_id:'U4'},{...base,requestId:crypto.randomUUID(),brief,simulation:false}]
  ]){
   const r=await createCampaign(f.db,actor,request(body),f.env);assert.equal(r.status,201);
   const id=(await r.json()).campaign_id;
   const plans=f.sql.prepare("SELECT status,payload_json FROM campaign_records WHERE campaign_id=? AND record_type='TASK' AND json_extract(payload_json,'$.taskCode') IN ('PLAN-01','PLAN-02')").all(id);
   assert.equal(plans.length,2);assert.ok(plans.every(x=>x.status==='PENDING'&&!JSON.parse(x.payload_json).workflowReceipt));
  }
 }finally{f.sql.close()}
});


test('independent launch and readiness do not need research or content, and late review is independent',async()=>{
 const f=fixture();try{
  const {year,month,day}=istParts(new Date()),today=[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
  const brief={...emptyBrief(today.slice(0,7)),type:'NEW',angle:'INDUSTRY',objective:'Qualified OEMs',hypothesis:'Relevant demand',products:['Enclosures'],industries:['OEM']};
  const actor={...PM,display_name:'PM',slack_member_id:'U4'};
  const request=body=>new Request('https://lynx.test/campaign',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const created=await createCampaign(f.db,actor,request({clientId:2001,name:'Independent execution',objective:brief.objective,hypothesis:brief.hypothesis,industry:'OEM',geography:'',launchDate:today,requestId:crypto.randomUUID(),brief}),f.env);
  assert.equal(created.status,201);const id=(await created.json()).campaign_id;
  const get=id=>f.sql.prepare('SELECT * FROM campaign_records WHERE record_id=?').get(id),root=()=>get(id),task=code=>get(id+':TASK:'+code);
  const complete=(code,extra={})=>updateTask(f.db,actor,root(),task(code).record_id,request({status:'COMPLETED',reason:'Recorded actual delivery',expectedVersion:task(code).record_version,...extra}),f.env);
  f.setUnavailable(true);
  assert.equal((await complete('PREP-01')).status,200);
  assert.equal((await complete('LAUNCH-01',{actualLaunchDate:dateShift(today,-22)})).status,200);
  assert.equal(root().status,'LIVE');assert.equal(task('LIST-01').status,'PENDING');assert.equal(task('CONTENT-01').status,'PENDING');
  assert.equal((await complete('REVIEW-02')).status,200);assert.equal(task('REVIEW-01').status,'PENDING');
  const submission={expectedVersion:root().record_version,requestId:crypto.randomUUID(),content:{drafts:[{type:'',subject:'Intro',body:'Recorded body',instructions:''}]},publish:true};
  const before=f.sql.prepare('SELECT count(*) n FROM campaign_records').get().n;
  f.sql.exec("CREATE TRIGGER reject_content_receipt BEFORE INSERT ON campaign_records WHEN NEW.title='TASK_DELIVERABLE_CONFIRMED' BEGIN SELECT RAISE(ABORT,'fixture receipt failure'); END");
  await assert.rejects(()=>saveContent(f.db,actor,root(),request(submission),'EMAIL_SEQUENCE',f.env),/fixture receipt failure/);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM campaign_records').get().n,before);assert.equal(task('CONTENT-01').status,'PENDING');
  f.sql.exec('DROP TRIGGER reject_content_receipt');
  assert.equal((await saveContent(f.db,actor,root(),request(submission),'EMAIL_SEQUENCE',f.env)).status,200);
  assert.equal(task('CONTENT-01').status,'COMPLETED');
  const receipt=JSON.parse(task('CONTENT-01').payload_json).workflowReceipt;
  const revision={...submission,expectedVersion:root().record_version,requestId:crypto.randomUUID(),content:{drafts:[{type:'',subject:'Revised intro',body:'New body',instructions:''}]}};
  assert.equal((await saveContent(f.db,actor,root(),request(revision),'EMAIL_SEQUENCE',f.env)).status,200);
  assert.deepEqual(JSON.parse(task('CONTENT-01').payload_json).workflowReceipt,receipt,'Later revision retains original completion');
 }finally{f.sql.close()}
});

test('client options keep the hosted D1 variable budget with more than 100 authorized clients',async()=>{
 const f=fixture();
 try{
  f.sql.exec("DROP VIEW v_client_team_assignment_rows; CREATE VIEW v_client_team_assignment_rows AS SELECT rowid AS client_assignment_id,* FROM client_team_assignments");
  const insert=f.sql.prepare("INSERT INTO client_registry(client_id,operational_active,display_name,account_key) VALUES(?,?,?,?)");
  const ids=[2001];
  for(let i=3001;i<=3150;i++){insert.run(i,1,'Client '+i,'client-'+i);ids.push(i)}
  insert.run(3999,0,'Inactive','inactive');
  const bound=[];
  const db={...f.db,prepare(query){
   const statement=f.db.prepare(query);
   return {...statement,bind(...args){bound.push(args.length);if(args.length>100)throw Error('D1_ERROR: too many SQL variables');return statement.bind(...args)}};
  }};
  const rows=await campaignClientOptions(db,[...ids,3999]);
  assert.equal(rows.length,151);
  assert.deepEqual(rows.map(row=>row.client_id).sort((a,b)=>a-b),ids);
  assert.equal(rows.find(row=>row.client_id===2001).atl_name,'ATL');
  assert.equal(rows.find(row=>row.client_id===2001).coe_name,'COE');
  assert.deepEqual(bound,[1]);
  assert.deepEqual(await campaignClientOptions(db,[]),[]);
 }finally{f.sql.close()}
});


test('cross-client QBO batch maps canonical source IDs with original client ownership and no new performance calculation',async()=>{
 const f=fixture();try{
  f.sql.exec("UPDATE client_registry SET display_name=CASE WHEN client_id=2001 THEN 'Acro' ELSE 'Sigma' END");
  const choices=await f.call(A,ATL,'GET',null,'QBO');assert.equal(choices.status,200);assert.ok(choices.choices.some(c=>c.source.id===103));assert.equal(choices.options.clients.length,2);
  const filtered=await f.call(A,ATL,'GET',null,'QBO','&client=2002&sdr=5&qboType=NDA&dateType=booked&from=2026-01-03&to=2026-01-03&mapping=unmapped');assert.equal(filtered.status,200);assert.deepEqual(filtered.choices.map(c=>c.source.id),[103]);
  const pending=await f.call(A,ATL,'GET',null,'QBO','&approval=Pending%20%2F%20unverified');assert.deepEqual(pending.choices.map(c=>c.source.id),[104]);
  const original=f.sql.prepare('SELECT * FROM qbo_records ORDER BY id').all();
  const body={kind:'QBO',action:'MAP_BATCH',sourceIds:[101,103],requestId:crypto.randomUUID()};
  assert.equal((await f.call(A,COE,'POST',body)).status,403);
  const saved=await f.call(A,ATL,'POST',body);assert.equal(saved.status,200);assert.equal(saved.mapped,2);
  const snapshot=await f.call(A,ATL);assert.equal(snapshot.entries.length,2);
  const cross=snapshot.entries.find(e=>e.link.sourceId===103);assert.equal(cross.link.client_id,2001);assert.equal(cross.link.sourceClientId,2002);assert.equal(cross.source.clientId,2002);assert.equal(cross.source.clientName,'Sigma');
  assert.equal(snapshot.metrics.qualifyingQbos,1,'Existing direct-client metrics remain unchanged');
  assert.deepEqual(f.sql.prepare('SELECT * FROM qbo_records ORDER BY id').all(),original);
  const replay=await f.call(A,ATL,'POST',body);assert.equal(replay.already,true);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='EVENT'").get().n,1);
  const mapped=await f.call(C,TL,'GET',null,'QBO','&client=2002&mapping=mapped');assert.equal(mapped.choices[0].mapping.campaign_id,A.campaign_id);
  assert.equal((await f.call(B,TL,'POST',{...body,sourceIds:[102,103],requestId:crypto.randomUUID()})).status,409);
  assert.equal((await f.call(B,TL)).entries.length,0);
  const move=f.map('QBO',103,{previousMappingId:cross.link.record_id,previousVersion:cross.link.record_version,reason:'Correct destination campaign'});
  assert.equal((await f.call(C,TL,'POST',move)).status,200);
  assert.equal((await f.call(A,ATL)).entries.length,1);assert.equal((await f.call(C,TL)).entries[0].source.clientId,2002);
  const source=f.sql.prepare("SELECT client_id,payload_json FROM campaign_records WHERE record_type='EVENT' AND campaign_id=? AND title='CAMPAIGN_EVIDENCE_MOVED'").get(A.campaign_id);
  assert.equal(source.client_id,2001);assert.equal(JSON.parse(source.payload_json).sourceClientId,2002);
 }finally{f.sql.close()}
});
test('cross-client attribution guards source identity, active clients, actor changes and batch rollback',async()=>{
 const f=fixture();try{
  const patch={kind:'QBO',action:'MAP_BATCH',sourceIds:[101,103],requestId:crypto.randomUUID()};
  const count=()=>f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type IN ('EVENT','METRIC')").get().n;
  f.sql.exec("CREATE TRIGGER fail_cross BEFORE INSERT ON campaign_records WHEN NEW.record_type='METRIC' AND json_extract(NEW.payload_json,'$.sourceId')=103 BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
  assert.equal((await f.call(A,ATL,'POST',patch)).status,409);assert.equal(count(),0);
  f.sql.exec('DROP TRIGGER fail_cross');
  f.beforeBatch(()=>f.sql.exec('UPDATE qbo_records SET client_id=2001 WHERE id=103'));
  assert.equal((await f.call(A,ATL,'POST',patch)).status,409);assert.equal(count(),0);
  f.sql.exec('UPDATE qbo_records SET client_id=2002 WHERE id=103');
  f.beforeBatch(()=>f.sql.exec('UPDATE user_registry SET operational_active=0 WHERE user_id=1'));
  assert.equal((await f.call(A,ATL,'POST',patch)).status,409);assert.equal(count(),0);
  f.sql.exec('UPDATE user_registry SET operational_active=1 WHERE user_id=1; UPDATE client_registry SET operational_active=0 WHERE client_id=2002');
  assert.equal((await f.call(A,ATL,'POST',patch)).status,400);assert.equal(count(),0);
 }finally{f.sql.close()}
});
