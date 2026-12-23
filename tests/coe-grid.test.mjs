import test from 'node:test'
import assert from 'node:assert/strict'
import {colLetter,cellName,rectOf,inRect,rectToTsv,parseTsv,pasteBlock,clearRect,fillDownRect,fillRightRect,rectStats,moveColumn} from '../src/features/operations/coe-grid-model.ts'

const sheet=()=>({name:'RAW_DATA',headers:['Company','Website','Rows','Source'],rows:[['Acme','acme.com','10','COE Master'],['Beta','beta.com','5','Seamless API'],['Cy','cy.com','','COE Master']]})
const ALL=[0,1,2],COLS=[3,0,1,2]

test('column letters and cell names like Excel',()=>{
 assert.deepEqual([0,1,25,26,27,51,52,701,702].map(colLetter),['A','B','Z','AA','AB','AZ','BA','ZZ','AAA'])
 assert.equal(cellName({r:0,c:0}),'A1');assert.equal(cellName({r:9,c:27}),'AB10')
 const x=rectOf({r:2,c:3},{r:0,c:1});assert.deepEqual(x,{r0:0,c0:1,r1:2,c1:3});assert.ok(inRect(x,1,2));assert.ok(!inRect(x,1,0))
})

test('copy and paste round-trip through Excel-style TSV, quotes and tabs included',()=>{
 const s=sheet();s.rows[0][0]='Acme "Pumps"\tInc'
 const tsv=rectToTsv(s,ALL,COLS,{r0:0,c0:1,r1:1,c1:2})
 assert.equal(tsv,'"Acme ""Pumps""\tInc"\tacme.com\nBeta\tbeta.com')
 assert.deepEqual(parseTsv(tsv),[['Acme "Pumps"\tInc','acme.com'],['Beta','beta.com']])
 assert.deepEqual(parseTsv('a\tb\r\nc\td\r\n'),[['a','b'],['c','d']])
 assert.deepEqual(parseTsv('"multi\nline"\tx'),[['multi\nline','x']])
 assert.deepEqual(parseTsv(''),[])
})

test('paste writes in view order, adds rows at the bottom and drops extra columns',()=>{
 const r=pasteBlock(sheet(),[2,0,1],COLS,{r:2,c:2},[['Zed co','zed.com','x'],['New','new.com']])
 assert.equal(r.sheet.rows[1][1],'Zed co','view row 2 is data row 1; view column 2 is Website');assert.equal(r.sheet.rows[1][2],'zed.com')
 assert.equal(r.added,1);assert.deepEqual(r.sheet.rows[3],['','New','new.com',''])
 assert.deepEqual(r.rows,[2,0,1,3]);assert.equal(r.written,4,'"x" falls past the last view column and is dropped')
})

test('clear, fill down (Ctrl+D) and fill right (Ctrl+R) over a selection',()=>{
 const c=clearRect(sheet(),ALL,COLS,{r0:0,c0:1,r1:1,c1:1});assert.deepEqual(c.rows.map(r=>r[0]),['','','Cy'])
 const d=fillDownRect(sheet(),ALL,COLS,{r0:0,c0:2,r1:2,c1:2});assert.deepEqual(d.rows.map(r=>r[1]),['acme.com','acme.com','acme.com'])
 const d1=fillDownRect(sheet(),ALL,COLS,{r0:2,c0:3,r1:2,c1:3});assert.equal(d1.rows[2][2],'5','one row: take the row above')
 const top=sheet();assert.equal(fillDownRect(top,ALL,COLS,{r0:0,c0:0,r1:0,c1:0}),top,'nothing above the first row')
 const rgt=fillRightRect(sheet(),ALL,COLS,{r0:0,c0:1,r1:0,c1:2});assert.equal(rgt.rows[0][1],'Acme')
 const r1=fillRightRect(sheet(),ALL,COLS,{r0:1,c0:2,r1:1,c1:2});assert.equal(r1.rows[1][1],'Beta','one column: take the column to the left')
})

test('status bar numbers and column moves',()=>{
 assert.deepEqual(rectStats(sheet(),ALL,COLS,{r0:0,c0:3,r1:2,c1:3}),{cells:3,filled:2,numbers:2,sum:15})
 assert.deepEqual(rectStats(sheet(),ALL,COLS,{r0:0,c0:0,r1:1,c1:1}),{cells:4,filled:4,numbers:0,sum:0})
 assert.deepEqual(moveColumn([3,0,1,2],0,3),[0,1,2,3]);assert.deepEqual(moveColumn([3,0,1,2],2,0),[1,3,0,2])
})

import {insertRows,duplicateRows,filteredRows} from '../src/features/operations/coe-grid-model.ts'

test('insert and duplicate rows keep unticked rows attached to their data',()=>{
 const s={sheet:sheet(),excluded:new Set([2])}
 const ins=insertRows(s,1,2);assert.equal(ins.sheet.rows.length,5);assert.deepEqual(ins.sheet.rows[1],['','','','']);assert.deepEqual([...ins.excluded],[4]);assert.equal(ins.sheet.rows[4][0],'Cy')
 const end=insertRows(s,3,1);assert.equal(end.sheet.rows.length,4);assert.deepEqual([...end.excluded],[2])
 const dup=duplicateRows(s,[0,1]);assert.deepEqual(dup.sheet.rows.map(r=>r[0]),['Acme','Beta','Acme','Beta','Cy']);assert.deepEqual([...dup.excluded],[4])
 dup.sheet.rows[2][0]='changed';assert.equal(dup.sheet.rows[0][0],'Acme','copies are independent')
})

test('column filters combine with AND; blanks, non-blanks, duplicates, contains and Ours/Seamless labels',()=>{
 const s=sheet();s.rows.push(['Acme','acme.com','','Seamless API'])
 assert.deepEqual(filteredRows(s,[{col:2,kind:'blank'}]),[2,3])
 assert.deepEqual(filteredRows(s,[{col:2,kind:'notblank'}]),[0,1])
 assert.deepEqual(filteredRows(s,[{col:0,kind:'duplicate'}]),[0,3])
 assert.deepEqual(filteredRows(s,[{col:0,kind:'duplicate'},{col:3,kind:'contains',value:'seamless'}]),[3])
 assert.deepEqual(filteredRows(s,[{col:3,kind:'contains',value:'ours'}],'',{'COE Master':'Ours'}),[0,2])
 assert.deepEqual(filteredRows(s,[],'beta'),[1]);assert.deepEqual(filteredRows(s,[]),[0,1,2,3])
})

import {transformRect,deleteRows,cellIssue,readColumnPrefs,orderFromPrefs,parseClipboard,blockWithHeaders,duplicatesOn} from '../src/features/operations/coe-grid-model.ts'

test('text tools change only the selected cells and count what changed',()=>{
 const sheet={name:'S',headers:['Name','Website'],rows:[['  ada   LOVELACE ','https://WWW.acme.com/x'],['Bo','not a site']]}
 const trimmed=transformRect(sheet,[0,1],[0,1],{r0:0,c0:0,r1:1,c1:0},'trim')
 assert.equal(trimmed.count,1);assert.equal(trimmed.sheet.rows[0][0],'ada LOVELACE');assert.equal(sheet.rows[0][0],'  ada   LOVELACE ','the original is not changed')
 assert.equal(transformRect(trimmed.sheet,[0,1],[0,1],{r0:0,c0:0,r1:0,c1:0},'proper').sheet.rows[0][0],'Ada Lovelace')
 const sites=transformRect(sheet,[0,1],[0,1],{r0:0,c0:1,r1:1,c1:1},'domain')
 assert.deepEqual(sites.sheet.rows.map(r=>r[1]),['acme.com','not a site'],'an unreadable website stays as typed')
})
test('deleting rows keeps excluded rows on their own data',()=>{
 const s=deleteRows({sheet:{name:'S',headers:['A'],rows:[['a'],['b'],['c'],['d']]},excluded:new Set([0,3])},new Set([0,1]))
 assert.deepEqual(s.sheet.rows,[['c'],['d']]);assert.deepEqual([...s.excluded],[1])
})
test('cell checks: email, website and phone, including digits lost by Excel',()=>{
 assert.equal(cellIssue('Email 1','a@b.com'),'');assert.ok(cellIssue('Email 1','a@b'));assert.equal(cellIssue('Email 1',''),'')
 assert.equal(cellIssue('Email 1 Validation','valid'),'','only the address column is an address')
 assert.equal(cellIssue('Website','acme.com'),'');assert.ok(cellIssue('Website','not a site'))
 assert.equal(cellIssue('Contact Phone 1','+1 (312) 555-0101 x22'),'');assert.ok(cellIssue('Contact Phone 1','3.12556E+9'));assert.ok(cellIssue('Contact Phone 1','12345'))
 assert.equal(cellIssue('Contact Phone 1 Type','mobile'),'')
})
test('personal column layout: unknown columns keep a place and bad stored values are ignored',()=>{
 assert.equal(readColumnPrefs('x'),null)
 const p=readColumnPrefs({order:['C','A','Gone',7],hidden:['B'],widths:{A:120,B:9,C:'x'},frozen:9})
 assert.deepEqual(p,{order:['C','A','Gone'],hidden:['B'],widths:{A:120},frozen:1})
 assert.deepEqual(orderFromPrefs(['A','B','C','D'],[0,1,2,3],p),[2,0,1,3])
 assert.deepEqual(orderFromPrefs(['A','B'],[1,0],null),[1,0])
})
test('paste from ChatGPT: a Markdown table loses its rule line; named headers map to this list',()=>{
 const block=parseClipboard('| Company | Email |\n|---|:---:|\n| Acme | a@acme.com |\n')
 assert.deepEqual(block,[['Company','Email'],['Acme','a@acme.com']])
 const named=blockWithHeaders(['Company Name','Website','Email 1'],block)
 assert.deepEqual(named,{name:'',headers:['Company Name','Email 1'],rows:[['Acme','a@acme.com']]})
 assert.equal(blockWithHeaders(['Company Name','Website'],[['Acme','acme.com'],['Beta','beta.com']]),null,'ordinary data is not read as a header')
 assert.deepEqual(parseClipboard('a\tb\nc\td'),[['a','b'],['c','d']])
})
test('duplicates on chosen columns: websites match by domain; blanks and excluded rows do not count',()=>{
 const sheet={name:'S',headers:['Company','Website'],rows:[['A','acme.com'],['B','https://www.ACME.com/'],['C',''],['D',''],['E','acme.com']]}
 const d=duplicatesOn(sheet,[1]);assert.deepEqual([...d.all].sort(),[0,1,4]);assert.deepEqual(d.later,[1,4])
 assert.deepEqual(duplicatesOn(sheet,[1],new Set([0])).later,[4])
 assert.deepEqual(duplicatesOn(sheet,[]).later,[])
})
