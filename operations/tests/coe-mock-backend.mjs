// A small in-memory COE backend for browser tests: LYNX register routes, CHUCK list routes and
// a two-confirm Seamless mock. Nothing here reaches a real service.
import { BILLABLE_SCHEMA, monthWindow, summarize, toRecord, toWaiting } from '../../src/features/prototype/billable-qbos-model.ts'

export const H = ['First Name','Last Name','Title','Company Name','Website','Email 1','Email 1 Validation','Email 1 Total AI','Email 2','Email 2 Validation','Email 2 Total AI','Contact Phone 1','Contact Phone 1 Type','Contact Phone 1 Do Not Call','Contact Phone 2','Contact Phone 2 Type','Contact Phone 2 Do Not Call','Company Phone 1','Contact City','Contact State','Contact Country','LinkedIn URL','Source']
export const raw = o => H.map(h => o[h] ?? '')
export const col = h => H.indexOf(h)
export const CAMPAIGN = '2015-04-12-2026', TODAY = '2026-12-23'
export const JOB = 'contacts-00000000-0000-4000-8000-000000000009'
const now = () => new Date().toISOString()
const brief = (objective, industries, products) => ({ objective, hypothesis: 'Long replacement cycles create steady demand.', angle: 'PRODUCT', industries, subIndustries: [], geographies: ['United States'], products, applications: ['Casting', 'Machining'], capabilities: [], companyTypes: ['OEM'], companySize: '50 to 1,000 employees', qualification: 'United States. Relevant manufacturing application.', exclusions: 'Distributors without sourcing fit', buyerFunctions: ['Procurement', 'Sourcing'], designations: ['Purchasing Manager', 'Sourcing Manager'], references: [{ name: 'Harbor Pump Co', purpose: 'LOOKALIKE' }], clientInstructions: 'Prefer plants over head offices.', targetCompanies: 120, targetContacts: 350 })
const CAMPAIGNS = [
  { id: '2016-01-12-2026', client: [2016, 'Northstar Castings'], title: 'Power generation components', owner: [11, 'Ajay'], due: '2026-12-21', state: 'IN_PROGRESS', rows: 120, week: 1, brief: brief('Find generator and turbine OEMs that buy castings.', ['Power generation'], ['Investment castings']) },
  { id: CAMPAIGN, client: [2015, 'Equimin'], title: 'Industrial water equipment', owner: [11, 'Ajay'], due: TODAY, state: 'IN_PROGRESS', rows: 200, week: 2, brief: brief('Identify commercially accessible OEMs and relevant sourcing decision-makers for pump and valve assemblies.', ['Water & wastewater', 'OEMs'], ['Pump and valve assemblies']) },
  { id: '2017-02-12-2026', client: [2017, 'Summit Tooling'], title: 'Specialized machinery', owner: [11, 'Ajay'], due: '2026-12-28', state: 'PENDING', rows: 0, week: 3, brief: brief('Map builders of special-purpose machines.', ['Machinery'], ['Precision tooling']) },
  { id: '2018-01-12-2026', client: [2018, 'Atlas Components'], title: 'Material handling systems', owner: [11, 'Ajay'], due: '2026-12-18', state: 'COMPLETED', rows: 350, week: 1, brief: brief('Reach conveyor and lifting OEMs.', ['Material handling'], ['Forged components']) },
  { id: '2019-03-12-2026', client: [2019, 'Meridian Forge'], title: 'Agricultural implements', owner: [12, 'Bivash'], due: '2026-12-22', state: 'BLOCKED', rows: 40, week: 2, brief: brief('Reach implement makers.', ['Agriculture'], ['Forgings']) },
  { id: '2015-05-12-2026', client: [2015, 'Equimin'], title: 'Mining spares', owner: [12, 'Bivash'], due: '2026-12-30', state: 'PENDING', rows: 0, week: 1, brief: brief('Reach mine operators.', ['Mining'], ['Wear parts']) }
]
/** One Show, one RFQ and one held meeting still waiting for its outcome, built with the page's own model. */
function billableQbos(month, role, preview) {
  const row = o => ({ company: 'Harbor Pump Co', achievement_date: month + '-02', meeting_date: null, outcome: null, client_absent: 0, converted: 0, is_approved: 1, prospect: 'Dana Cole', job_title: 'Sourcing Manager', booked_date: month + '-01', channel: 'call', atl_name: 'Meera', ...o })
  const asha = { client_id: 1, client_name: 'Equimin', sdr_user_id: 9, sdr_name: 'Asha', type: 'Meeting', meeting_time: '10:30' }
  const records = [row({ ...asha, id: '9001', meeting_date: month + '-04', outcome: 'Show' }), row({ id: '9002', type: 'RFQ', client_id: 2, client_name: 'Summit Tooling', sdr_user_id: 8, sdr_name: 'Ravi' })].map(r => toRecord(r))
  const waiting = [toWaiting(row({ ...asha, id: '9003', company: 'Ridge Valve Systems', meeting_date: month + '-03' }), 'held')]
  return { ok: true, schema: BILLABLE_SCHEMA, role: preview ? 'COE' : role.toUpperCase(), preview, root: { id: 1, name: 'Test' }, month, ...monthWindow(month), today: month + '-05', partialMonth: true, basis: 'meeting', scope: role === 'coe' ? 'Your assigned clients' : 'All COE-assigned clients',
    contactsShown: false, awaiting: waiting.length, waitingBy: { held: 1, upcoming: 0, approval: 0, rescheduled: 0 }, waiting, records, ...summarize(records) }
}
/** role: coe | coe_atl; contacts and companies size the first lists for scale runs. */
export function coeBackend({ role = 'coe', contacts = 0, companies = 0, superAdmin = false } = {}) {
  const state = { calls: [], writes: [], billable: [], posts: 0, seamlessStarts: 0, seamlessBuys: [], lists: {}, sheets: {}, job: null, next: 10, conflictOnce: false, failSaves: 0, notes: [], completed: new Set() }
  const user = role === 'coe' ? { id: 'emp_coe', name: 'Ajay', role: 'coe' } : { id: 'emp_atl', name: 'Karan', role }
  const viewer = role === 'coe' ? 11 : 1, mine = CAMPAIGNS.filter(c => role !== 'coe' || c.owner[0] === viewer || c.client[0] === 2015)
  const clientName = id => CAMPAIGNS.find(c => c.client[0] === id)?.client[1] || 'Equimin'
  const mkSheet = (id, name, rows, more = {}) => ({ sheetId: id, version: 1, name, clientId: 2015, clientName: 'Equimin', campaignId: CAMPAIGN, status: 'draft', canEdit: true, archived: false, headers: ['Company', 'Website'], companies: rows, companyDomains: [], rowCompanyIds: rows.map((_, i) => 9000 + i), companyIds: [], contacts: null, seamless: { searchedDomains: {}, jobs: [], results: {} }, createdAt: now(), updatedAt: now(), createdBy: { name: 'Ajay' }, updatedBy: { name: 'Ajay' }, ...more })
  state.sheets[41] = mkSheet(41, 'Equimin · Pumps A', [['Mayfran International', 'mayfran.com'], ['Sandvik', 'sandvik.com']])
  state.sheets[42] = mkSheet(42, 'Equimin · Pumps B', [['Flender', 'flender.com'], ['Deere & Company', 'deere.com'], ['Deere and Co', 'deere.com']])
  if (companies) state.sheets[43] = mkSheet(43, 'Equimin · ' + companies + ' companies', Array.from({ length: companies }, (_, i) => ['Company ' + (i + 1), 'company' + (i + 1) + '.com']))
  const mkList = (id, name, rows, src, more = {}) => ({ listId: id, version: 1, name, clientId: 2015, clientName: 'Equimin', campaignId: CAMPAIGN, deliveryId: null, status: 'DRAFT', canEdit: true, archived: false, headers: [...H], rows, excluded: [], sourceCompanyListIds: src, companyIds: [], companyCount: 0, cleanedWorkbookId: null, creditsUsed: null, cleaned: null, cleanedCurrent: false, submission: null, revisions: [{ version: 1, at: now(), savedAt: now(), by: 'Ajay', reason: 'edit', contacts: rows.length }], createdBy: { name: 'Ajay' }, updatedBy: { name: 'Ajay' }, createdAt: now(), updatedAt: now(), ...more })
  state.lists[3] = mkList(3, 'Equimin · older · contacts', [
    raw({ 'First Name': 'Olu', 'Company Name': 'Sandvik', Website: 'sandvik.com', 'Email 1': 'olu@sandvik.example', 'Contact Phone 1': '+1 555 0120', Source: 'Seamless API' }),
    raw({ 'First Name': 'Quin', 'Company Name': 'Deere & Company', Website: 'deere.com', 'Email 1': 'qbo@deere.example', 'Contact Phone 1': '+1 555 0121', Source: 'COE Master' })
  ], [41], { updatedAt: '2026-12-01T06:00:00.000Z' })
  if (contacts) state.lists[4] = mkList(4, 'Equimin_2026_December_4_Pumps', Array.from({ length: contacts }, (_, i) => raw({ 'First Name': ['Elena', 'Daniel', 'Sofia', 'Owen', 'Nina'][i % 5], 'Last Name': ['Reed', 'Park', 'Chen', 'Miller', 'Shah'][i % 5] + (i > 4 ? i : ''), Title: ['Procurement Manager', 'Engineering Director', 'Sourcing Manager', 'Purchasing Manager', 'Supply Chain Lead'][i % 5], 'Company Name': ['Harbor Pump Co', 'Clearwater Equipment', 'Ridge Valve Systems', 'Westfield Process', 'Lakeview Fluid Tech'][i % 5], Website: ['harborpump.com', 'clearwater.com', 'ridgevalve.com', 'westfield.com', 'lakeviewfluid.com'][i % 5], 'Email 1': 'person' + i + '@example.com', 'Email 1 Validation': 'valid', 'Contact Phone 1': '+1 555 ' + String(1000000 + i), 'Contact City': 'Chicago', 'Contact Country': 'United States', Source: i % 3 ? 'COE Master' : 'Seamless API' })), [41], { deliveryId: CAMPAIGN + ':D2' })
  const key = l => JSON.stringify([l.headers, l.rows.filter((_, i) => !l.excluded.includes(i))])
  const summary = l => ({ listId: l.listId, name: l.name, clientId: l.clientId, clientName: l.clientName, campaignId: l.campaignId, deliveryId: l.deliveryId, status: l.archived ? 'archived' : l.status.toLowerCase(), contactCount: l.rows.length - l.excluded.length, companyCount: 0, sourceCompanyListIds: l.sourceCompanyListIds, prospectedBy: 'Ajay', version: l.version, cleanedWorkbookId: null, createdAt: l.createdAt, updatedAt: l.updatedAt })
  const sheetSummary = s => ({ sheetId: s.sheetId, name: s.name, clientId: s.clientId, clientName: s.clientName, campaignId: s.campaignId, companyIds: [], companyCount: s.companies.length, contactCount: s.contacts?.rows?.length || 0, status: s.archived ? 'archived' : 'draft', prospectedBy: 'Ajay', version: s.version, createdAt: s.createdAt, updatedAt: s.updatedAt, cleanedWorkbookId: null })
  const publicList = l => ({ ...l, cleanedCurrent: !!l.cleaned && l.cleaned.rowsKey === key(l) })
  const summaryJob = { client: 'Equimin', campaign: 'Pumps', tag: 'Equimin_2026_December_4_Pumps', callRows: 2, emailRows: 1, qboRemoved: 0, wrongNumbersRemoved: 0, undeliveredEmailsRemoved: 0, unmappedRowsPreserved: 0, workbookFileName: 'Equimin_2026_December_4.xlsx', csvFileName: 'Equimin_2026_December_4_Pumps.csv', warnings: [] }
  const delivery = (c, w, over = {}) => { const done = (over.state || c.state) === 'COMPLETED' || state.completed.has(c.id + ':D' + w); return { id: c.id + ':D' + w, week: w, releaseDate: over.due || c.due, effortSlots: 2, status: done ? 'COMPLETED' : over.state || c.state, originalStart: null, originalDue: { date: over.due || c.due, half: 1 }, forecastStart: null, forecastDue: { date: over.due || c.due, half: 1 }, actualCompletedAtUtc: done ? (over.due || c.due) + 'T08:00:00.000Z' : null, reason: c.state === 'BLOCKED' ? 'Waiting for the client to confirm targets.' : null, submissions: (over.rows ?? c.rows) ? [{ workbookId: 3142, mappingRecordId: 'm-' + c.id + w, sourceCreatedAtUtc: '2026-12-18T08:00:00.000Z', submittedAtUtc: '2026-12-18T09:00:00.000Z', preparedRows: over.rows ?? c.rows, actorId: 11, strategyVersion: 1 }] : [] } }
  const cycle = c => ({ version: 2, campaignId: c.id, cycleNumber: 1, clientId: c.client[0], coeId: c.owner[0], atlId: 1, pmId: 3, createdAtUtc: '2026-12-01T08:00:00.000Z', startDate: '2026-12-01', durationWeeks: 4, strategyVersion: 1, priority: 'NORMAL', state: 'ACTIVE', contactBenchmark: 350, deliveries: [...(c.week > 1 ? [delivery(c, c.week - 1, { state: 'COMPLETED', due: '2026-12-16', rows: 340 })] : []), delivery(c, c.week)], reviews: [] })
  const record = (c, type, over = {}) => ({ record_id: c.id, campaign_id: c.id, client_id: c.client[0], record_type: type, title: c.title, status: 'PROSPECTING', owner_user_id: 3, owner_name: 'Priya', due_date: '2027-01-04', record_version: 4, created_by_user_id: 3, updated_by_user_id: 3, created_at_utc: '2026-12-01T08:00:00.000Z', updated_at_utc: '2026-12-20T08:00:00.000Z', client_name: c.client[1], payload: { brief: c.brief }, ...over })
  const task = (c, code, status, owner, due) => record(c, 'TASK', { record_id: c.id + ':TASK:' + code, title: code, status, owner_user_id: owner[0], owner_name: owner[1], due_date: due, payload: { taskCode: code } })
  const detail = c => ({ ok: true, campaign: record(c, 'CAMPAIGN'), viewerUserId: viewer, tasks: [task(c, 'PLAN-02', 'COMPLETED', [3, 'Priya'], '2026-12-03'), task(c, 'LIST-01', c.state, c.owner, c.due), task(c, 'LIST-02', 'PENDING', [1, 'Karan'], '2026-12-31')], notes: state.notes.filter(n => n.campaign_id === c.id), events: [], canAdmin: superAdmin, metrics: [], documents: [], scan_truncated: false, workflow: { [c.id + ':TASK:PLAN-02']: { missing: [], validated: true, historicalGap: false } }, schedule: { cycles: [{ cycle: cycle(c), recordVersion: 7 }], permissions: { manage: false, submit: true }, today: TODAY, rootVersion: 4 } })
  const researchRow = c => ({ campaign_id: c.id, client_id: c.client[0], client_name: c.client[1], client_active: 1, simulation: 0, title: c.title, status: 'PROSPECTING', schedule_version: 2, launch_date: '2027-01-04', research_id: c.id + ':TASK:LIST-01', research_status: c.state, research_due: c.due, research_owner_id: c.owner[0], research_owner: c.owner[1], review_id: c.id + ':TASK:LIST-02', review_status: 'PENDING', review_owner: 'Karan', mapped_workbooks: c.rows ? 1 : 0 })
  const bump = o => { o.version++; o.updatedAt = now() }
  const handle = (p, q, method, body) => {
    state.calls.push(p); if (method === 'POST') state.writes.push(p)
    if (p === '/api/lynx-auth/status') return [200, { ok: true, enabled: true }]
    if (p === '/api/lynx-auth/session') return [200, { ok: true, user: { ...user, admin: false, superAdmin, readOnly: false } }]
    if (p === '/api/lynx-auth/activity') return [200, { ok: true }]
    if (p === '/api/lynx-billable-qbos') { state.billable.push(Object.fromEntries(q)); const preview = q.get('preview'); if (preview !== null ? preview !== 'COE' || q.has('manager') || !superAdmin : !['coe', 'coe_atl', 'coe_tl'].includes(user.role)) return [403, { ok: false, error: 'Verified Super Admin preview required' }]; return [200, billableQbos(q.get('month'), user.role, preview !== null)] }
    if (p === '/api/coe-cleaner/options') return [200, { ok: true, clients: [...new Map(mine.map(c => c.client))].map(([clientId, name]) => ({ clientId, account: name, name })) }]
    if (p === '/api/coe-cleaner/sheets/list') return [200, { ok: true, sheets: Object.values(state.sheets).filter(s => q.get('archived') === '1' ? s.archived : !s.archived).map(sheetSummary) }]
    if (p === '/api/coe-cleaner/sheets/get') return [200, { ok: true, sheet: state.sheets[Number(q.get('id'))] }]
    if (p === '/api/coe-cleaner/sheets/create') { const id = state.next++; state.sheets[id] = mkSheet(id, body.name || clientName(body.clientId).toUpperCase() + '_' + TODAY, body.companies || [], { headers: body.headers || ['Company', 'Website'], clientId: body.clientId, clientName: clientName(body.clientId), campaignId: body.campaignId || null }); return [200, { ok: true, sheet: state.sheets[id] }] }
    if (p === '/api/coe-cleaner/sheets/save') { const s = state.sheets[body.sheetId]; if (body.expectedVersion !== s.version) return [409, { ok: false, error: 'Someone else saved this sheet.' }]; for (const k of ['name', 'campaignId', 'headers', 'companies']) if (body.patch[k] !== undefined) s[k] = body.patch[k]; bump(s); return [200, { ok: true, sheet: s }] }
    if (p === '/api/coe-cleaner/sheets/archive') { const s = state.sheets[body.sheetId]; s.archived = body.archived !== false; bump(s); return [200, { ok: true, sheet: s }] }
    if (p === '/api/coe-cleaner/contact-lists/list') return [200, { ok: true, lists: Object.values(state.lists).filter(l => q.get('archived') === '1' ? l.archived : !l.archived).map(summary) }]
    if (p === '/api/coe-cleaner/contact-lists/get') return [200, { ok: true, list: publicList(state.lists[Number(q.get('id'))]) }]
    if (p === '/api/coe-cleaner/contact-lists/create') { const id = state.next++; state.lists[id] = mkList(id, body.name || clientName(body.clientId) + '_2026_December_4_Pumps', body.rows || [], body.sourceCompanyListIds || [], { clientId: body.clientId, clientName: clientName(body.clientId), campaignId: body.campaignId || null, deliveryId: body.deliveryId || null, headers: body.headers || [...H], excluded: body.excluded || [] }); return [200, { ok: true, list: publicList(state.lists[id]) }] }
    if (p === '/api/coe-cleaner/contact-lists/archive') { const l = state.lists[body.listId]; l.archived = body.archived !== false; bump(l); return [200, { ok: true, list: publicList(l) }] }
    if (p === '/api/coe-cleaner/contact-lists/save') {
      const l = state.lists[body.listId]
      if (state.failSaves) { state.failSaves--; return [503, { ok: false, error: 'Service unavailable' }] }
      if (state.conflictOnce) { state.conflictOnce = false; l.version++; l.rows = l.rows.map((r, i) => i ? r : r.map((v, c) => c === col('Contact City') ? 'Changed elsewhere' : v)) }
      if (body.expectedVersion !== l.version) return [409, { ok: false, error: 'Someone else saved this contact list. Reload it before continuing.' }]
      for (const k of ['name', 'campaignId', 'deliveryId', 'headers', 'rows', 'excluded', 'sourceCompanyListIds']) if (body.patch[k] !== undefined) l[k] = body.patch[k]
      if (body.patch.rows !== undefined && body.patch.excluded === undefined) l.excluded = []
      if (body.patch.cleanerJobId) { l.cleaned = { jobId: body.patch.cleanerJobId, rowsKey: key(l), at: now(), by: 'Ajay', summary: summaryJob }; l.status = 'CLEANED' }
      else if (body.patch.rows !== undefined && l.status === 'CLEANED') l.status = 'DRAFT'
      bump(l); return [200, { ok: true, list: publicList(l) }]
    }
    if (p === '/api/coe-cleaner/contact-lists/submit') {
      const l = state.lists[body.listId]
      if (!l.cleaned || l.cleaned.rowsKey !== key(l)) return [409, { ok: false, code: 'STALE_OUTPUT', error: 'The cleaned output is out of date.' }]
      if (l.submission) return [200, { ok: true, list: publicList(l) }]
      if (body.expectedVersion !== l.version) return [409, { ok: false, error: 'Someone else saved this contact list.' }]
      state.posts++; l.status = 'SUBMITTED'; l.submission = { state: 'SUBMITTED', jobId: l.cleaned.jobId, at: now(), by: 'Ajay', deliveryId: l.deliveryId, campaignId: l.campaignId, workbookFileName: summaryJob.workbookFileName, csvFileName: summaryJob.csvFileName }; bump(l)
      state.job = { ...state.job, status: 'SAVED' }; return [200, { ok: true, list: publicList(l) }]
    }
    if (p === '/api/coe-cleaner/contact-lists/eligibility') return [200, { ok: true, checked: body.emails.length, qbo: body.emails.filter(e => e.startsWith('qbo@')), wrongNumber: [], bounced: [] }]
    if (p === '/api/domain-intel/batch') return [200, { ok: true, results: body.domains.map(d => ({ website: d, dnp: false, contactCount: d === 'mayfran.com' || d === 'flender.com' ? 1 : 0, contacts: d === 'mayfran.com' ? [{ id: 11 }] : d === 'flender.com' ? [{ id: 13 }] : [] })) }]
    if (p === '/api/domain-intel/export') return [200, { ok: true, rows: body.contactIds.map(id => ({ first_name: id === 11 ? 'Ada' : 'Ira', last_name: 'Example', job_title: '', company_name: id === 11 ? 'Mayfran International' : 'Flender', company_domain_name: id === 11 ? 'mayfran.com' : 'flender.com', email_id: id === 11 ? 'ada@mayfran.example' : 'ira@flender.example', contact_phone: '+1 555 01' + id })) }]
    if (p === '/api/coe-cleaner/contacts/availability') return [200, { ok: true, seamless: true }]
    if (p === '/api/coe-cleaner/contacts/start') { state.seamlessStarts++; return [200, { ok: true, job: { jobId: JOB, status: 'RUNNING', phase: 'SEARCH', companies: body.companies.length, searched: 0, found: 0, notFound: 0, creditsUsed: null, rows: [] }, alreadySearched: [] }] }
    if (p === '/api/coe-cleaner/contacts/status') {
      const bought = state.seamlessBuys.at(-1)
      if (bought) return [200, { ok: true, job: { jobId: JOB, status: 'READY', phase: 'DONE', companies: 2, searched: 2, found: bought.length, notFound: 0, creditsUsed: bought.length * 6, rows: bought.map(i => raw({ 'First Name': 'Sam' + i, 'Company Name': 'Sandvik', Website: 'sandvik.com', 'Email 1': 'sam' + i + '@sandvik.example', 'Contact Phone 1': '+1 555 02' + i, Source: 'Seamless API' })) } }]
      return [200, { ok: true, job: { jobId: JOB, status: 'CONFIRM', phase: 'CONFIRM', companies: 2, searched: 2, found: 0, notFound: 0, creditsUsed: null, rows: [], confirm: { creditsPerContact: 6, candidates: [0, 1, 2].map(i => ({ i, company: 'Sandvik', domain: 'sandvik.com', name: 'Sam' + i + ' Example', title: 'Buyer' })) } } }]
    }
    if (p === '/api/coe-cleaner/contacts/confirm') { if (body.maxCredits !== body.candidates.length * 6) return [409, { ok: false, code: 'CREDITS_CHANGED', error: 'changed' }]; if (state.seamlessBuys.length) return [409, { ok: false, error: 'This search is not waiting for a confirmation.' }]; state.seamlessBuys.push(body.candidates); return [200, { ok: true, job: { status: 'RUNNING' } }] }
    if (p === '/api/coe-cleaner/start') { state.job = { jobId: 'lynx-00000000-0000-4000-8000-0000000000c9', status: 'QUEUED', error: '', summary: null, rowAccounting: null, notificationSent: false, databaseQueued: false, import: null }; return [200, { ok: true, job: state.job }] }
    if (p === '/api/coe-cleaner/status') { if (state.job.status === 'QUEUED') state.job = { ...state.job, status: 'READY', summary: summaryJob }; return [200, { ok: true, job: state.job }] }
    if (p === '/api/coe-cleaner/save') { state.posts++; return [500, { ok: false, error: 'contact lists submit through contact-lists/submit' }] }
    if (p === '/api/coe-cleaner/data/access') return [200, { ok: true, reuse: true, outreach: true, bridge: true }]
    if (p === '/api/ops-campaigns/research-register') { const s = q.get('status') || 'open', term = (q.get('q') || '').toLowerCase(), client = Number(q.get('clientId')) || 0, rows = mine.filter(c => (!client || c.client[0] === client) && (!term || (c.title + c.client[1] + c.id).toLowerCase().includes(term))).map(researchRow); return [200, { ok: true, rows: s === 'closed' ? [] : rows, total: s === 'closed' ? 0 : rows.length, next: null, today: TODAY, viewerUserId: viewer, canAdmin: superAdmin, schedulingV2: true }] }
    if (p === '/api/ops-campaigns/schedule-register') return [200, { ok: true, rows: mine.map(c => ({ cycle: cycle(c), recordVersion: 7, title: c.title, clientName: c.client[1], coeName: c.owner[1] })), today: TODAY, viewerUserId: viewer, canAdmin: superAdmin, capacityAlerts: [] }]
    const m = /^\/api\/ops-campaigns\/([^/]+)(?:\/(.*))?$/.exec(p), c = m && CAMPAIGNS.find(x => x.id === m[1])
    if (c && !m[2]) return [200, detail(c)]
    if (c && m[2] === 'schedule' && method === 'GET') return [200, { ok: true, ...detail(c).schedule }]
    if (c && /^tasks\/.*\/notes$/.test(m[2])) { state.notes.push({ ...record(c, 'NOTE'), record_id: 'n' + state.notes.length, created_by_name: user.name, created_at_utc: now(), payload: { taskId: decodeURIComponent(m[2].split('/')[1]), text: body.text, category: body.category } }); return [200, { ok: true }] }
    return [404, { ok: false, error: 'Unmocked test API ' + p }]
  }
  return { state, handle }
}
/** Serve the built bundle for `base` with every /api call answered by the mock. */
export async function mockPage(page, handle, base, origin = 'http://127.0.0.1:4173') {
  await page.route(base + '/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname.startsWith('/api/')) {
      const method = route.request().method()
      let body = null
      if (method === 'POST') { try { body = route.request().postDataJSON() } catch { body = null } }
      const [status, json] = handle(url.pathname, url.searchParams, method, body)
      return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) })
    }
    const response = await route.fetch({ maxRetries: 2, url: origin + url.pathname + url.search, headers: { ...route.request().headers(), host: new URL(origin).host } })
    return route.fulfill({ response })
  })
}
