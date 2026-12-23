import test from 'node:test'
import assert from 'node:assert/strict'
import {planLookup,applyLookup,matchKey,methodFor} from '../src/features/operations/coe-lookup-model.ts'

const dest={name:'RAW_DATA',headers:['Email 1','Title','Contact Phone 1','Website'],rows:[
 ['A@x.com','','','x.com'],        // matched, fills title + phone
 ['b@x.com','Buyer','','x.com'],   // title protected (filled), phone filled
 ['c@x.com','','',''],             // conflict: two source rows disagree on title
 ['nobody@x.com','','',''],        // unmatched
 ['','','',''],                    // no key
 ['d@x.com','','','']              // two identical source rows: not a conflict
]}
const source={name:'S',headers:['email','job_title','contact_phone','linkedin'],rows:[
 ['a@x.com','Manager','555 1','li/a'],['B@X.COM','Director','555 2','li/b'],
 ['c@x.com','Lead','',''],['c@x.com','Head','',''],
 ['d@x.com','Analyst','555 4',''],['d@x.com','Analyst','555 4','']
]}
test('match keys and methods',()=>{
 assert.equal(matchKey(' A@X.com ','email'),'a@x.com');assert.equal(matchKey('bad','email'),'')
 assert.equal(matchKey('https://www.Acme.com/x','website'),'acme.com')
 assert.equal(matchKey('  Acme   Corp ','text'),'acme corp')
 assert.deepEqual(['Email 1','Website','Company Name'].map(methodFor),['email','website','text'])
})
test('fill blanks only by default; protected, unmatched, conflicting and keyless rows are counted, not changed',()=>{
 const plan=planLookup({dest,destKey:0,source,sourceKey:0,pairs:[{from:1,to:'Title'},{from:2,to:'Contact Phone 1'},{from:3,to:'LinkedIn URL'}],method:'email'})
 assert.deepEqual(plan.stats,{total:6,noKey:1,matched:3,unmatched:1,multiple:1,cellsToUpdate:7,protectedCells:1})
 assert.deepEqual([plan.unmatchedRows,plan.conflictRows],[[3],[2]])
 const out=applyLookup(dest,plan)
 assert.deepEqual(out.headers,['Email 1','Title','Contact Phone 1','Website','LinkedIn URL'],'a missing target column is added')
 assert.deepEqual(out.rows[0],['A@x.com','Manager','555 1','x.com','li/a'])
 assert.deepEqual(out.rows[1],['b@x.com','Buyer','555 2','x.com','li/b'],'existing Title kept')
 assert.deepEqual(out.rows[2],['c@x.com','','','',''],'conflict left alone')
 assert.deepEqual(out.rows[5],['d@x.com','Analyst','555 4','',''])
 assert.deepEqual(dest.rows[0],['A@x.com','','','x.com'],'input not mutated')
})
test('overwrite replaces filled cells when asked',()=>{
 const plan=planLookup({dest,destKey:0,source,sourceKey:0,pairs:[{from:1,to:'Title'}],method:'email',overwrite:true})
 assert.equal(plan.stats.protectedCells,0)
 assert.equal(applyLookup(dest,plan).rows[1][1],'Director')
})
