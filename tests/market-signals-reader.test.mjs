import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {articleSignals,articleSources,checkEdition,countType,dayFromParam,deadlineNotice,distinctSources,filterEdition,formatDay,indiaToday,industriesOf,latestNormal,markWords,neighbours,olderAnnouncements,signalType,visibleEditions} from '../src/features/market-signals/edition.ts'
import {STORY_MARKET_INTELLIGENCE as MARKET,storyChapter,storyDockPrimary,withMarketIntelligence} from '../src/features/prototype/story-paths.ts'
import {storyRedirectFor} from '../src/features/lynx-otp/story-only.ts'
import {madeUpEdition,quiet,rowOf} from './market-signals-fixtures.mjs'

const regular={normalRunTypes:['manual','scheduled'],testRunTypes:['manual_test']},day='2026-12-28',read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')
const checked=(change,meta={})=>{const e=madeUpEdition(day,'scheduled',change);return checkEdition(e,{...rowOf(e),...meta})}
const search=(query,type=null,industry=null)=>filterEdition(madeUpEdition(day),{query,type,industry}),ids=hits=>hits.map(h=>h.article.id)

test('dates use the eight-digit link form and the India calendar',()=>{
 assert.equal(dayFromParam('20261230'),'2026-12-30');for(const bad of ['20260230','2026-12-30','20261399','','abc','202612300'])assert.equal(dayFromParam(bad),null,bad)
 assert.equal(indiaToday(new Date('2026-12-29T18:29:00Z')),'2026-12-29');assert.equal(indiaToday(new Date('2026-12-29T18:31:00Z')),'2026-12-30');assert.equal(formatDay('2026-12-30'),'30 December 2026')
})
test('Latest is the newest regular edition and never a test; gaps, months and years are skipped',()=>{
 const rows=[...['2025-12-31','2026-01-02','2026-12-23','2026-12-28'].map(d=>rowOf(madeUpEdition(d))),rowOf(madeUpEdition('2026-12-21','manual')),rowOf(madeUpEdition('2026-12-30','manual_test'))],seen=visibleEditions(rows,regular)
 assert.equal(seen.length,6);assert.equal(latestNormal(seen,regular).id,20261228);assert.equal(latestNormal(seen.filter(m=>m.run_type==='manual_test'),regular),null)
 assert.equal(neighbours(seen,'2026-12-25').previous.id,20261223);assert.equal(neighbours(seen,'2026-12-25').next.id,20261228);assert.equal(neighbours(seen,'2026-01-02').previous.id,20251231);assert.equal(neighbours(seen,'2026-01-02').next.id,20261221)
 for(const change of [{run_type:'draft'},{id:20261229},{edition_date:'28/12/2026'},{revision:0},{total_signals:-1}])assert.equal(visibleEditions([{...rowOf(madeUpEdition(day)),...change}],regular).length,0,JSON.stringify(change))
})
test('a sound edition and a quiet day pass; content that does not fit its archive row is refused',()=>{
 assert.equal(checked().ok,true);assert.equal(checked(quiet).ok,true);assert.equal(checkEdition(null,rowOf(madeUpEdition(day))).ok,false)
 const cases=[[e=>{e.report_timezone='UTC'},/time zone/],[e=>{e.schema_version='2.0'},/format/],[e=>{e.counts={tier_a:9}},/totals by type/],[e=>{e.article_count=9},/Article count/],[e=>{e.articles[0].signal_keys=['none']},/unknown signal/],
  [e=>{e.articles[1].id=e.articles[0].id},/repeated/],[e=>{e.articles[0].signal_keys=['b']},/not used by any article/],[e=>{e.signals[0].deadline.source_id='S9'},/deadline without its source/],[e=>{e.signals[1].evidence[0].source_id='S1'},/described in two ways/],[e=>{e.lookback_hours='72'},/Reporting window/]]
 for(const [change,message] of cases){const r=checked(change);assert.equal(r.ok,false,String(message));assert.match(r.problems.join('; '),message)}
 for(const [meta,message] of [[{revision:2},/Revision/],[{run_type:'manual'},/Run type/],[{coverage:'partial'},/Coverage/],[{id:20261227},/ID/],[{total_signals:4},/Signal count/]])assert.match(checked(undefined,meta).problems.join('; '),message)
 for(const url of ['javascript:alert(1)','data:text/html,x','https://user:pass@example.com/','not a link'])assert.match(checked(e=>{e.signals[0].evidence[0].url=url}).problems.join(),/unsafe source link/,url)
})
test('type and industry must match on the same signal; hiring is counted apart',()=>{
 const e=madeUpEdition(day);assert.deepEqual(['direct','developing','watchlist','hiring'].map(t=>countType(e,t)),[1,2,1,1]);assert.deepEqual(industriesOf(e),['Cloud valves','Moon castings','Paper gears','Rain tooling'])
 assert.deepEqual(ids(search('','hiring','Paper gears')),['rain-and-hiring']);assert.equal(search('','watchlist','Paper gears').length,0,'one story, but two different signals')
 assert.deepEqual(ids(search('','developing')),['cloud-and-moon']);assert.equal(search('','developing')[0].signals.length,2);assert.equal(search('made-up-1')[0].signals.length,1);assert.equal(search('made-up-1','hiring').length,0)
 assert.deepEqual(ids(search('  MOON foundry ')),['cloud-and-moon']);assert.equal(search('   ').length,3)
 assert.deepEqual([['other','Z'],['hiring','A']].map(([category,tier])=>signalType({category,assessment:{tier}})),[null,'hiring'])
 assert.deepEqual(markWords('A <b>gear</b>','gear').map(p=>p.hit),[false,true,false])
})
test('sources are numbered once; one that cannot be resolved is marked, not swapped',()=>{
 const e=madeUpEdition(day,'scheduled',x=>{x.articles[1].paragraphs[0].source_ids=['S2','S404'];x.articles[1].paragraphs.push({text:'No source.',source_ids:[]})})
 assert.deepEqual(articleSources(e,e.articles[0]).cited.map(c=>c.map(s=>s.n)),[[1],[1]]);assert.deepEqual(articleSources(e,e.articles[1]).cited.map(c=>c.map(s=>s?.n??null)),[[1,null],[2,3],[null]]);assert.equal(distinctSources(e),6)
 assert.equal(deadlineNotice(articleSignals(e,e.articles[0])).title,'One date needs confirmation');assert.deepEqual(olderAnnouncements(e.signals).map(s=>s.event_on),['2026-12-01'])
})
test('the tab follows Clients, or comes last without one; other menus are untouched',()=>{
 const who=role=>({id:'x',name:'X',role,admin:false,readOnly:false}),titles=(role,on)=>withMarketIntelligence(storyDockPrimary(who(role)),on).map(i=>i.title),base=['Today’s Story','My Workspace']
 for(const role of ['pm','sdr','atl'])assert.deepEqual(titles(role,true),[...base,'Clients','Market Intelligence'],role)
 assert.deepEqual(titles('tl',true),[...base,'Clients','Market Intelligence','Client Management']);for(const role of ['coe','coe_atl','coe_tl','apm','management'])assert.deepEqual(titles(role,true),[...base,'Market Intelligence'],role)
 for(const role of ['sdr','atl','tl','coe','coe_atl','coe_tl','apm','pm','management'])assert.deepEqual(withMarketIntelligence(storyDockPrimary(who(role)),false),storyDockPrimary(who(role)),role)
 assert.equal(storyChapter(MARKET.href),'Intelligence')
})
test('the old Market Intelligence hub and its redirects are unchanged',()=>{
 for(const p of ['/MarketIntelligence','/MarketIntelligence/evidence','/market-analytics']){assert.equal(storyRedirectFor(p,'',false),'/story/workspace',p);assert.equal(storyRedirectFor(p,'',true),null,p)}
 assert.equal(storyRedirectFor(MARKET.href,'?date=20261230',false),null)
})
test('no sample edition, fallback or raw markup is part of the app',()=>{
 for(const dir of ['src/features/market-signals/','src/integrations/market-signals/'])for(const file of readdirSync(new URL('../'+dir,import.meta.url)))assert.doesNotMatch(read(dir+file),/fixtures|made-up|sample|dangerouslySetInnerHTML|innerHTML|\.json['"]/i,file)
})
