import test from 'node:test'
import assert from 'node:assert/strict'
import {appearancePalette,DEFAULT_APPEARANCE,contrast} from '../../features/lynx-og/theme.ts'
import {meetingStatusTone,semanticPalette,normalizeRegisterLayout,moveRegisterColumn,pinRegisterColumns,registerCsv,registerSnapshotCsv,registerExportFilename} from '../../features/prototype/story-register-model.ts'

test('semantic status is scoped to the actual field and leaves unknown values neutral',()=>{
 assert.equal(meetingStatusTone('approval','Approved'),'positive')
 assert.equal(meetingStatusTone('outcome','No Show'),'negative')
 assert.equal(meetingStatusTone('outcome','Rescheduled'),'progress')
 assert.equal(meetingStatusTone('invite','Not accepted'),'waiting')
 assert.equal(meetingStatusTone('last_followup','NO_ANSWER'),'waiting')
 assert.equal(meetingStatusTone('invited','PM Will Decide'),'decision')
 assert.equal(meetingStatusTone('outcome','Accepted'),'neutral')
 assert.equal(meetingStatusTone('company','Approved'),null)
 assert.equal(meetingStatusTone('outcome',null),null)
})
test('adaptive semantic text maintains AA across OG levels and accent choices',()=>{
 for(let darkness=0;darkness<=100;darkness+=10)for(const accent of ['#4055bb','#774b8a','#146c70','#a24d3d','#426b3d','#ffffff','#000000','#ff0000','#00ff00','#ffff00'])for(const tint of [4,13,26]){
  const p=appearancePalette({...DEFAULT_APPEARANCE,darkness,accent,tint})
  for(const c of Object.values(semanticPalette(p.paper,p.text,p.isDark)))assert.ok(contrast(c.color,c.backgroundColor)>=4.5,JSON.stringify({darkness,accent,tint,c}))
 }
})
test('layout only accepts existing columns, preserves required identifier and clamps widths',()=>{
 const keys=['id','client','contact']
 assert.deepEqual(normalizeRegisterLayout(keys,['contact'],{order:['contact','invalid','contact','id'],hidden:['id','client','bad'],widths:{contact:900,id:12,bad:200}}),{order:['contact','id','client'],hidden:['client'],widths:{id:80,contact:460}})
 assert.deepEqual(moveRegisterColumn(keys,'contact','id'),['contact','id','client'])
 assert.deepEqual(moveRegisterColumn(keys,'id','missing'),keys)
 assert.deepEqual(normalizeRegisterLayout(keys,['contact'],null),{order:keys,hidden:['contact'],widths:{}})
})

test('PM pin selection excludes hidden or unknown columns, limits pins and preserves order',()=>{
 const keys=['id','client','company','call','notes']
 const x=normalizeRegisterLayout(keys,['notes'],{order:keys,hidden:['notes'],widths:{client:160},pinned:['client','notes','invalid','id','company','call']})
 assert.deepEqual(x.pinned,['client','id','company'])
 assert.deepEqual(pinRegisterColumns(keys,['company','client']),['client','company','id','call','notes'])
 assert.deepEqual(normalizeRegisterLayout([...keys,'extra'],['notes','extra'],x).hidden,['notes','extra'])
 assert.equal(meetingStatusTone('client_rsvp','Accepted'),'positive')
 assert.equal(meetingStatusTone('prospect_rsvp','No response'),'waiting')
 assert.equal(meetingStatusTone('readiness','Conflicting evidence'),'negative')
})
test('CSV exports only chosen columns in order and neutralizes spreadsheet formulas',()=>{
 const csv=registerCsv([{key:'id',label:'Response ID'},{key:'note',label:'Note'}],[{id:'123',note:' =HYPERLINK("bad")',hidden:'never export'},{id:'124',note:'a,b\nquoted "text"'},{id:'125',note:null}])
 assert.equal(csv.split('\r\n')[0],'"Response ID","Note"')
 assert.ok(csv.includes("' =HYPERLINK("))
 assert.ok(csv.includes('a,b\nquoted ""text""'))
 assert.ok(!csv.includes('never export'))
 assert.ok(csv.endsWith('"125",""'))
})

test('snapshot export retains sorted filtered row order, all matching pages, visible fields and explicit masks',()=>{
 const rows=Array.from({length:40},(_,i)=>({id:String(i+1),contact:'private-'+i,hidden:'never export',eligible:i%2===0,own:i===0}))
 const matched=rows.filter(r=>r.eligible).reverse()
 const csv=registerSnapshotCsv([{key:'contact',label:'Contact'},{key:'id',label:'Response ID'}],matched,(r,k)=>k==='contact'&&!r.own?'Owner only':r[k])
 const lines=csv.split('\r\n')
 assert.equal(lines.length,21)
 assert.equal(lines[0],'"Contact","Response ID"')
 assert.equal(lines[1],'"Owner only","39"')
 assert.equal(lines.at(-1),'"private-0","1"')
 assert.ok(!csv.includes('never export'))
 assert.ok(!csv.includes('private-38'))
 assert.equal(registerExportFilename('Meeting Register / Client','2026-12-08',true),'lynx-meeting-register-client-2026-12-08-partial.csv')
 assert.equal(registerExportFilename('Client targets','2026-12-08'),'lynx-client-targets-2026-12-08.csv')
})
test('shared table export never includes prospect contact details, and keeps filtered and sorted order',async()=>{
 const {readFileSync}=await import('node:fs')
 const {exportableColumns,registerSnapshotCsv}=await import('../../features/prototype/story-register-model.ts')
 const src=readFileSync(new URL('../../features/prototype/story-meeting-register.tsx',import.meta.url),'utf8')
 const columns=JSON.parse(/export const meetingColumns:Column\[\]=(\[.*?\])\n/s.exec(src)[1])
 const keys=exportableColumns(columns).map(c=>c.key)
 for(const hidden of ['prospect_email','contact_number'])assert.ok(!keys.includes(hidden),hidden)
 assert.ok(keys.includes('client')&&keys.includes('sdr_name'))
 const cols=exportableColumns([{key:'name',label:'SDR'},{key:'phone',label:'Phone',exportable:false},{key:'calls',label:'Calls'}])
 const csv=registerSnapshotCsv(cols,[{name:'=cmd',phone:'+1 555',calls:9},{name:'Ava',phone:'+1 556',calls:3}],(r,k)=>r[k])
 assert.equal(csv,'"SDR","Calls"\r\n"\'=cmd","9"\r\n"Ava","3"')
})
