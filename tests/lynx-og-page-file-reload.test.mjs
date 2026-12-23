import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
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

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
/** Runs index.html's inline script as a fresh page load over the same tab storage. */
function pageLoad(t){
 const inline=/<script>([\s\S]*?)<\/script>/.exec(html)[1];let listener,capture
 vm.runInNewContext(inline,{addEventListener:(type,fn,c)=>{assert.equal(type,'error');listener=fn;capture=c},navigator:{onLine:t.online},sessionStorage:t.storage,location:{reload:()=>t.reload()},Date:{now:()=>t.now},setTimeout:(fn,ms)=>{t.waited=ms;fn()},JSON})
 assert.equal(capture,true,'load errors do not bubble, so the listener must capture')
 return target=>listener({target})
}
const main=file=>({tagName:'SCRIPT',type:'module',src:'https://lynx.example.test/assets/'+file})

test('the start page reloads once when the main script fails to load, and never loops',()=>{
 const t=tab();pageLoad(t)(main('index-NEW.js'));assert.equal(t.reloads,1);assert.ok(t.waited>=1000,'gives the rollout a moment')
 for(let i=0;i<5;i++){pageLoad(t)(main('index-NEW.js'));t.now+=RELOAD_GAP_MS*2}
 assert.equal(t.reloads,1,'the same script never reloads twice, however often the page is opened')
 const u=tab();pageLoad(u)(main('index-A.js'));pageLoad(u)(main('index-B.js'));assert.equal(u.reloads,1,'a different script within a minute does not reload either')
})
test('the start page and the workspace screen share one reload record',()=>{
 const t=tab();pageLoad(t)(main('index-NEW.js'));assert.equal(reloadForMissingPageFile(missing('page-NEW.js'),t),false);assert.equal(t.reloads,1)
 const u=tab();assert.equal(reloadForMissingPageFile(missing('page-OLD.js'),u),true);pageLoad(u)(main('index-NEW.js'));assert.equal(u.reloads,1)
})
test('a real app error or any other failed file leaves the start page as it was',()=>{
 const t=tab(),fail=pageLoad(t)
 for(const target of [{window:true},null,undefined,{tagName:'IMG',src:'https://x/a.png'},{tagName:'LINK',href:'https://x/assets/a.css'},{tagName:'SCRIPT',type:'',src:'https://x/other.js'},{tagName:'SCRIPT',type:'module',src:''}])fail(target)
 assert.equal(t.reloads,0);assert.equal(t.storage.getItem('lynx-page-file-reload'),null)
 const offline=tab();offline.online=false;pageLoad(offline)(main('a.js'))
 const blocked=tab();blocked.storage={getItem(){throw Error('denied')},setItem(){throw Error('denied')}};pageLoad(blocked)(main('a.js'))
 const dropped=tab();dropped.storage={getItem:()=>null,setItem(){}};pageLoad(dropped)(main('a.js'))
 assert.equal(offline.reloads+blocked.reloads+dropped.reloads,0)
 assert.ok(html.indexOf('<script>')<html.indexOf('type="module"'),'listens before the app starts loading')
})
