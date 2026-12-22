import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {employeeDestinations,legacyDestinations,visibleSavedPaths,searchDestinations,isDestination,workspaceKind,currentDestination,INSIGHT_TOOLS,CHAMPIONSHIP_TOOLS} from '../src/features/lynx-og/navigation.ts'
const person={id:'synthetic',name:'Synthetic Employee',role:'sdr',admin:false,readOnly:false}
const paths=(p,allowed=false)=>employeeDestinations(p,allowed).map(d=>d.href)
test('verified home does not infer admin, SDRTL or COE access',()=>{
 assert.ok(paths(person).includes('/story/workspace'))
 assert.ok(paths(person).includes('/SDR/Workspaces'))
 assert.ok(paths(person).includes('/SDRChat'))
 assert.equal(paths(person).includes('/AdminControl'),false)
 assert.equal(paths(person).includes('/SDRTL'),false)
 assert.equal(paths({...person,role:'tl'}).includes('/SDRTL'),false)
 assert.equal(paths({...person,role:'tl'},true).includes('/SDRTL'),true)
 assert.equal(paths({...person,role:'coe_atl'}).includes('/COEOps'),true)
 assert.equal(paths({...person,role:'coe'}).includes('/COEOps'),false)
})
test('admin and management visibility follow existing verified claims',()=>{
 assert.equal(paths({...person,admin:true}).includes('/Insights/admin'),true)
 assert.equal(paths({...person,readOnly:true}).includes('/AdminControl'),true)
 assert.equal(paths({...person,admin:true,readOnly:true}).includes('/Insights/admin'),false)
 assert.equal(paths({...person,role:'coe',admin:true}).includes('/Championship'),false)
 assert.equal(paths({...person,role:'sdr',admin:true}).includes('/Championship'),true) // existing gated SDR route, not a release grant
})
test('stored paths cannot add destinations',()=>{
 const d=employeeDestinations(person,false)
 assert.deepEqual(visibleSavedPaths(['/AdminControl','/SDRTL','/story/workspace','/story/workspace',42],d),['/story/workspace'])
 assert.deepEqual(visibleSavedPaths(null,d),[])
 assert.ok(searchDestinations(d,'sdr workspace').some(item=>item.href==='/SDR/Workspaces'))
 assert.equal(searchDestinations(d,'meeting workspace').some(item=>item.href==='/PM'),false)
 assert.equal(searchDestinations(d,'admin control').length,0)
})
test('legacy domain and record routes remain present without adding private controls',()=>{
 const d=legacyDestinations('sir')
 assert.equal(d.some(x=>x.href==='/DomainEngine'),true)
 assert.equal(d.some(x=>x.href==='/history'),true)
 assert.equal(d.some(x=>x.href==='/AdminControl'),false)
 assert.equal(d.some(x=>x.href==='/SDRTL'),false)
 assert.equal(isDestination('/MarketIntelligence/evidence',d.find(x=>x.href==='/MarketIntelligence')),true)
})

test('expanded OG navigation routes are registered; route families and aliases preserve exact selection',()=>{
 const all=employeeDestinations({...person,role:'tl',admin:true},true,true)
 assert.equal(new Set(all.map(d=>d.href)).size,all.length)
 assert.equal(workspaceKind('/MyWorkspace'),'home')
 assert.equal(workspaceKind('/DomainEngine'),'domain')
 assert.equal(workspaceKind('/MarketIntelligence/evidence'),'market')
 assert.equal(workspaceKind('/COEOps'),'operations')
 assert.equal(workspaceKind('/Insights/admin'),'admin')
 assert.equal(workspaceKind('/Insights/sdr/CallInsights/SAGI'),'insights')
 assert.equal(workspaceKind('/Client360'),'championship')
 assert.equal(workspaceKind('/SDRTL'),'sdrtl')
 assert.equal(workspaceKind('/SDRChat'),'chat')
 assert.equal(currentDestination('/Insights/clients',all)?.href,'/Insights/clients')
 assert.equal(currentDestination('/Insights/client/Example',all)?.href,'/Insights/clients')
 assert.equal(currentDestination('/Insights/sdr/example',all)?.href,'/Insights/sdrs')
 assert.equal(currentDestination('/Operations',all)?.href,'/COEOps')
 assert.equal(currentDestination('/Insights/admin',all)?.href,'/Insights/admin')
 for(const d of [...INSIGHT_TOOLS,...CHAMPIONSHIP_TOOLS])assert.ok(d.href.startsWith('/'))
 assert.equal(paths({...person,role:'coe'}).includes('/COEOps'),false)
 assert.equal(paths({...person,role:'management',readOnly:true}).includes('/SDRTL'),false)
})


test('Motion Hub uses direct workspace cards with no redundant preview panel',()=>{
 const shell=readFileSync(new URL('../src/features/lynx-og/shell.tsx',import.meta.url),'utf8')
 const css=readFileSync(new URL('../src/features/lynx-og/reference-mono.css',import.meta.url),'utf8')
 assert.doesNotMatch(shell,/hub-preview|WORKSPACE PREVIEW|setHovered/)
 assert.doesNotMatch(css,/hub-preview|previewSlide/)
 assert.match(shell,/className="hub-tile-link"[\s\S]*?to=\{d.href\} onClick=\{\(\)=>setOpen\(false\)\}/)
 assert.match(shell,/onClick=\{\(\)=>toggleFavorite\(d.href\)\}/)
 assert.match(shell,/e.key==='ArrowDown'&&shown.length/)
 assert.match(shell,/e.key==='Enter'&&shown.length/)
 assert.match(shell,/e.key==='ArrowDown'\|\|e.key==='ArrowUp'/)
 assert.match(shell,/onCancel=\{e=>\{e.preventDefault\(\);close\(\)\}\}/)
 assert.match(css,/\.og-ref-mono \.hub-tiles\{[^}]*flex:0 0 auto/)
 assert.match(css,/\.og-ref-mono \.hub-work-heading\{[^}]*flex:0 0 auto/)
 assert.match(css,/\.og-ref-mono \.hub-work\{overflow-y:auto/)
 assert.match(css,/\.og-ref-mono \.hub-tile:hover,.og-ref-mono \.hub-tile:focus-within/)
 assert.match(css,/animation:tileIn/)
})

test('private Insights destinations follow live access, not operational role or browser navigation',()=>{
 const denied=employeeDestinations({...person,role:'tl'},true,false)
 assert.equal(denied.some(x=>x.href==='/Insights/management'),false)
 assert.equal(denied.some(x=>x.href==='/Insights'),true)
 const granted=employeeDestinations(person,false,true)
 for(const p of ['/Insights/management','/Insights/compare','/Insights/clients','/Insights/sdrs'])assert(granted.some(x=>x.href===p))
 const viewer=employeeDestinations({...person,role:'management',readOnly:true},false,true)
 assert(viewer.some(x=>x.href==='/Insights/clients'))
})

test('SDR cannot discover /PM; ATL, TL, PM and APM can find only their existing scoped meeting tools',()=>{
 for(const role of ['sdr','coe','management']){
  const destinations=employeeDestinations({...person,role},false,true)
  assert.equal(destinations.some(item=>item.href==='/PM'),false,role)
 }
 for(const role of ['atl','tl','pm','apm']){
  const destinations=employeeDestinations({...person,role},false,false)
  assert.equal(destinations.filter(item=>item.href==='/PM').length,1,role)
 }
 assert.equal(employeeDestinations({...person,role:'sdr',admin:true},true,true)
  .some(item=>item.href==='/PM'),false,'admin UI grants do not implicitly create PM operational access')
})

test('COE dashboard navigation is available to verified COE staff and Admins only',()=>{
 for(const role of ['coe','coe_atl','coe_tl']){
  const list=paths({...person,role})
  assert.ok(list.includes('/COE/Dashboard'),role)
  assert.equal(list.includes('/AdminControl'),false,role)
 }
 for(const role of ['sdr','atl','tl','pm','apm','management'])assert.equal(paths({...person,role}).includes('/COE/Dashboard'),false,role)
 assert.ok(paths({...person,admin:true}).includes('/COE/Dashboard'))
 assert.equal(paths({...person,role:'coe',readOnly:true,admin:true}).includes('/COE/Dashboard'),false)
 assert.equal(legacyDestinations('sir').some(d=>d.href==='/COE/Dashboard'),false)
})


test('PM gains Operations Hub only; APM and unrelated roles remain unchanged',()=>{
 assert.deepEqual(paths({...person,role:'pm'}),['/story/workspace','/PM','/COEOps']);
 assert.deepEqual(paths({...person,role:'apm'}),['/story/workspace','/PM']);
 assert.ok(paths({...person,role:'pm',admin:true}).includes('/COEOps'));
 for(const role of ['sdr','coe','apm','management'])assert.equal(paths({...person,role}).includes('/COEOps'),false,role);
 for(const role of ['atl','tl','coe_atl','coe_tl'])assert.ok(paths({...person,role}).includes('/COEOps'),role);
 for(const path of ['/COOControl','/Client360','/RaceControl','/COE/Dashboard','/AdminControl'])assert.equal(paths({...person,role:'pm'}).includes(path),false,path);
});
