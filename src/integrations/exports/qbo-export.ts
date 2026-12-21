/** GET /exports serves an authenticated selector or CSV attachment. All QBO reads are scoped. */
import {authorizeQboExportActor,type QboExportEnv} from './qbo-export-access.ts'
import {QBO_EXPORT_QUERY,QBO_EXPORT_FIRST_PAGE_QUERY,QBO_EXPORT_ADMIN_QUERY,QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY,QBO_EXPORT_ATL_QUERY,QBO_EXPORT_ATL_FIRST_PAGE_QUERY,QBO_EXPORT_HISTORY_QUERY,QBO_EXPORT_HISTORY_FIRST_PAGE_QUERY} from './qbo-export-query.ts'
import {datedRolesSql,datedLinesSql,periodBinds} from '../operations/dated-membership-sql.ts'
import {datedMembership,toDatedRoles,toDatedLines,recordDay,type DatedMembership} from '../../features/prototype/dated-membership.ts'
import {renderQboExportSelector} from './qbo-export-selector.ts'
import {parseQboDownloadColumns,parseQboExportDateRange,selectQboRowsByDate,normalizeQboExportRow,type RawQboExportRow} from './qbo-export-model.ts'
import {buildSelectedQboCsv,type QboExportRow} from '../../features/exports/qbo-export-columns.ts'

const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}
const fail=(message:string,status:number,extra:Record<string,string>={})=>new Response(message+'\n',{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8',...extra}})
const PAGE=250,MAX_ROWS=10000
export async function readScopedQboRows(db:D1Database,userId:number,today:string,role:'tl'|'atl'='tl'):Promise<QboExportRow[]>{
 if(!Number.isSafeInteger(userId)||userId<=0)throw Error('Invalid actor')
 return readExportRows(db,userId,today,role)
}
/** null is an internal-only admin scope marker, never parsed from the URL. */
async function readExportRows(db:D1Database,userId:number|null,today:string,role:'tl'|'atl'='tl'):Promise<QboExportRow[]>{
 const current=await readPaged(db,(last)=>userId===null
   ?last===null?db.prepare(QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY).bind(PAGE):db.prepare(QBO_EXPORT_ADMIN_QUERY).bind(last,last,PAGE)
   :role==='atl'
    ?last===null?db.prepare(QBO_EXPORT_ATL_FIRST_PAGE_QUERY).bind(userId,PAGE):db.prepare(QBO_EXPORT_ATL_QUERY).bind(userId,last,last,PAGE)
    :last===null?db.prepare(QBO_EXPORT_FIRST_PAGE_QUERY).bind(userId,PAGE):db.prepare(QBO_EXPORT_QUERY).bind(userId,last,last,PAGE))
 // Dated history: a record belongs to the team its SDR was in on the record's own date,
 // so a deactivated SDR's past QBOs stay in their TL's and ATL's exports.
 const dated=await readDated(db,today)
 const history=await readPaged(db,(last)=>last===null?db.prepare(QBO_EXPORT_HISTORY_FIRST_PAGE_QUERY).bind(PAGE):db.prepare(QBO_EXPORT_HISTORY_QUERY).bind(last,last,PAGE))
 if(role==='atl'&&userId!==null){
  // Organization-wide rows are already present; fill a former SDR's blank ATL/TL with those of the record's date.
  const matched=new Map(history.map(r=>[String(r.response_id),r.matched_sdr_id]))
  for(const raw of current)if(raw.sdr_name!=null&&raw.current_atl_name==null&&raw.current_tl_name==null){const {current_atl_name,current_tl_name}=datedNames(dated,{...raw,matched_sdr_id:matched.get(String(raw.response_id))});Object.assign(raw,{current_atl_name,current_tl_name})}
  return toRows(current,today)
 }
 const seen=new Set(current.map(r=>String(r.response_id)))
 const added:RawQboExportRow[]=[]
 // Today's team stays governed exactly by the current query; history only adds people
 // who are no longer in the actor's team (leavers, movers) and only resolved attribution.
 const now=dated.on(today),currentTeam=userId===null?null:new Set(dated.scopeOn(today,'TL',userId)?.sdrs??[])
 const inTeamToday=(sdr:number)=>currentTeam?currentTeam.has(sdr):now.byId.get(sdr)?.role==='SDR'&&datedNames(dated,{matched_sdr_id:sdr,achievement_date:today}).tl_id!==null
 for(const raw of history){
  if(seen.has(String(raw.response_id))||raw.sdr_name==null||raw.attribution_basis==='UNRESOLVED_OR_CONFLICTING')continue
  const sdr=Number(raw.matched_sdr_id),day=recordDay(raw)
  if(!Number.isSafeInteger(sdr)||sdr<=0||!day||inTeamToday(sdr))continue
  const names=datedNames(dated,raw)
  const inScope=userId===null?names.tl_id!==null:!!dated.scopeOn(day,'TL',userId)?.sdrs.includes(sdr)
  if(inScope){const {matched_sdr_id:_,...row}=raw;void _;added.push({...row,current_atl_name:names.current_atl_name,current_tl_name:names.current_tl_name,...(raw.attribution_basis==='UNRESOLVED_CURRENT_EMAIL'?{attribution_basis:'FORMER_SDR_EMAIL'}:{})})}
 }
 const order=(r:RawQboExportRow)=>String(r.response_id)
 return toRows([...current,...added].sort((a,b)=>order(a)<order(b)?-1:order(a)>order(b)?1:0),today)
}
type Pager=(last:string|number|null)=>D1PreparedStatement
async function readPaged(db:D1Database,page:Pager):Promise<RawQboExportRow[]>{
 void db
 const rows:RawQboExportRow[]=[],seen=new Set<string>()
 let last:string|number|null=null
 for(let i=0;i<=Math.ceil(MAX_ROWS/PAGE);i++){
  const result:{success?:boolean;results?:RawQboExportRow[]}=await page(last).all<RawQboExportRow>()
  const batch:RawQboExportRow[]|undefined=result.results
  if(result.success===false||!Array.isArray(batch)||batch.length>PAGE)throw Error('Invalid D1 result')
  for(const raw of batch){
   const id=String(raw.response_id)
   if(seen.has(id))throw Error('Duplicate QBO Response ID')
   seen.add(id);rows.push(raw)
   if(rows.length>MAX_ROWS)throw Error('Export exceeds supported size')
  }
  if(batch.length<PAGE)return rows
  const next:unknown=batch[batch.length-1].response_id
  if(!((typeof next==='string'&&next.trim())||(typeof next==='number'&&Number.isSafeInteger(next)&&next>0))||String(next)===String(last))throw Error('Invalid pagination')
  last=next
 }
 throw Error('Export exceeds supported size')
}
function toRows(raw:RawQboExportRow[],today:string):QboExportRow[]{
 const rows:QboExportRow[]=[],seen=new Set<string>()
 for(const r of raw){const row=normalizeQboExportRow(r,today);if(seen.has(row.response_id))throw Error('Duplicate QBO Response ID');seen.add(row.response_id);rows.push(row)}
 if(rows.length>MAX_ROWS)throw Error('Export exceeds supported size')
 return rows
}
async function readDated(db:D1Database,today:string){
 const binds=periodBinds('2025-01-01',today)
 const [roles,lines]=await Promise.all([db.prepare(datedRolesSql).bind(...binds).all<Record<string,unknown>>(),db.prepare(datedLinesSql).bind(...binds).all<Record<string,unknown>>()])
 if((roles as {success?:boolean}).success===false||(lines as {success?:boolean}).success===false)throw Error('Invalid D1 result')
 return datedMembership(toDatedRoles(roles.results||[]),toDatedLines(lines.results||[]),['SDR'])
}
/** ATL and TL of the record's own date; null when the SDR had no resolved team then. */
function datedNames(dated:DatedMembership,raw:RawQboExportRow){
 const sdr=Number(raw.matched_sdr_id),day=recordDay(raw),none={current_atl_name:null,current_tl_name:null,tl_id:null as number|null}
 if(!Number.isSafeInteger(sdr)||!day||dated.on(day).byId.get(sdr)?.role!=='SDR')return none
 const atl=dated.managerOn(sdr,'SDR_ATL','ATL',day),tl=atl===null?null:dated.managerOn(atl,'ATL_TL','TL',day)
 const name=(id:number|null)=>id===null?null:dated.on(day).byId.get(id)?.display_name??null
 return {current_atl_name:name(atl),current_tl_name:name(tl),tl_id:tl}
}
function istToday(){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
 return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value??'').join('-')
}
export async function handleQboExport(request:Request,env:QboExportEnv):Promise<Response>{
 if(env.LYNX_QBO_EXPORTS_ENABLED!=='true')return fail('QBO export is not enabled.',404)
 if(request.method!=='GET')return fail('Method not allowed.',405,{Allow:'GET'})
 const url=new URL(request.url)
 if(url.protocol!=='https:')return fail('Secure HTTPS is required.',403)
 const site=request.headers.get('Sec-Fetch-Site')
 if((site==='cross-site'||site==='same-site')&&(request.headers.get('Sec-Fetch-Mode')!=='navigate'||request.headers.get('Sec-Fetch-User')!=='?1'))
  return fail('Open the export URL directly.',403)
 const actor=await authorizeQboExportActor(request,env)
 if(!actor||!env.injcoedb)return fail('Sign in to LYNX at /Login as a verified SDR ATL, SDR Team Lead, Admin or Super Admin, then open /exports.',403)
 // ChatGPT may append this exact benign attribution parameter to the link.
 // Do not accept arbitrary tracking or any identity/scope parameters.
 if(url.searchParams.getAll('utm_source').length===1&&url.searchParams.get('utm_source')==='chatgpt.com')url.searchParams.delete('utm_source')
 if(!url.search)return renderQboExportSelector(headers)
 let columns,range
 try{
  columns=parseQboDownloadColumns(url)
  range=parseQboExportDateRange(url)
 }catch{return fail('Invalid export columns, dates or parameters. Open /exports and check the selection.',400)}
 try{
  const today=istToday()
  const scopedRows=actor.role==='admin'
   ?await readExportRows(env.injcoedb,null,today)
   :await readScopedQboRows(env.injcoedb,actor.userId,today,actor.role)
  const rows=selectQboRowsByDate(scopedRows,range)
  const finalActor=await authorizeQboExportActor(request,env)
  if(!finalActor||(actor.role==='admin'
   ?finalActor.role!=='admin'||finalActor.publicId!==actor.publicId
   :finalActor.role!==actor.role||finalActor.userId!==actor.userId))return fail('Session no longer authorized.',403)
  if(!scopedRows.length){
   console.warn('LYNX_QBO_EXPORT',{role:actor.role==='admin'?'Admin export':actor.role==='atl'?'SDR ATL':'SDR TL',status:'empty_scope',rowCount:0})
   return fail('No QBO records are available within your authorized export scope. Contact the LYNX administrator to verify reporting-line and record attribution. No empty CSV was downloaded.',409)
  }
  if(!rows.length){
   console.info('LYNX_QBO_EXPORT',{role:actor.role==='admin'?'Admin export':actor.role==='atl'?'SDR ATL':'SDR TL',status:'no_date_matches',scopedCount:scopedRows.length,rowCount:0,dateBasis:range.basis})
   return fail('No QBO records match the selected dates. Open /exports and choose a wider range or a different date basis. No empty CSV was downloaded.',422)
  }
  const csv=buildSelectedQboCsv(rows,columns)
  // Never truncate or return a partially generated attachment.
  if(new TextEncoder().encode(csv).length>15*1024*1024)return fail('Export exceeds supported size.',413)
  console.info('LYNX_QBO_EXPORT',{role:actor.role==='admin'?'Admin export':actor.role==='atl'?'SDR ATL':'SDR TL',rowCount:rows.length,columnCount:columns.length,status:'success'})
  return new Response(csv,{headers:{...headers,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="LYNX_QBO_'+today+'.csv"'}})
 }catch{
  console.warn('LYNX_QBO_EXPORT',{role:actor.role==='admin'?'Admin export':actor.role==='atl'?'SDR ATL':'SDR TL',status:'failed'})
  return fail('QBO export is temporarily unavailable. No partial file was returned.',503)
 }
}
