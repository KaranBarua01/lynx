import {useEffect,useState,type FormEvent} from 'react'
import {Check,LockKeyhole,Pencil,X} from 'lucide-react'
import type {GridEditSpec,GridRequest} from './story-sdr-grid-model.ts'

async function post(path:string,body:Record<string,unknown>){
 const res=await fetch(path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(25000)})
 const raw:unknown=await res.json()
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Unexpected management response. Refresh before retrying.')
 const x=raw as Record<string,unknown>
 if(!res.ok||x.ok!==true)throw Error(typeof x.error==='string'?x.error:'Management update rejected')
 return x
}
export async function commitGridRequest(request:GridRequest){
 if(request.org){
  if(request.confirm&&!window.confirm(request.confirm))return false
  const result=await post(request.path,request.body)
  if(result.applied!==true)throw Error('CHUCK has not confirmed this change. Refresh to verify.')
 }else {
  const result=await post(request.path,request.body)
  if(result.saved!==true)throw Error('Save not confirmed. Refresh to verify.')
 }
 return true
}
export function GridCell({spec,allowed,locked,editing,onOpen,onClose,onSave}:{spec:GridEditSpec;allowed:boolean;locked:boolean;editing:boolean;onOpen:()=>void;onClose:()=>void;onSave:(spec:GridEditSpec,value:string)=>Promise<boolean>}){
 const [draft,setDraft]=useState(spec.value),[error,setError]=useState('')
 useEffect(()=>{if(!editing){setDraft(spec.value);setError('')}},[editing,spec.value])
 if(!allowed)return <span className="smg-cell-locked" title={spec.label+' · read-only'}>{spec.display}<LockKeyhole size={11}/></span>
 async function save(e:FormEvent){e.preventDefault();if(locked||draft===spec.value)return;setError('')
  try{if(await onSave(spec,draft))onClose()}catch(e){setError(e instanceof Error?e.message:'Update unavailable. Refresh before retrying.')}
 }
 if(!editing)return <button type="button" className="smg-cell-button" disabled={locked} aria-label={'Edit '+spec.label+': '+spec.display} onClick={onOpen}><span>{spec.display}</span><Pencil size={11}/></button>
 return <form className="smg-cell-editor" onSubmit={save} onKeyDown={e=>{if(e.key==='Escape'&&!locked){e.stopPropagation();onClose()}}}>
 {spec.format==='select'?<select autoFocus aria-label={spec.label} value={draft} disabled={locked} onChange={e=>setDraft(e.target.value)}>{spec.options?.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:spec.format==='text'?<textarea autoFocus aria-label={spec.label} value={draft} rows={3} maxLength={spec.maxLength} disabled={locked} onChange={e=>setDraft(e.target.value)}/>:<input autoFocus aria-label={spec.label} type={spec.format} step={spec.format==='number'?1:undefined} min={spec.min} max={spec.max} value={draft} disabled={locked} onChange={e=>setDraft(e.target.value)}/>}
 <div className="smg-cell-actions"><button type="submit" aria-label={'Save '+spec.label} title="Save" disabled={locked||draft===spec.value}><Check size={14}/></button><button type="button" aria-label="Cancel edit" title="Cancel" disabled={locked} onClick={onClose}><X size={14}/></button></div>{error&&<small role="alert">{error}</small>}</form>
}
