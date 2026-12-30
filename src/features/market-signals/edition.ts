/** Daily Manufacturing Signals: eligibility, integrity checks and lookups.
 * Everything in an edition is data. Nothing here fetches, stores or renders it. */

export type EditionMeta={
 id:number;edition_date:string;revision:number;run_type:string;coverage:string
 article_count:number;total_signals:number
}
/** Both lists are explicit so an unknown run type stays hidden instead of joining the feed. */
export type FeedPolicy={normalRunTypes:readonly string[];testRunTypes:readonly string[]}
export type Evidence={source_id:string;publisher:string;url:string;published_on:string|null;fact:string}
export type Signal={
 candidate_key:string;change_hint:string;change_note:string;category:string;external_reference:string|null
 subject:{company_name:string};location:{country:string|null;region:string|null;place:string|null}
 industry:string|null;product:string|null;event_on:string|null
 deadline:{date:string|null;basis:string;source_id:string|null}
 evidence:Evidence[];unknowns:string[]
 assessment:{tier:string|null;possible_needs:string[];reason?:string|null}
}
export type Article={
 id:string;section:string;headline:string;deck:string;signal_keys:string[]
 paragraphs:{text:string;source_ids:string[]}[];what_to_watch:string
}
export type Edition={
 id:number;date:string;revision:number;run_type:string;coverage:string;collection_note:string
 lookback_hours?:number|null;prepared_on?:string|null
 articles:Article[];signals:Signal[]
}
export type Checked={ok:true;edition:Edition}|{ok:false;problems:string[]}

const TIMEZONE='Asia/Kolkata'
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const text=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0
const textOrNull=(x:unknown)=>x===null||text(x)
const texts=(x:unknown):x is string[]=>Array.isArray(x)&&x.every(text)
const optional=(x:unknown,check:(x:unknown)=>boolean)=>x===undefined||x===null||check(x)
const count=(x:unknown):x is number=>Number.isSafeInteger(x)&&(x as number)>=0

export function isDay(value:unknown):value is string{
 return typeof value==='string'&&/^2\d{3}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&
  new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value
}
export const dayToId=(day:string)=>Number(day.replaceAll('-',''))
/** Accepts only the eight-digit form used in links, for example 20261230. */
export function dayFromParam(param:string):string|null{
 if(!/^\d{8}$/.test(param))return null
 const day=param.slice(0,4)+'-'+param.slice(4,6)+'-'+param.slice(6)
 return isDay(day)?day:null
}
export function indiaToday(now=new Date()):string{
 return new Intl.DateTimeFormat('en-CA',{timeZone:TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
}
export function formatDay(day:string,style:'long'|'short'|'plain'='plain'):string{
 return new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',year:'numeric',
  month:style==='short'?'short':'long',...(style==='plain'?{}:{weekday:style})}).format(new Date(day+'T00:00:00Z'))
}

export function validMeta(m:unknown):m is EditionMeta{
 return obj(m)&&isDay(m.edition_date)&&m.id===dayToId(m.edition_date)&&count(m.revision)&&m.revision>0&&
  text(m.run_type)&&text(m.coverage)&&count(m.article_count)&&count(m.total_signals)
}
export const isNormal=(m:EditionMeta,p:FeedPolicy)=>p.normalRunTypes.includes(m.run_type)&&!p.testRunTypes.includes(m.run_type)
export const isTest=(m:EditionMeta,p:FeedPolicy)=>p.testRunTypes.includes(m.run_type)
/** Oldest first. Malformed rows and run types outside the policy are left out. */
export function visibleEditions(rows:readonly unknown[],policy:FeedPolicy):EditionMeta[]{
 return rows.filter(validMeta).filter(m=>isNormal(m,policy)||isTest(m,policy)).sort((a,b)=>a.id-b.id)
}
/** Latest never resolves to a test edition, even when test mode can open one. */
export function latestNormal(visible:readonly EditionMeta[],policy:FeedPolicy):EditionMeta|null{
 return visible.filter(m=>isNormal(m,policy)).at(-1)??null
}
export function neighbours(visible:readonly EditionMeta[],day:string){
 return {previous:visible.filter(m=>m.edition_date<day).at(-1)??null,next:visible.find(m=>m.edition_date>day)??null}
}

function safeLink(value:unknown):boolean{
 if(typeof value!=='string')return false
 try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password}catch{return false}
}
function signalProblems(raw:unknown,at:string):string[]{
 if(!obj(raw)||!text(raw.candidate_key))return [at+' has no key']
 const s=raw,name='Signal '+raw.candidate_key,p:string[]=[]
 if(!text(s.category)||!text(s.change_hint)||!textOrNull(s.external_reference)||!textOrNull(s.product)||!textOrNull(s.industry)||
  !obj(s.subject)||!text(s.subject.company_name)||!obj(s.location)||!texts(s.unknowns)||
  !obj(s.assessment)||!textOrNull(s.assessment.tier)||!texts(s.assessment.possible_needs)||!optional(s.assessment.reason,text))p.push(name+' is incomplete')
 if(s.event_on!==null&&!isDay(s.event_on))p.push(name+' has an invalid event date')
 const evidence=Array.isArray(s.evidence)?s.evidence:[]
 if(!evidence.length)p.push(name+' has no evidence')
 for(const e of evidence){
  if(!obj(e)||!text(e.source_id)||!text(e.publisher)||!text(e.fact)||(e.published_on!==null&&!isDay(e.published_on)))p.push(name+' has incomplete evidence')
  else if(!safeLink(e.url))p.push(name+' has an unsafe source link')
 }
 if(!obj(s.deadline)||!text(s.deadline.basis)||(s.deadline.date!==null&&!isDay(s.deadline.date)))p.push(name+' has an invalid deadline')
 else if(s.deadline.date!==null&&!evidence.some(e=>obj(e)&&e.source_id===(s.deadline as Record<string,unknown>).source_id))p.push(name+' has a deadline without its source')
 return p
}
function editionProblems(d:Record<string,unknown>,meta:EditionMeta):string[]{
 const p:string[]=[],expect=(ok:boolean,problem:string)=>{if(!ok)p.push(problem)}
 expect(d.edition_version===1&&d.schema_version==='1.0','Unsupported edition format')
 expect(d.id===meta.id,'ID does not match the archive')
 expect(d.date===meta.edition_date&&d.report_date===meta.edition_date,'Date does not match the archive')
 expect(d.report_timezone===TIMEZONE,'Report time zone is not India')
 expect(d.revision===meta.revision,'Revision does not match the archive')
 expect(d.run_type===meta.run_type,'Run type does not match the archive')
 expect(d.coverage===meta.coverage,'Coverage does not match the archive')
 expect(typeof d.collection_note==='string','Collection note is missing')
 expect(optional(d.lookback_hours,count)&&optional(d.prepared_on,isDay),'Reporting window is invalid')
 if(!Array.isArray(d.articles)||!Array.isArray(d.signals)){p.push('Articles or signals are missing');return p}
 expect(d.article_count===d.articles.length&&meta.article_count===d.articles.length,'Article count does not match')
 expect(d.total_signals===d.signals.length&&meta.total_signals===d.signals.length,'Signal count does not match')
 d.signals.forEach((s,i)=>p.push(...signalProblems(s,'Signal '+(i+1))))
 if(p.length)return p

 const signals=new Map((d.signals as Signal[]).map(s=>[s.candidate_key,s]))
 expect(signals.size===d.signals.length,'Signal keys are repeated')
 const tier=(t:string)=>[...signals.values()].filter(s=>s.category!=='hiring'&&s.assessment.tier===t).length
 const c=obj(d.counts)?d.counts:{}
 expect(c.tier_a===tier('A')&&c.tier_b===tier('B')&&c.tier_c===tier('C')&&
  c.hiring===[...signals.values()].filter(s=>s.category==='hiring').length,'Signal totals by type do not match')
 const sources=new Map<string,Evidence>()
 for(const s of signals.values())for(const e of s.evidence){
  const seen=sources.get(e.source_id)
  expect(!seen||(seen.url===e.url&&seen.publisher===e.publisher),'Source '+e.source_id+' is described in two ways')
  sources.set(e.source_id,e)
 }
 const ids=new Set<string>(),used=new Set<string>()
 // A citation that doesn't resolve is not refused here: the reader shows that source as unavailable.
 for(const [i,a] of d.articles.entries()){
  if(!obj(a)||typeof a.id!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.id)||!text(a.section)||!text(a.headline)||!text(a.deck)||
   !text(a.what_to_watch)||!texts(a.signal_keys)||!a.signal_keys.length||!Array.isArray(a.paragraphs)||!a.paragraphs.length){p.push('Article '+(i+1)+' is incomplete');continue}
  const name='Article '+a.id
  expect(!ids.has(a.id),name+' is repeated');ids.add(a.id)
  expect(new Set(a.signal_keys).size===a.signal_keys.length,name+' lists a signal twice')
  for(const key of a.signal_keys){used.add(key);expect(signals.has(key),name+' refers to an unknown signal')}
  for(const para of a.paragraphs)expect(obj(para)&&text(para.text)&&texts(para.source_ids),name+' has an incomplete paragraph')
 }
 expect([...signals.keys()].every(k=>used.has(k)),'A signal is not used by any article')
 return p
}
/** The archive has already matched the stored file to its checksum. This checks that the content fits its archive row. */
export function checkEdition(data:unknown,meta:EditionMeta):Checked{
 if(!obj(data))return {ok:false,problems:['File is not an edition']}
 const problems=editionProblems(data,meta)
 return problems.length?{ok:false,problems}:{ok:true,edition:data as unknown as Edition}
}

export function articleSignals(edition:Edition,article:Article):Signal[]{
 return article.signal_keys.flatMap(key=>edition.signals.filter(s=>s.candidate_key===key))
}
export type Source={n:number;evidence:Evidence;name:string;detail:string|null}
/** Numbers each source once, in the order the article first cites it. Null marks a citation its signals can't resolve. */
export function articleSources(edition:Edition,article:Article):{list:Source[];cited:(Source|null)[][]}{
 const signals=articleSignals(edition,article),evidence=signals.flatMap(s=>s.evidence),list:Source[]=[]
 const nameOf=(e:Evidence)=>e.publisher.split(' · ')[0]
 const add=(id:string):Source|null=>{
  const seen=list.find(s=>s.evidence.source_id===id),e=evidence.find(x=>x.source_id===id)
  if(seen||!e)return seen??null
  const shared=new Set(evidence.filter(x=>nameOf(x)===nameOf(e)).map(x=>x.source_id)).size>1
  const detail=e.publisher.split(' · ').slice(1).join(' · ')||(shared?signals.find(s=>s.evidence.includes(e))?.external_reference:null)||null
  const source={n:list.length+1,evidence:e,name:nameOf(e),detail};list.push(source);return source
 }
 const cited=article.paragraphs.map(p=>p.source_ids.length?[...new Set(p.source_ids)].map(add):[null])
 evidence.forEach(e=>add(e.source_id))
 return {list,cited}
}
export const distinctSources=(edition:Edition)=>new Set(edition.signals.flatMap(s=>s.evidence.map(e=>e.source_id))).size
export const olderAnnouncements=(signals:readonly Signal[])=>signals.filter(s=>s.change_hint==='late_capture')
/** The contract defines no confirmed basis yet, so every dated deadline is shown as needing confirmation. */
export const unconfirmedDeadlines=(signals:readonly Signal[])=>signals.filter(s=>s.deadline.date!==null)
const NUMBERS=['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine']
export type DeadlineNotice={title:string;text:string;items:{key:string;label:string;reference:string|null;date:string|null}[]}
/** One warning for the whole article. The date is stated once when every item shares it. */
export function deadlineNotice(signals:readonly Signal[]):DeadlineNotice|null{
 const due=unconfirmedDeadlines(signals),n=due.length
 if(!n)return null
 const dates=new Set(due.map(s=>s.deadline.date)),listers=new Set(due.map(s=>s.evidence.find(e=>e.source_id===s.deadline.source_id)?.publisher.split(' · ')[0]??'The source'))
 const requests=due.every(s=>s.category==='rfq_tender'),noun=requests?'request':'item',same=dates.size===1&&listers.size===1
 const listed=same?[...listers][0]+' lists '+formatDay(due[0].deadline.date!)+' for '+(n===1?'this '+noun:n===2?'both '+noun+'s':'all '+n+' '+noun+'s')+'. ':''
 return {title:(NUMBERS[n]??n)+(n===1?' date needs':' dates need')+' confirmation',
  text:listed+(requests?'Check the latest agency notice'+(n===1?'':'s')+' before acting.':'Check with the original source before acting.'),
  items:due.map(s=>({key:s.candidate_key,label:s.product??s.subject.company_name,reference:s.external_reference,date:same?null:s.deadline.date}))}
}

export type SignalType='direct'|'developing'|'watchlist'|'hiring'
export const SIGNAL_TYPES:readonly {id:SignalType;label:string}[]=[{id:'direct',label:'Direct requests'},{id:'developing',label:'Developing'},{id:'watchlist',label:'Watchlist'},{id:'hiring',label:'Hiring'}]
/** Hiring is counted on its own whatever its tier. A tier the contract doesn't define belongs to no filter. */
export function signalType(s:Signal):SignalType|null{
 if(s.category==='hiring')return 'hiring'
 return ({A:'direct',B:'developing',C:'watchlist'} as Record<string,SignalType>)[s.assessment.tier??'']??null
}
export const countType=(edition:Edition,type:SignalType)=>edition.signals.filter(s=>signalType(s)===type).length
export const industriesOf=(edition:Edition)=>[...new Set(edition.signals.flatMap(s=>s.industry??[]))].sort((a,b)=>a.localeCompare(b,'en'))

const fold=(s:string)=>s.toLowerCase().replace(/[’‘]/g,"'")
export const searchWords=(query:string)=>[...new Set(fold(query).split(/\s+/).filter(Boolean))].slice(0,8)
export type Filters={type:SignalType|null;industry:string|null;query:string}
/** `signals` holds the events that match on their own. It is empty when only the article text matched a search. */
export type Hit={article:Article;signals:Signal[];excerpt:string|null}
/** Type and industry must hold for the same signal, and only those signals can answer a search. */
export function filterEdition(edition:Edition,{type,industry,query}:Filters):Hit[]{
 const words=searchWords(query),has=(parts:readonly (string|null)[])=>{const all=fold(parts.filter(Boolean).join(' \n '));return words.every(w=>all.includes(w))}
 const fields=(s:Signal)=>[s.subject.company_name,s.industry,s.product,s.external_reference]
 return edition.articles.flatMap((article):Hit[]=>{
  const eligible=articleSignals(edition,article).filter(s=>(!type||signalType(s)===type)&&(!industry||s.industry===industry))
  if((type||industry)&&!eligible.length)return []
  if(!words.length)return [{article,signals:eligible,excerpt:null}]
  const prose=[article.headline,article.deck,...article.paragraphs.map(p=>p.text)],own=eligible.filter(s=>has(fields(s)))
  if(!own.length&&!has(prose)&&!eligible.some(s=>has([...prose,...fields(s)])))return []
  const first=(texts:readonly (string|null)[])=>texts.find(t=>t&&words.some(w=>fold(t).includes(w)))
  const found=first(prose.slice(1))??first(eligible.flatMap(fields))??article.deck
  return [{article,signals:own,excerpt:clip(found,words.find(w=>fold(found).includes(w))??'')}]
 })
}
function clip(value:string,word:string):string{
 if(value.length<=100)return value
 const at=Math.max(0,fold(value).indexOf(word)),start=at<45?0:value.indexOf(' ',at-35)+1
 const end=start+95>=value.length?value.length:value.lastIndexOf(' ',start+95)
 return (start?'…':'')+value.slice(start,end)+(end<value.length?'…':'')
}
/** Splits text for highlighting without building markup from edition content. */
export function markWords(value:string,query:string):{text:string;hit:boolean}[]{
 const words=searchWords(query)
 if(!words.length)return [{text:value,hit:false}]
 const low=fold(value),out:{text:string;hit:boolean}[]=[]
 let i=0
 while(i<value.length){
  const next=words.map(w=>({at:low.indexOf(w,i),w})).filter(x=>x.at>=0).sort((a,b)=>a.at-b.at||b.w.length-a.w.length)[0]
  if(!next){out.push({text:value.slice(i),hit:false});break}
  if(next.at>i)out.push({text:value.slice(i,next.at),hit:false})
  out.push({text:value.slice(next.at,next.at+next.w.length),hit:true});i=next.at+next.w.length
 }
 return out
}
