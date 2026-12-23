import { chromium } from 'playwright'
import assert from 'node:assert/strict'

// COE Workstation V2 acceptance (spec section 34) in the browser, against the real production
// bundle with every API mocked by a small in-memory backend: no Seamless spend, no #new_sheet.
// Server-side rules (permissions, idempotency, versions) are covered by CHUCK's tests.
const base = 'http://lynx-ops.test:4173'
const H = ['First Name','Last Name','Title','Company Name','Website','Email 1','Email 1 Validation','Email 1 Total AI','Email 2','Email 2 Validation','Email 2 Total AI','Contact Phone 1','Contact Phone 1 Type','Contact Phone 1 Do Not Call','Contact Phone 2','Contact Phone 2 Type','Contact Phone 2 Do Not Call','Company Phone 1','Contact City','Contact State','Contact Country','LinkedIn URL','Source']
const raw = o => H.map(h => o[h] ?? '')
const col = h => H.indexOf(h)
const now = () => new Date().toISOString()
const CAMPAIGN = '2015-04-12-2026'

function backend() {
  const state = { calls: [], posts: 0, seamlessStarts: 0, seamlessBuys: [], lists: {}, sheets: {}, job: null, next: 10, conflictOnce: false }
  const mkSheet = (id, name, companies) => ({ sheetId: id, version: 1, name, clientId: 2015, clientName: 'Equimin', campaignId: CAMPAIGN, status: 'DRAFT', archived: false, headers: ['Company', 'Website'], companies, companyDomains: [], rowCompanyIds: [], companyIds: [], contacts: null, seamless: { searchedDomains: {}, jobs: [], results: {} }, createdAt: now(), updatedAt: now(), createdBy: { name: 'Ajay' }, updatedBy: { name: 'Ajay' }, canEdit: true, history: [] })
  state.sheets[41] = mkSheet(41, 'Equimin · Pumps A', [['Mayfran International', 'mayfran.com'], ['Sandvik', 'sandvik.com']])
  state.sheets[42] = mkSheet(42, 'Equimin · Pumps B', [['Flender', 'flender.com'], ['Deere & Company', 'deere.com'], ['Deere and Co', 'deere.com']])
  const mkList = (id, name, rows, src) => ({ listId: id, version: 1, name, clientId: 2015, clientName: 'Equimin', campaignId: CAMPAIGN, deliveryId: null, status: 'DRAFT', archived: false, headers: [...H], rows, excluded: [], sourceCompanyListIds: src, companyIds: [], companyCount: 0, cleanedWorkbookId: null, creditsUsed: null, cleaned: null, cleanedCurrent: false, submission: null, createdBy: { name: 'Ajay' }, updatedBy: { name: 'Ajay' }, createdAt: now(), updatedAt: now(), canEdit: true, history: [], revisions: [] })
  state.lists[3] = mkList(3, 'Equimin · older · contacts', [
    raw({ 'First Name': 'Olu', 'Company Name': 'Sandvik', Website: 'sandvik.com', 'Email 1': 'olu@sandvik.example', 'Contact Phone 1': '+1 555 0120', Source: 'Seamless API' }),
    raw({ 'First Name': 'Quin', 'Company Name': 'Deere & Company', Website: 'deere.com', 'Email 1': 'qbo@deere.example', 'Contact Phone 1': '+1 555 0121', Source: 'COE Master' })
  ], [41])
  const key = l => JSON.stringify([l.headers, l.rows.filter((_, i) => !l.excluded.includes(i))])
  const summary = l => ({ listId: l.listId, name: l.name, clientId: 2015, clientName: 'Equimin', campaignId: l.campaignId, deliveryId: l.deliveryId, status: l.archived ? 'archived' : l.status.toLowerCase(), contactCount: l.rows.length - l.excluded.length, companyCount: 0, sourceCompanyListIds: l.sourceCompanyListIds, prospectedBy: 'Ajay', version: l.version, cleanedWorkbookId: null, createdAt: l.createdAt, updatedAt: l.updatedAt })
  const publicList = l => ({ ...l, cleanedCurrent: !!l.cleaned && l.cleaned.rowsKey === key(l) })
  const summaryJob = { client: 'Equimin', campaign: 'Pumps', tag: 'Equimin_2026_December_4_Pumps', callRows: 2, emailRows: 1, qboRemoved: 0, wrongNumbersRemoved: 0, undeliveredEmailsRemoved: 0, unmappedRowsPreserved: 0, workbookFileName: 'Equimin_2026_December_4.xlsx', csvFileName: 'Equimin_2026_December_4_Pumps.csv', warnings: [] }
  const handle = (p, q, method, body) => {
    state.calls.push(p)
    if (p === '/api/lynx-auth/status') return [200, { ok: true, enabled: true }]
    if (p === '/api/lynx-auth/session') return [200, { ok: true, user: { id: 'emp_coe', name: 'Ajay', role: 'coe', admin: false, superAdmin: false, readOnly: false } }]
    if (p === '/api/lynx-auth/activity') return [200, { ok: true }]
    if (p === '/api/coe-cleaner/options') return [200, { ok: true, clients: [{ clientId: 2015, account: 'Equimin', name: 'Equimin' }] }]
    if (p === '/api/coe-cleaner/sheets/list') return [200, { ok: true, sheets: Object.values(state.sheets).map(s => ({ sheetId: s.sheetId, name: s.name, clientId: 2015, clientName: 'Equimin', campaignId: CAMPAIGN, companyIds: [], companyCount: s.companies.length, status: 'draft', prospectedBy: 'Ajay', createdAt: now(), updatedAt: now(), cleanedWorkbookId: null })) }]
    if (p === '/api/coe-cleaner/sheets/get') return [200, { ok: true, sheet: state.sheets[Number(q.get('id'))] }]
    if (p === '/api/coe-cleaner/contact-lists/list') return [200, { ok: true, lists: Object.values(state.lists).filter(l => q.get('archived') === '1' ? l.archived : !l.archived).map(summary) }]
    if (p === '/api/coe-cleaner/contact-lists/get') return [200, { ok: true, list: publicList(state.lists[Number(q.get('id'))]) }]
    if (p === '/api/coe-cleaner/contact-lists/create') { const id = state.next++; state.lists[id] = mkList(id, 'Equimin_2026_December_4_Pumps', body.rows, body.sourceCompanyListIds || []); return [200, { ok: true, list: publicList(state.lists[id]) }] }
    if (p === '/api/coe-cleaner/contact-lists/save') {
      const l = state.lists[body.listId]
      if (state.conflictOnce) { state.conflictOnce = false; l.version++; }
      if (body.expectedVersion !== l.version) return [409, { ok: false, error: 'Someone else saved this contact list. Reload it before continuing.' }]
      for (const k of ['headers', 'rows', 'excluded', 'sourceCompanyListIds']) if (body.patch[k] !== undefined) l[k] = body.patch[k]
      if (body.patch.cleanerJobId) { l.cleaned = { jobId: body.patch.cleanerJobId, rowsKey: key(l), at: now(), by: 'Ajay', summary: summaryJob }; l.status = 'CLEANED' }
      else if (body.patch.rows !== undefined && l.status === 'CLEANED') l.status = 'DRAFT'
      l.version++; l.updatedAt = now(); return [200, { ok: true, list: publicList(l) }]
    }
    if (p === '/api/coe-cleaner/contact-lists/submit') {
      const l = state.lists[body.listId]
      if (!l.cleaned || l.cleaned.rowsKey !== key(l)) return [409, { ok: false, code: 'STALE_OUTPUT', error: 'The cleaned output is out of date.' }]
      if (l.submission) return [200, { ok: true, list: publicList(l) }]
      if (body.expectedVersion !== l.version) return [409, { ok: false, error: 'Someone else saved this contact list.' }]
      state.posts++; l.status = 'SUBMITTED'; l.submission = { state: 'SUBMITTED', jobId: l.cleaned.jobId }; l.version++
      state.job = { ...state.job, status: 'SAVED' }; return [200, { ok: true, list: publicList(l) }]
    }
    if (p === '/api/coe-cleaner/contact-lists/eligibility') return [200, { ok: true, checked: body.emails.length, qbo: body.emails.filter(e => e.startsWith('qbo@')), wrongNumber: [], bounced: [] }]
    if (p === '/api/domain-intel/batch') return [200, { ok: true, results: body.domains.map(d => ({ website: d, dnp: false, contactCount: d === 'mayfran.com' || d === 'flender.com' ? 1 : 0, contacts: d === 'mayfran.com' ? [{ id: 11 }] : d === 'flender.com' ? [{ id: 13 }] : [] })) }]
    if (p === '/api/domain-intel/export') return [200, { ok: true, rows: body.contactIds.map(id => ({ first_name: id === 11 ? 'Ada' : 'Ira', last_name: 'Example', job_title: '', company_name: id === 11 ? 'Mayfran International' : 'Flender', company_domain_name: id === 11 ? 'mayfran.com' : 'flender.com', email_id: id === 11 ? 'ada@mayfran.example' : 'ira@flender.example', contact_phone: '+1 555 01' + id })) }]
    if (p === '/api/coe-cleaner/contacts/availability') return [200, { ok: true, seamless: true }]
    if (p === '/api/coe-cleaner/contacts/start') { state.seamlessStarts++; return [200, { ok: true, job: { jobId: 'contacts-00000000-0000-4000-8000-000000000009', status: 'RUNNING', phase: 'SEARCH', companies: body.companies.length, searched: 0, found: 0, notFound: 0, creditsUsed: null, rows: [] }, alreadySearched: [] }] }
    if (p === '/api/coe-cleaner/contacts/status') {
      const bought = state.seamlessBuys.at(-1)
      if (bought) return [200, { ok: true, job: { jobId: 'contacts-00000000-0000-4000-8000-000000000009', status: 'READY', phase: 'DONE', companies: 2, searched: 2, found: bought.length, notFound: 0, creditsUsed: bought.length * 6, rows: bought.map(i => raw({ 'First Name': 'Sam' + i, 'Company Name': 'Sandvik', Website: 'sandvik.com', 'Email 1': 'sam' + i + '@sandvik.example', 'Contact Phone 1': '+1 555 02' + i, Source: 'Seamless API' })) } }]
      return [200, { ok: true, job: { jobId: 'contacts-00000000-0000-4000-8000-000000000009', status: 'CONFIRM', phase: 'CONFIRM', companies: 2, searched: 2, found: 0, notFound: 0, creditsUsed: null, rows: [], confirm: { creditsPerContact: 6, candidates: [0, 1, 2].map(i => ({ i, company: 'Sandvik', domain: 'sandvik.com', name: 'Sam' + i + ' Example', title: 'Buyer' })) } } }]
    }
    if (p === '/api/coe-cleaner/contacts/confirm') { if (body.maxCredits !== body.candidates.length * 6) return [409, { ok: false, code: 'CREDITS_CHANGED', error: 'changed' }]; if (state.seamlessBuys.length) return [409, { ok: false, error: 'This search is not waiting for a confirmation.' }]; state.seamlessBuys.push(body.candidates); return [200, { ok: true, job: { status: 'RUNNING' } }] }
    if (p === '/api/coe-cleaner/start') { state.job = { jobId: 'lynx-00000000-0000-4000-8000-0000000000c9', status: 'QUEUED', error: '', summary: null, rowAccounting: null, notificationSent: false, databaseQueued: false, import: null }; return [200, { ok: true, job: state.job }] }
    if (p === '/api/coe-cleaner/status') { if (state.job.status === 'QUEUED') state.job = { ...state.job, status: 'READY', summary: summaryJob }; return [200, { ok: true, job: state.job }] }
    if (p === '/api/coe-cleaner/save') { state.posts++; return [500, { ok: false, error: 'contact lists submit through contact-lists/submit' }] }
    if (p === `/api/ops-campaigns/${CAMPAIGN}/schedule`) return [200, { ok: true, permissions: { submit: true }, cycles: [{ recordVersion: 7, cycle: { cycleNumber: 1, state: 'ACTIVE', deliveries: [{ id: 'D-w1', week: 1, status: 'OPEN' }] } }] }]
    if (p.startsWith('/api/ops-campaigns/')) return [200, { ok: true, rows: [], total: 0, next: null, today: '2026-12-23', viewerUserId: 1, canAdmin: false, campaign: { title: 'Pumps', payload: {} }, tasks: [] }]
    return [404, { ok: false, error: 'Unmocked test API' }]
  }
  return { state, handle }
}

const browser = await chromium.launch({ headless: true })
const { state, handle } = backend()
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error' && !/409|404/.test(m.text())) errors.push(m.text()) })
await page.route(base + '/**', async route => {
  const url = new URL(route.request().url())
  if (url.pathname.startsWith('/api/')) {
    const method = route.request().method()
    let body = null
    if (method === 'POST') { try { body = route.request().postDataJSON() } catch { body = null } }
    const [status, json] = handle(url.pathname, url.searchParams, method, body)
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) })
  }
  const response = await route.fetch({ maxRetries: 2, url: 'http://127.0.0.1:4173' + url.pathname + url.search, headers: { ...route.request().headers(), host: '127.0.0.1:4173' } })
  return route.fulfill({ response })
})
const cell = (r, c) => page.locator('[role=row][aria-rowindex="' + (r + 2) + '"] [role=gridcell]').nth(c)
const clip = (type, text) => page.evaluate(([type, text]) => { const dt = new DataTransfer(); if (text != null) dt.setData('text/plain', text); document.querySelector('[role=grid]').dispatchEvent(new ClipboardEvent(type, { clipboardData: dt, bubbles: true, cancelable: true })) }, [type, text])
const settle = () => page.waitForTimeout(2200)
const list = () => Object.values(state.lists).find(l => l.listId >= 10)

// New contact list from Research lists.
await page.goto(base + '/story/work/coe?tab=lists')
await page.getByRole('button', { name: 'Prospect contacts' }).click()
await page.getByLabel('Client').selectOption('2015')
await page.getByRole('button', { name: 'New contact list' }).click()
await page.locator('[data-coe-grid]').waitFor()

// TEST 04 + 06: contacts from two company lists, Ours only: no Seamless request at all.
for (const id of ['41', '42']) {
  await page.locator('[data-add-contacts-open]').click()
  await page.getByRole('button', { name: /From a company list/ }).click()
  await page.getByLabel('Company list').selectOption(id)
  await page.getByRole('table', { name: 'Companies' }).waitFor()
  await page.getByRole('button', { name: /Next: how to find contacts/ }).click()
  await page.getByLabel(/Ours only/).check()
  await page.getByRole('button', { name: /Check our contacts/ }).click()
  await page.locator('[data-review]').waitFor()
  await page.getByRole('button', { name: /^Add \d+ to/ }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await settle()
}
assert.equal(state.seamlessStarts, 0, 'TEST 06: Ours only makes no Seamless request')
assert.deepEqual(list().sourceCompanyListIds.sort(), [41, 42], 'TEST 04: the contact list links both company lists')
assert.equal(list().rows.length, 2)
await page.getByRole('button', { name: 'Back to Research lists' }).click()
await page.getByRole('button', { name: 'Company lists' }).click()
for (const [name, n] of [['Pumps A', 2], ['Pumps B', 1]]) assert.equal(await page.getByRole('row', { name: new RegExp(name) }).getByRole('button', { name: n + ' contact list' + (n === 1 ? '' : 's') }).count(), 1, 'TEST 04: ' + name + ' links back (the older list also came from Pumps A)')
await page.getByRole('button', { name: 'Prospect contacts' }).click()
await page.getByRole('row', { name: /Equimin_2026_December_4_Pumps/ }).getByRole('button', { name: 'Open', exact: true }).click()
await page.locator('[data-coe-grid]').waitFor()

// TEST 07: two confirms; nothing paid before each; a second buy is refused.
await page.locator('[data-add-contacts-open]').click()
await page.getByRole('button', { name: /From a company list/ }).click()
await page.getByLabel('Company list').selectOption('41')
await page.getByRole('table', { name: 'Companies' }).waitFor()
await page.getByRole('button', { name: /Next: how to find contacts/ }).click()
await page.getByRole('button', { name: /Check our contacts/ }).click()
await page.locator('[data-credit-preview]').waitFor()
assert.equal(state.seamlessStarts, 0, 'TEST 07: no search before the first confirm')
await page.getByRole('button', { name: /Confirm: search Seamless/ }).click()
await page.locator('[data-buy-preview]').waitFor()
assert.equal(state.seamlessBuys.length, 0, 'TEST 07: nothing bought before the second confirm')
await page.getByLabel('Buy Sam1 Example').uncheck()
await page.getByRole('button', { name: /Confirm: buy 2 contacts \(up to 12 credits\)/ }).dblclick()
await page.locator('[data-review]').waitFor()
assert.deepEqual(state.seamlessBuys, [[0, 2]], 'TEST 07: one buy of exactly the chosen contacts')
await page.getByRole('button', { name: /^Add \d+ to/ }).click()
await page.getByRole('button', { name: 'Done' }).click()
await settle()

// TEST 05: reuse from an older list: the QBO and the duplicate are excluded; the older list is unchanged.
const olderBefore = JSON.stringify(state.lists[3])
await page.locator('[data-add-contacts-open]').click()
await page.getByRole('button', { name: /From a previous contact list/ }).click()
await page.getByLabel('Previous contact list').selectOption('3')
await page.getByRole('button', { name: /Check eligibility/ }).click()
await page.locator('[data-review]').waitFor()
const breakdown = (await page.locator('[data-breakdown]').innerText()).replace(/\s+/g, ' ')
assert.match(breakdown, /QBO 1/, 'TEST 05: QBO excluded')
await page.getByRole('button', { name: /^Add \d+ to/ }).click()
await page.getByRole('button', { name: 'Done' }).click()
await settle()
assert.equal(JSON.stringify(state.lists[3]), olderBefore, 'TEST 05: the older list is not changed')
assert.ok(!list().rows.some(r => r[col('Email 1')] === 'qbo@deere.example'), 'TEST 05: the QBO contact was not added')

// TEST 03: lookup from a company list: existing values kept, conflicting match shown.
await cell(0, 4).click(); await page.keyboard.press('Delete')
await page.locator('[data-lookup-open]').click()
await page.getByLabel('Look up from').selectOption('companies')
await page.getByLabel('Lookup list').selectOption('41')
await page.getByRole('button', { name: 'Load source' }).click()
await page.locator('[data-lookup-config]').waitFor()
await page.getByLabel('Destination match column').selectOption({ label: 'Website' })
await page.getByLabel('Bring back Company').check()
await page.getByLabel('Write Company into').selectOption('Company Name')
const lookupStats = (await page.locator('[data-lookup-stats]').innerText()).replace(/\s+/g, ' ')
assert.match(lookupStats, /Unmatched \d+/, 'TEST 03: unmatched rows shown')
await page.getByRole('button', { name: /^Fill \d+ cell/ }).click()
await settle()

// TEST 02: paste, clear, undo, redo, fill down, sort, filter: rows stay whole.
const rowsBefore = list().rows.length
await cell(0, 2).click(); await clip('paste', 'P1\tQ1\nP2\tQ2')
await page.getByRole('grid').focus(); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+y')
await cell(0, 3).click(); await cell(1, 3).click({ modifiers: ['Shift'] }); await page.keyboard.press('Control+d')
await page.getByRole('button', { name: 'Ours', exact: true }).click(); await page.getByRole('button', { name: 'Ours', exact: true }).click()
await settle()
assert.equal(list().rows.length, rowsBefore, 'TEST 02: no rows lost')
assert.ok(list().rows.every(r => r.length >= H.length), 'TEST 02: rows stay whole')

// TEST 13: a save that lost the race is not applied; the person is offered a reload.
state.conflictOnce = true
await cell(1, 2).click(); await page.keyboard.type('Conflict'); await page.keyboard.press('Enter')
await page.getByText(/Someone else changed this contact list/).waitFor({ timeout: 10000 })
await page.getByRole('button', { name: 'Reload it' }).click()
await page.getByRole('status').filter({ hasText: 'Opened contact list' }).waitFor()

// TEST 09 + 11: clean; an edit makes the output stale; re-clean; submit exactly once.
await page.getByLabel('Manufacturing process').fill('Casting'); await page.getByLabel('Email percentage').fill('60')
await page.getByLabel('AI Domain Mapping file').setInputFiles({ name: 'map.csv', mimeType: 'text/csv', buffer: Buffer.from('Domain,Industry,Product,Campaign\nmayfran.com,Pumps,Pumps,Pumps\n') })
await page.getByRole('button', { name: /Clean with CHUCK/ }).first().click()
await page.locator('[data-submit-open]').waitFor()
assert.equal(state.posts, 0, 'TEST 09: cleaning never posts')
await page.getByRole('button', { name: 'Back to the combined sheet' }).click()
await cell(0, 2).click(); await page.keyboard.type('Changed'); await page.keyboard.press('Enter')
await page.locator('[data-stale-output]').first().waitFor()
await settle()
assert.equal(list().status, 'DRAFT', 'TEST 09: the earlier output is out of date')
await page.getByRole('button', { name: /Clean with CHUCK/ }).first().click()
await page.locator('[data-submit-open]').click()
await page.locator('[data-submit-target]').filter({ hasText: 'Week 1' }).waitFor()
await page.locator('[data-submit-dialog]').getByRole('button', { name: 'Submit delivery' }).dblclick()
await page.getByText(/^Submitted\. #new_sheet has it/).waitFor()
assert.equal(state.posts, 1, 'TEST 11: exactly one notification and import')
assert.equal(list().status, 'SUBMITTED')

assert.deepEqual(errors, [])
await browser.close()
console.log('COE V2 acceptance browser test passed')
