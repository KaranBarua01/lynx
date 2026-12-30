import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import worker from '../src/worker.ts'
import {inAudience} from '../src/integrations/market-signals/gateway.ts'
import {SUPER_ADMIN_OWNER_SLACK_ID as OWNER,SUPER_ADMIN_SECOND_SLACK_ID as SECOND} from '../src/integrations/lynx-otp/superadmin-policy.ts'
import {archive,madeUpEdition} from './market-signals-fixtures.mjs'
import {signedIn as open} from './market-signals-worker.mjs'

const TEST_DAY=20261230,DAY=20261228
const editions=()=>[madeUpEdition('2026-12-28'),madeUpEdition('2026-12-30','manual_test')]
const signedIn=(options={})=>open({source:archive(editions()),...options})
const refused=(r,status,reason)=>assert.deepEqual([r.status,r.body],[status,{ok:false,reason}])

test('the owner reads the list and an edition; ids reach the archive as numbers',async()=>{
 const {get,source,limits}=await signedIn(),list=await get(),one=await get('?id='+TEST_DAY)
 assert.deepEqual((await get('/access')).body,{ok:true,allowed:true})
 assert.equal(list.status,200);assert.deepEqual(list.body.editions.map(e=>[e.id,e.run_type]),[[DAY,'scheduled'],[TEST_DAY,'manual_test']])
 assert.equal(one.body.edition.id,TEST_DAY);assert.equal(one.body.meta.coverage,'partial')
 assert.deepEqual(source.calls,[['list',{includeTest:true}],['get',TEST_DAY,{includeTest:true}]])
 assert.match(list.headers.get('Cache-Control'),/private, no-store/);assert.equal(limits.length,2);assert.ok(limits.every(k=>/^lynx-market-signals:[0-9a-f]{24}$/.test(k)))
})
test('signed-out, expired and revoked sessions get nothing',async()=>{
 const {get,db,source}=await signedIn()
 for(const path of ['','?id='+DAY,'/access'])for(const cookie of ['','__Host-lynx-otp='+'y'.repeat(43)])refused(await get(path,{cookie}),401,'signed_out')
 db.exec('UPDATE lynx_otp_sessions SET revoked_ms=1');refused(await get(),401,'signed_out')
 db.exec('UPDATE lynx_otp_sessions SET revoked_ms=NULL,idle_expires_ms=1');refused(await get('?id='+DAY),401,'signed_out')
 assert.deepEqual(source.calls,[])
})
test('everyone outside the audience is refused, whatever their role or grant',async()=>{
 const people=[...['SDR','ATL','TL','COE','COE_ATL','COE_TL','APM','PM'].map(role=>({slack:'U0000000001',role})),{slack:'U0000000001',role:'PM',grant:true},{slack:SECOND,role:'COE_ATL'},{slack:OWNER,grant:false}]
 for(const who of people){
  const {get,source}=await signedIn(who),label=JSON.stringify(who)
  assert.deepEqual((await get('/access')).body,{ok:true,allowed:false},label)
  for(const path of ['','?id='+DAY,'?id='+TEST_DAY,'?id=1'])refused(await get(path),403,'not_allowed')
  assert.deepEqual(source.calls,[],label)
 }
})
test('View as and browser parameters never widen access or ask for tests',async()=>{
 const other=await signedIn({slack:'U0000000001',role:'SDR'})
 for(const q of ['?preview=TL&manager=1','?preview=COE','?includeTest=true','?role=pm','?owner=1&id='+DAY])refused(await other.get(q),403,'not_allowed')
 assert.deepEqual((await other.get('/access?preview=COE&role=pm&allowed=true')).body,{ok:true,allowed:false})
 const owner=await signedIn();for(const q of ['?preview=TL&manager=1','?includeTest=false','?id='+DAY+'&id='+TEST_DAY])refused(await owner.get(q),400,'invalid_request')
 assert.deepEqual([...other.source.calls,...owner.source.calls],[])
 const og=await worker.fetch(new Request('https://lynx.test/preview/api/lynx-market-signals',{headers:{Cookie:'__Host-lynx-otp='+'x'.repeat(43)}}),owner.env,{});assert.equal(og.status,403)
})
test('the switch is off unless it is exactly "true", for the owner too',async()=>{
 for(const value of [undefined,'','false','TRUE','1']){
  const {get,source}=await signedIn({settings:{LYNX_MARKET_SIGNALS_ENABLED:value}})
  assert.deepEqual((await get('/access')).body,{ok:true,allowed:false});refused(await get(),404,'disabled');refused(await get('?id='+DAY),404,'disabled');assert.deepEqual(source.calls,[])
 }
})
test('widening the audience is a setting; tests stay with the owner',async()=>{
 for(const [setting,who,allowed] of [['owner,pm',{slack:'U0000000001',role:'PM'},true],['owner, PM ,tl',{slack:'U0000000001',role:'TL'},true],['owner,pm',{slack:'U0000000001',role:'APM'},false],['super_admins',{slack:SECOND,role:'COE_ATL'},true],['owner,everyone,*',{slack:'U0000000001',role:'PM'},false],['',{},false],[undefined,{},false]]){
  const {get,source}=await signedIn({...who,settings:{LYNX_MARKET_SIGNALS_AUDIENCE:setting}});assert.equal((await get('/access')).body.allowed,allowed,String(setting))
  if(!allowed||who.slack===undefined)continue
  assert.deepEqual((await get()).body.editions.map(e=>e.id),[DAY]);refused(await get('?id='+TEST_DAY),404,'not_found')
  assert.ok(source.calls.every(c=>c.at(-1).includeTest===false))
 }
 assert.equal(inAudience('management',{role:'management',superAdmin:false,owner:false}),true)
})
test('a test edition is dropped even if the archive sends one unasked, and unknown run types never appear',async()=>{
 const leaky=archive(editions()),all=editions();leaky.listEditions=async()=>({ok:true,editions:[...all.map(e=>({...e,secret:'x'})),{...all[0],id:1,run_type:'draft'},null]});leaky.getEdition=async id=>({ok:true,meta:all[1],edition:all[1]})
 const {get}=await signedIn({slack:'U0000000001',role:'PM',source:leaky,settings:{LYNX_MARKET_SIGNALS_AUDIENCE:'pm'}}),list=(await get()).body.editions
 assert.deepEqual(list.map(e=>e.id),[DAY]);assert.ok(!('secret' in list[0])&&!('articles' in list[0]));refused(await get('?id='+TEST_DAY),404,'not_found')
})
test('bad ids are refused before the archive is asked',async()=>{
 const {get,source}=await signedIn();for(const id of ['','abc','1','202612300','2026-12-30','../20261230','20261230.json','-2026123','%2020261230','1e7','10000101'])refused(await get('?id='+id),400,'invalid_id')
 assert.deepEqual(source.calls,[])
})
test('each archive failure keeps its own reason, and anything unexpected is unavailable',async()=>{
 for(const [reason,status] of [['invalid_id',400],['not_found',404],['unavailable',503],['integrity_failed',502]])refused(await (await signedIn({source:archive([],{[DAY]:reason})})).get('?id='+DAY),status,reason)
 refused(await (await signedIn({source:archive([],{list:'unavailable'})})).get(),503,'unavailable')
 const boom=async()=>{throw Error('no such entrypoint')},log=console.error;console.error=()=>{}
 try{
  for(const source of [undefined,{listEditions:boom,getEdition:boom},{listEditions:async()=>null,getEdition:async()=>'x'},{listEditions:async()=>({ok:false,reason:'constructor'}),getEdition:async()=>({ok:false})}]){
   const {get}=await signedIn({settings:{MARKET_SIGNALS:source}});refused(await get(),503,'unavailable');refused(await get('?id='+DAY),503,'unavailable')
  }
  const down=await signedIn({settings:{injcoedb:{prepare(){throw Error('D1 down')}}}});refused(await down.get(),503,'unavailable')
 }finally{console.error=log}
 const [a,b]=editions();refused(await (await signedIn({source:{getEdition:async()=>({ok:true,meta:a,edition:b})}})).get('?id='+DAY),502,'integrity_failed')
})
test('only GET from this site is accepted, and the request limit holds',async()=>{
 const {get}=await signedIn();refused(await get('',{method:'POST'}),405,'method_not_allowed');refused(await get('',{headers:{'Sec-Fetch-Site':'cross-site'}}),403,'not_allowed')
 refused(await (await signedIn({settings:{LYNX_ALLOCATION_RATE_LIMITER:{limit:async()=>({success:false})}}})).get(),429,'rate_limited')
})
test('an empty archive is an empty list, not an error',async()=>{assert.deepEqual((await (await signedIn({source:archive([])})).get()).body,{ok:true,editions:[]})})
test('first release settings: owner only, bound to the reader and nothing else',()=>{
 const c=readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8')
 assert.match(c,/"LYNX_MARKET_SIGNALS_AUDIENCE": "owner"/);assert.match(c,/"binding": "MARKET_SIGNALS",\s+"service": "chuck-external-intelligence",\s+"entrypoint": "MarketSignalsReader"/)
 assert.doesNotMatch(c,/chuck-external-intel"|EMI_|observability/)
})
