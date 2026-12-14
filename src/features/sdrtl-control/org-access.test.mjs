import test from 'node:test'
import assert from 'node:assert/strict'
import {organizationWriteMessage} from './org-access.ts'

test('fresh OTP expiry is explained without bypassing authorization',()=>{
 const caps={canApply:false,writeFlagEnabled:true,requiresFreshOtp:true,reason:'Sign in again with Slack OTP to apply changes'}
 assert.match(organizationWriteMessage(caps)||'',/10 minutes/)
 assert.match(organizationWriteMessage(caps)||'',/Verify session/)
 assert.doesNotMatch(organizationWriteMessage(caps)||'',/Log out/)
})
test('authorized users see no stale-auth warning',()=>{
 assert.equal(organizationWriteMessage({canApply:true,writeFlagEnabled:true,requiresFreshOtp:false,reason:'Allowed'}),null)
})
test('disabled release has a distinct explanation',()=>{
 const text=organizationWriteMessage({canApply:false,writeFlagEnabled:false,requiresFreshOtp:true,reason:'Department organizational writes are awaiting release approval'})
 assert.equal(text,'Department organizational writes are awaiting release approval')
})
test('unavailable options display an error without enabling writes',()=>{
 assert.match(organizationWriteMessage(null,'503 unavailable')||'',/could not be loaded/)
})
