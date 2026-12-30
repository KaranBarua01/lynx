import {STORY_PERIODS,STORY_COMPARISONS,STORY_CLIENT_SCOPES,storyPeriodRange,storyMonthOffset,storyDayCount,resolveStorySelection,validStoryRange} from '../../lib/story-reporting-period.ts'
import {storyAppearanceMessage} from '../../features/prototype/story-appearance.ts'
import {appearancePalette,contrast,DEFAULT_APPEARANCE} from '../../features/lynx-og/theme.ts'
import {workspaceVariables} from '../../features/lynx-og/workspace-palette.ts'
import {Script,createContext,runInContext} from 'node:vm'
import test from 'node:test'
import assert from 'node:assert/strict'
import {workspaceRegisterLinks,isCoeWorkspaceRole,isCoeWorkspacePath,canUseCoeWorkspace,canUseStoryCampaigns,canUseClientManagement,isStoryPath,prototypePathForStory,toStoryHref,storySpaces,searchStory,storyChapter,isStoryRolePath,toRoleStoryHref,STORY_PRIMARY,STORY_CHAPTERS,storyPrimary,storyDockPrimary,pmWorkspaceRegister,pmWorkspaceHref} from '../../features/prototype/story-paths.ts'
import {storyRoute} from '../../features/prototype/story-model.ts'
import {employeeDestinations} from '../../features/lynx-og/navigation.ts'
import {readFileSync} from 'node:fs'
test('Story has two primary destinations, preserves old detail aliases and prototype URLs',()=>{
 assert.deepEqual(STORY_PRIMARY.map(x=>x.href),['/story/','/story/workspace'])
 assert.equal(STORY_CHAPTERS.length,5) // internal compatibility routes, not navigation
 assert.equal(isStoryPath('/storyboard'),false)
 assert.equal(isStoryPath('/story/'),true)
 assert.equal(storyRoute('/story/').section,'Today')
 assert.equal(storyRoute('/story/clients/2001').clientId,2001)
 assert.equal(storyRoute('/story/roles').section,'Today')
 assert.equal(storyRoute('/story/roles/performance').section,'Performance')
 assert.equal(storyRoute('/story/roles/clients/2001').clientId,2001)
 assert.equal(isStoryRolePath('/story/rolesx'),false)
 assert.equal(toRoleStoryHref('/prototype/PM?person=7&days=30'),'/story/roles/workspace?person=7&days=30&role=PM')
 assert.equal(toRoleStoryHref('/prototype/Performance?role=PM&person=7'),'/story/roles/performance?role=PM&person=7')
 assert.equal(toRoleStoryHref('/story/'),'/story/')
 assert.equal(storyChapter('/story/targets'),'Clients')
 assert.equal(storyRoute('/story/work/meetings'),null)
 assert.equal(prototypePathForStory('/story/work/meetings'),'/prototype/PM/ClientManagement/Meetings')
 assert.equal(toStoryHref('/prototype/Client360/2001?from=2026-11-01&to=2026-12-01'),'/story/clients/2001/evidence?from=2026-11-01&to=2026-12-01')
 assert.equal(toStoryHref('/prototype/SDR/TL?person=12&days=7'),'/story/workspace?days=7')
 assert.equal(toStoryHref('/PM'),'/PM')
 assert.equal(storyChapter('/story/work/operations'),'Work')
})
test('Story search discovers existing authorized work tools, never inactive championship routes or unauthorized control',()=>{
 const sdr={id:'x',name:'SDR',role:'sdr',admin:false,readOnly:false},pm={...sdr,role:'pm'},tl={...sdr,role:'tl'}
 const ss=storySpaces(sdr,employeeDestinations(sdr,false,false))
 assert.ok(!ss.some(s=>s.href==='/PM'||s.href==='/SDRTL'||s.href==='/Campaigns'||s.href==='/Championship'))
 assert.ok(ss.some(s=>s.href==='/story/work/campaigns'),'SDR uses the scoped native Campaign Register')
 const ps=storySpaces(pm,employeeDestinations(pm,false,false))
 assert.ok(ps.some(s=>s.href==='/PM'));assert.ok(ps.some(s=>s.href==='/COEOps'));assert.ok(ps.some(s=>s.href==='/Campaigns'))
 const ts=storySpaces(tl,employeeDestinations(tl,true,true))
 assert.ok(searchStory(ts,'sdr tl management').some(s=>s.href==='/SDRTL'))
 assert.ok(!storySpaces(tl,employeeDestinations(tl,false,true)).some(s=>s.href==='/SDRTL'))
 const owner={...pm,admin:true,superAdmin:true};const os=storySpaces(owner,employeeDestinations(owner,true,true));for(const href of ['/AdminControl','/SDRTL','/PM','/COE/Dashboard','/DomainEngine','/Insights/sdr/CallInsights/SAGI'])assert.ok(os.some(s=>s.href===href),href)
})
test('Story gate is fail-closed; verified login defaults to personal workspace; direct destinations and preview remain guarded',()=>{
 const app=readFileSync(new URL('../../App.tsx',import.meta.url),'utf8'),gate=readFileSync(new URL('../../features/lynx-otp/login.tsx',import.meta.url),'utf8'),story=readFileSync(new URL('../../features/prototype/story.tsx',import.meta.url),'utf8')
 assert.match(app,/if\(route==='\/story'\|\|route\.startsWith\('\/story\/'\)\)[\s\S]*?if\(otpMode!=='enabled'\)[\s\S]*?<SlackOtpGate>/)
 assert.match(gate,/const workspaceHome=isOgPreview\?'\/MyWorkspace':'\/story\/workspace'/)
 assert.match(gate,/if\(self&&\['\/','\/login'\]\.includes\(location\.pathname[\s\S]*?return <Navigate to=\{workspaceHome\} replace\/>/)
 assert.match(gate,/const who=await check\(\)[\s\S]*?if\(!who\)\{setError\('The browser could not retain your secure session\.'\);return\}[\s\S]*?setSelf\(who\)/)
 assert.doesNotMatch(gate,/OgLoginSuccess|onStory|setWelcome/)
 const loginView=readFileSync(new URL('../../features/lynx-og/magnetic-login.tsx',import.meta.url),'utf8')
 assert.doesNotMatch(loginView,/story-entry-option|Choose how you want to work/)
 const shell=readFileSync(new URL('../../features/lynx-og/shell.tsx',import.meta.url),'utf8')
 assert.match(shell,/<Link to=\{workspaceHome\}>My Workspace/)
 assert.match(shell,/<Link to="\/MyWorkspace">Existing tools/)
 assert.match(shell,/workspaceHome=identity&&!isOgPreview\?'\/story\/workspace':'\/MyWorkspace'/)
 assert.doesNotMatch(shell,/story-g2|G2Dock|g2-story/)
 assert.match(app,/Retire the alternate G2 UI/)
 assert.match(app,/suffix\.replace[\s\S]*?'\/story\/workspace'/)
 assert.match(story,/if\(!story\)return perspective\(data,params.get\('role'\),params.get\('person'\)\)/)
 assert.match(story,/person.user_id===data.viewer_user_id&&person.role.toLowerCase\(\)===shell\?\.identity\?\.role/)
})

test('All verified employees can explore live role layouts without live impersonation',()=>{
 const user={id:'demo',name:'Demo',role:'sdr',admin:false,readOnly:false}
 assert.ok(storySpaces(user,employeeDestinations(user,false,false)).some(s=>s.href==='/story/roles'))
 assert.deepEqual(storySpaces(undefined,[]),[])
 const explorer=readFileSync(new URL('../../features/prototype/story-role-explorer.tsx',import.meta.url),'utf8')
 const sample=readFileSync(new URL('../../../public/story-role-preview.html',import.meta.url),'utf8')
 assert.match(explorer,/<StoryWorkspace\/>/)
 assert.doesNotMatch(explorer,/iframe|allow-same-origin|fetch\(/)
 assert.ok(storySpaces(user,employeeDestinations(user,false,false)).some(s=>s.href==='/story/targets'))
 assert.doesNotMatch(sample,/\bfetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie/)
 assert.match(sample,/Fictional records and session-only changes/)
 for(const role of ['SDR TL','SDR ATL','SDR','COE TL','COE ATL','COE','PM','APM','Super Admin'])assert.ok(sample.includes("'"+role+"':"))
})

test('new Story landing and SDR work use aggregate and verified actor data, not role URL parameters',()=>{const page=readFileSync(new URL('../../features/prototype/page.tsx',import.meta.url),'utf8'),ui=readFileSync(new URL('../../features/prototype/story-simple.tsx',import.meta.url),'utf8'),nav=readFileSync(new URL('../../features/prototype/story-navigation.tsx',import.meta.url),'utf8');assert.match(page,/<OrganizationStory\/>/);assert.match(page,/<SdrPersonalStory\/>/);assert.match(ui,/view:'organization-intelligence'/);assert.match(ui,/sandbox="allow-scripts allow-downloads"/);assert.match(ui,/event\.source!==child/);assert.match(ui,/event\.origin!=='null'/);assert.match(ui,/\/api\/lynx-auth\/story\/sdr-register/);assert.doesNotMatch(ui,/view:'roles'|Story person|Story perspective/);assert.match(nav,/withMarketIntelligence\(storyDockPrimary\(identity\),marketIntelligence\)\.map/);assert.doesNotMatch(nav,/Where to next\?/);const table=readFileSync(new URL('../../features/prototype/story-dense-register.tsx',import.meta.url),'utf8');assert.match(table,/PAGE_SIZES=\[10,25,50,100,0\]/)})

test('Story shares Client Management for PM and ATL and adds one separate TL button',()=>{
 const identity={id:'fixture',name:'Fixture',role:'pm',admin:false,readOnly:false}
 assert.deepEqual(storyDockPrimary(identity).map(x=>x.href),['/story/','/story/workspace','/story/clients'])
 for(const role of ['sdr','atl','tl','pm','apm','coe','coe_atl','coe_tl','management']){
  assert.equal(storyDockPrimary({...identity,role}).length,role==='tl'?4:['pm','sdr','atl'].includes(role)?3:2)
  assert.equal(canUseClientManagement({...identity,role}),['pm','atl','tl'].includes(role))
  assert.equal(canUseClientManagement({...identity,role,readOnly:true}),false)
  assert.equal(storyPrimary({...identity,role}).length,role==='pm'?3:2)
 }
 assert.equal(storyChapter('/story/account-intelligence'),'Clients')
 const page=readFileSync(new URL('../../features/prototype/page.tsx',import.meta.url),'utf8')
 assert.ok(page.includes("if(actual==='sdr')return <SdrPersonalStory"))
 assert.ok(page.includes("if(actual==='atl'||actual==='tl')return <SdrManagementStory"))
 assert.match(page,/canUseClientManagement\(shell\?\.identity\)&&\(actual!=='tl'\|\|params\.get\('workspace'\)==='management'\)/)
 assert.deepEqual(storyDockPrimary({...identity,role:'tl'}).map(x=>x.href),['/story/','/story/workspace','/story/clients','/story/clients?workspace=management'])
 assert.ok(page.includes("return <Navigate replace to=\"/story/workspace\"/>"))
})
 
test('PM Story reuses the original guarded native action and campaign creation implementations',()=>{
 const read=(path)=>readFileSync(new URL('../../features/'+path,import.meta.url),'utf8')
 const story=read('prototype/story-pm.tsx'),native=read('pm-workspace/page.tsx'),campaign=read('operations/campaign-launcher.tsx')
 assert.match(story,/NativeMeetingActions key=\{meetingAction\} embeddedMeeting=/)
 const register=read('prototype/story-campaign-register.tsx')
 assert.match(story,/<StoryCampaignRegister\/>/)
 assert.match(register,/NativeCampaignCreator key=\{clientId\} search="" createOnly clientId=\{clientId\}/)
 assert.match(story,/aria-label="Meeting status"/)
 assert.match(story,/aria-label="Meeting period"/)
 assert.doesNotMatch(story,/Meeting quick filters|to=\{'\/PM\?'/)
 assert.doesNotMatch(story,/method:'POST'/)
 assert.match(native,/if\(!embedded\)void load\(\)/)
 assert.match(native,/embeddedMeeting\.onChanged\(\);else await load\(\)/)
 assert.match(native,/expectedVersion:m\.activityVersion/)
 assert.match(native,/expectedUpdatedAt:m\.masterUpdatedAt/)
 assert.match(native,/canAssignPm&&\(!selected\.meeting\.assignedPmMemberId\|\|access\.canReassignPm\)/)
 assert.match(native,/!selected\|\|saving\|\|detailStale/)
 assert.match(campaign,/createOnly\?Promise\.resolve\(\[\]\):getCampaigns\(\)/)
 assert.match(campaign,/!canCreate\|\|!clients\.some/)
 assert.match(campaign,/if\(createOnly\)\{onCreated\?\.\(result\.campaign_id\)\}/)
})

test('native Story campaign register is actual-identity gated and shares all guarded authoring and task actions',()=>{
 const identity={id:'fixture',name:'Fixture',role:'pm',admin:false,readOnly:false}
 for(const role of ['pm','apm','atl','tl','coe','coe_atl','coe_tl','sdr']){
  assert.equal(canUseStoryCampaigns({...identity,role}),true)
  assert.ok(storySpaces({...identity,role},[]).some(s=>s.href==='/story/work/campaigns'))
  assert.equal(canUseStoryCampaigns({...identity,role,readOnly:true}),false)
 }
 for(const role of ['management','unknown']){
  assert.equal(canUseStoryCampaigns({...identity,role}),false)
  assert.ok(!storySpaces({...identity,role},[]).some(s=>s.href==='/story/work/campaigns'))
 }
 assert.equal(canUseStoryCampaigns(undefined),false)
 assert.equal(canUseStoryCampaigns({...identity,role:'sdr',superAdmin:true}),true)
 assert.equal(canUseStoryCampaigns({...identity,superAdmin:true,readOnly:true}),false)
 const read=path=>readFileSync(new URL('../../features/'+path,import.meta.url),'utf8')
 const pm=read('prototype/story-pm.tsx'),management=read('prototype/story-sdr-management.tsx'),register=read('prototype/story-campaign-register.tsx'),page=read('prototype/page.tsx'),role=read('prototype/role-workspace.tsx'),launcher=read('operations/campaign-launcher.tsx'),forms=read('operations/campaign-content-forms.tsx')
 assert.match(pm,/<StoryCampaignRegister\/>/)
 assert.match(register,/onCreated=\{choose\}/)
 assert.doesNotMatch(pm,/to="\/Campaigns"|function CampaignDetails/)
 assert.doesNotMatch(pm,/setError\(''\);setCampaign\(null\)/)
 assert.match(management,/!previewRole&&canUseStoryCampaigns/)
 assert.match(management,/tab==='campaigns'&&canManageCampaigns&&<StoryCampaignRegister/)
 assert.match(register,/getClientCampaignRegister\(ctrl.signal\)/)
 assert.match(register,/getCampaignRegister\(ctrl.signal,clientId\)/)
 assert.match(register,/NativeCampaignWorkspace key=\{campaignId\} campaignId=\{campaignId\} pageMode/)
 assert.match(register,/NativeCampaignCreator key=\{clientId\} search="" createOnly clientId=\{clientId\}/)
 assert.match(page,/canonical==='\/story\/work\/campaigns'/)
 assert.match(role,/\(personalOnly\|\|ownerView\)&&!explorer&&canUseStoryCampaigns/)
 assert.match(launcher,/<CampaignWorkspaceDrawer key=\{selectedId\}/)
 const drawer=launcher.slice(launcher.indexOf('export function CampaignWorkspaceDrawer'))
 assert.match(drawer,/getCampaignDetail\(campaignId,controller.signal\)/)
 assert.doesNotMatch(drawer,/getCampaigns\(|getCampaignClients\(/)
 assert.match(drawer,/<CampaignContentPanel/)
 assert.match(drawer,/updateCampaignTask\(campaignId,selectedTask/)
 assert.match(drawer,/addCampaignNote\(campaignId,selectedTask.record_id/)
 assert.match(drawer,/onDirtyChange=\{setContentDirty\}/)
 assert.match(drawer,/Discard unsaved campaign edits/)
 assert.match(forms,/onDirtyChange\?\.\(edit\)/)
 assert.match(forms,/onBusyChange\?\.\(busy\)/)
})

test('every authorized Story campaign opens a permanent individual page and retains native permissions',()=>{
 const read=path=>readFileSync(new URL('../../features/'+path,import.meta.url),'utf8')
 const page=read('prototype/page.tsx'),register=read('prototype/story-campaign-register.tsx'),drawer=read('operations/campaign-launcher.tsx'),evidence=read('operations/campaign-evidence-panel.tsx')
 assert.match(register,/expectedClientId=\{clientId\}/)
 assert.match(page,/<StoryClientCampaignPage key=/)
 assert.match(page,/<Navigate replace to=\{storyCampaignHref\(id\)\}/)
 assert.match(page,/if\(!id\|\|!canUseStoryCampaigns\(shell\?\.identity\)\)/)
 assert.match(page,/if\(id\)return <Navigate replace to=\{storyCampaignHref\(id\)\}/)
 assert.match(drawer,/return pageMode\?workspace:createPortal/)
 assert.match(drawer,/Original campaign brief · starting point/)
 assert.match(drawer,/<StudioTeam/)
 assert.match(read('operations/campaign-studio.tsx'),/Team responsibilities/)
 assert.match(drawer,/<CampaignEvidencePanel/)
 assert.match(evidence,/changeCampaignEvidence\(campaign\.campaign_id/)
 assert.match(evidence,/Correction reason \*/)
 assert.match(evidence,/Daily qualifying QBOs/)
 assert.match(evidence,/Cumulative qualifying QBOs/)
})

test('client workspace has five views and preserves canonical campaign identity in durable links',async()=>{
 const {CLIENT_VIEWS,clientWorkspaceView,storyClientHref,storyCampaignHref,clientIdFromCampaign}=await import('../../features/prototype/story-client-workspace-model.ts')
 assert.deepEqual(CLIENT_VIEWS.map(x=>x[0]),['overview','campaigns','qbos','intelligence','activity'])
 assert.equal(clientWorkspaceView('unknown'),'overview')
 assert.equal(clientIdFromCampaign('2001-01-12-2026-02'),2001)
 assert.equal(clientIdFromCampaign('0-01-12-2026'),null)
 assert.equal(storyCampaignHref('2001-01-12-2026'),'/story/client/2001?view=campaigns&campaign=2001-01-12-2026')
 assert.equal(storyClientHref(2001,'campaigns','?days=30&role=PM','2002-01-12-2026'),'/story/client/2001?days=30&view=campaigns')
 assert.equal(storyClientHref(2001,'overview','?view=campaigns&campaign=2001-01-12-2026&from=2026-12-01'),'/story/client/2001?from=2026-12-01')
 const read=path=>readFileSync(new URL('../../features/'+path,import.meta.url),'utf8')
 assert.match(read('operations/campaign-launcher.tsx'),/d\.campaign\.client_id!==expectedClientId/)
 assert.match(read('prototype/story-campaign-register.tsx'),/onNavigationLockChange=\{setLocked\}/)
});

test('Progressive Clients keeps old routes, role scopes and the native campaign creator',()=>{
 const read=path=>readFileSync(new URL('../../features/'+path,import.meta.url),'utf8')
 const route=read('prototype/page.tsx'),shell=read('lynx-og/shell.tsx'),pm=read('prototype/story-pm.tsx'),campaign=read('operations/campaign-launcher.tsx'),rail=read('prototype/story-progressive.tsx')
 assert.match(route,/canonical==='\/story\/account-intelligence'/)
 assert.match(route,/canonical==='\/story\/clients'/)
 assert.match(shell,/placement="header"/)
 assert.match(shell,/placement="mobile"/)
 assert.match(pm,/<CompactPortfolio/)
 assert.match(pm,/accountsOnly&&showPortfolioPerformance&&<AccountPerformanceTable/)
 assert.match(pm,/aria-label="Operations views"/)
 assert.match(rail,/identity\.id.*identity\.role/)
 assert.match(campaign,/const brief=!createOnly\|\|fullBrief\?cleanBrief\(/)
 assert.match(campaign,/campaignIntelligenceGaps\(\{name:form\.name,brief\}\)/)
 assert.match(campaign,/<CampaignIntelligenceImport/)
 assert.match(campaign,/Campaign direction \/ objective/)
 assert.match(campaign,/useState<StudioTab>\('overview'\)/)
 assert.match(campaign,/<StudioOverview/)
 assert.match(campaign,/<StudioCollaborativeExecution/)
 const studio=read('operations/campaign-studio.tsx')
 assert.match(studio,/<StudioTaskExplorer/)
 assert.match(studio,/collaborativeGroups\(detail\)/)
 assert.match(campaign,/workspace=\{selectedOutcome\?outcomeWorkspace:taskWorkspace\}/)
 assert.match(studio,/<CampaignJourney/)
 assert.match(studio,/<CampaignTimeline/)
 assert.match(studio,/useState<'journey'\|'schedule'>\('journey'\)/)
 assert.match(campaign,/<StudioResultsIntro/)
 assert.match(campaign,/<StudioActivity/)
})

test('Unified workspace geometry is presentation-only and role navigation retains its existing scopes',()=>{
 const read=path=>readFileSync(new URL('../../features/'+path,import.meta.url),'utf8')
 const shell=read('lynx-og/shell.tsx'),css=read('lynx-og/workspace-layout.css'),rail=read('prototype/story-progressive.tsx')
 assert.match(shell,/data-og-layout=\{fluid\?'fluid':'focused'\}/)
 assert.match(shell,/showLauncher=\{!story\}/)
 assert.match(css,/\.og-shell\.og-scope .og-shell-content\[data-og-layout="fluid"\]>\.og-stage2-body\{\s*width:100%;max-width:none/)
 assert.match(css,/\.pi-directory-list\{max-height:none;overflow:visible\}/)
 assert.match(css,/grid-template-columns:48px minmax\(0,1fr\)/)
 assert.match(rail,/identity\.id.*identity\.role.*scope/)
 for(const path of ['prototype/story-pm.tsx','prototype/story-simple.tsx','prototype/story-sdr-management.tsx','prototype/role-workspace.tsx','admin-control/page.tsx','coe-dashboard/page.tsx'])assert.match(read(path),/<ProgressiveFrame/)
})

test('PM registers are URL-backed, full width and respect the existing campaign role gate',()=>{
 assert.equal(pmWorkspaceRegister('',true),'meetings')
 assert.equal(pmWorkspaceRegister('?register=campaigns',true),'campaigns')
 assert.equal(pmWorkspaceRegister('?register=campaigns',false),'meetings')
 assert.equal(pmWorkspaceRegister('?register=invalid',true),'meetings')
 assert.equal(pmWorkspaceHref('campaigns','?meetingFrom=2026-12-04&register=meetings'),'/story/workspace?meetingFrom=2026-12-04&register=campaigns')
 const read=path=>readFileSync(new URL('../../features/'+path,import.meta.url),'utf8')
 assert.match(read('prototype/story-pm.tsx'),/<ProgressiveFrame enabled=\{!registersOnly\|\|clientMeetings\} rail=\{rail\}/)
 assert.match(read('prototype/story-pm.tsx'),/pmWorkspaceRegister\(location.search,canManageCampaigns\)/)
 assert.match(read('prototype/story-navigation.tsx'),/placement==='header'&&identity\?\.role==='pm'&&canUseStoryCampaigns\(identity\)/)
 assert.match(read('prototype/story-navigation.tsx'),/aria-label="Choose workspace register"/)
})

test('COE research workspace is native for verified COE roles and explicitly discoverable for Super Admin',()=>{
 const identity={id:'fixture',name:'Fixture',role:'coe',admin:false,readOnly:false};
 for(const role of ['coe','coe_atl','coe_tl']){assert.equal(canUseCoeWorkspace({...identity,role}),true);assert.ok(storySpaces({...identity,role},[]).some(s=>s.href==='/story/work/coe'))}
 for(const role of ['pm','atl','tl','sdr','apm','management'])assert.equal(canUseCoeWorkspace({...identity,role}),false);
 const admin={...identity,role:'pm',admin:true,superAdmin:true};
 assert.ok(!storyDockPrimary(admin).some(s=>s.href==='/story/work/coe'));
 assert.deepEqual(workspaceRegisterLinks(admin).map(x=>x.id),['meetings','campaigns']);
 assert.equal(isCoeWorkspaceRole(admin),false);
 assert.equal(canUseCoeWorkspace(admin),true);
 assert.ok(!storySpaces(admin,[]).some(s=>s.href==='/story/work/coe'));
 for(const role of ['sdr','atl','tl','apm','management'])assert.deepEqual(workspaceRegisterLinks({...admin,role}),[]);
 assert.equal(isCoeWorkspacePath('/story/work/coe-delivery'),true);
 assert.equal(isCoeWorkspacePath('/story/work/coe'),true);
 assert.equal(isCoeWorkspacePath('/story/workspace'),false);
 const gate=readFileSync(new URL('../../features/prototype/story-sdr-management.tsx',import.meta.url),'utf8');
 assert.match(gate,/<option value="COE">COE — workspace<\/option>/);
 assert.match(gate,/navigate\('\/story\/work\/coe-delivery'\)/);
 assert.match(gate,/coeView\?children:role\?/);
 const route=readFileSync(new URL('../../features/prototype/page.tsx',import.meta.url),'utf8');
 assert.match(route,/ownerCoeView=\{owner\}/);
 assert.match(route,/owner\?<SdrManagementPreviewGate/);
 assert.deepEqual(workspaceRegisterLinks({...identity,role:'pm'}).map(x=>x.id),['meetings','campaigns']);
 for(const role of ['coe','coe_atl','coe_tl']){const links=workspaceRegisterLinks({...identity,role});assert.deepEqual(links.map(x=>x.id),['overview','coe','coe-intelligence','domain-engine']);assert.equal(links[2].href,'/story/work/coe-intelligence');assert.equal(links[3].href,'/DomainEngine');assert.equal(links[0].href,'/story/workspace');assert.equal(links[0].title,'Workspace Overview');assert.equal(links[1].href,'/story/work/coe-delivery');assert.equal(links[1].title,'Delivery & Accounts');}
 for(const role of ['sdr','atl','tl','apm','management'])assert.deepEqual(workspaceRegisterLinks({...identity,role}),[]);
 assert.deepEqual(workspaceRegisterLinks({...admin,readOnly:true}),[]);
 assert.equal(canUseCoeWorkspace({...admin,readOnly:true}),false);
 const ui=readFileSync(new URL('../../features/prototype/story-coe-workspace.tsx',import.meta.url),'utf8');
 assert.match(ui,/CampaignEvidencePanel/);assert.match(ui,/CampaignAdminPanel/);assert.match(ui,/ResizableCanvas/);assert.match(ui,/Submit research for ATL review/);assert.match(ui,/getResearchRegister/);
});

test('approved Today Story HTML runs grouped count arithmetic with no synthetic fallback',()=>{
 const html=readFileSync(new URL('../../features/prototype/today-story-intelligence.html',import.meta.url),'utf8')
 assert.doesNotMatch(html,/Aarav M\.|Meridian Precision|let seed=|lynx_SAMPLE_/)
 assert.match(html,/connect-src 'none'/)
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
 assert.ok(script);new Script(script)
 const context=createContext({window:{addEventListener(){}},fixture:{people:[{id:'s1',name:'Example SDR',cluster:'Example ATL'},{id:'s2',name:'Zero SDR',cluster:'Example ATL'}],clients:[{id:'c1',name:'Example Client',last:'2026-12-14',workbooks:null,prepared:null,live:1,blocked:1,overdue:1},{id:'c2',name:'Zero Client',last:null,workbooks:0,prepared:0,live:0,blocked:0,overdue:0}],qbos:[{day:'2026-12-11',person:'s1',client:'c1',type:'Meeting',count:2},{day:'2026-12-14',person:'s1',client:'c1',type:'RFQ',count:3},{day:'2026-12-07',person:'s1',client:'c1',type:'NDA',count:1},{day:'2026-12-14',person:null,client:'c1',type:'NDA',count:4}],bookings:[{day:'2026-12-14',person:'s1',client:'c1',type:'Approved',count:2},{day:'2026-12-14',person:'s1',client:'c1',type:'Rejected',count:1}],meetings:[{day:'2026-12-14',person:'s1',client:'c1',type:'Show',count:1}]}})
 const core=script.slice(0,script.indexOf('function signal('))
 runInContext(core,context)
 const sdr=runInContext("setupPeriods('2026-12-14');period='week';dataset=fixture;mode='sdr';calculate()",context)
 assert.equal(sdr.total,5);assert.equal(sdr.previous,1);assert.equal(sdr.rows[0].streak,2)
 assert.equal(sdr.rows[0].clientBreadth,1);assert.equal(sdr.rows[0].approval,66.7);assert.equal(sdr.rows[0].showRate,100)
 assert.equal(sdr.rows[1].total,0)
 const client=runInContext("mode='client';calculate()",context)
 assert.equal(client.total,9);assert.equal(client.rows[0].prepared,null);assert.equal(client.rows[0].daysSince,0);assert.equal(client.rows[1].daysSince,null)
 assert.equal(client.rows[0].history.reduce((n,v)=>n+v,0),9)
})

test('Today Story uses the exact OG colors and contrast-safe heatmaps for all darkness levels',()=>{
 for(let darkness=0;darkness<=100;darkness+=10)for(const accent of ['#4055bb','#774b8a','#146c70','#a24d3d','#426b3d','#ffffff','#000000','#ff0000','#00ff00','#ffff00'])for(const tint of [4,13,26]){
  const prefs={...DEFAULT_APPEARANCE,darkness,accent,tint,grain:17,glow:false,glowOpacity:30,glowSize:320,motion:'quiet'}
  const m=storyAppearanceMessage(prefs),p=appearancePalette(prefs),w=workspaceVariables(p)
  assert.equal(m.dark,p.isDark);assert.equal(m.motion,'quiet');assert.equal(m.grain,.17);assert.equal(m.glow,false);assert.equal(m.glowOpacity,.3);assert.equal(m.glowSize,320)
  for(const key of ['bg','paper','paper2','text','muted','faint','line','soft','onAccent'])assert.equal(m.colors[key],p[key])
  assert.equal(m.colors.primary,p.accent);assert.equal(m.colors.accent,p.accentRead)
  assert.equal(m.colors.accent2,w['--og-chart-secondary']);assert.equal(m.colors.gold,w['--og-warning-text']);assert.equal(m.colors.negative,w['--og-danger-text'])
  assert.ok(contrast(m.colors.primary,m.colors.onAccent)>=4.5)
  for(let i=1;i<=4;i++)assert.ok(contrast(m.colors['heat'+i],m.colors['heat'+i+'Ink'])>=4.5)
 }
})
test('Story appearance message accepts only bounded parent palette values without changing report state',()=>{
 const html=readFileSync(new URL('../../features/prototype/today-story-intelligence.html',import.meta.url),'utf8')
 const source=readFileSync(new URL('../../features/prototype/story-simple.tsx',import.meta.url),'utf8')
 assert.match(source,/useOgAppearance\(\)/);assert.match(source,/atmosphere\.css\?raw/);assert.match(source,/latestAppearance\.current/);assert.match(source,/srcDoc=\{html\}/)
 assert.doesNotMatch(html,/themeBtn|feTurbulence|#111315/)
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1],vars={},root={dataset:{},style:{setProperty:(k,v)=>vars[k]=v}},aura={classList:{remove(){},toggle(){}}},parent={},handlers={}
 const context=createContext({window:{addEventListener:(key,fn)=>handlers[key]=fn},parent,document:{documentElement:root,querySelector:()=>aura}})
 runInContext(script.slice(0,script.indexOf('function signal(')),context)
 const message=storyAppearanceMessage({...DEFAULT_APPEARANCE,darkness:70,accent:'#774b8a'})
 handlers.message({source:{},data:message});assert.deepEqual(vars,{})
 handlers.message({source:parent,data:{...message,colors:{...message.colors,bg:'url(evil)'}}});assert.deepEqual(vars,{})
 handlers.message({source:parent,data:{...message,glowSize:9999}});assert.deepEqual(vars,{})
 handlers.message({source:parent,data:message});assert.equal(vars['--bg'],message.colors.bg);assert.equal(root.dataset.theme,'dark');assert.equal(vars['--og-atmosphere-grain'],String(message.grain))
 runInContext("mode='client';period='lastmonth';page=2;search='client filter'",context)
 handlers.message({source:parent,data:storyAppearanceMessage({...DEFAULT_APPEARANCE,darkness:0,grain:0,motion:'quiet'})})
 assert.equal(root.dataset.theme,'light');assert.equal(root.dataset.motion,'quiet');assert.equal(vars['--og-atmosphere-grain'],'0')
 assert.equal(runInContext("JSON.stringify([mode,period,page,search])",context),'["client","lastmonth",2,"client filter"]')
})

test('Today Story dropdowns distinguish calendar quarters, rolling months, weeks and leap-day comparisons',()=>{
 const today='2026-12-14'
 const range=(period,day=today)=>storyPeriodRange(period,day)
 assert.deepEqual(range('thisweek'),{from:today,to:today})
 assert.deepEqual(range('lastweek'),{from:'2026-12-07',to:'2026-12-13'})
 assert.deepEqual(range('week'),{from:'2026-12-08',to:today})
 assert.deepEqual(range('last30'),{from:'2026-11-15',to:today})
 assert.deepEqual(range('quarter'),{from:'2026-10-01',to:today})
 assert.deepEqual(range('lastquarter'),{from:'2026-07-01',to:'2026-09-30'})
 assert.deepEqual(range('last3months'),{from:'2026-09-14',to:today})
 assert.deepEqual(range('last6months'),{from:'2026-06-14',to:today})
 assert.deepEqual(range('lastyear'),{from:'2025-01-01',to:'2025-12-31'})
 assert.deepEqual(range('last12months'),{from:'2025-12-14',to:today})
 assert.deepEqual(range('lastquarter','2026-01-01'),{from:'2025-10-01',to:'2025-12-31'})
 assert.equal(storyMonthOffset('2024-02-29',-12),'2023-02-28')
 assert.equal(storyMonthOffset('2026-05-31',-3),'2026-02-28')
 const sel=(period,comparison,extra={})=>resolveStorySelection(today,{period,comparison,scope:'all',...extra})
 const q=sel('lastquarter','previous')
 assert.equal(storyDayCount(q.priorFrom,q.priorTo),storyDayCount(q.from,q.to));assert.equal(q.priorTo,'2026-06-30')
 const yoy=sel('year','yearago');assert.equal(yoy.priorFrom,'2025-01-01');assert.equal(yoy.priorTo,'2025-12-14')
 const avg=sel('month','monthlyaverage');assert.equal(avg.priorFrom,'2025-12-01');assert.equal(avg.priorTo,'2026-11-30');assert.equal(avg.comparisonFactor,14/365)
 assert.equal(sel('alltime','previous'),null);assert.equal(sel('alltime','none').priorFrom,null)
 assert.equal(sel('custom','none',{from:'2026-02-30',to:today}),null)
 assert.equal(sel('custom','none',{from:'2010-01-01',to:today}),null)
 assert.equal(sel('custom','none',{from:'2026-12-13',to:'2026-12-15'}),null)
 assert.equal(sel('custom','custom',{from:'2026-12-01',to:today,compareFrom:'2026-12-10',compareTo:'2026-12-11'}).priorFrom,'2026-12-10')
 assert.equal(sel('month','previous',{scope:'merged'}),null)
 for(const period of STORY_PERIODS.filter(p=>p!=='custom'&&p!=='alltime'))for(const comparison of STORY_COMPARISONS.filter(c=>c!=='custom'))for(const scope of STORY_CLIENT_SCOPES)assert.ok(sel(period,comparison,{scope}))
 const html=readFileSync(new URL('../../features/prototype/today-story-intelligence.html',import.meta.url),'utf8')
 for(const id of ['reportPeriod','reportComparison','reportScope'])assert.match(html,new RegExp('<select id="'+id+'"'))
 for(const period of STORY_PERIODS)assert.ok(html.includes('option value="'+period+'"'))
 assert.match(html,/id="customRanges" class="custom-ranges" hidden/)
 assert.doesNotMatch(html,/data-period=/)
})
test('Story period buckets preserve totals, all-time and no-comparison states, and scale historical expectation',()=>{
 const html=readFileSync(new URL('../../features/prototype/today-story-intelligence.html',import.meta.url),'utf8')
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1]
 const fixture={people:[{id:'s1',name:'Example SDR',cluster:'Example ATL'}],clients:[{id:'c1',name:'Former client',last:'2026-12-14'}],qbos:[{day:'2026-12-14',person:'s1',client:'c1',type:'RFQ',count:3},{day:'2026-10-01',person:'s1',client:'c1',type:'Meeting',count:2},{day:'2025-12-01',person:'s1',client:'c1',type:'NDA',count:12}],bookings:[],meetings:[],range:{from:'2026-09-14',to:'2026-12-14'},comparison:'none',comparisonFactor:1,scope:'inactive',priorFrom:null,priorTo:null}
 const context=createContext({window:{addEventListener(){}},fixture})
 runInContext(script.slice(0,script.indexOf('function signal(')),context)
 const m=runInContext("setupPeriods('2026-12-14');mode='client';dataset=fixture;calculate()",context)
 assert.equal(m.total,5);assert.equal(m.previous,null);assert.equal(m.rows[0].delta,null);assert.equal(m.hasComparison,false);assert.equal(m.granularity,'Weekly')
 assert.equal(m.rows[0].history.reduce((n,v)=>n+v,0),5)
 assert.equal(m.buckets[0].from,'2026-09-14');assert.equal(m.buckets.at(-1).to,'2026-12-14')
 const average=runInContext("dataset={...fixture,comparison:'monthlyaverage',comparisonFactor:0.25,priorFrom:'2025-09-01',priorTo:'2026-08-31'};calculate()",context)
 assert.equal(average.previous,3);assert.equal(average.delta,2)
 const annual=runInContext("dataset={...fixture,range:{from:'2025-01-01',to:'2026-12-14'}};calculate()",context)
 assert.equal(annual.granularity,'Monthly');assert.equal(annual.total,17)
 const all=runInContext("dataset={...fixture,range:{from:'2024-11-22',to:'2026-12-14'}};calculate()",context)
 assert.equal(all.granularity,'Quarterly');assert.equal(all.rows[0].history.reduce((n,v)=>n+v,0),17)
})

test('Today Story cluster buttons: All is unchanged, clusters plus Unassigned add up to All, movers split by date',()=>{
 const html=readFileSync(new URL('../../features/prototype/today-story-intelligence.html',import.meta.url),'utf8')
 assert.match(html,/id="clusterFilters" class="filters cluster-filters"/)
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
 // s1 moved from ATL a2 to ATL a3 on 2026-12-12; c1 belonged to a2 until 2026-12-13, then a3.
 const fixture={clusters:[{id:'a2',name:'ATL Two',former:false},{id:'a3',name:'ATL Three',former:false},{id:'a4',name:'Old ATL',former:true}],
  people:[{id:'s1',name:'Mover',cluster:'ATL Three',atl:'a3'},{id:'s2',name:'Stayer',cluster:'ATL Two',atl:'a2'},{id:'s3',name:'Leaver',cluster:'Old ATL',atl:'a4'}],
  clients:[{id:'c1',name:'Client One',atl:'a3',last:'2026-12-14',workbooks:null,prepared:null,live:0,blocked:0,overdue:0},{id:'c2',name:'Client Two',atl:null,last:null,workbooks:0,prepared:0,live:0,blocked:0,overdue:0}],
  qbos:[{day:'2026-12-08',person:'s1',client:'c1',type:'Meeting',count:2,sdrAtl:'a2',clientAtl:'a2'},{day:'2026-12-14',person:'s1',client:'c1',type:'RFQ',count:3,sdrAtl:'a3',clientAtl:'a3'},
   {day:'2026-12-09',person:'s2',client:'c2',type:'NDA',count:1,sdrAtl:'a2',clientAtl:null},{day:'2026-12-10',person:'s3',client:'c1',type:'Meeting',count:5,sdrAtl:'a4',clientAtl:'a2'},
   {day:'2026-12-14',person:null,client:'c1',type:'NDA',count:4,sdrAtl:null,clientAtl:'a3'}],
  bookings:[{day:'2026-12-14',person:'s1',client:'c1',type:'Approved',count:2,sdrAtl:'a3',clientAtl:'a3'}],meetings:[],coverage:{unattributedSdr:4,unattributedClient:0,priorUnattributedSdr:0,priorUnattributedClient:0}}
 const context=createContext({window:{addEventListener(){}},fixture})
 runInContext(script.slice(0,script.indexOf('function signal(')),context)
 const run=(m,c)=>runInContext(`setupPeriods('2026-12-14');period='week';mode='${m}';cluster='${c}';rawDataset=fixture;dataset=clusterView(rawDataset);calculate()`,context)
 for(const m of ['sdr','client']){
  const all=run(m,'')
  assert.equal(runInContext("clusterView(fixture)===fixture",context),true,'All clusters returns the data untouched')
  const parts=['a2','a3','a4','unassigned'].map(c=>run(m,c).total)
  assert.equal(parts.reduce((n,v)=>n+v,0),all.total,m+': clusters plus Unassigned add up to All')
 }
 assert.equal(run('sdr','').total,11,'SDR lens counts attributed SDR production as today')
 const a2=run('sdr','a2'),a3=run('sdr','a3')
 assert.equal(a2.rows.find(r=>r.id==='s1').total,2,'mover: production before the move stays with the old ATL')
 assert.equal(a3.rows.find(r=>r.id==='s1').total,3,'mover: production after the move goes to the new ATL')
 assert.equal(run('sdr','a4').rows.find(r=>r.id==='s3').total,5,'former ATL keeps the leaver’s past work')
 assert.equal(runInContext("cluster='unassigned';mode='sdr';clusterView(fixture).coverage.unattributedSdr",context),0,'coverage follows the selected cluster')
 assert.equal(run('client','a2').total,7,'client lens uses the client’s ATL on each record’s date')
 assert.equal(run('client','unassigned').total,1)
})

test('Today Story hero headline tiles: Meeting register show rate, approvals, SAGI calls and email share follow the cluster',()=>{
 const html=readFileSync(new URL('../../features/prototype/today-story-intelligence.html',import.meta.url),'utf8')
 assert.match(html,/\$\{heroFacts\(m\)\}<\/div><div class="hero-side">/)
 const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
 const fixture={clusters:[{id:'a2',name:'ATL Two',former:false}],targetMonth:'2026-12',targetsAvailable:true,callsAvailable:true,sagiFrom:'2026-12-01',
  people:[{id:'s1',name:'One',cluster:'ATL Two',atl:'a2'},{id:'s2',name:'Two',cluster:'Other',atl:'a3'}],
  clients:[{id:'c1',name:'C1',atl:'a2',target:8,last:null,workbooks:0,prepared:0,live:0,blocked:0,overdue:0},{id:'c2',name:'C2',atl:'a3',target:8,last:null,workbooks:0,prepared:0,live:0,blocked:0,overdue:0}],
  qbos:[{day:'2026-12-10',person:'s1',client:'c1',type:'Meeting',channel:'Email',count:3,sdrAtl:'a2',clientAtl:'a2'},{day:'2026-12-11',person:'s2',client:'c2',type:'NDA',channel:'Call',count:1,sdrAtl:'a3',clientAtl:'a3'}],
  bookings:[{day:'2026-12-09',person:'s1',client:'c1',type:'Approved',count:3,sdrAtl:'a2',clientAtl:'a2'},{day:'2026-12-09',person:'s2',client:'c2',type:'Rejected',count:1,sdrAtl:'a3',clientAtl:'a3'}],
  meetings:[{day:'2026-12-12',person:'s1',client:'c1',type:'Show',count:2,sdrAtl:'a2',clientAtl:'a2'},{day:'2026-12-12',person:'s1',client:'c1',type:'No show',count:1,sdrAtl:'a2',clientAtl:'a2'},{day:'2026-12-13',person:'s2',client:'c2',type:'Pending',count:2,sdrAtl:'a3',clientAtl:'a3'},{day:'2026-12-14',person:'s2',client:'c2',type:'Rescheduled',count:1,sdrAtl:'a3',clientAtl:'a3'}],
  calls:[{day:'2026-12-10',person:'s1',client:'c1',count:100,connected:40,sdrAtl:'a2',clientAtl:'a2'},{day:'2026-12-10',person:'s2',client:'c2',count:50,connected:30,sdrAtl:'a3',clientAtl:'a3'}],
  range:{from:'2026-12-01',to:'2026-12-21'},comparison:'none',priorFrom:null,priorTo:null,comparisonFactor:1,coverage:{unattributedSdr:0,unattributedClient:0,priorUnattributedSdr:0,priorUnattributedClient:0}}
 const context=createContext({window:{addEventListener(){}},fixture})
 runInContext(script.slice(0,script.indexOf('function signal(')),context)
 const tiles=c=>runInContext(`setupPeriods('2026-12-21');period='month';mode='sdr';cluster='${c}';rawDataset=fixture;dataset=clusterView(rawDataset);heroFacts(calculate()).replace(/<[^>]+>/g,'|')`,context)
 const all=tiles('')
 for(const t of ['4 / 16','QBOs vs target','66.7%','show rate · 2 of 3 meetings happened','6','meetings scheduled · 2 still waiting','75%','of QBOs approved · 3 of 4 decided','150','calls · 46.7% connected','of QBOs came from email'])assert.ok(all.includes(t),'All: '+t)
 assert.ok(all.includes('75%')&&all.includes('|75%|'),'email share 3 of 4 QBOs')
 const a2=tiles('a2')
 for(const t of ['3 / 8','show rate · 2 of 3 meetings happened','meetings scheduled · 0 still waiting','of QBOs approved · 3 of 3 decided','100','calls · 40% connected','|100%|'])assert.ok(a2.includes(t),'cluster a2: '+t)
})
