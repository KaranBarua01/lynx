import test from 'node:test'
import assert from 'node:assert/strict'
import {datedMembership,scopeRecordsByDate,recordDay} from '../../features/prototype/dated-membership.ts'
import {organizationLeaderboard} from '../../features/prototype/story-simple-model.ts'
import {ROLES,periodScope,production} from '../../features/prototype/role-model.ts'

// TL 10 > ATL 20, ATL 21. SDR 30 leaves on 21 Dec (role and line end 12:45 UTC), SDR 31 stays,
// SDR 32 moves from ATL 21 to ATL 20 on 10 Dec at 09:00 UTC.
const EXIT='2026-12-21T12:45:00.000Z',MOVE='2026-12-10T09:00:00.000Z'
const role=(user_id,r,name,from=null,to=null)=>({user_id,display_name:name,role:r,team:'SDR',slack_member_id:'U'+user_id,from,to})
const line=(user_id,manager_user_id,relation_scope,from=null,to=null)=>({user_id,manager_user_id,relation_scope,from,to})
const roles=[role(10,'TL','Tara'),role(20,'ATL','Bea'),role(21,'ATL','Ravi'),role(30,'SDR','Leaver',null,EXIT),role(31,'SDR','Stayer'),role(32,'SDR','Mover')]
const lines=[line(20,10,'ATL_TL'),line(21,10,'ATL_TL'),line(30,20,'SDR_ATL',null,EXIT),line(31,20,'SDR_ATL'),line(32,21,'SDR_ATL',null,MOVE),line(32,20,'SDR_ATL',MOVE)]
const m=()=>datedMembership(roles,lines,['SDR'])
const qbo=(response_id,sdr_user_id,booked_date,extra={})=>({response_id,client_id:1,qbo:'NDA',booked_date,achievement_date:booked_date,eligible:1,approval:'Not applicable',approval_status:'APPROVED',sdr_evidence:'RECORDED',sdr_user_id,...extra})

test('a leaver is in the team on every past day and gone from the exit day; a mover splits by date',()=>{
 const d=m()
 assert.deepEqual(d.scopeOn('2026-12-20','ATL',20).sdrs.sort(),[30,31,32])
 assert.deepEqual(d.scopeOn('2026-12-21','ATL',20).sdrs.sort(),[31,32])
 assert.deepEqual(d.scopeOn('2026-12-09','ATL',21).sdrs,[32])
 assert.deepEqual(d.scopeOn('2026-12-10','ATL',21).sdrs,[])
 assert.equal(d.managerOn(32,'SDR_ATL','ATL','2026-12-09'),21)
 assert.equal(d.managerOn(32,'SDR_ATL','ATL','2026-12-10'),20)
 assert.equal(d.managerOn(30,'SDR_ATL','ATL','2026-12-21'),null)
 const period=d.scopeForDays(['2026-12-01','2026-12-21'],'TL',10)
 assert.deepEqual(period.sdrs.sort(),[30,31,32]);assert.equal(period.sdrAtl[32],20)
 assert.deepEqual(d.peopleForDays(['2026-12-22']).map(p=>p.user_id).sort(),[10,20,21,31,32])
 assert.equal(recordDay({booked_date:'2026-12-05',achievement_date:'2026-12-09'}),'2026-12-05')
 assert.equal(recordDay({booked:null,meeting_date:'2026-12-15'}),'2026-12-15')
})

test('conflict lines are ignored, or block the relation when a view fails closed',()=>{
 const withConflict=[...lines,{...line(31,21,'SDR_ATL'),conflict:true}]
 assert.ok(datedMembership(roles,withConflict,['SDR']).scopeOn('2026-12-17','ATL',20).sdrs.includes(31))
 assert.ok(!datedMembership(roles,withConflict,['SDR'],{conflictsBlock:true}).scopeOn('2026-12-17','ATL',20).sdrs.includes(31))
})

test('SDR Management: records are kept by their own date and stamped with that date\'s ATL',()=>{
 const records=[qbo(1,30,'2026-12-17'),qbo(2,30,'2026-12-21'),qbo(3,32,'2026-12-09'),qbo(4,32,'2026-12-11'),qbo(5,31,'2026-12-21')]
 const atl20=scopeRecordsByDate(records,m(),'ATL',20,'2026-12-21')
 assert.deepEqual(atl20.map(r=>[r.response_id,r.atl_user_id]),[[1,20],[4,20],[5,20]])
 const atl21=scopeRecordsByDate(records,m(),'ATL',21,'2026-12-21')
 assert.deepEqual(atl21.map(r=>[r.response_id,r.atl_user_id]),[[3,21]])
 const tl=scopeRecordsByDate(records,m(),'TL',10,'2026-12-21')
 assert.deepEqual(tl.map(r=>[r.response_id,r.atl_user_id]),[[1,20],[3,21],[4,20],[5,20]])
})

test('Today leaderboard: past QBOs stay with the leaver, their ATL and TL; exit-day work is unassigned',()=>{
 const records=[qbo(1,30,'2026-12-17'),qbo(2,30,'2026-12-21'),qbo(3,32,'2026-12-09'),qbo(4,32,'2026-12-11'),qbo(5,31,'2026-12-18')]
 const board=organizationLeaderboard([],[],records,{from:'2026-12-01',to:'2026-12-21'},'2026-12-21',false,m())
 const total=(rows,id)=>rows.find(r=>r.id===id)?.total
 assert.equal(total(board.sdr,'SDR-30'),1);assert.equal(total(board.sdr,'SDR-32'),2);assert.equal(total(board.sdr,'SDR-31'),1)
 assert.equal(total(board.atl,'ATL-20'),3);assert.equal(total(board.atl,'ATL-21'),1);assert.equal(total(board.tl,'TL-10'),4)
 assert.equal(board.unassigned,1);assert.equal(board.unallocated_atl,0);assert.equal(board.unallocated_tl,0)
 assert.equal(board.sdr.find(r=>r.id==='SDR-30').cluster,'Bea')
 assert.equal(board.atl.find(r=>r.id==='ATL-21').members,1)
 // Without dated rows the leaderboard keeps its previous behaviour.
 assert.ok(organizationLeaderboard([],[],records,{from:'2026-12-01',to:'2026-12-21'},'2026-12-21',false))
})

test('People cards: period scope keeps former members and counts each record on its own date',()=>{
 const d={people:[{user_id:10,display_name:'Tara',role:'TL',team:'SDR'},{user_id:20,display_name:'Bea',role:'ATL',team:'SDR'},{user_id:21,display_name:'Ravi',role:'ATL',team:'SDR'},{user_id:31,display_name:'Stayer',role:'SDR',team:'SDR'},{user_id:32,display_name:'Mover',role:'SDR',team:'SDR'},{user_id:30,display_name:'Leaver',role:'SDR',team:'SDR',former:true}],
  lines:lines.filter(l=>l.to===null).map(({user_id,manager_user_id,relation_scope})=>({user_id,manager_user_id,relation_scope})),from:'2026-12-01',to:'2026-12-21',dated_roles:roles,dated_lines:lines}
 const atl=ROLES.find(r=>r.code==='ATL')
 const bea=periodScope(atl,d,20),ravi=periodScope(atl,d,21)
 assert.ok(bea.has(30)&&bea.has(32)&&bea.has(31));assert.ok(ravi.has(32)&&!ravi.has(30))
 const records=[qbo(1,30,'2026-12-17'),qbo(2,30,'2026-12-21'),qbo(3,32,'2026-12-09'),qbo(4,32,'2026-12-11')]
 assert.deepEqual(production(records,bea,'2026-12-01','2026-12-21').matched.map(r=>r.response_id),[1,4])
 assert.deepEqual(production(records,ravi,'2026-12-01','2026-12-21').matched.map(r=>r.response_id),[3])
 // Older API without dated rows: current scope, as before.
 const legacy=periodScope(atl,{...d,dated_roles:null,dated_lines:null},20)
 assert.ok(!legacy.has(30))
})

test('a first recorded role and line cover earlier history; later moves still split by date',()=>{
 const late=[role(20,'ATL','Bea'),role(40,'SDR','Onboarded late','2026-11-25T11:27:21.393Z')]
 const lateLines=[line(40,20,'SDR_ATL','2026-11-25T11:27:21.393Z')]
 const d=datedMembership(late,lateLines,['SDR'])
 assert.deepEqual(d.scopeOn('2026-11-20','ATL',20).sdrs,[40])
 // The mover's second line is not the earliest, so it still starts on the move date.
 assert.equal(m().managerOn(32,'SDR_ATL','ATL','2026-12-09'),21)
})

test('allocation performance: current SDRs keep the plan scope; a leaver counts only on past team dates',async()=>{
 const {performanceScope}=await import('./call-allocation-api.ts')
 const d=m(),days=['2026-12-01','2026-12-21']
 const {formerIds,ids,allowed}=performanceScope(d,'ATL',20,['2026-12-01','2026-12-17','2026-12-21'],[31,32],new Set([31,32]),new Set([7]),'2026-12-21')
 assert.deepEqual(formerIds,[30]);assert.deepEqual(ids,[31,32,30]);void days
 assert.equal(allowed(30,7,'2026-12-17'),true);assert.equal(allowed(30,7,'2026-12-21'),false)
 assert.equal(allowed(32,7,'2026-12-09'),true,'current members keep the existing rule')
 assert.equal(allowed(99,7,'2026-12-17'),false)
})

test('an assignment closed within a day is a correction and is never backdated',()=>{
 // SDR 40 was set under ATL 20 for 27 seconds on 3 Dec, then became a PM (the Arión case).
 const extra=[role(40,'SDR','Corrected','2026-12-03T16:27:41.010Z','2026-12-03T16:28:08.108Z'),{...role(40,'PM','Corrected','2026-12-03T16:28:08.108Z'),team:'PM'}]
 const d=datedMembership([...roles,...extra],[...lines,line(40,20,'SDR_ATL','2026-12-03T16:27:41.010Z','2026-12-03T16:28:08.108Z')],['SDR'])
 for(const day of ['2026-11-15','2026-12-02','2026-12-03','2026-12-04'])assert.ok(!d.scopeOn(day,'ATL',20).sdrs.includes(40),day)
 // A real first record still covers the time before LYNX recorded it.
 const late=datedMembership([...roles,role(41,'SDR','Late','2026-12-05T10:00:00.000Z')],[...lines,line(41,20,'SDR_ATL','2026-12-05T10:00:00.000Z')],['SDR'])
 assert.ok(late.scopeOn('2026-11-15','ATL',20).sdrs.includes(41))
})
