import {useMemo,useState} from 'react'
import {Navigate} from 'react-router-dom'
import type {FeedPolicy} from './edition.ts'
import {EditionProblem,MarketSignalsReader,State,type EditionSource} from './reader'

const API='/api/lynx-market-signals'
/** Labels only. The server decides whether a test edition is in the list at all. */
const POLICY:FeedPolicy={normalRunTypes:['manual','scheduled'],testRunTypes:['manual_test']}

export function MarketSignalsPage(){
 const [stopped,setStopped]=useState<'refused'|'signed_out'|null>(null)
 const source=useMemo<EditionSource>(()=>{
  const get=async(query:string,signal:AbortSignal)=>{
   const r=await fetch(API+query,{credentials:'same-origin',cache:'no-store',signal})
   const body=await r.json().catch(()=>null) as Record<string,unknown>|null
   if(r.ok&&body?.ok===true)return body
   const reason=body?.reason
   if(reason==='signed_out')setStopped('signed_out')
   if(reason==='not_allowed'||reason==='disabled')setStopped('refused')
   if(reason==='not_found')throw new EditionProblem('missing')
   if(reason==='integrity_failed')throw new EditionProblem('invalid')
   throw Error('Read failed')
  }
  return {
   list:async signal=>{const {editions}=await get('',signal);if(!Array.isArray(editions))throw Error('Read failed');return editions},
   read:async(id,signal)=>{const {meta,edition}=await get('?id='+id,signal);return {meta,edition}}
  }
 },[])
 if(stopped==='refused')return <Navigate replace to="/story/workspace"/>
 if(stopped)return <main className="msr-page"><div className="msr-inner"><State title="You’ve been signed out" action={<button type="button" className="msr-control" onClick={()=>window.location.reload()}>Sign in again</button>}>Sign in to carry on reading. This link brings you back to the same story.</State></div></main>
 return <MarketSignalsReader source={source} policy={POLICY}/>
}
