import {currentLynxOrgRole,currentLynxInsightsSession,currentLynxPreviewOwner,type OtpEnv} from '../lynx-otp/gateway.ts'
import {datedMembership,toDatedRoles,toDatedLines,daysBetween,recordDay,dayEndUtc,type DatedMembership} from '../../features/prototype/dated-membership.ts'
import {datedRolesSql,datedLinesSql,periodBinds} from './dated-membership-sql.ts'
import {managementScope,type Person as DirectoryPerson,type Line,type ManagementRole} from '../../features/prototype/story-sdr-management-model.ts'
import {ctToday,readAllocationPerformanceEvidence} from './prototype.ts'
import {validCount,validId,validCalls,retainedHistory,allocationAsOf,sum,type Account,type Plan,type Calls,type PerformanceFact} from '../../features/prototype/call-allocation-model.ts'

import {rollingDays,rollingLeaves,rollingOverrides,type DailyPlan,type DailyPatch,type LeaveDates,type DailyOverrides} from '../../features/prototype/call-allocation-daily-model.ts'

type Row=Record<string,unknown>
type Directory=DirectoryPerson&{memberId:string}
type Scope=NonNullable<ReturnType<typeof managementScope>>
type AllocationAccount=Account&{stored:boolean}
type Stored={id:number;atl_id:number|null;target_calls:number|null;current_allocation:string;default_sdr_capacity:number|null;sdr_capacity:string;atl_capacity:string;version:number;write_nonce?:string|null;daily_overrides?:string}
type Client={id:number;name:string;atlId:number|null}
type Context={db:D1Database;hash:string;role:ManagementRole;actor:number;manager:number;owner:boolean;scope:Scope;directory:Directory[];home:Map<number,number>;clients:Client[];records:Map<number,Stored>;config:Stored;standard:number;sdrCaps:Calls;atlCaps:Calls;accounts:AllocationAccount[];plan:Plan;unassigned:Client[];daily?:{today:string;readOnly:boolean;leaves:Map<number,string>}}
const reply=(body:unknown,status=200,extra:Record<string,string>={})=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...extra}})
const fail=(error:string,status=400)=>reply({ok:false,error},status)
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const parse=(x:string)=>JSON.parse(x) as unknown
function readCaps(x:string):Calls{
 const raw=parse(x)
 if(!object(raw)||Object.entries(raw).some(([id,n])=>!/^[1-9]\d*$/.test(id)||!validId(Number(id))||!validCount(n)))throw Error('Invalid stored capacity')
 return raw as Calls
}
function readAllocation(x:string):Calls{const a=parse(x);if(!validCalls(a))throw Error('Invalid stored allocation');return a}
export const directorySql="SELECT u.user_id,u.display_name,u.primary_role_code role,u.slack_member_id FROM user_registry u JOIN org_people p ON p.member_id=u.slack_member_id AND p.active=1 AND p.team='SDR' AND p.role=u.primary_role_code WHERE u.operational_active=1 AND u.operational_team='SDR' AND u.primary_role_code IN ('SDR','ATL','TL') ORDER BY lower(u.display_name),u.user_id"
export const hierarchySql="SELECT DISTINCT l.user_id,l.manager_user_id,l.relation_scope FROM user_reporting_lines l JOIN user_registry u ON u.user_id=l.user_id AND u.operational_active=1 JOIN user_registry m ON m.user_id=l.manager_user_id AND m.operational_active=1 WHERE l.effective_to_utc IS NULL AND l.evidence_status<>'CONFLICT_REVIEW'"
export const actorSql="SELECT u.user_id FROM lynx_otp_sessions s JOIN lynx_otp_identities i USING(public_id) JOIN user_registry u ON u.slack_member_id=i.slack_member_id JOIN org_people p ON p.member_id=i.slack_member_id WHERE s.token_hash=? AND s.revoked_ms IS NULL AND i.active=1 AND i.verified_at_utc IS NOT NULL AND p.active=1 AND p.role=? AND p.team='SDR' AND u.operational_active=1 AND u.primary_role_code=? AND u.operational_team='SDR'"
const ownerSql="SELECT u.user_id FROM lynx_otp_sessions s JOIN lynx_otp_identities i USING(public_id) JOIN user_registry u ON u.slack_member_id=i.slack_member_id JOIN org_people p ON p.member_id=i.slack_member_id JOIN lynx_admin_full_grants g ON g.public_id=i.public_id AND g.revoked_at_utc IS NULL WHERE s.token_hash=? AND s.revoked_ms IS NULL AND i.active=1 AND i.verified_at_utc IS NOT NULL AND p.active=1 AND u.operational_active=1"
const activeClient="c.operational_active=1 AND lower(trim(c.account_key))<>'test manufacturing'"
const allRows=async(db:D1Database,sql:string,...args:(string|number)[])=>{const r=await db.prepare(sql).bind(...args).all<Row>();if(!r.success)throw Error('Allocation evidence unavailable');return r.results}
/** Dedicated allocation budget; OTP/login limits are never changed.
 * Fallback is restrictive during a rollback or an older test environment. */
export async function allocationRateLimit(request:Request,env:Pick<OtpEnv,'LYNX_ALLOCATION_RATE_LIMITER'|'LYNX_OTP_RATE_LIMITER'>,hash:string):Promise<Response|null>{
 const limiter=env.LYNX_ALLOCATION_RATE_LIMITER??env.LYNX_OTP_RATE_LIMITER
 if(!limiter)return fail('Allocation rate protection unavailable',503)
 const operation=request.method==='POST'?'write':new URL(request.url).searchParams.get('view')==='performance'?'performance':'read'
 const result=await limiter.limit({key:'lynx-call-allocation:'+operation+':'+hash.slice(0,24)})
 if(result.success)return null
 console.warn('lynx-call-allocation-rate-limit',{operation})
 return reply({ok:false,error:'Allocation request limit reached. Your unsaved changes are retained. Retry after one minute.',retryAfterSeconds:60},429,{'Retry-After':'60'})
}
export async function allocationWriteNonce(actor:number,manager:number,owner:boolean,body:unknown){
 const encoded=new TextEncoder().encode(JSON.stringify([actor,manager,owner,body]))
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoded)),b=>b.toString(16).padStart(2,'0')).join('')
}
async function loadContext(request:Request,env:OtpEnv):Promise<Context|Response>{
 const [role,hash]=await Promise.all([currentLynxOrgRole(request,env),currentLynxInsightsSession(request,env)])
 if(!hash||!role)return fail('Verified LYNX login required',401)
 const params=new URL(request.url).searchParams,owner=params.get('ownerManage')==='1',managerParam=params.get('manager'),daily=params.get('view')==='daily',sdr=role==='sdr'&&daily&&request.method==='GET'
 if(owner){if(!managerParam||!validId(Number(managerParam))||!await currentLynxPreviewOwner(request,env))return fail('Verified owner live management required',403)}else if(params.has('ownerManage')||params.has('manager')||role!=='atl'&&role!=='tl'&&!sdr)return fail('Verified active SDR, ATL or TL required for this view',403)
 if(!env.injcoedb)return fail('Allocation data unavailable',503)
 const db=env.injcoedb,verifiedRole=(owner?'TL':sdr?'ATL':role.toUpperCase()) as ManagementRole
 const limited=await allocationRateLimit(request,env,hash);if(limited)return limited
 const [actorResult,peopleResult,linesResult,clientResult,recordResult]=await db.batch([
  owner?db.prepare(ownerSql).bind(hash):db.prepare(actorSql).bind(hash,sdr?'SDR':verifiedRole,sdr?'SDR':verifiedRole),
  db.prepare(daily?directorySql.replace('u.slack_member_id FROM','u.slack_member_id,u.leave_dates FROM'):directorySql),db.prepare(hierarchySql),
  db.prepare("SELECT c.client_id,coalesce(nullif(trim(c.display_name),''),c.account_key) client_name,a.atl_id FROM client_registry c LEFT JOIN client_team_assignments a USING(client_id) WHERE "+activeClient+" ORDER BY lower(c.account_key)"),
  db.prepare("SELECT id,atl_id,target_calls,current_allocation,default_sdr_capacity,sdr_capacity,atl_capacity,version,write_nonce"+(daily?",daily_overrides":"")+" FROM sdr_call_allocation")
 ])
 if([actorResult,peopleResult,linesResult,clientResult,recordResult].some(r=>!r.success))return fail('Allocation snapshot unavailable',503)
 const actorRows=actorResult.results as Row[]
 if(actorRows.length!==1||!validId(actorRows[0].user_id))return fail('Verified employee required',403)
 const actor=actorRows[0].user_id
 const directory=(peopleResult.results as Row[]).map(r=>({user_id:Number(r.user_id),display_name:String(r.display_name),role:String(r.role),memberId:String(r.slack_member_id)}))
 const hierarchy=(linesResult.results as Row[]).map(r=>({user_id:Number(r.user_id),manager_user_id:Number(r.manager_user_id),relation_scope:String(r.relation_scope)})) as Line[]
 const clients=(clientResult.results as Row[]).map(r=>({id:Number(r.client_id),name:String(r.client_name),atlId:r.atl_id===null?null:Number(r.atl_id)}))
 const records=new Map((recordResult.results as unknown as Stored[]).map(r=>[r.id,r])),config=records.get(0)
 if(!config||!validCount(config.default_sdr_capacity)||!Number.isSafeInteger(config.version))return fail('Allocation schema not initialized',503)
 const standard=config.default_sdr_capacity,sdrCaps=readCaps(config.sdr_capacity),atlCaps=readCaps(config.atl_capacity)
 const atls=directory.filter(p=>p.role==='ATL'),home=new Map<number,number>()
 for(const a of atls){const resolved=managementScope(directory,hierarchy,'ATL',a.user_id);for(const id of resolved?.sdrs??[])home.set(id,a.user_id)}
 const manager=owner?Number(managerParam):sdr?home.get(actor)??-1:actor
 const scope=managementScope(directory,hierarchy,verifiedRole,manager)
 if(!scope||sdr&&!scope.sdrs.includes(actor))return fail('Verified SDR management scope unavailable',403)
 const projection=projectAllocationPlan({scope,directory,home,clients,records,config,standard,sdrCaps,atlCaps,role:verifiedRole})
 return {db,hash,role:verifiedRole,actor,manager,owner,scope,directory,home,clients,records,config,standard,sdrCaps,atlCaps,...projection,...(daily?{daily:{today:ctToday(),readOnly:sdr,leaves:new Map((peopleResult.results as Row[]).map(r=>[Number(r.user_id),String(r.leave_dates)]))}}:{})}
}
/** Reuse the same authoritative projection for GET and a confirmed atomic save. */
function projectAllocationPlan({scope,directory,home,clients,records,config,standard,sdrCaps,atlCaps,role:verifiedRole}:Pick<Context,'scope'|'directory'|'home'|'clients'|'records'|'config'|'standard'|'sdrCaps'|'atlCaps'|'role'>){
 const atls=directory.filter(p=>p.role==='ATL'),atlIds=new Set(atls.map(p=>p.user_id))
 const allowedAtls=new Set(scope.atls),completeScope=verifiedRole==='TL'&&atls.every(a=>allowedAtls.has(a.user_id))
 const accounts:AllocationAccount[]=clients.flatMap(c=>{
  const r=records.get(c.id),cluster=r?.atl_id??c.atlId
  if(cluster===null)return []
  return [{id:c.id,name:c.name,cluster,target:r?.target_calls??null,alloc:r?readAllocation(r.current_allocation):{},version:r?.version??0,editable:allowedAtls.has(cluster),stored:!!r}]
 })
 const visible=accounts.filter(a=>allowedAtls.has(a.cluster)),visibleIds=new Set(visible.map(a=>a.id))
 const visibleSdrIds=new Set<number>(scope.sdrs)
 for(const a of visible)for(const id of Object.keys(a.alloc).map(Number))if(home.has(id))visibleSdrIds.add(id)
 const warnings:string[]=[]
 if(visible.some(a=>Object.keys(a.alloc).some(id=>!home.has(Number(id)))))warnings.push('Some allocations refer to SDRs without a current verified reporting line; their calls remain included in client totals.')
 const unassigned=completeScope?clients.filter(c=>!atlIds.has(records.get(c.id)?.atl_id??c.atlId??0)):[]
 if(unassigned.length)warnings.push(unassigned.length+' active clients have no verified allocation cluster.')
 const people=directory.filter(p=>p.role==='SDR'&&visibleSdrIds.has(p.user_id)&&home.has(p.user_id)).map(p=>{
  const id=p.user_id,h=home.get(id)!,external=accounts.filter(a=>!visibleIds.has(a.id)&&a.alloc[String(id)]>0)
  return {id,name:p.display_name,home:h,capacity:sdrCaps[String(id)]??standard,override:sdrCaps[String(id)]??null,outsideAssigned:sum(external.map(a=>a.alloc[String(id)])),external:allowedAtls.has(h)?external.map(a=>({clientId:a.id,name:a.name,calls:a.alloc[String(id)]})):[]}
 })
 const clusters=atls.filter(a=>allowedAtls.has(a.user_id)).map(a=>{
  let incoming=0,outgoing=0
  for(const account of accounts)for(const [key,n] of Object.entries(account.alloc)){const h=home.get(Number(key));if(h===undefined)continue;if(account.cluster===a.user_id&&h!==a.user_id)incoming+=n;if(account.cluster!==a.user_id&&h===a.user_id)outgoing+=n}
  return {id:a.user_id,name:a.display_name,override:atlCaps[String(a.user_id)]??null,incoming,outgoing}
 })
 const plan:Plan={ok:true,version:config.version,standard,role:verifiedRole,clusters,people,accounts:visible.map(({stored,...a})=>a),canEdit:true,canSetDefault:completeScope,warnings}
 return {accounts,plan,unassigned}
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const validVersion=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER
const keysOnly=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).every(k=>keys.includes(k))
type History={at:string;[key:string]:unknown}
const getHistory=(raw:unknown):History[]=>{const h=typeof raw==='string'?parse(raw):[];if(!Array.isArray(h)||h.some(e=>!object(e)||typeof e.at!=='string'))throw Error('Invalid allocation history');return h as History[]}
type Changed={id:number;atlId:number;target:number|null;alloc:Calls;before:Stored|undefined;version:number;history?:string}
function editCapacity(raw:unknown,old:Calls,allowed:(id:number)=>boolean){
 const next={...old}
 if(raw===undefined)return next
 if(!object(raw)||Object.keys(raw).length>500)throw Error('Invalid capacity changes')
 for(const [key,value] of Object.entries(raw)){
  if(!/^[1-9]\d*$/.test(key)||!validId(Number(key))||!allowed(Number(key))||value!==null&&!validCount(value))throw Error('Unauthorized or invalid capacity')
  if(value===null)delete next[key];else next[key]=value as number
 }
 return next
}
function managementWriteGuard(ctx:Context,guardClients:{id:number;version:number;atlId:number;mustMatch:number}[]){
 const {scope,role,manager,home,owner,hash,actor}=ctx
 const checks:{id:number;role:string;parent:number|null;relation:string|null}[]=[]
 for(const id of scope.atls)checks.push({id,role:'ATL',parent:role==='TL'?manager:null,relation:role==='TL'?'ATL_TL':null})
 for(const id of scope.sdrs)checks.push({id,role:'SDR',parent:home.get(id)??null,relation:'SDR_ATL'})
 if(owner)checks.push({id:manager,role:'TL',parent:null,relation:null})
 const guard=" AND EXISTS ("+(owner?ownerSql:actorSql)+" AND u.user_id=?)"+
  " AND NOT EXISTS (SELECT 1 FROM json_each(?) e WHERE NOT EXISTS (SELECT 1 FROM user_registry u JOIN org_people p ON p.member_id=u.slack_member_id AND p.active=1 AND p.team='SDR' AND p.role=u.primary_role_code WHERE u.user_id=json_extract(e.value,'$.id') AND u.operational_active=1 AND u.primary_role_code=json_extract(e.value,'$.role')) OR (json_extract(e.value,'$.relation') IS NOT NULL AND (SELECT CASE WHEN COUNT(DISTINCT l.manager_user_id)=1 THEN MIN(l.manager_user_id) END FROM user_reporting_lines l WHERE l.user_id=json_extract(e.value,'$.id') AND l.relation_scope=json_extract(e.value,'$.relation') AND l.effective_to_utc IS NULL AND l.evidence_status<>'CONFLICT_REVIEW') IS NOT json_extract(e.value,'$.parent')))"+
  " AND NOT EXISTS (SELECT 1 FROM json_each(?) e WHERE NOT EXISTS (SELECT 1 FROM client_registry c WHERE c.client_id=json_extract(e.value,'$.id') AND "+activeClient+") OR coalesce((SELECT version FROM sdr_call_allocation a WHERE a.id=json_extract(e.value,'$.id')),0)<>json_extract(e.value,'$.version') OR (json_extract(e.value,'$.mustMatch')=1 AND (SELECT atl_id FROM client_team_assignments WHERE client_id=json_extract(e.value,'$.id')) IS NOT json_extract(e.value,'$.atlId')))"
 return {sql:guard,args:[...(owner?[hash,actor]:[hash,role,role,actor]),JSON.stringify(checks),JSON.stringify(guardClients)]}
}
export async function savePatch(ctx:Context,request:Request){
 const {db,scope,plan,records,config,actor,manager,owner,role,home}=ctx
 if(request.headers.get('Origin')!==new URL(request.url).origin||!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))return fail('Same-origin JSON request required',403)
 const text=await request.text();if(text.length>131072)return fail('Allocation update too large',413)
 let raw:unknown;try{raw=JSON.parse(text)}catch{return fail('Invalid JSON')}
 if(!object(raw)||!keysOnly(raw,['expectedVersion','clients','sdrCapacity','atlCapacity','standard'])||!validVersion(raw.expectedVersion))return fail('Invalid allocation update')
 const digest=await allocationWriteNonce(actor,manager,owner,raw)
 if(raw.expectedVersion!==config.version){
  if(config.version===raw.expectedVersion+1&&config.write_nonce?.startsWith(digest+':'))return reply({ok:true,version:config.version,already:true,plan:{...plan,unassigned:ctx.unassigned}})
  return fail('Allocation changed. Review the latest plan before saving again.',409)
 }
 const allowed=new Set(scope.atls),changed:Changed[]=[],affected=new Set<number>(),clients=raw.clients??[]
 if(!Array.isArray(clients)||clients.length>100)return fail('Invalid client changes')
 const sdrCaps=editCapacity(raw.sdrCapacity,ctx.sdrCaps,id=>scope.sdrs.includes(id)),atlCaps=editCapacity(raw.atlCapacity,ctx.atlCaps,id=>allowed.has(id))
 if(raw.standard!==undefined&&(!plan.canSetDefault||!validCount(raw.standard)))return fail('Invalid or unauthorized default capacity',403)
 const standard=raw.standard===undefined?ctx.standard:Number(raw.standard)
 for(const x of clients){
  if(!object(x)||!keysOnly(x,['clientId','atlId','target','alloc'])||!validId(x.clientId)||affected.has(x.clientId)||!(x.target===null||validCount(x.target))||!validCalls(x.alloc))return fail('Invalid client allocation')
  const c=ctx.clients.find(c=>c.id===x.clientId),before=records.get(x.clientId),currentAtl=before?.atl_id??c?.atlId??null
  if(!c)return fail('Active client not found',404)
  const atlId=x.atlId===undefined?currentAtl:x.atlId
  if(!validId(atlId)||!allowed.has(atlId))return fail('Client cluster outside authorized scope',403)
  if(currentAtl!==atlId&&(!plan.canSetDefault||currentAtl!==null&&ctx.directory.some(p=>p.user_id===currentAtl&&p.role==='ATL')&&!allowed.has(currentAtl)))return fail('Only the verified department TL may change an allocation cluster',403)
  if(currentAtl!==null&&currentAtl!==atlId&&role!=='TL')return fail('Client cluster outside authorized scope',403)
  if(currentAtl===atlId&&!allowed.has(currentAtl))return fail('Client cluster outside authorized scope',403)
  const old=before?readAllocation(before.current_allocation):{}
  for(const key of new Set([...Object.keys(old),...Object.keys(x.alloc)])){
   const next=x.alloc[key]||0,prev=old[key]||0
   // Preserve existing shared assignments; only the responsible home ATL or department TL can increase them.
   if(next!==prev&&!scope.sdrs.includes(Number(key))&&home.has(Number(key)))return fail('Cross-cluster increases require the responsible TL',403)
   if(next>prev&&!home.has(Number(key)))return fail('SDR has no verified active reporting line',403)
  }
  affected.add(x.clientId)
  if(before&&before.atl_id===atlId&&before.target_calls===x.target&&same(old,x.alloc))continue
  changed.push({id:x.clientId,atlId,target:x.target as number|null,alloc:x.alloc,before,version:(before?.version??0)+1})
 }
 const capsChanged=standard!==ctx.standard||!same(sdrCaps,ctx.sdrCaps)||!same(atlCaps,ctx.atlCaps)
 if(!changed.length&&!capsChanged)return reply({ok:true,version:config.version,unchanged:true,plan:{...plan,unassigned:ctx.unassigned}})
 // Distinct transaction attempt token prevents a concurrent identical replay
 // from writing child rows if its configuration CAS lost. The digest prefix
 // is used only to recognize a previously confirmed logical operation.
 const now=new Date().toISOString(),version=config.version+1,nonce=digest+':'+crypto.randomUUID()
 const historyRows=await allRows(db,"SELECT id,allocation_history,capacity_history FROM sdr_call_allocation WHERE id IN (SELECT value FROM json_each(?))",JSON.stringify([0,...changed.map(c=>c.id)]))
 const histBy=new Map(historyRows.map(r=>[Number(r.id),r]))
 const capHistory=capsChanged?retainedHistory(getHistory(histBy.get(0)?.capacity_history),{at:now,actor,before:{standard:ctx.standard,sdr:ctx.sdrCaps,atl:ctx.atlCaps},after:{standard,sdr:sdrCaps,atl:atlCaps}},now):String(histBy.get(0)?.capacity_history??'[]')
 for(const c of changed)c.history=retainedHistory(getHistory(histBy.get(c.id)?.allocation_history),{at:now,actor,before:c.before?{atlId:c.before.atl_id,target:c.before.target_calls,alloc:readAllocation(c.before.current_allocation)}:null,after:{atlId:c.atlId,target:c.target,alloc:c.alloc}},now)
 // Recheck live actor, changed client versions, active clients and canonical reporting lines in the same D1 batch as the write.
 const guardClients=changed.map(c=>({id:c.id,version:c.before?.version??0,atlId:c.atlId,mustMatch:role==='ATL'&&!c.before?1:0}))
 const {sql:guard,args:guardArgs}=managementWriteGuard(ctx,guardClients)
 const update=db.prepare("UPDATE sdr_call_allocation SET default_sdr_capacity=?,sdr_capacity=?,atl_capacity=?,capacity_history=?,version=?,updated_by=?,updated_at=?,write_nonce=? WHERE id=0 AND version=?"+guard).bind(standard,JSON.stringify(sdrCaps),JSON.stringify(atlCaps),capHistory,version,actor,now,nonce,config.version,...guardArgs)
 const writes=changed.map(c=>db.prepare("INSERT INTO sdr_call_allocation(id,client_id,atl_id,target_calls,current_allocation,allocation_history,version,updated_by,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sdr_call_allocation WHERE id=0 AND version=? AND write_nonce=?) ON CONFLICT(id) DO UPDATE SET atl_id=excluded.atl_id,target_calls=excluded.target_calls,current_allocation=excluded.current_allocation,allocation_history=excluded.allocation_history,version=excluded.version,updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(c.id,c.id,c.atlId,c.target,JSON.stringify(c.alloc),c.history!,c.version,actor,now,version,nonce))
 const result=await db.batch([update,...writes])
 if(result.length!==writes.length+1||result.some(r=>!r.success))return fail('Write verification unavailable. Retry the same draft to verify the saved plan.',503)
 if(result[0].meta.changes!==1)return fail('Allocation or permissions changed. Review the latest plan before saving again.',409)
 if(result.slice(1).some(r=>r.meta.changes!==1))return fail('Write verification unavailable. Refresh to verify the saved plan.',503)
 const nextConfig:Stored={...config,default_sdr_capacity:standard,sdr_capacity:JSON.stringify(sdrCaps),atl_capacity:JSON.stringify(atlCaps),version,write_nonce:nonce}
 const nextRecords=new Map(records);nextRecords.set(0,nextConfig)
 for(const c of changed)nextRecords.set(c.id,{id:c.id,atl_id:c.atlId,target_calls:c.target,current_allocation:JSON.stringify(c.alloc),default_sdr_capacity:null,sdr_capacity:'{}',atl_capacity:'{}',version:c.version,write_nonce:null})
 const next=projectAllocationPlan({...ctx,records:nextRecords,config:nextConfig,standard,sdrCaps,atlCaps})
 return reply({ok:true,version,plan:{...next.plan,unassigned:next.unassigned}})
}
function date(v:string|null):v is string{return !!v&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v}
/** Current SDRs keep the plan-based scope; former SDRs count only on dates they were in the team. */
export function performanceScope(dated:DatedMembership,role:ManagementRole,manager:number,days:string[],currentIds:number[],own:Set<number>,clients:Set<number>,fallbackDay:string){
 const current=new Set(currentIds),periodScope=dated.scopeForDays(days,role,manager)
 const formerIds=(periodScope?.sdrs??[]).filter(id=>!current.has(id)),ids=[...currentIds,...formerIds],visible=new Set(ids)
 const allowed=(s:number,c:number|null,day:string|null)=>visible.has(s)&&(current.has(s)?own.has(s)||c!==null&&clients.has(c):!!dated.scopeOn(day??fallbackDay,role,manager)?.sdrs.includes(s))
 return {formerIds,ids,allowed}
}
async function performance(ctx:Context,env:OtpEnv,params:URLSearchParams){
 const today=ctToday(),from=params.get('from')??today.slice(0,7)+'-01',to=params.get('to')??today
 if(!date(from)||!date(to)||from>to||to>today||Date.parse(to)-Date.parse(from)>92*86400000)return fail('Choose a valid reporting range of at most 93 days')
 // Dated history: former SDRs keep the period's work under the team they were in on each
 // record's date. Current SDRs keep exactly the existing plan-based scope.
 const days=daysBetween(from,to)
 const [roleRows,lineRows,historyRows]=await Promise.all([allRows(ctx.db,datedRolesSql,...periodBinds(from,to)),allRows(ctx.db,datedLinesSql,...periodBinds(from,to)),allRows(ctx.db,'SELECT id,allocation_history FROM sdr_call_allocation WHERE id>0')])
 const dated=datedMembership(toDatedRoles(roleRows),toDatedLines(lineRows),['SDR'])
 const currentIds=ctx.plan.people.map(p=>p.id),current=new Set(currentIds),own=new Set(ctx.scope.sdrs),clients=new Set(ctx.plan.accounts.map(a=>a.id))
 const {formerIds,ids,allowed}=performanceScope(dated,ctx.role,ctx.manager,days,currentIds,own,clients,to)
 const periodPeople=dated.peopleForDays(days)
 const members=[...ctx.directory.filter(p=>current.has(p.user_id)).map(p=>p.memberId),...periodPeople.filter(p=>formerIds.includes(p.user_id)&&p.slack_member_id).map(p=>String(p.slack_member_id))]
 const evidence=await readAllocationPerformanceEvidence(ctx.db,env,ids,members,from,to)
 const facts=new Map<string,PerformanceFact>()
 const ensure=(s:number,c:number|null)=>{const key=s+':'+(c??'unknown');let f=facts.get(key);if(!f){f={sdrId:s,clientId:c,booked:0,approved:0,nda:0,rfq:0,shows:0,noShows:0,calls:null};facts.set(key,f)}return f}
 for(const q of evidence.qbos){const s=Number(q.sdr_user_id),c=validId(q.client_id)?q.client_id:null;if(!allowed(s,c,recordDay(q)))continue;const f=ensure(s,c);if(q.qbo==='Meeting'){if(typeof q.booked_date==='string'&&q.booked_date>=from&&q.booked_date<=to)f.booked++;if(q.eligible===1&&q.approval==='Approved')f.approved++}else if(q.eligible===1){if(q.qbo==='NDA')f.nda++;if(q.qbo==='RFQ')f.rfq++}}
 for(const m of evidence.meetings){const s=Number(m.sdr_user_id),c=validId(m.client_id)?m.client_id:null;if(!allowed(s,c,recordDay(m))||m.approval!=='Approved')continue;const f=ensure(s,c);if(m.outcome==='Show')f.shows++;if(m.outcome==='No Show')f.noShows++}
 let callNote='SAGI actual calls unavailable. Planned allocations are not dialing activity.'
 try{
  // Calls carry the stamped LYNX SDR and client ids (CHUCK SAGI-004); unmatched calls are never guessed.
  const calls=await allRows(ctx.db,"SELECT sdr_user_id sdr_id,client_id,call_date_local day,COUNT(*) calls FROM sagi_call_logs WHERE direction='outbound' AND call_date_local BETWEEN ? AND ? AND sdr_user_id IN (SELECT value FROM json_each(?)) AND client_id IS NOT NULL GROUP BY 1,2,3",from,to,JSON.stringify(ids))
  for(const r of calls){const s=Number(r.sdr_id),c=Number(r.client_id),n=Number(r.calls);if(validId(c)&&allowed(s,c,String(r.day))&&validCount(n)){const f=ensure(s,c);f.calls=(f.calls??0)+n}}
  callNote='SAGI: observed outbound calls with the stamped SDR and client. Coverage may be partial; unmatched or unavailable activity is not zero.'
 }catch{/* Explicit unknown, never substitute planned allocations. */}
 const former=formerIds.map(id=>({id,name:periodPeople.find(p=>p.user_id===id)?.display_name??'SDR #'+id}))
 // Past periods show the plan as it stood at the end of the period, replayed from saved history.
 let planned:{asOf:string;sdr:Record<string,number>;clients:Record<string,number>}|null=null
 if(to<today){
  const end=dayEndUtc(to),hist=new Map(historyRows.map(r=>[Number(r.id),String(r.allocation_history??'[]')])),sdr:Record<string,number>={},byClient:Record<string,number>={}
  for(const a of ctx.plan.accounts){
   let entries:{at:string}[]=[];try{const v=JSON.parse(hist.get(a.id)??'[]');if(Array.isArray(v))entries=v}catch{entries=[]}
   const state=allocationAsOf(entries,{atlId:a.cluster,target:a.target,alloc:a.alloc},end)
   for(const [k,n] of Object.entries(state?.alloc??{})){sdr[k]=(sdr[k]??0)+n;byClient[String(a.id)]=(byClient[String(a.id)]??0)+n}
  }
  planned={asOf:to,sdr,clients:byClient}
 }
 return reply({ok:true,from,to,facts:[...facts.values()],callNote,former,planned})
}
export async function handleCallAllocation(request:Request,env:OtpEnv):Promise<Response>{
 const url=new URL(request.url)
 if(url.pathname!=='/api/lynx-call-allocation')return fail('Not found',404)
 if(request.headers.get('Sec-Fetch-Site')==='cross-site')return fail('Cross-site request denied',403)
 if(request.method!=='GET'&&request.method!=='POST')return fail('Method not allowed',405)
 try{
  const ctx=await loadContext(request,env)
  if(ctx instanceof Response)return ctx
  if(url.searchParams.get('view')==='daily'){
   if([...url.searchParams.keys()].some(k=>!['view','ownerManage','manager'].includes(k)||url.searchParams.getAll(k).length!==1))return fail('Unexpected daily allocation query')
   if(!ctx.daily)return fail('Daily allocation unavailable',503)
   return request.method==='GET'?reply(projectDailyAllocation(ctx)):await saveDailyAllocation(ctx,request)
  }
  if(request.method==='POST'){
   if([...url.searchParams.keys()].some(k=>!['ownerManage','manager'].includes(k)||url.searchParams.getAll(k).length!==1))return fail('Unexpected write parameters')
   try{return await savePatch(ctx,request)}catch(e){return fail(e instanceof Error&&/Invalid|Unauthorized|30-day/.test(e.message)?e.message:'Allocation write unavailable. Refresh before retrying.',503)}
  }
  const view=url.searchParams.get('view')??'plan'
  if(view==='performance'&&[...url.searchParams.keys()].every(k=>['view','from','to','ownerManage','manager'].includes(k)&&url.searchParams.getAll(k).length===1))return await performance(ctx,env,url.searchParams)
  if(view!=='plan'||[...url.searchParams.keys()].some(k=>!['view','ownerManage','manager'].includes(k)||url.searchParams.getAll(k).length!==1))return fail('Unexpected allocation query')
  return reply({...ctx.plan,unassigned:ctx.unassigned})
 }catch{return fail('Allocation source unavailable. No plan or performance was inferred.',503)}
}


/** The single daily projection exposes only team members and their assigned
 * clients. Cross-cluster rows are visible for those members, but a manager
 * may edit only clients AND people in the manager's verified scope. */
export function projectDailyAllocation(ctx:Context):DailyPlan{
 if(!ctx.daily)throw Error('Daily allocation schema unavailable')
 const {today,readOnly,leaves}=ctx.daily,days=rollingDays(today),members=new Set(ctx.scope.sdrs),atls=new Set(ctx.scope.atls)
 const people=ctx.directory.filter(p=>members.has(p.user_id)).map(p=>{const saved=rollingLeaves(leaves.get(p.user_id)??'{}',days);return {id:p.user_id,name:p.display_name,leave:Object.fromEntries(days.map(day=>[day,saved[day]?.onLeave??false]))}})
 const clients:DailyPlan['clients']=[],rows:DailyPlan['rows']=[]
 for(const a of ctx.accounts){
  const editable=!readOnly&&atls.has(a.cluster),saved=rollingOverrides(ctx.records.get(a.id)?.daily_overrides??'{}',days)
  const clientRows=people.flatMap(p=>{const key=String(p.id),standardCalls=a.alloc[key]??0,overrides=Object.fromEntries(days.flatMap(day=>Object.hasOwn(saved[day]??{},key)?[[day,saved[day][key].calls]]:[]))
   return standardCalls>0||Object.keys(overrides).length?[{clientId:a.id,sdrId:p.id,standardCalls,overrides,editable}]:[]
  })
  if(editable||clientRows.length){clients.push({id:a.id,name:a.name,editable});rows.push(...clientRows)}
 }
 return {ok:true,version:ctx.config.version,viewerId:ctx.actor,canEdit:!readOnly,today,days,people,clients,rows}
}
export async function saveDailyAllocation(ctx:Context,request:Request){
 if(!ctx.daily||ctx.daily.readOnly)return fail('Manager required',403)
 if(request.headers.get('Origin')!==new URL(request.url).origin||!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))return fail('Same-origin JSON request required',403)
 const text=await request.text();if(text.length>131072)return fail('Daily update too large',413)
 let raw:unknown;try{raw=JSON.parse(text)}catch{return fail('Invalid JSON')}
 if(!object(raw)||!keysOnly(raw,['expectedVersion','leaves','allocations'])||!validVersion(raw.expectedVersion)||!Array.isArray(raw.leaves)||!Array.isArray(raw.allocations)||raw.leaves.length>1500||raw.allocations.length>1500)return fail('Invalid daily update')
 const {db,config,actor,manager,owner,scope,records,daily}=ctx,days=rollingDays(daily.today),digest=await allocationWriteNonce(actor,manager,owner,{view:'daily',patch:raw})
 if(raw.expectedVersion!==config.version){
  if(config.version===raw.expectedVersion+1&&config.write_nonce?.startsWith(digest+':'))return reply({ok:true,already:true,version:config.version,plan:projectDailyAllocation(ctx)})
  return fail('Allocation changed. Keep your draft and review the latest plan.',409)
 }
 const allowed=new Set(scope.sdrs),atls=new Set(scope.atls),now=new Date().toISOString()
 const leaveWrites=new Map<number,LeaveDates>(),allocationWrites=new Map<number,DailyOverrides>(),seenLeaves=new Set<string>(),seenAllocations=new Set<string>()
 const patch=raw as unknown as DailyPatch
 for(const x of patch.leaves){
  if(!object(x)||!keysOnly(x,['sdrId','date','onLeave'])||!validId(x.sdrId)||typeof x.date!=='string'||!days.includes(x.date)||typeof x.onLeave!=='boolean'||seenLeaves.has(x.sdrId+':'+x.date))return fail('Invalid or duplicate leave date')
  if(!allowed.has(x.sdrId))return fail('Employee outside management scope',403)
  seenLeaves.add(x.sdrId+':'+x.date)
  const saved=leaveWrites.get(x.sdrId)??rollingLeaves(daily.leaves.get(x.sdrId)??'{}',days)
  saved[x.date]={onLeave:x.onLeave,actorId:actor,at:now};leaveWrites.set(x.sdrId,saved)
 }
 for(const x of patch.allocations){
  if(!object(x)||!keysOnly(x,['clientId','sdrId','date','calls'])||!validId(x.clientId)||!validId(x.sdrId)||typeof x.date!=='string'||!days.includes(x.date)||x.calls!==null&&!validCount(x.calls)||seenAllocations.has(x.clientId+':'+x.sdrId+':'+x.date))return fail('Invalid or duplicate daily allocation')
  const a=ctx.accounts.find(a=>a.id===x.clientId)
  if(!a||!atls.has(a.cluster)||!allowed.has(x.sdrId))return fail('Client or employee outside management scope',403)
  seenAllocations.add(x.clientId+':'+x.sdrId+':'+x.date)
  const saved=allocationWrites.get(x.clientId)??rollingOverrides(records.get(x.clientId)?.daily_overrides??'{}',days),day=saved[x.date]??{},key=String(x.sdrId)
  if(x.calls===null)delete day[key];else day[key]={calls:x.calls,actorId:actor,at:now}
  if(Object.keys(day).length>500)return fail('Too many daily assignments')
  if(Object.keys(day).length)saved[x.date]=day;else delete saved[x.date]
  allocationWrites.set(x.clientId,saved)
 }
 if(leaveWrites.size+allocationWrites.size>80)return fail('Save at most 80 employee/client records at once')
 if(!leaveWrites.size&&!allocationWrites.size)return reply({ok:true,version:config.version,unchanged:true,plan:projectDailyAllocation(ctx)})
 const nextLeaves=new Map(daily.leaves),nextRecords=new Map(records),writes:D1PreparedStatement[]=[]
 const nonce=digest+':'+crypto.randomUUID(),version=config.version+1,sentinel="EXISTS(SELECT 1 FROM sdr_call_allocation WHERE id=0 AND version=? AND write_nonce=?)"
 for(const [id,saved] of leaveWrites){const encoded=JSON.stringify(saved);if(encoded.length>4096)return fail('Leave register storage limit')
  nextLeaves.set(id,encoded);writes.push(db.prepare("UPDATE user_registry SET leave_dates=? WHERE user_id=? AND "+sentinel).bind(encoded,id,version,nonce))
 }
 const guardClients=[...allocationWrites.keys()].map(id=>{const r=records.get(id),a=ctx.accounts.find(a=>a.id===id)!;return {id,version:r?.version??0,atlId:a.cluster,mustMatch:r?0:1}})
 for(const [id,saved] of allocationWrites){const encoded=JSON.stringify(saved);if(encoded.length>65536)return fail('Daily allocation storage limit')
  const a=ctx.accounts.find(a=>a.id===id)!,before=records.get(id),recordVersion=(before?.version??0)+1
  nextRecords.set(id,{id,atl_id:a.cluster,target_calls:before?.target_calls??null,current_allocation:before?.current_allocation??'{}',default_sdr_capacity:null,sdr_capacity:'{}',atl_capacity:'{}',version:recordVersion,daily_overrides:encoded})
  writes.push(db.prepare("INSERT INTO sdr_call_allocation(id,client_id,atl_id,version,updated_by,updated_at,daily_overrides) SELECT ?,?,?,?,?,?,? WHERE "+sentinel+" ON CONFLICT(id) DO UPDATE SET daily_overrides=excluded.daily_overrides,version=excluded.version,updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(id,id,a.cluster,recordVersion,actor,now,encoded,version,nonce))
 }
 const guard=managementWriteGuard(ctx,guardClients)
 // Exact snapshot checks also protect against independent registry maintenance.
 const leaveGuard=[...leaveWrites.keys()].map(id=>({id,raw:daily.leaves.get(id)??'{}'}))
 const overrideGuard=[...allocationWrites.keys()].map(id=>({id,raw:records.get(id)?.daily_overrides??'{}'}))
 const exact=" AND NOT EXISTS(SELECT 1 FROM json_each(?) e WHERE NOT EXISTS(SELECT 1 FROM user_registry u WHERE u.user_id=json_extract(e.value,'$.id') AND u.leave_dates=json_extract(e.value,'$.raw'))) AND NOT EXISTS(SELECT 1 FROM json_each(?) e WHERE coalesce((SELECT a.daily_overrides FROM sdr_call_allocation a WHERE a.id=json_extract(e.value,'$.id')),'{}') IS NOT json_extract(e.value,'$.raw'))"
 if(ctToday()!==daily.today)return fail('The operational day changed. Review the new three-day window.',409)
 const update=db.prepare("UPDATE sdr_call_allocation SET version=?,updated_by=?,updated_at=?,write_nonce=? WHERE id=0 AND version=?"+guard.sql+exact).bind(version,actor,now,nonce,config.version,...guard.args,JSON.stringify(leaveGuard),JSON.stringify(overrideGuard))
 const results=await db.batch([update,...writes])
 if(results.length!==writes.length+1||results.some(r=>!r.success))return fail('Daily save not verified. Retry the same draft.',503)
 if(results[0].meta.changes!==1)return fail('Allocation or permissions changed. Keep your draft.',409)
 if(results.slice(1).some(r=>r.meta.changes!==1))return fail('Daily save not verified. Retry the same draft.',503)
 const nextConfig={...config,version,write_nonce:nonce};nextRecords.set(0,nextConfig)
 return reply({ok:true,version,plan:projectDailyAllocation({...ctx,config:nextConfig,records:nextRecords,daily:{...daily,leaves:nextLeaves}})})
}
