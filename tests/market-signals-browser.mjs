/** Market Intelligence in the built app, with its API answered by the real Worker code over made-up editions.
 * Needs `vite preview` on PREVIEW_ORIGIN (default port 4173). Usage: node --experimental-strip-types tests/market-signals-browser.mjs */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {archive,madeUpEdition,quiet} from './market-signals-fixtures.mjs'
import {signedIn} from './market-signals-worker.mjs'

const base='http://lynx-story.test',origin=process.env.PREVIEW_ORIGIN||'http://127.0.0.1:4173',PATH='/story/market-intelligence',TITLE='Daily Manufacturing Signals'
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})}),outside=[],errors=[]
const TEST=()=>madeUpEdition('2026-12-30','manual_test'),FEED=()=>[madeUpEdition('2026-12-21','manual'),madeUpEdition('2026-12-23','scheduled',quiet),madeUpEdition('2026-12-28'),TEST()]
async function open(path,{editions=[TEST()],fail={},width=1440,height=960,touch=false,...who}={}){
 const source=archive(editions,fail),session=await signedIn({...who,source}),state={out:false,asked:[],fail,source}
 const context=await browser.newContext({viewport:{width,height},timezoneId:'America/Chicago',hasTouch:touch}),page=await context.newPage();page.setDefaultTimeout(8000)
 page.on('pageerror',e=>errors.push(e.message))
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url())
  if(url.origin!==base){outside.push(url.href);return route.abort()}
  if(!url.pathname.startsWith('/api/')){const response=await route.fetch({maxRetries:2,url:origin+url.pathname+url.search,headers:{...route.request().headers(),host:new URL(origin).host}});return route.fulfill({response})}
  const json=(status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)})
  if(url.pathname==='/api/lynx-auth/status')return json(200,{ok:true,enabled:true})
  if(url.pathname==='/api/lynx-auth/directory')return json(200,{ok:true,people:[]})
  if(url.pathname!=='/api/lynx-auth/session'&&!url.pathname.startsWith('/api/lynx-market-signals'))return json(503,{ok:false,error:'Not part of this test'})
  if(url.pathname.startsWith('/api/lynx-market-signals'))state.asked.push(url.pathname.replace('/api/lynx-market-signals','')+url.search)
  const r=await session.get(url.pathname+url.search,state.out?{cookie:''}:{});return json(r.status,r.body)
 })
 await page.goto(base+path);return {page,state}
}
const flow=async(name,run)=>{await run();console.log('PASS '+name)}
const tabs=p=>p.locator('.story-header-navigation a[aria-label]').evaluateAll(a=>a.map(x=>x.getAttribute('aria-label'))),active=p=>p.locator('.story-header-navigation [aria-current=page]').evaluateAll(a=>a.map(x=>x.getAttribute('aria-label')))
const heading=(p,name)=>p.getByRole('heading',{name}).waitFor(),story=(p,text)=>p.locator('#msr-headline').filter({hasText:text}).waitFor(),tab=p=>p.locator('.story-header-navigation').getByRole('link',{name:'Market Intelligence'})
const overflow=p=>p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)

await flow('the owner gets the tab after Clients; only the test edition exists, so it opens by choice and is never Latest',async()=>{
 const {page:p}=await open('/story/clients');await tab(p).waitFor();assert.deepEqual(await tabs(p),['Today’s Story','My Workspace','Clients','Market Intelligence']);assert.deepEqual(await active(p),['Clients'])
 await tab(p).click();await heading(p,'No regular edition has been published yet');assert.deepEqual(await active(p),['Market Intelligence'],'My Workspace is not highlighted')
 await p.getByRole('link',{name:'30 December 2026 (test edition)'}).click();await story(p,'a paper gear maker');for(const name of ['Test edition','Partial coverage'])await p.getByRole('button',{name}).waitFor();for(const name of ['Previous edition','Next edition','Latest'])assert.equal(await p.getByRole('button',{name,exact:true}).isDisabled(),true)
 await p.locator('.msr-list a').nth(1).click();await story(p,'cloud valves');assert.equal(new URL(p.url()).search,'?date=20261230&article=cloud-and-moon');await p.reload();await story(p,'cloud valves');await p.goBack();await story(p,'a paper gear maker')
})
await flow('regular editions: the tab opens the latest one, skips gaps, and shows a quiet day and a missing date',async()=>{
 const {page:p}=await open(PATH,{editions:FEED()});await story(p,'a paper gear maker');assert.match(p.url(),/date=20261228/);assert.equal(await p.getByRole('button',{name:'Test edition'}).count(),0)
 await p.getByRole('button',{name:'Previous edition',exact:true}).click();await heading(p,'A quiet day: 23 December 2026');await p.getByRole('button',{name:'Previous edition',exact:true}).click();await p.getByRole('button',{name:/Mon, 21 Dec 2026/}).waitFor();await p.getByRole('button',{name:'Latest',exact:true}).click();await p.getByRole('button',{name:/Mon, 28 Dec 2026/}).waitFor()
 await p.goto(base+PATH+'?date=20261225');await heading(p,'No edition for 25 December 2026');await p.goto(base+PATH+'?date=nonsense');await heading(p,'That isn’t a valid date')
})
await flow('empty, unreachable, withdrawn, damaged and unreadable are told apart, and Try again recovers',async()=>{
 const link=PATH+'?date=20261228';let {page:p,state}=await open(PATH,{editions:[]});await heading(p,'No editions have been published yet')
 ;({page:p,state}=await open(link,{editions:FEED(),fail:{list:'unavailable'}}));await heading(p,'The archive can’t be reached right now');delete state.fail.list;await p.getByRole('button',{name:'Try again'}).click();await story(p,'a paper gear maker')
 for(const [reason,title] of [['not_found','No edition for 28 December 2026'],['integrity_failed','The edition for 28 December 2026 is unavailable'],['unavailable','The edition for 28 December 2026 can’t be loaded right now']]){({page:p}=await open(link,{editions:FEED(),fail:{20261228:reason}}));await heading(p,title);assert.equal(await p.locator('.msr-article').count(),0)}
 ;({page:p}=await open(link,{editions:[madeUpEdition('2026-12-28','scheduled',e=>{e.counts={tier_a:9,tier_b:0,tier_c:0,hiring:0}})]}));await heading(p,'The edition for 28 December 2026 is unavailable')
})
await flow('everyone else keeps their menu, and the direct link goes to My Workspace without asking for an edition',async()=>{
 const base2=['Today’s Story','My Workspace'],menus={SDR:[...base2,'Clients'],ATL:[...base2,'Clients'],TL:[...base2,'Clients','Client Management'],PM:[...base2,'Clients'],APM:base2,COE:base2,COE_ATL:base2,COE_TL:base2}
 for(const [role,menu] of Object.entries(menus)){
  const {page:p,state}=await open(PATH+'?date=20261230&article=paper-gears',{slack:'U0000000001',role});await p.waitForURL('**/story/workspace*');await p.locator('.story-header-navigation a').first().waitFor();await p.waitForTimeout(150)
  assert.deepEqual(await tabs(p),menu,role);assert.deepEqual([...new Set(state.asked)],['/access'],role);assert.deepEqual(state.source.calls,[],role);assert.equal(await p.getByText(TITLE).count(),0,role);await p.context().unrouteAll({behavior:'ignoreErrors'});await p.context().close()
 }
})
await flow('the switch off removes the tab and page for the owner too',async()=>{const {page:p,state}=await open(PATH,{settings:{LYNX_MARKET_SIGNALS_ENABLED:'false'}});await p.waitForURL('**/story/workspace*');await p.locator('.story-header-navigation a').first().waitFor();assert.ok(!(await tabs(p)).includes('Market Intelligence'));assert.deepEqual(state.source.calls,[])})
await flow('View as changes nothing about what the owner can read',async()=>{const {page:p,state}=await open('/story/workspace');await p.getByLabel('View as',{exact:true}).selectOption('ATL');await p.waitForTimeout(200);assert.ok((await tabs(p)).includes('Market Intelligence'));await tab(p).click();await heading(p,'No regular edition has been published yet');assert.ok(state.asked.every(a=>['','/access'].includes(a)));assert.ok(state.source.calls.every(c=>c.at(-1).includeTest===true))})
await flow('a session that ends while reading says so',async()=>{const {page:p,state}=await open(PATH,{editions:FEED()});await story(p,'a paper gear maker');state.out=true;await p.getByRole('button',{name:'Previous edition',exact:true}).click();await heading(p,'You’ve been signed out');await p.getByRole('button',{name:'Sign in again'}).waitFor()})
await flow('phones keep the approved drawer above the real LYNX navigation; nothing scrolls sideways',async()=>{
 for(const width of [390,360]){
  const {page:p}=await open(PATH+'?date=20261230',{width,height:800,touch:true});await story(p,'a paper gear maker');const names=await p.locator('.story-mobile-navigation a[aria-label]').evaluateAll(a=>a.map(x=>x.getAttribute('aria-label')));assert.deepEqual(names,['Today’s Story','My Workspace','Clients','Market Intelligence'])
  assert.ok(await p.locator('.msr-section').evaluate(e=>e.getBoundingClientRect().top)<=200);await p.locator('.msr-drawer-button').tap();await p.locator('.msr-types button').filter({hasText:'Hiring'}).tap();await p.getByText('1 article · 1 matching signal').waitFor();await p.keyboard.press('Escape');await p.getByText('1 filter on').waitFor();assert.ok(await overflow(p)<=0)
 }
 for(const width of [768,1100,1180,1271,1440,1920]){const {page:p}=await open(PATH+'?date=20261230',{width});await story(p,'a paper gear maker');await p.waitForTimeout(100);assert.ok(await overflow(p)<=0,width+' px');if(width>=1100){const [nav,right]=await p.evaluate(()=>[document.querySelector('.story-header-navigation nav').lastElementChild.getBoundingClientRect().right,document.querySelector('.og-story-header .top-right').getBoundingClientRect().left]);assert.ok(nav<=right,width+' px: tabs clear the header controls')}}
})
assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);for(const c of browser.contexts())await c.unrouteAll({behavior:'ignoreErrors'});await browser.close();console.log('Market Intelligence browser checks passed')
