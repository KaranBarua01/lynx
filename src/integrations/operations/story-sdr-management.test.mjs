import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gridEdit,mayEditGrid,mayManageGrid,clientMapping} from '../../features/prototype/story-sdr-grid-model.ts'
import {managementScope} from '../../features/prototype/story-sdr-management-model.ts'
const people=[{user_id:1,display_name:'TL A',role:'TL'},{user_id:2,display_name:'TL B',role:'TL'},{user_id:3,display_name:'ATL A',role:'ATL'},{user_id:4,display_name:'ATL B',role:'ATL'},{user_id:5,display_name:'SDR A',role:'SDR'},{user_id:6,display_name:'SDR B',role:'SDR'},{user_id:7,display_name:'SDR conflict',role:'SDR'}]
const line=(user_id,manager_user_id,relation_scope)=>({user_id,manager_user_id,relation_scope})
const lines=[line(3,1,'ATL_TL'),line(4,2,'ATL_TL'),line(5,3,'SDR_ATL'),line(5,3,'SDR_ATL'),line(6,4,'SDR_ATL'),line(7,3,'SDR_ATL'),line(7,4,'SDR_ATL')]
test('management scope includes only uniquely verified active reporting lines',()=>{
 assert.deepEqual(managementScope(people,lines,'TL',1),{atls:[3],sdrs:[5],ids:[1,3,5],sdrAtl:{5:3}})
 assert.deepEqual(managementScope(people,lines,'ATL',4),{atls:[4],sdrs:[6],ids:[4,6],sdrAtl:{6:4}})
 assert.equal(managementScope(people,lines,'TL',3),null)
 assert.equal(managementScope(people,lines,'ATL',999),null)
 assert.deepEqual(managementScope(people,[...lines,line(3,2,'ATL_TL')],'TL',1)?.sdrs,[])
})
test('preview is separately server-gated and cannot become a business actor',()=>{
 const src=readFileSync(new URL('./prototype.ts',import.meta.url),'utf8')
 assert.match(src,/preview!==null&&!await currentLynxPreviewOwner/)
 assert.match(src,/preview===null&&selected!==null/)
 assert.match(src,/s\.token_hash=\? AND s\.revoked_ms IS NULL/)
 assert.match(src,/if\(request\.method!=='GET'\)/)
 const ui=readFileSync(new URL('../../features/prototype/story-sdr-management.tsx',import.meta.url),'utf8')
 assert.match(ui,/mayEditGrid\(d,spec,canPlan,canOrg\)/)
 assert.match(ui,/!d\|\|previewRole&&!ownerLive\|\|loading/)
 assert.match(ui,/nativeMeeting&&\(!previewRole\|\|ownerLive&&d\?\.owner_management===true\)/)
 assert.match(ui,/Super Admin preview · read only/)
})

const ctx={
 role:'TL',preview:false,root:people[0],people:[people[0],people[2],people[3],people[4]],scope:{atls:[3,4],sdrs:[5],ids:[1,3,4,5],sdrAtl:{5:3}},
 assignments:[{client_id:10,user_id:3,responsibility:'ATL',display_name:'ATL A'}],
 staff_plans:[{user_id:5,account_capacity:2,risk_level:null,plan_version:4,joining_date:'2026-01-01',manager_notes:'note'}],
 client_plans:[{client_id:10,priority:'HIGH',outreach_mode:'CALLS_AND_EMAIL',risk_level:null,plan_version:3}],
 targets:[{client_id:10,target_qbos:null,actual:4,version:0}],target_month:'2026-12',
 controls:{people:[{user_id:1,member_id:'TL1',role:'TL',manager_member_id:null,updated_at:'v1'},{user_id:3,member_id:'ATL3',role:'ATL',manager_member_id:'TL1',updated_at:'v2'},{user_id:4,member_id:'ATL4',role:'ATL',manager_member_id:'TL1',updated_at:'v3'},{user_id:5,member_id:'SDR5',role:'SDR',manager_member_id:'ATL3',updated_at:'v4'}],accounts:[{client_id:10,account_key:'client-a',atl_member_id:'ATL3',sdr_member_id:null,updated_at:'v5',canonical_conflict:0}]}
}
test('management grid edits retain canonical identity, row version and authorization',()=>{
 const capacity=gridEdit(ctx,'sdr',5,'capacity')
 assert.deepEqual(capacity.request('4').body,{kind:'sdr',subjectId:5,column:'account_capacity',value:4,expectedVersion:4})
 assert.throws(()=>capacity.request('101'))
 assert.throws(()=>capacity.request('1.5'))
 assert.equal(mayEditGrid(ctx,capacity,true,false),true)
 assert.equal(mayEditGrid({...ctx,preview:true},capacity,true,true),false)
 assert.equal(mayEditGrid({...ctx,role:'ATL'},capacity,true,true),false)
 assert.equal(gridEdit({...ctx,controls:null},'sdr',5,'capacity'),null)
 assert.equal(gridEdit(ctx,'sdr',5,'total'),null)
 const target=gridEdit(ctx,'client',10,'target')
 assert.deepEqual(target.request('12').body,{clientId:10,month:'2026-12',targetQbos:12,expectedVersion:0,reason:'SDR TL Story inline monthly target update'})
 assert.equal(target.request('').body.targetQbos,null)
 assert.throws(()=>target.request('1001'))
 assert.equal(gridEdit(ctx,'sdr',5,'joining').request('2026-02-01').body.expectedValue,'2026-01-01')
})
test('organization cells use signed preview and refuse ambiguous or contradictory mappings',()=>{
 assert.equal(clientMapping(ctx,10).aligned,true)
 const sdr=gridEdit(ctx,'client',10,'sdr_owner')
 assert.deepEqual(sdr.options,[{value:'',label:'Unassigned'},{value:'SDR5',label:'SDR A'}])
 assert.equal(sdr.request('SDR5').org,true)
 assert.equal(sdr.request('SDR5').body.expectedUpdatedAt,'v5')
 assert.deepEqual(sdr.request('SDR5').body.patch,{sdr_member_id:'SDR5'})
 assert.equal(mayEditGrid(ctx,sdr,true,false),false)
 assert.equal(mayEditGrid({...ctx,preview:true},sdr,true,true),false)
 const conflict={...ctx,controls:{...ctx.controls,accounts:[{...ctx.controls.accounts[0],canonical_conflict:1}]}}
 assert.equal(gridEdit(conflict,'client',10,'atl'),null)
 const mismatch={...ctx,controls:{...ctx.controls,accounts:[{...ctx.controls.accounts[0],atl_member_id:'ATL4'}]}}
 assert.equal(gridEdit(mismatch,'client',10,'sdr_owner'),null)
 const duplicate={...ctx,controls:{...ctx.controls,accounts:[...ctx.controls.accounts,...ctx.controls.accounts]}}
 assert.equal(gridEdit(duplicate,'client',10,'atl'),null)
 assert.deepEqual(gridEdit(ctx,'sdr',5,'role').request('promote').body.patch,{role:'ATL',manager_member_id:'TL1'})
 assert.deepEqual(gridEdit(ctx,'atl',3,'role').request('demote:ATL4').body.patch,{role:'SDR',manager_member_id:'ATL4'})
 assert.throws(()=>gridEdit(ctx,'atl',3,'role').request('demote:ATL3'))
})
test('People and Clients tab organization writes are one-step audited saves; only deactivation asks once',async()=>{
 const ui=readFileSync(new URL('../../features/prototype/story-sdr-grid-edit.tsx',import.meta.url),'utf8')
 assert.match(ui,/if\(request\.confirm&&!window\.confirm\(request\.confirm\)\)return false/)
 assert.doesNotMatch(ui,/confirmation:'APPLY'/)
 assert.match(ui,/result\.applied!==true/)
 const {orgSave}=await import('../../features/prototype/story-sdr-grid-model.ts')
 const edit=orgSave('person.update','U0SDR000001',{name:'New Name'},'2026-12-21T00:00:00Z','people')
 assert.deepEqual(edit,{path:'/api/lynx-auth/sdrtl/org/save',org:true,body:{kind:'person.update',key:'U0SDR000001',patch:{name:'New Name'},expectedUpdatedAt:'2026-12-21T00:00:00Z',area:'people'}})
 const off=orgSave('person.update','U0SDR000001',{active:0},'2026-12-21T00:00:00Z','people','Deactivate Ava?')
 assert.equal(off.confirm,'Deactivate Ava?')
 assert.equal('reason' in off.body,false,'the browser never supplies the audit reason')
 const gateway=readFileSync(new URL('../lynx-otp/gateway.ts',import.meta.url),'utf8')
 assert.match(gateway,/areas=\{people:'LYNX People tab',clients:'LYNX Clients tab'\}/)
 assert.match(gateway,/\['person\.update','account\.update','account\.create'\]\.includes\(String\(obj\.kind\)\)/)
 assert.match(gateway,/adminBridge\(env,'sdrtl-preview',found\.row\.public_id,found\.row\.slack_member_id,input\)[\s\S]{0,400}adminBridge\(env,'sdrtl-apply'/)
 const src=readFileSync(new URL('./prototype.ts',import.meta.url),'utf8')
 assert.match(src,/controlRead=role==='TL'&&\(preview!==null\|\|delegated\)/)
 assert.match(src,/authorizeSdrtl\(db,actor\.public_id,actor\.slack_member_id/)
 assert.match(src,/departmentAccounts=controlRead&&people\.filter/)
 assert.match(src,/inactive_people:inactivePeople,inactive_accounts:inactiveAccounts/)
})

test('owner management unlocks only the TL view with server-verified owner mode and existing capabilities',()=>{
 const spec=gridEdit(ctx,'sdr',5,'capacity'),org=gridEdit(ctx,'client',10,'atl')
 assert.equal(mayManageGrid({...ctx,preview:true}),false)
 assert.equal(mayEditGrid({...ctx,preview:true},spec,true,true),false)
 const owner={...ctx,preview:true,owner_management:true}
 assert.equal(mayManageGrid(owner),true)
 assert.equal(mayEditGrid(owner,spec,true,false),true)
 assert.equal(mayEditGrid(owner,spec,false,true),false)
 assert.equal(mayEditGrid(owner,org,true,false),false)
 assert.equal(mayEditGrid(owner,org,true,true),true)
 assert.equal(mayManageGrid({...owner,role:'ATL'}),false)
 assert.equal(mayManageGrid({...owner,controls:null}),false)
 const source=readFileSync(new URL('./prototype.ts',import.meta.url),'utf8')
 assert.match(source,/ownerMode!==null&&\(ownerMode!=='1'\|\|preview!=='TL'\)/)
 assert.match(source,/preview!==null&&!await currentLynxPreviewOwner/)
 assert.match(source,/owner_management:ownerManagement/)
 const ui=readFileSync(new URL('../../features/prototype/story-sdr-management.tsx',import.meta.url),'utf8')
 assert.match(ui,/b\.owner_management===true\)!==ownerLive/)
 assert.match(ui,/SDR TL — live management/)
 assert.match(ui,/SDR TL — read-only preview/)
 assert.match(ui,/under your own Super Admin identity/)
 const gateway=readFileSync(new URL('../lynx-otp/gateway.ts',import.meta.url),'utf8')
 assert.match(gateway,/const ownerOrgRoute=\[/)
 assert.match(gateway,/await grantedFullAdmin\(db,visitor\.row\.public_id/)
 assert.match(gateway,/if\(!ownerOrgRoute\)return reply/)
})

test('page ATL filter narrows by each record’s dated ATL: movers split, former ATLs keep past work, Unassigned works',async()=>{
 const {narrowToAtl,parseAtlFilter,atlFilterOptions,recordAtl}=await import('../../features/prototype/story-sdr-management-model.ts')
 const people=[{user_id:1,display_name:'TL',role:'TL'},{user_id:2,display_name:'ATL A',role:'ATL'},{user_id:3,display_name:'ATL B',role:'ATL'},{user_id:4,display_name:'Former ATL',role:'ATL'},{user_id:10,display_name:'Mover',role:'SDR'},{user_id:11,display_name:'Stayer',role:'SDR'}]
 const scope={atls:[2,3],sdrs:[10,11],ids:[1,2,3,10,11],sdrAtl:{'10':3,'11':2}}
 const d={root:people[0],people,scope,
  clients:[{client_id:100},{client_id:200},{client_id:300}],
  assignments:[{client_id:100,user_id:2,responsibility:'ATL'},{client_id:200,user_id:3,responsibility:'ATL'}],
  qbos:[{response_id:1,sdr_user_id:10,atl_user_id:2,client_id:100},{response_id:2,sdr_user_id:10,atl_user_id:3,client_id:200},{response_id:3,sdr_user_id:11,client_id:100},{response_id:4,sdr_user_id:12,atl_user_id:4,client_id:300},{response_id:5,sdr_user_id:99,client_id:300}],
  prior:[],meetings:[{id:'m1',sdr_user_id:10,atl_user_id:2,client_id:100}],performance_meetings:[],targets:[{client_id:100,target_qbos:8},{client_id:300,target_qbos:8}],client_plans:null,staff_plans:[{user_id:10},{user_id:11}]}
 assert.equal(recordAtl(d.qbos[2],scope),2,'no stamp falls back to the SDR’s current ATL')
 assert.equal(narrowToAtl(d,''),d)
 const a=narrowToAtl(d,2)
 assert.deepEqual(a.qbos.map(q=>q.response_id),[1,3],'mover’s record under ATL A on its date, stayer’s record')
 assert.deepEqual(a.meetings.map(m=>m.id),['m1'])
 assert.deepEqual(a.scope.atls,[2]);assert.deepEqual(a.scope.sdrs,[11])
 assert.ok(a.people.some(p=>p.user_id===10),'mover kept for their past work under ATL A')
 assert.ok(!a.people.some(p=>p.user_id===3))
 assert.deepEqual(a.clients.map(c=>c.client_id),[100]);assert.deepEqual(a.targets.map(t=>t.client_id),[100])
 const b=narrowToAtl(d,3)
 assert.deepEqual(b.qbos.map(q=>q.response_id),[2])
 const former=narrowToAtl(d,4)
 assert.deepEqual(former.qbos.map(q=>q.response_id),[4],'a former ATL’s past records')
 const none=narrowToAtl(d,'unassigned')
 assert.deepEqual(none.qbos.map(q=>q.response_id),[5]);assert.deepEqual(none.clients.map(c=>c.client_id),[300])
 assert.deepEqual(atlFilterOptions(d,id=>people.find(p=>p.user_id===id)?.display_name??null).map(o=>o.name),['ATL A','ATL B','Former ATL (former)'])
 assert.equal(parseAtlFilter('unassigned'),'unassigned');assert.equal(parseAtlFilter('7'),7);assert.equal(parseAtlFilter('x'),'');assert.equal(parseAtlFilter(null),'')
})

test('former ATLs appear in the ATL filter only when the period’s records carry them (Hitesh, Dec 2026)',async()=>{
 const {atlFilterOptions}=await import('../../features/prototype/story-sdr-management-model.ts')
 const people=[{user_id:1002,display_name:'Pranil P',role:'TL'},{user_id:1020,display_name:'Karan H',role:'ATL'},{user_id:1004,display_name:'Hitesh M',role:'ATL',former:true}]
 const base={people,scope:{atls:[1020,1004],sdrs:[1022],ids:[1002,1020,1004,1022],sdrAtl:{'1022':1020}},meetings:[],performance_meetings:[]}
 const nameOf=id=>people.find(p=>p.user_id===id)?.display_name??null
 const december=atlFilterOptions({...base,qbos:[{response_id:1,sdr_user_id:1022,atl_user_id:1020}]},nameOf)
 assert.deepEqual(december.map(o=>o.name),['Karan H'],'no December records: the former ATL is not offered')
 const july=atlFilterOptions({...base,qbos:[{response_id:2,sdr_user_id:1024,atl_user_id:1004}]},nameOf)
 assert.deepEqual(july.map(o=>o.name),['Hitesh M (former)','Karan H'],'his past records keep him selectable for that period')
 const src=readFileSync(new URL('./prototype.ts',import.meta.url),'utf8')
 assert.match(src,/if\(r\.day>=from&&r\.day<=to\)for\(const tag of \[r\.sdrAtl,r\.clientAtl\]\)/,'Today’s Story chips: former ATLs only from records inside the selected dates')
 const grid=readFileSync(new URL('../../features/prototype/story-sdr-grid-model.ts',import.meta.url),'utf8')
 assert.match(grid,/p\.role===role&&!p\.former/,'edit pickers offer current people only')
})

test('current actions belong to the SDR’s current ATL, or the TL for an inactive SDR; former rows need production',async()=>{
 const {actionAtlOf,keepFormerRow}=await import('../../features/prototype/story-sdr-management-model.ts')
 const d={people:[{user_id:2,display_name:'Bea',role:'ATL'},{user_id:4,display_name:'Hitesh',role:'ATL',former:true},{user_id:31,display_name:'Moved SDR',role:'SDR'},{user_id:30,display_name:'Inactive SDR',role:'SDR',former:true}],scope:{sdrAtl:{'31':2,'30':4}}}
 assert.equal(actionAtlOf(d,31),2,'a current SDR’s overdue follow-up shows under their current ATL')
 assert.equal(actionAtlOf(d,30),null,'an inactive SDR’s actions go to the TL, not the former ATL')
 assert.equal(actionAtlOf({...d,scope:{sdrAtl:{'31':4}}},31),null,'never under a former ATL')
 assert.equal(keepFormerRow(true,0),false,'a former row with only zeros or -100% growth is dropped')
 assert.equal(keepFormerRow(true,3),true)
 assert.equal(keepFormerRow(false,0),true,'current people always show')
})
