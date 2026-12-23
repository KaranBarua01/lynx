/** Compact SAGI call aggregates. D1 groups calls by caller, workspace, direction,
 * half-hour slot, raw disposition and length band; outcomes are decided here, once
 * per group, instead of by text rules on every call row. Half-hour slots line up
 * with both IST clock hours and US Central midnights. Per-minute counts travel
 * separately as one packed string per caller. */
import {BLANK_CONNECTED_SECONDS,CONVERSATION_OVER_SECONDS,dispositionGroup,dispositionKey} from './sagi-disposition-outcomes.ts'
import type {InboundRow,MinuteCount,MinuteRow,DispositionRow} from './call-insights-model.ts'

export const LONG_CALL_SECONDS=300
/** 0 unknown, 1 under 45 s, 2 up to 2 min, 3 up to 5 min, 4 longer. */
export const LENGTH_BAND_SQL='CASE WHEN duration_seconds IS NULL THEN 0 WHEN duration_seconds<'+BLANK_CONNECTED_SECONDS+' THEN 1 WHEN duration_seconds<='+CONVERSATION_OVER_SECONDS+' THEN 2 WHEN duration_seconds<='+LONG_CALL_SECONDS+' THEN 3 ELSE 4 END'
export type SlotRow={sdr_name:string|null;workspace_label:string;direction:string;slot_utc:string;disposition:string|null;band:number;calls:number;seconds:number;completed:number;no_status:number}
export type PackedMinutes={sdr_name:string|null;minutes:string|null}

const bandSeconds=[null,0,BLANK_CONNECTED_SECONDS,CONVERSATION_OVER_SECONDS+1,LONG_CALL_SECONDS+1]
export function slotToCallRow(r:SlotRow):MinuteRow&{dkey:string;seconds:number}{
 const dkey=dispositionKey(r.disposition,bandSeconds[r.band]),outcome=dispositionGroup(dkey).outcome,connected=outcome==='connected',long=r.band>=3,blank=dkey.startsWith('#blank')
 return {sdr_name:r.sdr_name,minute_utc:r.slot_utc,direction:r.direction,workspace_label:r.workspace_label,calls:r.calls,dkey,seconds:r.seconds,
  connected:connected?r.calls:0,conversations:connected&&long?r.calls:0,talk_seconds:connected?r.seconds:0,talk_unknown:connected&&r.band===0?r.calls:0,
  status_unknown:r.no_status,wrong_numbers:outcome==='wrong_number'?r.calls:0,answered:r.completed,blank:blank?r.calls:0,
  long_not_connected:outcome==='not_connected'&&!blank&&long?r.calls:0,unclassified:outcome==='unclassified'?r.calls:0}
}
export function readSlots(slots:SlotRow[]){
 const rows:MinuteRow[]=[],dispositions=new Map<string,DispositionRow>(),inbound=new Map<string,InboundRow>()
 for(const s of slots){
  const row=slotToCallRow(s);rows.push(row)
  const key=JSON.stringify([s.sdr_name,s.workspace_label,row.dkey]),d=dispositions.get(key)??{sdr_name:s.sdr_name,workspace_label:s.workspace_label,dkey:row.dkey,calls:0,b1:0,b2:0,b3:0,b4:0,seconds:0};dispositions.set(key,d)
  d.calls+=s.calls;d.seconds+=s.seconds;d[s.band<=1?'b1':s.band===2?'b2':s.band===3?'b3':'b4']+=s.calls
  if(s.direction==='inbound'){const i=inbound.get(s.workspace_label)??{workspace_label:s.workspace_label,calls:0,missed:0};inbound.set(s.workspace_label,i);i.calls+=s.calls;i.missed+=s.calls-s.completed}
 }
 return {rows,dispositionRows:[...dispositions.values()],inbound:[...inbound.values()]}
}
/** Unpacks `YY-MM-DDTHH:MM=calls` tokens separated by spaces. */
export function unpackMinutes(packed:PackedMinutes[]):MinuteCount[]{
 return packed.flatMap(p=>p.minutes?p.minutes.split(' ').map(t=>({sdr_name:p.sdr_name,minute_utc:'20'+t.slice(0,14),calls:Number(t.slice(15))})):[])
}
