import test from 'node:test'
import assert from 'node:assert/strict'
import {handleLynxOtp,OTP_TTL_MS,OTP_IDLE_MS,OTP_ABSOLUTE_MS,SUPER_ADMIN_OWNER_SLACK_ID,APPROVED_SUPER_ADMIN_SLACK_IDS,currentLynxCampaignSession} from './gateway.ts'
import {handleIdentityInsightsGateway} from '../chuck-insights/identity-gateway.ts'
import {QBO_ADMIN_COLUMNS} from '../admin-control/qbo-field-contract.ts'

const origin='https://lynx.test',who='e0000000000000A',slack='U012345678A'
const APPROVED_SECOND='U0BGWJ4LFBM'
const clock=Date.parse('2026-11-13T15:00:00.000Z')
const secret='hash-secret-'.repeat(4),dispatch='private-dispatch-'.repeat(4)
function mock(){
 const identities=new Map([[who,{public_id:who,slack_member_id:slack,
  display_name:'Example SDR',role:'sdr',active:1}]])
 const challenges=new Map(),sessions=new Map(),sql=[],grants=new Set(),fullGrants=new Set()
 const canonicalRoles=new Map(),inactiveOrg=new Set()
 const effective=row=>row&&['SDR','ATL','TL','COE','COE_ATL','COE_TL','APM','PM'].includes(canonicalRoles.get(row.slack_member_id))
  ?{...row,role:canonicalRoles.get(row.slack_member_id).toLowerCase()}:row
 const eligible=row=>row&&!inactiveOrg.has(row.slack_member_id)
 const db={prepare(statement){
  sql.push(statement)
  const bound=(...values)=>({
   async first(){
    if(statement.startsWith('SELECT i.public_id,i.slack_member_id')){
     const row=identities.get(values[0]);return row?.active&&eligible(row)?effective({...row}):null
    }
    if(statement.startsWith('SELECT COUNT(*) AS n')){
     const cs=[...challenges.values()].filter(c=>c.public_id===values[0]&&c.issued_ms>values[1])
     return {n:cs.length,latest:cs.length?Math.max(...cs.map(c=>c.issued_ms)):null}
    }
    if(statement.startsWith('SELECT c.challenge_id')){
     const c=challenges.get(values[0])
     return !c||c.consumed_ms!==null||!eligible(identities.get(c.public_id))?null:{...c,...effective(identities.get(c.public_id))}
    }
    if(statement.startsWith('SELECT 1 AS active FROM org_people WHERE member_id=? AND active=1 AND role=? AND team=? LIMIT 1')){
     const [member,role,team]=values
     const row=[...identities.values()].find(i=>i.slack_member_id===member)
     return row?.active&&eligible(row)&&effective(row).role.toUpperCase()===role&&(['ATL','TL'].includes(role)?team==='SDR':['PM','APM'].includes(role)&&team==='APM')?{active:1}:null
    }
    if(statement.startsWith('SELECT 1 AS allowed FROM lynx_admin_full_grants g')){
     return fullGrants.has(values[0])&&
      APPROVED_SUPER_ADMIN_SLACK_IDS.includes(
       identities.get(values[0])?.slack_member_id)&&
      values.slice(1).includes(identities.get(values[0])?.slack_member_id)?{allowed:1}:null
    }
    if(statement.startsWith('SELECT 1 AS permitted FROM lynx_otp_access_grants')){
     return grants.has(values[0])?{permitted:1}:null
    }
    if(statement.startsWith('SELECT s.*,i.slack_member_id')){
     const s=sessions.get(values[0])
     const i=s&&identities.get(s.public_id)
     return !s||s.revoked_ms!==null||!i?.active||!eligible(i)?null:{...s,...effective(i)}
    }
    throw Error('unexpected first SQL: '+statement)
   },
   async run(){
    if(statement.startsWith('UPDATE lynx_otp_challenges SET consumed_ms=? WHERE public_id=')){
     let changed=0
     for(const c of challenges.values())if(c.public_id===values[1]&&c.consumed_ms===null){
      c.consumed_ms=values[0];changed++
     }
     return {meta:{changes:changed}}
    }
    if(statement.startsWith('INSERT INTO lynx_otp_challenges')){
     const [challenge_id,public_id,code_mac,issued_ms,expires_ms,attempts_left]=values
     const prior=[...challenges.values()].find(c=>c.public_id===public_id&&c.consumed_ms===null)
     if(prior)throw Error('duplicate active challenge')
     challenges.set(challenge_id,{challenge_id,public_id,code_mac,issued_ms,expires_ms,attempts_left,consumed_ms:null})
     return {meta:{changes:1}}
    }
    if(statement.startsWith('UPDATE lynx_otp_challenges SET consumed_ms=? WHERE challenge_id=')){
     const c=challenges.get(values[1]);if(!c||c.consumed_ms!==null||(values.length>2&&c.expires_ms<=values[2]))return {meta:{changes:0}}
     c.consumed_ms=values[0];return {meta:{changes:1}}
    }
    if(statement.startsWith('UPDATE lynx_otp_challenges SET attempts_left=')){
     const c=challenges.get(values[0])
     if(!c||c.consumed_ms!==null||c.expires_ms<=values[1]||c.attempts_left<=0)return {meta:{changes:0}}
     c.attempts_left--;return {meta:{changes:1}}
    }
    if(statement.startsWith('INSERT INTO lynx_otp_sessions')){
     const [token_hash,public_id,created_ms,last_active_ms,idle_expires_ms,absolute_expires_ms]=values
     sessions.set(token_hash,{token_hash,public_id,created_ms,last_active_ms,
      idle_expires_ms,absolute_expires_ms,revoked_ms:null})
     return {meta:{changes:1}}
    }
    if(statement.startsWith('UPDATE lynx_otp_sessions SET token_hash=')){
     const [hash,created,last,idle,old,publicId,now]=values
     const s=sessions.get(old),i=identities.get(publicId)
     if(!s||s.public_id!==publicId||s.revoked_ms!==null||s.idle_expires_ms<=now||s.absolute_expires_ms<=now||!i?.active||!eligible(i))return {meta:{changes:0}}
     sessions.delete(old);sessions.set(hash,{...s,token_hash:hash,created_ms:created,last_active_ms:last,idle_expires_ms:idle})
     return {meta:{changes:1}}
    }
    if(statement.startsWith('UPDATE lynx_otp_sessions SET last_active_ms=')){
     const s=sessions.get(values[2]);if(!s||s.revoked_ms!==null||
      s.idle_expires_ms<=values[3]||s.absolute_expires_ms<=values[4])return {meta:{changes:0}}
     s.last_active_ms=values[0];s.idle_expires_ms=values[1]
     return {meta:{changes:1}}
    }
    if(statement.startsWith('UPDATE lynx_otp_sessions SET revoked_ms=')){
     const s=sessions.get(values[1]);if(s)s.revoked_ms=values[0]
     return {meta:{changes:s?1:0}}
    }
    throw Error('unexpected run SQL: '+statement)
   }
  })
  return {bind:bound,async all(){
   if(statement.startsWith('SELECT i.display_name,')||statement.startsWith('SELECT display_name,role,active,verified_at_utc')){
    return {results:[...identities.values()].map(x=>({
     display_name:x.display_name,role:x.role,active:x.active,
     verified_at_utc:'2026-11-13T00:00:00Z'
    }))}
   }
   if(!statement.startsWith('SELECT public_id,display_name'))throw Error('unexpected all')
   return {results:[...identities.values()].filter(x=>x.active).map(x=>({
    public_id:x.public_id,display_name:x.display_name
   }))}
  }}
 }}
 const env={
  LYNX_SLACK_OTP_ENABLED:'true',LYNX_OTP_HASH_SECRET:secret,
  LYNX_OTP_DISPATCH_TOKEN:dispatch,
  LYNX_OTP_RATE_LIMITER:{limit:async()=>({success:true})},
  CHUCK_OTP_DELIVERY:{fetch:async()=>new Response(null,{status:200})},
  injcoedb:db
 }
 return {env,db,identities,challenges,sessions,grants,fullGrants,canonicalRoles,inactiveOrg,sql}
}
function request(path,body,cookie,method='POST',other={}){
 const headers={
  'Origin':origin,'Content-Type':'application/json',
  ...(cookie?{'Cookie':cookie}:{}),...other
 }
 return new Request(origin+path,{method,headers,
  ...(method==='GET'?{}:{body:JSON.stringify(body||{})})})
}
const get=(path,cookie)=>request(path,null,cookie,'GET')
async function start(m,now=clock){
 const delivered=[]
 const res=await handleLynxOtp(request('/api/lynx-auth/start',{employeeId:who}),m.env,{
  now,send:async(user,code)=>{delivered.push({user,code});return true}
 })
 return {res,delivered,data:await res.json()}
}
async function verify(m,cid,code,now=clock){
 return handleLynxOtp(request('/api/lynx-auth/verify',{challengeId:cid,code}),m.env,{now})
}
test('disabled by default; unauthenticated endpoints fail closed',async()=>{
 const m=mock();m.env.LYNX_SLACK_OTP_ENABLED='false'
 const a=await handleLynxOtp(get('/api/lynx-auth/status'),m.env)
 assert.deepEqual(await a.json(),{ok:true,enabled:false,idleHours:48})
 const b=await handleLynxOtp(request('/api/lynx-auth/start',{employeeId:who}),m.env)
 assert.equal(b.status,404)
 assert.equal(m.challenges.size,0)
})
test('directory only lists display labels, never raw Slack IDs or roles',async()=>{
 const m=mock()
 const res=await handleLynxOtp(get('/api/lynx-auth/directory'),m.env)
 assert.equal(res.status,200)
 const payload=await res.json()
 assert.deepEqual(payload.people,[{id:who,name:'Example SDR'}])
 assert(!JSON.stringify(payload).includes(slack))
 assert(!JSON.stringify(payload).includes('sdr'))
})
test('8-digit code delivered only to mapped Slack member, stored as MAC not plaintext',async()=>{
 const m=mock()
 const {res,data,delivered}=await start(m)
 assert.equal(res.status,200)
 assert.match(data.challengeId,/^[A-Za-z0-9_-]{32}$/)
 assert.equal(delivered.length,1)
 assert.equal(delivered[0].user,slack)
 assert.match(delivered[0].code,/^[0-9]{8}$/)
 assert(!JSON.stringify([...m.challenges.values()]).includes(delivered[0].code))
 assert.equal([...m.challenges.values()][0].expires_ms-clock,OTP_TTL_MS)
})
test('wrong code burns one attempt; correct single-use code creates scoped session; replay fails',async()=>{
 const m=mock()
 const {data,delivered}=await start(m)
 const bad=await verify(m,data.challengeId,'11111111'===delivered[0].code?'22222222':'11111111')
 assert.equal(bad.status,401)
 assert.equal([...m.challenges.values()][0].attempts_left,4)
 const good=await verify(m,data.challengeId,delivered[0].code)
 assert.equal(good.status,200)
 const cookie=good.headers.get('Set-Cookie')
 assert.match(cookie,/__Host-lynx-otp=/)
 assert.match(cookie,/Max-Age=172800/)
 assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/)
 assert.equal((await good.json()).user.role,'sdr')
 assert.equal(m.sessions.size,1)
 assert.equal([...m.sessions.values()][0].absolute_expires_ms-clock,OTP_ABSOLUTE_MS)
 const replay=await verify(m,data.challengeId,delivered[0].code)
 assert.equal(replay.status,401)
 const session=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now:clock+5000})
 assert.equal(session.status,200)
 assert.equal((await session.json()).user.name,'Example SDR')
})
test('signed-in SDR receives 403 on every /PM read and write API without loading meeting data',async()=>{
 const m=mock()
 m.env.LYNX_PM_WORKSPACE_ENABLED='true'
 m.env.LYNX_PM_WORKSPACE_WRITES_ENABLED='true'
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 assert.equal(login.status,200)
 const cookie=login.headers.get('Set-Cookie')
 for(const path of [
  '/api/lynx-auth/pm/access',
  '/api/lynx-auth/pm/meetings?from=2026-11-26&to=2026-11-27',
  '/api/lynx-auth/pm/meeting?id=1087',
  '/api/lynx-auth/pm/meetings?from=2026-11-26&to=2026-11-27&assignedPm=__unassigned__',
  '/api/lynx-auth/pm/atls'
 ]){
  const res=await handleLynxOtp(get(path,cookie),m.env,{now:clock+1000})
  assert.equal(res.status,403,path)
  assert.match((await res.json()).error,/Meeting workspace permission/)
 }
 for(const path of [
  '/api/lynx-auth/pm/outcome',
  '/api/lynx-auth/pm/reschedule',
  '/api/lynx-auth/pm/invite-accepted'
 ]){
  const res=await handleLynxOtp(request(path,{},cookie),m.env,{now:clock+1000})
  assert.equal(res.status,403,path)
 }
 assert.equal(m.sql.filter(q=>q.includes('qbo_records')||q.includes('qbo_activity')).length,0,
  'no meeting SQL runs when the user is an SDR')
 const ordinarySession=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now:clock+2000})
 assert.equal(ordinarySession.status,200,'SDR can still use their normal authenticated tools')
})
test('OTP expires at five minutes and cannot create a session',async()=>{
 const m=mock();const {data,delivered}=await start(m)
 const res=await verify(m,data.challengeId,delivered[0].code,clock+OTP_TTL_MS)
 assert.equal(res.status,401)
 assert.equal(m.sessions.size,0)
})
test('48-hour inactivity timeout, sliding extension and logout are enforced in D1',async()=>{
 const m=mock();const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 let res=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now:clock+OTP_IDLE_MS-1000})
 assert.equal(res.status,200)
 const renewed=res.headers.get('Set-Cookie')
 res=await handleLynxOtp(get('/api/lynx-auth/session',renewed),m.env,{now:clock+OTP_IDLE_MS+1000})
 assert.equal(res.status,200)
 res=await handleLynxOtp(get('/api/lynx-auth/session',renewed),m.env,{now:clock+3*OTP_IDLE_MS+1000})
 assert.equal(res.status,401)
 const logout=await handleLynxOtp(request('/api/lynx-auth/logout',{},renewed),m.env,{now:clock+OTP_IDLE_MS+2000})
 assert.equal(logout.status,200)
 assert.match(logout.headers.get('Set-Cookie'),/Max-Age=0/)
 res=await handleLynxOtp(get('/api/lynx-auth/session',renewed),m.env,{now:clock+OTP_IDLE_MS+3000})
 assert.equal(res.status,401)
})
test('14-day absolute login cap is enforced even with continuing activity',async()=>{
 assert.equal(OTP_IDLE_MS,48*60*60*1000)
 assert.equal(OTP_ABSOLUTE_MS,14*24*60*60*1000)
 const m=mock();const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 assert.equal(login.status,200)
 let cookie=login.headers.get('Set-Cookie')
 const initial=[...m.sessions.values()][0]
 assert.equal(initial.idle_expires_ms,clock+OTP_IDLE_MS)
 assert.equal(initial.absolute_expires_ms,clock+OTP_ABSOLUTE_MS)
 // Refresh within each 48-hour inactivity window, including immediately
 // before the absolute deadline. Neither the cookie nor the D1 row may
 // extend past 14 days.
 for(let dayTwo=1;dayTwo<=7;dayTwo++){
  const now=clock+dayTwo*(OTP_IDLE_MS-10_000)
  const session=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now})
  assert.equal(session.status,200,'active session step '+dayTwo)
  cookie=session.headers.get('Set-Cookie')
 }
 assert.match(cookie,/Max-Age=70(?:;|$)/)
 assert.equal([...m.sessions.values()][0].idle_expires_ms,clock+OTP_ABSOLUTE_MS)
 const expired=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,
  {now:clock+OTP_ABSOLUTE_MS})
 assert.equal(expired.status,401,'14-day absolute expiry requires new OTP sign-in')
})
test('idle session expires at exactly 48 hours with no activity',async()=>{
 const m=mock();const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const expired=await handleLynxOtp(
  get('/api/lynx-auth/session',login.headers.get('Set-Cookie')),m.env,
  {now:clock+OTP_IDLE_MS})
 assert.equal(expired.status,401)
})
test('resend cooldown prevents a second unsolicited Slack DM',async()=>{
 const m=mock()
 const a=await start(m),b=await start(m,clock+5000)
 assert.equal(a.delivered.length,1)
 assert.equal(b.delivered.length,0)
 assert.equal(m.challenges.size,1)
})
test('active employee revocation blocks their previously issued session',async()=>{
 const m=mock();const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 m.identities.get(who).active=0
 const s=await handleLynxOtp(get('/api/lynx-auth/session',login.headers.get('Set-Cookie')),m.env)
 assert.equal(s.status,401)
})
test('cross-origin POST and IP throttling fail closed before D1',async()=>{
 const m=mock(),r=request('/api/lynx-auth/start',{employeeId:who},null,'POST',{'Origin':'https://attacker.example'})
 assert.equal((await handleLynxOtp(r,m.env)).status,403)
 m.env.LYNX_OTP_RATE_LIMITER={limit:async()=>({success:false})}
 assert.equal((await handleLynxOtp(request('/api/lynx-auth/start',{employeeId:who}),m.env)).status,429)
 assert.equal(m.challenges.size,0)
})

test('server-authorized administrator grant is separate from reporting role, revocable, and mandatory for roster',async()=>{
 const m=mock()
 const noCookie=await handleLynxOtp(get('/api/lynx-auth/admin/roster'),m.env,{now:clock})
 assert.equal(noCookie.status,401)
 const {data,delivered}=await start(m)
 const logged=await verify(m,data.challengeId,delivered[0].code)
 assert.equal(logged.status,200)
 assert.equal((await logged.json()).user.admin,false)
 const cookie=logged.headers.get('Set-Cookie')
 const denied=await handleLynxOtp(get('/api/lynx-auth/admin/roster',cookie),m.env,{now:clock+1000})
 assert.equal(denied.status,403)
 m.grants.add(who)
 const session=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now:clock+2000})
 assert.equal(session.status,200)
 const user=(await session.json()).user
 assert.equal(user.role,'sdr')
 assert.equal(user.admin,true)
 const roster=await handleLynxOtp(get('/api/lynx-auth/admin/roster',cookie),m.env,{now:clock+3000})
 assert.equal(roster.status,200)
 const payload=await roster.json()
 assert.equal(payload.permission,'lynx.admin')
 assert.equal(payload.readOnly,true)
 assert.deepEqual(payload.roles,{sdr:1,atl:0,tl:0})
 assert.equal(payload.people.length,1)
 assert(!JSON.stringify(payload).includes(slack))
 m.grants.delete(who)
 const revoked=await handleLynxOtp(get('/api/lynx-auth/admin/roster',cookie),m.env,{now:clock+4000})
 assert.equal(revoked.status,403)
})

test('Admin Control APIs reject anonymous visitors, ordinary SDRs, and POST access',async()=>{
 const m=mock()
 const a=await handleLynxOtp(get('/api/lynx-auth/admin/control/snapshot'),m.env,{now:clock})
 assert.equal(a.status,401)
 const b=await handleLynxOtp(get('/api/lynx-auth/admin/control/audit'),m.env,{now:clock})
 assert.equal(b.status,401)
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 const blocked1=await handleLynxOtp(get('/api/lynx-auth/admin/control/snapshot',cookie),m.env,{now:clock+1000})
 const blocked2=await handleLynxOtp(get('/api/lynx-auth/admin/control/audit',cookie),m.env,{now:clock+1000})
 assert.equal(blocked1.status,403)
 assert.equal(blocked2.status,403)
 const wrongMethod=await handleLynxOtp(request('/api/lynx-auth/admin/control/snapshot',{},cookie),m.env,{now:clock+2000})
 assert.equal(wrongMethod.status,405)
})

test('QBO read endpoints fail closed without OTP and the separate read grant',async()=>{
 const m=mock()
 const route='/api/lynx-auth/admin/qbo/search?query=Bremer'
 assert.equal((await handleLynxOtp(get(route),m.env,{now:clock})).status,401)
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 assert.equal((await handleLynxOtp(get(route,cookie),m.env,{now:clock+1000})).status,403)
 m.grants.add(who)
 // This fixture intentionally omits the canonical QBO schema; authorization succeeds,
 // but the schema guard must still fail closed rather than exposing records.
 assert.equal((await handleLynxOtp(get(route,cookie),m.env,{now:clock+2000})).status,503)
 const detail=await handleLynxOtp(get('/api/lynx-auth/admin/qbo/record?id=A123',cookie),m.env,{now:clock+3000})
 assert.equal(detail.status,503)
 const preview=await handleLynxOtp(request('/api/lynx-auth/admin/qbo/preview',{
  id:'A123',expectedUpdatedAt:'2026-11-13T10:00:00Z',patch:{prospect_name:'Changed'}
 },cookie),m.env,{now:clock+4000})
 assert.equal(preview.status,503)
})
test('QBO preview requests deny cross-origin even with a logged-in admin cookie',async()=>{
 const m=mock()
 const post=request('/api/lynx-auth/admin/qbo/preview',{
  id:'A123',expectedUpdatedAt:'2026-11-13T10:00:00Z',patch:{prospect_name:'Changed'}
 },null,'POST',{Origin:'https://attacker.test'})
 assert.equal((await handleLynxOtp(post,m.env,{now:clock})).status,403)
 assert.equal(m.sessions.size,0)
})


test('QBO archive preview is a same-origin POST and issues a signed non-mutating preview',async()=>{
 const m=mock(),path='/api/lynx-auth/admin/qbo/archive-preview'
 const version='2026-11-13T10:00:00.000Z'
 const input={id:'261204001',expectedUpdatedAt:version,reason:'Duplicate record confirmed'}
 assert.equal((await handleLynxOtp(request(path,input,null),m.env,{now:clock})).status,401)
 assert.equal((await handleLynxOtp(get(path),m.env,{now:clock})).status,405)
 assert.equal((await handleLynxOtp(request(path,input,null,'POST',{Origin:'https://attacker.test'}),m.env,{now:clock})).status,403)
 m.identities.get(who).slack_member_id=SUPER_ADMIN_OWNER_SLACK_ID
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 assert.equal((await handleLynxOtp(request(path,input,cookie),m.env,{now:clock+1000})).status,403)
 m.grants.add(who);m.fullGrants.add(who)
 const originalPrepare=m.db.prepare
 const record={...Object.fromEntries(QBO_ADMIN_COLUMNS.map(name=>[name,null])),id:261204001,
  updated_at:version,record_type:'NonMeeting',qbo:'RFQ',account:'Test account',refresh_run_id:'CHUCK_SLACK'}
 let reads=0
 m.db.prepare=sql=>{
  if(sql.startsWith('PRAGMA table_info'))return {all:async()=>({results:QBO_ADMIN_COLUMNS.map(name=>({name}))})}
  if(sql.startsWith('SELECT CASE WHEN workflow_submission_id'))return {bind:id=>({first:async()=>{assert.equal(id,input.id);return {n:1}}})}
  if(sql.startsWith('SELECT ')&&sql.includes('FROM qbo_records WHERE id='))return {bind:id=>({first:async()=>{assert.equal(id,input.id);reads++;return record}})}
  if(/\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql)&&/qbo_/i.test(sql))throw Error('Unexpected QBO write')
  return originalPrepare(sql)
 }
 const preview=await handleLynxOtp(request(path,input,cookie),m.env,{now:clock+2000})
 assert.equal(preview.status,200)
 const result=await preview.json()
 assert.equal(result.action,'archive')
 assert.equal(result.applied,false)
 assert.equal(result.linkedSubmissionEvidence,1)
 assert.equal(result.expiresInSeconds,180)
 assert.ok(typeof result.ticket==='string'&&result.ticket.includes('.'))
 assert.equal(reads,1)
 const stale=await handleLynxOtp(request(path,{...input,expectedUpdatedAt:'old'},cookie),m.env,{now:clock+3000})
 assert.equal(stale.status,409)
})

test('QBO edit/archive/restore APIs are invisible unless the production write flag is enabled',async()=>{
 const m=mock(),{data,delivered}=await start(m)
 const verified=await verify(m,data.challengeId,delivered[0].code)
 const cookie=verified.headers.get('Set-Cookie')
 m.grants.add(who)
 const paths=['/api/lynx-auth/admin/qbo/edit','/api/lynx-auth/admin/qbo/archive',
  '/api/lynx-auth/admin/qbo/restore']
 for(const path of paths){
  const res=await handleLynxOtp(request(path,{id:'A123'},cookie),m.env,{now:clock+1000})
  assert.equal(res.status,404,'Disabled QBO write path should not be reachable: '+path)
 }
 assert.equal((await handleLynxOtp(get('/api/lynx-auth/admin/qbo/archived',cookie),
  m.env,{now:clock+1000})).status,404)
 m.env.LYNX_QBO_ADMIN_WRITES_ENABLED='true'
 // QBO writes require the OWNER'S verified full grant and an independent
 // QBO action grant; malformed source-migration requests still fail closed.
 for(const path of paths){
  assert.equal((await handleLynxOtp(request(path,{id:'A123'},cookie),
   m.env,{now:clock+2000})).status,403)
 }
})

test('business admin preview and commit require verified Admin, signed OTP session and independent write flags',async()=>{
 const m=mock(),calls=[]
 m.identities.get(who).slack_member_id=SUPER_ADMIN_OWNER_SLACK_ID
 m.env.LYNX_ADMIN_FULL_WRITES_ENABLED='true'
 m.env.LYNX_ADMIN_BRIDGE_TOKEN='private-bridge-secret-'.repeat(3)
 m.env.CHUCK_OTP_DELIVERY={fetch:async request=>{
  const path=new URL(request.url).pathname
  const body=await request.json()
  calls.push({path,body})
  if(path.endsWith('/status'))return Response.json({ok:true,ready:true,writesEnabled:true})
  if(path.endsWith('/preview'))return Response.json({ok:true,before:{role:'TL'},after:{role:'ATL'},
   differences:{role:{before:'TL',after:'ATL'}},destructive:false,applied:false})
  if(path.endsWith('/apply'))return Response.json({ok:true,applied:true,kind:'person.update',
   key:body.input.key,fields:Object.keys(body.input.patch)})
  return Response.json({ok:false},{status:404})
 }}
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 const base={kind:'person.update',key:'U012345678C',patch:{
  role:'ATL',manager_member_id:'U012345678B'},
  expectedUpdatedAt:'2026-11-13T14:00:00Z',reason:'Verified manager promotion and role update'}
 let response=await handleLynxOtp(get('/api/lynx-auth/admin/full/capabilities',cookie),m.env,{now:clock+1000})
 assert.equal(response.status,403)
 m.grants.add(who)
 response=await handleLynxOtp(get('/api/lynx-auth/admin/full/capabilities',cookie),m.env,{now:clock+2000})
 assert.equal(response.status,200)
 const adminCaps=await response.json()
 assert.equal(adminCaps.canManageGrants,false)
 assert.equal(adminCaps.canApply,false)
 m.fullGrants.add(who)
 response=await handleLynxOtp(get('/api/lynx-auth/admin/full/capabilities',cookie),m.env,{now:clock+3000})
 assert.equal(response.status,200)
 assert.equal((await response.json()).canApply,true)
 const preview=await handleLynxOtp(request('/api/lynx-auth/admin/full/preview',base,cookie),m.env,{now:clock+4000})
 assert.equal(preview.status,200)
 const signed=await preview.json()
 assert.match(signed.ticket,/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
 assert.equal(calls.at(-1).body.actorMemberId,SUPER_ADMIN_OWNER_SLACK_ID)
 assert(!JSON.stringify(calls.at(-1)).includes('requestId'))
 const tampered=await handleLynxOtp(request('/api/lynx-auth/admin/full/apply',{
  ticket:signed.ticket+'x',confirmation:'APPLY'
 },cookie),m.env,{now:clock+5000})
 assert.equal(tampered.status,403)
 assert.equal(calls.filter(x=>x.path.endsWith('/apply')).length,0)
 const valid=await handleLynxOtp(request('/api/lynx-auth/admin/full/apply',{
  ticket:signed.ticket,confirmation:'APPLY'
 },cookie),m.env,{now:clock+6000})
 assert.equal(valid.status,200)
 assert.equal((await valid.json()).applied,true)
 assert.match(calls.at(-1).body.requestId,/^[0-9a-f]{32}$/)
 m.fullGrants.delete(who)
 const downgraded=await handleLynxOtp(get('/api/lynx-auth/admin/full/capabilities',cookie),m.env,{now:clock+7000})
 assert.equal(downgraded.status,200)
 assert.equal((await downgraded.json()).canManageGrants,false)
})

test('non-owner Admin may edit business records but cannot manage privilege grants',async()=>{
 const m=mock()
 m.grants.add(who)
 m.fullGrants.add(who)
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 const status=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now:clock+1000})
 assert.equal(status.status,200)
 const user=(await status.json()).user
 assert.equal(user.admin,true)
 assert.equal(user.superAdmin,false)
 assert.equal(user.appRole,'ADMIN')
 const elevated=await handleLynxOtp(
  get('/api/lynx-auth/admin/full/capabilities',cookie),m.env,{now:clock+2000})
 assert.equal(elevated.status,200)
 assert.equal((await elevated.json()).canManageGrants,false)
 // Configure the bridge so the request reaches the explicit no-privilege-grants guard.
 m.env.LYNX_ADMIN_BRIDGE_TOKEN='private-bridge-secret-'.repeat(3)
 m.env.CHUCK_OTP_DELIVERY={fetch:async()=>Response.json({ok:true,ready:true,writesEnabled:false})}
 const access={kind:'person.access',key:APPROVED_SECOND,
  patch:{access_role:'ADMIN'},expectedUpdatedAt:null,
  reason:'Request to assign administrator privileges'}
 const attempt=await handleLynxOtp(request('/api/lynx-auth/admin/full/preview',access,cookie),m.env,{now:clock+3000})
 assert.equal(attempt.status,403)
})

test('approved second LYNX identity requires an independent full grant and loses access on revocation',async()=>{
 const m=mock()
 m.identities.get(who).slack_member_id=APPROVED_SECOND
 m.grants.add(who)
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 const read=async offset=>{
  const status=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now:clock+offset})
  assert.equal(status.status,200)
  return (await status.json()).user
 }
 assert.equal((await read(1000)).appRole,'ADMIN')
 m.fullGrants.add(who)
 const identity=await read(2000)
 assert.equal(identity.superAdmin,true)
 assert.equal(identity.appRole,'SUPER_ADMIN')
 m.env.LYNX_ADMIN_FULL_WRITES_ENABLED='true'
 m.env.LYNX_ADMIN_BRIDGE_TOKEN='private-bridge-second-test-'.repeat(3)
 m.env.CHUCK_OTP_DELIVERY={fetch:async()=>Response.json({ok:true,ready:true,writesEnabled:true,roleEditingReady:true})}
 const caps=await handleLynxOtp(get('/api/lynx-auth/admin/full/capabilities',cookie),m.env,{now:clock+3000})
 assert.equal(caps.status,200)
 assert.equal((await caps.json()).canApply,true)
 m.fullGrants.delete(who)
 assert.equal((await read(4000)).superAdmin,false)
})

test('Championship context is OTP-bound, scoped to current employee, and OFF by default',async()=>{
 const m=mock(),calls=[];
 const target='/api/lynx-auth/championship/context';
 assert.equal((await handleLynxOtp(get(target),m.env,{now:clock+1000})).status,404);
 m.env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED='true';
 m.env.CHUCK_INSIGHTS_INTERNAL_TOKEN='I'.repeat(48);
 m.env.CHUCK_DATA_ENGINE={fetch:async r=>{
  calls.push({path:new URL(r.url).pathname,
   method:r.method,token:r.headers.get('x-chuck-insights-token'),
   body:await r.json()});
  return Response.json({ok:true,readOnly:true,memberId:slack,
   role:'SDR',team:'SDR',adminRole:'NONE'});
 }};
 const unauthenticated=await handleLynxOtp(get(target),m.env,{now:clock+1000});
 assert.equal(unauthenticated.status,401);
 assert.equal(calls.length,0);
 const {data,delivered}=await start(m);
 const login=await verify(m,data.challengeId,delivered[0].code);
 const cookie=login.headers.get('Set-Cookie');
 const response=await handleLynxOtp(get(target+'?role=SUPER_ADMIN&memberId=OTHER',cookie),m.env,{now:clock+1000});
 assert.equal(response.status,200);
 const result=await response.json();
 assert.deepEqual(result,{ok:true,readOnly:true,memberId:slack,
  operationalRole:'SDR',administrativeRole:'NONE',team:'SDR'});
 assert.equal(calls.length,1);
 assert.equal(calls[0].path,'/v1/private/championship/identity');
 assert.equal(calls[0].method,'POST');
 assert.equal(calls[0].token,'I'.repeat(48));
 assert.deepEqual(calls[0].body,{publicId:who,slackMemberId:slack});
 m.identities.get(who).active=0;
 assert.equal((await handleLynxOtp(get(target,cookie),m.env,{now:clock+2000})).status,401);
 assert.equal(calls.length,1);
});
test('Championship context rejects upstream impersonation and missing internal secret',async()=>{
 const m=mock();
 m.env.LYNX_CHAMPIONSHIP_IDENTITY_ENABLED='true';
 const {data,delivered}=await start(m);
 const login=await verify(m,data.challengeId,delivered[0].code);
 const cookie=login.headers.get('Set-Cookie');
 const target='/api/lynx-auth/championship/context';
 const missing=await handleLynxOtp(get(target,cookie),m.env,{now:clock+1000});
 assert.equal(missing.status,503);
 m.env.CHUCK_INSIGHTS_INTERNAL_TOKEN='I'.repeat(48);
 m.env.CHUCK_DATA_ENGINE={fetch:async()=>Response.json({ok:true,readOnly:true,
  memberId:'U0IMPERSONATE',role:'TL',team:'SDR',adminRole:'SUPER_ADMIN'})};
 const forged=await handleLynxOtp(get(target,cookie),m.env,{now:clock+2000});
 assert.equal(forged.status,503);
 assert.equal((await forged.json()).ok,false);
});


test('verified COE organizational role can complete Slack OTP without SDR or management viewer privilege',async()=>{
 const m=mock()
 m.identities.get(who).role='management' // legacy OTP storage marker only
 m.canonicalRoles.set(slack,'COE')
 const {data,delivered}=await start(m)
 assert.equal(delivered.length,1)
 assert.equal(delivered[0].user,slack)
 const login=await verify(m,data.challengeId,delivered[0].code)
 assert.equal(login.status,200)
 const logged=await login.json()
 assert.equal(logged.user.role,'coe')
 assert.equal(logged.user.readOnly,false)
 assert.equal(logged.user.admin,false)
 assert.equal(logged.user.superAdmin,false)
 const cookie=login.headers.get('Set-Cookie')
 const session=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now:clock+1500})
 assert.equal(session.status,200)
 assert.equal((await session.json()).user.role,'coe')
 const denied=await handleLynxOtp(get('/api/lynx-auth/championship/context',cookie),m.env,{now:clock+2000})
 assert.equal(denied.status,403)
 const blockedAdmin=await handleLynxOtp(get('/api/lynx-auth/admin/control/snapshot',cookie),m.env,{now:clock+2100})
 assert.equal(blockedAdmin.status,403)
})
test('unmapped external management persona with no explicit read grant never receives an OTP',async()=>{
 const m=mock()
 m.identities.get(who).role='management'
 const {res,delivered}=await start(m)
 assert.equal(res.status,200) // uniform response avoids identity enumeration
 assert.equal(delivered.length,0)
})

test('existing COE ATL with legacy SDR OTP marker gets canonical role, not SDR permission',async()=>{
 const m=mock();m.canonicalRoles.set(slack,'COE_ATL')
 const {data,delivered}=await start(m)
 assert.equal(delivered.length,1)
 const login=await verify(m,data.challengeId,delivered[0].code)
 assert.equal(login.status,200)
 const result=await login.json()
 assert.equal(result.user.role,'coe_atl')
 assert.equal(result.user.admin,false)
 const cookie=login.headers.get('Set-Cookie')
 const denied=await handleLynxOtp(get('/api/lynx-auth/championship/context',cookie),m.env,{now:clock+1000})
 assert.equal(denied.status,403)
})
test('deactivating an organizational employee blocks new OTPs and existing sessions',async()=>{
 const m=mock();m.canonicalRoles.set(slack,'COE')
 const {data,delivered}=await start(m)
 const logged=await verify(m,data.challengeId,delivered[0].code)
 const cookie=logged.headers.get('Set-Cookie')
 m.inactiveOrg.add(slack)
 const session=await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now:clock+3000})
 assert.equal(session.status,401)
 const attempt=await start(m,clock+100000)
 assert.equal(attempt.res.status,200)
 assert.equal(attempt.delivered.length,0)
 assert(m.sql.some(x=>x.includes('(p.member_id IS NULL OR p.active=1)')))
})


test('QBO admin options require an authenticated administrator and do not mutate data',async()=>{
 const m=mock(),{data,delivered}=await start(m)
 const verified=await verify(m,data.challengeId,delivered[0].code)
 const cookie=verified.headers.get('Set-Cookie')
 const path='/api/lynx-auth/admin/qbo/options'
 assert.equal((await handleLynxOtp(get(path),m.env,{now:clock})).status,401)
 assert.equal((await handleLynxOtp(get(path,cookie),m.env,{now:clock+1000})).status,403)
 m.grants.add(who)
 // In the absence of a verified canonical QBO schema, no client/employee
 // choices may be disclosed, even to someone with the base admin grant.
 assert.equal((await handleLynxOtp(get(path,cookie),m.env,{now:clock+2000})).status,503)
})
test('read-only Admin alone never has QBO write capability, even when write flag is on',async()=>{
 const m=mock(),{data,delivered}=await start(m)
 const verified=await verify(m,data.challengeId,delivered[0].code)
 const cookie=verified.headers.get('Set-Cookie')
 m.grants.add(who)
 m.env.LYNX_QBO_ADMIN_WRITES_ENABLED='true'
 const originalPrepare=m.db.prepare
 const complete=new Set([
  'qbo_admin_field_overrides','qbo_admin_archives','qbo_admin_action_audit',
  'trg_qbo_admin_prevent_archived_reimport',
  ...Array.from({length:6},(_,i)=>String(i+1).padStart(2,'0'))
    .flatMap(n=>['insert','update'].map(ev=>'trg_qbo_admin_override_'+ev+'_grp_'+n))
 ])
 m.db.prepare=(sql)=>{
  if(sql.startsWith('PRAGMA table_info'))return {all:async()=>({
   results:QBO_ADMIN_COLUMNS.map(name=>({name}))
  })}
  if(sql.includes('FROM sqlite_master'))return {all:async()=>({
   results:[...complete].map(name=>({name}))
  })}
  if(sql.includes('FROM lynx_qbo_record_grants'))return {bind:()=>({
   first:async()=>({permitted:1})
  })}
  return originalPrepare(sql)
 }
 const path='/api/lynx-auth/admin/qbo/capabilities'
 const res=await handleLynxOtp(get(path,cookie),m.env,{now:clock+2000})
 assert.equal(res.status,200)
 const caps=await res.json()
 assert.equal(caps.enabled,true)
 assert.equal(caps.sourceGuardsReady,true)
 assert.equal(caps.canEdit,false)
 assert.equal(caps.canArchive,false)
 m.identities.get(who).slack_member_id=SUPER_ADMIN_OWNER_SLACK_ID
 m.fullGrants.add(who)
 const owner=await handleLynxOtp(get(path,cookie),m.env,{now:clock+3000})
 assert.equal(owner.status,200)
 const ownerCaps=await owner.json()
 assert.equal(ownerCaps.canEdit,true)
 assert.equal(ownerCaps.canArchive,true)
 const expired=await handleLynxOtp(get(path,cookie),m.env,{now:clock+11*60*1000})
 assert.equal(expired.status,200)
 const expiredCaps=await expired.json()
 assert.equal(expiredCaps.requiresFreshOtp,true)
 assert.equal(expiredCaps.canArchive,false)
 // An independent QBO grant cannot broaden the reserved owner-only policy.
 m.identities.get(who).slack_member_id=APPROVED_SECOND
 const second=await handleLynxOtp(get(path,cookie),m.env,{now:clock+4000})
 assert.equal(second.status,200)
 const secondCaps=await second.json()
 assert.equal(secondCaps.canEdit,false)
 assert.equal(secondCaps.canArchive,false)
})


test('authorized owner onboarding preview sends a separate enrollment confirmation and apply requires it',async()=>{
 const m=mock(),calls=[]
 m.identities.get(who).slack_member_id=SUPER_ADMIN_OWNER_SLACK_ID
 m.grants.add(who);m.fullGrants.add(who)
 m.env.LYNX_ADMIN_FULL_WRITES_ENABLED='true'
 m.env.LYNX_ADMIN_BRIDGE_TOKEN='synthetic-enrollment-test-'.repeat(3)
 m.env.CHUCK_OTP_DELIVERY={fetch:async req=>{
  const path=new URL(req.url).pathname,body=await req.json()
  calls.push({path,body})
  if(path.endsWith('/status'))return Response.json({ok:true,ready:true,writesEnabled:true})
  if(path.endsWith('/preview'))return Response.json({ok:true,after:{role:'SDR'},applied:false})
  if(path.endsWith('/enrollment-start'))return Response.json({ok:true,enrollmentCodeSent:true})
  if(path.endsWith('/apply'))return Response.json({ok:true,applied:true,employeeEnrollmentConfirmed:true})
  return Response.json({ok:false},{status:404})
 }}
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 const change={kind:'person.create',key:'U012345678C',patch:{name:'Synthetic SDR',email:'synthetic@example.test',manager_member_id:'U012345678B',joining_date:'2026-11-25'},expectedUpdatedAt:null,reason:'Verified SDR onboarding'}
 const res=await handleLynxOtp(request('/api/lynx-auth/admin/full/preview',change,cookie),m.env,{now:clock+1000})
 assert.equal(res.status,200)
 const preview=await res.json()
 assert.equal(preview.enrollmentCodeSent,true)
 const issued=calls.find(x=>x.path.endsWith('/enrollment-start'))
 assert.ok(issued);assert.equal(issued.body.input.key,change.key)
 const payload={ticket:preview.ticket,confirmation:'APPLY'}
 for(const body of [payload,{...payload,enrollmentCode:'12345678'}]){
  const rejected=await handleLynxOtp(request('/api/lynx-auth/admin/full/apply',body,cookie),m.env,{now:clock+2000})
  assert.equal(rejected.status,400)
 }
 assert.equal(calls.filter(x=>x.path.endsWith('/apply')).length,0)
 const confirmed=await handleLynxOtp(request('/api/lynx-auth/admin/full/apply',{...payload,enrollmentCode:'ENR-ABCDEFGH'},cookie),m.env,{now:clock+3000})
 assert.equal(confirmed.status,200)
 assert.equal(calls.at(-1).body.requestId,issued.body.requestId)
 assert.equal(calls.at(-1).body.input.key,change.key)
 assert.equal((await confirmed.json()).employeeEnrollmentConfirmed,true)
})


test('repair is a distinct owner-only signed operation requiring a repair confirmation, not a sign-in or enrollment OTP',async()=>{
 const m=mock(),calls=[]
 m.identities.get(who).slack_member_id=SUPER_ADMIN_OWNER_SLACK_ID
 m.grants.add(who);m.fullGrants.add(who)
 m.env.LYNX_ADMIN_FULL_WRITES_ENABLED='true'
 m.env.LYNX_ADMIN_BRIDGE_TOKEN='synthetic-repair-test-'.repeat(3)
 m.env.CHUCK_OTP_DELIVERY={fetch:async req=>{
  const path=new URL(req.url).pathname,body=await req.json()
  calls.push({path,body})
  if(path.endsWith('/status'))return Response.json({ok:true,ready:true,writesEnabled:true})
  if(path.endsWith('/preview'))return Response.json({ok:true,after:{loginStatus:'ACTIVE'},applied:false})
  if(path.endsWith('/enrollment-start'))return Response.json({ok:true,repairCodeSent:true})
  if(path.endsWith('/apply'))return Response.json({ok:true,applied:true,loginRepaired:true})
  return Response.json({ok:false},{status:404})
 }}
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 const input={kind:'person.login.repair',key:'U012345678C',patch:{},expectedUpdatedAt:'2026-11-25T10:00:00Z',reason:'Repair missing login with employee confirmation'}
 m.fullGrants.delete(who)
 const denied=await handleLynxOtp(request('/api/lynx-auth/admin/full/preview',input,cookie),m.env,{now:clock+1000})
 assert.equal(denied.status,403)
 assert.equal(calls.filter(x=>x.path.endsWith('/enrollment-start')).length,0)
 m.fullGrants.add(who)
 const response=await handleLynxOtp(request('/api/lynx-auth/admin/full/preview',input,cookie),m.env,{now:clock+2000})
 assert.equal(response.status,200)
 const preview=await response.json()
 assert.equal(preview.repairCodeSent,true);assert.equal(preview.enrollmentCodeSent,false)
 const issued=calls.find(x=>x.path.endsWith('/enrollment-start'))
 assert.equal(issued.body.input.kind,'person.login.repair')
 const payload={ticket:preview.ticket,confirmation:'APPLY'}
 for(const body of [payload,{...payload,enrollmentCode:'12345678'},{...payload,enrollmentCode:'ENR-ABCDEFGH'}]){
  assert.equal((await handleLynxOtp(request('/api/lynx-auth/admin/full/apply',body,cookie),m.env,{now:clock+3000})).status,400)
 }
 assert.equal(calls.filter(x=>x.path.endsWith('/apply')).length,0)
 const confirmed=await handleLynxOtp(request('/api/lynx-auth/admin/full/apply',{...payload,enrollmentCode:'RPR-ABCDEFGH'},cookie),m.env,{now:clock+4000})
 assert.equal(confirmed.status,200)
 assert.equal(calls.at(-1).body.requestId,issued.body.requestId)
 assert.equal(calls.at(-1).body.input.kind,'person.login.repair')
 assert.equal((await confirmed.json()).loginRepaired,true)
})

test('private Insights uses verified LYNX session only, rejects password cookies and browser-supplied scopes',async()=>{
 const m=mock(),calls=[]
 m.env.CHUCK_INSIGHTS_ENABLED='true'
 m.env.CHUCK_INSIGHTS_INTERNAL_TOKEN='synthetic-insights-token-'.repeat(3)
 m.env.CHUCK_DATA_ENGINE={fetch:async req=>{
  const body=await req.json();calls.push(body)
  assert.equal(req.headers.get('x-chuck-insights-token'),m.env.CHUCK_INSIGHTS_INTERNAL_TOKEN)
  assert.match(body.sessionHash,/^[a-f0-9]{64}$/)
  assert.ok(m.sessions.has(body.sessionHash));assert.ok(!('scope' in body))
  if(body.mode==='access')return Response.json({ok:true,role:'atl',ownAtl:'Test ATL',ownAtls:['Test ATL']})
  if(body.mode==='record')return Response.json({ok:false},{status:404})
  return Response.json({ok:true,schema:'CHUCK_QBO_INSIGHTS/v1',records:[],people:[],crossClusters:[]})
 }}
 const call=(path,body,cookie,method='POST')=>handleIdentityInsightsGateway(request('/api/chuck-insights/'+path,body,cookie,method),m.env,{now:clock+2000})
 assert.equal((await call('login',{password:'synthetic-old-password'})).status,410)
 assert.equal((await call('session',null,'__Host-chuck-insights=synthetic-legacy-cookie','GET')).status,401)
 assert.equal(calls.length,0)
 const {data,delivered}=await start(m)
 const login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie')
 const access=await call('session',null,cookie,'GET')
 assert.equal(access.status,200);assert.equal((await access.json()).ownAtl,'Test ATL')
 const period={start:'2026-11-01',end:'2026-11-10',asOf:'2026-11-10'}
 assert.equal((await call('snapshot',{...period,scope:{role:'admin'}},cookie)).status,400)
 assert.equal((await call('snapshot',period,cookie)).status,200)
 assert.equal((await call('record',{id:'outside'},cookie)).status,404)
 m.env.CHUCK_DATA_ENGINE={fetch:async()=>Response.json({ok:false},{status:403})}
 assert.equal((await call('session',null,cookie,'GET')).status,403)
 assert.equal((await call('snapshot',period,cookie)).status,403)
 for(const s of m.sessions.values())s.revoked_ms=clock+1000
 assert.equal((await call('session',null,cookie,'GET')).status,401)
})
test('Insights access grant preview and apply remain Super Admin only',async()=>{
 const m=mock(),calls=[]
 m.identities.get(who).slack_member_id=SUPER_ADMIN_OWNER_SLACK_ID
 m.grants.add(who);m.fullGrants.add(who)
 m.env.LYNX_ADMIN_FULL_WRITES_ENABLED='true';m.env.LYNX_ADMIN_BRIDGE_TOKEN='synthetic-owner-insights-'.repeat(3)
 m.env.CHUCK_OTP_DELIVERY={fetch:async req=>{
  const body=await req.json(),path=new URL(req.url).pathname;calls.push({body,path})
  if(path.endsWith('/status'))return Response.json({ok:true,ready:true,writesEnabled:true})
  if(path.endsWith('/preview'))return Response.json({ok:true,applied:false,before:{scope:'DEFAULT'},after:{scope:'CLUSTER'}})
  if(path.endsWith('/apply'))return Response.json({ok:true,applied:true})
  return Response.json({ok:false},{status:404})
 }}
 const {data,delivered}=await start(m),login=await verify(m,data.challengeId,delivered[0].code),cookie=login.headers.get('Set-Cookie')
 const input={kind:'person.insights.access',key:'U012345678C',patch:{scope:'CLUSTER',atl_member_id:'U012345678D'},expectedUpdatedAt:null,reason:'Owner approved employee cluster visibility'}
 m.fullGrants.delete(who)
 assert.equal((await handleLynxOtp(request('/api/lynx-auth/admin/full/preview',input,cookie),m.env,{now:clock+1000})).status,403)
 m.fullGrants.add(who)
 const preview=await handleLynxOtp(request('/api/lynx-auth/admin/full/preview',input,cookie),m.env,{now:clock+2000})
 assert.equal(preview.status,200)
 const body=await preview.json()
 assert.equal(calls.filter(x=>x.path.endsWith('enrollment-start')).length,0)
 const applied=await handleLynxOtp(request('/api/lynx-auth/admin/full/apply',{ticket:body.ticket,confirmation:'APPLY'},cookie),m.env,{now:clock+3000})
 assert.equal(applied.status,200)
 assert.equal(calls.at(-1).body.input.kind,input.kind)
 assert.equal(calls.at(-1).body.input.patch.atl_member_id,input.patch.atl_member_id)
})


test('verified ATL may reschedule only; TL and SDR cannot use management reschedule',async()=>{
 for(const role of ['atl','tl','pm','apm','sdr']){
  const m=mock();m.identities.get(who).role=role;m.canonicalRoles.set(slack,role.toUpperCase());
  m.env.LYNX_PM_WORKSPACE_ENABLED='true';m.env.LYNX_PM_WORKSPACE_WRITES_ENABLED='true';
  const {data,delivered}=await start(m);const login=await verify(m,data.challengeId,delivered[0].code);assert.equal(login.status,200,role);
  const cookie=login.headers.get('Set-Cookie'),access=await handleLynxOtp(get('/api/lynx-auth/pm/access',cookie),m.env,{now:clock+1000});
  const ops=['pm','apm'].includes(role),allowed=ops||role==='atl';
  if(role==='sdr'){assert.equal(access.status,403)}else{assert.equal(access.status,200,role);const body=await access.json();assert.equal(body.canReschedule,allowed);assert.equal(body.canOutcome,ops);assert.equal(body.canAssignPm,role==='pm')}
  const submit=path=>handleLynxOtp(request('/api/lynx-auth/pm/'+path,{},cookie),m.env,{now:clock+2000});
  assert.equal((await submit('reschedule')).status,allowed?400:403,role);
  assert.equal((await submit('outcome')).status,ops?400:403,role);
  assert.equal((await submit('cancel')).status,ops?400:403,role);
  m.env.LYNX_PM_WORKSPACE_WRITES_ENABLED='false';assert.equal((await submit('reschedule')).status,403,role);
  assert.equal(m.sql.filter(q=>q.includes('qbo_records')||q.includes('qbo_activity')).length,0);
 }
});

test('campaign auth resolves one live session and keeps admin grant independent of the operational role',async()=>{
 const m=mock();
 m.identities.get(who).slack_member_id=SUPER_ADMIN_OWNER_SLACK_ID;
 m.canonicalRoles.set(SUPER_ADMIN_OWNER_SLACK_ID,'PM');
 m.grants.add(who);m.fullGrants.add(who);
 const {data,delivered}=await start(m);
 const login=await verify(m,data.challengeId,delivered[0].code);
 assert.equal(login.status,200);
 const cookie=login.headers.get('Set-Cookie'),req=get('/api/ops-campaigns',cookie);
 m.sql.length=0;
 const context=await currentLynxCampaignSession(req,m.env,clock+1000);
 assert.equal(context.role,'pm');assert.equal(context.adminGrant,true);
 assert.equal(m.sql.filter(s=>s.startsWith('SELECT s.*,i.slack_member_id')).length,1);
 m.fullGrants.delete(who);
 assert.equal((await currentLynxCampaignSession(req,m.env,clock+1000)).adminGrant,false);
 [...m.sessions.values()][0].revoked_ms=clock+1000;
 assert.equal(await currentLynxCampaignSession(req,m.env,clock+2000),null);
});

test('same-page step-up rotates the current session only after a fresh OTP and retains the original absolute expiry',async()=>{
 const m=mock(),{data,delivered}=await start(m),logged=await verify(m,data.challengeId,delivered[0].code)
 assert.equal(logged.status,200)
 const cookie=logged.headers.get('Set-Cookie'),old=[...m.sessions.values()][0],oldHash=old.token_hash
 const now=clock+11*60*1000,received=[]
 const begin=await handleLynxOtp(request('/api/lynx-auth/start',{employeeId:who,reauthenticate:true},cookie),m.env,{now,send:async(member,code)=>{received.push({member,code});return true}})
 assert.equal(begin.status,200);assert.equal(received.length,1);assert.equal(received[0].member,slack)
 const challengeId=(await begin.json()).challengeId
 assert.equal(m.sessions.get(oldHash).created_ms,clock,'Requesting a code cannot elevate freshness')
 const code=received[0].code
 const ordinary=await verify(m,challengeId,code,now+1000)
 assert.equal(ordinary.status,401,'A session-bound OTP is not a normal login OTP')
 const missing=await handleLynxOtp(request('/api/lynx-auth/verify',{challengeId,code,reauthenticate:true}),m.env,{now:now+1000})
 assert.equal(missing.status,401)
 const bad=await handleLynxOtp(request('/api/lynx-auth/verify',{challengeId,code:code==='11111111'?'22222222':'11111111',reauthenticate:true},cookie),m.env,{now:now+1000})
 assert.equal(bad.status,401);assert.equal(m.sessions.get(oldHash).created_ms,clock)
 const renewed=await handleLynxOtp(request('/api/lynx-auth/verify',{challengeId,code,reauthenticate:true},cookie),m.env,{now:now+2000})
 assert.equal(renewed.status,200)
 assert.equal(m.sessions.size,1,'Do not accumulate old privileged sessions')
 assert.equal(m.sessions.has(oldHash),false)
 const current=[...m.sessions.values()][0],cookies=renewed.headers.getSetCookie(),newCookie=cookies.map(c=>c.split(';')[0]).join('; ')
 assert.equal(cookies.length,2);assert.ok(cookies.some(c=>c.startsWith('__Host-lynx-otp-session=')))
 assert.notEqual(newCookie,cookie);assert.equal(current.created_ms,now+2000);assert.equal(current.absolute_expires_ms,old.absolute_expires_ms)
 assert.equal((await handleLynxOtp(get('/api/lynx-auth/session',cookie),m.env,{now:now+3000})).status,401)
 const currentSession=await handleLynxOtp(get('/api/lynx-auth/session',newCookie),m.env,{now:now+3000})
 assert.equal(currentSession.status,200);assert.equal((await currentSession.json()).user.id,who)
 assert.equal(currentSession.headers.has('Set-Cookie'),false,'Routine requests must not overwrite a renewed token')
 const stable=cookies.find(c=>c.startsWith('__Host-lynx-otp-session=')).split(';')[0]
 const staleLegacy=cookie.split(';')[0]
 assert.equal((await handleLynxOtp(get('/api/lynx-auth/session',stable+'; '+staleLegacy),m.env,{now:now+3000})).status,200,'A delayed legacy cookie cannot replace the renewed session')
 assert.equal((await handleLynxOtp(get('/api/lynx-auth/session','__Host-lynx-otp-session=invalid; '+newCookie.split('; ').find(c=>c.startsWith('__Host-lynx-otp='))),m.env,{now:now+3000})).status,401,'Invalid stable cookie must not downgrade to legacy')
 assert.equal((await handleLynxOtp(request('/api/lynx-auth/verify',{challengeId,code,reauthenticate:true},newCookie),m.env,{now:now+4000})).status,401)
 const logout=await handleLynxOtp(request('/api/lynx-auth/logout',{},newCookie),m.env,{now:now+5000})
 assert.equal(logout.status,200);assert.equal(logout.headers.getSetCookie().filter(c=>c.includes('Max-Age=0')).length,2)
 assert.equal((await handleLynxOtp(get('/api/lynx-auth/session',newCookie),m.env,{now:now+6000})).status,401)
})
test('step-up rejects other identities, invalid origins, revoked, inactive and expired sessions',async()=>{
 const m=mock(),{data,delivered}=await start(m),login=await verify(m,data.challengeId,delivered[0].code),cookie=login.headers.get('Set-Cookie')
 const now=clock+11*60*1000
 const begin=(employeeId=who,c=cookie,extra={})=>handleLynxOtp(request('/api/lynx-auth/start',{employeeId,reauthenticate:true},c,'POST',extra),m.env,{now})
 assert.equal((await begin('e0000000000000B')).status,401)
 assert.equal((await begin(who,cookie,{Origin:'https://other.test'})).status,403)
 assert.equal((await begin(who,'')).status,401)
 let code=''
 const valid=await handleLynxOtp(request('/api/lynx-auth/start',{employeeId:who,reauthenticate:true},cookie),m.env,{now,send:async(_,otp)=>{code=otp;return true}})
 assert.equal(valid.status,200)
 const challengeId=(await valid.json()).challengeId
 const attempt=()=>handleLynxOtp(request('/api/lynx-auth/verify',{challengeId,code,reauthenticate:true},cookie),m.env,{now:now+1000})
 const row=[...m.sessions.values()][0]
 row.revoked_ms=now;assert.equal((await attempt()).status,401);row.revoked_ms=null
 m.inactiveOrg.add(slack);assert.equal((await attempt()).status,401);m.inactiveOrg.delete(slack)
 const expiry=row.idle_expires_ms;row.idle_expires_ms=now;assert.equal((await attempt()).status,401);row.idle_expires_ms=expiry
 assert.equal(row.created_ms,clock)
 assert.equal(m.sessions.size,1)
})
test('a normal sign-in challenge cannot be repurposed into a fresh privileged session',async()=>{
 const m=mock(),{data,delivered}=await start(m),login=await verify(m,data.challengeId,delivered[0].code)
 const cookie=login.headers.get('Set-Cookie'),now=clock+11*60*1000
 const normal=await start(m,now)
 assert.equal(normal.delivered.length,1)
 assert.equal((await handleLynxOtp(request('/api/lynx-auth/verify',{challengeId:normal.data.challengeId,code:normal.delivered[0].code,reauthenticate:true},cookie),m.env,{now:now+1000})).status,401)
 assert.equal([...m.sessions.values()][0].created_ms,clock)
})
