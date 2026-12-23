import {normalizeDomain,type Cell,type Sheet} from './coe-cleaner-model.ts'

/** Spreadsheet selection helpers for the COE grid. Positions are in view space: `rows` maps a
 * view row to its data row (after filtering and sorting) and `cols` maps a view column to its
 * data column (after reordering). Every edit returns a new sheet. */
export type Pos={r:number;c:number}
export type Rect={r0:number;c0:number;r1:number;c1:number}
export const rectOf=(a:Pos,b:Pos):Rect=>({r0:Math.min(a.r,b.r),c0:Math.min(a.c,b.c),r1:Math.max(a.r,b.r),c1:Math.max(a.c,b.c)})
export const inRect=(x:Rect,r:number,c:number)=>r>=x.r0&&r<=x.r1&&c>=x.c0&&c<=x.c1
export const rectSize=(x:Rect)=>(x.r1-x.r0+1)*(x.c1-x.c0+1)
const text=(v:Cell|undefined)=>String(v??'')

export function colLetter(i:number):string{let n=i+1,s='';while(n>0){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=Math.floor((n-1)/26)}return s}
export const cellName=(p:Pos)=>colLetter(p.c)+(p.r+1)

/** Tab-separated text the way Excel and Google Sheets copy it: cells holding tabs, newlines or
 * quotes are quoted, with quotes doubled. */
export function rectToTsv(sheet:Sheet,rows:readonly number[],cols:readonly number[],x:Rect):string{
 const q=(v:string)=>/[\t\n\r"]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v
 const out:string[]=[]
 for(let r=x.r0;r<=x.r1;r++){const row=sheet.rows[rows[r]]||[];const line:string[]=[];for(let c=x.c0;c<=x.c1;c++)line.push(q(text(row[cols[c]])));out.push(line.join('\t'))}
 return out.join('\n')
}
export function parseTsv(input:string):string[][]{
 const s=String(input??'').replace(/\r\n?/g,'\n').replace(/\n$/,'')
 const out:string[][]=[];let row:string[]=[],cell='',i=0,quoted=false
 while(i<s.length){
  const ch=s[i]
  if(quoted){if(ch==='"'&&s[i+1]==='"'){cell+='"';i+=2;continue}if(ch==='"'){quoted=false;i++;continue}cell+=ch;i++;continue}
  if(ch==='"'&&cell===''){quoted=true;i++;continue}
  if(ch==='\t'){row.push(cell);cell='';i++;continue}
  if(ch==='\n'){row.push(cell);out.push(row);row=[];cell='';i++;continue}
  cell+=ch;i++
 }
 row.push(cell);out.push(row)
 return s===''?[]:out
}
/** Write a block at a view position. Rows past the end of the view are added as new data rows;
 * columns past the last view column are dropped. */
export function pasteBlock(sheet:Sheet,rows:readonly number[],cols:readonly number[],at:Pos,block:string[][]):{sheet:Sheet;rows:number[];added:number;written:number}{
 const data=sheet.rows.map(r=>r.slice()),view=[...rows];let added=0,written=0
 block.forEach((line,i)=>{
  let vr=at.r+i
  if(vr>=view.length){data.push(sheet.headers.map(()=>''));view.push(data.length-1);added++;vr=view.length-1}
  line.forEach((v,j)=>{const vc=at.c+j;if(vc>=cols.length)return;data[view[vr]][cols[vc]]=v;written++})
 })
 return {sheet:{...sheet,rows:data},rows:view,added,written}
}
export function clearRect(sheet:Sheet,rows:readonly number[],cols:readonly number[],x:Rect):Sheet{
 const data=sheet.rows.slice()
 for(let r=x.r0;r<=x.r1;r++){const d=rows[r];if(d==null)continue;const row=data[d].slice();for(let c=x.c0;c<=x.c1;c++)row[cols[c]]='';data[d]=row}
 return {...sheet,rows:data}
}
/** Ctrl+D: the top row of the selection is copied down through it; a one-row selection takes the row above. */
export function fillDownRect(sheet:Sheet,rows:readonly number[],cols:readonly number[],x:Rect):Sheet{
 const src=x.r0===x.r1?x.r0-1:x.r0
 if(src<0)return sheet
 const data=sheet.rows.slice(),from=sheet.rows[rows[src]]
 for(let r=src+1;r<=x.r1;r++){const d=rows[r];const row=data[d].slice();for(let c=x.c0;c<=x.c1;c++)row[cols[c]]=from[cols[c]];data[d]=row}
 return {...sheet,rows:data}
}
/** Ctrl+R: the left column of the selection is copied right through it; a one-column selection takes the column to its left. */
export function fillRightRect(sheet:Sheet,rows:readonly number[],cols:readonly number[],x:Rect):Sheet{
 const src=x.c0===x.c1?x.c0-1:x.c0
 if(src<0)return sheet
 const data=sheet.rows.slice()
 for(let r=x.r0;r<=x.r1;r++){const d=rows[r];const row=data[d].slice();for(let c=src+1;c<=x.c1;c++)row[cols[c]]=row[cols[src]];data[d]=row}
 return {...sheet,rows:data}
}
/** What the status bar shows for a selection. */
export function rectStats(sheet:Sheet,rows:readonly number[],cols:readonly number[],x:Rect):{cells:number;filled:number;numbers:number;sum:number}{
 let filled=0,numbers=0,sum=0
 for(let r=x.r0;r<=x.r1;r++)for(let c=x.c0;c<=x.c1;c++){const v=text(sheet.rows[rows[r]]?.[cols[c]]).trim();if(!v)continue;filled++;const n=Number(v.replace(/,/g,''));if(/^-?[\d,]*\.?\d+$/.test(v)&&Number.isFinite(n)){numbers++;sum+=n}}
 return {cells:rectSize(x),filled,numbers,sum}
}
/** Move a column in the view order (drag a header onto another). */
export function moveColumn(order:readonly number[],from:number,to:number):number[]{const out=[...order];const [c]=out.splice(from,1);out.splice(to,0,c);return out}

/* Row operations keep unticked (excluded) rows attached to their data. */
export type GridState={sheet:Sheet;excluded:Set<number>}
/** Insert `count` blank rows before data row `at` (at = rows.length appends). */
export function insertRows(s:GridState,at:number,count=1):GridState{
 const blank=()=>s.sheet.headers.map(()=>'' as Cell)
 const rows=[...s.sheet.rows.slice(0,at),...Array.from({length:count},blank),...s.sheet.rows.slice(at)]
 return {sheet:{...s.sheet,rows},excluded:new Set([...s.excluded].map(i=>i>=at?i+count:i))}
}
/** Copies of the given data rows, placed right after the last of them, in the same order. */
export function duplicateRows(s:GridState,dataRows:readonly number[]):GridState{
 if(!dataRows.length)return s
 const sorted=[...new Set(dataRows)].sort((a,b)=>a-b),at=sorted[sorted.length-1]+1
 const copies=sorted.map(i=>s.sheet.rows[i].slice())
 const rows=[...s.sheet.rows.slice(0,at),...copies,...s.sheet.rows.slice(at)]
 return {sheet:{...s.sheet,rows},excluded:new Set([...s.excluded].map(i=>i>=at?i+copies.length:i))}
}
export type ColumnFilter={col:number;kind:'contains'|'equals'|'blank'|'notblank'|'duplicate';value?:string}
/** Rows passing every filter (AND) and the global search. Filtering never changes the list itself. */
export function filteredRows(sheet:Sheet,filters:readonly ColumnFilter[],query='',labels:Record<string,string>={}):number[]{
 const q=query.trim().toLowerCase()
 const seen=(v:Cell|undefined)=>{const t=text(v).trim();return (t+' '+(labels[t]??'')).toLowerCase()}
 const dupes=new Map<number,Set<number>>()
 for(const f of filters)if(f.kind==='duplicate'&&!dupes.has(f.col)){const counts=new Map<string,number>();sheet.rows.forEach(r=>{const k=text(r[f.col]).trim().toLowerCase();if(k)counts.set(k,(counts.get(k)||0)+1)});dupes.set(f.col,new Set(sheet.rows.map((r,i)=>(counts.get(text(r[f.col]).trim().toLowerCase())||0)>1?i:-1).filter(i=>i>=0)))}
 return sheet.rows.map((_,i)=>i).filter(i=>{
  const row=sheet.rows[i]
  for(const f of filters){const v=text(row[f.col]).trim()
   if(f.kind==='blank'&&v)return false
   if(f.kind==='notblank'&&!v)return false
   if(f.kind==='equals'&&f.value?.trim()&&v.toLowerCase()!==f.value.trim().toLowerCase()&&seen(v).trim()!==(v+' '+f.value).trim().toLowerCase())return false
   if(f.kind==='contains'&&f.value&&!seen(v).includes(f.value.trim().toLowerCase()))return false
   if(f.kind==='duplicate'&&!dupes.get(f.col)?.has(i))return false}
  return !q||row.some(v=>seen(v).includes(q))
 })
}

export type TextOp='trim'|'upper'|'lower'|'proper'|'domain'
const proper=(v:string)=>v.toLowerCase().replace(/(^|[\s\-/&(])(\p{L})/gu,(_,a:string,b:string)=>a+b.toUpperCase())
/** One cell through a text tool. A website that cannot be read as a domain is left as typed. */
export function textOp(v:Cell,op:TextOp):Cell{
 if(typeof v!=='string')return v
 if(op==='trim')return v.replace(/[\u00a0\s]+/g,' ').trim()
 if(op==='upper')return v.toUpperCase()
 if(op==='lower')return v.toLowerCase()
 if(op==='proper')return proper(v)
 return normalizeDomain(v)||v
}
/** Runs a text tool over a selection. `count` is the number of cells that changed. */
export function transformRect(sheet:Sheet,rows:readonly number[],cols:readonly number[],x:Rect,op:TextOp):{sheet:Sheet;count:number}{
 const data=sheet.rows.slice();let count=0
 for(let r=x.r0;r<=x.r1;r++){const d=rows[r];if(d==null)continue;const row=data[d].slice();let hit=false
  for(let c=x.c0;c<=x.c1;c++){const v=row[cols[c]]??'',n=textOp(v,op);if(n!==v){row[cols[c]]=n;count++;hit=true}}
  if(hit)data[d]=row}
 return count?{sheet:{...sheet,rows:data},count}:{sheet,count}
}
/** Removes data rows; the excluded rows keep pointing at the same data. */
export function deleteRows(s:GridState,gone:ReadonlySet<number>):GridState{
 const keep=s.sheet.rows.map((_,i)=>i).filter(i=>!gone.has(i)),map=new Map(keep.map((d,i)=>[d,i]))
 return {sheet:{...s.sheet,rows:keep.map(i=>s.sheet.rows[i])},excluded:new Set([...s.excluded].flatMap(i=>map.has(i)?[map.get(i)!]:[]))}
}

/** What a cell should look like, from its header. Blank cells are the missing-field check's job. */
export function cellIssue(header:string,value:Cell|undefined):string{
 const v=text(value).trim();if(!v)return ''
 if(/^(e-?mail( id| address)?|(primary )?e-?mail\s*\d*)$/i.test(header))return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(v)?'':'This does not look like an email address'
 if(/^(website|domain|company (website|domain)( name)?)$/i.test(header))return normalizeDomain(v)?'':'This website is not recognised'
 if(/phone\s*\d*$/i.test(header)){if(/e\+\d+$/i.test(v))return 'Digits were lost by Excel (scientific notation)';const n=v.replace(/(ext\.?|x)\s*\d+$/i,'').replace(/\D/g,'').length;return n<7||n>15?'A phone number has 7 to 15 digits':''}
 return ''
}

/* Personal column layout, remembered by header name so it survives lists with other columns. */
export type ColumnPrefs={order:string[];hidden:string[];widths:Record<string,number>;frozen:number}
export function readColumnPrefs(raw:unknown):ColumnPrefs|null{
 if(!raw||typeof raw!=='object')return null
 const p=raw as Record<string,unknown>,list=(v:unknown)=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string').slice(0,60):[]
 const widths:Record<string,number>={}
 if(p.widths&&typeof p.widths==='object')for(const [k,v] of Object.entries(p.widths as Record<string,unknown>))if(typeof v==='number'&&v>=48&&v<=640)widths[k]=v
 return {order:list(p.order),hidden:list(p.hidden),widths,frozen:p.frozen===0||p.frozen===2||p.frozen===3?p.frozen:1}
}
/** Preferred order first, then any column the preference does not know, where it was. */
export function orderFromPrefs(headers:readonly string[],base:readonly number[],prefs:ColumnPrefs|null):number[]{
 if(!prefs?.order.length)return [...base]
 const known=prefs.order.map(h=>headers.indexOf(h)).filter((i,n,a)=>i>=0&&a.indexOf(i)===n)
 return [...known,...base.filter(i=>!known.includes(i))]
}

/** Clipboard text as cells: Excel and Google Sheets copies, or a Markdown table as ChatGPT writes one. */
export function parseClipboard(input:string):string[][]{
 const lines=String(input??'').replace(/\r\n?/g,'\n').split('\n').map(l=>l.trim()).filter(Boolean)
 if(lines.length&&lines.every(l=>l.startsWith('|'))){
  const rows=lines.map(l=>l.replace(/^\||\|$/g,'').split('|').map(c=>c.trim()))
  return rows.filter(r=>!r.every(c=>/^:?-{2,}:?$/.test(c)))
 }
 return parseTsv(input)
}
const HEADER_ALIAS:Record<string,string>={companyname:'company',account:'company',accountname:'company',domain:'website',companywebsite:'website',companydomain:'website',url:'website',email:'email1',emailid:'email1',emailaddress:'email1',workemail:'email1',phone:'contactphone1',phonenumber:'contactphone1',mobile:'contactphone1',contactphone:'contactphone1',jobtitle:'title',designation:'title',linkedin:'linkedinurl'}
const headerKey=(h:string)=>{const k=h.toLowerCase().replace(/[^a-z0-9]/g,'');return HEADER_ALIAS[k]??k}
/** A pasted block whose first line names at least two of this list's columns, as rows to add by
 * column name. Null when the first line is ordinary data. */
export function blockWithHeaders(headers:readonly string[],block:readonly string[][]):Sheet|null{
 if(block.length<2)return null
 const own=new Map(headers.map(h=>[headerKey(h),h] as const)),named=block[0].map(h=>h.trim()?own.get(headerKey(h)):undefined)
 if(new Set(named.filter(Boolean)).size<2)return null
 return {name:'',headers:named.map((h,i)=>h??block[0][i]),rows:block.slice(1).map(r=>[...r])}
}
/** Rows repeating the same values on the given columns: every one of them, and all but the first. */
export function duplicatesOn(sheet:Sheet,columns:readonly number[],excluded:ReadonlySet<number>=new Set()):{all:Set<number>;later:number[]}{
 const first=new Map<string,number>(),all=new Set<number>(),later:number[]=[]
 if(!columns.length)return {all,later}
 const site=columns.map(c=>/^(website|domain)$/i.test(sheet.headers[c]||''))
 sheet.rows.forEach((row,i)=>{
  if(excluded.has(i))return
  const parts=columns.map((c,n)=>{const v=text(row[c]).trim().toLowerCase();return site[n]?normalizeDomain(v)||v:v})
  if(parts.every(p=>!p))return
  const key=JSON.stringify(parts),at=first.get(key)
  if(at===undefined)first.set(key,i);else{all.add(at);all.add(i);later.push(i)}
 })
 return {all,later}
}
