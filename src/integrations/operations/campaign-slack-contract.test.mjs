import test from 'node:test';
import assert from 'node:assert/strict';
import {SLACK_CAMPAIGN_PATH,slackCampaignAuthorized,slackPilotUser,isSlackCampaignCode,slackCampaignOpen,parseSlackTaskSubmission,slackCampaignUrl} from './campaign-slack-contract.ts';
import {handleCampaignSlackBridge} from './campaign-api.ts';
const token='x'.repeat(48),slackUserId='U123456789',campaignId='42-01-12-2026';
const env={LYNX_CAMPAIGN_SLACK_ENABLED:'true',LYNX_CAMPAIGN_SLACK_BRIDGE_TOKEN:token,LYNX_CAMPAIGN_SLACK_ALLOWED_USERS:slackUserId};
const req=(path='snapshot',body={},secret=token,method='POST')=>new Request('https://lynx.example'+SLACK_CAMPAIGN_PATH+path,{method,headers:{'content-type':'application/json','x-chuck-campaign-bridge':secret},...(method==='POST'?{body:JSON.stringify(body)}:{})});
const payload={campaignId,taskId:campaignId+':TASK:PREP-01',slackUserId,expectedTaskVersion:0,expectedRootVersion:1,requestId:'12345678-1234-1234-1234-123456789abc',action:'complete',reason:'Confirmed team training and readiness'};
test('bridge requires exact token, flag and method',()=>{
 assert.equal(slackCampaignAuthorized(req(),env),true);
 for(const e of [{...env,LYNX_CAMPAIGN_SLACK_ENABLED:'false'},{...env,LYNX_CAMPAIGN_SLACK_BRIDGE_TOKEN:'short'},{...env,LYNX_CAMPAIGN_SLACK_BRIDGE_TOKEN:undefined}])assert.equal(slackCampaignAuthorized(req(),e),false);
 assert.equal(slackCampaignAuthorized(req('snapshot',{},'z'.repeat(48)),env),false);
 assert.equal(slackCampaignAuthorized(req('snapshot',{},token,'GET'),env),false);
});
test('pilot allowlist is exact; COE preparation is projection-only',()=>{
 assert.equal(slackPilotUser(env,slackUserId),true);assert.equal(slackPilotUser(env,'U123456788'),false);
 assert.equal(isSlackCampaignCode('LIST-01'),true);assert.equal(isSlackCampaignCode('LIST-02'),true);
});
test('canonical submission parser rejects untrusted role, foreign ID, stale shape and invalid content',()=>{
 assert.deepEqual(parseSlackTaskSubmission(payload),payload);
 for(const bad of [{role:'PM'},{taskId:'43-01-12-2026:TASK:PREP-01'},{taskId:campaignId+':TASK:LIST-01'},{expectedTaskVersion:-1},{requestId:'replay'},{reason:''},{action:'content',content:[]}])assert.equal(parseSlackTaskSubmission({...payload,...bad}),null);
 const {reason,...base}=payload;
 assert.equal(parseSlackTaskSubmission({...base,action:'content',content:{opening:'example'}}),null);
 assert.equal(parseSlackTaskSubmission({...base,taskId:campaignId+':TASK:CONTENT-02',action:'content',content:{opening:'example'}})?.action,'content');
 assert.equal(parseSlackTaskSubmission({...payload,action:'block',actualLaunchDate:'2026-12-12'}),null);
});
test('campaign link enforces canonical client and does not accept arbitrary host',()=>{
 const u=new URL(slackCampaignUrl(42,campaignId));
 assert.equal(u.hostname,'lynx.injindiaops.workers.dev');assert.equal(u.searchParams.get('campaign'),campaignId);
 assert.throws(()=>slackCampaignUrl(43,campaignId));
});
test('bridge fails closed before accessing business data',async()=>{
 const db={prepare(){throw Error('must not touch D1')}};
 const full={...env,injcoedb:db,LYNX_CAMPAIGNS_ENABLED:'true'};
 assert.equal((await handleCampaignSlackBridge(req(),{...full,LYNX_CAMPAIGN_SLACK_ENABLED:'false'})).status,404);
 assert.equal((await handleCampaignSlackBridge(req('snapshot',{},'wrong'),full)).status,404);
 assert.equal((await handleCampaignSlackBridge(req('unknown'),full)).status,404);
 assert.equal((await handleCampaignSlackBridge(req('snapshot',{}),full)).status,400);
});

import {slackDeliveryRows,slackDeliveryReviewRows,slackWorkbookReceiptMatches} from './campaign-slack-deliveries.ts';
import {createWeeklyCycle,appendWeeklyWorkbook,verifyWeeklyWorkbook} from './campaign-schedule-v2.ts';
const cycle=createWeeklyCycle({campaignId,clientId:42,cycleNumber:1,coeId:7,atlId:8,pmId:9,createdAtUtc:'2026-12-12T00:00:00Z',startDate:'2026-12-14',durationWeeks:3,strategyVersion:1,plannedLaunchDate:'2026-12-18'});
test('all ordinary lifecycle states are projected, closed and archived are not',()=>{
 for(const s of ['DRAFT','PLANNING','PROSPECTING','LIVE','IN_REVIEW'])assert.equal(slackCampaignOpen(s),true);
 for(const s of ['CLOSED','ARCHIVED','UNKNOWN'])assert.equal(slackCampaignOpen(s),false);
});
test('COE dates are read from schedule and notification waits for release and targeting',()=>{
 const rows=slackDeliveryRows(cycle,4,'2026-12-14',false,()=>true);
 assert.equal(rows[0].taskId,cycle.deliveries[0].id);assert.equal(rows[0].startDate,'2026-12-14');assert.equal(rows[0].dueDate,'2026-12-20');
 assert.equal(rows[0].notify,false);assert.equal(rows[0].statusLabel,'Waiting for targeting');assert.equal(rows[0].mode,'LYNX_ONLY');
 const ready=slackDeliveryRows(cycle,4,'2026-12-14',true,()=>true);
 assert.equal(ready[0].notify,true);assert.equal(ready[1].notify,false);assert.equal(ready[1].statusLabel,'Scheduled');
});
test('submitted, verified and rejected weekly evidence stay distinct',()=>{
 const id=cycle.deliveries[0].id,mappingRecordId=campaignId+':METRIC:fixture';
 const receipt={workbookId:1,mappingRecordId,sourceCreatedAtUtc:'2026-12-14T00:00:00Z',submittedAtUtc:'2026-12-14T01:00:00Z',preparedRows:20,actorId:7};
 const submitted=appendWeeklyWorkbook(cycle,id,receipt);
 let row=slackDeliveryRows(submitted,5,'2026-12-14',true,()=>true)[0];assert.equal(row.validatedComplete,false);assert.equal(row.status,'AWAITING_APPROVAL');assert.equal(row.statusLabel,'Submitted - review pending');
 const verified=verifyWeeklyWorkbook(submitted,id,mappingRecordId,{status:'VERIFIED',actorId:8,assignedReviewerId:8,atUtc:'2026-12-14T02:00:00Z',reason:'Verified'});
 row=slackDeliveryRows(verified,6,'2026-12-14',true,()=>true)[0];assert.equal(row.statusLabel,'Verified');
 const rejected=verifyWeeklyWorkbook(submitted,id,mappingRecordId,{status:'REJECTED',actorId:8,assignedReviewerId:8,atUtc:'2026-12-14T02:00:00Z',reason:'Rejected'});
 row=slackDeliveryRows(rejected,6,'2026-12-14',true,()=>true)[0];assert.equal(row.validatedComplete,false);assert.equal(row.status,'BLOCKED');
});
test('catalog requires authenticated keyset cursor and returns bounded page',async()=>{
 const ids=['1-01-12-2026','2-01-12-2026','3-01-12-2026','4-01-12-2026','5-01-12-2026','6-01-12-2026'];
 const db={prepare(sql){assert.match(sql,/LIMIT 6/);return {bind(after){assert.equal(after,'');return {all:async()=>({success:true,results:ids.map(campaign_id=>({campaign_id}))})}}}}};
 const full={...env,injcoedb:db,LYNX_CAMPAIGNS_ENABLED:'true'};
 const r=await handleCampaignSlackBridge(req('catalog',{after:''}),full);assert.equal(r.status,200);const b=await r.json();assert.deepEqual(b.campaignIds,ids.slice(0,5));assert.equal(b.next,ids[4]);
 assert.equal((await handleCampaignSlackBridge(req('catalog',{after:'invalid'}),full)).status,400);
});
test('resume requests cannot contain launch or decision data and research has no Slack submit contract',()=>{
 assert.equal(parseSlackTaskSubmission({...payload,action:'resume'})?.action,'resume');
 assert.equal(parseSlackTaskSubmission({...payload,action:'resume',actualLaunchDate:'2026-12-14'}),null);
 assert.equal(parseSlackTaskSubmission({...payload,taskId:campaignId+':CYCLE:0001:SHEET:01'}),null);
 assert.equal(parseSlackTaskSubmission({...payload,taskId:campaignId+':TASK:LIST-01'}),null);
});

test('strict task contract rejects coerced actions, foreign fields and invalid dates',()=>{
 for(const action of [['complete'],{toString:()=> 'complete'},42,true,null])assert.equal(parseSlackTaskSubmission({...payload,action}),null);
 assert.equal(parseSlackTaskSubmission({...payload,taskId:campaignId+':TASK:CONTENT-01'}),null);
 assert.equal(parseSlackTaskSubmission({...payload,actualLaunchDate:'2026-12-14'}),null);
 assert.equal(parseSlackTaskSubmission({...payload,decision:'RETAIN'}),null);
 const launch={...payload,taskId:campaignId+':TASK:LAUNCH-01'};
 assert.equal(parseSlackTaskSubmission(launch),null);
 assert.equal(parseSlackTaskSubmission({...launch,actualLaunchDate:'2026-02-31'}),null);
 assert.equal(parseSlackTaskSubmission({...launch,actualLaunchDate:'2026-12-14'})?.action,'complete');
 assert.equal(parseSlackTaskSubmission({...payload,taskId:campaignId+':TASK:REVIEW-02',decision:'UNKNOWN'}),null);
 assert.equal(parseSlackTaskSubmission({...payload,taskId:campaignId+':TASK:REVIEW-02',decision:'REFINE'})?.decision,'REFINE');
});
test('scheduled receipt requires exact active mapping, delivery, source timestamp and row count',()=>{
 const delivery=cycle.deliveries[0];
 const receipt={workbookId:1,mappingRecordId:campaignId+':METRIC:fixture',sourceCreatedAtUtc:'2026-12-14T00:00:00Z',submittedAtUtc:'2026-12-14T01:00:00Z',preparedRows:20,actorId:7};
 const mapping={evidenceKind:'WORKBOOK',sourceId:1,deliveryId:delivery.id,cycleNumber:1,preparedRows:20,processedAtUtc:receipt.sourceCreatedAtUtc,simulation:false};
 const source={preparedRows:20,processedAtUtc:receipt.sourceCreatedAtUtc};
 assert.equal(slackWorkbookReceiptMatches(receipt,delivery,cycle,mapping,source),true);
 for(const bad of [{sourceId:2},{deliveryId:'other'},{cycleNumber:2},{preparedRows:1},{processedAtUtc:'incorrect'},{simulation:true}])assert.equal(slackWorkbookReceiptMatches(receipt,delivery,cycle,{...mapping,...bad},source),false);
 assert.equal(slackWorkbookReceiptMatches(receipt,delivery,cycle,undefined,source),false);
 assert.equal(slackWorkbookReceiptMatches(receipt,delivery,cycle,mapping,undefined),false);
 const submitted=appendWeeklyWorkbook(cycle,delivery.id,receipt);
 let row=slackDeliveryRows(submitted,5,'2026-12-14',true,()=>false)[0];
 assert.equal(row.validatedComplete,false);assert.equal(row.statusLabel,'Evidence changed - use LYNX');
 row=slackDeliveryRows(submitted,5,'2026-12-14',true,()=>true,false)[0];
 assert.equal(row.validatedComplete,false);assert.equal(row.statusLabel,'Evidence unavailable - use LYNX');
 const verified=verifyWeeklyWorkbook(submitted,delivery.id,receipt.mappingRecordId,{status:'VERIFIED',actorId:8,assignedReviewerId:8,atUtc:'2026-12-14T02:00:00Z',reason:'Verified'});
 const mixed=appendWeeklyWorkbook(verified,delivery.id,{...receipt,workbookId:2,mappingRecordId:campaignId+':METRIC:fixture2'});
 assert.equal(slackDeliveryRows(mixed,6,'2026-12-14',true,()=>true)[0].statusLabel,'Submitted - review pending');
});

test('every fixed weekly delivery has one independent ATL verification task, no duplicate IDs',()=>{
 const before=slackDeliveryReviewRows(cycle,4,'2026-12-14',true,()=>true);
 assert.equal(before.length,3);assert.equal(new Set(before.map(r=>r.taskId)).size,3);
 assert.ok(before.every(r=>r.taskCode==='LIST-02'&&r.mode==='LYNX_ONLY'&&!r.validatedComplete&&!r.notify));
 const id=cycle.deliveries[1].id,mappingRecordId=campaignId+':METRIC:review-test';
 const receipt={workbookId:9,mappingRecordId,sourceCreatedAtUtc:'2026-12-21T00:00:00Z',submittedAtUtc:'2026-12-21T01:00:00Z',preparedRows:20,actorId:7};
 const submitted=appendWeeklyWorkbook(cycle,id,receipt);
 const reviewing=slackDeliveryReviewRows(submitted,5,'2026-12-21',true,()=>true);
 assert.equal(reviewing[1].taskId,id+':VERIFY');assert.equal(reviewing[1].status,'AWAITING_APPROVAL');assert.equal(reviewing[1].notify,true);
 assert.equal(reviewing[0].notify,false);assert.equal(reviewing[2].notify,false);
 const verified=verifyWeeklyWorkbook(submitted,id,mappingRecordId,{status:'VERIFIED',actorId:8,assignedReviewerId:8,atUtc:'2026-12-21T02:00:00Z',reason:'Verified'});
 assert.equal(slackDeliveryReviewRows(verified,6,'2026-12-21',true,()=>true)[1].validatedComplete,true);
 assert.equal(slackDeliveryRows(verified,6,'2026-12-21',true,()=>true)[1].validatedComplete,true);
 const rejected=verifyWeeklyWorkbook(submitted,id,mappingRecordId,{status:'REJECTED',actorId:8,assignedReviewerId:8,atUtc:'2026-12-21T02:00:00Z',reason:'Rejected'});
 assert.equal(slackDeliveryRows(rejected,6,'2026-12-21',true,()=>true)[1].notify,true);
 assert.equal(slackDeliveryRows(rejected,6,'2026-12-21',true,()=>true)[1].statusLabel,'Rejected - correction required');
 assert.equal(slackDeliveryReviewRows(rejected,6,'2026-12-21',true,()=>true)[1].statusLabel,'Waiting for corrected workbook');
 const replacement=appendWeeklyWorkbook(rejected,id,{...receipt,workbookId:10,mappingRecordId:campaignId+':METRIC:replacement'});
 const corrected=verifyWeeklyWorkbook(replacement,id,campaignId+':METRIC:replacement',{status:'VERIFIED',actorId:8,assignedReviewerId:8,atUtc:'2026-12-21T03:00:00Z',reason:'Corrected'});
 assert.equal(slackDeliveryRows(corrected,8,'2026-12-21',true,()=>true)[1].validatedComplete,true);
 assert.equal(slackDeliveryReviewRows(corrected,8,'2026-12-21',true,()=>false)[1].validatedComplete,false);
 assert.equal(corrected.deliveries[1].submissions[0].verification.status,'REJECTED','retain rejected history');
});
