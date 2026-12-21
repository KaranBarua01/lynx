import {useState,type FormEvent} from 'react'
import {DenseRegister,type RegisterRow} from './story-dense-register'
import {orgSave} from './story-sdr-grid-model.ts'
import {commitGridRequest} from './story-sdr-grid-edit'

/** People and Clients tab admin actions for TLs and Super Admins. Every save goes through
 * the audited CHUCK department path; scope is enforced there, not here. */
type Raw=Record<string,string|number|null>
export type AdminControls={people:Raw[]|null;accounts:Raw[]|null;inactive_people?:Raw[]|null;inactive_accounts?:Raw[]|null}
type Done=(message:string)=>Promise<void>
const text=(v:unknown)=>typeof v==='string'?v:''

async function save(request:ReturnType<typeof orgSave>,done:Done,message:string,setError:(e:string)=>void){
 setError('')
 try{if(await commitGridRequest(request))await done(message)}
 catch(e){setError(e instanceof Error?e.message:'Change not confirmed. Refresh to verify.')}
}

export function PersonActions({userId,name,controls,disabled,onDone}:{userId:number;name:string;controls:AdminControls;disabled:boolean;onDone:Done}){
 const row=controls.people?.find(p=>Number(p.user_id)===userId)
 const [editing,setEditing]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const [draft,setDraft]=useState({name:text(row?.name)||name,email:text(row?.email)})
 if(!row||!['SDR','ATL'].includes(String(row.role))||typeof row.member_id!=='string')return null
 const member=row.member_id
 const run=async(request:ReturnType<typeof orgSave>,message:string)=>{setBusy(true);await save(request,onDone,message,setError);setBusy(false)}
 const submit=(e:FormEvent)=>{e.preventDefault()
  const patch:Record<string,string|null>={}
  if(draft.name.trim()!==text(row.name))patch.name=draft.name.trim()
  if(draft.email.trim()!==text(row.email))patch.email=draft.email.trim()||null
  if(!Object.keys(patch).length){setEditing(false);return}
  void run(orgSave('person.update',member,patch,row.updated_at,'people'),name+' updated.')
 }
 return <span className="smg-admin-actions">
  {!editing&&<button type="button" disabled={disabled||busy} onClick={()=>setEditing(true)}>Edit</button>}
  {!editing&&<button type="button" className="smg-danger" disabled={disabled||busy} onClick={()=>void run(orgSave('person.update',member,{active:0},row.updated_at,'people','Deactivate '+name+'?'),name+' deactivated.')}>Deactivate</button>}
  {editing&&<form className="smg-admin-form" onSubmit={submit}><input aria-label={'Name of '+name} value={draft.name} required minLength={2} maxLength={120} onChange={e=>setDraft(v=>({...v,name:e.target.value}))}/><input aria-label={'Email of '+name} type="email" value={draft.email} required={row.role==='SDR'} maxLength={200} onChange={e=>setDraft(v=>({...v,email:e.target.value}))}/><button type="submit" disabled={busy}>Save</button><button type="button" disabled={busy} onClick={()=>{setEditing(false);setError('')}}>Cancel</button></form>}
  {error&&<small role="alert">{error}</small>}
 </span>
}

export function ClientActions({clientId,name,controls,disabled,onDone}:{clientId:number;name:string;controls:AdminControls;disabled:boolean;onDone:Done}){
 const row=controls.accounts?.find(a=>Number(a.client_id)===clientId)
 const [error,setError]=useState(''),[busy,setBusy]=useState(false)
 if(!row||typeof row.account_key!=='string')return null
 const key=row.account_key
 return <span className="smg-admin-actions"><button type="button" className="smg-danger" disabled={disabled||busy} onClick={async()=>{setBusy(true);await save(orgSave('account.update',key,{active:0},row.updated_at,'clients','Deactivate '+name+'?'),onDone,name+' deactivated.',setError);setBusy(false)}}>Deactivate</button>{error&&<small role="alert">{error}</small>}</span>
}

export function FormerMembers({controls,disabled,onDone}:{controls:AdminControls;disabled:boolean;onDone:Done}){
 const rows=(controls.inactive_people??[]).filter(r=>typeof r.member_id==='string')
 const [error,setError]=useState('')
 if(!rows.length)return null
 const atlName=(member:unknown)=>text([...(controls.people??[]),...rows].find(p=>p.member_id===member)?.name)||'Not recorded'
 return <section className="smg-admin-section"><DenseRegister compact title="Former department members" layoutVersion="tl-former-v1" columns={[{key:'name',label:'Name',width:200},{key:'role',label:'Role',width:90},{key:'manager',label:'Last manager',width:180},{key:'email',label:'Email',width:220}]} rows={rows.map(r=>({id:String(r.member_id),name:text(r.name),role:text(r.role),manager:atlName(r.manager_member_id),email:text(r.email)}) as RegisterRow)} action={r=>{const raw=rows.find(x=>x.member_id===r.id)!;return <button type="button" disabled={disabled} onClick={()=>void save(orgSave('person.update',r.id,{active:1},raw.updated_at,'people'),onDone,String(r.name)+' reactivated. They can sign in again; call allocation is not restored.',setError)}>Reactivate</button>}}/>{error&&<p className="smg-auth-hint" role="alert">{error}</p>}</section>
}

export function InactiveClients({controls,disabled,onDone}:{controls:AdminControls;disabled:boolean;onDone:Done}){
 const rows=(controls.inactive_accounts??[]).filter(r=>typeof r.account_key==='string')
 const [error,setError]=useState('')
 if(!rows.length)return null
 const person=(member:unknown)=>text([...(controls.people??[]),...(controls.inactive_people??[])].find(p=>p.member_id===member)?.name)||'Not recorded'
 return <section className="smg-admin-section"><DenseRegister compact title="Inactive department clients" layoutVersion="tl-inactive-clients-v1" columns={[{key:'name',label:'Client',width:220},{key:'atl',label:'Last ATL',width:180},{key:'sdr',label:'Last SDR',width:180}]} rows={rows.map(r=>({id:String(r.account_key),name:String(r.account_key),atl:r.atl_member_id?person(r.atl_member_id):'Unassigned',sdr:r.sdr_member_id?person(r.sdr_member_id):'Unassigned'}))} action={r=>{const raw=rows.find(x=>x.account_key===r.id)!;return <button type="button" disabled={disabled} onClick={()=>void save(orgSave('account.update',r.id,{active:1},raw.updated_at,'clients'),onDone,r.id+' reactivated.',setError)}>Reactivate</button>}}/>{error&&<p className="smg-auth-hint" role="alert">{error}</p>}</section>
}

export function AddClientForm({controls,onDone}:{controls:AdminControls;onDone:Done}){
 const atls=(controls.people??[]).filter(p=>p.role==='ATL'&&typeof p.member_id==='string')
 const [name,setName]=useState(''),[atl,setAtl]=useState(''),[sdr,setSdr]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const sdrs=(controls.people??[]).filter(p=>p.role==='SDR'&&typeof p.member_id==='string'&&(!atl||p.manager_member_id===atl))
 const submit=async(e:FormEvent)=>{e.preventDefault();setBusy(true)
  await save(orgSave('account.create',name.trim(),{active:1,...(atl?{atl_member_id:atl}:{}),...(sdr?{sdr_member_id:sdr}:{})},null,'clients'),onDone,name.trim()+' added.',setError)
  setBusy(false)}
 return <form className="smg-admin-create" onSubmit={submit}>
  <label>Client name<input required minLength={2} maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
  <label>ATL<select value={atl} onChange={e=>{setAtl(e.target.value);setSdr('')}}><option value="">Unassigned</option>{atls.map(a=><option key={String(a.member_id)} value={String(a.member_id)}>{text(a.name)||String(a.member_id)}</option>)}</select></label>
  <label>SDR<select value={sdr} onChange={e=>setSdr(e.target.value)}><option value="">Unassigned</option>{sdrs.map(s=><option key={String(s.member_id)} value={String(s.member_id)}>{text(s.name)||String(s.member_id)}</option>)}</select></label>
  <button type="submit" disabled={busy||name.trim().length<2}>Add client</button>
  {error&&<small role="alert">{error}</small>}
 </form>
}
