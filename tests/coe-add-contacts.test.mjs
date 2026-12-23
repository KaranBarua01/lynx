import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import {detectMapping,mappedRows,contactIdentity,checkEligibility,appendContacts,destinationKeys,rawDomains,FILE_SOURCE} from '../src/features/operations/coe-add-contacts-model.ts'
import {CONTACT_RAW_HEADERS as H,readSheet,sheetNames} from '../src/features/operations/coe-cleaner-model.ts'

const raw=o=>H.map(h=>o[h]??'')
test('file columns map to the RAW layout by name and common aliases; Source defaults to File Import',()=>{
 const sheet={name:'x',headers:['Email Address','Job Title','Company','First','Surname','Domain','Phone','Source'],rows:[['a@x.com','Buyer','Acme','Ann','Lee','https://www.acme.com/','+1 555','Seamless API'],['b@x.com','','Acme','Bo','','acme.com','',''],['','','','','','','','']]}
 const m=detectMapping(sheet.headers)
 assert.equal(m[H.indexOf('Email 1')],0);assert.equal(m[H.indexOf('Title')],1);assert.equal(m[H.indexOf('Company Name')],2);assert.equal(m[H.indexOf('Last Name')],4);assert.equal(m[H.indexOf('Contact Phone 1')],6)
 assert.equal(m[H.indexOf('Email 2')],-1)
 const rows=mappedRows(sheet,m)
 assert.equal(rows.length,2,'blank rows dropped')
 assert.deepEqual([rows[0][H.indexOf('Source')],rows[1][H.indexOf('Source')]],['Seamless API',FILE_SOURCE])
})
test('identity is the email, else name at the website',()=>{
 assert.equal(contactIdentity(H,raw({'Email 1':' A@X.com '})),'e:a@x.com')
 assert.equal(contactIdentity(H,raw({'First Name':'Ann','Last Name':'Lee',Website:'https://www.Acme.com/x'})),'n:ann|lee|acme.com')
 assert.equal(contactIdentity(H,raw({Title:'Buyer'})),'')
})
test('eligibility: every reason kept per row, headline totals never overlap',()=>{
 const rows=[
  raw({'Email 1':'qbo@x.com',Website:'dnp.com','Contact Phone 1':'1'}),   // qbo + dnp -> counted as qbo
  raw({'Email 1':'d@dnp.com',Website:'dnp.com','Contact Phone 1':'1'}),   // dnp
  raw({'Email 1':'in@list.com','Contact Phone 1':'1'}),                  // already in the destination
  raw({'Email 1':'ok@x.com'}),
  raw({'Email 1':'OK@x.com','Contact Phone 1':'2'}),                     // repeat of the row above
  raw({'Email 1':'bounce@x.com','Contact Phone 1':'5'}),                 // bounced but has a phone: eligible
  raw({'Email 1':'both@x.com','Contact Phone 1':'5'}),                   // bounced and wrong number: unreachable
  raw({'First Name':'No','Last Name':'Way'})                            // nothing to reach
 ]
 const r=checkEligibility(rows,{qbo:new Set(['qbo@x.com']),wrongNumber:new Set(['both@x.com']),bounced:new Set(['bounce@x.com','both@x.com']),dnpDomains:new Set(['dnp.com']),destination:new Set(['e:in@list.com'])})
 assert.deepEqual(r.rows.map(x=>x.reasons),[['qbo','dnp'],['dnp'],['duplicate'],[],['repeat'],['bounced'],['wrong-number','bounced','unreachable'],['unreachable']])
 assert.deepEqual(r.totals,{original:8,qbo:1,dnp:1,duplicate:1,repeat:1,unreachable:2,eligible:2})
 const t=r.totals;assert.equal(t.qbo+t.dnp+t.duplicate+t.repeat+t.unreachable+t.eligible,t.original)
})
test('append keeps the list column order, adds missing RAW columns and is idempotent',()=>{
 const dest={name:'RAW_DATA',headers:['Source','Email 1','First Name'],rows:[['COE Master','in@list.com','In']]}
 const add=[raw({'Email 1':'new@x.com','First Name':'New',Source:'Seamless API',Title:'Buyer'}),raw({'Email 1':'IN@list.com'})]
 const once=appendContacts(dest,add)
 assert.deepEqual([once.added,once.alreadyPresent],[1,1])
 assert.deepEqual(once.sheet.headers.slice(0,3),['Source','Email 1','First Name'])
 assert.equal(once.sheet.headers.length,H.length)
 const row=once.sheet.rows[1];assert.deepEqual([row[0],row[1],row[2],row[once.sheet.headers.indexOf('Title')]],['Seamless API','new@x.com','New','Buyer'])
 const twice=appendContacts(once.sheet,add)
 assert.deepEqual([twice.added,twice.alreadyPresent,twice.sheet.rows.length],[0,2,2])
 assert.deepEqual([...destinationKeys(twice.sheet)].sort(),['e:in@list.com','e:new@x.com'])
 assert.deepEqual(rawDomains([raw({Website:'https://www.A.com'}),raw({Website:'a.com'}),raw({})]),['a.com'])
})
test('workbook sheet choice',()=>{
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Email'],['a@x.com']]),'Summary');XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Email'],['b@x.com'],['c@x.com']]),'Contacts')
 const bytes=new Uint8Array(XLSX.write(wb,{type:'array',bookType:'xlsx'}))
 assert.deepEqual(sheetNames(bytes,'f.xlsx'),['Summary','Contacts'])
 assert.equal(readSheet(bytes,'f.xlsx').rows.length,1)
 assert.equal(readSheet(bytes,'f.xlsx','Contacts').rows.length,2)
})
