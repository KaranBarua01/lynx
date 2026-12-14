/** Exact server-side preview routing and method policy. No broad API forwarding. */
export const PREVIEW_ROOT='/preview'
export const PREVIEW_COOKIE='__Secure-lynx-og-preview'
export const OWNER_COOKIE='__Host-lynx-otp'
export const PREVIEW_STABLE_COOKIE='__Secure-lynx-og-preview-session'
export const OWNER_STABLE_COOKIE='__Host-lynx-otp-session'
export function isPreviewPath(path:string){
 return path===PREVIEW_ROOT||path.startsWith(PREVIEW_ROOT+'/')
}
export function previewApiPath(path:string):string|null{
 if(!path.startsWith('/preview/api/')||path.includes('%')||path.includes('\\')||path.includes('//'))return null
 const result=path.slice(PREVIEW_ROOT.length)
 return /^\/api\/[a-z0-9][a-z0-9/_-]*$/.test(result)?result:null
}
const authGet=new Set(['/api/lynx-auth/status','/api/lynx-auth/directory','/api/lynx-auth/session'])
const authPost=new Set(['/api/lynx-auth/start','/api/lynx-auth/verify','/api/lynx-auth/activity','/api/lynx-auth/logout'])
const reads=new Set([
 '/api/health','/api/domain-intel/fields','/api/domain-intel/lists',
 '/api/operations/sheets','/api/operations/accounts','/api/operations/summary',
 '/api/chuck-leaderboard','/api/sagi/aggregates','/api/chuck-insights/session','/api/admin-control/session',
 ...['championship/context','championship/dashboard','championship/performance','championship/client360','championship/operations','championship/race-control',
 'admin/roster','admin/control/snapshot','admin/control/audit','admin/full/capabilities',
 'admin/qbo/search','admin/qbo/record','admin/qbo/capabilities','admin/qbo/options','admin/qbo/archived',
 'sdrtl/access','sdrtl/overview','sdrtl/preferences','sdrtl/qbo','sdrtl/record','sdrtl/history',
 'sdrtl/org/options','sdrtl/org/capabilities','sdrtl/qbo/search','sdrtl/qbo/record','sdrtl/qbo/capabilities','sdrtl/qbo/options','sdrtl/qbo/archived'].map(s=>'/api/lynx-auth/'+s)
])
// Explicitly reviewed POST-based reads. Do not add preview/apply/refresh/submit actions.
const postReads=new Set([
 '/api/chuck-insights/snapshot','/api/chuck-insights/record',
 '/api/admin-control/snapshot','/api/admin-control/audit',
 ...['cases','case','case-events','overview','workspace-job-status','meetings','meeting','evidence-page','intelligence-page','connected','assessments','assessment'].map(s=>'/api/mi-private/'+s),
 ...['sources','source','source-history','cases','case','case-events'].map(s=>'/api/mi-shared/'+s),
 ...['cases','case','rulebook','evidence-options','evidence','contexts','capabilities','capability','assessment-job','assessment-read','assessment-history'].map(s=>'/api/mi-assessment/'+s)
])
export type PreviewOperation='auth'|'read'|'deny'
export function previewOperation(method:string,path:string):PreviewOperation{
 if(method==='GET'&&authGet.has(path)||method==='POST'&&authPost.has(path))return 'auth'
 if(method==='GET'&&(reads.has(path)||/^\/api\/domain-intel\/lists\/[a-f0-9-]{36}$/.test(path))||method==='POST'&&postReads.has(path))return 'read'
 return 'deny'
}
export function previewCookieHeader(raw:string):string{
 const values=raw.split(';').map(x=>x.trim()).filter(Boolean)
 const pairs=[[PREVIEW_COOKIE,OWNER_COOKIE],[PREVIEW_STABLE_COOKIE,OWNER_STABLE_COOKIE]]
 const names=new Set(pairs.flat())
 const others=values.filter(x=>!names.has(x.split('=')[0]))
 for(const [previewName,ownerName] of pairs){
  const candidates=values.filter(x=>x.startsWith(previewName+'='))
  // Preserve invalid/duplicate stable-cookie presence so it cannot silently
  // fall back to a different legacy session inside the preview.
  if(candidates.length===1&&/^[A-Za-z0-9_-]{43}$/.test(candidates[0].slice(previewName.length+1)))
   others.push(ownerName+'='+candidates[0].slice(previewName.length+1))
  else if(previewName===PREVIEW_STABLE_COOKIE&&candidates.length>0)others.push(ownerName+'=invalid')
 }
 return others.join('; ')
}
export function previewSetCookie(value:string):string|null{
 const name=value.startsWith(OWNER_STABLE_COOKIE+'=')?OWNER_STABLE_COOKIE:value.startsWith(OWNER_COOKIE+'=')?OWNER_COOKIE:null
 if(!name||!value.includes('; Path=/;'))return null
 return value.replace(name+'=',(name===OWNER_STABLE_COOKIE?PREVIEW_STABLE_COOKIE:PREVIEW_COOKIE)+'=').replace('; Path=/;','; Path=/preview;').replace('SameSite=Lax','SameSite=Strict')
}
export function previewApiUrl(raw:string,origin:string):string|null{
 const url=new URL(raw,origin)
 if(url.origin!==origin||!url.pathname.startsWith('/api/'))return null
 url.pathname=PREVIEW_ROOT+url.pathname
 return url.href
}
export function previewAssetPath(path:string){
 // Only static files actually under the preview prefix may be served;
 // application routes use its own index rather than the production SPA fallback.
 if(!isPreviewPath(path)||path.includes('%')||path.includes('\\')||path.includes('//'))return null
 if(path==='/preview'||path==='/preview/'||path==='/preview/index.html')return '/preview/'
 if(path==='/preview/sagi-hourly'||path==='/preview/sagi-hourly.html')return '/preview/sagi-hourly'
 if(path.startsWith('/preview/assets/')||/^\/preview\/[^/]+\.[a-zA-Z0-9]+$/.test(path))return path
 return '/preview/'
}
