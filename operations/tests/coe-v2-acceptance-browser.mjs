import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { CAMPAIGN, col, coeBackend, mockPage } from './coe-mock-backend.mjs'

// The COE workspace in the browser, against the real production bundle with every API mocked:
// no Seamless spend, no #new_sheet. Server-side rules (permissions, idempotency, versions) are
// covered by CHUCK's tests. TEST nn is the case of the COE Workstation V2 acceptance list.
// PREVIEW_ORIGIN is where `vite preview` serves dist (default port 4173).

const base = 'http://lynx-ops.test:4173', origin = process.env.PREVIEW_ORIGIN || 'http://127.0.0.1:4173'
const browser = await chromium.launch({ headless: true })
const errors = []
async function open(options, path, size = { width: 1440, height: 900 }) {
  const { state, handle } = coeBackend(options), context = await browser.newContext({ viewport: size, acceptDownloads: true }), page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && !/409|404|503/.test(m.text())) errors.push(m.text()) })
  await mockPage(page, handle, base, origin)
  await page.goto(base + path)
  return { state, page, context }
}
const tools = page => ({
  /** A cell by its row and the column's name, as shown. */
  at: async (r, name) => { const c = await page.locator('[data-coe-grid] [role=columnheader] .pick').evaluateAll((l, n) => l.findIndex(b => b.textContent.slice(1) === n || b.querySelector('span')?.textContent === n), name); return page.locator('[data-coe-grid] [role=row][aria-rowindex="' + (r + 2) + '"] [role=gridcell]').nth(c) },
  clip: (type, text) => page.evaluate(([type, text]) => { const dt = new DataTransfer(); if (text != null) dt.setData('text/plain', text); document.querySelector('[role=grid]').dispatchEvent(new ClipboardEvent(type, { clipboardData: dt, bubbles: true, cancelable: true })) }, [type, text]),
  saved: async () => { await page.waitForFunction(() => document.querySelector('.cx-save')?.getAttribute('data-state') === 'saved'); await page.waitForTimeout(100) },
  settle: () => page.waitForTimeout(2200),
  tool: name => page.getByRole('toolbar', { name: 'Sheet tools' }).getByRole('button', { name }),
  menu: name => page.getByRole('menu').getByRole('menuitem', { name })
})
const flow = async (name, fn) => { if (process.env.FLOW && !name.startsWith(process.env.FLOW)) return; await fn(); console.log('PASS ' + name) }

await flow('My Work: the selected task brings its brief and its draft; Research opens with the same client, campaign and list', async () => {
  const { state, page, context } = await open({ contacts: 12 }, '/story/work/coe'), t = tools(page)
  const nav = page.getByRole('navigation', { name: 'COE workspace sections' }), queue = page.getByRole('region', { name: 'COE task queue' })
  await queue.locator('[data-task-key]').first().waitFor()
  assert.deepEqual((await nav.getByRole('button').allInnerTexts()).map(s => s.replace(/\s*▾/, '').trim()), ['My Work', 'Research', 'Campaigns', 'Billable QBOs', 'More', 'Refresh'], 'Team is for team leads only')
  await nav.getByRole('button', { name: /More/ }).click()
  for (const name of ['Delivery & Accounts', 'COE Intelligence', 'Domain Engine', 'Manage Lists']) assert.equal(await nav.locator('.cx-pop').getByText(name, { exact: true }).count(), 1, name + ' is under More')
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('region', { name: 'COE linear task canvas' }).count(), 0, 'the queue comes first, the timeline on request')
  await queue.getByLabel('Find client or campaign').fill('Summit')
  assert.ok((await queue.locator('[data-task-key]').allInnerTexts()).every(x => x.includes('Summit Tooling')))
  await queue.getByLabel('Find client or campaign').fill('')
  await page.evaluate(() => { window.__same = true })
  await queue.locator('[data-campaign-id="' + CAMPAIGN + '"]').first().click()
  await page.locator('[data-contact-list="4"]').waitFor()
  await page.getByText('Identify commercially accessible OEMs').waitFor()
  assert.equal(await page.evaluate(() => window.__same), true, 'no page reload')
  // An edit in the task draft survives a look at another tool.
  const first = await t.at(0, 'Title'); await first.dblclick(); await page.keyboard.press('Control+a'); await page.keyboard.type('Head of Buying'); await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Workbooks', exact: true }).click()
  await page.getByRole('region', { name: 'Workbook mapping' }).waitFor()
  await page.getByRole('button', { name: 'Workbooks', exact: true }).click()
  assert.equal(await (await t.at(0, 'Title')).innerText(), 'Head of Buying')
  await t.settle(); assert.equal(state.lists[4].rows[0][col('Title')], 'Head of Buying')
  // The timeline keeps its controls and follows the selection.
  await page.getByRole('button', { name: /Timeline/ }).click()
  const canvas = page.getByRole('region', { name: 'COE linear task canvas' })
  for (const name of ['Fit canvas', 'Zoom in', 'Zoom out']) await canvas.getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: /Timeline/ }).click()
  await page.getByRole('button', { name: /^Research ↗/ }).click()
  await page.locator('[data-story-section="coe-research"] [data-contact-list="4"]').waitFor()
  assert.equal(await page.getByLabel('Client', { exact: true }).inputValue(), '2015')
  assert.equal(await page.getByLabel('Campaign', { exact: true }).inputValue(), CAMPAIGN)
  assert.equal(await page.getByLabel('Prospect contact list', { exact: true }).inputValue(), '4')
  assert.ok(!/company ids?\b|#\d{4}|9000/i.test(await page.locator('main.coe-studio').innerText()), 'no company or client IDs in the ordinary view')
  // Bottom tabs keep the client and campaign and follow the link between the lists.
  await page.getByRole('group', { name: 'Worksheets' }).getByRole('button', { name: /Company lists/ }).click()
  await page.locator('[data-company-list="41"]').waitFor()
  assert.equal(await page.getByLabel('Campaign', { exact: true }).inputValue(), CAMPAIGN)
  await context.close()
})

await flow('Spreadsheet: keys, clipboard, fills, rows, menu, filters, columns and the full window (TEST 02)', async () => {
  const { state, page, context } = await open({ contacts: 30 }, '/story/work/coe?tab=lists&list=contacts-4'), t = tools(page), list = state.lists[4]
  await page.locator('[data-coe-grid]').waitFor()
  const active = name => page.waitForFunction(n => document.querySelector('[aria-label="Active cell"]')?.textContent === n, name), text = async (r, n) => (await (await t.at(r, n)).innerText()).trim()
  const undo = async () => page.keyboard.press('Control+z')
  // Moving, editing and leaving a cell.
  await (await t.at(0, 'First Name')).click(); await active('C1')
  await page.keyboard.press('Tab'); await active('D1'); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('ArrowDown'); await active('C2')
  await page.keyboard.press('Enter'); await active('C3'); await page.keyboard.press('Shift+Enter'); await active('C2')
  await page.keyboard.type('Asha'); await page.keyboard.press('Enter'); assert.equal(await text(1, 'First Name'), 'Asha'); await active('C3')
  await page.keyboard.press('F2'); await page.keyboard.type('zz'); await page.keyboard.press('Escape'); assert.equal(await text(2, 'First Name'), 'Sofia', 'Escape cancels'); await page.getByLabel('Value of C3').fill('No'); await page.keyboard.press('Escape'); assert.equal(await text(2, 'First Name'), 'Sofia', 'Escape cancels in the value bar too')
  await page.getByLabel('Value of C3').fill('Sofia B'); await page.keyboard.press('Enter'); assert.equal(await text(2, 'First Name'), 'Sofia B', 'the value bar edits the cell'); await page.locator('[data-coe-grid]').focus(); await undo(); assert.equal(await text(2, 'First Name'), 'Sofia', 'one edit is one undo step'); await page.keyboard.press('Control+y')
  // Range, paste, one value over a range, clear, undo and redo.
  await (await t.at(4, 'First Name')).click(); await t.clip('paste', 'P1\tQ1\nP2\tQ2')
  assert.deepEqual([await text(4, 'First Name'), await text(5, 'Last Name')], ['P1', 'Q2'])
  await undo(); assert.equal(await text(4, 'First Name'), 'Nina'); await page.keyboard.press('Control+y'); assert.equal(await text(4, 'First Name'), 'P1'); await undo(); await page.keyboard.press('Control+Shift+z'); assert.equal(await text(4, 'First Name'), 'P1'); await undo()
  await (await t.at(6, 'Title')).click(); await (await t.at(9, 'Title')).click({ modifiers: ['Shift'] }); await t.clip('paste', 'Buyer')
  assert.deepEqual([await text(6, 'Title'), await text(9, 'Title')], ['Buyer', 'Buyer'], 'one copied cell fills the selection')
  await page.keyboard.press('Delete'); assert.equal(await text(8, 'Title'), ''); await undo()
  await (await t.at(6, 'Title')).click(); await page.keyboard.type('Head Buyer'); await page.keyboard.press('Enter')
  await (await t.at(6, 'Title')).click(); await (await t.at(9, 'Title')).click({ modifiers: ['Shift'] }); await page.keyboard.press('Control+d'); assert.equal(await text(9, 'Title'), 'Head Buyer', 'Ctrl+D fills down')
  // Dragging selects; the range bar and the menu act on it.
  const a = await (await t.at(10, 'First Name')).boundingBox(), b = await (await t.at(12, 'Last Name')).boundingBox()
  await page.mouse.move(a.x + 8, a.y + 8); await page.mouse.down(); await page.mouse.move(b.x + 8, b.y + 8, { steps: 6 }); await page.mouse.up()
  await page.getByRole('group', { name: 'Selected range' }).getByText('C11 : D13').waitFor()
  await (await t.at(11, 'First Name')).click({ button: 'right' }); await t.menu('UPPERCASE').click(); assert.match(await text(11, 'First Name'), /^[A-Z]+$/)
  await undo()
  const rows = () => page.getByRole('status', { name: 'Sheet status' }).innerText().then(s => Number(/([\d,]+)\s*rows/.exec(s.replace(/\n/g, ' '))[1].replace(/,/g, '')))
  const before = await rows()
  await (await t.at(3, 'First Name')).click({ button: 'right' }); await t.menu(/^Duplicate/).click(); assert.equal(await rows(), before + 1)
  await (await t.at(3, 'First Name')).click({ button: 'right' }); await t.menu(/^Delete/).click(); assert.equal(await rows(), before)
  // The menu stays inside the window next to its lower right corner.
  const grid = await page.locator('[data-coe-grid]').boundingBox(); await page.mouse.click(grid.x + grid.width - 20, grid.y + grid.height - 24, { button: 'right' })
  const box = await page.getByRole('menu').boundingBox(); assert.ok(box.x + box.width <= 1440 && box.y + box.height <= 900 && box.y >= 0, 'the menu fits the window'); await page.keyboard.press('Escape')
  // Exclude keeps the row; Restore brings it back.
  await page.getByLabel('Tick row 1', { exact: true }).click(); await t.tool(/^Edit/).click(); await t.menu(/^Exclude/).click(); await page.getByRole('status', { name: 'Sheet status' }).getByText('excluded').waitFor()
  await t.tool(/^Edit/).click(); await t.menu(/^Restore/).click(); assert.equal(await page.getByRole('status', { name: 'Sheet status' }).getByText('excluded').count(), 0); await page.getByLabel('Tick row 1', { exact: true }).click()
  // Search and stacked filters only hide rows; sort moves whole rows.
  await page.getByLabel('Search this list').fill('clearwater'); assert.equal(await text(0, 'Company Name'), 'Clearwater Equipment'); await t.tool('Clear filters').click(); assert.equal(await rows(), before)
  await t.tool(/^Filter/).click(); await page.getByLabel('Filter 1 column').selectOption({ label: 'Company Name' }); await page.getByLabel('Filter 1 value').fill('Harbor'); await page.getByRole('button', { name: '＋ Add filter' }).click(); await page.getByLabel('Filter 2 column').selectOption({ label: 'Source' }); await page.getByLabel('Filter 2 value').fill('Seamless'); await page.getByRole('button', { name: 'Apply' }).click()
  const shown = (await page.getByRole('status', { name: 'Sheet status' }).innerText()).replace(/\s+/g, ' '); assert.match(shown, /^2 \/ 30 rows/, 'both filters apply: ' + shown); await t.tool('Clear filters').click()
  const pair = new Map(list.rows.map(r => [r[col('Email 1')], r[col('Contact Phone 1')]]))
  await page.getByRole('button', { name: 'Sort and filter Company Name' }).click(); await t.menu('Sort A → Z').click(); assert.equal(await text(0, 'Company Name'), 'Clearwater Equipment')
  await t.settle(); assert.ok(list.rows.every(r => !r[col('Email 1')] || pair.get(r[col('Email 1')]) === r[col('Contact Phone 1')]), 'rows stay whole'); assert.equal(list.rows.length, before)
  assert.ok(list.rows.every(r => /COE Master|Seamless API/.test(r[col('Source')])), 'Source is never overwritten')
  // Columns: hide, resize, fit and keep after a reload.
  await page.getByRole('button', { name: 'Sort and filter Last Name' }).click(); await t.menu('Hide column').click(); assert.equal(await page.getByRole('button', { name: /^Select column .*, Last Name$/ }).count(), 0)
  const grip = await page.getByRole('separator', { name: 'Resize Title' }).boundingBox(); await page.mouse.move(grip.x + 2, grip.y + 8); await page.mouse.down(); await page.mouse.move(grip.x + 82, grip.y + 8, { steps: 4 }); await page.mouse.up()
  const wide = (await (await t.at(0, 'Title')).boundingBox()).width; await page.reload(); await page.locator('[data-coe-grid]').waitFor()
  assert.equal(Math.round((await (await t.at(0, 'Title')).boundingBox()).width), Math.round(wide), 'the width is remembered'); assert.equal(await page.getByRole('button', { name: /^Select column .*, Last Name$/ }).count(), 0, 'the hidden column stays hidden')
  await page.getByRole('button', { name: 'Sort and filter Title' }).click(); await t.menu('Reset layout').click(); await page.getByRole('button', { name: /^Select column .*, Last Name$/ }).waitFor()
  // The full window: same grid, same scroll, same selection.
  await page.locator('[data-coe-grid]').evaluate(el => { el.dataset.mark = '1'; el.scrollTop = 200 }); await page.waitForTimeout(100); await (await t.at(10, 'First Name')).click()
  const top = await page.locator('[data-coe-grid]').evaluate(el => el.scrollTop)
  await page.locator('[data-expand]').click(); const share = (await page.locator('[data-coe-grid]').boundingBox()).height / 900; assert.ok(share >= .75, 'the grid takes ' + Math.round(share * 100) + '% of the window')
  await page.keyboard.press('Escape'); assert.equal(await page.locator('[data-expand]').getAttribute('aria-pressed'), 'false')
  assert.equal(await page.locator('[data-coe-grid]').getAttribute('data-mark'), '1', 'the grid is not remounted'); await active('C11'); assert.equal(await page.locator('[data-coe-grid]').evaluate(el => el.scrollTop), top)
  // Shortcuts belong to the grid only.
  await page.getByLabel('Search this list').click(); await page.keyboard.type('ab'); await page.keyboard.press('Control+a'); await page.keyboard.press('Delete'); assert.equal(await page.getByLabel('Search this list').inputValue(), ''); assert.equal(await rows(), before)
  // Find and replace, duplicates.
  await page.locator('[data-coe-grid]').focus(); await page.keyboard.press('Control+f'); const find = page.getByRole('form', { name: 'Find and replace' }); await find.getByLabel('Find', { exact: true }).fill('Supply Chain Lead'); await find.getByLabel('Replace with').fill('Supply Lead'); await find.getByRole('button', { name: 'Replace all' }).click(); await page.getByText(/matches? replaced/).waitFor(); await find.getByRole('button', { name: 'Close' }).click()
  await (await t.at(1, 'Email 1')).click(); await t.clip('paste', await text(0, 'Email 1')); await t.tool('Duplicates').click(); await page.getByText('1 row repeat an earlier row').waitFor(); await page.getByRole('group', { name: 'Duplicates' }).getByRole('button', { name: 'Exclude later ones' }).click(); await page.getByText('1 later duplicate excluded.').waitFor()
  await t.saved(); await t.settle(); assert.equal(list.rows.length, before); assert.equal(list.excluded.length, 1)
  await context.close()
})

await flow('Saving: a failed save keeps the edits and retries; a conflict never overwrites (TEST 13)', async () => {
  const { state, page, context } = await open({ contacts: 6 }, '/story/work/coe?tab=lists&list=contacts-4'), t = tools(page), save = page.locator('.cx-save')
  await page.locator('[data-coe-grid]').waitFor(); await save.filter({ hasText: /^✓ Saved/ }).waitFor()
  state.failSaves = 1; await (await t.at(0, 'Title')).click(); await page.keyboard.type('Kept'); await page.keyboard.press('Enter')
  await save.filter({ hasText: 'Not saved' }).waitFor(); assert.notEqual(state.lists[4].rows[0][col('Title')], 'Kept'); assert.equal(await (await t.at(0, 'Title')).innerText(), 'Kept')
  await save.getByRole('button', { name: 'Retry' }).click(); await t.saved(); assert.equal(state.lists[4].rows[0][col('Title')], 'Kept')
  await (await t.at(1, 'Title')).click(); await page.keyboard.type('Now'); await page.keyboard.press('Enter'); await page.keyboard.press('Control+s'); await t.saved(); assert.equal(state.lists[4].rows[1][col('Title')], 'Now', 'Ctrl+S saves at once')
  state.conflictOnce = true; await (await t.at(2, 'Title')).click(); await page.keyboard.type('Mine'); await page.keyboard.press('Enter')
  await save.getByRole('button', { name: 'Review' }).click(); assert.notEqual(state.lists[4].rows[2][col('Title')], 'Mine')
  await page.getByRole('button', { name: 'Save mine as a new list' }).click(); await page.locator('[data-contact-list="10"]').waitFor()
  assert.equal(state.lists[10].rows[2][col('Title')], 'Mine'); assert.notEqual(state.lists[4].rows[2][col('Title')], 'Mine', 'the other version is unchanged')
  await context.close()
})

await flow('Add contacts, Lookup, Clean and Submit (TEST 03-07, 09, 11)', async () => {
  const { state, page, context } = await open({}, '/story/work/coe?tab=lists&client=2015&for=' + CAMPAIGN), t = tools(page), list = () => state.lists[10], col2 = h => list().headers.indexOf(h)
  await page.getByRole('button', { name: '＋ New list' }).click(); const make = page.getByRole('dialog', { name: 'New list' }); await make.getByLabel('List type').selectOption('contacts'); await make.getByRole('button', { name: 'Create list' }).click()
  await page.locator('[data-contact-list="10"]').waitFor()
  const add = async (kind, pick) => { await page.locator('[data-add-contacts-open]').click(); await page.locator('[data-destination]').getByText('Equimin_2026_December_4_Pumps').waitFor(); await page.getByRole('button', { name: kind }).click(); await pick() }
  const companies = id => async () => { await page.getByRole('dialog', { name: 'Add contacts' }).getByLabel('Company list').selectOption(id); await page.getByRole('table', { name: 'Companies' }).waitFor(); await page.getByRole('button', { name: /Next: how to find contacts/ }).click() }
  const finish = async () => { await page.getByRole('button', { name: /^Add \d+ to/ }).click(); await page.getByRole('button', { name: 'Done' }).click(); await t.settle() }
  // TEST 04 + 06: two company lists, ours only: no Seamless request at all.
  for (const id of ['41', '42']) { await add(/From a company list/, companies(id)); await page.getByLabel(/Ours only/).check(); await page.getByRole('button', { name: /Check our contacts/ }).click(); await page.locator('[data-review]').waitFor(); await finish() }
  assert.equal(state.seamlessStarts, 0, 'TEST 06: ours only makes no Seamless request'); assert.deepEqual([...list().sourceCompanyListIds].sort(), [41, 42], 'TEST 04: the list links both company lists'); assert.equal(list().rows.length, 2)
  // TEST 07: two confirms; nothing paid before each; exactly one buy.
  await add(/From a company list/, companies('41')); await page.getByRole('button', { name: /Check our contacts/ }).click(); await page.locator('[data-credit-preview]').waitFor()
  assert.equal(state.seamlessStarts, 0, 'TEST 07: no search before the first confirm'); await page.getByRole('button', { name: /Confirm: search Seamless/ }).click(); await page.locator('[data-buy-preview]').waitFor(); assert.equal(state.seamlessBuys.length, 0, 'TEST 07: nothing bought before the second confirm')
  await page.getByLabel('Buy Sam1 Example').uncheck(); await page.getByRole('button', { name: /Confirm: buy 2 contacts \(up to 12 credits\)/ }).dblclick(); await page.locator('[data-review]').waitFor(); assert.deepEqual(state.seamlessBuys, [[0, 2]], 'TEST 07: one buy of exactly the chosen contacts')
  // Selecting in the review: none, visible, all.
  await page.getByRole('button', { name: 'Deselect all' }).click(); assert.equal(await page.getByRole('button', { name: /^Add 0 to/ }).isDisabled(), true); await page.getByLabel('Filter by source').selectOption('Seamless API'); await page.getByRole('button', { name: 'Select visible eligible' }).click(); await page.getByRole('button', { name: /^Add 2 to/ }).waitFor(); await page.getByRole('button', { name: 'Select all eligible' }).click(); await finish()
  // TEST 05: reuse from an older list: QBO excluded, the older list unchanged.
  const older = JSON.stringify(state.lists[3]); await add(/From a previous contact list/, async () => { await page.getByLabel('Previous contact list').selectOption('3'); await page.getByRole('button', { name: /Check eligibility/ }).click() }); await page.locator('[data-review]').waitFor(); assert.match((await page.locator('[data-breakdown]').innerText()).replace(/\s+/g, ' '), /QBO 1/, 'TEST 05: QBO excluded'); await finish()
  assert.equal(JSON.stringify(state.lists[3]), older, 'TEST 05: the older list is not changed'); assert.ok(!list().rows.some(r => r[col2('Email 1')] === 'qbo@deere.example'))
  // New companies, comma separated.
  await add(/From new companies/, async () => { await page.getByLabel('Paste companies').fill('Flender GmbH, Bocholt, flender.com\nNo Site Ltd'); await page.getByRole('button', { name: 'Check companies' }).click(); await page.getByRole('table', { name: 'Companies' }).getByText('No website').waitFor(); await page.getByRole('dialog', { name: 'Add contacts' }).getByRole('button', { name: 'Close' }).click() })
  // TEST 03: lookup fills blanks and counts what it could not match.
  await (await t.at(0, 'Company Name')).click(); await page.keyboard.press('Delete'); await page.locator('[data-lookup-open]').click(); await page.getByLabel('Look up from').selectOption('companies'); await page.getByLabel('Lookup list').selectOption('41'); await page.getByRole('button', { name: 'Load source' }).click(); await page.locator('[data-lookup-config]').waitFor()
  await page.getByLabel('Destination match column').selectOption({ label: 'Website' }); await page.getByLabel('Bring back Company').check(); await page.getByLabel('Write Company into').selectOption('Company Name'); assert.match((await page.locator('[data-lookup-stats]').innerText()).replace(/\s+/g, ' '), /Unmatched \d+/, 'TEST 03: unmatched rows shown'); await page.getByRole('button', { name: /^Fill \d+ cell/ }).click(); await t.settle()
  assert.equal(list().rows[0][col2('Company Name')], 'Mayfran International')
  // TEST 09 + 11: clean; an edit makes the output stale; clean again; submit exactly once.
  const clean = page.locator('[data-clean-dialog]'), settings = async () => { await clean.getByLabel('Manufacturing process').fill('Casting'); await clean.getByLabel('Email percentage').fill('60'); await clean.getByLabel('AI Domain Mapping file').setInputFiles({ name: 'map.csv', mimeType: 'text/csv', buffer: Buffer.from('Domain,Industry,Product,Campaign\nmayfran.com,Pumps,Pumps,Pumps\n') }); await clean.getByRole('button', { name: /Clean with CHUCK/ }).click(); await page.locator('[data-submit-open]').waitFor() }
  const head = page.locator('[data-contact-list="10"]'); await head.getByRole('button', { name: 'Clean', exact: true }).click(); await settings(); assert.equal(state.posts, 0, 'TEST 09: cleaning never posts'); assert.equal(list().status, 'CLEANED')
  await clean.getByRole('button', { name: 'Close' }).click(); await (await t.at(0, 'Title')).click(); await page.keyboard.type('Changed'); await page.keyboard.press('Enter'); await head.getByText('Clean again').waitFor(); await t.settle(); assert.equal(list().status, 'DRAFT', 'TEST 09: the earlier output is out of date')
  await head.getByRole('button', { name: 'Clean again' }).click(); await page.locator('[data-stale-output]').waitFor(); assert.equal(await page.locator('[data-submit-open]').isDisabled(), true); await clean.getByRole('button', { name: 'Clean again' }).click(); await settings()
  await page.locator('[data-submit-open]').click(); await page.locator('[data-submit-target]').filter({ hasText: 'Week' }).waitFor(); await page.locator('[data-submit-dialog]').getByRole('button', { name: 'Submit delivery' }).dblclick(); await head.getByText('Submitted', { exact: true }).waitFor()
  assert.equal(state.posts, 1, 'TEST 11: exactly one notification and import'); assert.equal(list().status, 'SUBMITTED')
  await context.close()
})

await flow('Lists: names, rename, duplicate, archive and restore, export, reuse and task draft', async () => {
  const { state, page, context } = await open({ contacts: 8 }, '/story/work/coe?tab=lists&list=contacts-4'), t = tools(page)
  await page.locator('[data-contact-list="4"]').waitFor()
  // Export downloads files and changes nothing else.
  const saves = () => state.writes.filter(p => /create|save|submit|archive|start/.test(p)).length, writes = saves(); await page.getByRole('button', { name: '↓ Export' }).click(); const [file] = await Promise.all([page.waitForEvent('download'), page.locator('[data-export]').getByRole('button', { name: '↓ XLSX · Both tabs' }).click()]); assert.match(file.suggestedFilename(), /^Equimin_2026_December_4_Pumps.*\.xlsx$/); assert.equal(saves(), writes, 'an export writes nothing'); assert.equal(state.posts, 0); await page.keyboard.press('Escape')
  // Reuse makes a second list; the first keeps every row.
  state.lists[4].rows[0][col('Email 1')] = 'qbo@acme.example'; await page.reload(); await page.locator('[data-contact-list="4"]').waitFor(); const before = JSON.stringify(state.lists[4].rows)
  await page.getByRole('button', { name: 'Reuse', exact: true }).click(); await page.locator('[data-reuse-line]').getByText(/8 saved − 1 QBO/).waitFor(); await page.locator('[data-reuse]').getByRole('button', { name: /Create list with 7 contacts/ }).click(); await page.locator('[data-contact-list="10"]').waitFor(); assert.equal(state.lists[10].rows.length, 7); assert.equal(JSON.stringify(state.lists[4].rows), before)
  // Task draft points a list at a delivery and submits nothing.
  await page.getByRole('button', { name: 'Task draft ↗' }).click(); const draft = page.locator('[data-task-draft]').last(); await draft.getByText(/are ready to use/).waitFor(); await draft.getByRole('button', { name: /Add to RAW_DATA/ }).click(); await page.locator('[data-list-notice]').waitFor(); assert.equal(state.posts, 0)
  // Manage: rename, duplicate, archive, restore.
  await page.getByRole('button', { name: 'Manage', exact: true }).click(); const manage = page.locator('[data-manage-lists]'); await manage.getByRole('button', { name: 'Rename' }).click(); await manage.getByLabel('New name').fill('Renamed list'); await manage.getByRole('button', { name: 'Save name' }).click(); await manage.getByText('Renamed.').waitFor(); assert.ok(Object.values(state.lists).some(l => l.name === 'Renamed list'))
  await manage.getByRole('button', { name: 'Duplicate' }).click(); await page.locator('.cx-book-title h3', { hasText: 'Renamed list copy' }).waitFor()
  if (!await manage.count()) await page.getByRole('button', { name: 'Manage', exact: true }).click()
  await manage.getByRole('button', { name: 'Prospect contacts' }).click(); await manage.getByRole('button', { name: 'Archive Equimin · older · contacts' }).click(); await manage.getByRole('button', { name: 'Restore Equimin · older · contacts' }).waitFor(); assert.equal(state.lists[3].archived, true); assert.equal(state.lists[3].rows.length, 2, 'archiving keeps the rows')
  await page.keyboard.press('Escape')
  // A company list starts under its own default name and never shows IDs.
  await page.getByRole('button', { name: '＋ New list' }).click(); const make = page.getByRole('dialog', { name: 'New list' }); await make.getByLabel('List type').selectOption('companies'); await make.getByRole('button', { name: 'Create list' }).click(); await page.locator('[data-company-list]').waitFor()
  await (await t.at(0, 'Company')).click(); await t.clip('paste', 'Acme\tacme.com\nBeta\tbeta.com\nGamma\tgamma.com'); await t.settle(); const made = Object.values(state.sheets).filter(x => x.sheetId < 41).at(-1); assert.equal(made.companies.length, 3); assert.match(made.name, /^EQUIMIN_/i)
  await context.close()
})

await flow('Team: leads see recorded work and open the list; COE researchers do not get the page', async () => {
  const lead = await open({ role: 'coe_atl', contacts: 9 }, '/story/work/coe?tab=team'); await lead.page.locator('[data-person]').first().waitFor()
  assert.ok(await lead.page.locator('[data-person]').count() >= 2); await lead.page.getByRole('button', { name: /Equimin_2026_December_4_Pumps/ }).first().click(); await lead.page.locator('[data-story-section="coe-research"] [data-contact-list="4"]').waitFor(); await lead.context.close()
  const own = await open({}, '/story/work/coe?tab=team'); await own.page.getByRole('region', { name: 'COE task queue' }).waitFor(); assert.equal(await own.page.locator('[data-person]').count(), 0); await own.context.close()
})

await flow('Billable QBOs: COE roles see their own scope; Super Admin sees every COE client through the owner preview', async () => {
  for (const [role, scope, superAdmin] of [['coe', 'Your assigned clients'], ['coe_atl', 'All COE-assigned clients'], ['coe_atl', 'All COE-assigned clients', true]]) {
    const { state, page, context } = await open({ role, superAdmin }, '/story/work/coe'), nav = page.getByRole('navigation', { name: 'COE workspace sections' }), tab = nav.getByRole('button', { name: 'Billable QBOs' })
    await tab.click(); const view = page.getByRole('region', { name: 'Billable QBOs', exact: true }); await view.getByRole('heading', { name: 'Billable QBO register' }).waitFor()
    assert.equal(await tab.getAttribute('aria-current'), 'page'); assert.match(page.url(), /tab=billable/); assert.ok((await view.innerText()).toLowerCase().includes(scope.toLowerCase()), scope)
    assert.ok(await view.getByText('RFQ achieved').count(), 'the register lists each QBO'); assert.ok(await view.getByRole('region', { name: 'Not yet billable', exact: true }).getByText('waiting for the PM to record').count(), 'a held meeting says what it waits for')
    assert.equal(await view.getByText(/^Prospect (email|phone)$/).count(), 0, 'COE gets no prospect email or phone')
    assert.equal(state.billable.length, 1); assert.deepEqual(Object.keys(state.billable[0]), ['month'], 'the server decides the scope')
    await nav.getByRole('button', { name: 'My Work' }).click(); await page.getByRole('region', { name: 'COE task queue' }).waitFor(); assert.equal(await view.count(), 0); await context.close()
  }
  const phone = await open({ role: 'coe_atl' }, '/story/work/coe?tab=billable', { width: 390, height: 844 }); await phone.page.getByRole('region', { name: 'Billable QBOs', exact: true }).waitFor()
  assert.ok(await phone.page.locator('.cx-nav-main').evaluate(bar => { const on = bar.querySelector('[aria-current=page]').getBoundingClientRect(), box = bar.getBoundingClientRect(); return on.left >= box.left - 1 && on.right <= box.right + 1 }), 'the open tab is in view on a phone'); await phone.context.close()
  const owner = await open({ role: 'tl', superAdmin: true }, '/story/work/coe'); await owner.page.getByRole('navigation', { name: 'COE workspace sections' }).getByRole('button', { name: 'Billable QBOs' }).click()
  const all = owner.page.getByRole('region', { name: 'Billable QBOs', exact: true }); await all.getByRole('heading', { name: 'Billable QBO register' }).waitFor(); assert.ok((await all.innerText()).toLowerCase().includes('all coe-assigned clients'))
  assert.equal(owner.state.billable.length, 1); assert.equal(owner.state.billable[0].preview, 'COE'); assert.ok(!('manager' in owner.state.billable[0]), 'the COE preview names no manager'); await owner.context.close()
})

await flow('No sideways page scroll on a phone, a laptop and a large screen', async () => {
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 720 }, { width: 1920, height: 1080 }]) for (const path of ['', '?tab=lists&list=contacts-4', '?tab=campaigns', '?tab=team', '?tab=billable', '?tab=cleaner']) {
    const { page, context } = await open({ role: 'coe_atl', contacts: 20 }, '/story/work/coe' + path, size); await page.waitForTimeout(900)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), size.width + 'px ' + (path || 'My Work')); await context.close()
  }
})

assert.deepEqual(errors, [])
await browser.close()
console.log('COE workspace acceptance browser test passed')
