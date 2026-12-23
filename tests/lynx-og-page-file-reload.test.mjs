import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {RELOAD_GAP_MS,isPageFileError,reloadForMissingPageFile} from '../src/features/lynx-og/page-file-reload.ts'

const missing=file=>new TypeError('Failed to fetch dynamically imported module: https://lynx.example.test/assets/'+file)
function tab(){
 const data=new Map(),t={reloads:0,online:true,now:1_000_000,storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>{data.set(k,String(v))}},reload(){t.reloads++}}
 return t
}

test('a page file that a release removed reloads the tab once and never loops',()=>{
 const t=tab()
 assert.equal(reloadForMissingPageFile(missing('page-OLD.js'),t),true);assert.equal(t.reloads,1)
 for(let i=0;i<5;i++){t.now+=RELOAD_GAP_MS*2;assert.equal(reloadForMissingPageFile(missing('page-OLD.js'),t),false)}
 assert.equal(t.reloads,1,'the same missing file never reloads twice')
 assert.equal(reloadForMissingPageFile(missing('page-NEXT.js'),t),true,'a later release may recover once more')
 assert.equal(reloadForMissingPageFile(missing('other-NEXT.js'),t),false,'but not twice within a minute');assert.equal(t.reloads,2)
})
test('every browser wording of a failed page file is recognised',()=>{
 for(const m of ['Failed to fetch dynamically imported module: https://x/assets/a.js','error loading dynamically imported module: https://x/assets/a.js','Importing a module script failed.',"'text/html' is not a valid JavaScript MIME type.",'Unable to preload CSS for /assets/a.css'])assert.ok(isPageFileError(new Error(m)),m)
})
test('a normal crash never reloads and keeps the Workspace unavailable screen',()=>{
 const t=tab()
 for(const e of [new TypeError("Cannot read properties of undefined (reading 'map')"),new TypeError('Failed to fetch'),new Error('Minified React error #31'),'Failed to fetch dynamically imported module',null])assert.equal(reloadForMissingPageFile(e,t),false)
 assert.equal(t.reloads,0);assert.equal(t.storage.getItem('lynx-page-file-reload'),null)
 const status=readFileSync(new URL('../src/features/lynx-og/route-status.tsx',import.meta.url),'utf8')
 assert.match(status,/componentDidCatch\(error:Error\)\{\s*if\(reloadForMissingPageFile\(error\)\)/);assert.match(status,/<h2>Workspace unavailable<\/h2>/)
})
test('no reload offline or when session storage is unavailable',()=>{
 const offline=tab();offline.online=false;assert.equal(reloadForMissingPageFile(missing('a.js'),offline),false)
 const blocked=tab();blocked.storage={getItem(){throw Error('denied')},setItem(){throw Error('denied')}};assert.equal(reloadForMissingPageFile(missing('a.js'),blocked),false)
 const dropped=tab();dropped.storage={getItem:()=>null,setItem(){}};assert.equal(reloadForMissingPageFile(missing('a.js'),dropped),false)
 assert.equal(offline.reloads+blocked.reloads+dropped.reloads,0)
})
