import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {prepareScheduledCreation,prepareWeeklyCreation,parseScheduleConfig,mutateSchedule,getScheduleDetail,readCoeScheduleRegister} from './campaign-scheduling-api-v2.ts';
import {localDate,businessDate,shiftBusiness} from './campaign-schedule-v2.ts';
import {dateShift} from './campaign-core.ts';
const foundation=readFileSync(new URL('../../../migrations/lynx-campaign-records-20261127.sql',import.meta.url),'utf8');
const evidence=readFileSync(new URL('../../../migrations/lynx-campaign-evidence-20261204.sql',import.meta.url),'utf8');
const PM={role:'pm',user_id:301},COE={role:'coe',user_id:101},OTHER={role:'coe',user_id:102};
const now=new Date().toISOString(),today=localDate(now),createdAt=new Date(Date.now()-86400000).toISOString(),processedAt=new Date(Date.now()-30000).toISOString();
const config={durationWeeks:2,researchStartDate:businessDate(today),priority:'NORMAL'};
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec("PRAGMA foreign_keys=ON; CREATE TABLE client_registry(client_id INTEGER PRIMARY KEY,operational_active INTEGER,display_name TEXT,account_key TEXT); CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY,primary_role_code TEXT,operational_active INTEGER,display_name TEXT); CREATE TABLE v_client_team_assignment_rows(client_id INTEGER,user_id INTEGER,responsibility TEXT,effective_to_utc TEXT,evidence_status TEXT); CREATE TABLE user_reporting_lines(user_id INTEGER,manager_user_id INTEGER,relation_scope TEXT,effective_to_utc TEXT,evidence_status TEXT); INSERT INTO client_registry VALUES(2001,1,'Alpha','alpha'),(2002,1,'Beta','beta'),(2003,1,'Other','other'); INSERT INTO user_registry VALUES(101,'COE',1,'Researcher'),(102,'COE',1,'Other researcher'),(201,'ATL',1,'ATL'),(301,'PM',1,'PM'); INSERT INTO v_client_team_assignment_rows VALUES(2001,101,'COE',NULL,'CURRENT_SOURCE_ONLY'),(2002,101,'COE',NULL,'CURRENT_SOURCE_ONLY'),(2003,102,'COE',NULL,'CURRENT_SOURCE_ONLY'),(2001,201,'ATL',NULL,'CURRENT_SOURCE_ONLY'),(2002,201,'ATL',NULL,'CURRENT_SOURCE_ONLY'),(2003,201,'ATL',NULL,'CURRENT_SOURCE_ONLY');");
 sql.exec(foundation);sql.exec(evidence);
 const statement=(query,args=[])=>({bind:(...next)=>statement(query,next),first:async()=>sql.prepare(query).get(...args)||null,all:async()=>({success:true,results:sql.prepare(query).all(...args)}),_run:()=>({meta:{changes:Number(sql.prepare(query).run(...args).changes)}})});
 let hook=null;
 const db={prepare:q=>statement(q),batch:async statements=>{if(hook){const f=hook;hook=null;f()}sql.exec('BEGIN');try{const r=statements.map(s=>s._run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
 const objects=new Map();
 const bucket={async put(k,b){if(objects.has(k))return null;objects.set(k,new TextEncoder().encode(b));return {key:k}},async get(k){const a=objects.get(k);return a?{size:a.length,arrayBuffer:async()=>a.slice().buffer}:null}};
 const book=(id,client,rows,at=processedAt)=>({canonical_workbook_id:id,client_id:client,processed_at:at,total_leads:rows,workbook_name:'Fixture '+id});
 let books=[book(1045,2001,180),book(1046,2001,170),book(1047,2001,20),book(1048,2002,350),book(1049,2001,350,'2020-01-01T00:00:00Z')];
 const env={CAMPAIGN_ARCHIVE_BUCKET:bucket,OPS_PILOT_SHARED_SECRET:'fixture-secret-0000000000000000000000',OPERATIONS_API:{fetch:async()=>Response.json({ok:true,sheets:books,total:books.length,scan_truncated:false})}};
 const root=id=>sql.prepare("SELECT * FROM campaign_records WHERE record_id=?").get(id);
 async function create(clientId,overrides={},actor=PM){
  const campaignId=clientId+'-01-12-2026',requestId=crypto.randomUUID();
  const input={clientId,campaignId,launchDate:shiftBusiness(today,10),requestId,createdAtUtc:createdAt,simulation:false,config,payload:{requestId,simulation:false,objective:'Fixture strategy',hypothesis:'Test',industry:'Power',geography:'US'},...overrides};
  const plan=overrides.fixed?await prepareWeeklyCreation(db,actor,{clientId,campaignId,launchDate:input.launchDate,createdAtUtc:input.createdAtUtc,durationWeeks:3,payload:input.payload}):await prepareScheduledCreation(db,env,actor,input);
  const insert=db.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,due_date,payload_json,created_by_user_id,created_at_utc) SELECT ?,?,?,'CAMPAIGN','Fixture',301,'DRAFT',?,?,301,? WHERE "+plan.guard.sql).bind(campaignId,campaignId,clientId,input.launchDate,plan.payload,createdAt,...plan.guard.params);
  const task=db.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,due_date,payload_json,created_by_user_id) VALUES(?,?,?,'TASK','Research',101,'PENDING',?, ?,301)").bind(campaignId+':TASK:LIST-01',campaignId,clientId,plan.cycle.deliveries[0].forecastDue?.date??null,JSON.stringify({taskCode:'LIST-01',responsibility:'COE'}));
  const tasks=overrides.fixed?['LIST-02','PREP-01','LAUNCH-01','REVIEW-01','REVIEW-02'].map(code=>db.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,due_date,payload_json,created_by_user_id) VALUES(?,?,?,'TASK',?,?,'PENDING',?,?,301)").bind(campaignId+':TASK:'+code,campaignId,clientId,code,code==='LIST-02'?201:301,today,JSON.stringify({taskCode:code,responsibility:code==='LIST-02'?'ATL':'PM'}))):[];
  await db.batch([insert,task,...tasks,...plan.statements]);return campaignId;
 }
 const detail=async(id,actor=PM)=>getScheduleDetail(db,actor,root(id));
 const gate=async(r,a,d,newLinkId)=>({guard:{sql:'1=1',params:[]},writes:g=>[db.prepare("UPDATE campaign_records SET status='COMPLETED',record_version=record_version+1 WHERE record_id=? AND status<>'COMPLETED' AND "+g.sql).bind(r.campaign_id+':TASK:LIST-01',...g.params)]});
 const change=async(id,actor,patch,verify=gate)=>{
  const d=await detail(id,actor),cycle=d.cycles.find(x=>x.cycle.cycleNumber===(patch.cycleNumber??1));
  const input={expectedVersion:cycle.recordVersion,cycleNumber:cycle.cycle.cycleNumber,requestId:crypto.randomUUID(),reason:'Fixture operation',...patch};
  const req=new Request('https://lynx.test/api/ops-campaigns/'+id+'/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  const r=await mutateSchedule(db,env,actor,root(id),req,verify);
  return {status:r.status,...await r.json()};
 };
 return {sql,db,root,create,detail,change,env,objects,gate,beforeBatch:f=>hook=f};
}
test('new campaign creation stores one primary cycle, private strategy and same-owner FCFS allocation',async()=>{
 const f=fixture();try{
  const a=await f.create(2001),b=await f.create(2002),c=await f.create(2003);
  const aa=(await f.detail(a)).cycles[0].cycle,bb=(await f.detail(b)).cycles[0].cycle,cc=(await f.detail(c)).cycles[0].cycle;
  assert.equal(aa.coeId,101);assert.equal(bb.coeId,101);assert.equal(cc.coeId,102);
  assert.equal(aa.deliveries[0].forecastDue.date,businessDate(today));
  assert.equal(bb.deliveries[0].forecastDue.date,shiftBusiness(today,1));
  assert.equal(cc.deliveries[0].forecastDue.date,aa.deliveries[0].forecastDue.date);
  assert.equal(f.objects.size,3);
  assert.equal(JSON.parse(f.root(a).payload_json).documentRefs.strategy.kind,'DIRECTION');
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='CAMPAIGN'").get().n,3);
  assert.equal(f.sql.prepare("PRAGMA table_info(campaign_records)").all().length,14);
  const work=await (await readCoeScheduleRegister(f.db,COE)).json();
  assert.deepEqual(work.rows.map(x=>x.cycle.campaignId).sort(),[a,b]);
  assert.equal((await readCoeScheduleRegister(f.db,PM)).status,403);
 }finally{f.sql.close()}
});
test('partial receipt, first-handoff gate, final receipt and additional workbook commit atomically',async()=>{
 const f=fixture();try{
  const id=await f.create(2001),d=(await f.detail(id)).cycles[0].cycle.deliveries[0];
  assert.equal((await f.change(id,OTHER,{action:'SUBMIT',deliveryId:d.id,workbookId:1045,complete:false})).status,403);
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:d.id,workbookId:1048,complete:false})).status,409);
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:d.id,workbookId:1045,complete:false})).status,200);
  const reject=async()=>{throw Error('Approval prerequisite missing')};
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:d.id,workbookId:1046,complete:true},reject)).status,409);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='METRIC'").get().n,1);
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:d.id,workbookId:1046,complete:true})).status,200);
  const finished=(await f.detail(id)).cycles[0].cycle.deliveries[0];
  assert.equal(finished.status,'COMPLETED');assert.equal(finished.submissions.length,2);
  assert.equal(f.root(id+':TASK:LIST-01').status,'COMPLETED');
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:d.id,workbookId:1047,complete:false})).status,200);
  const updated=(await f.detail(id)).cycles[0].cycle.deliveries[0];
  assert.equal(updated.actualCompletedAtUtc,finished.actualCompletedAtUtc);
  assert.equal(updated.submissions.length,3);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='METRIC' AND json_extract(payload_json,'$.initialHandoff')=1").get().n,2);
  const next=(await f.detail(id)).cycles[0].cycle.deliveries[1];
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:next.id,workbookId:1045,complete:true})).status,409);
 }finally{f.sql.close()}
});
test('older Cleaner workbooks of the campaign client are eligible; other clients never are',async()=>{
 for(const fixed of [false,true]){
  const f=fixture();try{
   const id=await f.create(2001,fixed?{fixed:true}:undefined);
   if(fixed)assert.equal((await f.change(id,PM,{action:'START'})).status,200);
   const d=(await f.detail(id)).cycles[0].cycle.deliveries[0];
   assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:d.id,workbookId:1048,complete:false})).status,409);
   assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:d.id,workbookId:1049,complete:false})).status,200);
   const after=(await f.detail(id)).cycles[0].cycle.deliveries[0];
   assert.deepEqual(after.submissions.map(r=>[r.workbookId,r.sourceCreatedAtUtc]),[[1049,'2020-01-01T00:00:00.000Z']]);
  }finally{f.sql.close()}
 }
});
test('extension preserves campaign identity; stale schedule guard rejects concurrent mutation',async()=>{
 const f=fixture();try{
  const id=await f.create(2001),d=(await f.detail(id)).cycles[0].cycle.deliveries[0];
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:d.id,workbookId:1045,complete:true})).status,200);
  f.sql.prepare("UPDATE campaign_records SET payload_json=json_set(payload_json,'$.actualLaunchDate',?),record_version=record_version+1,status='LIVE' WHERE record_id=?").run(today,id);
  const c=(await f.detail(id)).cycles[0].cycle;
  const extension={action:'EXTEND',durationWeeks:2,startDate:shiftBusiness(c.startDate,10)};
  assert.equal((await f.change(id,PM,extension)).status,409);
  const payload=JSON.parse(f.root(id).payload_json);
  payload.briefVersion=1;
  const r=payload.scheduleV2.reviews.find(r=>r.id.endsWith('REVIEW-02'));
  Object.assign(r,{status:'COMPLETED',decision:'RETAIN',briefVersion:1,actualCompletedAtUtc:now,reason:'Reviewed results'});
  f.sql.prepare("UPDATE campaign_records SET payload_json=?,record_version=record_version+1,status='IN_REVIEW' WHERE record_id=?").run(JSON.stringify(payload),id);
  assert.equal((await f.change(id,PM,extension)).status,200);
  assert.equal(f.root(id).status,'LIVE');
  assert.equal((await f.change(id,PM,extension)).status,409);
  const full=await f.detail(id);
  assert.equal(full.cycles.length,2);assert.equal(full.cycles[1].cycle.campaignId,id);
  assert.equal(full.cycles[1].cycle.coeId,101);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='CAMPAIGN'").get().n,1);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='DOCUMENT' AND json_extract(payload_json,'$.kind')='SCHEDULE_CYCLE'").get().n,1);
  const count=f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='EVENT'").get().n;
  f.beforeBatch(()=>f.sql.prepare("UPDATE campaign_records SET record_version=record_version+1 WHERE record_id=?").run(id));
  assert.equal((await f.change(id,PM,{action:'PRIORITY',cycleNumber:2,priority:'URGENT'})).status,409);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='EVENT'").get().n,count);
 }finally{f.sql.close()}
});
test('schedule config rejects unknown fields, excessive duration and invalid dates',()=>{
 assert.equal(parseScheduleConfig({...config,durationWeeks:0}),null);
 assert.equal(parseScheduleConfig({...config,durationWeeks:27}),null);
 assert.equal(parseScheduleConfig({...config,coeId:101}),null);
 assert.equal(parseScheduleConfig({...config,researchStartDate:'2026-02-30'}),null);
 assert.deepEqual(parseScheduleConfig(config),config);
});

test('pilot creation fails closed for missing or conflicting COE and ATL assignments',async()=>{
 const f=fixture();try{
  f.sql.prepare("DELETE FROM v_client_team_assignment_rows WHERE client_id=2001 AND responsibility='COE'").run();
  await assert.rejects(f.create(2001),/verified active COE/);
  f.sql.prepare("INSERT INTO v_client_team_assignment_rows VALUES(2001,101,'COE',NULL,'CURRENT_SOURCE_ONLY')").run();
  f.sql.prepare("DELETE FROM v_client_team_assignment_rows WHERE client_id=2001 AND responsibility='ATL'").run();
  await assert.rejects(f.create(2001),/verified active ATL/);
  assert.equal(f.objects.size,0);assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records").get().n,0);
 }finally{f.sql.close()}
});

test('verified portfolio collaborators can manage non-research schedule operations',async()=>{
 const f=fixture();try{
  f.sql.exec("INSERT INTO user_registry VALUES(202,'ATL',1,'Another ATL'),(203,'TL',1,'TL')");
  const atl={role:'atl',user_id:202},tl={role:'tl',user_id:203};
  const id=await f.create(2001);
  for(const actor of [atl,tl]){
   const d=await f.detail(id,actor);assert.equal(d.permissions.manage,true);assert.equal(d.permissions.submit,false);assert.equal(d.cycles[0].cycle.coeId,101);assert.equal(d.cycles[0].cycle.atlId,201);
   assert.equal((await f.change(id,actor,{action:'PRIORITY',priority:'URGENT'})).status,200);
  }
  assert.equal((await f.detail(id,PM)).permissions.manage,true);
  assert.equal((await f.change(id,PM,{action:'PRIORITY',priority:'URGENT'})).status,200);
  const d=(await f.detail(id)).cycles[0].cycle.deliveries[0];assert.equal((await f.change(id,tl,{action:'SUBMIT',deliveryId:d.id,workbookId:1045,complete:true})).status,403);
 }finally{f.sql.close()}
});

test('stop closes the campaign, cancels unfinished weekly deliveries and preserves completed evidence',async()=>{
 const f=fixture();try{
  const id=await f.create(2001),d=(await f.detail(id)).cycles[0].cycle.deliveries[0];
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:d.id,workbookId:1045,complete:true})).status,200);
  assert.equal((await f.change(id,PM,{action:'END'})).status,409);
  const payload=JSON.parse(f.root(id).payload_json);payload.actualLaunchDate=today;payload.briefVersion=1;
  const r=payload.scheduleV2.reviews.find(r=>r.id.endsWith('REVIEW-02'));Object.assign(r,{status:'COMPLETED',decision:'STOP',briefVersion:1,actualCompletedAtUtc:now,reason:'Reviewed commercial results'});
  f.sql.prepare("UPDATE campaign_records SET payload_json=?,record_version=record_version+1,status='IN_REVIEW' WHERE record_id=?").run(JSON.stringify(payload),id);
  assert.equal((await f.change(id,PM,{action:'END'})).status,200);
  assert.equal(f.root(id).status,'CLOSED');
  const c=(await f.detail(id)).cycles[0].cycle;assert.equal(c.deliveries[0].status,'COMPLETED');assert.equal(c.deliveries[0].submissions.length,1);assert.equal(c.deliveries[1].status,'CANCELLED');assert.equal(c.deliveries[1].forecastDue,null);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE record_type='METRIC'").get().n,1);
  assert.equal((await f.detail(id,PM)).permissions.manage,false);
 }finally{f.sql.close()}
});

test('standard weekly model: independent start, early and extra sheets, separate verification, extension and stop',async()=>{
 const f=fixture();try{
  const id=await f.create(2001,{fixed:true}),initial=(await f.detail(id)).cycles[0].cycle;
  assert.equal(initial.policy,'FIXED_WEEKLY');
  assert.equal(initial.deliveries.length,3);
  assert.deepEqual(initial.deliveries.map(d=>d.forecastDue.date),[6,13,20].map(days=>dateShift(localDate(createdAt),days)));
  await f.create(2002,{fixed:true});
  assert.deepEqual((await f.detail(id)).cycles[0].cycle,initial,'Other campaigns never reallocate fixed weekly commitments');
  assert.equal((await f.change(id,COE,{action:'START'})).status,403);
  assert.equal((await f.change(id,PM,{action:'START'})).status,200);
  assert.equal(f.root(id).status,'LIVE');
  assert.equal(f.root(id+':TASK:LAUNCH-01').status,'COMPLETED');
  assert.equal(f.root(id+':TASK:LIST-01').status,'PENDING');
  const startAudit=f.sql.prepare("SELECT payload_json FROM campaign_records WHERE campaign_id=? AND record_type='EVENT' AND json_extract(payload_json,'$.action')='CAMPAIGN_WEEKLY_START'").get(id);
  assert.ok(!JSON.parse(startAudit.payload_json).readinessWarnings.includes('Current initial workbook verification outstanding'),'no list approval for now');
  const active=(await f.detail(id)).cycles[0].cycle;
  assert.equal(active.actualLaunchDate,today);
  assert.deepEqual(active.reviews.map(r=>r.forecastDue),[dateShift(today,14),dateShift(today,21)]);
  const first=active.deliveries[0],future=active.deliveries[2];
  const map=(deliveryId,workbookId)=>({action:'SUBMIT',deliveryId,workbookId,complete:false});
  assert.equal((await f.change(id,OTHER,map(future.id,1045))).status,403);
  assert.equal((await f.change(id,COE,map(future.id,1048))).status,409);
  const version=(await f.detail(id)).cycles[0].recordVersion;
  const early={...map(future.id,1045),requestId:crypto.randomUUID(),expectedVersion:version};
  assert.equal((await f.change(id,COE,early)).status,200);
  const completed=(await f.detail(id)).cycles[0].cycle.deliveries[2];
  assert.equal(completed.status,'COMPLETED');assert.equal(completed.submissions.length,1);
  assert.equal(completed.submissions[0].verification,undefined);
  assert.equal(f.root(id+':TASK:LIST-01').status,'PENDING');
  assert.equal((await f.change(id,COE,early)).already,true);
  assert.equal((await f.change(id,COE,map(first.id,1045))).status,409);
  assert.equal((await f.change(id,COE,map(future.id,1046))).status,200);
  const added=(await f.detail(id)).cycles[0].cycle.deliveries[2];
  assert.equal(added.actualCompletedAtUtc,completed.actualCompletedAtUtc);
  assert.equal(added.submissions.length,2);
  const verify={action:'VERIFY',deliveryId:future.id,mappingRecordId:added.submissions[0].mappingRecordId,verification:'VERIFIED'};
  assert.equal((await f.change(id,COE,verify)).status,403);
  assert.equal((await f.change(id,PM,verify)).status,200);
  const checked=(await f.detail(id)).cycles[0].cycle.deliveries[2];
  assert.equal(checked.submissions[0].verification.actorId,301);
  assert.equal(checked.submissions[0].verification.assignedReviewerId,201);
  assert.equal(checked.submissions[1].verification,undefined);
  const links=()=>f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE campaign_id=? AND record_type='METRIC'").get(id).n;
  const events=()=>f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE campaign_id=? AND record_type='EVENT'").get(id).n;
  const prior=[links(),events()];
  f.beforeBatch(()=>f.sql.prepare("UPDATE campaign_records SET record_version=record_version+1 WHERE record_id=?").run(id));
  assert.equal((await f.change(id,COE,map(first.id,1047))).status,409);
  assert.deepEqual([links(),events()],prior,'Stale write cannot commit attribution or audit');
  assert.equal((await f.change(id,COE,map(first.id,1047))).status,200);
  assert.equal(f.root(id+':TASK:LIST-01').status,'COMPLETED');
  assert.equal(f.root(id+':TASK:LIST-02').status,'PENDING');
  const firstReceipt=(await f.detail(id)).cycles[0].cycle.deliveries[0].submissions[0];
  assert.equal((await f.change(id,PM,{action:'VERIFY',deliveryId:first.id,mappingRecordId:firstReceipt.mappingRecordId,verification:'VERIFIED'})).status,200);
  assert.equal(f.root(id+':TASK:LIST-02').status,'COMPLETED');
  assert.equal(JSON.parse(f.root(id+':TASK:LIST-02').payload_json).workflowReceipt.actorUserId,301);
  assert.equal((await f.change(id,PM,{action:'EXTEND',durationWeeks:2})).status,200);
  const extended=await f.detail(id);
  assert.equal(extended.cycles.length,2);
  assert.equal(extended.cycles[1].cycle.deliveries.length,2);
  assert.equal(extended.cycles[1].cycle.startDate,dateShift(today,21));
  assert.equal(extended.cycles[1].cycle.reviews.length,1);
  assert.equal(extended.cycles[0].cycle.reviews[0].status,'PENDING');
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE campaign_id=? AND record_type='TASK'").get(id).n,6);
  assert.equal((await f.change(id,PM,{action:'END',cycleNumber:2})).status,200);
  assert.equal(f.root(id).status,'CLOSED');
  const stopped=await f.detail(id);
  assert.equal(stopped.cycles[0].cycle.deliveries[0].status,'COMPLETED');
  assert.equal(stopped.cycles[0].cycle.deliveries[1].status,'CANCELLED');
  assert.equal(stopped.cycles[0].cycle.deliveries[2].submissions.length,2);
  assert.ok(stopped.cycles[1].cycle.deliveries.every(d=>d.status==='CANCELLED'));
  assert.equal(stopped.permissions.manage,false);
  assert.equal(links(),3);
 }finally{f.sql.close()}
});
test('legacy draft adoption is additive, guarded, replayable and leaves existing task evidence unchanged',async()=>{
 const f=fixture();try{
  const id='2001-01-12-2026',taskId=id+':TASK:PLAN-01';
  f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,due_date,payload_json,created_by_user_id,created_at_utc) VALUES(?,?,2001,'CAMPAIGN','Existing draft',301,'DRAFT',?,?,301,?)").run(id,id,today,JSON.stringify({briefVersion:1,objective:'Historical direction'}),createdAt);
  f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) VALUES(?,?,2001,'TASK','Planning',301,'COMPLETED',?,301)").run(taskId,id,JSON.stringify({taskCode:'PLAN-01',workflowReceipt:{actorUserId:301}}));
  const before=f.root(taskId),body={action:'ADOPT',expectedVersion:0,cycleNumber:1,requestId:crypto.randomUUID(),reason:'Use standard weekly model'};
  const submit=async(actor)=>mutateSchedule(f.db,f.env,actor,f.root(id),new Request('https://lynx.test/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),f.gate);
  assert.equal((await submit(COE)).status,403);
  assert.equal((await submit(PM)).status,200);
  assert.equal((await f.detail(id)).cycles[0].cycle.deliveries.length,3);
  assert.equal(f.root(id).status,'DRAFT');
  assert.equal(JSON.parse(f.root(id).payload_json).objective,'Historical direction');
  assert.deepEqual(f.root(taskId),before);
  assert.equal((await (await submit(PM)).json()).already,true);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM campaign_records WHERE campaign_id=? AND record_type='EVENT'").get(id).n,1);
 }finally{f.sql.close()}
});

test('weekly approval requires current Cleaner source; reject and replace without erasing historical COE credit',async()=>{
 const f=fixture();try{
  const id=await f.create(2001,{fixed:true}),first=(await f.detail(id)).cycles[0].cycle.deliveries[0];
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:first.id,workbookId:1045,complete:true})).status,200);
  const original=(await f.detail(id)).cycles[0].cycle.deliveries[0].submissions[0];
  const fetch=f.env.OPERATIONS_API.fetch;
  f.env.OPERATIONS_API.fetch=async(...args)=>{const body=await (await fetch(...args)).json();body.sheets=body.sheets.map(s=>s.canonical_workbook_id===1045?{...s,total_leads:s.total_leads+1}:s);return Response.json(body)};
  const verify={action:'VERIFY',deliveryId:first.id,mappingRecordId:original.mappingRecordId,verification:'VERIFIED'};
  assert.equal((await f.change(id,PM,verify)).status,409);
  assert.equal((await f.detail(id)).cycles[0].cycle.deliveries[0].submissions[0].verification,undefined);
  assert.equal((await f.change(id,PM,{...verify,verification:'REJECTED',reason:'Source no longer matches'})).status,200);
  assert.equal(f.root(id+':TASK:LIST-01').status,'COMPLETED','preserve earned submission credit');
  assert.equal(f.root(id+':TASK:LIST-02').status,'PENDING');
  f.env.OPERATIONS_API.fetch=fetch;
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:first.id,workbookId:1046,complete:true})).status,200);
  const replacement=(await f.detail(id)).cycles[0].cycle.deliveries[0].submissions[1];
  assert.equal((await f.change(id,PM,{...verify,mappingRecordId:replacement.mappingRecordId})).status,200);
  const final=(await f.detail(id)).cycles[0].cycle.deliveries[0];
  assert.equal(final.submissions[0].verification.status,'REJECTED');
  assert.equal(final.submissions[1].verification.status,'VERIFIED');
  assert.equal(f.root(id+':TASK:LIST-02').status,'COMPLETED');
 }finally{f.sql.close()}
});
test('fixed weekly review persists a supplied structured decision without coupling lifecycle',async()=>{
 const f=fixture();try{
  const id=await f.create(2001,{fixed:true});
  const payload=JSON.parse(f.root(id).payload_json);
  payload.actualLaunchDate=dateShift(today,-21);payload.scheduleV2.actualLaunchDate=payload.actualLaunchDate;
  const review=payload.scheduleV2.reviews.find(r=>r.id.endsWith('REVIEW-02'));review.forecastDue=today;
  f.sql.prepare("UPDATE campaign_records SET status='LIVE',payload_json=?,record_version=record_version+1 WHERE record_id=?").run(JSON.stringify(payload),id);
  assert.equal((await f.change(id,PM,{action:'REVIEW',reviewId:review.id,decision:'REFINE',reason:'Refine targeting based on recorded assessment'})).status,200);
  const result=(await f.detail(id)).cycles[0].cycle.reviews.find(r=>r.id===review.id);
  assert.equal(result.decision,'REFINE');assert.equal(result.status,'COMPLETED');
  assert.equal(f.root(id).status,'LIVE');
  const event=f.sql.prepare("SELECT payload_json FROM campaign_records WHERE campaign_id=? AND record_type='EVENT' AND json_extract(payload_json,'$.action')='CAMPAIGN_WEEKLY_REVIEW'").get(id);
  assert.equal(JSON.parse(event.payload_json).decision,'REFINE');
 }finally{f.sql.close()}
});

import {handleCampaignSlackBridge} from './campaign-api.ts';
test('canonical Slack snapshot follows weekly COE and ATL evidence, current assignment and closure',async()=>{
 const f=fixture();try{
  f.sql.exec("ALTER TABLE user_registry ADD COLUMN slack_member_id TEXT; CREATE TABLE org_people(member_id TEXT PRIMARY KEY,role TEXT,active INTEGER); CREATE TABLE lynx_otp_identities(slack_member_id TEXT PRIMARY KEY,active INTEGER);");
  const people=[[101,'U0000000101','COE'],[102,'U0000000102','COE'],[201,'U0000000201','ATL'],[301,'U0000000301','PM']];
  for(const [id,slack,role] of people){
   f.sql.prepare("UPDATE user_registry SET slack_member_id=? WHERE user_id=?").run(slack,id);
   f.sql.prepare("INSERT INTO org_people VALUES(?,?,1)").run(slack,role);
   f.sql.prepare("INSERT INTO lynx_otp_identities VALUES(?,1)").run(slack);
  }
  const id=await f.create(2001,{fixed:true}),secret='x'.repeat(48);
  const bridge={...f.env,LYNX_CAMPAIGNS_ENABLED:'true',LYNX_CAMPAIGN_SLACK_ENABLED:'true',LYNX_CAMPAIGN_SLACK_BRIDGE_TOKEN:secret,LYNX_CAMPAIGN_SLACK_ALLOWED_USERS:people.map(p=>p[1]).join(',')+',U0000000202',injcoedb:{...f.db,batch:async statements=>Promise.all(statements.map(s=>s.all()))}};
  const snap=async()=>{
   const response=await handleCampaignSlackBridge(new Request('https://lynx.test/api/internal/chuck-campaigns/v1/snapshot',{method:'POST',headers:{'content-type':'application/json','x-chuck-campaign-bridge':secret},body:JSON.stringify({campaignId:id})}),bridge);
   const body=await response.json();assert.equal(response.status,200,JSON.stringify(body));return body;
  };
  const first=(await f.detail(id)).cycles[0].cycle.deliveries[0];
  const initial=await snap();
  const reviewRows=s=>s.tasks.filter(t=>t.taskId.endsWith(':VERIFY'));
  const researchRows=s=>s.tasks.filter(t=>t.taskId.includes(':CYCLE:')&&!t.taskId.endsWith(':VERIFY'));
  assert.equal(researchRows(initial).length,3);assert.equal(reviewRows(initial).length,3);
  assert.ok(reviewRows(initial).every(t=>t.assigneeId===201&&!t.notify));
  assert.ok(!initial.tasks.some(t=>t.taskId===id+':TASK:LIST-02'));
  assert.equal((await f.change(id,COE,{action:'SUBMIT',deliveryId:first.id,workbookId:1045,complete:true})).status,200);
  const submitted=await snap();
  assert.equal(researchRows(submitted)[0].validatedComplete,true);
  assert.equal(researchRows(submitted)[0].statusLabel,'Submitted - review pending');
  assert.equal(reviewRows(submitted)[0].notify,true);assert.equal(reviewRows(submitted)[0].validatedComplete,false);
  const receipt=(await f.detail(id)).cycles[0].cycle.deliveries[0].submissions[0];
  assert.equal((await f.change(id,PM,{action:'VERIFY',deliveryId:first.id,mappingRecordId:receipt.mappingRecordId,verification:'VERIFIED'})).status,200);
  assert.equal(reviewRows(await snap())[0].validatedComplete,true);
  f.sql.exec("INSERT INTO user_registry(user_id,primary_role_code,operational_active,display_name,slack_member_id) VALUES(202,'ATL',1,'Replacement ATL','U0000000202'); INSERT INTO org_people VALUES('U0000000202','ATL',1); INSERT INTO lynx_otp_identities VALUES('U0000000202',1); UPDATE v_client_team_assignment_rows SET user_id=202 WHERE client_id=2001 AND responsibility='ATL';");
  assert.ok(reviewRows(await snap()).every(t=>t.assigneeId===202));
  f.sql.exec("UPDATE org_people SET active=0 WHERE member_id='U0000000202'");
  assert.equal(reviewRows(await snap()).length,0);
  assert.equal((await f.change(id,PM,{action:'END'})).status,200);
  const closed=await snap();assert.equal(closed.eligible,false);assert.deepEqual(closed.tasks,[]);
 }finally{f.sql.close()}
});

test('launch audit includes completed strategy and content without blocking independent start',async()=>{
 const f=fixture();try{
 const id=await f.create(2001,{fixed:true});
 for(const code of ['PLAN-01','PLAN-02','CONTENT-01','CONTENT-02']){
 const receipt={policyVersion:1,fingerprint:'a'.repeat(64),completedVersion:1};
 f.sql.prepare("INSERT INTO campaign_records(record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id,record_version) VALUES(?,?,2001,'TASK',?,301,'COMPLETED',?,301,1)").run(id+':TASK:'+code,id,code,JSON.stringify({taskCode:code,workflowReceipt:receipt}));
 }
 assert.equal((await f.change(id,PM,{action:'START'})).status,200);
 const event=f.sql.prepare("SELECT payload_json FROM campaign_records WHERE campaign_id=? AND record_type='EVENT' AND json_extract(payload_json,'$.action')='CAMPAIGN_WEEKLY_START'").get(id);
 const warnings=JSON.parse(event.payload_json).readinessWarnings;
 for(const title of ['Finalize campaign objective and hypothesis','Confirm ICP, industry and geography','Prepare campaign email copy','Prepare calling script'])assert.ok(!warnings.includes(title),title);
 assert.ok(!warnings.includes('Current initial workbook verification outstanding'),'no list approval for now');
 assert.equal(f.root(id).status,'LIVE');
 }finally{f.sql.close()}
});
