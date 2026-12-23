import {currentLynxOrgRole,currentLynxInsightsSession,currentLynxPreviewOwner,type OtpEnv} from '../lynx-otp/gateway.ts'
import {managementScope,type Line,type ManagementRole} from '../../features/prototype/story-sdr-management-model.ts'
import type {TeamMember,WorkspaceClient as ClientWorkspace} from '../../features/prototype/call-insights-model.ts'
import {actorSql,directorySql} from './call-allocation-api.ts'
import {datedDirectorySql,datedHierarchySql,datedRolesSql,datedLinesSql,periodBinds} from './dated-membership-sql.ts'
import {datedMembership,toDatedRoles,toDatedLines} from '../../features/prototype/dated-membership.ts'
import {ctToday} from './prototype.ts'
import {CONNECTED_SQL} from '../../features/prototype/sagi-disposition-outcomes.ts'
import {LENGTH_BAND_SQL,readSlots,slotToCallRow,unpackMinutes,type PackedMinutes,type SlotRow} from '../../features/prototype/sagi-call-slots.ts'
import {buildCallInsights,busiestMinuteWindows,withBusiestMinutes,teamAverage,teamCallerNames,chicagoDayWindow,dayRange,shiftDay,validDay,CALL_INSIGHTS_SCHEMA,type CallInsights,type Employee,type WorkspaceClient} from '../../features/prototype/call-insights-model.ts'

export const CALL_INSIGHTS_PATH='/api/lynx-call-insights'
export const SLOT_ROW_LIMIT=60000
/** Longest selectable range, in US Central days. */
export const MAX_RANGE_DAYS=31
type Row=Record<string,unknown>
const reply=(body:unknown,status=200,extra:Record<string,string>={})=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra}})
const fail=(error:string,status=400)=>reply({ok:false,error},status)
const validId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0
/** `last_seen_at_utc` uses SQLite's `YYYY-MM-DD HH:MM:SS`, which browsers read as local time. */
export const utcStamp=(v:unknown)=>typeof v!=='string'||!v?null:/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)?v.replace(' ','T')+'Z':v

const windowSql="call_date_local IN (SELECT value FROM json_each(?)) AND started_at_utc>=? AND started_at_utc<?"
const workspaceFilterSql="(? IS NULL OR workspace_label IN (SELECT value FROM json_each(?)))"
// Explicit columns only. Prospect contact fields, notes and recordings are never selected.
const slotCols="disposition,"+LENGTH_BAND_SQL+" band,COUNT(*) calls,SUM(coalesce(duration_seconds,0)) seconds,SUM(CASE WHEN call_status='completed' THEN 1 ELSE 0 END) completed,SUM(CASE WHEN call_status IS NULL THEN 1 ELSE 0 END) no_status "
/** Every figure except per-minute counts, in one scan; see sagi-call-slots.ts. */
export const slotSql="SELECT sdr_name,workspace_label,direction,substr(started_at_utc,1,14)||CASE WHEN substr(started_at_utc,15,2)<'30' THEN '00' ELSE '30' END slot_utc,"+slotCols+
 "FROM sagi_call_logs WHERE "+windowSql+" GROUP BY 1,2,3,4,5,6 ORDER BY slot_utc LIMIT "+SLOT_ROW_LIMIT
/** Calls per minute, packed into one string per caller. */
export const minutesSql="SELECT sdr_name,group_concat(m||calls,' ') minutes FROM (SELECT sdr_name,substr(started_at_utc,3,14)||'=' m,COUNT(*) calls FROM sagi_call_logs WHERE "+windowSql+" AND "+workspaceFilterSql+" GROUP BY 1,2) GROUP BY sdr_name"
/** What happened inside each SDR's busiest minute, read through the (sdr_name, call_date_local) index. */
export const busiestMinuteSql="SELECT json_extract(w.value,'$[0]') sdr_id,workspace_label,"+slotCols+
 "FROM json_each(?) w CROSS JOIN sagi_call_logs WHERE sdr_name=json_extract(w.value,'$[1]') AND call_date_local=substr(json_extract(w.value,'$[2]'),1,10) "+
 "AND started_at_utc>=json_extract(w.value,'$[2]') AND started_at_utc<json_extract(w.value,'$[3]') AND "+workspaceFilterSql+" GROUP BY 1,2,3,4"
/** Unique prospects and attempts. The dialed number is grouped and counted inside D1;
 * it never leaves the query. Callers are the raw SAGI names already attributed to
 * the verified team; an optional workspace list limits a client view. The row with
 * no name is the team total. */
export const contactsSql="WITH prospects AS MATERIALIZED (SELECT sdr_name,contact_number prospect,COUNT(*) dials,MAX(CASE WHEN "+CONNECTED_SQL+" THEN 1 ELSE 0 END) reached "+
 "FROM sagi_call_logs WHERE "+windowSql+" AND direction='outbound' AND contact_number IS NOT NULL AND trim(contact_number)<>'' AND sdr_name IN (SELECT value FROM json_each(?)) AND "+workspaceFilterSql+" GROUP BY 1,2) "+
 "SELECT sdr_name,SUM(dials) dials,COUNT(*) contacts,SUM(reached) reached FROM prospects GROUP BY sdr_name UNION ALL "+
 "SELECT NULL,coalesce(SUM(dials),0),COUNT(DISTINCT prospect),COUNT(DISTINCT CASE WHEN reached=1 THEN prospect END) FROM prospects"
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
/** Prospect counts and busiest-minute detail are secondary: if either lookup fails
 * the rest of the view still loads and that part says it is unavailable. */
async function optional<T>(stage:string,read:()=>Promise<T>,fallback:T):Promise<T>{
 try{return await read()}catch(e){logFailure(stage,e);return fallback}
}
type Contacts={team:ContactCounts;sdrs:Record<string,ContactCounts>}
async function readContacts(db:D1Database,windowBinds:string[],callers:Map<string,number>,filterBinds:(string|null)[]):Promise<Contacts|null>{
 const out:Contacts={team:{dials:0,contacts:0,reached:0},sdrs:{}}
 if(!callers.size)return out
 const r=await db.prepare(contactsSql).bind(...windowBinds,JSON.stringify([...callers.keys()]),...filterBinds).all<Row>()
 if(!r.success)return null
 for(const x of r.results){
  const c:ContactCounts={dials:Number(x.dials)||0,contacts:Number(x.contacts)||0,reached:Number(x.reached)||0}
  if(x.sdr_name===null){out.team=c;continue}
  const id=callers.get(String(x.sdr_name));if(id===undefined)continue
  const prev=out.sdrs[id];out.sdrs[id]=prev?{dials:prev.dials+c.dials,contacts:prev.contacts+c.contacts,reached:prev.reached+c.reached}:c
 }
 return out
}
async function readBusiestMinutes(db:D1Database,insights:CallInsights,callers:Map<string,number>,workspaces:WorkspaceClient[],filterBinds:(string|null)[]):Promise<CallInsights>{
 const windows=busiestMinuteWindows(insights,callers)
 if(!windows.length)return insights
 const r=await db.prepare(busiestMinuteSql).bind(JSON.stringify(windows),...filterBinds).all<SlotRow&{sdr_id:number}>()
 return r.success?withBusiestMinutes(insights,r.results.map(x=>({...slotToCallRow({...x,sdr_name:null,direction:'',slot_utc:''}),sdrId:Number(x.sdr_id)})),workspaces):insights
}

type Source=ReturnType<typeof readSlots>&{minuteCounts:ReturnType<typeof unpackMinutes>;truncated:boolean}
/** Aggregates for a date range are the same for every viewer (scope is applied after),
 * so switching between SDRs, clusters or clients reuses them. Keyed by the last SAGI
 * sync, so new data is never hidden; the age limit covers corrections to older days. */
const sources=new Map<string,{at:number;source:Source}>()
const SOURCE_MAX_AGE_MS=300000,SOURCE_MAX_ENTRIES=4
export function clearCallSources(){sources.clear()}
async function readSource(db:D1Database,windowBinds:string[],filterBinds:(string|null)[],syncedAt:string|null):Promise<{source:Source;cached:boolean}|null>{
 const key=JSON.stringify([windowBinds,filterBinds,syncedAt]),hit=sources.get(key)
 if(hit&&Date.now()-hit.at<SOURCE_MAX_AGE_MS)return {source:hit.source,cached:true}
 const [slots,minutes]=await db.batch([db.prepare(slotSql).bind(...windowBinds),db.prepare(minutesSql).bind(...windowBinds,...filterBinds)])
 if(!slots.success||!minutes.success)return null
 const slotRows=slots.results as unknown as SlotRow[]
 const source:Source={...readSlots(slotRows),minuteCounts:unpackMinutes(minutes.results as unknown as PackedMinutes[]),truncated:slotRows.length>=SLOT_ROW_LIMIT}
 if(syncedAt){
  sources.delete(key);sources.set(key,{at:Date.now(),source})
  while(sources.size>SOURCE_MAX_ENTRIES)sources.delete(sources.keys().next().value!)
 }
 return {source,cached:false}
}
/** Stage and reason only; never names, numbers or query values. */
function logFailure(stage:string,e:unknown){console.error(JSON.stringify({event:'LYNX_CALL_INSIGHTS_FAILURE',stage,reason:String((e as Error)?.message??e).slice(0,160)}))}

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
 const started=Date.now(),timing:string[]=[]
 let stage='scope',mark=started
 const lap=(name:string)=>{const now=Date.now();timing.push(name+';dur='+(now-mark));mark=now}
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
  const [actorResult,currentResult,peopleResult,linesResult,workspaceResult,employeeResult,freshResult]=await db.batch([
   preview?db.prepare('SELECT ? user_id').bind(Number(managerParam)):db.prepare(actorSql).bind(hash,verifiedRole,verifiedRole),
   db.prepare(directorySql),db.prepare(datedRolesSql).bind(...periodBinds(day,to)),
   db.prepare(datedLinesSql).bind(...periodBinds(day,to)),db.prepare(workspaceSql),
   db.prepare(employeeSql),db.prepare(freshnessSql).bind(shiftDay(today,-3))
  ])
  lap('scope')
  if([actorResult,currentResult,peopleResult,linesResult,workspaceResult,employeeResult,freshResult].some(r=>!r.success))return fail('Management scope unavailable',503)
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
  const fresh=(freshResult.results as Row[])[0]??{},lastSyncUtc=utcStamp(fresh.last_sync_utc)
  const windowBinds=[dates,window.fromUtc,window.toUtc],filter=selection.workspaceFilter?JSON.stringify([...selection.workspaceFilter].sort()):null,filterBinds=[filter,filter??'[]']
  stage='calls'
  const read=await readSource(db,windowBinds,filterBinds,lastSyncUtc)
  if(!read)return fail('SAGI call source unavailable. No activity was inferred.',503)
  lap(read.cached?'calls-cached':'calls')
  const {rows,dispositionRows,inbound,minuteCounts,truncated}=read.source
  const employees:Employee[]=(employeeResult.results as Row[]).map(r=>({user_id:Number(r.user_id),names:[r.display_name,r.full_name,r.sagi_caller_name].filter((n):n is string=>typeof n==='string')}))
  const source={day,to,rows,minuteCounts,dispositionRows,inbound,workspaces,employees}
  const summary=buildCallInsights({...source,level:selection.level,team:selection.team,teamAtls:selection.teamAtls,workspaceFilter:selection.workspaceFilter,truncated})
  const callers=teamCallerNames(rows,employees,selection.team,selection.workspaceFilter)
  stage='detail'
  const [contacts,insights]=await Promise.all([
   optional('contacts',()=>readContacts(db,windowBinds,callers,filterBinds),null),
   optional('busiest-minute',()=>readBusiestMinutes(db,summary,callers,workspaces,filterBinds),summary)
  ])
  lap('detail')
  // Team average for an SDR: computed here from their own cluster; only averages leave the server.
  const comparison=sdrSelf&&cluster?(()=>{const avg=teamAverage(buildCallInsights({...source,level:'ATL',team:cluster.sdrs.map(id=>({id,name:'',atlId:null,atlName:null})),teamAtls:cluster.atls}));return avg?{atlName:selfAtl===null?null:name(selfAtl),...avg}:null})():null
  return reply({contacts,ok:true,schema:CALL_INSIGHTS_SCHEMA,role:verifiedRole,preview:preview!==null,root:{id:root,name:name(root)},focus:selection.focus,comparison,options:sdrSelf?{atls:[],sdrs:[{id:root,name:name(root)??'SDR #'+root,atlId:selfAtl}],clients:[]}:focusOptions(verifiedRole as ManagementRole,scope!,name,workspaces),today,partialDay:to===today,freshness:{lastCallUtc:utcStamp(fresh.last_call_utc),lastSyncUtc},...insights},200,{'Server-Timing':[...timing,'total;dur='+(Date.now()-started)].join(', ')})
 }catch(e){logFailure(stage,e);return fail('SAGI call source unavailable. No activity was inferred.',503)}
}
