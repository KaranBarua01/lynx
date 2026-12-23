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
