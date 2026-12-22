/** Story-only workspace (Karan, 22 Dec 2026): everyone except Super Admins works in /story.
 * Opening an older page sends a signed-in non-Super-Admin to the matching Story page.
 * Presentation only: every API keeps its own server checks and stays shared with Story.
 * Kept open, until Story has its own versions: Domain Engine (linked from the Story COE menu),
 * SDR Chat and /exports (a Worker page, not routed here). COE Intelligence lives in Story;
 * the empty SIR pages and Market Intelligence (private data off) are retired (Karan, 22 Dec). */
import {toStoryHref} from '../prototype/story-paths.ts'

const canonical=(path:string)=>path.toLowerCase().replace(/\/+$/,'')||'/'
const KEEP=[/^\/domainengine$/,/^\/prospectingpreview$/,/^\/sdrchat$/,/^\/exports$/]
const WORKSPACE='/story/workspace'
const EXACT:Record<string,string>={
 '/myworkspace':WORKSPACE,'/workspaces':WORKSPACE,'/sdr':WORKSPACE,'/sdr/workspaces':WORKSPACE,'/pm':WORKSPACE,
 '/sdrtl':WORKSPACE,'/admincontrol':WORKSPACE,'/atlclusters':WORKSPACE,
 '/insights':'/story/','/insights/management':'/story/','/insights/compare':'/story/performance','/insights/pace':'/story/performance',
 '/insights/clients':'/story/clients','/championship':'/story/','/racecontrol':'/story/','/performance':'/story/',
 '/teamprincipal':'/story/','/coocontrol':'/story/','/client360':'/story/clients/portfolio',
 '/coe/dashboard':'/story/work/coe-intelligence',
 '/history':WORKSPACE,'/clients':WORKSPACE,'/suppression':WORKSPACE,'/qbo':WORKSPACE,'/analytics':WORKSPACE,'/market-analytics':WORKSPACE,
 '/operations':'/story/work/operations','/coeops':'/story/work/operations','/campaigns':'/story/work/campaigns'
}

/** Story destination for an older page, or null when the page stays open (or the viewer is a Super Admin). */
export function storyRedirectFor(pathname:string,search:string,superAdmin:boolean):string|null{
 if(superAdmin)return null
 const p=canonical(pathname)
 if(p==='/story'||p.startsWith('/story/')||p==='/'||p==='/login'||KEEP.some(r=>r.test(p)))return null
 if(EXACT[p])return EXACT[p]
 if(p==='/marketintelligence'||p.startsWith('/marketintelligence/'))return WORKSPACE
 if(p.startsWith('/insights/client/'))return '/story/clients'
 if(p.startsWith('/insights/'))return WORKSPACE
 if(p==='/prototype'||p.startsWith('/prototype/')){
  const mapped=toStoryHref(pathname+search)
  return mapped.toLowerCase().startsWith('/story')?mapped:WORKSPACE
 }
 return null
}
