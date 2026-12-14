import test from 'node:test'
import assert from 'node:assert/strict'
import {isPreviewPath,previewApiPath,previewOperation,previewCookieHeader,previewSetCookie,previewApiUrl,previewAssetPath} from '../src/integrations/og-preview/policy.ts'

test('preview path boundary, canonical assets and API mapping',()=>{
 assert.equal(isPreviewPath('/preview'),true)
 assert.equal(isPreviewPath('/preview/SDR'),true)
 assert.equal(isPreviewPath('/preview-other'),false)
 assert.equal(previewAssetPath('/preview/SDR'),'/preview/')
 assert.equal(previewAssetPath('/preview/assets/app.js'),'/preview/assets/app.js')
 assert.equal(previewAssetPath('/preview/sagi-hourly.html'),'/preview/sagi-hourly')
 assert.equal(previewAssetPath('/preview/sagi-hourly'),'/preview/sagi-hourly')
 assert.equal(previewAssetPath('/preview/index.html'),'/preview/')
 assert.equal(previewAssetPath('/preview/%2e%2e'),null)
 assert.equal(previewApiPath('/preview/api/lynx-auth/session'),'/api/lynx-auth/session')
 for(const path of ['/api/lynx-auth/session','/preview/api//admin','/preview/api/%61dmin','/preview/api/../admin'])assert.equal(previewApiPath(path),null)
 assert.equal(previewApiUrl('/api/sagi/aggregates?from=2026-11-01','https://lynx.test'),'https://lynx.test/preview/api/sagi/aggregates?from=2026-11-01')
 assert.equal(previewApiUrl('https://elsewhere.test/api/health','https://lynx.test'),null)
 assert.equal(previewApiUrl('/preview/api/health','https://lynx.test'),null)
})
test('exact read and authentication allowlist; no administrative or domain writes',()=>{
 for(const [m,p] of [['GET','/api/lynx-auth/admin/qbo/search'],['GET','/api/operations/summary'],['POST','/api/chuck-insights/snapshot'],['POST','/api/mi-private/meetings']])assert.equal(previewOperation(m,p),'read')
 for(const [m,p] of [['POST','/api/lynx-auth/admin/full/apply'],['POST','/api/lynx-auth/admin/qbo/archive'],['POST','/api/lynx-auth/sdrtl/qbo/edit'],['POST','/api/lynx-auth/sdrtl/org/apply'],['POST','/api/lynx-auth/championship/operations/action'],['POST','/api/cqi/submit'],['PATCH','/api/operations/sheets'],['POST','/api/domain-intel/lists'],['POST','/api/domain-intel/batch'],['POST','/api/mi-private/event-record'],['POST','/api/mi-assessment/assessment-start'],['GET','/api/unknown'],['GET','/api/lynx-auth/admin/full/apply']])assert.equal(previewOperation(m,p),'deny')
 for(const [m,p] of [['GET','/api/lynx-auth/directory'],['GET','/api/lynx-auth/session'],['POST','/api/lynx-auth/start'],['POST','/api/lynx-auth/verify'],['POST','/api/lynx-auth/logout']])assert.equal(previewOperation(m,p),'auth')
})
test('preview OTP cookie never falls back to the main session and has its own path',()=>{
 const normal='a'.repeat(43),preview='b'.repeat(43)
 assert.equal(previewCookieHeader('__Host-lynx-otp='+normal),'')
 assert.equal(previewCookieHeader('__Host-lynx-otp='+normal+'; __Secure-lynx-og-preview='+preview+'; other=x'),'other=x; __Host-lynx-otp='+preview)
 assert.equal(previewCookieHeader('__Secure-lynx-og-preview='+preview+'; __Secure-lynx-og-preview='+normal),'')
 assert.equal(previewSetCookie('__Host-lynx-otp='+preview+'; Path=/; Max-Age=43200; HttpOnly; Secure; SameSite=Lax'),'__Secure-lynx-og-preview='+preview+'; Path=/preview; Max-Age=43200; HttpOnly; Secure; SameSite=Strict')
 assert.equal(previewSetCookie('other=x; Path=/;'),null)
})

test('preview renewal cookies remain isolated from the production session',()=>{
 const legacy='a'.repeat(43),renewed='b'.repeat(43),owner='c'.repeat(43)
 const header=previewCookieHeader('__Host-lynx-otp='+owner+'; __Host-lynx-otp-session='+owner+'; __Secure-lynx-og-preview='+legacy+'; __Secure-lynx-og-preview-session='+renewed)
 assert.equal(header,'__Host-lynx-otp='+legacy+'; __Host-lynx-otp-session='+renewed)
 const scoped=previewSetCookie('__Host-lynx-otp-session='+renewed+'; Path=/; Max-Age=100; HttpOnly; Secure; SameSite=Lax')
 assert.equal(scoped,'__Secure-lynx-og-preview-session='+renewed+'; Path=/preview; Max-Age=100; HttpOnly; Secure; SameSite=Strict')
 assert.equal(previewCookieHeader('__Host-lynx-otp-session='+owner+'; __Secure-lynx-og-preview='+legacy),'__Host-lynx-otp='+legacy)
 assert.equal(previewCookieHeader('__Secure-lynx-og-preview='+legacy+'; __Secure-lynx-og-preview-session=invalid'),'__Host-lynx-otp='+legacy+'; __Host-lynx-otp-session=invalid')
})
