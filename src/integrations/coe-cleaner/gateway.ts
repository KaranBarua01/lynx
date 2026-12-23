import {currentLynxInsightsSession,currentLynxOrgRole,currentLynxCampaignSuperAdmin,type OtpEnv} from '../lynx-otp/gateway.ts'

/** LYNX Cleaner: a thin, same-origin proxy to CHUCK's existing Cleaner.
 * CHUCK re-checks the live COE session, client assignment and job owner on
 * every call; the internal token and session hash never reach the browser. */
export const COE_CLEANER_PREFIX='/api/coe-cleaner/'
export const COE_CLEANER_MAX_UPLOAD_BYTES=2*10*1024*1024+65536
export const COE_SHEET_MAX_BYTES=6*1024*1024
export const COE_CONTACT_LIST_MAX_BYTES=8*1024*1024
const JOB=/^lynx-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const CONTACTS_JOB=/^contacts-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Cookie'}
const reply=(v:unknown,status=200)=>Response.json(v,{status,headers})
const ROUTES:Record<string,'GET'|'POST'>={options:'GET',start:'POST',status:'GET',file:'GET',save:'POST','contacts/availability':'GET','contacts/start':'POST','contacts/status':'GET','contacts/confirm':'POST','contacts/cancel':'POST',
 'sheets/list':'GET','sheets/get':'GET','sheets/create':'POST','sheets/save':'POST','sheets/archive':'POST','sheets/restore':'POST',
 'contact-lists/list':'GET','contact-lists/get':'GET','contact-lists/create':'POST','contact-lists/save':'POST','contact-lists/archive':'POST','contact-lists/restore':'POST','contact-lists/eligibility':'POST','contact-lists/submit':'POST','contact-lists/lookup-master':'POST','contact-lists/revision':'GET','contact-lists/restore-revision':'POST',
 'data/access':'GET','data/upload':'POST','data/bridge/preview':'POST','data/bridge/apply':'POST','data/outreach/preview':'POST','data/outreach/apply':'POST','data/reuse/prepare':'POST','data/reuse/apply':'POST','data/file':'GET','data/job':'GET'}

function sameOrigin(r:Request){
 const u=new URL(r.url)
 return u.protocol==='https:'&&r.headers.get('Origin')===u.origin&&!/^(cross-site|same-site|none)$/.test(r.headers.get('Sec-Fetch-Site')||'')
}

export function coeCleanerUpstreamPath(action:string,params:URLSearchParams):string|null{
 if(!Object.hasOwn(ROUTES,action))return null
 if(action==='contacts/availability'||action==='contacts/start'||action==='contacts/confirm'||action==='contacts/cancel')return [...params.keys()].length?null:'/v1/coe/lynx-contacts/'+action.slice(9)
 if(action==='contacts/status'){const job=params.get('job')||'';return CONTACTS_JOB.test(job)&&[...params.keys()].length===1?'/v1/coe/lynx-contacts/status?'+new URLSearchParams({job}):null}
 if(action.startsWith('contact-lists/')){
  const sub=action.slice(14),keys=[...params.keys()]
  if(sub==='revision'){const id=params.get('id')||'',v=params.get('version')||'';return /^[1-9][0-9]{0,11}$/.test(id)&&/^[1-9][0-9]{0,8}$/.test(v)&&keys.length===2&&params.getAll('id').length===1&&params.getAll('version').length===1?'/v1/coe/lynx-contact-lists/revision?'+new URLSearchParams({id,version:v}):null}
  if(sub==='get'){const id=params.get('id')||'';return /^[1-9][0-9]{0,11}$/.test(id)&&keys.length===1&&params.getAll('id').length===1?'/v1/coe/lynx-contact-lists/get?'+new URLSearchParams({id}):null}
  if(sub==='list'){
   const out=new URLSearchParams()
   for(const k of keys){
    if(params.getAll(k).length!==1)return null
    const v=params.get(k)||''
    if(k==='archived'&&v==='1')out.set(k,v)
    else if((k==='clientId'||k==='companyListId')&&/^[1-9][0-9]{0,11}$/.test(v))out.set(k,v)
    else if(k==='campaignId'&&/^[0-9]{1,12}-[0-9]{2}-[0-9]{2}-[0-9]{4}(-[0-9]{2})?$/.test(v))out.set(k,v)
    else return null
   }
   return '/v1/coe/lynx-contact-lists/list'+(keys.length?'?'+out:'')
  }
  return keys.length?null:'/v1/coe/lynx-contact-lists/'+sub
 }
 if(action.startsWith('sheets/')){
  const sub=action.slice(7),keys=[...params.keys()]
  if(sub==='list'){if(!keys.length)return '/v1/coe/lynx-sheets/list';return keys.length===1&&params.getAll('archived').length===1&&params.get('archived')==='1'?'/v1/coe/lynx-sheets/list?archived=1':null}
  if(sub==='get'){const id=params.get('id')||'';return /^[1-9][0-9]{0,11}$/.test(id)&&keys.length===1&&params.getAll('id').length===1?'/v1/coe/lynx-sheets/get?'+new URLSearchParams({id}):null}
  return keys.length?null:'/v1/coe/lynx-sheets/'+sub
 }
 if(action.startsWith('data/')){
  const sub=action.slice(5)
  if(sub==='file'){const k=params.get('key')||'';return /^cleaner\/lynx-files\/[0-9a-f-]{36}\/reuse\/[A-Za-z0-9._() -]{1,200}$/.test(k)&&[...params.keys()].length===1?'/v1/coe/lynx-data/file?'+new URLSearchParams({key:k}):null}
  if(sub==='job'){const id=params.get('id')||'';return /^#COE_Data_Upsert_\d{4}-\d{2}-\d{2}_(bridge|outreach|reuse)_lynx_[0-9a-f]{8}$/.test(id)&&[...params.keys()].length===1?'/v1/coe/lynx-data/job?'+new URLSearchParams({id}):null}
  return [...params.keys()].length?null:'/v1/coe/lynx-data/'+sub
 }
 if(action==='options'||action==='start')return [...params.keys()].length?null:'/v1/coe/lynx-cleaner/'+action
 const job=params.get('job')||''
 if(!JOB.test(job)||params.getAll('job').length!==1)return null
 if(action==='file'){
  const kind=params.get('kind')
  if((kind!=='xlsx'&&kind!=='csv')||params.getAll('kind').length!==1||[...params.keys()].length!==2)return null
  return '/v1/coe/lynx-cleaner/file?'+new URLSearchParams({job,kind})
 }
 if([...params.keys()].length!==1)return null
 return '/v1/coe/lynx-cleaner/'+action+'?'+new URLSearchParams({job})
}

export async function handleCoeCleaner(r:Request,env:OtpEnv):Promise<Response>{
 const u=new URL(r.url),action=u.pathname.slice(COE_CLEANER_PREFIX.length)
 if(!Object.hasOwn(ROUTES,action))return reply({ok:false,error:'Not found'},404)
 if(r.method!==ROUTES[action])return reply({ok:false,error:'Method not allowed'},405)
 if(ROUTES[action]==='POST'&&!sameOrigin(r))return reply({ok:false,error:'Forbidden'},403)
 const upstream=coeCleanerUpstreamPath(action,u.searchParams)
 if(!upstream)return reply({ok:false,error:'Invalid request'},400)
 const sessionHash=await currentLynxInsightsSession(r,env)
 if(!sessionHash)return reply({ok:false,error:'Sign in to LYNX with Slack OTP'},401)
 // Cleaner, saved sheets, contact lists and Find contacts: COE team or a verified Super Admin. COE data actions: COE team only.
 // CHUCK re-checks the same rules (and the client) on every call.
 const coe=['coe','coe_atl','coe_tl'].includes(await currentLynxOrgRole(r,env)??'')
 if(!coe&&(action.startsWith('data/')||!await currentLynxCampaignSuperAdmin(r,env)))return reply({ok:false,error:'Verified COE team member or Super Admin required'},403)
 if(!env.CHUCK_DATA_ENGINE?.fetch||!env.CHUCK_INSIGHTS_INTERNAL_TOKEN||env.CHUCK_INSIGHTS_INTERNAL_TOKEN.length<32)return reply({ok:false,error:'Cleaner unavailable'},503)
 const forward:Record<string,string>={'x-chuck-insights-token':env.CHUCK_INSIGHTS_INTERNAL_TOKEN,'x-lynx-session-hash':sessionHash}
 let body:ArrayBuffer|string|undefined
 if(action.startsWith('data/')&&ROUTES[action]==='POST'&&action!=='data/upload'){
  if(!(r.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return reply({ok:false,error:'JSON required'},415)
  body=await r.text()
  if(body.length>8000)return reply({ok:false,error:'Request too large'},413)
  forward['Content-Type']='application/json'
 }
 if(action.startsWith('contact-lists/')&&ROUTES[action]==='POST'){
  if(!(r.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return reply({ok:false,error:'JSON required'},415)
  if(Number(r.headers.get('Content-Length')||0)>COE_CONTACT_LIST_MAX_BYTES)return reply({ok:false,error:'The contact list is too large to save'},413)
  body=await r.text()
  if(body.length>COE_CONTACT_LIST_MAX_BYTES)return reply({ok:false,error:'The contact list is too large to save'},413)
  forward['Content-Type']='application/json'
 }
 if(action.startsWith('sheets/')&&ROUTES[action]==='POST'){
  if(!(r.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return reply({ok:false,error:'JSON required'},415)
  if(Number(r.headers.get('Content-Length')||0)>COE_SHEET_MAX_BYTES)return reply({ok:false,error:'The sheet is too large to save'},413)
  body=await r.text()
  if(body.length>COE_SHEET_MAX_BYTES)return reply({ok:false,error:'The sheet is too large to save'},413)
  forward['Content-Type']='application/json'
 }
 if(action==='contacts/start'||action==='contacts/confirm'||action==='contacts/cancel'){
  if(!(r.headers.get('Content-Type')||'').toLowerCase().startsWith('application/json'))return reply({ok:false,error:'JSON required'},415)
  body=await r.text()
  if(body.length>60000)return reply({ok:false,error:'At most 200 companies per run'},413)
  forward['Content-Type']='application/json'
 }
 if(action==='start'||action==='data/upload'){
  const type=r.headers.get('Content-Type')||''
  if(!type.toLowerCase().startsWith('multipart/form-data'))return reply({ok:false,error:'Multipart upload required'},415)
  if(Number(r.headers.get('Content-Length')||0)>COE_CLEANER_MAX_UPLOAD_BYTES)return reply({ok:false,error:'Each file must be 10 MB or smaller'},413)
  body=await r.arrayBuffer()
  if(body.byteLength>COE_CLEANER_MAX_UPLOAD_BYTES)return reply({ok:false,error:'Each file must be 10 MB or smaller'},413)
  forward['Content-Type']=type
 }
 try{
  const res=await env.CHUCK_DATA_ENGINE.fetch(new Request('https://chuck-data-engine.internal'+upstream,{method:ROUTES[action],headers:forward,body}))
  if((action==='file'||action==='data/file')&&res.ok){
   const out=new Headers(headers)
   for(const h of ['Content-Type','Content-Disposition'])if(res.headers.get(h))out.set(h,res.headers.get(h)!)
   return new Response(res.body,{status:200,headers:out})
  }
  let data:unknown
  try{data=await res.json()}catch{return reply({ok:false,error:'Cleaner unavailable'},503)}
  if(!data||typeof data!=='object'||Array.isArray(data))return reply({ok:false,error:'Cleaner unavailable'},503)
  return reply(data,res.status>=500?503:res.status)
 }catch{return reply({ok:false,error:'Cleaner unavailable'},503)}
}
