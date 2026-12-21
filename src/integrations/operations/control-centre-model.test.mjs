import test from 'node:test'
import assert from 'node:assert/strict'
import {accountPriority,projectMonth,sdrRisks,coachingHint,planVsActual,meetingQuality,narrowControl,workingDaysSince,weekdaysBetween,firstCallIstMinutes} from '../../features/prototype/control-centre-model.ts'
import {CONTROL_THRESHOLDS,DEFINITIONS} from '../../features/prototype/control-centre-thresholds.ts'

const base={sagiFrom:'2026-12-01',costUnit:'SuperAGI credits',callsAvailable:true,calls:[],lastCall:{},hours:[],missedInbound:[],unattributed:[],dispositions:[],freshness:null,plansAvailable:true,planned:[],todayPlan:[],defaultCapacity:350,capacity:{},clientTargets:{},lastQbo:{},campaigns:{},coeAvailable:true,coe:{},unmappedWorkbooks:0,meetings:[]}

test('account priority follows the configured order against the client target and projection',()=>{
 assert.equal(accountPriority(8,8,null),'Achieved')
 assert.equal(accountPriority(1,8,20),'Critical')
 assert.equal(accountPriority(3,8,9),'High')
 assert.equal(accountPriority(5,8,7.2),'Watch')
 assert.equal(accountPriority(5,8,9.1),'On track')
 assert.equal(accountPriority(5,null,9),'No target')
 assert.equal(weekdaysBetween('2026-12-01','2026-12-21'),15)
 assert.equal(projectMonth(203,'2026-12-01','2026-12-21','2026-12-21'),Math.round(203/15*23*10)/10)
 assert.equal(projectMonth(203,'2026-12-01','2026-12-20','2026-12-21'),null,'only month-to-date periods are projected')
 assert.ok(DEFINITIONS.Critical.includes(String(CONTROL_THRESHOLDS.account.criticalMaxQbos)))
})

test('SDR risk types and coaching hints use the preview thresholds; an SDR can carry several risks',()=>{
 const s={sdr:1,calls:3000,connected:600,conversations:50,talk:0,days:12,qbos:2,tlRatings:[2,2,3],shows:1,resolved:3}
 assert.deepEqual(sdrRisks(s,'2026-12-15','2026-12-21').sort(),['lowConnect','lowRating','lowYield','noRecentCalls'])
 assert.deepEqual(sdrRisks({...s,qbos:0},'2026-12-21','2026-12-21').sort(),['lowConnect','lowRating','lowYield','noQbos'])
 assert.equal(workingDaysSince('2026-12-18','2026-12-21'),1,'Friday to Monday is one working day')
 assert.equal(coachingHint({...s,qbos:0}).theme,'Discovery & closing')
 assert.equal(coachingHint(s).theme,'Targeting & data')
 assert.equal(coachingHint({...s,connected:1500,conversations:100}).theme,'Opening & engagement')
 assert.equal(coachingHint({...s,connected:1500,conversations:300,qbos:2}).theme,'Discovery & closing')
 assert.equal(coachingHint({...s,connected:1500,conversations:300,qbos:5}).theme,'Conversion coaching')
 assert.equal(coachingHint({...s,calls:0,connected:0}).theme,'Coverage check')
 assert.equal(coachingHint({...s,calls:500,connected:200,qbos:1,resolved:0}).theme,'Limited sample')
 assert.equal(coachingHint({...s,connected:1500,conversations:300,qbos:9,resolved:0}).theme,'Peer benchmark')
})

test('planned vs actual uses the plan as it stood each day and flags calls outside any plan',()=>{
 const c={...base,planned:[{sdr:1,client:10,day:'2026-12-14',calls:100,atl:5},{sdr:1,client:10,day:'2026-12-15',calls:50,atl:5},{sdr:2,client:20,day:'2026-12-15',calls:30,atl:5}],
  calls:[{sdr:1,day:'2026-12-14',client:10,atl:5,calls:80,connected:30,conversations:5,talk:0,cost:0,outbound:80,first:null},{sdr:1,day:'2026-12-15',client:20,atl:5,calls:40,connected:10,conversations:1,talk:0,cost:0,outbound:40,first:null}]}
 const pairs=planVsActual({...c,calls:[...c.calls,{sdr:1,day:'2026-12-08',client:10,atl:5,calls:70,connected:0,conversations:0,talk:0,cost:0,outbound:70,first:null}]})
 const planned=pairs.find(p=>p.client===10),outside=pairs.find(p=>p.client===20&&p.sdr===1)
 assert.deepEqual([planned.planned,planned.plannedDays,planned.actual,planned.outside],[150,2,80,false])
 assert.deepEqual([outside.planned,outside.actual,outside.outsideCalls,outside.outside],[0,0,40,true])
 assert.equal(planned.outsideCalls,0,'calls before the client’s first recorded plan are not outside the plan')
})

test('meeting quality matches the Meeting register: resolved show rate, attendance, confirmation, lead time',()=>{
 const m=(outcome,confirmed,lead)=>({day:'2026-12-10',sdr:1,atl:5,client:10,outcome,confirmed,lead,tasksDone:1,tasksSkipped:0,tasksPlanned:1})
 const q=meetingQuality([m('Show',true,3),m('Show',false,10),m('No Show',false,1),m('Rescheduled',false,null),m('Pending / other',false,20),{...m('Show',true,2),day:'2026-11-30'}],'2026-12-01','2026-12-21')
 assert.deepEqual([q.scheduled,q.shows,q.noShows,q.rescheduled,q.pending],[5,2,1,1,1])
 assert.equal(q.showRate,66.7);assert.equal(q.attendance,40)
 assert.equal(q.confirmedShowRate,100);assert.equal(q.unconfirmedShowRate,50)
 assert.equal(q.medianLead,10);assert.deepEqual(q.tasks,{done:5,skipped:0,planned:5})
})

test('page ATL filter narrows Control Centre rows by each row’s dated ATL',()=>{
 const c={...base,calls:[{sdr:1,day:'2026-12-08',client:10,atl:4,calls:10,connected:1,conversations:0,talk:0,cost:0,outbound:10,first:null},{sdr:1,day:'2026-12-14',client:10,atl:5,calls:20,connected:2,conversations:0,talk:0,cost:0,outbound:20,first:null},{sdr:2,day:'2026-12-14',client:11,atl:null,calls:5,connected:0,conversations:0,talk:0,cost:0,outbound:5,first:null}],missedInbound:[{client:10,missed:3,calledBack:1},{client:11,missed:2,calledBack:0}]}
 assert.deepEqual(narrowControl(c,'',new Set()).calls,c.calls,'All ATLs keeps every row')
 assert.deepEqual(narrowControl(c,5,new Set([10])).calls.map(r=>r.calls),[20],'mover: only the days under ATL 5')
 assert.deepEqual(narrowControl(c,4,new Set([10])).calls.map(r=>r.calls),[10])
 assert.deepEqual(narrowControl(c,'unassigned',new Set([11])).calls.map(r=>r.sdr),[2])
 assert.deepEqual(narrowControl(c,5,new Set([10])).missedInbound.map(r=>r.client),[10])
 assert.equal(firstCallIstMinutes([{sdr:1,day:'2026-12-21',client:10,atl:5,calls:1,connected:0,conversations:0,talk:0,cost:0,outbound:1,first:'2026-12-21T13:05:00.000Z'}],1,'2026-12-21'),18*60+35)
})
