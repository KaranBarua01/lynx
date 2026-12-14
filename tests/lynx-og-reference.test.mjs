import test from 'node:test'
import assert from 'node:assert/strict'
import {scatterHomes,magneticPlacements,prefixMatches} from '../src/features/lynx-og/magnetic-layout.ts'
import {referenceAccent,referenceVariables} from '../src/features/lynx-og/reference-palette.ts'
import {DEFAULT_APPEARANCE,ACCENTS,contrast} from '../src/features/lynx-og/theme.ts'
import {readFileSync} from 'node:fs'
const people=Array.from({length:42},(_,i)=>({id:'p'+i,name:i<4?['Alix A','Abba B','Abhi C','Abhi D'][i]:'Person '+i,width:100,height:38}))
const rect={left:742,right:1177,top:220,bottom:680,width:435,height:460}
test('original stable scatter, clear card zone and 15% initial opacity',()=>{
 const homes=scatterHomes(people,1920,1080,rect);assert.deepEqual(homes,scatterHomes(people,1920,1080,rect))
 const initial=magneticPlacements(people,homes,1920,1080,rect,'',false)
 assert.equal(initial.placements.size,people.length)
 for(const [i,p] of people.entries()){
  const pos=initial.placements.get(p.id);assert.equal(pos.opacity,.15)
  assert.ok(homes[i].x+100<rect.left-20||homes[i].x>rect.right+20||homes[i].y+38<rect.top-18||homes[i].y>rect.bottom+18)
 }
})
test('same identities move closer with prefix depth; unrelated names fade',()=>{
 const homes=scatterHomes(people,1920,1080,rect)
 const a=magneticPlacements(people,homes,1920,1080,rect,'A',false)
 const ab=magneticPlacements(people,homes,1920,1080,rect,'AB',false)
 const abh=magneticPlacements(people,homes,1920,1080,rect,'ABH',false)
 assert.deepEqual(prefixMatches(people,'ABH').map(x=>x.id),['p2','p3'])
 assert.equal(a.placements.get('p2').opacity,.52);assert.equal(ab.placements.get('p2').opacity,.77);assert.equal(abh.placements.get('p2').opacity,.92)
 assert.equal(abh.placements.get('p4').opacity,0)
 assert.equal(magneticPlacements(people,homes,1920,1080,rect,'ABH',true).placements.get('p2').opacity,0)
})
test('reference palette uses original light/dark presets and preserves tested text contrast',()=>{
 for(let darkness=0;darkness<=100;darkness+=10)for(const [,accent] of ACCENTS){
  const p={...DEFAULT_APPEARANCE,darkness,accent},v=referenceVariables(p)
  assert.ok(contrast(v['--accent-read'],v['--bg'])>=4.5)
  assert.ok(contrast(v['--accent-ink'],referenceAccent(p))>=4.5)
 }
})
test('real identity selection and verified success; no demo credentials',()=>{
 const ui=readFileSync(new URL('../src/features/lynx-og/magnetic-login.tsx',import.meta.url),'utf8')
 const gate=readFileSync(new URL('../src/features/lynx-otp/login.tsx',import.meta.url),'utf8')
 const gateway=readFileSync(new URL('../src/integrations/og-preview/gateway.ts',import.meta.url),'utf8')
 assert.doesNotMatch(ui,/12345678|DECORATIVE|fictional names/)
 assert.match(ui,/p\.people\.map/);assert.match(ui,/previewAllowed!==false/)
 assert.match(gate,/const who=await check\(\)[\s\S]*?if\(!who\)\{setError\('The browser could not retain your secure session\.'\);return\}[\s\S]*?remember\(who\)/)
 assert.match(gate,/const workspaceHome=isOgPreview\?'\/MyWorkspace':'\/story\/workspace'/)
 assert.match(gate,/if\(self&&\['\/','\/login'\]\.includes\(location\.pathname[\s\S]*?return <Navigate to=\{workspaceHome\} replace\/>/)
 assert.doesNotMatch(ui,/story-entry-option|Choose how you want to work/)
 assert.match(gateway,/readLynxPreviewDirectory\(env,owner\.id\)/)
 assert.match(gateway,/previewOwnerPublicId:owner\.id/)
})

test('oversized directories do not cover the sign-in card or lose searchable identities',()=>{
 const crowded=Array.from({length:180},(_,i)=>({id:'c'+i,name:'Abcd Long Employee '+i,width:190,height:38}))
 const smallRect={left:182,right:617,top:120,bottom:580,width:435,height:460}
 const homes=scatterHomes(crowded,800,700,smallRect)
 const initial=magneticPlacements(crowded,homes,800,700,smallRect,'',false)
 assert.equal(initial.placements.size,crowded.length)
 assert.ok([...initial.placements.values()].some(p=>p.opacity===0))
 for(const p of crowded){const pos=initial.placements.get(p.id);if(!pos.opacity)continue
  assert.ok(pos.x+p.width<smallRect.left||pos.x>smallRect.right||pos.y+p.height<smallRect.top||pos.y>smallRect.bottom)
 }
 assert.equal(prefixMatches(crowded,'ABCD').length,crowded.length)
 const filtered=magneticPlacements(crowded,homes,800,700,smallRect,'ABCD',false)
 assert.equal(filtered.shown,0)
})
test('both OG views share the same source palette and identical static velvet tile',()=>{
 for(let darkness=0;darkness<=100;darkness+=10){
  const prefs={...DEFAULT_APPEARANCE,darkness}
  const login=referenceVariables(prefs),mono=referenceVariables(prefs,'mono')
  assert.equal(login['--accent'],mono['--accent'])
  assert.equal(login['--bg'],mono['--bg'])
  assert.equal(login['--surface'],mono['--paper'])
  assert.equal(login['--text'],mono['--ink'])
 }
 for(const file of ['atmosphere.css']){
  const css=readFileSync(new URL('../src/features/lynx-og/'+file,import.meta.url),'utf8')
  const tile=css.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/)?.[1]
  assert.equal(tile?.length,19232)
  let hash=2166136261
  for(const c of tile)hash=Math.imul(hash^c.charCodeAt(0),16777619)
  assert.equal(hash>>>0,0x1958b48f)
 }
})

test('Stage 3A uses one login-derived renderer for both roots with identical grain and pointer falloff',()=>{
 const file=p=>readFileSync(new URL('../src/features/lynx-og/'+p,import.meta.url),'utf8')
 const login=file('magnetic-login.tsx'),shell=file('appearance.tsx'),engine=file('atmosphere.tsx'),css=file('atmosphere.css')
 assert.match(login,/className="og-ref-login og-atmosphere"/)
 assert.match(login,/<OgAtmosphere host=\{root\} prefs=\{prefs\}\/>/)
 assert.match(shell,/<OgAtmosphere host=\{scope\} prefs=\{prefs\} workspace\/>/)
 assert.match(shell,/!nested&&<OgAtmosphere/)
 assert.match(shell,/\.\.\.atmosphereVariables\(ref\)/)
 assert.match(login,/\.\.\.atmosphereVariables\(reference\)/)
 assert.match(css,/\.og-atmosphere\.og-ref-login,\.og-atmosphere\.og-scope/)
 assert.match(css,/background-size:160px 160px/)
 assert.match(css,/opacity:var\(--og-atmosphere-grain\);mix-blend-mode:normal/)
 assert.match(css,/rgba\(var\(--og-atmosphere-rgb\),\.065\),transparent 63%/)
 assert.match(css,/rgba\(var\(--og-atmosphere-rgb\),\.05\),transparent 74%/)
 assert.match(css,/filter:blur\(10px\)/)
 assert.match(css,/prefers-reduced-motion:reduce/)
 assert.match(engine,/requestAnimationFrame/)
 assert.match(engine,/document.hidden/)
 assert.match(engine,/removeEventListener\('visibilitychange',visibility\)/)
 for(const p of ['og.css','reference-login.css'])assert.doesNotMatch(file(p),/data:image\/png;base64/)
 assert.doesNotMatch(file('og.css'),/mix-blend-mode:soft-light|calc\(var\(--og-grain\)\*\.36\)/)
 assert.doesNotMatch(login,/window\.addEventListener\('pointermove',move/)
 assert.doesNotMatch(shell,/requestAnimationFrame/)
 const chrome=file('shell.tsx'),workspace=file('workspace-atmosphere.css')
 assert.match(chrome,/<LynxLogo full className="og-header-logo"\/>/)
 assert.match(workspace,/--og-workspace-header-height:60px;/)
 assert.match(workspace,/--og-workspace-header-control:36px/)
 assert.match(workspace,/height:var\(--og-workspace-header-height\);background:/)
 assert.match(workspace,/width:136px;height:48px;max-height:48px/)
 assert.match(workspace,/--og-workspace-header-height:58px;--og-workspace-header-control:40px/)
 assert.match(workspace,/width:120px;height:42px;max-height:42px/)
 assert.match(workspace,/width:108px;height:38px;max-height:38px/)
 assert.match(workspace,/\.og-profile-menu\{top:calc\(100% \+ 7px\)\}/)
 assert.match(workspace,/\.settings-panel\{top:calc\(var\(--og-workspace-header-height\) \+ 8px\)/)
 assert.match(file('workspace-theme.css'),/100dvh - var\(--og-workspace-header-height,76px\)/)
 assert.doesNotMatch(file('reference-login.css'),/--og-workspace-header-height/)
 assert.match(workspace,/box-shadow:var\(--og-elevated-shadow\)/)
 assert.match(workspace,/\.og-stage2-body>main,/)
 assert.match(workspace,/\.og-insights-root>div>main,/)
 assert.match(workspace,/background-color:transparent;background-image:none/)
 assert.match(workspace,/prefers-reduced-motion:reduce/)
 assert.doesNotMatch(workspace,/background-image:url|data:image/)
})

test('Stage 3B defers workspace modules without replacing verified authentication or navigation',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const app=file('src/App.tsx'),status=file('src/features/lynx-og/route-status.tsx')
 const lazyRoutes=[...app.matchAll(/^const (\w+)=lazy\(\(\)=>import\('([^']+)'\)\.then\(m=>\(\{default:m\.(\w+)\}\)\)\)/gm)]
 // All 27 original OG lazy routes remain untouched. PM, Campaigns, COE Dashboard
 // and the isolated Prototype are additive; they must not replace an existing shell, login, or workspace.
 const originalRoutes=lazyRoutes.filter(r=>!['PmWorkspacePage','CampaignWorkspacePage','CoeDashboardPage','PrototypePage'].includes(r[1]))
 assert.equal(originalRoutes.length,27)
 assert.equal(new Set(originalRoutes.map(r=>r[2])).size,21)
 assert.equal(lazyRoutes.filter(r=>r[1]==='PmWorkspacePage').length,1)
  assert.equal(lazyRoutes.filter(r=>r[1]==='CampaignWorkspacePage').length,1)
  assert.equal(lazyRoutes.filter(r=>r[1]==='CoeDashboardPage').length,1)
  assert.equal(lazyRoutes.filter(r=>r[1]==='PrototypePage').length,1)
  const prototypeRoute=app.slice(app.indexOf("if(route==='/prototype'"),app.indexOf("if(route==='/coe/dashboard'"))
  assert.match(prototypeRoute,/if\(otpMode!=='enabled'\)/)
  assert.match(prototypeRoute,/<SlackOtpGate><OgRouteBoundary[\s\S]*?<PrototypePage\/>/)
  assert.match(app,/if\(route==='\/coe\/dashboard'\|\|route==='\/coe\/dashboard\/'\)\{/)
  // COE Intelligence is read-only for verified COE team members or Admins.
  const coeRoute=app.slice(app.indexOf("if(route==='/coe/dashboard'"),app.indexOf("if(route==='/pm')"))
  assert.match(coeRoute,/<SlackOtpGate requireCoeIntelligence>/)
  const login=file('src/features/lynx-otp/login.tsx')
  assert.match(login,/if\(self&&requireCoeIntelligence&&!canViewCoeIntelligence\(self\)\)/)
  assert.match(file('src/features/admin-control/page.tsx'),/snapshot&&!snapshot\.viewerMode&&<Link to="\/COE\/Dashboard"/)
  assert.match(file('src/integrations/coe-dashboard/gateway.ts'),/!await hasCoeDashboardAccess\(env,sessionHash\)/)
  assert.match(app,/path="Campaigns" element={<CampaignWorkspacePage\s*\/>}\s*\/>/)
 assert.match(app,/if\(route==='\/pm'\)\{/)
 assert.match(app,/<SlackOtpGate allowedRoles=\{\['pm','apm','atl','tl'\]\}>/)
 for(const [,name,,exportName] of lazyRoutes)assert.equal(name,exportName)
 for(const name of ['DomainEngineLivePage','OperationsHubPage','MarketIntelligencePage','AdminControlPage','SdrTlControlCenterPage','SdrChat','SagiCallingInsightsPage','ChampionshipDashboardPage'])assert.ok(lazyRoutes.some(r=>r[1]===name),name)
 assert.match(app,/<OgRouteBoundary path=\{pathname\}><Suspense fallback=\{<OgRouteLoading\/>\}>/)
 assert.match(app,/import \{SlackOtpGate\} from/)
 assert.match(app,/if\(isOgPreview&&otpMode!=='enabled'\)/)
 assert.match(app,/otpMode==='enabled'\?<SlackOtpGate allowSuperAdmin=\{route==='\/campaigns'\} allowedRoles=/)
 assert.match(status,/getDerivedStateFromError/)
 assert.match(status,/props.path!==state.path/)
 assert.match(status,/role="status" aria-live="polite"/)
 assert.match(status,/role="alert"/)
 assert.doesNotMatch(status,/fetch\(|localStorage|sessionStorage/)
 const shell=file('src/features/lynx-og/shell.tsx')
 assert.match(shell,/className="search-btn" type="button" aria-label="Search workspaces"/)
 const css=file('src/features/lynx-og/workspace-atmosphere.css')
 assert.match(css,/\(min-width:761px\) and \(max-width:1050px\)/)
 assert.match(css,/\.og-shell\[data-motion=quiet\] \.og-route-spinner\{animation:none\}/)
})

test('Stage 3C publishes OG at root and keeps the private preview transport independent',()=>{
 const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
 const build=file('scripts/build-lynx-dual.mjs')
 assert.match(build,/build\('\/',production\)/)
 assert.match(build,/build\('\/preview\/',preview\)/)
 assert.match(build,/data-lynx-og-production="true"/)
 assert.match(build,/data-lynx-og-preview="true"/)
 assert.match(build,/cpSync\(production,dist,\{recursive:true\}\)/)
 assert.match(build,/cpSync\(preview,join\(dist,'preview'\),\{recursive:true\}\)/)
 assert.match(build,/live\.includes\('\/preview\/assets\/'\)/)
 assert.match(build,/sagi-hourly\.html/)
 const transport=file('src/features/lynx-og/preview-client.ts')
 assert.match(transport,/isOgPreview=import\.meta\.env\.BASE_URL==='\/preview\/'/)
 assert.match(transport,/if\(!isOgPreview\)return/)
 const main=file('src/main.tsx')
 assert.match(main,/basename=\{isOgPreview\?'\/preview':undefined\}/)
 assert.match(main,/installPreviewTransport\(\)/)
 const gate=file('src/integrations/og-preview/gateway.ts')
 assert.match(gate,/currentLynxPreviewOwner\(request,env\)/)
 assert.match(gate,/operation==='deny'\)return deny\(403/)
 assert.match(gate,/second\?\.id!==owner\.id/)
 assert.match(gate,/LYNX_ADMIN_FULL_WRITES_ENABLED:'false'/)
 assert.match(file('src/features/sagi/page.tsx'),/import\.meta\.env\.BASE_URL\+'sagi-hourly\.html'/)
})
