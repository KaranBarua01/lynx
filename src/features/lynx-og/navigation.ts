/** Navigation is presentation only. Server routes and release flags remain authoritative. */
export type Category='Core Work'|'Intelligence'|'Performance'|'Team & Control'|'Personal'
export type Destination={href:string;title:string;description:string;category:Category}
export type Identity={id:string;name:string;role:string;admin:boolean;readOnly:boolean;superAdmin?:boolean}
export const CATEGORIES:Category[]=['Core Work','Intelligence','Performance','Team & Control','Personal']
export const HOME:Destination={href:'/story/workspace',title:'My Workspace',description:'Your verified Story workspace.',category:'Personal'}
export const LEGACY_SELECTOR:Destination={href:'/Workspaces',title:'Workspace selector',description:'Return to the existing workspace chooser.',category:'Personal'}
export const LEGACY_TOOLS:Destination[]=[
 {href:'/DomainEngine',title:'Domain Engine',description:'Prospecting intelligence and domain operations.',category:'Core Work'},
 {href:'/history',title:'History',description:'Previous domain checks and exports.',category:'Core Work'},
 {href:'/clients',title:'Clients',description:'Client accounts and ownership.',category:'Core Work'},
 {href:'/campaigns',title:'Campaigns',description:'Campaigns and target lists.',category:'Core Work'},
 {href:'/suppression',title:'Suppression',description:'Existing Do Not Prospect lists.',category:'Core Work'},
 {href:'/qbo',title:'QBO records',description:'Existing Domain Engine QBO exclusions.',category:'Core Work'},
 {href:'/analytics',title:'Analytics',description:'Domain Engine yield and overlap.',category:'Performance'},
 {href:'/MarketIntelligence',title:'Market Intelligence',description:'Research and evidence.',category:'Intelligence'},
 {href:'/market-analytics',title:'Market Analytics',description:'Market research analytics.',category:'Intelligence'},
 {href:'/COEOps',title:'Operations Hub',description:'Existing COE operations workspace; access checked on entry.',category:'Core Work'},
 {href:'/SDRChat',title:'SDR Chat',description:'Existing SDR conversational workspace.',category:'Core Work'},
]
export const SDR_HUB:Destination={href:'/SDR/Workspaces',title:'SDR workspace',description:'Open existing SDR tools and insights.',category:'Core Work'}
/** Routes already linked from the existing SDR and SIR workspaces.
 * Discovery is not entitlement: every route retains its own server checks.
 * Championship surfaces deliberately remain gated by their release flags.
 */
export const INSIGHT_TOOLS:Destination[]=[
 {href:'/Insights',title:'QBO & Performance',description:'Existing QBO leaderboard and verified source totals.',category:'Performance'},
 {href:'/Insights/management',title:'Management overview',description:'Private reporting under your verified Insights scope.',category:'Performance'},
 {href:'/Insights/compare',title:'Compare & Forecast',description:'Compare production across reporting periods.',category:'Performance'},
 {href:'/Insights/pace',title:'Pace & Forecast',description:'Existing target and pace analysis.',category:'Performance'},
 {href:'/Insights/clients',title:'Client Intelligence',description:'Existing client contributions and account profiles; access checked on entry.',category:'Intelligence'},
 {href:'/Insights/sdrs',title:'People & Clusters',description:'Existing employee scorecards; access checked on entry.',category:'Team & Control'},
 {href:'/Insights/clusters',title:'ATL Clusters',description:'Cluster analysis with historical attribution.',category:'Performance'},
 {href:'/Insights/meetings',title:'Meeting Register',description:'Existing meeting evidence and records.',category:'Performance'},
 {href:'/Insights/sdr/CallInsights/SAGI',title:'Calling Insights',description:'SAGI aggregate call analysis, separate from QBOs.',category:'Performance'},
]
export const CHAMPIONSHIP_TOOLS:Destination[]=[
 {href:'/Championship',title:'CHUCK Championship',description:'Driver and Constructor standings; verified release required.',category:'Performance'},
 {href:'/Performance',title:'Performance & SAGI',description:'Verified production and source quality; release required.',category:'Performance'},
 {href:'/Client360',title:'Client 360',description:'Permissioned account intelligence; release required.',category:'Intelligence'},
 {href:'/TeamPrincipal',title:'Team Principal',description:'Accountable operations; verified role and release required.',category:'Team & Control'},
 {href:'/COOControl',title:'COO Operations Control',description:'Evidence-led operations; verified role and release required.',category:'Team & Control'},
 {href:'/RaceControl',title:'Race Control',description:'Verified weekly race governance; release required.',category:'Team & Control'}
]
const byPath=(path:string)=>[...LEGACY_TOOLS,...INSIGHT_TOOLS,...CHAMPIONSHIP_TOOLS].find(d=>d.href===path)!
export function uniqueDestinations(list:Destination[]):Destination[]{return [...new Map(list.map(d=>[d.href,d])).values()]}
export function canViewCoeIntelligence(person:Pick<Identity,'role'|'admin'|'readOnly'>):boolean{
 return !person.readOnly&&(person.admin||['coe','coe_atl','coe_tl'].includes(person.role))
}
export function employeeDestinations(person:Identity,sdrtlAccess:boolean,insightsAccess=false):Destination[]{
 const isPmTeam=['pm','apm'].includes(person.role)
 const pmWorkspace:Destination={href:'/PM',title:'PM Meeting Workspace',
  description:'Meeting-date schedule, SDR follow-ups, attendance and audited rescheduling.',category:'Core Work'}
 // Verified PMs may also view COE Operations; APM access is unchanged.
 // Preserve separately authorized owner administration and server API gates.
 if(isPmTeam&&!person.admin&&!person.readOnly)return person.role==='pm'?[HOME,pmWorkspace,byPath('/COEOps')]:[HOME,pmWorkspace]
 const list:Destination[]=[HOME,LEGACY_SELECTOR]
 // These links already exist in the workspace selectors. Keep the existing
 // server-enforced permissions and do not infer admin or business write access.
 if(isPmTeam||['atl','tl'].includes(person.role))list.push(pmWorkspace)
 if(person.role==='sdr')list.push(SDR_HUB,byPath('/SDRChat'),...INSIGHT_TOOLS,byPath('/Championship'),byPath('/Performance'))
 if(person.role==='atl'||person.role==='tl')list.push(...INSIGHT_TOOLS,byPath('/Championship'),byPath('/Performance'))
 if(['coe','coe_atl','coe_tl'].includes(person.role))list.push(byPath('/DomainEngine'),byPath('/MarketIntelligence'),byPath('/market-analytics'))
 if(person.role==='pm'&&!person.readOnly)list.push(byPath('/COEOps'))
 if(['coe_atl','coe_tl','atl','tl'].includes(person.role))list.push(byPath('/COEOps'),byPath('/Client360'),byPath('/COOControl'),byPath('/RaceControl'))
 if(person.role==='atl'||person.role==='tl')list.push(byPath('/TeamPrincipal'))
 if(sdrtlAccess)list.push({href:'/SDRTL',title:'SDR TL Control Center',description:'Private SDR management, client plans and QBO inspection.',category:'Team & Control'})
 if(canViewCoeIntelligence(person))list.push({href:'/COE/Dashboard',title:'COE Intelligence',description:'Read-only team research, company discovery and assigned-account QBO performance.',category:'Performance'})
 if(person.admin||person.readOnly)list.push({href:'/AdminControl',title:person.readOnly?'Management view':'Admin Control',description:'Permission-controlled administrative views.',category:'Team & Control'})
 if(person.admin&&!person.readOnly)list.push({href:'/Insights/admin',title:'Employee directory',description:'Existing authenticated administrative roster.',category:'Team & Control'})
 if(insightsAccess)list.push(...INSIGHT_TOOLS.filter(d=>d.href!=='/Insights/sdr/CallInsights/SAGI'))
 return uniqueDestinations(list).filter(d=>insightsAccess||!isPrivateInsightDestination(d))
}
export const isPrivateInsightDestination=(d:Destination)=>INSIGHT_TOOLS.some(x=>x.href===d.href)&&d.href!=='/Insights'&&d.href!=='/Insights/sdr/CallInsights/SAGI'
/** Preserve the old dock only in legacy SIR mode. Do not infer new grants from a workspace selection. */
export function legacyDestinations(mode:'sir'|'sdr'|null):Destination[]{
 if(mode==='sdr')return uniqueDestinations([HOME,LEGACY_SELECTOR,SDR_HUB,byPath('/SDRChat'),...INSIGHT_TOOLS,byPath('/Championship'),byPath('/Performance')])
 return [HOME,LEGACY_SELECTOR,...LEGACY_TOOLS]
}
export function isDestination(pathname:string,d:Destination){
 const p=pathname.toLowerCase().replace(/\/+$/,''),h=d.href.toLowerCase().replace(/\/+$/,'')
 return p===h||(h==='/coeops'&&p==='/operations')||(h==='/sdr/workspaces'&&p==='/sdr')||(h==='/marketintelligence'&&p.startsWith(h+'/'))||(h==='/insights/clients'&&p.startsWith('/insights/client/'))||(h==='/insights/sdrs'&&p.startsWith('/insights/sdr/')&&!p.includes('/callinsights/'))
}
export function visibleSavedPaths(paths:unknown,destinations:Destination[]):string[]{
 if(!Array.isArray(paths))return []
 return [...new Set(paths.filter((p):p is string=>typeof p==='string'&&destinations.some(d=>d.href===p)))].slice(0,20)
}
export function searchDestinations(destinations:Destination[],query:string){
 const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean)
 return destinations.filter(d=>words.every(w=>(d.title+' '+d.description+' '+d.category).toLowerCase().includes(w)))
}

/** Route families control only presentation, never data access. */
export type WorkspaceKind='home'|'selector'|'domain'|'operations'|'market'|'insights'|'championship'|'admin'|'sdrtl'|'chat'|'other'
export function workspaceKind(pathname:string):WorkspaceKind{
 const p=pathname.toLowerCase().replace(/\/+$/,'')
 if(p==='/myworkspace'||p==='/login'||p==='')return 'home'
 if(p==='/workspaces'||p==='/sdr'||p==='/sdr/workspaces')return 'selector'
 if(['/domainengine','/prospectingpreview','/history','/clients','/campaigns','/suppression','/qbo','/analytics'].includes(p))return 'domain'
 if(p==='/operations'||p==='/coeops')return 'operations'
 if(p==='/market-analytics'||p==='/marketintelligence'||p.startsWith('/marketintelligence/'))return 'market'
 if(p==='/insights/admin'||p==='/admincontrol')return 'admin'
 if(p==='/insights'||p.startsWith('/insights/')||p==='/atlclusters')return 'insights'
 if(['/championship','/performance','/client360','/teamprincipal','/coocontrol','/racecontrol'].includes(p))return 'championship'
 if(p==='/sdrtl')return 'sdrtl'
 if(p==='/sdrchat')return 'chat'
 return 'other'
}
export function currentDestination(path:string,ds:Destination[]){
 return ds.find(d=>d.href.toLowerCase()===path.toLowerCase().replace(/\/+$/,''))||ds.find(d=>isDestination(path,d))
}
