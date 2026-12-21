/** The management grid projects existing write contracts; it grants no permissions. */
import type {Person,ManagementRole} from './story-sdr-management-model.ts'
type Value=string|number|null
type Raw=Record<string,Value>
export type GridView='atl'|'sdr'|'client'
export type GridContext={
 role:ManagementRole;preview:boolean;owner_management?:boolean;root:Person;people:Person[];
 scope:{atls:number[];sdrs:number[];ids:number[];sdrAtl:Record<string,number>};
 assignments:{client_id:number;user_id:number;responsibility:string;display_name:string}[];
 targets:Raw[]|null;target_month:string;staff_plans:Raw[]|null;client_plans:Raw[]|null;
 controls:{people:Raw[]|null;accounts:Raw[]|null}|null
}
export type GridOption={value:string;label:string}
/** confirm: the one question asked before saving (only deactivation asks). */
export type GridRequest={path:string;body:Record<string,unknown>;org?:boolean;confirm?:string}
export type GridEditSpec={
 label:string;value:string;display:string;permission:'plan'|'org';
 format:'select'|'number'|'date'|'text';options?:GridOption[];min?:number;max?:number;maxLength?:number;
 request:(input:string)=>GridRequest
}
const planPath='/api/lynx-auth/sdrtl/cell'
const orgPath='/api/lynx-auth/sdrtl/org/'
const unique=(rows:Raw[]|null|undefined,key:string,id:number)=>{const matches=rows?.filter(r=>r[key]===id)??[];return matches.length===1?matches[0]:null}
const text=(v:Value|undefined)=>v===null||v===undefined?'':String(v)
const title=(v:string)=>v.toLowerCase().replaceAll('_',' ').replace(/^\w/,c=>c.toUpperCase())
const options=(values:string[],empty=true):GridOption[]=>[...(empty?[{value:'',label:'Not set'}]:[]),...values.map(value=>({value,label:title(value)}))]
const num=(v:Value|undefined)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null
export const mayManageGrid=(d:GridContext)=>d.role==='TL'&&(!d.preview||d.owner_management===true)&&!!d.controls
export const mayEditGrid=(d:GridContext,spec:GridEditSpec,canPlan:boolean,canOrg:boolean)=>mayManageGrid(d)&&(spec.permission==='plan'?canPlan:canOrg)
const asValue=(s:string)=>s.trim()===''?null:s.trim()
const bounded=(s:string,min:number,max:number,nullable=false)=>{
 if(nullable&&!s.trim())return null
 if(!/^\d+$/.test(s)||!Number.isSafeInteger(Number(s))||Number(s)<min||Number(s)>max)throw Error('Enter a whole number from '+min+' to '+max)
 return Number(s)
}
function spec(label:string,value:Value|undefined,format:GridEditSpec['format'],permission:GridEditSpec['permission'],request:GridEditSpec['request'],extra:Partial<GridEditSpec>={}):GridEditSpec{
 const raw=text(value),display=extra.options?.find(o=>o.value===raw)?.label||(raw||'Not set')
 return {label,value:raw,display,format,permission,request,...extra}
}
const personRow=(d:GridContext,id:number)=>unique(d.controls?.people,'user_id',id)
const memberId=(p:Raw|null)=>typeof p?.member_id==='string'&&p.member_id?p.member_id:null
const personOptions=(d:GridContext,role:'ATL'|'SDR',exclude?:number,manager?:string|null)=>d.people.filter(p=>p.role===role&&!p.former&&p.user_id!==exclude).flatMap(p=>{
 const row=personRow(d,p.user_id),id=memberId(row)
 return id&&(!manager||row?.manager_member_id===manager)?[{value:id,label:p.display_name}]:[]
})
/** One-step department save; CHUCK validates scope and writes the audit with a system reason. */
export const orgSave=(kind:'person.update'|'account.update'|'account.create',key:string,patch:Record<string,unknown>,expected:Value|undefined,area:'people'|'clients',confirm?:string):GridRequest=>({path:orgPath+'save',org:true,body:{kind,key,patch,expectedUpdatedAt:typeof expected==='string'?expected:null,area},...(confirm?{confirm}:{})})
export function clientMapping(d:GridContext,id:number){
 const row=unique(d.controls?.accounts,'client_id',id)
 const current=(responsibility:string)=>[...new Set(d.assignments.filter(a=>a.client_id===id&&a.responsibility===responsibility).map(a=>a.user_id))]
 const atls=current('ATL'),sdrs=current('SDR')
 const canonicalAtl=atls.length===1?memberId(personRow(d,atls[0])):null
 const canonicalSdr=sdrs.length===1?memberId(personRow(d,sdrs[0])):null
 const storedAtl=text(row?.atl_member_id)||null,storedSdr=text(row?.sdr_member_id)||null
 const aligned=!!row&&row.canonical_conflict!==1&&atls.length<=1&&sdrs.length<=1&&(!atls.length||!!canonicalAtl)&&(!sdrs.length||!!canonicalSdr)&&canonicalAtl===storedAtl&&canonicalSdr===storedSdr
 return {row,aligned,storedAtl,storedSdr,atl:atls.length===1?atls[0]:null,sdr:sdrs.length===1?sdrs[0]:null}
}
export function gridEdit(d:GridContext,view:GridView,id:number,key:string):GridEditSpec|null{
 if(d.role!=='TL'||!d.controls||!Number.isSafeInteger(id)||id<1)return null
 const client=view==='client',plan=unique(client?d.client_plans:d.staff_plans,client?'client_id':'user_id',id)
 const kind=client?'client':'sdr'
 if(plan){
  const version=num(plan.plan_version)??0
  const save=(column:string,convert:(s:string)=>Value)=>(s:string):GridRequest=>({path:planPath,body:{kind,subjectId:id,column,value:convert(s),expectedVersion:version}})
  if(key==='capacity'&&view==='sdr')return spec('Account capacity',plan.account_capacity,'number','plan',save('account_capacity',s=>bounded(s,0,100)),{min:0,max:100})
  if(key==='risk')return spec('Risk level',plan.risk_level,'select','plan',save('risk_level',asValue),{options:options(['HIGH','MEDIUM','LOW'])})
  if(key==='review')return spec('Review date',plan.review_due_date,'date','plan',save('review_due_date',asValue))
  if(key==='notes'&&!client)return spec('Management notes',plan.manager_notes,'text','plan',save('manager_notes',asValue),{maxLength:2000})
  if(key==='joining'&&!client)return spec('Joining date',plan.joining_date,'date','plan',s=>({path:planPath,body:{kind:'identity',subjectId:id,column:'joining_date',value:asValue(s),expectedValue:plan.joining_date??null}}))
  if(key==='priority'&&client)return spec('Client priority',plan.priority,'select','plan',save('priority',asValue),{options:options(['CRITICAL','HIGH','NORMAL','LOW'])})
  if(key==='outreach'&&client)return spec('Outreach mode',plan.outreach_mode??'UNSPECIFIED','select','plan',save('outreach_mode',s=>s||'UNSPECIFIED'),{options:options(['CALLS_AND_EMAIL','EMAIL_ONLY','UNSPECIFIED'],false)})
 }
 if(key==='target'&&client){
  const t=unique(d.targets,'client_id',id)
  if(t&&num(t.version)!==null)return spec('Monthly client target ('+d.target_month+')',t.target_qbos,'number','plan',s=>({path:'/api/lynx-auth/sdrtl/client-target',body:{clientId:id,month:d.target_month,targetQbos:bounded(s,0,1000,true),expectedVersion:t.version,reason:'SDR TL Story inline monthly target update'}}),{min:0,max:1000})
 }
 if(client&&(key==='atl'||key==='sdr_owner')){
  const m=clientMapping(d,id)
  if(!m.aligned||!m.row||typeof m.row.account_key!=='string')return null
  const column=key==='atl'?'atl_member_id':'sdr_member_id',label=key==='atl'?'Assigned ATL':'Assigned SDR'
  const opts=[{value:'',label:'Unassigned'},...personOptions(d,key==='atl'?'ATL':'SDR',undefined,key==='sdr_owner'?m.storedAtl:null)]
  return spec(label,key==='atl'?m.storedAtl:m.storedSdr,'select','org',s=>orgSave('account.update',String(m.row!.account_key),{[column]:s||null},m.row!.updated_at,'clients'),{options:opts})
 }
 if(!client&&(key==='role'||key==='atl')){
  const person=d.people.find(p=>p.user_id===id),row=personRow(d,id),member=memberId(row),root=memberId(personRow(d,d.root.user_id))
  if(!person||!row||!member||!root||person.role!==(view==='atl'?'ATL':'SDR'))return null
  const expectedManager=person.role==='ATL'?root:memberId(personRow(d,d.scope.sdrAtl[String(id)]))
  if(!expectedManager||row.manager_member_id!==expectedManager)return null
  const atls=personOptions(d,'ATL',id)
  if(key==='atl'&&person.role==='SDR')return spec('Reporting ATL',expectedManager,'select','org',s=>orgSave('person.update',member,{manager_member_id:s},row.updated_at,'people'),{options:atls})
  if(key==='role'){
   const opts:GridOption[]=[{value:'keep',label:person.role},...(person.role==='SDR'?[{value:'promote',label:'Promote to ATL'}]:atls.map(a=>({value:'demote:'+a.value,label:'Demote to SDR under '+a.label})))]
   return spec('Employee role','keep','select','org',s=>{
    if(s==='promote'&&person.role==='SDR')return orgSave('person.update',member,{role:'ATL',manager_member_id:root},row.updated_at,'people')
    if(s.startsWith('demote:')&&person.role==='ATL'&&atls.some(a=>a.value===s.slice(7)))return orgSave('person.update',member,{role:'SDR',manager_member_id:s.slice(7)},row.updated_at,'people')
    throw Error('Choose a valid role change')
   },{options:opts})
  }
 }
 return null
}
