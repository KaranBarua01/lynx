/** Call allocation V3: shared, deterministic calculations; no live writes or simulated performance. */
export type Calls=Record<string,number>
export type Cluster={id:number;name:string;override:number|null;incoming:number;outgoing:number}
export type Person={id:number;name:string;home:number;capacity:number;override:number|null;outsideAssigned:number;external:{clientId:number;name:string;calls:number}[]}
export type Account={id:number;name:string;cluster:number;target:number|null;alloc:Calls;version:number;editable:boolean}
export type Plan={ok:true;version:number;standard:number;role:'ATL'|'TL';clusters:Cluster[];people:Person[];accounts:Account[];canEdit:boolean;canSetDefault:boolean;warnings:string[];unassigned?:{id:number;name:string;atlId:number|null}[]}
export type Move={from:number|null;to:number;sdr:number;calls:number}
export type PerformanceFact={clientId:number|null;sdrId:number;booked:number;approved:number;nda:number;rfq:number;shows:number;noShows:number;calls:number|null}
export type Performance={ok:true;from:string;to:string;facts:PerformanceFact[];callNote:string;former?:{id:number;name:string}[];planned?:{asOf:string;sdr:Record<string,number>;clients:Record<string,number>}|null}
export type Patch={expectedVersion:number;clients?:{clientId:number;atlId?:number;target:number|null;alloc:Calls}[];sdrCapacity?:Record<string,number|null>;atlCapacity?:Record<string,number|null>;standard?:number}
export const MAX_CALLS=1000000
/** Allocation history is kept in full (no age pruning) up to the stored 512 KB cap. */
export const HISTORY_LIMIT=524288
export const sum=(values:Iterable<number>)=>{let n=0;for(const value of values)n+=value;return n}
export const total=(a:Account)=>sum(Object.values(a.alloc))
export const shortfall=(a:Account)=>a.target===null?0:Math.max(0,a.target-total(a))
export const surplus=(a:Account)=>a.target===null?0:Math.max(0,total(a)-a.target)
export const globalLoad=(p:Plan,sdr:number)=>sum(p.accounts.map(a=>a.alloc[String(sdr)]||0))+(p.people.find(x=>x.id===sdr)?.outsideAssigned||0)
export const clusterLocal=(p:Plan,c:Cluster)=>c.override??sum(p.people.filter(x=>x.home===c.id).map(x=>x.capacity))
export function effectiveCapacity(p:Plan,c:Cluster){return clusterLocal(p,c)+c.incoming-c.outgoing}
export const ratio=(n:number,d:number)=>d>0?Math.round(n/d*100):null
export function validCount(x:unknown):x is number{return typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=MAX_CALLS}
export function validId(x:unknown):x is number{return typeof x==='number'&&Number.isSafeInteger(x)&&x>0}
export function validCalls(x:unknown):x is Calls{
 if(!x||typeof x!=='object'||Array.isArray(x))return false
 const e=Object.entries(x)
 return e.length<=500&&e.every(([id,n])=>/^[1-9]\d*$/.test(id)&&validId(Number(id))&&validCount(n)&&n>0)
}
export function retainedHistory<T extends {at:string}>(history:T[],entry:T,now:string){
 void now
 const next=[...history.filter(e=>Number.isFinite(Date.parse(e.at))),entry]
 const encoded=JSON.stringify(next)
 if(new TextEncoder().encode(encoded).length>HISTORY_LIMIT)throw Error('Invalid allocation history: storage capacity reached. No data was overwritten.')
 return encoded
}
export type AllocationState={atlId:number|null;target:number|null;alloc:Calls}
type HistoryEntry={at:string;before?:unknown;after?:unknown}
const asState=(v:unknown):AllocationState|null=>{
 if(!v||typeof v!=='object')return null
 const x=v as {atlId?:unknown;target?:unknown;alloc?:unknown}
 return {atlId:validId(x.atlId)?x.atlId:null,target:validCount(x.target)?x.target:null,alloc:validCalls(x.alloc)?{...x.alloc}:{}}
}
/** A client's allocation as it stood at `endUtc` (end of a US Central day), replayed from
 * its saved history: the last change before that instant, else the state before the first
 * recorded change, else today's allocation when nothing was recorded. null: no allocation then. */
export function allocationAsOf(history:HistoryEntry[],current:AllocationState,endUtc:string):AllocationState|null{
 const end=Date.parse(endUtc),dated=history.filter(e=>Number.isFinite(Date.parse(e.at))).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))
 if(!dated.length)return current
 let state:AllocationState|null|undefined
 for(const e of dated){if(Date.parse(e.at)<end)state=asState(e.after);else break}
 if(state!==undefined)return state
 return asState(dated[0].before)
}
export function applyMoves(p:Plan,moves:Move[]){
 const accounts=p.accounts.map(a=>({...a,alloc:{...a.alloc}}))
 for(const m of moves){
  const src=m.from===null?undefined:accounts.find(a=>a.id===m.from),dest=accounts.find(a=>a.id===m.to),key=String(m.sdr)
  if(!dest?.editable||!validCount(m.calls)||m.calls===0||!p.people.some(x=>x.id===m.sdr)||m.from===m.to||m.from!==null&&(!src?.editable||(src.alloc[key]||0)<m.calls))throw Error('Invalid transfer')
  if(src){src.alloc[key]-=m.calls;if(src.alloc[key]===0)delete src.alloc[key]}
  const next=(dest.alloc[key]||0)+m.calls
  if(!validCount(next))throw Error('Allocation exceeds supported range')
  dest.alloc[key]=next
 }
 return accounts.filter(a=>p.accounts.some(b=>b.id===a.id&&JSON.stringify(b.alloc)!==JSON.stringify(a.alloc))).map(a=>({clientId:a.id,target:a.target,alloc:a.alloc}))
}
export function proposeBalance(p:Plan,selected:number|null,onlySdr?:number,onlyClient?:number):Move[]{
 const accounts=p.accounts.map(a=>({...a,alloc:{...a.alloc}})),moves:Move[]=[]
 const clusters=p.clusters.filter(c=>selected===null||c.id===selected)
 // First move surplus allocations within each cluster. Then use genuinely unused home SDR budget.
 for(const c of clusters){
  const aa=accounts.filter(a=>a.cluster===c.id&&a.editable)
  const gaps=aa.filter(a=>shortfall(a)>0&&(onlyClient===undefined||a.id===onlyClient)).sort((a,b)=>shortfall(b)-shortfall(a)||a.id-b.id)
  for(const dest of gaps){
   for(const src of aa.filter(a=>a.id!==dest.id&&surplus(a)>0).sort((a,b)=>surplus(b)-surplus(a)||a.id-b.id)){
    for(const sdr of Object.keys(src.alloc).map(Number).sort((a,b)=>Number(!!dest.alloc[String(b)])-Number(!!dest.alloc[String(a)])||a-b)){
     if(onlySdr!==undefined&&sdr!==onlySdr)continue
     const person=p.people.find(x=>x.id===sdr)
     if(!person||(p.role==='ATL'&&person.home!==c.id))continue
     const key=String(sdr),n=Math.min(shortfall(dest),surplus(src),src.alloc[key]||0)
     if(n<=0)continue
     moves.push({from:src.id,to:dest.id,sdr,calls:n});src.alloc[key]-=n;if(!src.alloc[key])delete src.alloc[key];dest.alloc[key]=(dest.alloc[key]||0)+n
    }
   }
  }
  let free=effectiveCapacity(p,c)-sum(aa.map(total))
  for(const dest of gaps)for(const person of p.people.filter(x=>x.home===c.id&&(onlySdr===undefined||x.id===onlySdr))){
   const key=String(person.id),available=person.capacity-person.outsideAssigned-sum(accounts.map(a=>a.alloc[key]||0))
   const n=Math.min(shortfall(dest),Math.max(0,free),Math.max(0,available))
   if(n<=0)continue
   moves.push({from:null,to:dest.id,sdr:person.id,calls:n});dest.alloc[key]=(dest.alloc[key]||0)+n;free-=n
  }
 }
 return moves
}
export function metrics(p:Plan,selected:number|null){
 const accounts=p.accounts.filter(a=>selected===null||a.cluster===selected)
 const clusters=p.clusters.filter(c=>selected===null||c.id===selected)
 const allocated=sum(accounts.map(total)),capacity=sum(clusters.map(c=>effectiveCapacity(p,c)))
 return {accounts,clusters,allocated,capacity,available:capacity-allocated,target:sum(accounts.map(a=>a.target??0)),unknownTargets:accounts.filter(a=>a.target===null).length,short:sum(accounts.map(shortfall)),extra:sum(accounts.map(surplus)),gaps:accounts.filter(a=>shortfall(a)>0).length}
}
export function performanceTotals(facts:PerformanceFact[]){
 const booked=sum(facts.map(f=>f.booked)),approved=sum(facts.map(f=>f.approved)),nda=sum(facts.map(f=>f.nda)),rfq=sum(facts.map(f=>f.rfq)),shows=sum(facts.map(f=>f.shows)),noShows=sum(facts.map(f=>f.noShows)),knownCalls=facts.filter(f=>f.calls!==null)
 return {booked,approved,nda,rfq,shows,noShows,showRate:ratio(shows,shows+noShows),calls:knownCalls.length?sum(knownCalls.map(f=>f.calls!)):null}
}


export type AllocationChange=Omit<Patch,'expectedVersion'>
const sameCalls=(a:Calls,b:Calls)=>{const ak=Object.keys(a),bk=Object.keys(b);return ak.length===bk.length&&ak.every(k=>a[k]===b[k])}
const sameAccount=(a:Account|undefined,b:Account|undefined)=>!!a&&!!b&&a.cluster===b.cluster&&a.target===b.target&&sameCalls(a.alloc,b.alloc)
/** Local preview only. Outside-cluster assignments are not exposed or changed.
 * Apply deltas to the verified aggregate cross-cluster flows, not a guessed
 * reconstruction of invisible accounts. Server always revalidates on save. */
export function applyAllocationDraft(base:Plan,change:AllocationChange):Plan{
 const next=structuredClone(base)
 if(change.standard!==undefined){if(!base.canSetDefault||!validCount(change.standard))throw Error('Default capacity cannot be changed');next.standard=change.standard}
 for(const p of next.people){
  const k=String(p.id)
  if(change.sdrCapacity&&Object.hasOwn(change.sdrCapacity,k)){
   if(!next.clusters.some(c=>c.id===p.home))throw Error('SDR outside management scope')
   const n=change.sdrCapacity[k];if(n!==null&&!validCount(n))throw Error('Invalid SDR capacity');p.override=n
  }
  p.capacity=p.override??next.standard
 }
 for(const c of next.clusters)if(change.atlCapacity&&Object.hasOwn(change.atlCapacity,String(c.id))){
  const n=change.atlCapacity[String(c.id)];if(n!==null&&!validCount(n))throw Error('Invalid cluster capacity');c.override=n
 }
 const flow=(a:Account,sign:number)=>{for(const [id,n] of Object.entries(a.alloc)){
  const home=next.people.find(p=>String(p.id)===id)?.home
  if(home===undefined||home===a.cluster)continue
  for(const c of next.clusters){if(c.id===a.cluster)c.incoming+=sign*n;if(c.id===home)c.outgoing+=sign*n}
 }}
 for(const row of change.clients??[]){
  if(!validId(row.clientId)||!(row.target===null||validCount(row.target))||!validCalls(row.alloc))throw Error('Invalid allocation')
  let a=next.accounts.find(a=>a.id===row.clientId)
  if(!a){const u=next.unassigned?.find(x=>x.id===row.clientId);if(!u||!next.canSetDefault||!validId(row.atlId)||!next.clusters.some(c=>c.id===row.atlId))throw Error('Client outside management scope');a={id:u.id,name:u.name,cluster:row.atlId,target:null,alloc:{},editable:true,version:0};next.accounts.push(a);next.unassigned=next.unassigned?.filter(x=>x.id!==u.id)}
  if(!a.editable||row.atlId!==undefined&&(!next.canSetDefault&&row.atlId!==a.cluster||!next.clusters.some(c=>c.id===row.atlId)))throw Error('Client outside management scope')
  for(const id of new Set([...Object.keys(a.alloc),...Object.keys(row.alloc)])){
   const old=a.alloc[id]??0,value=row.alloc[id]??0,p=next.people.find(x=>String(x.id)===id)
   if(old!==value&&p&&!next.clusters.some(c=>c.id===p.home)||value>old&&!p)throw Error('SDR outside management scope')
  }
  flow(a,-1);a.cluster=row.atlId??a.cluster;a.target=row.target;a.alloc={...row.alloc};flow(a,1)
 }
 return next
}
/** Minimal complete-row patch against the original confirmed version. */
export function allocationDraftChanges(base:Plan,draft:Plan):AllocationChange{
 const out:AllocationChange={}
 const clients=draft.accounts.filter(a=>!sameAccount(a,base.accounts.find(b=>b.id===a.id))).map(a=>({clientId:a.id,atlId:a.cluster,target:a.target,alloc:{...a.alloc}}))
 if(clients.length)out.clients=clients
 const sdr=Object.fromEntries(draft.people.filter(p=>base.people.some(b=>b.id===p.id&&b.override!==p.override)).map(p=>[String(p.id),p.override]))
 const atl=Object.fromEntries(draft.clusters.filter(c=>base.clusters.some(b=>b.id===c.id&&b.override!==c.override)).map(c=>[String(c.id),c.override]))
 if(Object.keys(sdr).length)out.sdrCapacity=sdr
 if(Object.keys(atl).length)out.atlCapacity=atl
 if(base.standard!==draft.standard)out.standard=draft.standard
 return out
}
export function rebaseAllocationDraft(base:Plan,draft:Plan,latest:Plan):Plan{
 const patch=allocationDraftChanges(base,draft)
 for(const row of patch.clients??[]){
  const before=base.accounts.find(a=>a.id===row.clientId),now=latest.accounts.find(a=>a.id===row.clientId)
  if(before?!sameAccount(before,now)||!now?.editable:!!now||!latest.unassigned?.some(a=>a.id===row.clientId))throw Error('A changed client was modified or is no longer in your scope. Review or export your draft before discarding it.')
 }
 for(const k of Object.keys(patch.sdrCapacity??{})){const b=base.people.find(p=>String(p.id)===k),n=latest.people.find(p=>String(p.id)===k);if(!b||!n||b.home!==n.home||b.override!==n.override)throw Error('A changed SDR capacity was modified or is no longer available.')}
 for(const k of Object.keys(patch.atlCapacity??{})){const b=base.clusters.find(c=>String(c.id)===k),n=latest.clusters.find(c=>String(c.id)===k);if(!b||!n||b.override!==n.override)throw Error('A changed cluster capacity was modified or is no longer available.')}
 if(patch.standard!==undefined&&base.standard!==latest.standard)throw Error('The default capacity changed. Review your draft.')
 return applyAllocationDraft(latest,patch)
}
export function allocationPerformanceKey(plan:Plan,from:string,to:string){
 // Only membership and dates affect observed evidence; not planned counts.
 return JSON.stringify([from,to,plan.accounts.map(a=>a.id).sort((a,b)=>a-b),plan.people.map(p=>[p.id,p.home]).sort((a,b)=>a[0]-b[0]),plan.clusters.map(c=>c.id).sort((a,b)=>a-b)])
}
