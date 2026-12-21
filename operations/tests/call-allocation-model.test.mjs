import test from 'node:test'
import assert from 'node:assert/strict'
import {applyMoves,proposeBalance,globalLoad,metrics,performanceTotals,retainedHistory,validCalls,applyAllocationDraft,allocationDraftChanges,rebaseAllocationDraft,allocationPerformanceKey,allocationAsOf,HISTORY_LIMIT} from '../../src/features/prototype/call-allocation-model.ts'
const plan=()=>({ok:true,role:'TL',version:1,standard:350,canEdit:true,canSetDefault:true,warnings:[],clusters:[{id:11,name:'A',override:null,incoming:0,outgoing:0},{id:12,name:'B',override:350,incoming:0,outgoing:0}],people:[{id:21,name:'SDR',home:11,capacity:350,override:null,outsideAssigned:50,external:[]}],accounts:[{id:31,name:'A1',cluster:11,target:100,alloc:{'21':200},editable:true,version:1},{id:32,name:'A2',cluster:11,target:150,alloc:{},editable:true,version:1},{id:33,name:'B1',cluster:12,target:100,alloc:{},editable:true,version:1}]})
test('atomic transfer preserves SDR global workload including external assignments',()=>{
 const p=plan(),rows=applyMoves(p,[{from:31,to:33,sdr:21,calls:75}])
 assert.equal(rows[0].alloc['21'],125);assert.equal(rows[1].alloc['21'],75);assert.equal(globalLoad(p,21),250)
 assert.throws(()=>applyMoves(p,[{from:31,to:33,sdr:21,calls:201}]))
})
test('balance uses same-cluster surplus before unused capacity, never increases global workload past capacity',()=>{
 const p=plan(),moves=proposeBalance(p,11)
 assert.deepEqual(moves,[{from:31,to:32,sdr:21,calls:100},{from:null,to:32,sdr:21,calls:50}])
 assert.equal(metrics(p,11).short,150)
})
test('unknown performance is not fabricated and show rate uses decided outcomes',()=>{
 const x=performanceTotals([{sdrId:21,clientId:31,booked:7,approved:5,nda:2,rfq:1,shows:1,noShows:4,calls:null}]);assert.equal(x.showRate,20);assert.equal(x.calls,null)
})
test('history keeps every saved change (no age pruning) and still refuses to exceed the storage cap',()=>{
 const now='2026-12-10T00:00:00Z'
 const out=JSON.parse(retainedHistory([{at:'2025-11-09T00:00:00Z',v:1},{at:'2026-12-09T00:00:00Z',v:2}],{at:now,v:3},now))
 assert.deepEqual(out.map(x=>x.v),[1,2,3])
 assert.throws(()=>retainedHistory([{at:now,pad:'x'.repeat(HISTORY_LIMIT)}],{at:now},now),/storage capacity/);assert.equal(validCalls({'21':25}),true);assert.equal(validCalls({'001':25}),false);assert.equal(validCalls({'21':-1}),false)
})

test('twenty local increments produce one minimal client patch and leave committed plan unchanged',()=>{
 const b=plan();let d=b
 for(let i=0;i<20;i++)d=applyAllocationDraft(d,{clients:[{clientId:31,target:100,alloc:{'21':d.accounts[0].alloc['21']+25}}]})
 assert.equal(b.accounts[0].alloc['21'],200);assert.equal(d.accounts[0].alloc['21'],700)
 assert.deepEqual(allocationDraftChanges(b,d),{clients:[{clientId:31,atlId:11,target:100,alloc:{'21':700}}]})
 assert.equal(d.version,b.version);assert.equal(allocationPerformanceKey(b,'2026-12-01','2026-12-11'),allocationPerformanceKey(d,'2026-12-01','2026-12-11'))
})
test('draft transfer updates shared flow, capacity and local totals without losing hidden allocations',()=>{
 const b=plan(),moves=applyMoves(b,[{from:31,to:33,sdr:21,calls:75}])
 const d=applyAllocationDraft(b,{clients:moves,sdrCapacity:{'21':450},standard:400})
 assert.equal(globalLoad(d,21),250);assert.equal(d.people[0].capacity,450)
 assert.equal(d.clusters[0].outgoing,75);assert.equal(d.clusters[1].incoming,75)
 assert.equal(b.clusters[0].outgoing,0);assert.equal(b.people[0].outsideAssigned,50)
 assert.deepEqual(allocationDraftChanges(b,b),{})
})
test('conflict rebase preserves unrelated updates and refuses overlapping changes or lost scope',()=>{
 const b=plan(),d=applyAllocationDraft(b,{clients:[{clientId:31,target:150,alloc:{'21':200}}]})
 const latest={...applyAllocationDraft(b,{clients:[{clientId:32,target:200,alloc:{}}]}),version:2}
 const next=rebaseAllocationDraft(b,d,latest)
 assert.equal(next.version,2);assert.equal(next.accounts[0].target,150);assert.equal(next.accounts[1].target,200)
 const overlap=applyAllocationDraft(latest,{clients:[{clientId:31,target:999,alloc:{'21':200}}]})
 assert.throws(()=>rebaseAllocationDraft(b,d,overlap),/changed client/)
 assert.throws(()=>rebaseAllocationDraft(b,d,{...latest,accounts:latest.accounts.slice(1)}),/scope/)
})

test('allocation as of a date replays history, including a deactivation removal',()=>{
 const history=[
  {at:'2026-12-10T17:28:31.571Z',before:null,after:{atlId:1009,target:150,alloc:{'1118':150}}},
  {at:'2026-12-21T12:57:12.769Z',before:{atlId:1009,target:150,alloc:{'1118':150}},after:{atlId:1009,target:150,alloc:{}},source:'deactivation'}
 ]
 const current={atlId:1009,target:150,alloc:{}}
 assert.equal(allocationAsOf(history,current,'2026-12-10T06:00:00.000Z'),null)
 assert.deepEqual(allocationAsOf(history,current,'2026-12-18T06:00:00.000Z').alloc,{'1118':150})
 assert.deepEqual(allocationAsOf(history,current,'2026-12-22T06:00:00.000Z').alloc,{})
 assert.deepEqual(allocationAsOf([],current,'2026-12-18T06:00:00.000Z'),current)
})
