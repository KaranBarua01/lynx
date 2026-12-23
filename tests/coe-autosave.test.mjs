import test from 'node:test'
import assert from 'node:assert/strict'
import {AutoSaver,pendingSave} from '../src/features/operations/coe-autosave.ts'

const wait=ms=>new Promise(r=>setTimeout(r,ms))
const fail=(status,message)=>Object.assign(Error(message),{status})
function setup(save,delay=5){
 const seen=[],sent=[]
 const saver=new AutoSaver({key:'t'+Math.random(),record:{version:1,updatedAt:'t1'},draft:'a',delay,differs:(a,b)=>a!==b,
  save:async(r,d)=>{sent.push([r.version,d]);if(save)await save(d,sent.length);return {version:r.version+1,updatedAt:'t'+(r.version+1)}},onStatus:s=>seen.push(s.state)})
 return {saver,seen,sent}
}

test('edits are saved once after a pause, and an edit undone before saving writes nothing',async()=>{
 const {saver,seen,sent}=setup()
 saver.edit('b');saver.edit('c');await wait(30)
 assert.deepEqual(sent,[[1,'c']]);assert.deepEqual(seen,['dirty','saving','saved']);assert.equal(saver.record.version,2)
 saver.edit('d');saver.edit('c');await wait(30);assert.equal(sent.length,1,'nothing to store')
})
test('an edit made during a save goes out next, on the new version; saves never overlap',async()=>{
 let open=0,most=0
 const {saver,sent}=setup(async()=>{open++;most=Math.max(most,open);await wait(15);open--})
 saver.edit('b');await wait(10);saver.edit('c');assert.equal(await saver.flush(),true)
 assert.deepEqual(sent,[[1,'b'],[2,'c']]);assert.equal(most,1)
})
test('a failed save keeps the edit and says so; Save now sends it again',async()=>{
 const {saver,sent}=setup(async(d,n)=>{if(n===1)throw fail(503,'Service unavailable')})
 saver.edit('b');assert.equal(await saver.flush(),false);assert.equal(saver.status.state,'error');assert.equal(saver.draft,'b')
 assert.equal(await saver.flush(),true);assert.equal(saver.status.state,'saved');assert.equal(sent.length,2);saver.close()
})
test('a version conflict stops autosave and never overwrites the other edit',async()=>{
 const {saver,sent}=setup(async()=>{throw fail(409,'Someone else saved this')})
 saver.edit('b');await wait(20);assert.equal(saver.status.state,'conflict')
 saver.edit('c');await wait(20);assert.equal(sent.length,1);assert.equal(await saver.flush(),false);assert.equal(saver.draft,'c','the edits stay on screen')
})
test('closing a list sends the last edit and reports nothing more',async()=>{
 const {saver,seen,sent}=setup(null,5000)
 saver.edit('b');saver.close();await wait(10);assert.deepEqual(sent,[[1,'b']]);assert.deepEqual(seen,['dirty'])
})
test('a write such as recording a clean waits for the edits before it',async()=>{
 const {saver,sent}=setup(null,5000)
 saver.edit('b');const r=await saver.write(async rec=>{assert.equal(rec.version,2);return {version:3,updatedAt:'t3'}})
 assert.equal(r.version,3);assert.equal(saver.status.state,'saved');assert.equal(sent.length,1);await pendingSave('none')
})
