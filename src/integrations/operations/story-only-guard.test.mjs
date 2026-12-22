import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {storyRedirectFor} from '../../features/lynx-otp/story-only.ts'

test('non-Super-Admins opening older pages land on the matching Story page',()=>{
 const cases={'/Insights':'/story/','/insights/':'/story/','/Insights/management':'/story/','/Insights/compare':'/story/performance',
  '/Insights/pace':'/story/performance','/Insights/clients':'/story/clients','/Insights/client/Phillips Precision':'/story/clients',
  '/Insights/sdrs':'/story/workspace','/Insights/sdr/1026':'/story/workspace','/Insights/clusters':'/story/workspace','/Insights/meetings':'/story/workspace',
  '/Insights/sdr/CallInsights/SAGI':'/story/workspace','/Insights/admin':'/story/workspace','/PM':'/story/workspace','/pm/':'/story/workspace',
  '/SDRTL':'/story/workspace','/AdminControl':'/story/workspace','/MyWorkspace':'/story/workspace','/Workspaces':'/story/workspace',
  '/SDR':'/story/workspace','/SDR/Workspaces':'/story/workspace','/ATLClusters':'/story/workspace','/Championship':'/story/',
  '/RaceControl':'/story/','/Performance':'/story/','/TeamPrincipal':'/story/','/COOControl':'/story/','/Client360':'/story/clients/portfolio',
  '/operations':'/story/work/operations','/COEOps':'/story/work/operations','/Campaigns':'/story/work/campaigns',
  '/prototype':'/story/','/prototype/Clients':'/story/clients','/prototype/sdr/atl':'/story/workspace','/prototype/unknown':'/story/workspace'}
 for(const [path,to] of Object.entries(cases))assert.equal(storyRedirectFor(path,'',false),to,path)
})

test('kept pages and Story itself stay open for everyone',()=>{
 for(const path of ['/DomainEngine','/ProspectingPreview','/SDRChat','/exports','/story','/story/workspace','/story/work/coe-intelligence','/story/clients/2037','/','/Login'])
  assert.equal(storyRedirectFor(path,'',false),null,path)
})

test('COE Intelligence moves into Story; empty SIR pages and Market Intelligence retire for non-Super-Admins',()=>{
 assert.equal(storyRedirectFor('/coe/dashboard','',false),'/story/work/coe-intelligence')
 assert.equal(storyRedirectFor('/COE/Dashboard/','',false),'/story/work/coe-intelligence')
 for(const path of ['/history','/clients','/suppression','/qbo','/analytics','/market-analytics','/MarketIntelligence','/MarketIntelligence/evidence'])
  assert.equal(storyRedirectFor(path,'',false),'/story/workspace',path)
 for(const path of ['/coe/dashboard','/history','/MarketIntelligence','/market-analytics'])assert.equal(storyRedirectFor(path,'',true),null,path)
 const app=readFileSync(new URL('../../App.tsx',import.meta.url),'utf8')
 assert.match(app,/\['\/history','\/clients','\/suppression','\/qbo','\/analytics','\/market-analytics','\/marketintelligence'\]\.includes/,'retired pages pass through the sign-in gate so the redirect runs')
})

test('Super Admins keep every older page',()=>{
 for(const path of ['/AdminControl','/Insights','/PM','/SDRTL','/MyWorkspace','/Insights/admin','/Campaigns'])assert.equal(storyRedirectFor(path,'',true),null,path)
})

test('the guard runs in SlackOtpGate on the server-derived Super Admin flag; links point at Story; no API is touched',()=>{
 const gate=readFileSync(new URL('../../features/lynx-otp/login.tsx',import.meta.url),'utf8')
 assert.match(gate,/storyRedirectFor\(location\.pathname,location\.search,self\.superAdmin===true\)/)
 assert.match(gate,/if\(storyOnly\)return <Navigate to=\{storyOnly\} replace\/>/)
 assert.match(readFileSync(new URL('../../features/lynx-og/navigation.ts',import.meta.url),'utf8'),/export const HOME:Destination=\{href:'\/story\/workspace'/)
 assert.match(readFileSync(new URL('../../features/lynx-og/route-status.tsx',import.meta.url),'utf8'),/<Link to="\/story\/workspace">My workspace<\/Link>/)
 const app=readFileSync(new URL('../../App.tsx',import.meta.url),'utf8')
 assert.match(app,/route==='\/campaigns'\|\|route==='\/workspaces'/)
 const worker=readFileSync(new URL('../../worker.ts',import.meta.url),'utf8')
 assert.doesNotMatch(worker,/storyRedirectFor|story-only/)
})
