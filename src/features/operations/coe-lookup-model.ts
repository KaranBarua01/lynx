import {normalizeDomain,type Cell,type Sheet} from './coe-cleaner-model.ts'

/** Lookup (VLOOKUP-style): fill cells in the list from a source sheet matched on one column.
 * Default: exact normalized match, fill empty cells only, conflicting matches skipped and shown. */
export type MatchMethod='email'|'website'|'text'
export type LookupPair={from:number;to:string}
export type LookupPlan={
 changes:{row:number;col:string;value:Cell}[]
 stats:{total:number;noKey:number;matched:number;unmatched:number;multiple:number;cellsToUpdate:number;protectedCells:number}
 unmatchedRows:number[];conflictRows:number[]
}
const text=(v:Cell|undefined)=>String(v??'').trim()
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export function matchKey(v:Cell|undefined,method:MatchMethod):string{
 const t=text(v)
 if(method==='email'){const e=t.toLowerCase();return EMAIL.test(e)?e:''}
 if(method==='website')return normalizeDomain(t)
 return t.toLowerCase().replace(/\s+/g,' ')
}
/** Best guess of how to match a column, from its name. */
export const methodFor=(header:string):MatchMethod=>/e-?mail/i.test(header)?'email':/website|domain|url|site/i.test(header)?'website':'text'

export function planLookup({dest,destKey,source,sourceKey,pairs,method,overwrite=false}:{dest:Sheet;destKey:number;source:Sheet;sourceKey:number;pairs:LookupPair[];method:MatchMethod;overwrite?:boolean}):LookupPlan{
 const index=new Map<string,number[]>()
 source.rows.forEach((r,i)=>{const k=matchKey(r[sourceKey],method);if(!k)return;const a=index.get(k);if(a)a.push(i);else index.set(k,[i])})
 const stats={total:dest.rows.length,noKey:0,matched:0,unmatched:0,multiple:0,cellsToUpdate:0,protectedCells:0}
 const changes:LookupPlan['changes']=[],unmatchedRows:number[]=[],conflictRows:number[]=[]
 dest.rows.forEach((row,i)=>{
  const k=matchKey(row[destKey],method)
  if(!k){stats.noKey++;return}
  const hits=index.get(k)
  if(!hits){stats.unmatched++;unmatchedRows.push(i);return}
  // Several source rows only conflict when they disagree on a value being returned.
  const values=pairs.map(p=>[...new Set(hits.map(h=>text(source.rows[h][p.from])).filter(Boolean))])
  if(values.some(v=>v.length>1)){stats.multiple++;conflictRows.push(i);return}
  stats.matched++
  pairs.forEach((p,j)=>{
   const value=values[j][0];if(!value)return
   const at=dest.headers.indexOf(p.to),current=at<0?'':text(row[at])
   if(current===value)return
   if(current&&!overwrite){stats.protectedCells++;return}
   changes.push({row:i,col:p.to,value});stats.cellsToUpdate++
  })
 })
 return {changes,stats,unmatchedRows,conflictRows}
}

/** Applies a plan; a target column the list lacks is added at the end. */
export function applyLookup(sheet:Sheet,plan:LookupPlan):Sheet{
 const headers=[...sheet.headers]
 for(const c of plan.changes)if(!headers.includes(c.col))headers.push(c.col)
 const rows=sheet.rows.map(r=>headers.map((_,i)=>i<r.length?r[i]:''))
 for(const c of plan.changes)rows[c.row][headers.indexOf(c.col)]=c.value
 return {...sheet,headers,rows}
}
