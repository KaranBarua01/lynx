import {DatabaseSync} from 'node:sqlite'
import worker from '../src/worker.ts'
import {SUPER_ADMIN_OWNER_SLACK_ID as OWNER,SUPER_ADMIN_SECOND_SLACK_ID as SECOND} from '../src/integrations/lynx-otp/superadmin-policy.ts'

const ORIGIN='https://lynx.test',API=ORIGIN+'/api/lynx-market-signals'
/** The real Worker over SQLite: a verified session for one person, and a stand-in for the external archive. */
export async function signedIn({slack=OWNER,role='PM',grant=slack===OWNER||slack===SECOND,settings={},source}){
 const db=new DatabaseSync(':memory:'),token='x'.repeat(43),hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex')
 db.exec(`CREATE TABLE lynx_otp_sessions(token_hash TEXT,public_id TEXT,revoked_ms INTEGER,idle_expires_ms INTEGER,absolute_expires_ms INTEGER,last_active_ms INTEGER);
 CREATE TABLE lynx_otp_identities(public_id TEXT,slack_member_id TEXT,display_name TEXT,role TEXT,active INTEGER,verified_at_utc TEXT,verified_by TEXT);
 CREATE TABLE lynx_admin_full_grants(public_id TEXT,revoked_at_utc TEXT);CREATE TABLE lynx_otp_access_grants(public_id TEXT,permission TEXT,revoked_at_utc TEXT);
 CREATE TABLE org_people(member_id TEXT,role TEXT,active INTEGER);CREATE VIEW v_canonical_org_people_current AS SELECT * FROM org_people;`)
 db.prepare("INSERT INTO lynx_otp_identities VALUES('me',?,'Person','sdr',1,'2026-01-01','test')").run(slack)
 db.prepare('INSERT INTO org_people VALUES(?,?,1)').run(slack,role)
 db.prepare("INSERT INTO lynx_otp_sessions VALUES(?,'me',NULL,?,?,0)").run(hash,Date.now()+6e5,Date.now()+12e5)
 if(grant)db.exec("INSERT INTO lynx_admin_full_grants VALUES('me',NULL);INSERT INTO lynx_otp_access_grants VALUES('me','lynx.admin',NULL)")
 const wrap=(sql,args=[])=>({bind:(...a)=>wrap(sql,a),first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({success:true,results:db.prepare(sql).all(...args)}),run:async()=>({meta:db.prepare(sql).run(...args)})})
 const limits=[],env={LYNX_SLACK_OTP_ENABLED:'true',LYNX_OTP_HASH_SECRET:'h'.repeat(32),LYNX_OTP_DISPATCH_TOKEN:'d'.repeat(32),CHUCK_OTP_DELIVERY:{fetch:async()=>new Response()},CHUCK_CANONICAL_OPS_READS_ENABLED:'true',
  LYNX_OTP_RATE_LIMITER:{limit:async()=>({success:true})},LYNX_ALLOCATION_RATE_LIMITER:{limit:async({key})=>{limits.push(key);return {success:true}}},injcoedb:{prepare:sql=>wrap(sql)},
  LYNX_MARKET_SIGNALS_ENABLED:'true',LYNX_MARKET_SIGNALS_AUDIENCE:'owner',MARKET_SIGNALS:source,...settings}
 const get=async(path='',{cookie='__Host-lynx-otp='+token,...init}={})=>{const r=await worker.fetch(new Request(path.startsWith('/api/')?ORIGIN+path:API+path,{...init,headers:{...(cookie?{Cookie:cookie}:{}),...init.headers}}),env,{});return {status:r.status,body:await r.json(),headers:r.headers}}
 return {get,env,db,source,limits}
}
