import test from 'node:test'
import assert from 'node:assert/strict'
import {CONTACT_RAW_HEADERS as H,contactsKey,sortSheet,qualityFlags,sheetToXlsx,readSheet} from '../src/features/operations/coe-cleaner-model.ts'
import {checkEligibility,appendContacts,destinationKeys,mappedRows,detectMapping} from '../src/features/operations/coe-add-contacts-model.ts'
import {planLookup,applyLookup} from '../src/features/operations/coe-lookup-model.ts'
import {filteredRows,pasteBlock,parseTsv} from '../src/features/operations/coe-grid-model.ts'

// Spec section 30: lists of 10,000 contacts stay usable. Budgets are generous for CI machines;
// the point is to catch anything quadratic.
const N=10000
const row=k=>H.map(h=>({'First Name':'P'+k,'Last Name':'Example','Title':'Buyer '+(k%7),'Company Name':'Co '+(k%500),'Website':'co'+(k%500)+'.example','Email 1':'p'+k+'@co'+(k%500)+'.example','Contact Phone 1':'+1 555 '+String(k).padStart(7,'0'),'Source':k%3?'COE Master':'Seamless API'})[h]??'')
const sheet={name:'RAW_DATA',headers:[...H],rows:Array.from({length:N},(_,k)=>row(k))}
const time=(label,budget,fn)=>{const t=performance.now();const out=fn();const ms=performance.now()-t;assert.ok(ms<budget,label+' took '+ms.toFixed(0)+' ms (budget '+budget+' ms)');return out}

test('10,000 contacts: list operations stay within budget',()=>{
 time('contactsKey (autosave change check)',400,()=>contactsKey(sheet.headers,sheet.rows,new Set([1,2,3])))
 time('qualityFlags',400,()=>qualityFlags(sheet,new Set()))
 time('filteredRows with search',400,()=>filteredRows(sheet,[{col:H.indexOf('Source'),kind:'contains',value:'Seamless'}],'buyer 3',{}))
 time('sortSheet',600,()=>sortSheet({sheet,excluded:new Set([5])},H.indexOf('Company Name'),1))
 const block=parseTsv(Array.from({length:2000},(_,i)=>'X'+i+'\tY'+i).join('\n'))
 time('paste 2,000 rows',400,()=>pasteBlock(sheet,sheet.rows.map((_,i)=>i),H.map((_,i)=>i),{r:0,c:0},block))
})
test('10,000 contacts: Add Contacts eligibility and append, and a 10,000-row Lookup',()=>{
 const facts={qbo:new Set(['p1@co1.example']),wrongNumber:new Set(),bounced:new Set(),dnpDomains:new Set(['co7.example']),destination:time('destinationKeys',400,()=>destinationKeys(sheet))}
 const incoming=Array.from({length:N},(_,k)=>row(k+N/2))
 const r=time('checkEligibility',600,()=>checkEligibility(incoming,facts))
 assert.equal(r.totals.original,N)
 assert.equal(r.rows.filter(x=>x.reasons.includes('duplicate')).length,N/2,'the overlapping half is already in the list')
 const a=time('appendContacts',800,()=>appendContacts(sheet,incoming.filter((_,i)=>r.rows[i].eligible)))
 assert.equal(a.sheet.rows.length,N+r.totals.eligible)
 const source={name:'S',headers:['email','job_title'],rows:Array.from({length:N},(_,k)=>['p'+k+'@co'+(k%500)+'.example','Director'])}
 const plan=time('planLookup',600,()=>planLookup({dest:sheet,destKey:H.indexOf('Email 1'),source,sourceKey:0,pairs:[{from:1,to:'Title'}],method:'email',overwrite:true}))
 assert.equal(plan.stats.matched,N)
 time('applyLookup',600,()=>applyLookup(sheet,plan))
})
test('10,000 contacts: XLSX export and re-import for file upload',()=>{
 const bytes=time('sheetToXlsx',4000,()=>sheetToXlsx(sheet))
 const back=time('readSheet',4000,()=>readSheet(bytes,'big.xlsx'))
 assert.equal(back.rows.length,N)
 assert.equal(time('mappedRows',600,()=>mappedRows(back,detectMapping(back.headers))).length,N)
 assert.ok(JSON.stringify({headers:sheet.headers,rows:sheet.rows}).length<8*1024*1024,'a 10,000-row list fits the 8 MB save limit')
})
