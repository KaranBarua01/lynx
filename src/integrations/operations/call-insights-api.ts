import {currentLynxOrgRole,currentLynxInsightsSession,currentLynxPreviewOwner,type OtpEnv} from '../lynx-otp/gateway.ts'
import {managementScope,type Line,type ManagementRole} from '../../features/prototype/story-sdr-management-model.ts'
import type {TeamMember,WorkspaceClient as ClientWorkspace} from '../../features/prototype/call-insights-model.ts'
import {actorSql,directorySql} from './call-allocation-api.ts'
import {datedDirectorySql,datedHierarchySql,datedRolesSql,datedLinesSql,periodBinds} from './dated-membership-sql.ts'
import {datedMembership,toDatedRoles,toDatedLines} from '../../features/prototype/dated-membership.ts'
import {ctToday} from './prototype.ts'
import {BLANK_DISPOSITION_SQL,CONNECTED_SQL,CONVERSATION_OVER_SECONDS,DISPOSITION_KEY_SQL,NOT_CONNECTED_SQL,WRONG_NUMBER_SQL} from '../../features/prototype/sagi-disposition-outcomes.ts'
import {buildCallInsights,busiestWindows,withBusiestDispositions,teamAverage,teamCallerNames,chicagoDayWindow,dayRange,shiftDay,validDay,type BusiestDispositionRow,type CallInsights,type DispositionRow,type Employee,type InboundRow,type MinuteRow,type WorkspaceClient} from '../../features/prototype/call-insights-model.ts'

export const CALL_INSIGHTS_PATH='/api/lynx-call-insights'
export const MINUTE_ROW_LIMIT=150000
/** Longest selectable range, in US Central days. */
export const MAX_RANGE_DAYS=31
type Row=Record<string,unknown>
const reply=(body:unknown,status=200,extra:Record<string,string>={})=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra}})
const fail=(error:string,status=400)=>reply({ok:false,error},status)
const validId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0
/** `last_seen_at_utc` uses SQLite's `YYYY-MM-DD HH:MM:SS`, which browsers read as local time. */
export const utcStamp=(v:unknown)=>typeof v!=='string'||!v?null:/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)?v.replace(' ','T')+'Z':v

const windowSql="call_date_local IN (SELECT value FROM json_each(?)) AND started_at_utc>=? AND started_at_utc<?"
// Explicit columns only; outcomes follow the disposition rules in sagi-disposition-outcomes.ts.
// Prospect contact fields, notes and recordings are never selected.
export const minuteSql="SELECT sdr_name,substr(started_at_utc,1,16) minute_utc,direction,workspace_label,COUNT(*) calls,"+
 "SUM(CASE WHEN "+CONNECTED_SQL+" THEN 1 ELSE 0 END) connected,"+
 "SUM(CASE WHEN "+CONNECTED_SQL+" AND duration_seconds>"+CONVERSATION_OVER_SECONDS+" THEN 1 ELSE 0 END) conversations,"+
 "SUM(CASE WHEN "+CONNECTED_SQL+" THEN coalesce(duration_seconds,0) ELSE 0 END) talk_seconds,"+
 "SUM(CASE WHEN "+CONNECTED_SQL+" AND duration_seconds IS NULL THEN 1 ELSE 0 END) talk_unknown,"+
 "SUM(CASE WHEN call_status IS NULL THEN 1 ELSE 0 END) status_unknown,"+
 "SUM(CASE WHEN "+WRONG_NUMBER_SQL+" THEN 1 ELSE 0 END) wrong_numbers,"+
 "SUM(CASE WHEN call_status='completed' THEN 1 ELSE 0 END) answered,"+
 "SUM(CASE WHEN "+BLANK_DISPOSITION_SQL+" THEN 1 ELSE 0 END) blank,"+
 "SUM(CASE WHEN "+NOT_CONNECTED_SQL+" AND NOT "+BLANK_DISPOSITION_SQL+" AND duration_seconds>"+CONVERSATION_OVER_SECONDS+" THEN 1 ELSE 0 END) long_not_connected,"+
 "SUM(CASE WHEN NOT "+CONNECTED_SQL+" AND NOT "+WRONG_NUMBER_SQL+" AND NOT "+NOT_CONNECTED_SQL+" THEN 1 ELSE 0 END) unclassified "+
 "FROM sagi_call_logs WHERE call_date_local IN (SELECT value FROM json_each(?)) AND started_at_utc>=? AND started_at_utc<? "+
 "GROUP BY sdr_name,minute_utc,direction,workspace_label ORDER BY minute_utc LIMIT "+MINUTE_ROW_LIMIT
/** Disposition breakdown with call-length bands (blanks split by the 45 s rule). */
export const dispositionSql="SELECT sdr_name,workspace_label,"+DISPOSITION_KEY_SQL+" dkey,COUNT(*) calls,"+
 "SUM(CASE WHEN coalesce(duration_seconds,0)<45 THEN 1 ELSE 0 END) b1,"+
 "SUM(CASE WHEN duration_seconds>=45 AND duration_seconds<="+CONVERSATION_OVER_SECONDS+" THEN 1 ELSE 0 END) b2,"+
 "SUM(CASE WHEN duration_seconds>"+CONVERSATION_OVER_SECONDS+" AND duration_seconds<=300 THEN 1 ELSE 0 END) b3,"+
 "SUM(CASE WHEN duration_seconds>300 THEN 1 ELSE 0 END) b4,"+
 "SUM(coalesce(duration_seconds,0)) seconds "+
 "FROM sagi_call_logs WHERE "+windowSql+" GROUP BY 1,2,3"
/** Unique prospects and attempts. The dialed number is used only inside COUNT(DISTINCT ...);
 * it is never selected, returned or logged. Callers are the raw SAGI names already
 * attributed to the verified team; an optional workspace list limits a client view. */
const contactsFrom="FROM sagi_call_logs WHERE "+windowSql+" AND direction='outbound' AND contact_number IS NOT NULL AND trim(contact_number)<>'' "+
 "AND sdr_name IN (SELECT value FROM json_each(?)) AND (? IS NULL OR workspace_label IN (SELECT value FROM json_each(?)))"
const contactsCols="COUNT(*) dials,COUNT(DISTINCT contact_number) contacts,COUNT(DISTINCT CASE WHEN "+CONNECTED_SQL+" THEN contact_number END) reached "
export const contactsBySdrSql="SELECT sdr_name,"+contactsCols+contactsFrom+" GROUP BY sdr_name"
export const contactsTotalSql="SELECT "+contactsCols+contactsFrom
/** Dispositions inside given `[id, caller name, from, to)` windows only (each SDR's
 * busiest minute and hour), read through the (sdr_name, call_date_local) index. */
export const busiestDispositionSql="SELECT json_extract(w.value,'$[0]') win,"+DISPOSITION_KEY_SQL+" dkey,COUNT(*) calls,SUM(coalesce(duration_seconds,0)) seconds "+
 "FROM json_each(?) w CROSS JOIN sagi_call_logs WHERE sdr_name=json_extract(w.value,'$[1]') "+
 "AND call_date_local IN (substr(json_extract(w.value,'$[2]'),1,10),substr(json_extract(w.value,'$[3]'),1,10)) "+
 "AND started_at_utc>=json_extract(w.value,'$[2]') AND started_at_utc<json_extract(w.value,'$[3]') "+
 "AND (? IS NULL OR workspace_label IN (SELECT value FROM json_each(?))) GROUP BY 1,2"
export const inboundSql="SELECT workspace_label,COUNT(*) calls,SUM(CASE WHEN call_status='completed' THEN 0 ELSE 1 END) missed "+
 "FROM sagi_call_logs WHERE call_date_local IN (SELECT value FROM json_each(?)) AND started_at_utc>=? AND started_at_utc<? AND direction='inbound' GROUP BY workspace_label"
export const freshnessSql="SELECT max(started_at_utc) last_call_utc,max(last_seen_at_utc) last_sync_utc FROM sagi_call_logs WHERE call_date_local>=?"
// Client per call: workspace_label -> sagi_workspace_mapping.account -> client_registry (Karan's rule; never the SAGI phone number).
export const workspaceSql="SELECT m.workspace_label,c.client_id,coalesce(nullif(trim(c.display_name),''),c.account_key) client_name,coalesce(a.atl_id,t.atl_id) atl_id "+
 "FROM sagi_workspace_mapping m JOIN client_registry c ON lower(trim(c.account_key))=lower(trim(m.account)) LEFT JOIN sdr_call_allocation a ON a.id=c.client_id LEFT JOIN client_team_assignments t ON t.client_id=c.client_id"
// Team membership as of the end of the requested US Central day (shared dated scope).
export {datedDirectorySql,datedHierarchySql}
export const employeeSql="SELECT u.user_id,u.display_name,p.name full_name,u.sagi_caller_name FROM user_registry u LEFT JOIN org_people p ON p.member_id=u.slack_member_id"

type Scope=NonNullable<ReturnType<typeof managementScope>>
export type CallFocus={type:'department'|'cluster'|'atl'|'sdr'|'client';id:number|null;name:string|null}
/** Clients mapped (by SAGI workspace) to the scope's clusters: the TL's department or the ATL's cluster. */
export function scopeClients(scope:Scope,workspaces:ClientWorkspace[]){
 const atls=new Set(scope.atls),byId=new Map<number,{id:number;name:string;workspaces:string[]}>()
 for(const w of workspaces){if(w.atl_id===null||!atls.has(w.atl_id))continue;const c=byId.get(w.client_id)??{id:w.client_id,name:w.client_name,workspaces:[]};c.workspaces.push(w.workspace_label);byId.set(w.client_id,c)}
 return [...byId.values()].sort((a,b)=>a.name.localeCompare(b.name))
}
/** Narrows a verified management scope to one selection. A TL may pick any ATL,
 * SDR or mapped client in their department; an ATL only their own SDRs and the
 * clients mapped to their cluster. Anything else is null. */
export function resolveFocus(raw:string|null,role:ManagementRole,scope:Scope,name:(id:number)=>string|null,workspaces:ClientWorkspace[]=[]):{focus:CallFocus;level:'ATL'|'TL'|'SDR'|'CLIENT';team:TeamMember[];teamAtls:number[];workspaceFilter:Set<string>|null}|null{
 const atlOf=(id:number)=>scope.sdrAtl[String(id)]??null
 const team=(ids:number[])=>ids.map(id=>({id,name:name(id)??'SDR #'+id,atlId:atlOf(id),atlName:atlOf(id)===null?null:name(atlOf(id)!)}))
 if(raw===null||raw==='')return {focus:{type:role==='TL'?'department':'cluster',id:null,name:null},level:role,team:team(scope.sdrs),teamAtls:scope.atls,workspaceFilter:null}
 const m=/^(atl|sdr|client):([1-9]\d{0,15})$/.exec(raw)
 if(!m)return null
 const id=Number(m[2])
 if(m[1]==='atl'){
  if(role!=='TL'||!scope.atls.includes(id))return null
  return {focus:{type:'atl',id,name:name(id)},level:'ATL',team:team(scope.sdrs.filter(s=>atlOf(s)===id)),teamAtls:[id],workspaceFilter:null}
 }
 if(m[1]==='client'){
  const client=scopeClients(scope,workspaces).find(c=>c.id===id)
  if(!client)return null
  return {focus:{type:'client',id,name:client.name},level:'CLIENT',team:team(scope.sdrs),teamAtls:scope.atls,workspaceFilter:new Set(client.workspaces)}
 }
 if(!scope.sdrs.includes(id))return null
 return {focus:{type:'sdr',id,name:name(id)},level:'SDR',team:team([id]),teamAtls:[],workspaceFilter:null}
}
export function focusOptions(role:ManagementRole,scope:Scope,name:(id:number)=>string|null,workspaces:ClientWorkspace[]=[]){
 const byName=(a:{name:string},b:{name:string})=>a.name.localeCompare(b.name)
 return {
  atls:role==='TL'?scope.atls.map(id=>({id,name:name(id)??'ATL #'+id,sdrs:scope.sdrs.filter(s=>scope.sdrAtl[String(s)]===id).length})).sort(byName):[],
  sdrs:scope.sdrs.map(id=>({id,name:name(id)??'SDR #'+id,atlId:scope.sdrAtl[String(id)]??null})).sort(byName),
  clients:scopeClients(scope,workspaces).map(c=>({id:c.id,name:c.name}))
 }
}

type Person={user_id:number;display_name:string;role:string}
/** The verified team for each day, unioned over the selection. Each day resolves on
 * its own reporting lines, so an SDR who changed ATL inside the range stays in it,
 * under their latest ATL. The viewer stays the root on days before they held the role. */
export function rangeScope(membership:ReturnType<typeof datedMembership>,days:string[],role:ManagementRole,root:number,currentRoot?:Person){
 const atls=new Set<number>(),sdrs=new Set<number>(),sdrAtl:Record<string,number>={},people=new Map<number,Person>()
 let any=false
 for(const day of days){
  const d=membership.on(day),dayPeople=d.people.filter(p=>['SDR','ATL','TL'].includes(p.role)).map(p=>({user_id:p.user_id,display_name:p.display_name,role:p.role}))
  if(currentRoot&&!dayPeople.some(p=>p.user_id===root))dayPeople.push(currentRoot)
  for(const p of dayPeople)people.set(p.user_id,p)
  const s=managementScope(dayPeople,d.lines as Line[],role,root)
  if(!s)continue
  any=true;s.atls.forEach(a=>atls.add(a));s.sdrs.forEach(x=>sdrs.add(x));Object.assign(sdrAtl,s.sdrAtl)
 }
 return {scope:any?{atls:[...atls],sdrs:[...sdrs],ids:[...new Set([root,...atls,...sdrs])],sdrAtl}:null,directory:[...people.values()]}
}

type ContactCounts={dials:number;contacts:number;reached:number}
/** Unique prospects and attempts for the team's attributed callers; counts only. */
async function readContacts(db:D1Database,dates:string,window:{fromUtc:string;toUtc:string},callers:Map<string,number>,workspaceFilter:Set<string>|null):Promise<{team:ContactCounts;sdrs:Record<string,ContactCounts>}|null>{
 if(!callers.size)return {team:{dials:0,contacts:0,reached:0},sdrs:{}}
 const names=JSON.stringify([...callers.keys()]),ws=workspaceFilter?JSON.stringify([...workspaceFilter]):null
 const binds=[dates,window.fromUtc,window.toUtc,names,ws,ws??'[]']
 const [bySdr,total]=await db.batch([db.prepare(contactsBySdrSql).bind(...binds),db.prepare(contactsTotalSql).bind(...binds)])
 if(!bySdr.success||!total.success)return null
 const counts=(r:Row):ContactCounts=>({dials:Number(r.dials)||0,contacts:Number(r.contacts)||0,reached:Number(r.reached)||0})
 const sdrs:Record<string,ContactCounts>={}
 for(const r of bySdr.results as Row[]){const id=callers.get(String(r.sdr_name));if(id===undefined)continue;const c=counts(r),prev=sdrs[id];sdrs[id]=prev?{dials:prev.dials+c.dials,contacts:prev.contacts+c.contacts,reached:prev.reached+c.reached}:c}
 return {team:counts((total.results as Row[])[0]??{}),sdrs}
}

/** The rest of the view stays usable without this lookup, so a failure leaves the dispositions null. */
async function readBusiestDispositions(db:D1Database,insights:CallInsights,callers:Map<string,number>,workspaceFilter:Set<string>|null):Promise<CallInsights>{
 const windows=busiestWindows(insights,callers),ws=workspaceFilter?JSON.stringify([...workspaceFilter]):null
 if(!windows.length)return insights
 try{
  const r=await db.prepare(busiestDispositionSql).bind(JSON.stringify(windows),ws,ws??'[]').all()
  return r.success?withBusiestDispositions(insights,r.results as unknown as BusiestDispositionRow[]):insights
 }catch{return insights}
}

/** An SDR's own view: the SDR alone, plus their ATL cluster on each selected day
 * for the team-average comparison. Never widens beyond that cluster. */
export function sdrSelfScope(membership:ReturnType<typeof datedMembership>,days:string[],root:number,currentRoot?:Person){
 const atls=new Set<number>(),sdrs=new Set<number>(),people=new Map<number,Person>()
 let atlId:number|null=null
 for(const day of days){
  const d=membership.on(day)
  for(const p of d.people)if(['SDR','ATL','TL'].includes(p.role))people.set(p.user_id,{user_id:p.user_id,display_name:p.display_name,role:p.role})
  const atl=membership.managerOn(root,'SDR_ATL','ATL',day)
  if(atl===null)continue
  atlId=atl;atls.add(atl)
  membership.scopeOn(day,'ATL',atl)?.sdrs.forEach(x=>sdrs.add(x))
 }
 if(currentRoot&&!people.has(root))people.set(root,currentRoot)
 return {atlId,atls:[...atls],clusterSdrs:[...sdrs],directory:[...people.values()]}
}

async function rateLimit(env:Pick<OtpEnv,'LYNX_ALLOCATION_RATE_LIMITER'|'LYNX_OTP_RATE_LIMITER'>,hash:string):Promise<Response|null>{
 const limiter=env.LYNX_ALLOCATION_RATE_LIMITER??env.LYNX_OTP_RATE_LIMITER
 if(!limiter)return fail('Call insights rate protection unavailable',503)
 if((await limiter.limit({key:'lynx-call-insights:'+hash.slice(0,24)})).success)return null
 return reply({ok:false,error:'Call insights request limit reached. Retry after one minute.',retryAfterSeconds:60},429,{'Retry-After':'60'})
}

export async function handleCallInsights(request:Request,env:OtpEnv):Promise<Response>{
 const url=new URL(request.url),params=url.searchParams
 if(url.pathname!==CALL_INSIGHTS_PATH)return fail('Not found',404)
 if(request.headers.get('Sec-Fetch-Site')==='cross-site')return fail('Cross-site request denied',403)
 if(request.method!=='GET')return fail('Method not allowed',405)
 if([...params.keys()].some(k=>!['day','from','to','preview','manager','focus'].includes(k)||params.getAll(k).length!==1)||params.has('day')&&(params.has('from')||params.has('to'))||params.has('from')!==params.has('to'))return fail('Unexpected call insights query')
 try{
  const [role,hash]=await Promise.all([currentLynxOrgRole(request,env),currentLynxInsightsSession(request,env)])
  if(!hash||!role)return fail('Verified LYNX login required',401)
  const preview=params.get('preview'),managerParam=params.get('manager')
  if(preview!==null){
   if(preview!=='ATL'&&preview!=='TL'||!managerParam||!validId(Number(managerParam))||!await currentLynxPreviewOwner(request,env))return fail('Verified owner preview required',403)
  }else if(managerParam!==null||role!=='atl'&&role!=='tl'&&role!=='sdr')return fail('Verified active SDR, ATL or TL required for this view',403)
  // An SDR sees only their own calls; selections are locked to themselves.
  const sdrSelf=preview===null&&role==='sdr'
  if(sdrSelf&&params.has('focus'))return fail('Selection is outside your verified team',403)
  if(!env.injcoedb)return fail('Call data unavailable',503)
  const db=env.injcoedb,today=ctToday(),day=params.get('from')??params.get('day')??today,to=params.get('to')??day
  if(!validDay(day)||!validDay(to)||day>to||to>today||day<shiftDay(today,-400))return fail('Choose valid US Central days up to today')
  const days=dayRange(day,to)
  if(days.length>MAX_RANGE_DAYS)return fail('Choose at most '+MAX_RANGE_DAYS+' days')
  const limited=await rateLimit(env,hash);if(limited)return limited
  const verifiedRole=(preview??role.toUpperCase()) as ManagementRole|'SDR'
  const window={fromUtc:chicagoDayWindow(day).fromUtc,toUtc:chicagoDayWindow(to).toUtc},dates=JSON.stringify(dayRange(window.fromUtc.slice(0,10),new Date(Date.parse(window.toUtc)-1).toISOString().slice(0,10)))
  const [actorResult,currentResult,peopleResult,linesResult,workspaceResult]=await db.batch([
   preview?db.prepare('SELECT ? user_id').bind(Number(managerParam)):db.prepare(actorSql).bind(hash,verifiedRole,verifiedRole),
   db.prepare(directorySql),db.prepare(datedRolesSql).bind(...periodBinds(day,to)),
   db.prepare(datedLinesSql).bind(...periodBinds(day,to)),db.prepare(workspaceSql)
  ])
  if([actorResult,currentResult,peopleResult,linesResult,workspaceResult].some(r=>!r.success))return fail('Management scope unavailable',503)
  const actorRows=actorResult.results as Row[]
  if(actorRows.length!==1||!validId(actorRows[0].user_id))return fail('Verified employee required',403)
  const root=actorRows[0].user_id
  const person=(r:Row)=>({user_id:Number(r.user_id),display_name:String(r.display_name),role:String(r.role)})
  const membership=datedMembership(toDatedRoles(peopleResult.results as Row[]),toDatedLines(linesResult.results as Row[]),['SDR'])
  // The viewer is verified as of today; keep them as the root even on days before they held the role.
  const currentRoot=(currentResult.results as Row[]).map(person).find(p=>p.user_id===root)
  const workspaces=(workspaceResult.results as Row[]).map(r=>({workspace_label:String(r.workspace_label),client_id:Number(r.client_id),client_name:String(r.client_name),atl_id:r.atl_id===null?null:Number(r.atl_id)})) as WorkspaceClient[]
  let directory:Person[],scope:Scope|null=null,cluster:{atls:number[];sdrs:number[]}|null=null
  if(sdrSelf){const self=sdrSelfScope(membership,days,root,currentRoot);directory=self.directory;cluster=self.clusterSdrs.length?{atls:self.atls,sdrs:self.clusterSdrs}:null}
  else{const r=rangeScope(membership,days,verifiedRole as ManagementRole,root,currentRoot);directory=r.directory;scope=r.scope;if(!scope)return fail('Verified SDR management scope unavailable',403)}
  const name=(id:number)=>directory.find(p=>p.user_id===id)?.display_name??null
  const selfAtl=sdrSelf?sdrSelfScope(membership,[to],root,currentRoot).atlId:null
  const selection=sdrSelf?{focus:{type:'sdr' as const,id:root,name:name(root)},level:'SDR' as const,team:[{id:root,name:name(root)??'SDR #'+root,atlId:selfAtl,atlName:selfAtl===null?null:name(selfAtl)}],teamAtls:[],workspaceFilter:null}:resolveFocus(params.get('focus'),verifiedRole as ManagementRole,scope!,name,workspaces)
  if(!selection)return fail('Selection is outside your verified team',403)
  const [minuteResult,inboundResult,employeeResult,freshResult,dispositionResult]=await db.batch([
   db.prepare(minuteSql).bind(dates,window.fromUtc,window.toUtc),
   db.prepare(inboundSql).bind(dates,window.fromUtc,window.toUtc),
   db.prepare(employeeSql),
   db.prepare(freshnessSql).bind(shiftDay(today,-3)),
   db.prepare(dispositionSql).bind(dates,window.fromUtc,window.toUtc)
  ])
  if([minuteResult,inboundResult,employeeResult,freshResult,dispositionResult].some(r=>!r.success))return fail('SAGI call source unavailable. No activity was inferred.',503)
  const rows=minuteResult.results as unknown as MinuteRow[]
  const employees:Employee[]=(employeeResult.results as Row[]).map(r=>({user_id:Number(r.user_id),names:[r.display_name,r.full_name,r.sagi_caller_name].filter((n):n is string=>typeof n==='string')}))
  const dispositionRows=dispositionResult.results as unknown as DispositionRow[]
  const summary=buildCallInsights({day,to,level:selection.level,rows,dispositionRows,inbound:inboundResult.results as unknown as InboundRow[],workspaces,employees,team:selection.team,teamAtls:selection.teamAtls,workspaceFilter:selection.workspaceFilter,truncated:rows.length>=MINUTE_ROW_LIMIT})
  const callers=teamCallerNames(rows,employees,selection.team,selection.workspaceFilter),[contacts,insights]=await Promise.all([readContacts(db,dates,window,callers,selection.workspaceFilter),readBusiestDispositions(db,summary,callers,selection.workspaceFilter)])
  // Team average for an SDR: computed here from their own cluster; only averages leave the server.
  const comparison=sdrSelf&&cluster?(()=>{const avg=teamAverage(buildCallInsights({day,to,level:'ATL',rows,dispositionRows,inbound:inboundResult.results as unknown as InboundRow[],workspaces,employees,team:cluster.sdrs.map(id=>({id,name:'',atlId:null,atlName:null})),teamAtls:cluster.atls}));return avg?{atlName:selfAtl===null?null:name(selfAtl),...avg}:null})():null
  const fresh=(freshResult.results as Row[])[0]??{}
  return reply({contacts,ok:true,role:verifiedRole,preview:preview!==null,root:{id:root,name:name(root)},focus:selection.focus,comparison,options:sdrSelf?{atls:[],sdrs:[{id:root,name:name(root)??'SDR #'+root,atlId:selfAtl}],clients:[]}:focusOptions(verifiedRole as ManagementRole,scope!,name,workspaces),today,partialDay:to===today,freshness:{lastCallUtc:utcStamp(fresh.last_call_utc),lastSyncUtc:utcStamp(fresh.last_sync_utc)},...insights})
 }catch{return fail('SAGI call source unavailable. No activity was inferred.',503)}
}
