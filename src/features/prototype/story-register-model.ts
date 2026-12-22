import {blend,contrast} from '../lynx-og/theme.ts'

export type StatusTone='positive'|'negative'|'waiting'|'progress'|'decision'|'neutral'
export const statusSeeds:Record<StatusTone,string>={positive:'#668e73',negative:'#b7797e',waiting:'#ad9361',progress:'#758eaf',decision:'#9784b3',neutral:'#92969b'}
const fields:Record<string,Partial<Record<StatusTone,readonly string[]>>>={
 approval:{positive:['approved'],negative:['rejected'],waiting:['pending','pending / unverified','pending approval','awaiting approval','decision pending'],decision:['pm will decide']},
 outcome:{positive:['show','attended','completed'],negative:['no show','no-show','cancelled','canceled'],waiting:['pending','pending / other','awaiting outcome'],progress:['rescheduled']},
 rsvp:{positive:['accepted'],negative:['declined','conflicting responses','mixed responses'],waiting:['no response','tentative','invited','unknown']},
 invite:{positive:['accepted','yes'],negative:['declined','rejected'],waiting:['not accepted','pending','awaiting acceptance']},
 confirmation:{positive:['confirmed','accepted','yes'],negative:['declined','rejected'],waiting:['not confirmed','not accepted','pending','awaiting confirmation']},
 call:{positive:['confirmed','yes'],negative:['declined','cannot attend','cancelled'],waiting:['not confirmed','no','pending','awaiting confirmation','no answer','callback requested'],progress:['reschedule requested']},
 readiness:{positive:['ready'],negative:['at risk','conflicting evidence'],waiting:['needs attention','awaiting approval','unverified'],neutral:['outcome recorded']},
 conflict:{negative:['conflicting evidence']},
 invited:{positive:['yes','invited'],decision:['pm will decide'],neutral:['no','not invited']},
 last_followup:{positive:['confirmed'],negative:['declined','declined / cannot attend','cannot attend'],waiting:['dnp / no answer','no answer','dnp','callback requested'],progress:['reschedule requested','rescheduled']},
 followup_state:{positive:['confirmed','completed'],negative:['cancelled','canceled','declined','exhausted','overdue'],waiting:['pending','due today','awaiting confirmation','callback requested'],progress:['upcoming callback','scheduled','in progress','rescheduled'],decision:['escalated','review required']}
}
const normalized=(value:unknown)=>typeof value==='string'?value.trim().toLowerCase().replaceAll('_',' ').replace(/\s+/g,' '):''
export function meetingStatusTone(field:string,value:unknown):StatusTone|null{
 const map=fields[field==='sdr_update'?'last_followup':field==='prospect_rsvp'||field==='client_rsvp'?'rsvp':field],v=normalized(value)
 if(!map||!v)return null
 for(const [tone,labels] of Object.entries(map))if(labels.includes(v))return tone as StatusTone
 return 'neutral'
}
/** Blend against the actual OG paper surface; preserve semantic hues independently of the accent. */
export function semanticPalette(paper:string,text:string,dark:boolean){
 const colors={} as Record<StatusTone,{backgroundColor:string;color:string;borderColor:string}>
 for(const [tone,seed] of Object.entries(statusSeeds) as [StatusTone,string][]){
  let weight=dark?.18:.10
  let bg=blend(paper,seed,weight)
  const ink=contrast('#ffffff',paper)>contrast('#000000',paper)?'#ffffff':'#000000'
  while(contrast(ink,bg)<4.6&&weight>.01){weight-=.01;bg=blend(paper,seed,weight)}
  let fg=blend(text,seed,.28)
  for(let i=0;i<100&&contrast(fg,bg)<4.6;i++)fg=blend(fg,ink,.08)
  if(contrast(fg,bg)<4.5)fg=contrast('#ffffff',bg)>=contrast('#000000',bg)?'#ffffff':'#000000'
  colors[tone]={backgroundColor:bg,color:fg,borderColor:blend(paper,seed,dark?.32:.24)}
 }
 return colors
}
export type RegisterLayout={order:string[];hidden:string[];widths:Record<string,number>;pinned?:string[]}
export function normalizeRegisterLayout(keys:readonly string[],initialHidden:readonly string[],raw:unknown):RegisterLayout{
 const p=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Partial<RegisterLayout>:{}
 const allowed=new Set(keys)
 const valid=(x:unknown)=>typeof x==='string'&&allowed.has(x)
 const order=[...new Set((Array.isArray(p.order)?p.order:[]).filter(valid))]
 for(const key of keys)if(!order.includes(key))order.push(key)
 const previouslyKnown=new Set(Array.isArray(p.order)?p.order.filter(valid):keys)
 const hidden=[...new Set((Array.isArray(p.hidden)?[...p.hidden,...initialHidden.filter(k=>!previouslyKnown.has(k))]:initialHidden).filter(k=>valid(k)&&k!==keys[0]))]
 const widths:Record<string,number>={}
 for(const key of keys){const n=p.widths?.[key];if(typeof n==='number'&&Number.isFinite(n))widths[key]=Math.max(80,Math.min(460,n))}
 const pinned=Array.isArray(p.pinned)?[...new Set(p.pinned.filter(k=>valid(k)&&!hidden.includes(k)))].slice(0,3):undefined
 return {order,hidden,widths,...(pinned?{pinned}:{})}
}
export function moveRegisterColumn(order:readonly string[],from:string,to:string):string[]{
 const next=[...order],i=next.indexOf(from),j=next.indexOf(to)
 if(i<0||j<0||i===j)return next
 next.splice(i,1);next.splice(j,0,from)
 return next
}

/** A maximum of three visible pinned columns; preserve relative order within each group. */
export function pinRegisterColumns(order:readonly string[],pinned:readonly string[]):string[]{
 const keys=new Set(pinned)
 return [...order.filter(k=>keys.has(k)),...order.filter(k=>!keys.has(k))]
}
/** Escape formula-leading cells, including spreadsheet parsers that ignore whitespace. */
export function registerCsv(columns:readonly {key:string;label:string}[],rows:readonly Record<string,string|number|null>[]):string{
 const cell=(value:unknown)=>{
  let s=value==null?'':String(value)
  if(typeof value==='string'&&(/^[\s\uFEFF]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s)))s="'"+s
  return '"'+s.replace(/"/g,'""')+'"'
 }
 return [columns.map(c=>cell(c.label)).join(','),...rows.map(row=>columns.map(c=>cell(row[c.key])).join(','))].join('\r\n')
}


/** Columns a table may download. exportable:false (prospect contact details, recordings) never leaves the browser. */
export function exportableColumns<C extends {exportable?:boolean}>(columns:readonly C[]):C[]{return columns.filter(c=>c.exportable!==false)}
/** Export a caller-supplied authorized, filtered snapshot in its current column and row order. */
export function registerSnapshotCsv<T>(columns:readonly {key:string;label:string}[],rows:readonly T[],get:(row:T,key:string)=>string|number|null|undefined):string{
 return registerCsv(columns,rows.map(row=>Object.fromEntries(columns.map(c=>[c.key,get(row,c.key)??null]))))
}
export function registerExportFilename(title:string,day:string,truncated=false):string{
 const slug=title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80).replace(/-+$/,'')||'table'
 return 'lynx-'+slug+'-'+day+(truncated?'-partial':'')+'.csv'
}
