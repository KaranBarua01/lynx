import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {eligibleForLoginRepair} from '../src/features/admin-control/login-repair-eligibility.ts'
import {appearancePalette,contrast,DEFAULT_APPEARANCE} from '../src/features/lynx-og/theme.ts'
import {statusPalette,STATUS_SEEDS,workspaceVariables,sagiAppearanceMessage} from '../src/features/lynx-og/workspace-palette.ts'

test('semantic status text and solid actions preserve contrast independently of accent',()=>{
 for(let darkness=0;darkness<=100;darkness+=10){
  for(const accent of ['#4055bb','#000000','#ffffff','#ffff00','#ff0000','#00ff00','#00ffff']){
   for(const tint of [0,13,26]){
    const p=appearancePalette({...DEFAULT_APPEARANCE,darkness,accent,tint})
    for(const kind of Object.keys(STATUS_SEEDS)){
     const s=statusPalette(p,kind)
     for(const surface of [p.bg,p.paper,p.paper2,p.soft,s.wash])assert.ok(contrast(s.text,surface)>=4.5,JSON.stringify({darkness,accent,tint,kind,surface,text:s.text}))
     assert.ok(contrast(s.onSolid,s.solid)>=4.5)
    }
    assert.ok(workspaceVariables(p)['--og-chart-primary'])
   }
  }
 }
})
test('SAGI appearance contract contains only a fixed palette and display flags',()=>{
 const msg=sagiAppearanceMessage({...DEFAULT_APPEARANCE,darkness:100,motion:'quiet'})
 assert.equal(msg.kind,'SAGI_OG_THEME')
 assert.deepEqual(Object.keys(msg).sort(),['colors','dark','kind','quiet'])
 assert.deepEqual(Object.keys(msg.colors).sort(),['accent','accentRead','bg','line','muted','onAccent','paper','paper2','soft','text'])
 for(const value of Object.values(msg.colors))assert.match(value,/^#[0-9a-f]{6}$/i)
 assert.equal(msg.dark,true);assert.equal(msg.quiet,true)
})
test('the existing SAGI aggregate and sandbox boundaries remain present',()=>{
 const page=readFileSync(new URL('../src/features/sagi/page.tsx',import.meta.url),'utf8')
 const html=readFileSync(new URL('../public/sagi-hourly.html',import.meta.url),'utf8')
 assert.match(page,/sandbox="allow-scripts allow-downloads"/)
 assert.match(page,/credentials:'omit',cache:'no-store'/)
 assert.match(page,/SAGI_CALLING_AGGREGATES\/v1/)
 assert.match(html,/event\.source!==window\.parent\|\|event\.data\?\.kind!=='SAGI_FEED'/)
 assert.match(html,/event\.source!==window\.parent\|\|event\.data\?\.kind!=='SAGI_OG_THEME'/)
})

test('OG Stage 2 uses the approved frame and keeps legacy builds independent',()=>{
 const root=new URL('../',import.meta.url)
 const file=p=>readFileSync(new URL(p,root),'utf8')
 const shell=file('src/features/lynx-og/shell.tsx')
 const css=file('src/features/lynx-og/workspace-theme.css')
 const manifest=JSON.parse(file('legacy-ui/manifest.json'))
 assert.match(shell,/data-og-workspace=\{kind\}/)
 assert.match(shell,/className="og-stage2-body"/)
 assert.match(css,/max-width:1360px;margin:auto;padding:48px 36px 160px/)
 assert.match(css,/padding:40px 27px 135px/)
 assert.match(css,/padding:32px 18px 135px/)
 assert.match(css,/padding:27px 14px 128px/)
 assert.match(css,/\.og-insights-root>aside\{display:none\}/)
 assert.match(css,/\.og-chat-root>aside\{display:none\}/)
 const chat=file('src/components/sdr-chat.tsx')
 assert.match(chat,/onClick=\{startNewChat\} className="og-chat-new/)
 const home=file('src/features/lynx-otp/employee-home.tsx')
 assert.match(home,/Make space for<br\/><em>what matters\.<\/em>/)
 assert.match(home,/visibleSavedPaths\(saved.recent,work\)/)
 assert.doesNotMatch(home,/seasonTotal|fictional competitors|sample QBOs/)
 for(const p of ['src/components/sdr-chat.tsx','src/features/sdr-insights/shell.tsx']){
  assert.ok(manifest.paths.includes(p))
  assert.ok(file('legacy-ui/'+p+'.snapshot').length>100)
 }
 const app=file('src/App.tsx')
 for(const route of ['DomainEngine','COEOps','MarketIntelligence','SDRChat','AdminControl','SDRTL','Championship','Performance','Client360','TeamPrincipal','COOControl','RaceControl','Insights/sdr/CallInsights/SAGI'])assert.ok(app.includes('path="'+route+'"'),route)
})

test('core-work rebuild has native workflow sections and preserves the original data paths',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const manifest=JSON.parse(file('legacy-ui/manifest.json'))
 const paths=[
  'src/features/karan/domain-engine/page.tsx',
  'src/features/operations/page.tsx',
  'src/features/karan/market-analytics/components/intelligence-hub.tsx',
  'src/features/karan/market-analytics/components/intelligence-panels.tsx',
  'src/features/championship/client360-page.tsx',
  'src/features/sdr-insights/comparison-pages.tsx'
 ]
 for(const p of paths){assert.ok(manifest.paths.includes(p),p);assert.ok(file('legacy-ui/'+p+'.snapshot').length>100)}
 const domain=file(paths[0])
 for(const id of ['lists','input','results','export'])assert.ok(domain.includes('id="og-domain-'+id+'"'))
 for(const call of ['runLiveLookup','openSavedList','saveNamedList','exportSelected','handleDomainMappingUpload','handleSeamlessUpload'])assert.ok(domain.includes(call),call)
 assert.match(domain,/MAX_LIVE_DOMAINS = 100/)
 assert.match(domain,/exportMode === 'default' && \(!seamlessUpload \|\| !domainMappingUpload\)/)
 const ops=file(paths[1])
 assert.match(ops,/fetchOperations\(\)/)
 assert.match(ops,/window\.setInterval\(\(\) => \{ void reload\(true\) \}, 30000\)/)
 assert.match(ops,/aria-pressed=\{tab===id\}/)
 // Cleaned and verification workbooks have independent read-only views.
 // The legacy tracking-status filters are intentionally absent from the UI.
 assert.match(ops,/setSearch\(''\);setSir\(''\);setAtl\(''\)/)
 assert.match(ops,/fetchVerifications\(\)/)
 assert.match(ops,/\['all','Cleaned workbooks'\]/)
 assert.match(ops,/\['verification','Client verification'\]/)
 assert.doesNotMatch(ops,/setShare\(|setVerification\(/)
 const mi=file(paths[2])
 assert.match(mi,/INTELLIGENCE_VIEWS\.map/)
 assert.match(mi,/invalidateSharedPrivate\(\)/)
 assert.match(mi,/invalidateAssessments\(\)/)
 assert.match(mi,/hidden=\{view!=='external'\}/)
 assert.match(mi,/<MarketAnalyticsWorkspace\/>/)
 const client=file(paths[4])
 assert.match(client,/CHUCK_CLIENT360\/v1/)
 assert.match(client,/state==='ready'&&data/)
 assert.match(client,/Authorized client account/)
 assert.match(client,/<AccountTable data=\{data\} onSelect=\{setAccount\}/)
 assert.match(client,/<OpportunityPanel v=\{data\}/)
 const comparison=file(paths[5])
 assert.match(comparison,/<RecordDrawer record=\{opened\}/)
 assert.match(comparison,/clientContributors\(snapshot.records,w.current,w.prior\)/)
 const component=file('src/features/lynx-og/core-work.tsx')
 assert.doesNotMatch(component,/fetch\(|localStorage|sessionStorage|\/api\//)
 assert.match(component,/target\.focus\(\{preventScroll:true\}\)/)
 const css=file('src/features/lynx-og/core-work.css')
 assert.match(css,/font-size:clamp\(29px,3\.2vw,49px\)/)
 assert.match(css,/border-radius:16px/)
 assert.match(css,/prefers-reduced-motion:reduce/)
 assert.doesNotMatch(css,/data:image|og-login|name-token/)
})

test('performance refinement retains distinct signed ledgers, real reporting controls and legacy isolation',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const manifest=JSON.parse(file('legacy-ui/manifest.json'))
 const paths=['src/features/championship/page.tsx','src/features/championship/performance-page.tsx','src/features/sdr-insights/general-leaderboard.tsx','src/features/sdr-insights/overview.tsx','src/features/sdr-insights/profile.tsx','src/features/sdr-insights/other-pages.tsx','src/features/sdr-insights/general-leaderboard-detail.tsx','src/features/sdr-insights/shell.tsx','src/features/sdr-insights/comparison-pages.tsx','src/features/sagi/page.tsx','public/sagi-hourly.html']
 for(const p of paths){assert.ok(manifest.paths.includes(p),p);assert.ok(file('legacy-ui/'+p+'.snapshot').length>100)}
 const championship=file(paths[0])
 assert.match(championship,/CHUCK_CHAMPIONSHIP_DASHBOARD\/v1/)
 assert.match(championship,/<Ranking kind="SDR" rows=\{driverRows\}/)
 assert.match(championship,/<Ranking kind="ATL" rows=\{constructorRows\}/)
 assert.match(championship,/aria-pressed=\{race===r.raceNumber\}/)
 assert.match(championship,/seriesReconciled\(dashboard\)\?/)
 assert.match(championship,/Tied point totals share a rank/)
 const performance=file(paths[1])
 assert.match(performance,/Calling activity — separate from QBO production/)
 assert.match(performance,/<SagiPanel d=\{data\}/)
 assert.match(performance,/<Parallel d=\{data\}/)
 assert.match(file(paths[2]),/<OgMetricStrip label="Live QBO production">/)
 assert.match(file(paths[2]),/<PrivateClientLeaderboard\/>/)
 assert.match(file(paths[3]),/<RecordDrawer record=\{active\}/)
 assert.match(file(paths[4]),/og-person-summary/)
 assert.match(file(paths[5]),/aria-pressed=\{active===g.name\}/)
 assert.match(file(paths[5]),/setTerm\(''\);setOutcome\('all'\);setDecision\('all'\)/)
 assert.match(file(paths[6]),/aria-pressed=\{focus\?\.client===r.client\}/)
 const shell=file(paths[7])
 assert.doesNotMatch(shell,/<aside className="relative hidden min-h-screen/)
 assert.match(shell,/aria-current=\{active\?'page':undefined\}/)
 assert.doesNotMatch(shell,/fetch\('\/api\/chuck-insights\/logout'/)
 assert.match(shell,/Private Insights access is not assigned/)
 const comparison=file(paths[8])
 assert.match(comparison,/<OgMetricStrip label="Observed pace and forecast">/)
 assert.match(comparison,/sourceFresh:isForecastSourceFresh\(snapshot\)/)
})
test('SAGI OG layout retains the aggregate-only iframe transport and local dashboard controls',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const page=file('src/features/sagi/page.tsx'),html=file('public/sagi-hourly.html')
 assert.match(page,/sandbox="allow-scripts allow-downloads"/)
 assert.match(page,/event.source!==iframeRef.current\?\.contentWindow/)
 assert.match(page,/credentials:'omit',cache:'no-store'/)
 assert.match(html,/html\[data-og-theme\] \.kpis\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/)
 for(const id of ['uploadBtn','exportBtn','csvInput','fromDate','toDate','clientSelect','atlSelect','sdrSelect','dispSelect','resetBtn','kTotal','kMarked','kCoverage','kSdr','kHour','kClients','hourLegend','hourChart','hourMatrix','breakdown','groupClient','groupSdr'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id)
 assert.match(html,/event\.source!==window\.parent\|\|event\.data\?\.kind!=='SAGI_FEED'/)
 assert.match(html,/event\.source!==window\.parent\|\|event\.data\?\.kind!=='SAGI_OG_THEME'/)
 const css=file('src/features/lynx-og/core-work.css')
 assert.match(css,/\.og-race-rail button\[aria-pressed=true\]/)
 assert.match(css,/\.og-report-nav-link\[aria-current=page\]/)
 assert.match(css,/\.og-rank-points\{font-size:16px/)
 assert.match(css,/prefers-reduced-motion:reduce/)
})

test('team and control refinement preserves legacy sources and privileged operation logic',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const manifest=JSON.parse(file('legacy-ui/manifest.json'))
 const paths=['src/features/admin-control/page.tsx','src/features/admin-control/full-editor.tsx','src/features/admin-control/change-preview.tsx','src/features/admin-control/qbo-records.tsx','src/features/sdrtl-control/page-v2.tsx','src/features/sdrtl-control/org-editor.tsx','src/features/sdrtl-control/sdr-onboarding.tsx','src/features/lynx-otp/admin-roster.tsx','src/features/championship/ops-control-page.tsx','src/features/championship/race-control-page.tsx','src/pages/new-run.tsx','src/pages/section-page.tsx','src/pages/not-found.tsx','src/components/run/prospecting-run.tsx','src/components/sdr-chat.tsx']
 for(const p of paths){assert.ok(manifest.paths.includes(p),p);assert.ok(file('legacy-ui/'+p+'.snapshot').length>100,p)}
 // The complete state, data, permission and mutation logic before rendering
 // stays byte-identical to the frozen source for these privileged views.
 // Explicitly approved targeted changes are listed below; all other source
 // remains frozen. Preserve the original snapshots.
 // PR #208: exact, reviewed archive lock feedback and re-authentication changes.
 // Keep the original frozen snapshot; every other privileged line must match it.
 const qboArchiveHotfix=(frozen)=>{
  const replacements=[
  [
    " const [success,setSuccess]=useState('')\n",
    " const [success,setSuccess]=useState('')\n const archiveBlockReason=!capabilities?'Archive permissions could not be verified. Reload the page and try again.':\n  !capabilities.enabled?'Archive is disabled by deployment policy.':\n  capabilities.sourceGuardsReady===false?'Required database source protections are not ready.':\n  capabilities.requiresFreshOtp?'A fresh CHUCK OTP login within the last 10 minutes is required. Sign in again to unlock archive.':\n  !capabilities.canArchive?'Your current account does not have QBO archive permission.':\n  auditReason.trim().length<12?'Enter an audit reason of at least 12 characters.':\n  !archive?'Preview archive impact to obtain a signed confirmation.':\n  confirmationCode!=='ARCHIVE'?'Type ARCHIVE to confirm.':''\n"
  ],
  [
    " async function applyArchive(){\n",
    " async function renewArchiveSession(){\n  setBusy(true);setError('');setArchive(null);setConfirmation('')\n  try{\n   await call<{ok:true}>('/api/lynx-auth/logout',{})\n   window.location.reload()\n  }catch(e){setError(e instanceof Error?e.message:'Unable to sign out. Use the main LYNX sign-out control.');setBusy(false)}\n }\n async function applyArchive(){\n"
  ],
  [
    "  }catch(e){setError(e instanceof Error?e.message:'Unable to archive record')}\n",
    "  }catch(e){\n   setError(e instanceof Error?e.message:'Unable to archive record');setArchive(null)\n   try{setCapabilities(await call<Capabilities>(apiBase+'/capabilities'))}catch{setCapabilities(null)}\n  }\n"
  ]
]
  for(const [before,after] of replacements){
   assert.equal(frozen.split(before).length,2,'QBO archive hotfix anchor must be unique')
   frozen=frozen.replace(before,()=>after)
  }
  return frozen
 }
 // Session continuity release: exact approved differences only. Keep every
 // other pre-render business/permission/mutation line frozen.
 const sessionChanges={
  "src/features/admin-control/full-editor.tsx": [
    [
      " const [kind,setKind]=useState<Kind>('person.update')",
      " const sessionRevision=useSessionRevision()\n const [kind,setKind]=useState<Kind>('person.update')"
    ],
    [
      " useEffect(()=>{\n  let active=true\n  void api<Caps>('capabilities')",
      " useEffect(()=>{\n  setPreview(null);setConfirmation('')\n  let active=true\n  void api<Caps>('capabilities')"
    ],
    [
      " },[])\n function reset",
      " },[sessionRevision])\n function reset"
    ],
    [
      "}catch(e){setError(e instanceof Error?e.message:'Unable to save change')}",
      "}catch(e){setError(e instanceof Error?e.message:'Unable to save change');try{setCaps(await api<Caps>('capabilities'))}catch{setCaps(null)}}"
    ]
  ],
  "src/features/admin-control/qbo-records.tsx": [
    [
      " const [action,setAction]=useState<Action>('view')",
      " const sessionRevision=useSessionRevision()\n const [action,setAction]=useState<Action>('view')"
    ],
    [
      "A fresh CHUCK OTP login within the last 10 minutes is required. Sign in again to unlock archive.",
      "Verify your current CHUCK OTP session to unlock archive. The ten-minute security window remains enforced."
    ],
    [
      " },[viewerMode,apiBase])",
      " },[viewerMode,apiBase,sessionRevision])"
    ],
    [
      " useEffect(()=>{\n  let active=true\n  void call<Capabilities>(apiBase+'/capabilities')",
      " useEffect(()=>{\n  // Signed intents belong to a specific session. Keep the draft and selected\n  // record, but require a new preview after reauthentication.\n  setPreview(null);setArchive(null);setRestoreIntent(null);setConfirmation('');setAdvancedAcknowledged(false)\n  let active=true\n  void call<Capabilities>(apiBase+'/capabilities')"
    ],
    [
      " },[apiBase])\n function submitSearch",
      " },[apiBase,sessionRevision])\n function submitSearch"
    ],
    [
      " async function renewArchiveSession(){\n  setBusy(true);setError('');setArchive(null);setConfirmation('')\n  try{\n   await call<{ok:true}>('/api/lynx-auth/logout',{})\n   window.location.reload()\n  }catch(e){setError(e instanceof Error?e.message:'Unable to sign out. Use the main LYNX sign-out control.');setBusy(false)}\n }\n",
      ""
    ],
    [
      "}catch(e){setError(e instanceof Error?e.message:'Unable to apply edit')}",
      "}catch(e){setError(e instanceof Error?e.message:'Unable to apply edit');try{setCapabilities(await call<Capabilities>(apiBase+'/capabilities'))}catch{setCapabilities(null)}}"
    ],
    [
      "}catch(e){setError(e instanceof Error?e.message:'Restore could not complete')}",
      "}catch(e){setError(e instanceof Error?e.message:'Restore could not complete');try{setCapabilities(await call<Capabilities>(apiBase+'/capabilities'))}catch{setCapabilities(null)}}"
    ]
  ],
  "src/features/sdrtl-control/page-v2.tsx": [
    [
      "export function SdrTlControlCenterPage(){",
      "export function SdrTlControlCenterPage(){\n const sessionRevision=useSessionRevision()"
    ],
    [
      " },[])\n useEffect(()=>{if(permission==='allowed')void fetchDashboard()}",
      " },[sessionRevision])\n useEffect(()=>{if(permission==='allowed')void fetchDashboard()}"
    ],
    [
      " useEffect(()=>{if(permission==='allowed')void fetchDashboard()},[permission,fetchDashboard])",
      " useEffect(()=>{if(permission==='allowed')void fetchDashboard()},[permission,fetchDashboard])\n useEffect(()=>{if(permission==='allowed'&&sessionRevision>0)void reloadOrg()},[permission,sessionRevision,reloadOrg])"
    ],
    [
      "catch(e){setError(e instanceof Error?e.message:'Assignment change rejected')}",
      "catch(e){setError(e instanceof Error?e.message:'Assignment change rejected');void reloadOrg()}"
    ]
  ]
}
 const withSessionChanges=(p,source)=>{
  for(const [before,after] of sessionChanges[p]||[]){assert.equal(source.split(before).length,2,p+' session continuity anchor');source=source.replace(before,()=>after)}
  return source
 }
  for(const [p,begin,end] of [
  [paths[0],'async function authorizedGet',' return <main'],
  [paths[1],'export function AdminFullEditor',' return <section className="'],
  [paths[2],'export function AdminChangePreview',' return <section'],
  [paths[3],'export function AdminQboRecords',' return <section aria-label="QBO Records administrator"'],
  [paths[4],'export function SdrTlControlCenterPage'," if(permission==='checking')return"],
  [paths[5],'export function SdrtlOrganizationEditor',' return <section'],
  [paths[7],'export function LynxAdminRosterPage',' return <main'],
  [paths[8],'export function OperationsControlPage',' return <main'],
  [paths[9],'export function RaceControlPage',' return <main']
 ]){
  const extract=s=>{const a=s.indexOf(begin),b=s.indexOf(end,a);assert.ok(a>=0&&b>a,p);return s.slice(a,b)}
  const frozen=extract(file('legacy-ui/'+p+'.snapshot'))
  // 2026-12-04 approved wording-only change; preserve the original snapshot
  // and exact permission/mutation/UI logic outside these two text changes.
  const expected=p===paths[1]?frozen
   .replace('Super Admin (verified CHUCK owner only)','Super Admin (approved verified identities only)')
   .replace('Only the verified owner Super Admin','Only an approved verified Super Admin'):p===paths[3]?qboArchiveHotfix(frozen):frozen
  assert.equal(extract(file(p)),withSessionChanges(p,expected),p)
 }
 const admin=file(paths[0]),editor=file(paths[1]),qbo=file(paths[3]),sdrtl=file(paths[4])
 assert.match(admin,/!snapshot.viewerMode&&<>/)
 assert.match(admin,/<AdminQboRecords viewerMode=\{snapshot.viewerMode===true\}/)
 assert.match(editor,/caps\?\.canManageGrants&&<option value="person.access"/)
 assert.match(editor,/!caps\?\.canApply\|\|!preview.canApply\|\|confirmation!=='APPLY'/)
 assert.match(qbo,/!viewerMode&&<section/)
 assert.match(qbo,/capabilities\?\.requiresFreshOtp/)
 assert.match(qbo,/disabled=\{disabled\|\|!capabilities\?\.canArchive\|\|!archive\|\|confirmationCode!=='ARCHIVE'\|\|auditReason.trim\(\).length<12\}/)
 assert.match(qbo,/capabilities\?\.requiresFreshOtp&&capabilities.enabled&&<VerifySessionButton/)
 assert.doesNotMatch(qbo,/renewArchiveSession|window\.location\.reload\(\)|\/api\/lynx-auth\/logout/)
 assert.match(qbo,/role="status"[^>]*>\s*<p>\{archiveBlockReason\}<\/p>/)
 assert.match(sdrtl,/<AdminQboRecords apiBase="\/api\/lynx-auth\/sdrtl\/qbo" automaticAudit/)
 assert.match(sdrtl,/<SdrtlOrganizationEditor onCommitted=/)
 assert.match(file(paths[8]),/data.operations.writeEnabled&&data.operations.scopes.length>0/)
 assert.match(file(paths[9]),/owner&&canWrite&&!view.cap/)
})
test('chat and utility pages use native OG structures without inventing live data or storage',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const chat=file('src/components/sdr-chat.tsx')
 assert.doesNotMatch(chat,/<aside className="hidden w-\[270px\]/)
 assert.match(chat,/className="og-chat-composer/)
 assert.match(chat,/startEphemeralChat\(\(\) => clearExpiredChat\(\)\)/)
 assert.match(chat,/disabled=\{publicPilot.enabled \|\| !liveClientChatEnabled \|\| !reviewPreview.confirmationToken \|\| busy\}/)
 assert.match(chat,/onClick=\{startNewChat\} className="og-chat-new/)
 assert.match(file('src/pages/new-run.tsx'),/initialInput=\{SAMPLE_INPUT\}/)
 assert.match(file('src/pages/section-page.tsx'),/existing route is a placeholder/)
 assert.match(file('src/pages/not-found.tsx'),/title="Page not found"/)
 const css=file('src/features/lynx-og/core-work.css')
 assert.match(css,/\.og-control-signed-preview\{/)
 assert.match(css,/\.og-control-tabs button:is\(\[aria-selected=true\],\[aria-pressed=true\]\)/)
 assert.match(css,/\.og-chat-root \.og-chat-input textarea\{min-height:74px/)
 assert.match(css,/\.og-utility-empty\{/)
})


test('SDR onboarding retains authorized controls and explicitly requires enrollment confirmation',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const path='src/features/sdrtl-control/sdr-onboarding.tsx'
 const original=file('legacy-ui/'+path+'.snapshot'),panel=file(path)
 assert.match(original,/confirmation:'APPLY'/)
 assert.match(panel,/mode==='admin'\?cap\?\.canApply===true:cap\?\.canOnboard===true/)
 assert.match(panel,/mode==='admin'\?'\/api\/lynx-auth\/admin\/full\/':'\/api\/lynx-auth\/sdrtl\/org\/'/)
 assert.match(panel,/kind:'person.create',key:draft.memberId/)
 assert.match(panel,/manager_member_id:draft.atlMemberId,joining_date:draft.joiningDate/)
 assert.match(panel,/credentials:'same-origin',cache:'no-store'/)
 assert.match(panel,/ticket:preview\?\.ticket,confirmation:'APPLY',enrollmentCode:/)
 assert.match(panel,/setPreview\(null\);setEnrollmentCode\(''\)/)
 assert.match(panel,/data.enrollmentCodeSent!==true/)
 assert.match(panel,/preview.enrollmentCodeSent!==true\|\|preview.canApply!==true/)
 assert.match(panel,/Review & send enrollment code/)
 assert.match(panel,/Never ask for or enter their normal login OTP/)
})


test('owner-only login repair is separate from the frozen business editor and new employee onboarding',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const editor=file('src/features/admin-control/full-editor.tsx'),panel=file('src/features/admin-control/login-repair.tsx')
 assert.match(editor,/caps\?\.canManageGrants&&<div[\s\S]*?<LoginRepairPanel people=\{people\} canApply=\{caps.canApply\}/)
 assert.match(panel,/people\.filter\(eligibleForLoginRepair\)/)
 const validRoles={SDR:'SDR',ATL:'SDR',TL:'SDR',COE:'COE',COE_ATL:'COE',COE_TL:'COE',APM:'APM',PM:'APM'}
 for(const [role,team] of Object.entries(validRoles)){
  const person={role,team,active:1,email:'employee@example.test',updated_at:'2026-12-02T00:00:00Z',loginIdentityStatus:'MISSING'}
  assert.equal(eligibleForLoginRepair(person),true,role)
  for(const status of ['PRESENT','DISABLED','UNKNOWN',undefined])assert.equal(eligibleForLoginRepair({...person,loginIdentityStatus:status}),false)
  for(const patch of [{active:0},{email:null},{updated_at:null},{team:'INVALID'},{role:'ADMIN'},{role:'SUPER_ADMIN'},{role:'toString'}])assert.equal(eligibleForLoginRepair({...person,...patch}),false)
 }
 assert.match(panel,/kind:'person.login.repair',key:person.member_id,patch:\{\}/)
 assert.match(panel,/confirmation:'APPLY',enrollmentCode:code/)
 assert.match(panel,/RPR-\[A-HJ-NP-Z2-9\]/)
 assert.match(panel,/Never request their normal login OTP/)
})

test('production Insights route uses live identity gateway, not archived shared-password gateway',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const worker=file('src/worker.ts'),gateway=file('src/integrations/chuck-insights/identity-gateway.ts'),login=file('src/features/sdr-insights/login.tsx'),editor=file('src/features/admin-control/full-editor.tsx'),panel=file('src/features/admin-control/insights-access.tsx')
 assert.match(worker,/handleIdentityInsightsGateway as handleInsightsGateway/)
 assert.match(gateway,/currentLynxInsightsSession\(request,env,now\)/)
 assert.match(gateway,/Workspace passwords are retired/)
 assert.doesNotMatch(login,/type="password"|\/api\/chuck-insights\/login/)
 assert.match(editor,/caps\?\.canManageGrants&&<div[\s\S]*?<InsightsAccessPanel/)
 assert.match(panel,/kind:'person.insights.access'/)
 assert.match(panel,/confirmation:'APPLY'/)
})
