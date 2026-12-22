import { lazy, Suspense, useEffect, useState } from 'react'
import {OgRouteBoundary,OgRouteLoading} from '@/features/lynx-og/route-status'
import {OgAppearanceProvider,OgSurface,OgAppearanceStudio} from '@/features/lynx-og/appearance'
import {OgLegacyShell} from '@/features/lynx-og/shell'
import {OgLoginStatus} from '@/features/lynx-og/magnetic-login'
import {isOgPreview} from '@/features/lynx-og/preview-client'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AppLayout } from '@/components/app-layout'
import { IdentityGate, SdrWorkspaceHub, type SirDestination, type UserRole } from '@/components/identity-gate'

import {SlackOtpGate} from '@/features/lynx-otp/login'
import {EmployeeHomePage} from '@/features/lynx-otp/employee-home'




import { SECTIONS } from '@/lib/sections'


import { WorkspaceSwitchProvider } from '@/lib/workspace-switch'














// Deferred workspace modules: sign-in and the command shell do not eagerly load their data views.
const SdrChat=lazy(()=>import('@/components/sdr-chat').then(m=>({default:m.SdrChat})))
const LynxAdminRosterPage=lazy(()=>import('@/features/lynx-otp/admin-roster').then(m=>({default:m.LynxAdminRosterPage})))
const NewRunPage=lazy(()=>import('@/pages/new-run').then(m=>({default:m.NewRunPage})))
const NotFoundPage=lazy(()=>import('@/pages/not-found').then(m=>({default:m.NotFoundPage})))
const SectionPage=lazy(()=>import('@/pages/section-page').then(m=>({default:m.SectionPage})))
const MarketAnalyticsPage=lazy(()=>import('@/features/karan/market-analytics/page').then(m=>({default:m.MarketAnalyticsPage})))
const MarketIntelligencePage=lazy(()=>import('@/features/karan/market-analytics/page').then(m=>({default:m.MarketIntelligencePage})))
const DomainEngineLivePage=lazy(()=>import('@/features/karan/domain-engine/page').then(m=>({default:m.DomainEngineLivePage})))
const OperationsHubPage=lazy(()=>import('@/features/operations/page').then(m=>({default:m.OperationsHubPage})))
const CampaignWorkspacePage=lazy(()=>import('@/features/operations/campaign-page').then(m=>({default:m.CampaignWorkspacePage})))
const AdminControlPage=lazy(()=>import('@/features/admin-control/page').then(m=>({default:m.AdminControlPage})))
const SdrTlControlCenterPage=lazy(()=>import('@/features/sdrtl-control/page').then(m=>({default:m.SdrTlControlCenterPage})))
const InsightsDashboardPage=lazy(()=>import('@/features/sdr-insights/overview').then(m=>({default:m.InsightsDashboardPage})))
const SdrDirectoryPage=lazy(()=>import('@/features/sdr-insights/overview').then(m=>({default:m.SdrDirectoryPage})))
const GeneralLeaderboardPage=lazy(()=>import('@/features/sdr-insights/general-leaderboard').then(m=>({default:m.GeneralLeaderboardPage})))
const SdrProfilePage=lazy(()=>import('@/features/sdr-insights/profile').then(m=>({default:m.SdrProfilePage})))
const AtlClustersInsightsPage=lazy(()=>import('@/features/sdr-insights/other-pages').then(m=>({default:m.AtlClustersInsightsPage})))
const MeetingsInsightsPage=lazy(()=>import('@/features/sdr-insights/other-pages').then(m=>({default:m.MeetingsInsightsPage})))
const CompareInsightsPage=lazy(()=>import('@/features/sdr-insights/comparison-pages').then(m=>({default:m.CompareInsightsPage})))
const PaceInsightsPage=lazy(()=>import('@/features/sdr-insights/comparison-pages').then(m=>({default:m.PaceInsightsPage})))
const ClientInsightsPage=lazy(()=>import('@/features/sdr-insights/comparison-pages').then(m=>({default:m.ClientInsightsPage})))
const ClientProfileInsightsPage=lazy(()=>import('@/features/sdr-insights/comparison-pages').then(m=>({default:m.ClientProfileInsightsPage})))
const SagiCallingInsightsPage=lazy(()=>import('@/features/sagi/page').then(m=>({default:m.SagiCallingInsightsPage})))
const ChampionshipDashboardPage=lazy(()=>import('@/features/championship/page').then(m=>({default:m.ChampionshipDashboardPage})))
const ChampionshipPerformancePage=lazy(()=>import('@/features/championship/performance-page').then(m=>({default:m.ChampionshipPerformancePage})))
const Client360Page=lazy(()=>import('@/features/championship/client360-page').then(m=>({default:m.Client360Page})))
const OperationsControlPage=lazy(()=>import('@/features/championship/ops-control-page').then(m=>({default:m.OperationsControlPage})))
const RaceControlPage=lazy(()=>import('@/features/championship/race-control-page').then(m=>({default:m.RaceControlPage})))
// PM is a standalone, OTP-gated route; do not touch OG shell or legacy routing.
const PmWorkspacePage=lazy(()=>import('@/features/pm-workspace/page').then(m=>({default:m.PmWorkspacePage})))

function SdrChatPreview({onBack}:{onBack:()=>void}){
  return <main className="flex min-h-screen items-center justify-center bg-[#f6f8fc] px-6"><section className="max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm"><p className="text-[11px] font-bold uppercase tracking-wider text-indigo-500">SDR WORKSPACE · SAFE PREVIEW</p><h1 className="mt-3 text-2xl font-bold text-[#20304c]">SDR Chat</h1><p className="mt-3 text-sm leading-6 text-slate-600">The existing SDR Chat is preserved in production. This isolated example-data preview does not call live chat, CHUCK or Circleback services.</p><div className="mt-6 flex flex-wrap gap-3"><Link to="/Insights" className="rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white">Open Insights</Link><button type="button" onClick={onBack} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold">Back to workspaces</button></div></section></main>
}

/**
 * Once the read-only Championship has been independently activated, signed-in
 * SDRs land there automatically. Until then preserve the CURRENT SDR hub.
 * No browser preference, workspace selector or forged role grants access.
 */
function SdrChampionshipLanding({onBack}:{onBack:()=>void}){
 const navigate=useNavigate()
 const [mode,setMode]=useState<'checking'|'hub'>('checking')
 useEffect(()=>{
  let active=true
  const controller=new AbortController()
  void (async()=>{
   try{
    const session=await fetch('/api/lynx-auth/session',{
     credentials:'same-origin',cache:'no-store',signal:controller.signal
    })
    if(!active||!session.ok){if(active)setMode('hub');return}
    const data:unknown=await session.json()
    const user=data&&typeof data==='object'&&!Array.isArray(data)?
     (data as {user?:{role?:unknown}}).user:null
    if(!user||user.role!=='sdr'){if(active)setMode('hub');return}
    const parts=new Intl.DateTimeFormat('en-US',{
     timeZone:'America/Chicago',year:'numeric',month:'2-digit'
    }).formatToParts(new Date())
    const get=(name:string)=>parts.find(x=>x.type===name)?.value||''
    const month=get('year')+'-'+get('month')
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)){
     if(active)setMode('hub');return
    }
    const r=await fetch('/api/lynx-auth/championship/dashboard?month='+month,{
     credentials:'same-origin',cache:'no-store',signal:controller.signal
    })
    if(!active)return
    if(!r.ok){setMode('hub');return}
    const body:unknown=await r.json()
    const result=body&&typeof body==='object'&&!Array.isArray(body)?
     body as {ok?:boolean;readOnly?:boolean;schema?:string;month?:string}:null
    if(result?.ok===true&&result.readOnly===true&&
       result.schema==='CHUCK_CHAMPIONSHIP_DASHBOARD/v1'&&
       result.month===month){
     navigate('/Championship',{replace:true});return
    }
    setMode('hub')
   }catch{if(active)setMode('hub')}
  })()
  return ()=>{active=false;controller.abort()}
 },[navigate])
 if(mode==='hub')return <SdrWorkspaceHub onBack={onBack}/>
 return <main role="status" className="grid min-h-dvh place-items-center bg-[#f6f8fc] px-6 text-sm text-slate-600">
  Checking your authenticated Championship landing…
 </main>
}

function LegacyApp() {
  const [role, setRole] = useState<UserRole | null>(null)
  const { pathname } = useLocation()
  const navigate = useNavigate()

  // These are direct, shareable browser URLs. The workspace selector is a
  // presentation choice, never authentication or authorization.
  const isDomainRoute = ['/domainengine','/prospectingpreview',...SECTIONS.map(section=>'/'+section.path.toLowerCase())].includes(pathname.toLowerCase().replace(/\/$/,''))
  const isDirectSdrChat = pathname.toLowerCase() === '/sdrchat'
  const isSdrHub = pathname.toLowerCase() === '/sdr' || pathname.toLowerCase() === '/sdr/workspaces'
  const isAdminControl = pathname.toLowerCase() === '/admincontrol'
  const isSdrtlControl = pathname.toLowerCase() === '/sdrtl'
  const isChampionshipRoute = pathname.toLowerCase() === '/championship'
  const isRaceControlRoute = pathname.toLowerCase() === '/racecontrol'
  const isPerformanceRoute = pathname.toLowerCase() === '/performance'
  const isClient360Route = pathname.toLowerCase() === '/client360'
  const isOpsControlRoute = ['/teamprincipal','/coocontrol'].includes(pathname.toLowerCase())
  const isInsightsRoute = pathname.toLowerCase() === '/insights' || pathname.toLowerCase().startsWith('/insights/')
  const isLegacyAtlRoute = pathname.toLowerCase() === '/atlclusters'
  const isMarketIntelligence = pathname.toLowerCase() === '/marketintelligence' ||
    pathname.toLowerCase().startsWith('/marketintelligence/')
  const isLegacyMarketAnalytics = pathname.toLowerCase() === '/market-analytics'
  const isMarketRoute = isMarketIntelligence || isLegacyMarketAnalytics
  const isOperationsRoute = ['/operations', '/coeops', '/campaigns'].includes(pathname.toLowerCase())

  useEffect(() => {
    // A direct Market Intelligence link should also keep the SIR shell
    // available when the visitor later navigates to another SIR page.
    if (isMarketRoute || isOperationsRoute || isDomainRoute) setRole('sir')
    if (isInsightsRoute || isLegacyAtlRoute || isSdrHub || isSdrtlControl || isChampionshipRoute || isPerformanceRoute || isRaceControlRoute) setRole('sdr')
    if (isClient360Route || isOpsControlRoute) setRole('sir')
  }, [isDomainRoute, isMarketRoute, isOperationsRoute, isInsightsRoute, isLegacyAtlRoute, isSdrHub, isSdrtlControl, isChampionshipRoute, isPerformanceRoute, isClient360Route, isOpsControlRoute, isRaceControlRoute])

  function switchWorkspace() {
    setRole(null)
    navigate('/Workspaces')
  }

  function selectWorkspace(nextRole: UserRole) {
    setRole(nextRole)
    navigate(nextRole === 'sdr' ? '/SDR' : '/DomainEngine')
  }

  function selectSirDestination(destination: SirDestination) {
    setRole('sir')

    if (destination === 'operations') {
      navigate('/COEOps')
      return
    }

    if (destination === 'market-intelligence') {
      navigate('/MarketIntelligence')
      return
    }

    navigate('/DomainEngine')
  }

  if (pathname.toLowerCase()==='/workspaces' || (!role && !isDomainRoute && !isDirectSdrChat && !isSdrHub && !isAdminControl && !isSdrtlControl && !isMarketRoute && !isOperationsRoute && !isInsightsRoute && !isLegacyAtlRoute && !isChampionshipRoute && !isPerformanceRoute && !isClient360Route && !isOpsControlRoute && !isRaceControlRoute)) {
    return (
      <OgSurface className="og-workspace og-chooser"><div className="og-chooser-appearance"><OgAppearanceStudio/></div><IdentityGate
        onSelect={selectWorkspace}
        onSelectSirDestination={selectSirDestination}
      /></OgSurface>
    )
  }

  // Browser Back from /SDRChat must not leave an SDR-only view at '/'.
  if (role === 'sdr' && !isDomainRoute && !isDirectSdrChat && !isSdrHub && !isAdminControl && !isSdrtlControl && !isMarketRoute && !isOperationsRoute && !isInsightsRoute && !isLegacyAtlRoute && !isChampionshipRoute && !isPerformanceRoute && !isClient360Route && !isOpsControlRoute && !isRaceControlRoute) {
    return (
      <OgSurface className="og-workspace og-chooser"><div className="og-chooser-appearance"><OgAppearanceStudio/></div><IdentityGate
        onSelect={selectWorkspace}
        onSelectSirDestination={selectSirDestination}
      /></OgSurface>
    )
  }

  return (
    <WorkspaceSwitchProvider onSwitch={switchWorkspace}>
      <OgLegacyShell mode={isDirectSdrChat||isSdrHub||isInsightsRoute||isLegacyAtlRoute||isSdrtlControl||isChampionshipRoute||isPerformanceRoute||isRaceControlRoute?'sdr':isDomainRoute||isMarketRoute||isOperationsRoute||isClient360Route||isOpsControlRoute?'sir':role} onSwitch={switchWorkspace}>
      <OgRouteBoundary path={pathname}><Suspense fallback={<OgRouteLoading/>}>
      <Routes>
        <Route path="SDR" element={<SdrChampionshipLanding onBack={switchWorkspace}/>} />
        <Route path="SDR/Workspaces" element={<SdrWorkspaceHub onBack={switchWorkspace}/>} />
        <Route path="AdminControl" element={<AdminControlPage />} />
        <Route path="SDRTL" element={<SdrTlControlCenterPage/>}/>
        <Route path="SDRChat" element={import.meta.env.VITE_ATL_SYNTHETIC_PREVIEW==='true'?<SdrChatPreview onBack={switchWorkspace}/>:<SdrChat onBack={switchWorkspace}/>} />
        <Route path="Insights" element={<GeneralLeaderboardPage/>}/>
        <Route path="Championship" element={<ChampionshipDashboardPage/>}/>
        <Route path="RaceControl" element={<RaceControlPage/>}/>
        <Route path="Performance" element={<ChampionshipPerformancePage/>}/>
        <Route path="Client360" element={<Client360Page/>}/>
        <Route path="TeamPrincipal" element={<OperationsControlPage/>}/>
        <Route path="COOControl" element={<OperationsControlPage/>}/>
        <Route path="Insights/management" element={<InsightsDashboardPage/>}/>
        <Route path="Insights/admin" element={<LynxAdminRosterPage/>}/>
        <Route path="Insights/sdrs" element={<SdrDirectoryPage/>}/>
        <Route path="Insights/sdr/CallInsights/SAGI" element={<SagiCallingInsightsPage/>}/>
        <Route path="Insights/sdr/:sdrId" element={<SdrProfilePage/>}/>
        <Route path="Insights/clusters" element={<AtlClustersInsightsPage/>}/>
        <Route path="Insights/meetings" element={<MeetingsInsightsPage/>}/>
        <Route path="Insights/compare" element={<CompareInsightsPage/>}/>
        <Route path="Insights/pace" element={<PaceInsightsPage/>}/>
        <Route path="Insights/clients" element={<ClientInsightsPage/>}/>
        <Route path="Insights/client/:clientName" element={<ClientProfileInsightsPage/>}/>
        <Route path="ATLClusters" element={<Navigate to="/Insights/clusters" replace/>}/>
        <Route element={<AppLayout />}>
          <Route index element={<DomainEngineLivePage />} />
          <Route path="DomainEngine" element={<DomainEngineLivePage />} />
          <Route path="ProspectingPreview" element={<NewRunPage />} />
          <Route path="market-analytics" element={<MarketAnalyticsPage />} />
          <Route path="operations" element={<OperationsHubPage />} />
          <Route path="COEOps" element={<OperationsHubPage />} />
          <Route path="Campaigns" element={<CampaignWorkspacePage />} />
          <Route path="MarketIntelligence" element={<MarketIntelligencePage />}>
            <Route index element={null} />
            <Route path="internal" element={null} />
            <Route path="external" element={null} />
            <Route path="implications" element={null} />
            <Route path="evidence" element={null} />
          </Route>
          {SECTIONS.map((section) => (
            <Route key={section.path} path={section.path} element={<SectionPage section={section} />} />
          ))}
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      </Suspense></OgRouteBoundary>
      </OgLegacyShell>
    </WorkspaceSwitchProvider>
  )
}


/**
 * OTP is an opt-in identity wrapper over the existing routes. Existing
 * password-protected or private data APIs retain their own server gates.
 * The browser's chosen employee is NEVER a source of authorization.
 */
export function App(){return <OgAppearanceProvider><AppRoutes/></OgAppearanceProvider>}

const CoeDashboardPage=lazy(()=>import('@/features/coe-dashboard/page').then(m=>({default:m.CoeDashboardPage})))

const PrototypePage=lazy(()=>import('@/features/prototype/page').then(m=>({default:m.PrototypePage})))

function AppRoutes(){
 const {pathname,search,hash}=useLocation()
 const route=pathname.toLowerCase()
 // Keep existing SIR / Operations workspaces reachable until their own employee
 // directory and authorization policy is implemented. OTP gates SDR workspace.
 const needsOtp=isOgPreview||route==='/sdr'||route.startsWith('/sdr/')||route==='/insights'||route.startsWith('/insights/')||route==='/admincontrol'||route==='/sdrtl'||route==='/championship'||route==='/racecontrol'||route==='/performance'||route==='/client360'||route==='/teamprincipal'||route==='/coocontrol'||route==='/operations'||route==='/coeops'||route==='/campaigns'||route==='/workspaces'||['/history','/clients','/suppression','/qbo','/analytics','/market-analytics','/marketintelligence'].includes(route.replace(/\/+$/,''))||route.startsWith('/marketintelligence/')
 const [otpMode,setOtpMode]=useState<'loading'|'disabled'|'enabled'|'error'>('loading')
 useEffect(()=>{
  let current=true
  void (async()=>{
   try{
    // Vite's localhost preview has no Cloudflare Worker /api routes. Keep
    // the pre-existing browser integration test and SIR demo navigable there.
    // Production hosts still require the actual feature-status API.
    if(!isOgPreview&&(window.location.hostname==='127.0.0.1'||window.location.hostname==='localhost')){
     if(current)setOtpMode('disabled');return
    }
    const r=await fetch('/api/lynx-auth/status',{cache:'no-store'})
    if(!current)return
    if(r.status===404){setOtpMode('disabled');return}
    if(!r.ok){setOtpMode('error');return}
    const result:unknown=await r.json()
    if(!result||typeof result!=='object'||Array.isArray(result)){
     setOtpMode('error');return
    }
    setOtpMode((result as {enabled?:boolean}).enabled===true?'enabled':'disabled')
   }catch{if(current)setOtpMode('error')}
  })()
  return ()=>{current=false}
 },[])
 // The employee sign-in is a first-class public route. It never bypasses
 // the existing authenticated OTP gate, even if a demo host lacks OTP APIs.
 // Preserve the existing localhost integration/demo entry. Hosted LYNX starts at secure login.
 if(route==='/'&&(isOgPreview||window.location.hostname!=='localhost'&&window.location.hostname!=='127.0.0.1'))
  return <Navigate to="/Login" replace/>
 if(route==='/login'||route==='/myworkspace'){
  if(otpMode==='loading')return <OgLoginStatus message="Checking LYNX access…"/>
  if(otpMode!=='enabled')return <OgLoginStatus message="Secure employee sign-in is unavailable. No access was granted." error/>
  return <SlackOtpGate><EmployeeHomePage/></SlackOtpGate>
 }
 // Retire the alternate G2 UI. Old bookmarks resolve to the same gated native Story paths.
 if(/^\/g2(?:\/|$)/i.test(pathname)){
  const suffix=pathname.replace(/^\/g2/i,'')
  return <Navigate to={(suffix.replace(/\/+$/,'')?'/story'+suffix:'/story/workspace')+search+hash} replace/>
 }
 // LYNX Story uses the existing verified session and read-only projection.
 if(route==='/story'||route.startsWith('/story/')){
  if(isOgPreview)return <Navigate to="/MyWorkspace" replace/>
  if(otpMode==='loading')return <OgLoginStatus message="Checking Story access…"/>
  if(otpMode!=='enabled')return <OgLoginStatus message="Secure Story sign-in is unavailable." error/>
  return <SlackOtpGate><OgRouteBoundary path={pathname}><Suspense fallback={<OgRouteLoading/>}><PrototypePage/></Suspense></OgRouteBoundary></SlackOtpGate>
 }
 // Isolated operational prototype. All verified roles; no production route changes.
 if(route==='/prototype'||route.startsWith('/prototype/')){
  if(otpMode==='loading')return <OgLoginStatus message="Checking prototype access…"/>
  if(otpMode!=='enabled')return <OgLoginStatus message="Secure prototype sign-in is unavailable." error/>
  return <SlackOtpGate><OgRouteBoundary path={pathname}><Suspense fallback={<OgRouteLoading/>}><PrototypePage/></Suspense></OgRouteBoundary></SlackOtpGate>
 }
 // Dedicated PM-only entry. The original OG login, shell, and every other
 // route remain untouched; their presentation stays on the restored baseline.
 if(route==='/coe/dashboard'||route==='/coe/dashboard/'){
  if(otpMode==='loading')return <OgLoginStatus message="Checking COE dashboard access…"/>
  if(otpMode!=='enabled')return <OgLoginStatus message="Secure COE sign-in is unavailable." error/>
  return <SlackOtpGate requireCoeIntelligence>
   <OgRouteBoundary path={pathname}><Suspense fallback={<OgRouteLoading/>}><OgSurface className="og-workspace"><CoeDashboardPage/></OgSurface></Suspense></OgRouteBoundary>
  </SlackOtpGate>
 }
 if(route==='/pm'){
  if(otpMode==='loading')return <OgLoginStatus message="Checking PM access…"/>
  if(otpMode!=='enabled')return <OgLoginStatus message="Secure PM sign-in is unavailable." error/>
  return <SlackOtpGate allowedRoles={['pm','apm','atl','tl']}>
   <OgRouteBoundary path={pathname}><Suspense fallback={<OgRouteLoading/>}>
    <PmWorkspacePage/>
   </Suspense></OgRouteBoundary>
  </SlackOtpGate>
 }
 if(!needsOtp)return <LegacyApp/>
 if(otpMode==='loading')return <main className="grid min-h-dvh place-items-center bg-slate-50 text-sm text-slate-600">Checking LYNX access…</main>
 if(otpMode==='error')return <main className="grid min-h-dvh place-items-center bg-slate-50 text-sm text-rose-700">LYNX identity service is temporarily unavailable.</main>
 if((route==='/operations'||route==='/coeops'||route==='/campaigns')&&otpMode!=='enabled')
  return <main className="grid min-h-dvh place-items-center bg-slate-50 px-6 text-sm text-rose-700">Operations Hub requires secure LYNX employee sign-in.</main>
 if(isOgPreview&&otpMode!=='enabled')return <OgLoginStatus message="Secure preview authentication is unavailable." error/>
 return otpMode==='enabled'?<SlackOtpGate allowSuperAdmin={route==='/campaigns'} allowedRoles={
  route==='/campaigns'?['coe','coe_atl','coe_tl','atl','tl','apm','pm']:
  route==='/operations'||route==='/coeops'?['coe_atl','coe_tl','atl','tl','pm']:undefined
 }><LegacyApp/></SlackOtpGate>:<LegacyApp/>
}
