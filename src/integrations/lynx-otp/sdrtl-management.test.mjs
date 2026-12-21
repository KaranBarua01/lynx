import test from 'node:test'
import assert from 'node:assert/strict'
import {authorizeSdrtl} from './sdrtl-management.ts'
import {handleSdrtlQbo} from './sdrtl-qbo-delegated.ts'
import {QBO_ADMIN_COLUMNS} from '../admin-control/qbo-field-contract.ts'
import {issueFullAdminIntent,readFullAdminIntent} from './admin-full-intent.ts'

function authDb(user){
 let sql=''
 return {get sql(){return sql},prepare(s){
  sql=s
  return {bind(...binds){
   return {async first(){
    if(!s.includes('FROM lynx_otp_identities i JOIN user_registry u'))return null
    return binds[0]==='otp'&&binds[1]==='verified-member'?user:null
   }}
  }}
 }}
}
test('SDR TL privilege: any verified active SDR TL, bound to the verified identity, fails closed',async()=>{
 const person={user_id:1002,primary_role_code:'TL',operational_team:'SDR',operational_active:1}
 const db=authDb(person)
 const good=await authorizeSdrtl(db,'otp','verified-member',false)
 assert.deepEqual(good,{userId:1002,memberId:'verified-member',isOwner:false})
 assert.equal(await authorizeSdrtl(db,'forged','verified-member',false),null)
 assert.equal(await authorizeSdrtl(db,'otp','wrong-member',false),null)
 assert.deepEqual(await authorizeSdrtl(authDb({...person,user_id:1999}),'otp','verified-member',false),{userId:1999,memberId:'verified-member',isOwner:false},'another verified SDR TL leads their own department')
 assert.equal(await authorizeSdrtl(authDb({...person,operational_team:'COE'}),'otp','verified-member',false),null,'a TL outside the SDR team is refused')
 assert.equal(await authorizeSdrtl(authDb({...person,primary_role_code:'ATL'}),'otp','verified-member',false),null)
 assert.equal(await authorizeSdrtl(authDb({...person,operational_active:0}),'otp','verified-member',false),null)
 assert.equal(await authorizeSdrtl(authDb({...person,user_id:1999}),'otp','verified-member',true).then(x=>x?.isOwner),true)
})
test('separate SDR TL QBO release gate never implicitly enables edits or archives',async()=>{
 const db={prepare(sql){return {bind(){return this},async all(){
  if(sql.startsWith("PRAGMA table_info('qbo_records')"))
   return {results:QBO_ADMIN_COLUMNS.map(name=>({name}))}
  return {results:[]}
 }}}}
 const actor={publicId:'verified',sessionHash:'hash',slackMemberId:'U-TEST',createdMs:1_800_000_000_000}
 const url='https://lynx.test/api/lynx-auth/sdrtl/qbo/capabilities'
 const result=await handleSdrtlQbo(db,new Request(url),actor,'test-secret'.repeat(4),
  false,actor.createdMs+5_000)
 assert.equal(result.status,200)
 assert.equal(result.body.canEdit,false)
 assert.equal(result.body.canArchive,false)
 assert.equal(result.body.canRestore,false)
 assert.equal(result.body.enabled,false)
 const noWrite=await handleSdrtlQbo(db,new Request(
  'https://lynx.test/api/lynx-auth/sdrtl/qbo/archive',{method:'POST'}),actor,
  'test-secret'.repeat(4),false,actor.createdMs+5_000)
 assert.equal(noWrite.status,403)
})

test('signed Add SDR intent retains validated fields and rejects spoofed sessions',async()=>{
 const ctx={publicId:'verified-pranil',sessionHash:'active-session'}
 const input={
  kind:'person.create',key:'U0ABCDEFGHI',expectedUpdatedAt:null,
  patch:{name:'New SDR',email:'new.sdr@insidejobsales.com',
   joining_date:'2026-11-20',manager_member_id:'U0AVCMSH4G7'},
  reason:'SDR onboarding through verified organization directory'
 }
 const secret='a'.repeat(48),now=1800000000000
 const token=await issueFullAdminIntent(secret,ctx,input,now)
 const verified=await readFullAdminIntent(secret,ctx,token,now+1000)
 assert.deepEqual(verified?.input,input)
 assert.equal(await readFullAdminIntent(secret,{...ctx,sessionHash:'forged'},token,now+1000),null)
 assert.equal(await readFullAdminIntent(secret,ctx,token,now+180001),null)
})
