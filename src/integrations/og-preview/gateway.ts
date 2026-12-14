import {handleLynxOtp,currentLynxPreviewOwner,readLynxPreviewDirectory,type OtpEnv} from '../lynx-otp/gateway.ts'
import {previewApiPath,previewOperation,previewCookieHeader,previewSetCookie,previewAssetPath} from './policy.ts'

type Owner={id:string;name:string}
type PreviewEnv=OtpEnv&{ASSETS:Fetcher}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}
const deny=(status:number,error:string)=>Response.json({ok:false,error,preview:true},{status,headers})
function privateResponse(response:Response,cookieMode=false){
 const h=new Headers(response.headers)
 for(const [name,value] of Object.entries(headers))h.set(name,value)
 h.set('Vary','Cookie')
 if(cookieMode){
  const source=response.headers as Headers&{getSetCookie?:()=>string[];getAll?:(name:string)=>string[]}
  const cookies=source.getSetCookie?source.getSetCookie():source.getAll?source.getAll('Set-Cookie'):(source.get('Set-Cookie')?[source.get('Set-Cookie')!]:[])
  h.delete('Set-Cookie')
  for(const cookie of cookies){const scoped=previewSetCookie(cookie);if(scoped)h.append('Set-Cookie',scoped)}
 }
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers:h})
}
export async function handleOgPreview<E extends PreviewEnv>(
 request:Request,env:E,dispatch:(r:Request,e:E)=>Promise<Response>
):Promise<Response>{
 const url=new URL(request.url),path=url.pathname
 const api=path.startsWith('/preview/api/')
 const owner:Owner|null=await currentLynxPreviewOwner(request,env)
 if(!owner){
  if(api)return deny(403,'Sign in as the verified LYNX owner on the existing site first.')
  return new Response('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>LYNX OG preview</title><main style="font:16px system-ui;max-width:36rem;margin:10vh auto;padding:24px"><h1>LYNX OG — private preview</h1><p>Access requires the verified owner session on the existing LYNX site.</p><p><a href="/Login">Sign in to existing LYNX</a>, then return to <a href="/preview/">the preview</a>.</p></main>',{status:403,headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}})
 }
 if(api){
  const route=previewApiPath(path)
  if(!route)return deny(404,'Unknown preview route.')
  const operation=previewOperation(request.method,route)
  if(operation==='deny')return deny(403,'This action is disabled in the read-only OG preview.')
  const target=new URL(request.url);target.pathname=route
  const h=new Headers(request.headers)
  h.set('Cookie',previewCookieHeader(h.get('Cookie')||''))
  const inner=new Request(target.href,request)
  const forwarded=new Request(inner,{headers:h})
  const second=await currentLynxPreviewOwner(forwarded,env)
  if(operation==='read'&&second?.id!==owner.id)return deny(401,'Complete Magnetic Identity sign-in in the preview.')
  if(route==='/api/lynx-auth/directory'){
   try{return Response.json({ok:true,people:await readLynxPreviewDirectory(env,owner.id)},{headers})}catch{return deny(503,'Eligible employee directory unavailable.')}
  }
  if(route==='/api/lynx-auth/session'&&second?.id!==owner.id)return deny(401,'Preview sign-in required.')
  if(['/api/lynx-auth/activity','/api/lynx-auth/logout'].includes(route)&&second?.id!==owner.id)return deny(401,'Preview sign-in required.')
  // Defense in depth: capability views must not advertise business writes.
  const readEnv={...env,LYNX_ADMIN_FULL_WRITES_ENABLED:'false',LYNX_QBO_ADMIN_WRITES_ENABLED:'false',
   LYNX_SDRTL_ORG_WRITES_ENABLED:'false',LYNX_SDRTL_PLAN_WRITES_ENABLED:'false',LYNX_SDRTL_QBO_WRITES_ENABLED:'false',
   LYNX_CHAMPIONSHIP_OPS_WRITES_ENABLED:'false',LYNX_CHAMPIONSHIP_CHALLENGE_WRITES_ENABLED:'false',
   MI_WORKSPACE_WRITE_ENABLED:'false',MI_SHARED_WRITE_ENABLED:'false',MI_ASSESSMENT_WRITE_ENABLED:'false'}
  const result=operation==='auth'?await handleLynxOtp(forwarded,readEnv,{previewOwnerPublicId:owner.id}):await dispatch(forwarded,readEnv)
  return privateResponse(result,true)
 }
 if(request.method!=='GET'&&request.method!=='HEAD')return deny(405,'Method not allowed.')
 const asset=previewAssetPath(path)
 if(!asset)return deny(404,'Unknown preview asset.')
 if(path==='/preview'){const target=new URL(request.url);target.pathname='/preview/';return new Response(null,{status:308,headers:{...headers,Location:target.href}})}
 const target=new URL(request.url);target.pathname=asset;target.search=''
 // Both HTML documents must come from the correct build, not the root SPA fallback.
 const expected=asset==='/preview/'?'data-lynx-og-preview="true"':asset==='/preview/sagi-hourly'?'<title>SAGI':null
 const response=await env.ASSETS.fetch(new Request(target.href,{method:expected?'GET':request.method}))
 if(expected){
  if(!response.ok)return deny(503,'Preview build is unavailable.')
  const html=await response.text()
  if(!html.includes(expected))return deny(503,'Preview build is unavailable.')
  const h=new Headers(response.headers)
  h.delete('Content-Length');h.delete('Content-Encoding')
  return privateResponse(new Response(request.method==='HEAD'?null:html,{status:response.status,headers:h}))
 }
 if((response.headers.get('Content-Type')||'').includes('text/html'))return deny(404,'Unknown preview asset.')
 return privateResponse(response)
}
