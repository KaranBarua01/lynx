import {handleCoeDashboard} from './integrations/coe-dashboard/gateway.ts'
import {COE_CLEANER_PREFIX,handleCoeCleaner} from './integrations/coe-cleaner/gateway.ts'
import {handleOgPreview} from './integrations/og-preview/gateway.ts'
import {isPreviewPath} from './integrations/og-preview/policy.ts'
import { checkCqiConnection } from './integrations/cqi/diagnostics.ts'
import type { InsightsEnv } from './integrations/chuck-insights/gateway.ts'
import {handleIdentityInsightsGateway as handleInsightsGateway} from './integrations/chuck-insights/identity-gateway.ts'
import {handlePublicLeaderboard} from './integrations/chuck-leaderboard/public-gateway.ts'
import {handleSagiGateway} from './integrations/sagi/gateway.ts'
import { handleAdminGateway, type AdminGatewayEnv } from './integrations/admin-control/gateway.ts'
import {handleLynxOtp, type OtpEnv} from './integrations/lynx-otp/gateway.ts'
import { handleOperationsRequest, isOperationsPath, type OperationsPilotEnv } from './integrations/operations/private-gateway.ts'
import {handleCampaignRequest,handleCampaignSlackBridge} from './integrations/operations/campaign-api.ts'
import {SLACK_CAMPAIGN_PATH,type SlackCampaignEnv} from './integrations/operations/campaign-slack-contract.ts'
import {handlePrototype} from './integrations/operations/prototype.ts'
import {handleCallAllocation} from './integrations/operations/call-allocation-api.ts'
import {CALL_INSIGHTS_PATH,handleCallInsights} from './integrations/operations/call-insights-api.ts'
import {BILLABLE_QBOS_PATH,handleBillableQbos} from './integrations/operations/billable-qbos-api.ts'
import {MARKET_SIGNALS_PATH,handleMarketSignals,type MarketSignalsEnv} from './integrations/market-signals/gateway.ts'
import { handleSdrCqiRequest, type CqiSdrBridgeEnv } from './integrations/cqi/server-bridge.ts'
import { handlePublicCqiRequest } from './integrations/cqi/public-read.ts'
import { handleMarketIntelligenceRequest } from './integrations/market-intelligence/private-gateway.ts'
import {handleWorkspaceWrite} from './integrations/market-intelligence/workspace-write.ts'
import type { MarketIntelligenceEnv } from './integrations/market-intelligence/authorization.ts'
import {handleSharedIntelligence} from './integrations/market-intelligence/shared-gateway.ts'
import type {SharedEnv} from './integrations/market-intelligence/shared-authorization.ts'
import {handleAssessmentIntelligence} from './integrations/market-intelligence/assessment-gateway.ts'
import type {AssessmentEnv} from './integrations/market-intelligence/assessment-authorization.ts'
import {handleWorkspaceRefresh} from './integrations/market-intelligence/workspace-refresh-gateway.ts'
import {handleWorkspaceBatch} from './integrations/market-intelligence/workspace-batch-gateway.ts'
import {handleWorkspaceConnectedRefresh,type ConnectedRefreshEnv} from './integrations/market-intelligence/workspace-connected-gateway.ts'

import {handleQboExport} from './integrations/exports/qbo-export.ts'
import type {QboExportEnv} from './integrations/exports/qbo-export-access.ts'
import {QBO_EXPORT_PATH} from './features/exports/qbo-export-policy.ts'

interface Env extends SlackCampaignEnv, QboExportEnv, CqiSdrBridgeEnv, MarketIntelligenceEnv, SharedEnv, AssessmentEnv, ConnectedRefreshEnv, OperationsPilotEnv, InsightsEnv, AdminGatewayEnv, OtpEnv, MarketSignalsEnv {
  CHUCK_PUBLIC_QBO_RATE_LIMITER?:{limit(input:{key:string}):Promise<{success:boolean}>}
  ASSETS: Fetcher
  DOMAIN_ENGINE: Fetcher
  CQI_DIAGNOSTICS_TOKEN?: string
}

// Keep this list explicit: new backend Workers can be connected independently.
const DOMAIN_ENGINE_ROUTES = new Set([
  '/api/domain-intel',
  '/api/domain-intel/batch',
  '/api/domain-intel/fields',
  '/api/domain-intel/export',
  '/api/domain-intel/lists',
  '/api/verification-queue',
  '/api/health',
])

async function dispatch(request: Request, env: Env, ctx?:ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url)

    // Authenticated standalone export selector and CSV. No navigation entry.
    if(pathname===QBO_EXPORT_PATH||pathname===QBO_EXPORT_PATH+'/')return handleQboExport(request,env)

    if (DOMAIN_ENGINE_ROUTES.has(pathname) ||
        /^\/api\/domain-intel\/lists\/[a-f0-9-]{36}$/.test(pathname)) {
      return env.DOMAIN_ENGINE.fetch(request)
    }

    // Independent passwordless identity layer; existing private APIs stay role-gated.
    if(pathname==='/api/coe-dashboard')return handleCoeDashboard(request,env)
    if(pathname.startsWith(COE_CLEANER_PREFIX))return handleCoeCleaner(request,env)
    if(pathname.startsWith('/api/lynx-auth/'))return handleLynxOtp(request,env)

    // SAGI reports are served by CHUCK via the private service binding; no raw API keys.
    if (pathname.startsWith('/api/sagi/')) return handleSagiGateway(request,env)

    // Public aggregates have a separate bounded and rate-limited path; never D1 direct.
    if(pathname==='/api/chuck-leaderboard')return handlePublicLeaderboard(request,env)

    // All employee data is scoped by server sessions and private service bindings.
    if (pathname.startsWith('/api/chuck-insights/')) return handleInsightsGateway(request, env)
    if (pathname.startsWith('/api/admin-control/')) return handleAdminGateway(request, env)

    // Independent authenticated GET-only prototype, never a production role grant.
    if(pathname==='/api/lynx-call-allocation')return handleCallAllocation(request,env)
    if(pathname===CALL_INSIGHTS_PATH)return handleCallInsights(request,env)
    if(pathname===BILLABLE_QBOS_PATH)return handleBillableQbos(request,env)
    if(pathname.startsWith('/api/prototype/'))return handlePrototype(request,env)
    if(pathname===MARKET_SIGNALS_PATH||pathname===MARKET_SIGNALS_PATH+'/access')return handleMarketSignals(request,env)

    // Separately authenticated, default-off CHUCK bridge. Never uses a browser actor.
    if(pathname.startsWith(SLACK_CAMPAIGN_PATH))return handleCampaignSlackBridge(request,env)

    // Typed-record Campaign Launcher: direct injcoedb, independent of Cleaner writes.
    if(pathname==='/api/ops-campaigns'||pathname.startsWith('/api/ops-campaigns/'))
      return handleCampaignRequest(request,env,ctx)

    // Preserve the live MI routes while enabling the existing private D1-backed Operations Hub.
    if (isOperationsPath(pathname)) return handleOperationsRequest(request, env)

    if(pathname.startsWith('/api/mi-assessment/'))return handleAssessmentIntelligence(request,env)
    if(pathname.startsWith('/api/mi-refresh/'))return handleWorkspaceRefresh(request,env)
    if(pathname.startsWith('/api/mi-batch/'))return handleWorkspaceBatch(request,env)
    if(pathname.startsWith('/api/mi-connected/'))return handleWorkspaceConnectedRefresh(request,env)
    if(pathname.startsWith('/api/mi-shared/'))return handleSharedIntelligence(request,env)

    // MI-03: exact private Bremer read API. JWT, actor and client scope verified
    // inside the server gateway; never forward arbitrary API paths or writes.
    if (pathname.startsWith('/api/mi-private/')) {
      if(['/api/mi-private/write-csrf','/api/mi-private/case-create',
          '/api/mi-private/event-record','/api/mi-private/review-record'].includes(pathname))
        return handleWorkspaceWrite(request,env)
      return handleMarketIntelligenceRequest(request, env)
    }

    // Operator-only, read-only ECHO readiness check. All other CQI routes remain disabled.
    if (pathname === '/api/cqi/diagnostics/ready') {
      return checkCqiConnection(request, env)
    }

    // No-login, read-only, PUBLIC-approved knowledge only. Strictly
    // separate from Access-gated /preview and /submit, which remain OFF.
    if (pathname === '/api/cqi/public/status' ||
        pathname === '/api/cqi/public/answer') {
      return handlePublicCqiRequest(request, env)
    }

    // CQI-07: exact API routes only; pilot OFF and Access JWT verification
    // are enforced inside this server-only handler, never in browser code.
    if (pathname === '/api/cqi/preview' || pathname === '/api/cqi/submit') {
      return handleSdrCqiRequest(request, env)
    }

    // Do not forward other APIs to Domain Engine.
    if (pathname.startsWith('/api/')) {
      return Response.json(
        { ok: false, error: 'API endpoint not configured.' },
        { status: 404 },
      )
    }

    return env.ASSETS.fetch(request)
}

export default {
 async fetch(request:Request,env:Env,ctx:ExecutionContext):Promise<Response>{
  const url=new URL(request.url)
  if(isPreviewPath(url.pathname))return handleOgPreview(request,env,dispatch)
  // Prevent accidental calls from the preview into unprefixed APIs. The actual
  // preview gateway is independently owner-checked and method allowlisted.
  if(url.pathname.startsWith('/api/')||url.pathname===QBO_EXPORT_PATH||url.pathname===QBO_EXPORT_PATH+'/'){
   const referer=request.headers.get('Referer')
   if(referer){
    try{const ref=new URL(referer);if(ref.origin===url.origin&&isPreviewPath(ref.pathname))
     return Response.json({ok:false,error:'Use the scoped OG preview API.'},{status:403,headers:{'Cache-Control':'no-store'}})
    }catch{/* original API retains its own authorization */}
   }
  }
  return dispatch(request,env,ctx)
 }
}
