import test from 'node:test'
import assert from 'node:assert/strict'
import {columnFilterOptions,emptyColumnFilter,filterTableRows,inferFilterKind,matchesColumnFilter,validColumnFilter,relevantColumnValues} from '../../features/prototype/story-column-filter-model.ts'

const filter=(operator,from='',to='',kind='text',values=[])=>({operator,from,to,kind,values})
test('multi-select and stacked filters operate on the full authorized snapshot before pagination',()=>{
 const rows=Array.from({length:51},(_,i)=>({id:String(i+1),client:i%2?'A':'B',status:i===50?'Show':'Pending',score:i}))
 const active={client:filter('values','','','text',['B']),status:filter('values','','','text',['Show']),score:filter('atLeast','49','','number')}
 assert.deepEqual(filterTableRows(rows,active,(r,k)=>r[k]).map(r=>r.id),['51'])
 assert.equal(rows.length,51)
 assert.deepEqual(filterTableRows(rows,{},(r,k)=>r[k]),rows)
})
test('case insensitive text comparisons, blank vs zero, exact distinct selections',()=>{
 assert.equal(matchesColumnFilter('AbC',filter('equals',' abc ')),true)
 assert.equal(matchesColumnFilter('Alpha Beta',filter('contains','beta')),true)
 assert.equal(matchesColumnFilter('Alpha Beta',filter('excludes','BETA')),false)
 for(const missing of [null,undefined,'','—',' '])assert.equal(matchesColumnFilter(missing,filter('blank')),true)
 assert.equal(matchesColumnFilter(0,filter('blank')),false)
 assert.equal(matchesColumnFilter(0,filter('values','','','text',['0'])),true)
 assert.equal(matchesColumnFilter(null,filter('values','','','text',[''])),true)
 assert.equal(matchesColumnFilter('Show',filter('values','','','text',['No Show'])),false)
})
test('numeric, percentage, date and actual chronological clock ranges are inclusive',()=>{
 const number=filter('range','5','15','number')
 assert.equal(matchesColumnFilter('12%',number),true)
 assert.equal(matchesColumnFilter('1,200',number),false)
 assert.equal(matchesColumnFilter(null,number),false)
 const date=filter('range','2026-12-01','2026-12-08','date')
 assert.equal(matchesColumnFilter('2026-12-08T23:59:00Z',date),true)
 assert.equal(matchesColumnFilter('2026-12-09',date),false)
 const clock=filter('range','09:30','13:00','time')
 assert.equal(matchesColumnFilter('9:30 AM',clock),true)
 assert.equal(matchesColumnFilter('1:00 PM',clock),true)
 assert.equal(matchesColumnFilter('12:00 AM',clock),false)
 assert.equal(matchesColumnFilter('9:00 PM',clock),false)
})
test('automatic filter types preserve identifier strings and respect explicit column metadata',()=>{
 assert.equal(inferFilterKind({key:'id',label:'Response ID'},['001','002']),'text')
 assert.equal(inferFilterKind({key:'date',label:'Meeting date CT'},['2026-12-08',null]),'date')
 assert.equal(inferFilterKind({key:'time',label:'Time CT'},['9:30 AM','13:00']),'time')
 assert.equal(inferFilterKind({key:'qbos',label:'QBOs'},[0,1,12,null]),'number')
 assert.equal(inferFilterKind({key:'status',label:'Status'},['Pending','Show']),'text')
 assert.equal(inferFilterKind({key:'n',label:'N',filterKind:'text'},[1,2]),'text')
})
test('incomplete or reversed conditions cannot be applied',()=>{
 assert.equal(validColumnFilter(emptyColumnFilter('text')),false)
 assert.equal(validColumnFilter(filter('range','10','2','number')),false)
 assert.equal(validColumnFilter(filter('range','2026-12-09','2026-12-08','date')),false)
 assert.equal(validColumnFilter(filter('atLeast','','','number')),false)
 assert.equal(validColumnFilter(filter('contains',' ')),false)
 assert.equal(validColumnFilter(filter('blank')),true)
 assert.deepEqual(filterTableRows([1,2],{n:filter('range','10','2','number')},x=>x),[1,2])
})
test('distinct value options preserve blank and count exact values',()=>{
 assert.deepEqual(columnFilterOptions(['Pending','Pending',null,'—',0]).map(x=>[x.key,x.count]),[['',2],['0',1],['Pending',2]])
})

test('dropdowns list only values compatible with other active columns, not their own selection',()=>{
 const rows=[{client:'A',rsvp:'Accepted',time:'1:00 PM'},{client:'A',rsvp:'Declined',time:'9:30 AM'},{client:'A',rsvp:'Declined',time:'10:00 AM'},{client:'B',rsvp:'Not recorded',time:'2:00 PM'}]
 const get=(r,k)=>r[k],active={client:filter('values','','','text',['A']),rsvp:filter('values','','','text',['Accepted'])}
 assert.deepEqual(columnFilterOptions(relevantColumnValues(rows,active,get,'rsvp')).map(x=>[x.key,x.count]),[['Accepted',1],['Declined',2]])
 assert.deepEqual(relevantColumnValues(rows,active,get,'client'),['A'])
 assert.deepEqual(columnFilterOptions(relevantColumnValues(rows,{client:active.client},get,'time'),'time').map(x=>x.key),['9:30 AM','10:00 AM','1:00 PM'])
 assert.deepEqual(relevantColumnValues(rows,{client:filter('values','','','text',['Missing'])},get,'rsvp'),[])
 assert.equal(relevantColumnValues(rows,{},get,'rsvp').length,4)
})

test('shared table filter modes: names use contains, small sets use a picklist, numbers and dates use a range',async()=>{
 const {filterMode,rangeFilter,PICK_LIMIT}=await import('../../features/prototype/story-column-filter-model.ts')
 assert.equal(filterMode({key:'sdr',label:'SDR'},'text',PICK_LIMIT+1),'contains')
 assert.equal(filterMode({key:'atl',label:'ATL'},'text',4),'pick')
 assert.equal(filterMode({key:'calls',label:'Calls'},'number',300),'range')
 assert.equal(filterMode({key:'day',label:'Day'},'date',3),'range')
 assert.equal(filterMode({key:'x',label:'X',filter:'none'},'number',3),'none')
 assert.equal(filterMode({key:'first',label:'First call',filter:'pick'},'text',90),'pick')
 const between=rangeFilter('number','10','20'),atLeast=rangeFilter('number','10',''),atMost=rangeFilter('number','','20')
 assert.deepEqual([between.operator,atLeast.operator,atMost.operator],['range','atLeast','atMost'])
 assert.equal(matchesColumnFilter(15,between),true)
 assert.equal(matchesColumnFilter(25,between),false)
 assert.equal(matchesColumnFilter(9,atLeast),false)
 assert.equal(matchesColumnFilter(21,atMost),false)
 assert.equal(matchesColumnFilter(20,atMost),true)
 assert.equal(rangeFilter('number','',''),null)
 assert.equal(rangeFilter('number','30','10'),null)
 const dates=rangeFilter('date','2026-12-01','2026-12-18')
 assert.equal(matchesColumnFilter('2026-12-18',dates),true)
 assert.equal(matchesColumnFilter('2026-12-19',dates),false)
})
