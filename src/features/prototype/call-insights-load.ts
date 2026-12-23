/** Loads SAGI call insights: a time limit per attempt, a short retry for temporary
 * failures, and a small in-memory copy of views opened in the last minutes. */
import {CALL_INSIGHTS_SCHEMA} from './call-insights-model.ts'

export const ATTEMPT_TIMEOUT_MS=25000
export const RETRY_WAITS_MS=[700,2000]
/** A range that includes today changes with each sync; closed days rarely do. */
export const FRESH_TODAY_MS=60000,FRESH_CLOSED_MS=300000
const MAX_VIEWS=16
export class CallInsightsError extends Error{
 needsReload:boolean
 constructor(message:string,needsReload=false){super(message);this.needsReload=needsReload}
}
type Body=Record<string,unknown>
type Options={signal:AbortSignal;fetcher?:typeof fetch;wait?:(ms:number,signal:AbortSignal)=>Promise<void>;timeoutMs?:number;path?:string;schema?:number;label?:string}
const pause=(ms:number,signal:AbortSignal)=>new Promise<void>(done=>{const t=setTimeout(finish,ms);function finish(){clearTimeout(t);signal.removeEventListener('abort',finish);done()}signal.addEventListener('abort',finish)})

async function attempt(url:string,{signal,fetcher=fetch,timeoutMs=ATTEMPT_TIMEOUT_MS,label}:Options):Promise<{body:Body}|{error:string;retry:boolean}>{
 const c=new AbortController(),stop=()=>c.abort();let timedOut=false
 signal.addEventListener('abort',stop);const timer=setTimeout(()=>{timedOut=true;c.abort()},timeoutMs)
 try{
  const r=await fetcher(url,{credentials:'same-origin',cache:'no-store',signal:c.signal}),body=await r.json().catch(()=>null) as Body|null
  if(r.ok&&body?.ok===true)return {body}
  // A database hiccup during the login check also answers 401, so it is worth one more try.
  return {error:typeof body?.error==='string'?body.error:(label??'SAGI call source')+' unavailable',retry:r.status>=500||r.status===401||r.ok}
 }catch{
  return {error:timedOut?(label??'SAGI calls')+' took too long to load.':'Could not reach LYNX. Check your connection.',retry:true}
 }finally{clearTimeout(timer);signal.removeEventListener('abort',stop)}
}
/** Also serves other LYNX views through `path`, `schema` and `label`. */
export async function fetchCallInsights(query:string,options:Options):Promise<Body>{
 const {signal,wait=pause,path='/api/lynx-call-insights',schema=CALL_INSIGHTS_SCHEMA,label}=options
 for(let i=0;;i++){
  const r=await attempt(path+'?'+query,options)
  if('body' in r){
   if(r.body.schema!==schema)throw new CallInsightsError('LYNX was updated. Reload the page to see '+(label??'SAGI calls')+'.',true)
   return r.body
  }
  if(signal.aborted||!r.retry||i>=RETRY_WAITS_MS.length)throw new CallInsightsError(r.error)
  await wait(RETRY_WAITS_MS[i],signal)
  if(signal.aborted)throw new CallInsightsError(r.error)
 }
}

/** Keyed by the signed-in employee and the full query, so nobody sees another login's view. */
const views=new Map<string,{at:number;body:unknown}>()
export function recallView<T>(key:string,maxAgeMs:number,now=Date.now()):T|null{
 const v=views.get(key);return v&&now-v.at<maxAgeMs?v.body as T:null
}
export function rememberView(key:string,body:unknown,now=Date.now()){
 views.delete(key);views.set(key,{at:now,body})
 while(views.size>MAX_VIEWS)views.delete(views.keys().next().value!)
}
export const forgetViews=()=>views.clear()
