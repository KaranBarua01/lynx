/** Daily Manufacturing Signals: read-only API over the private archive in chuck-external-intelligence.
 * That Worker checks each file against its checksum. This one decides who may read, on every request. */
import {currentLynxReader,type OtpEnv} from '../lynx-otp/gateway.ts'

export const MARKET_SIGNALS_PATH='/api/lynx-market-signals'
type ReadOptions={includeTest:boolean}
export type MarketSignalsEnv=OtpEnv&{
 LYNX_MARKET_SIGNALS_ENABLED?:string
 LYNX_MARKET_SIGNALS_AUDIENCE?:string
 MARKET_SIGNALS?:{listEditions(options:ReadOptions):Promise<unknown>;getEdition(id:number,options:ReadOptions):Promise<unknown>}
}
type Row=Record<string,unknown>
type Reader=NonNullable<Awaited<ReturnType<typeof currentLynxReader>>>
const TEST_RUN='manual_test',RUN_TYPES=[TEST_RUN,'manual','scheduled']
const FIELDS=['id','edition_date','revision','run_type','coverage','lead_headline','article_count','total_signals','tier_a','tier_b','tier_c','hiring','published_at','updated_at']
const ROLES=['sdr','atl','tl','coe','coe_atl','coe_tl','apm','pm','management']
const FAILURES:Record<string,number>={invalid_id:400,not_found:404,unavailable:503,integrity_failed:502}

const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
const refuse=(reason:string,status:number)=>reply({ok:false,reason},status)
const failure=(reason:unknown)=>typeof reason==='string'&&Object.hasOwn(FAILURES,reason)?refuse(reason,FAILURES[reason]):refuse('unavailable',503)
const record=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x)

/** Unknown words in the setting are ignored, so a typo can only narrow the audience. */
export function inAudience(setting:string|undefined,who:Pick<Reader,'role'|'superAdmin'|'owner'>):boolean{
 return (setting??'').split(',').map(s=>s.trim().toLowerCase()).some(s=>s==='owner'?who.owner:s==='super_admins'?who.superAdmin:ROLES.includes(s)&&who.role===s)
}
/** Only the agreed fields leave the Worker. A run type we don't know, or a test we didn't ask for, is dropped. */
function visibleRow(row:unknown,includeTest:boolean):Row|null{
 if(!record(row)||!RUN_TYPES.includes(row.run_type as string)||row.run_type===TEST_RUN&&!includeTest)return null
 return Object.fromEntries(FIELDS.map(f=>[f,row[f]??null]))
}

export async function handleMarketSignals(request:Request,env:MarketSignalsEnv):Promise<Response>{
 const url=new URL(request.url),access=url.pathname===MARKET_SIGNALS_PATH+'/access',params=url.searchParams
 if(!access&&url.pathname!==MARKET_SIGNALS_PATH)return refuse('not_found',404)
 if(request.headers.get('Sec-Fetch-Site')==='cross-site')return refuse('not_allowed',403)
 if(request.method!=='GET')return refuse('method_not_allowed',405)
 if(env.LYNX_MARKET_SIGNALS_ENABLED!=='true')return access?reply({ok:true,allowed:false}):refuse('disabled',404)
 let stage='session'
 try{
  const who=await currentLynxReader(request,env)
  if(!who)return refuse('signed_out',401)
  const allowed=inAudience(env.LYNX_MARKET_SIGNALS_AUDIENCE,who)
  if(access)return reply({ok:true,allowed})
  if(!allowed)return refuse('not_allowed',403)
  // Nothing else is accepted: no way to ask for tests, or to read as someone else.
  if([...params.keys()].some(k=>k!=='id')||params.getAll('id').length>1)return refuse('invalid_request',400)
  const raw=params.get('id')
  if(raw!==null&&!/^[2-9]\d{7}$/.test(raw))return failure('invalid_id')
  const limiter=env.LYNX_ALLOCATION_RATE_LIMITER??env.LYNX_OTP_RATE_LIMITER
  if(!env.MARKET_SIGNALS||!limiter)return failure('unavailable')
  if(!(await limiter.limit({key:'lynx-market-signals:'+who.hash.slice(0,24)})).success)return refuse('rate_limited',429)
  const options={includeTest:who.owner}
  if(raw===null){
   stage='list'
   const result=await env.MARKET_SIGNALS.listEditions(options)
   if(!record(result)||result.ok!==true||!Array.isArray(result.editions))return failure(record(result)?result.reason:null)
   return reply({ok:true,editions:result.editions.flatMap(r=>visibleRow(r,options.includeTest)??[])})
  }
  stage='edition'
  const id=Number(raw),result=await env.MARKET_SIGNALS.getEdition(id,options)
  if(!record(result)||result.ok!==true)return failure(record(result)?result.reason:null)
  const meta=visibleRow(result.meta,options.includeTest)
  if(!meta)return failure('not_found')
  if(meta.id!==id||!record(result.edition)||result.edition.id!==id||result.edition.run_type!==meta.run_type)return failure('integrity_failed')
  return reply({ok:true,meta,edition:result.edition})
 }catch(e){
  console.error(JSON.stringify({event:'LYNX_MARKET_SIGNALS_FAILURE',stage,reason:String((e as Error)?.message??e).slice(0,160)}))
  return failure('unavailable')
 }
}
