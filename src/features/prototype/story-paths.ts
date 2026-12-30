/** Story is an additive namespace. No route alias is an authorization grant. */
import type {Destination,Identity} from '../lynx-og/navigation.ts'
/** Two shared destinations; Account Intelligence is a verified PM destination. */
export const STORY_PRIMARY=[{title:'Today’s Story',href:'/story/'},{title:'My Workspace',href:'/story/workspace'}] as const
export const STORY_ACCOUNT={title:'Clients',href:'/story/clients'} as const
export const STORY_CLIENT_MANAGEMENT={title:'Client Management',href:'/story/clients?workspace=management'} as const
export function canUseClientManagement(identity:Identity|undefined):boolean{return !!identity&&!identity.readOnly&&['pm','atl','tl'].includes(identity.role)}
export function canUseStoryCampaigns(identity:Identity|undefined):boolean{return !!identity&&!identity.readOnly&&(identity.superAdmin===true||['coe','coe_atl','coe_tl','atl','tl','apm','pm','sdr'].includes(identity.role))}
export const STORY_COE={title:'COE Workspace',href:'/story/work/coe'} as const
/** Employee workspace navigation follows the real role, not the admin grant. */
export function isCoeWorkspaceRole(identity:Identity|undefined):boolean{return !!identity&&!identity.readOnly&&['coe','coe_atl','coe_tl'].includes(identity.role)}
export function canUseCoeWorkspace(identity:Identity|undefined):boolean{return !!identity&&!identity.readOnly&&(identity.superAdmin===true||isCoeWorkspaceRole(identity))}
export const STORY_COE_INTELLIGENCE='/story/work/coe-intelligence'
export function isCoeWorkspacePath(path:string):boolean{return ['/story/work/coe','/story/work/coe-delivery',STORY_COE_INTELLIGENCE].includes(path.toLowerCase().replace(/\/+$/,''))}
export const PM_WORKSPACE_REGISTERS=[{id:'meetings',title:'Meeting Register'},{id:'campaigns',title:'Campaign Register'}] as const
export type PmWorkspaceRegister=typeof PM_WORKSPACE_REGISTERS[number]['id']
export function pmWorkspaceRegister(search:string,allowCampaigns:boolean):PmWorkspaceRegister{
 return allowCampaigns&&new URLSearchParams(search).get('register')==='campaigns'?'campaigns':'meetings'
}
export function pmWorkspaceHref(register:PmWorkspaceRegister,search=''){
 const q=new URLSearchParams(search);q.set('register',register)
 return '/story/workspace?'+q.toString()
}
export function storyPrimary(identity:Identity|undefined){return identity?.role==='pm'?[...STORY_PRIMARY,STORY_ACCOUNT]:[...STORY_PRIMARY]}
/** Native Story only. G2 keeps its existing destinations. */
export function storyDockPrimary(identity:Identity|undefined){return identity&&['pm','sdr','atl','tl'].includes(identity.role)?[...STORY_PRIMARY,STORY_ACCOUNT,...(identity.role==='tl'&&canUseClientManagement(identity)?[STORY_CLIENT_MANAGEMENT]:[])]:[...STORY_PRIMARY]}
export const STORY_MARKET_INTELLIGENCE={title:'Market Intelligence',href:'/story/market-intelligence'} as const
/** Adds the tab after Clients, or last when the role has no Clients tab. The server decides who has it. */
export function withMarketIntelligence<T extends {title:string;href:string}>(items:readonly T[],allowed:boolean):(T|typeof STORY_MARKET_INTELLIGENCE)[]{
 if(!allowed)return [...items]
 const at=items.findIndex(i=>i.href===STORY_ACCOUNT.href)+1||items.length
 return [...items.slice(0,at),STORY_MARKET_INTELLIGENCE,...items.slice(at)]
}
export function workspaceRegisterLinks(identity:Identity|undefined,search=''){
 const pm=identity?.role==='pm'&&canUseStoryCampaigns(identity),coe=isCoeWorkspaceRole(identity);
 if(!pm&&!coe)return [];
 const links:{id:string;title:string;href:string}[]=pm?PM_WORKSPACE_REGISTERS.map(r=>({...r,href:pmWorkspaceHref(r.id,search)})):[{id:'overview',title:'Workspace Overview',href:'/story/workspace'}];
 if(coe)links.push({id:'coe',title:'Delivery & Accounts',href:'/story/work/coe-delivery'},{id:'coe-intelligence',title:'COE Intelligence',href:STORY_COE_INTELLIGENCE},{id:'domain-engine',title:'Domain Engine',href:'/DomainEngine'});
 return links;
}
export const STORY_CHAPTERS=[
 {title:'Today',href:'/story/',description:'What deserves my attention?'},
 {title:'Work',href:'/story/work',description:'What do I need to move forward?'},
 {title:'Clients',href:'/story/clients',description:'Who am I creating value for?'},
 {title:'Performance',href:'/story/performance',description:'How is the work progressing?'},
 {title:'Intelligence',href:'/story/intelligence',description:'What should we understand next?'}
] as const
export type Chapter=typeof STORY_CHAPTERS[number]['title']
export type Space={title:string;href:string;chapter:Chapter;description:string;legacy?:boolean}
const ROOT='/prototype'
const canonical=(p:string)=>p.toLowerCase().replace(/\/+$/,'')||'/'
export function isStoryPath(path:string){const p=canonical(path);return p==='/story'||p.startsWith('/story/')}
export function isStoryRolePath(path:string){const p=canonical(path);return p==='/story/roles'||p.startsWith('/story/roles/')}
const chapterPath=(p:string)=>p.replace(/^\/story\/roles(?=\/|$)/,'/story')

const aliases:Record<string,string>={
 '/story':ROOT,'/story/today':ROOT+'/Today','/story/work':ROOT+'/Work','/story/clients':ROOT+'/Clients',
 '/story/performance':ROOT+'/Performance','/story/intelligence':ROOT+'/Intelligence',
 '/story/work/client-management':ROOT+'/PM/ClientManagement','/story/work/meetings':ROOT+'/PM/ClientManagement/Meetings',
 '/story/work/campaigns':ROOT+'/Campaigns','/story/work/operations':ROOT+'/COEOps',
 '/story/clients/portfolio':ROOT+'/Client360','/story/spaces':ROOT+'/Explore'
}
export function prototypePathForStory(path:string){
 if(!isStoryPath(path))return path
 const p=chapterPath(canonical(path)),client=/^\/story\/clients\/([1-9]\d*)(\/evidence)?$/.exec(p)
 return aliases[p]||(client?(client[2]?ROOT+'/Client360/':ROOT+'/Clients/')+client[1]:path)
}
export function toStoryHref(href:string){
 const match=/^([^?#]+)(.*)$/.exec(href);if(!match)return href
 const [,path,suffix]=match,p=canonical(path)
 const inverse:Record<string,string>={'/prototype':'/story/','/prototype/today':'/story/','/prototype/work':'/story/work','/prototype/clients':'/story/clients','/prototype/performance':'/story/performance','/prototype/intelligence':'/story/intelligence','/prototype/pm/clientmanagement':'/story/work/client-management','/prototype/pm/clientmanagement/meetings':'/story/work/meetings','/prototype/campaigns':'/story/work/campaigns','/prototype/coeops':'/story/work/operations','/prototype/client360':'/story/clients/portfolio','/prototype/explore':'/story/spaces'}
 if(inverse[p])return inverse[p]+suffix
 const client=/^\/prototype\/(clients|client360)\/([1-9]\d*)$/.exec(p)
 if(client)return '/story/clients/'+client[2]+(client[1]==='client360'?'/evidence':'')+suffix
 if(/^\/prototype\/(?:sdr(?:\/atl|\/tl)?|coe(?:\/atl|\/tl)?|pm|apm)$/.test(p)){
  const q=new URLSearchParams(suffix.startsWith('?')?suffix.slice(1):'');q.delete('person');q.delete('role')
  return '/story/workspace'+(q.size?'?'+q:'')
 }
 return href
}
export function toRoleStoryHref(href:string){
 const [path,...rest]=href.split('?'),q=new URLSearchParams(rest.join('?'))
 if(isStoryPath(path))return href
 const roles:Record<string,string>={'/prototype/sdr':'SDR','/prototype/sdr/atl':'ATL','/prototype/sdr/tl':'TL','/prototype/coe':'COE','/prototype/coe/atl':'COE_ATL','/prototype/coe/tl':'COE_TL','/prototype/pm':'PM','/prototype/apm':'APM'}
 const code=roles[canonical(path)]
 if(code){q.set('role',code);return '/story/roles/workspace?'+q.toString()}
 const normal=toStoryHref(href),base=normal.split('?')[0]
 if(/^\/story\/(?:today|work|clients|performance|intelligence)?\/?$/.test(base)||/^\/story\/clients\/[1-9]\d*$/.test(base))return normal.replace(/^\/story\//,'/story/roles/')
 return normal
}
export function storyChapter(path:string):Chapter{
 const p=chapterPath(canonical(path))
 if(p==='/story/targets'||p==='/story/account-intelligence'||p.startsWith('/story/client/'))return 'Clients'
 if(p.startsWith('/story/work'))return 'Work'
 if(p.startsWith('/story/clients'))return 'Clients'
 if(p.startsWith('/story/performance'))return 'Performance'
 if(p.startsWith('/story/intelligence')||p===STORY_MARKET_INTELLIGENCE.href)return 'Intelligence'
 return 'Today'
}
export const STORY_SPACES:Space[]=[
 {title:'Explore all roles',href:'/story/roles',chapter:'Today',description:'Live read-only views across all eight employee roles and the business overview.'},
 {title:'My workspace',href:'/story/workspace',chapter:'Work',description:'Detailed role-specific work and evidence.'},
 {title:'Client QBO targets',href:'/story/targets',chapter:'Clients',description:'Monthly client targets, qualifying achievement-date production, remaining gap and authorized editing.'},
 {title:'Client management',href:'/story/work/client-management',chapter:'Work',description:'Client ownership, open tasks and operational priorities.'},
 {title:'Meeting register',href:'/story/work/meetings',chapter:'Work',description:'Scheduled meeting evidence; live actions remain in LYNX.'},
 {title:'Campaign Register',href:'/story/work/campaigns',chapter:'Work',description:'Create and manage campaign briefs, email sequences, calling playbooks and execution tasks.'},
 {title:'COE Workspace',href:'/story/work/coe',chapter:'Work',description:'Research briefs, workbook mapping, prospect-list submission, feedback and campaign results.'},
 {title:'Operations Hub',href:'/story/work/operations',chapter:'Work',description:'Workbook, delivery and verification evidence.'},
 {title:'Client 360 portfolio',href:'/story/clients/portfolio',chapter:'Clients',description:'Client-level performance and detailed client evidence.'}
]
// Only link to legacy tools already offered to the verified identity, or to an
// existing OTP route whose role rule is explicitly known. Server checks still apply.
const liveTools:Record<string,{title:string;chapter:Chapter;description:string}>={
 '/AdminControl':{title:'Administration',chapter:'Work',description:'Existing authorized employee and system administration.'},
 '/PM':{title:'PM meeting workspace',chapter:'Work',description:'Assignment, invitation, outcomes and rescheduling.'},
 '/SDRTL':{title:'SDR TL management',chapter:'Work',description:'Existing organization, client plans and QBO management.'},
 '/COEOps':{title:'Live Operations Hub',chapter:'Work',description:'Existing delivery and verification workflows.'},
 '/Campaigns':{title:'Live campaign management',chapter:'Work',description:'Create campaigns and update execution tasks.'},
 '/DomainEngine':{title:'Domain Engine',chapter:'Work',description:'Existing prospecting and domain tools.'},
 '/SDRChat':{title:'SDR Chat',chapter:'Work',description:'Existing conversational workflow.'},
 '/Insights':{title:'QBO leaderboard',chapter:'Performance',description:'Existing QBO reporting and rankings.'},
 '/Insights/management':{title:'Management reporting',chapter:'Performance',description:'Permission-scoped management overview.'},
 '/Insights/sdrs':{title:'SDR directory',chapter:'Performance',description:'Individual employee performance evidence.'},
 '/Insights/clusters':{title:'ATL cluster performance',chapter:'Performance',description:'Existing historical cluster analysis.'},
 '/Insights/compare':{title:'Performance comparison',chapter:'Performance',description:'Compare periods.'},
 '/Insights/pace':{title:'Pace and forecast',chapter:'Performance',description:'Existing targets and pace analysis.'},
 '/Insights/meetings':{title:'Meeting performance evidence',chapter:'Performance',description:'Existing meeting reporting register.'},
 '/Insights/sdr/CallInsights/SAGI':{title:'Calling insights',chapter:'Performance',description:'Existing SAGI calling analytics.'},
 '/COE/Dashboard':{title:'COE intelligence dashboard',chapter:'Performance',description:'Existing research and assigned-account performance.'},
 '/Insights/clients':{title:'Client insights',chapter:'Clients',description:'Existing permission-scoped client contribution evidence.'}
}
export function storySpaces(identity:Identity|undefined,destinations:Destination[]):Space[]{
 if(!identity)return []
 const routes=new Set(destinations.map(d=>d.href))
 // The verified owner may navigate to every existing tool; each destination
 // still enforces its own server-side permissions and feature gates.
 if(identity.superAdmin===true)for(const href of Object.keys(liveTools))routes.add(href)
 if(['coe','coe_atl','coe_tl','atl','tl','apm','pm'].includes(identity.role)||identity.superAdmin===true)routes.add('/Campaigns')
 const linked=Object.entries(liveTools).filter(([href])=>routes.has(href)).map(([href,space])=>({...space,href,legacy:true}))
 return [...STORY_SPACES.filter(s=>(s.href!=='/story/workspace'||identity.role!=='management')&&(s.href!=='/story/work/campaigns'||canUseStoryCampaigns(identity))&&(s.href!=='/story/work/coe'||isCoeWorkspaceRole(identity))),...(identity.role==='pm'?[{...STORY_ACCOUNT,chapter:'Clients' as const,description:'Account delivery, performance and client health.'}]:[]),...linked]
}
export function searchStory(spaces:Space[],query:string){
 const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean)
 return spaces.filter(s=>words.every(word=>(s.title+' '+s.chapter+' '+s.description).toLowerCase().includes(word)))
}
