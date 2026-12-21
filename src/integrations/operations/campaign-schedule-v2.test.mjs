import assert from 'node:assert/strict';
import test from 'node:test';
import {businessDate,shiftBusiness,businessDifference,localDate,createCycle,extendCycle,cycleRecordId,planCycles,submitWorkbook,preparedRows,delayWorkingDays} from './campaign-schedule-v2.ts';

const base={campaignId:'2001-01-12-2026',cycleNumber:1,clientId:2001,coeId:101,atlId:201,pmId:301,createdAtUtc:'2026-12-07T03:00:00Z',startDate:'2026-12-07',durationWeeks:2,strategyVersion:1};
const make=(overrides={})=>createCycle({...base,...overrides});
const another=(id,overrides={})=>make({campaignId:id+'-01-12-2026',clientId:id,...overrides});
const plan=(cycles,today='2026-12-07')=>planCycles(cycles,today);
const receipt=(cycle,book,rows,at='2026-12-07T12:30:00Z')=>({workbookId:book,mappingRecordId:cycle.campaignId+':METRIC:EVIDENCE:'+book,preparedRows:rows,sourceCreatedAtUtc:'2026-12-07T05:00:00Z',submittedAtUtc:at,actorId:101});

test('IST business-day arithmetic excludes weekends in either direction',()=>{
 assert.equal(businessDate('2026-12-12'),'2026-12-14');
 assert.equal(shiftBusiness('2026-12-11',1),'2026-12-14');
 assert.equal(shiftBusiness('2026-12-14',-1),'2026-12-11');
 assert.equal(businessDifference('2026-12-11','2026-12-15'),2);
 assert.equal(businessDifference('2026-12-15','2026-12-11'),-2);
 assert.equal(localDate('2026-12-07T20:00:00Z'),'2026-12-08');
 assert.throws(()=>businessDate('2026-02-30'));
});
test('same COE receives FCFS days; different COE works in parallel; recurrence survives',()=>{
 const a=make(),b=another(2002,{createdAtUtc:'2026-12-07T03:01:00Z'}),c=another(2003,{coeId:102});
 const r=plan([b,c,a]);
 const [bb,cc,aa]=r.cycles;
 assert.equal(aa.deliveries[0].forecastDue.date,'2026-12-07');
 assert.equal(bb.deliveries[0].forecastDue.date,'2026-12-08');
 assert.equal(cc.deliveries[0].forecastDue.date,'2026-12-07');
 assert.equal(aa.deliveries[1].forecastDue.date,'2026-12-14');
 assert.equal(bb.deliveries[1].forecastDue.date,'2026-12-15');
 assert.deepEqual(r.capacityAlerts,[]);
 assert.equal(a.deliveries[0].forecastDue,null,'pure planning never mutates input');
 assert.deepEqual(plan(r.cycles).cycles,r.cycles,'replanning same snapshot is stable');
});
test('urgent work moves forecast, not original commitment; in-progress work remains first',()=>{
 const a=plan([make()]).cycles[0];
 const b=another(2002,{priority:'URGENT',createdAtUtc:'2026-12-07T04:00:00Z'});
 const r=plan([a,b]);
 assert.equal(r.cycles[0].deliveries[0].originalDue.date,'2026-12-07');
 assert.equal(r.cycles[0].deliveries[0].forecastDue.date,'2026-12-08');
 assert.equal(r.cycles[1].deliveries[0].forecastDue.date,'2026-12-07');
 const running=structuredClone(a);running.deliveries[0].status='IN_PROGRESS';
 assert.equal(plan([running,b]).cycles[0].deliveries[0].forecastDue.date,'2026-12-07');
});
test('work released later does not occupy earlier free capacity',()=>{
 const a=make(),b=another(2002,{priority:'URGENT',startDate:'2026-12-09'});
 const r=plan([a,b]);
 assert.equal(r.cycles[0].deliveries[0].forecastDue.date,'2026-12-07');
 assert.equal(r.cycles[1].deliveries[0].forecastDue.date,'2026-12-09');
});
test('six weekly sheets produce capacity alerts and no overlapping days',()=>{
 const r=plan(Array.from({length:6},(_,i)=>another(2001+i,{durationWeeks:2})));
 assert.ok(r.capacityAlerts.some(x=>x.requiredSlots===12&&x.availableSlots===10));
 const days=r.cycles.flatMap(c=>c.deliveries.map(d=>d.forecastDue.date));
 assert.equal(new Set(days).size,days.length);
 assert.ok(r.atRisk.length>0);
});
test('late delivery moves dependent review by two working days and preserves committed dates',()=>{
 const a=make({reviews:[{key:'PERFORMANCE',week:1,due:'2026-12-22'}]});
 const original=plan([a]).cycles[0],id=original.deliveries[0].id;
 const finished=submitWorkbook(original,id,receipt(original,1045,350,'2026-12-09T12:30:00Z'),true);
 const updated=plan([finished],'2026-12-09').cycles[0];
 assert.equal(delayWorkingDays(updated.deliveries[0]),2);
 assert.equal(updated.reviews[0].originalDue,'2026-12-22');
 assert.equal(updated.reviews[0].forecastDue,'2026-12-24');
 assert.deepEqual(updated.deliveries[0],finished.deliveries[0]);
});
test('early delivery advances dependency by working days; completed reviews freeze',()=>{
 const a=plan([make({startDate:'2026-12-09',reviews:[{key:'PERFORMANCE',week:1,due:'2026-12-24'}]})]).cycles[0];
 const completed=submitWorkbook(a,a.deliveries[0].id,receipt(a,1045,350),true);
 const r=plan([completed]).cycles[0];
 assert.equal(r.reviews[0].forecastDue,'2026-12-22');
 const frozen=structuredClone(r);frozen.reviews[0].status='COMPLETED';frozen.reviews[0].actualCompletedAtUtc='2026-12-22T12:00:00Z';
 assert.deepEqual(plan([frozen],'2026-12-23').cycles[0].reviews[0],frozen.reviews[0]);
});
test('partial receipts, shortfall accountability, and additional workbook preserve completion',()=>{
 const a=plan([make()]).cycles[0],id=a.deliveries[0].id;
 const partial=submitWorkbook(a,id,receipt(a,1045,180),false);
 assert.equal(partial.deliveries[0].status,'IN_PROGRESS');
 assert.throws(()=>submitWorkbook(partial,id,receipt(a,1046,100),true),/benchmark/);
 const done=submitWorkbook(partial,id,receipt(a,1046,100),true,'Only qualified market contacts remain');
 assert.equal(preparedRows(done.deliveries[0]),280);
 const added=submitWorkbook(done,id,receipt(a,1047,80,'2026-12-08T11:00:00Z'),true);
 assert.equal(preparedRows(added.deliveries[0]),360);
 assert.equal(added.deliveries[0].actualCompletedAtUtc,done.deliveries[0].actualCompletedAtUtc);
 assert.equal(added.deliveries[0].reason,done.deliveries[0].reason);
 assert.equal(added.deliveries[1].status,'PENDING');
 assert.throws(()=>submitWorkbook(added,added.deliveries[1].id,receipt(a,1045,180),true),/already attributed/);
 const older=submitWorkbook(a,id,{...receipt(a,1048,350),sourceCreatedAtUtc:'2026-12-06T12:00:00Z'},true);
 assert.equal(older.deliveries[0].submissions[0].workbookId,1048);
 assert.throws(()=>submitWorkbook(a,id,{...receipt(a,1049,350),sourceCreatedAtUtc:'2026-12-31T12:00:00Z',submittedAtUtc:'2026-12-30T12:00:00Z'},true),/Invalid source timestamp/);
});
test('extensions reuse identity and strategy, add only new deliveries, reject overlap',()=>{
 const a=plan([make()]).cycles[0];
 const ext=extendCycle(a,{createdAtUtc:'2026-12-18T03:00:00Z',startDate:'2026-12-21',durationWeeks:3});
 assert.equal(ext.campaignId,a.campaignId);
 assert.equal(ext.coeId,a.coeId);
 assert.equal(ext.strategyVersion,a.strategyVersion);
 assert.equal(ext.cycleNumber,2);
 assert.equal(ext.deliveries.length,3);
 assert.ok(ext.deliveries.every(d=>d.submissions.length===0&&d.status==='PENDING'));
 assert.equal(cycleRecordId(a),a.campaignId);
 assert.equal(cycleRecordId(ext),a.campaignId+':DOCUMENT:SCHEDULE_CYCLE:0002');
 assert.throws(()=>extendCycle(a,{createdAtUtc:'2026-12-18T03:00:00Z',startDate:'2026-12-18',durationWeeks:3}),/overlaps/);
});
test('unassigned and paused work does not create false schedules',()=>{
 const a=make({coeId:null}),b=another(2002);b.state='PAUSED';
 const r=plan([a,b]);
 assert.equal(r.unassigned.length,2);
 assert.ok(r.cycles.every(c=>c.deliveries.every(d=>d.forecastDue===null)));
});
test('half-day configuration supports future productivity improvements',()=>{
 const r=plan([make({effortSlots:1}),another(2002,{effortSlots:1})]);
 assert.equal(r.cycles[0].deliveries[0].forecastDue.half,0);
 assert.equal(r.cycles[1].deliveries[0].forecastDue.half,1);
 assert.equal(r.cycles[1].deliveries[0].forecastDue.date,'2026-12-07');
});
