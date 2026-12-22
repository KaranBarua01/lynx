import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {employeeDestinations} from '../lynx-og/navigation.ts'

// Normalize checkout line endings only; keep the source assertions exact.
const page=readFileSync(new URL('../pm-workspace/page.tsx',import.meta.url),'utf8').replace(/\r\n/g,'\n')
const shellStyles=readFileSync(new URL('../lynx-og/og.css',import.meta.url),'utf8')

test('PM meeting detail drawer stacks above the OG sticky header',()=>{
 assert.match(shellStyles,/\.og-shell-header\{[^}]*z-index:70/)
 assert.match(page,/import \{createPortal\} from 'react-dom'/)
 assert.match(page,/selected&&createPortal\(<div className="fixed inset-0 z-\[100\]/)
 assert.match(page,/document\.querySelector\('\.og-shell'\)\?\?document\.body/)
 assert.match(page,/className="sticky top-0 z-10 flex items-start justify-between/)
 assert.match(page,/role="dialog" aria-modal="true"/)
})

test('PM drawer locks background scroll and supports escape-to-close',()=>{
 assert.match(page,/document\.body\.style\.overflow='hidden'/)
 assert.match(page,/document\.body\.style\.overflow=previous/)
 assert.match(page,/event\.key==='Escape'/)
 assert.match(page,/overscroll-y-contain/)
})

test('PM toolbar keeps one pair of navigation arrows and an on-demand date popover',()=>{
 assert.match(page,/aria-label="Choose meeting dates"/)
 assert.match(page,/aria-label="Previous meeting period"/)
 assert.match(page,/aria-label="Next meeting period"/)
 assert.match(page,/Custom range/)
 assert.match(page,/Apply range/)
 assert.doesNotMatch(page,/function DateAdjust\(/)
 assert.match(page,/advancedFilters&&/)
 assert.match(page,/sourceSync\?\.sourceDiffers/)
})

test('Response ID and Action are the only horizontally frozen /PM table columns',()=>{
 assert.match(page,/const columns:ColumnKey\[\]=\['id','meeting','client','prospect','prospectPhone','atl','assignedPm','clientInvited','inviteAccepted','followup','outcome',/)
 assert.match(page,/const mandatory=new Set<ColumnKey>\(\['id','meeting','action'\]\)/)
 assert.match(page,/const visibleCols=columns\.filter\(x=>visible\.includes\(x\)\)/)
 assert.match(page,/if\(key==='id'\)return 'sticky left-0 '/)
 assert.match(page,/if\(key==='action'\)return 'sticky right-0 '/)
 assert.match(page,/return ''\n}/)
 assert.match(page,/pinnedColumnClass\(key,true\)/)
 assert.match(page,/pinnedColumnClass\(key\)}/)
 assert.match(page,/aria-label="Meeting table with frozen Response ID and Action columns"/)
 assert.match(page,/min-h-\[500px\] overflow-auto/)
 assert.match(page,/<colgroup>\{visibleCols\.map\(key=><col key=\{key\} style=\{\{width:columnWidths\[key\]\}\}\/>\)\}<\/colgroup>/)
 assert.match(page,/const tableWidth=visibleCols\.reduce\(\(sum,key\)=>sum\+columnWidths\[key\],0\)/)
 assert.match(page,/header\?'bg-\[#f8f9fc\]':'bg-inherit group-hover:bg-indigo-50'/)
 assert.match(page,/key==='meeting'\?'Required':'Frozen'/)
})

test('standard PM/APM identities retain minimal navigation, with COE Ops available only to PMs',()=>{
 for(const role of ['pm','apm']){
  const person={id:'emp-test',name:'Verified PM',role,admin:false,readOnly:false}
  const destinations=employeeDestinations(person,false,false)
  const expected=role==='pm'?['/story/workspace','/PM','/COEOps']:['/story/workspace','/PM']
  assert.deepEqual(destinations.map(d=>d.href),expected)
  // Navigation stays minimal even when an unrelated insights flag is present.
  assert.deepEqual(employeeDestinations(person,false,true).map(d=>d.href),expected)
 }
})

test('owner PM with a separate verified admin grant retains administrative navigation',()=>{
 const destinations=employeeDestinations({id:'owner',name:'Owner',role:'pm',admin:true,readOnly:false},false,false)
 assert.ok(destinations.some(x=>x.href==='/PM'))
 assert.ok(destinations.some(x=>x.href==='/AdminControl'))
 assert.ok(destinations.some(x=>x.href==='/Workspaces'))
})

test('PM/APM profile menu does not offer the legacy workspace selector',()=>{
 const shell=readFileSync(new URL('../lynx-og/shell.tsx',import.meta.url),'utf8')
 assert.match(shell,/\['pm','apm'\]\.includes\(identity\.role\)/)
 assert.match(shell,/!identity\.admin&&!identity\.readOnly\)\?null:<Link to="\/Workspaces">/)
})

test('PM table exposes invitation columns and complete per-attempt follow-up outcome badges',()=>{
 assert.match(page,/clientInvited:'Client invited',inviteAccepted:'Invite accepted'/)
 assert.match(page,/clientInvited:140,inviteAccepted:145/)
 assert.match(page,/followupResults\|\|\[\]/)
 assert.match(page,/Follow-up \{f.number\|\|i\+1\}/)
 assert.match(page,/NO_ANSWER:'DNP \/ No Answer'/)
 assert.match(page,/Confirmed · no next follow-up/)
 assert.match(page,/Prospect confirmed · No additional follow-up is planned/)
 assert.match(page,/Updated by \{f.actor\}/)
 assert.match(page,/ev.type==='SDR_FOLLOWUP_UPDATE'/)
 assert.match(page,/inviteLabel\(selected.meeting.clientInvited\)/)
 assert.match(page,/inviteLabel\(selected.meeting.inviteAccepted\)/)
 assert.match(page,/const previousStorageKey='lynx-pm-visible-columns-v5'/)
 assert.match(page,/const olderStorageKey='lynx-pm-visible-columns-v4'/)
 assert.match(page,/const oldestStorageKey='lynx-pm-visible-columns-v3'/)
 assert.match(page,/prospectPhone:190/)
 assert.match(page,/prospectPhone:'Mobile \/ contact number'/)
 assert.match(page,/const defaults:ColumnKey\[\]=\['id','meeting','client','prospect','prospectPhone'/)
 assert.match(page,/existing===null\?\[\.\.\.allowed,'atl','clientInvited','inviteAccepted','assignedPm','prospectPhone'\]:allowed/)
})

test('ATL/TL/PM/APM meeting grid exposes ATL filter and role-scoped acceptance controls',()=>{
 assert.match(page,/aria-label="Filter ATL"/)
 assert.match(page,/case 'atl'|key==='atl'/)
 assert.match(page,/canUpdateInvite/)
 assert.match(page,/Update Invite Accepted/)
 assert.match(page,/View only: this role cannot modify meeting outcomes/)
 assert.match(page,/const columns:ColumnKey\[\]=\['id','meeting','client','prospect','prospectPhone','atl'/)
})
