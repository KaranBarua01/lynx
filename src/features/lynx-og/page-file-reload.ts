/** A release replaces the hashed page files. A tab opened before it then asks for a
 * file that is gone and gets the app's HTML back, so the import fails. Reloading
 * picks up the current files. Only that failure reloads, never other errors. */
const PAGE_FILE_ERRORS=[
 /failed to fetch dynamically imported module/i, // Chromium
 /error loading dynamically imported module/i, // Firefox
 /importing a module script failed/i, // Safari
 /is not a valid javascript mime type/i, // Safari, HTML served in place of the file
 /unable to preload css/i // Vite
]
const KEY='lynx-page-file-reload'
export const RELOAD_GAP_MS=60000
type Tab={storage:Pick<Storage,'getItem'|'setItem'>;online:boolean;now:number;reload:()=>void}

const thisTab=():Tab=>({get storage(){return window.sessionStorage},online:navigator.onLine,now:Date.now(),reload:()=>window.location.reload()})

export const isPageFileError=(error:unknown)=>error instanceof Error&&PAGE_FILE_ERRORS.some(r=>r.test(error.message))

/** Reloads at most once per missing file, and never twice within a minute, so it
 * cannot loop. Without working session storage or a connection it does nothing. */
export function reloadForMissingPageFile(error:unknown,tab:Tab=thisTab()):boolean{
 if(!isPageFileError(error)||!tab.online)return false
 const file=(error as Error).message.slice(0,300)
 try{
  const saved=JSON.parse(tab.storage.getItem(KEY)??'null') as {at:number;files:string[]}|null
  if(saved&&(saved.files.includes(file)||tab.now-saved.at<RELOAD_GAP_MS))return false
  const next=JSON.stringify({at:tab.now,files:[...saved?.files??[],file].slice(-20)})
  tab.storage.setItem(KEY,next)
  if(tab.storage.getItem(KEY)!==next)return false
 }catch{return false}
 tab.reload();return true
}
