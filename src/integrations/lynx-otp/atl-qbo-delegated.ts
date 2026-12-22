/** Independently authenticated ATL-only correction route. No broad QBO Admin
 * grant, archive, ownership, approval, scheduling or reporting writes. */
import {ATL_QBO_FIELDS,atlQboScopeSql,validAtlQboPatch} from './atl-qbo-scope.ts'
import {verifiedQboSchema,previewQboForAdmin} from './qbo-record-read.ts'
import {applyQboEdit,qboAdminWriteReady} from './qbo-record-write.ts'
import {issueQboIntent,readQboIntent} from './qbo-intent.ts'
type Actor={publicId:string;sessionHash:string;slackMemberId:string;createdMs:number}
type Env={LYNX_ATL_QBO_WRITES_ENABLED?:string;LYNX_PM_TEST_CHANNEL_ID?:string;LYNX_OTP_HASH_SECRET?:string;LYNX_ADMIN_BRIDGE_TOKEN?:string;CHUCK_OTP_DELIVERY?:Fetcher}
type Row=Record<string,unknown>
export const ATL_QBO_PATH='/api/lynx-auth/atl/qbo/'
export const ATL_QBO_SUFFIXES=['record','preview','edit','recording','replace-recording','sync'] as const
const json=(status:number,data:Row)=>Response.json({ok:status===200,...data},{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
const fail=(status:number,error:string)=>json(status,{error})
const object=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v)
const exactly=(x:Row,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>k in x)
const idValid=(id:unknown):id is string=>typeof id==='string'&&/^[1-9]\d{0,15}$/.test(id)&&Number.isSafeInteger(Number(id))
const fresh=(actor:Actor,now:number)=>Number.isSafeInteger(actor.createdMs)&&actor.createdMs<=now&&now-actor.createdMs<=600000
const external=(v:unknown)=>{
 if(typeof v!=='string'||v.length>2000)return null
 try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!/[<>|]/.test(v)?u.href:null}catch{return null}
}
async function bridge(env:Env,actor:Actor,id:string,action:'recording'|'replace-recording'|'sync',extra:Row={},range=''){
 if(!env.CHUCK_OTP_DELIVERY?.fetch||typeof env.LYNX_ADMIN_BRIDGE_TOKEN!=='string'||env.LYNX_ADMIN_BRIDGE_TOKEN.length<32)return fail(503,'Private CHUCK bridge unavailable')
 return env.CHUCK_OTP_DELIVERY.fetch(new Request('https://chuck-automation.internal/internal/lynx-pm/atl-qbo-'+action,{
  method:'POST',headers:{Authorization:'Bearer '+env.LYNX_ADMIN_BRIDGE_TOKEN,'Content-Type':'application/json',...(range?{Range:range}:{})},
  body:JSON.stringify({id,actor:actor.slackMemberId,publicId:actor.publicId,sessionHash:actor.sessionHash,...extra})
 }))
}
async function syncAfterCommit(env:Env,actor:Actor,id:string){
 try{const r=await bridge(env,actor,id,'sync'),b:unknown=await r.json()
  return r.ok&&object(b)&&typeof b.sync==='string'?b.sync:'PENDING'
 }catch{return 'PENDING'}
}
async function authorizedRecord(db:D1Database,id:string,actor:Actor,env:Env){
 return db.prepare('SELECT '+ATL_QBO_FIELDS.join(',')+
  ',CAST(id AS TEXT) id,account,qbo,booked_date,actual_date,approved,is_approved,canonical_status,updated_at,call_recording,call_recording_file_id,workflow_delivery_json FROM qbo_records WHERE id=? AND '+atlQboScopeSql()
 ).bind(id,actor.slackMemberId,env.LYNX_PM_TEST_CHANNEL_ID||'',env.LYNX_PM_TEST_CHANNEL_ID||'').first<Row>()
}
export async function handleAtlQbo(db:D1Database,request:Request,actor:Actor,env:Env,now:number):Promise<Response>{
 const url=new URL(request.url),action=url.pathname.slice(ATL_QBO_PATH.length),id=url.searchParams.get('id')
 if(!ATL_QBO_SUFFIXES.some(x=>x===action))return fail(404,'Not found')
 if(!idValid(id)||[...url.searchParams.keys()].some(k=>k!=='id')||url.searchParams.getAll('id').length!==1)return fail(400,'Invalid Response ID')
 const read=action==='record'||action==='recording'
 if(request.method!==(read?'GET':'POST'))return fail(405,'Method not allowed')
 if(!read&&(url.protocol!=='https:'||request.headers.get('Origin')!==url.origin||['same-site','cross-site'].includes(request.headers.get('Sec-Fetch-Site')||'')))return fail(403,'Same-origin action required')
 const row=await authorizedRecord(db,id,actor,env)
 if(!row)return fail(404,'QBO is unavailable for this ATL correction')
 if(action==='recording'){
  const range=request.headers.get('Range')||''
  if(range&&!/^bytes=\d*-\d*$/.test(range))return fail(416,'Invalid audio range')
  const r=await bridge(env,actor,id,'recording',{},range)
  if(r.status===416){const headers=new Headers({'Cache-Control':'private, no-store'});const cr=r.headers.get('Content-Range');if(cr)headers.set('Content-Range',cr);return new Response(null,{status:416,headers})}
  if(r.status!==200&&r.status!==206)return fail(r.status===404?404:503,'Private recording unavailable')
  const type=(r.headers.get('Content-Type')||'').split(';')[0].toLowerCase()
  if(!/^audio\/[a-z0-9.+-]+$/.test(type)&&!['video/mp4','video/webm','application/ogg'].includes(type))return fail(415,'Recording type is not supported')
  const headers=new Headers({'Content-Type':type,'Content-Disposition':'inline','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'})
  for(const key of ['Content-Length','Content-Range','Accept-Ranges']){const value=r.headers.get(key);if(value)headers.set(key,value)}
  return new Response(r.body,{status:r.status,headers})
 }
 const ready=env.LYNX_ATL_QBO_WRITES_ENABLED==='true'&&fresh(actor,now)&&await qboAdminWriteReady(db)
 let delivery:Row={}
 try{const v:unknown=JSON.parse(String(row.workflow_delivery_json||'{}'));if(object(v))delivery=v}catch{}
 if(action==='record'){
  const fields=Object.fromEntries(ATL_QBO_FIELDS.map(k=>[k,row[k]??null]))
  const archive=delivery.R2_RECORDING,marker=delivery.ATL_CONTENT_SYNC
  const hasAudio=typeof row.call_recording_file_id==='string'&&/^F[A-Z0-9]{6,127}$/.test(row.call_recording_file_id)||
   typeof row.call_recording==='string'&&/^F[A-Z0-9]{6,127}$/.test(row.call_recording)||object(archive)&&archive.status==='SENT'
  const history=await db.prepare("SELECT recorded_at,actor_member_id,reason,action FROM qbo_admin_action_audit WHERE record_id=? AND action='edit' ORDER BY recorded_at DESC LIMIT 20").bind(id).all<Row>()
  return json(200,{history:history.results||[],record:{...fields,id,account:row.account,qbo:row.qbo,booked_date:row.booked_date,actual_date:row.actual_date,approved:row.approved,is_approved:row.is_approved,canonical_status:row.canonical_status,updated_at:row.updated_at},fields:ATL_QBO_FIELDS,
   canEdit:ready,canReplaceRecording:ready&&row.qbo==='Meeting',audioAvailable:!!hasAudio,recordingLink:external(row.call_recording),
   slackSync:object(marker)&&typeof marker.status==='string'?marker.status:null,
   reason:!fresh(actor,now)?'Sign in again with Slack OTP to edit.':!ready?'ATL correction writes are not available.':''})
 }
 if(!ready)return fail(403,'ATL correction writes require a fresh Slack OTP and verified source guards')
 if(!(await verifiedQboSchema(db)).ok)return fail(503,'QBO source schema verification failed')
 if(!(request.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return fail(415,'JSON expected')
 if(Number(request.headers.get('Content-Length')||0)>16000)return fail(413,'Request too large')
 let x:Row
 try{const raw=await request.text();if(raw.length>16000)return fail(413,'Request too large');const v:unknown=JSON.parse(raw);if(!object(v))throw Error();x=v}catch{return fail(400,'Invalid request')}
 if(action==='sync'){
  if(Object.keys(x).length)return fail(400,'Unexpected sync fields')
  return json(200,{slackSync:await syncAfterCommit(env,actor,id)})
 }
 if(action==='replace-recording'){
  if(row.qbo!=='Meeting'||!exactly(x,['expectedUpdatedAt','replacement','reason','requestId','confirmation'])||x.confirmation!=='REPLACE_RECORDING'||
   typeof x.expectedUpdatedAt!=='string'||x.expectedUpdatedAt.length>75||typeof x.replacement!=='string'||x.replacement.length<1||x.replacement.length>2000||
   typeof x.reason!=='string'||x.reason.trim()!==x.reason||x.reason.length<12||x.reason.length>500||typeof x.requestId!=='string'||!/^[0-9a-f]{32}$/.test(x.requestId))return fail(400,'Invalid recording replacement')
  const r=await bridge(env,actor,id,'replace-recording',x)
  let b:unknown;try{b=await r.json()}catch{return fail(503,'Recording service unavailable; verify current record before retrying')}
  if(!r.ok||!object(b)||b.applied!==true)return fail(r.status>=400?r.status:503,object(b)&&typeof b.error==='string'?b.error:'Recording replacement not confirmed')
  return json(200,{applied:true,slackSync:await syncAfterCommit(env,actor,id)})
 }
 const keys=['id','expectedUpdatedAt','patch','reason']
 if(action==='preview'&&!exactly(x,keys)||action==='edit'&&!exactly(x,[...keys,'ticket','confirmation']))return fail(400,'Unexpected correction fields')
 if(x.id!==id||typeof x.expectedUpdatedAt!=='string'||!validAtlQboPatch(x.patch))return fail(403,'Only submitted content fields may be changed')
 // An already-approved prospect identity change must use the existing
 // reschedule/identity workflow to keep the actual calendar participants safe.
 if((row.is_approved===1||row.approved==='Yes')&&object(x.patch)&&('prospect_name' in x.patch||'prospect_email' in x.patch))
  return fail(409,'Approved prospect identity changes require the existing meeting identity correction workflow')
 const payload=Object.fromEntries(keys.map(k=>[k,x[k]])),context={publicId:actor.publicId,sessionHash:actor.sessionHash}
 const secret=env.LYNX_OTP_HASH_SECRET||''
 if(action==='preview'){
  const result=await previewQboForAdmin(db,payload)
  if(result.status!==200)return json(result.status,result.body)
  const ticket=await issueQboIntent(secret,context,'edit',id,x.expectedUpdatedAt,payload,now)
  return json(200,{...result.body,ticket})
 }
 const ticket=await readQboIntent(secret,context,x.ticket,'edit',payload,now)
 if(!ticket||ticket.id!==id||ticket.version!==x.expectedUpdatedAt||x.confirmation!=='APPLY')return fail(403,'Signed correction preview expired or changed')
 const result=await applyQboEdit(db,{...payload,confirmation:'APPLY',requestId:ticket.requestId},{publicId:actor.publicId,slackMemberId:actor.slackMemberId,otpCreatedMs:actor.createdMs},now,{testChannel:env.LYNX_PM_TEST_CHANNEL_ID||''})
 if(result.status!==200)return json(result.status,result.body)
 return json(200,{...result.body,slackSync:await syncAfterCommit(env,actor,id)})
}
