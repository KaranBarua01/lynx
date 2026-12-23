import {useCallback,useEffect,useRef,useState} from 'react';
import {contactsKey,sameRows,sameDraft,savedRows,type ContactList,type ListDraft,type SavedSheet,type SheetSummary,type SheetState} from '../operations/coe-cleaner-model';
import {AutoSaver,pendingSave,type SaveStatus} from '../operations/coe-autosave';
import {getContactList,saveContactList,setContactListArchived,type ContactListPatch} from './story-coe-contact-lists';

/* Company lists (CHUCK "company sheets") and contact lists behind one interface: open, edit,
 * autosave, resolve conflicts. CHUCK stays the only store. */
export type ListKind='companies'|'contacts';
export type ListRef={kind:ListKind;id:number};

async function call<T>(path:string,body?:unknown):Promise<T>{
 const r=await fetch('/api/coe-cleaner/sheets/'+path,{cache:'no-store',credentials:'same-origin',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 let d:{ok?:boolean;error?:string;code?:string}&Record<string,unknown>={};try{d=await r.json()}catch{/* non-JSON means the service is unavailable */}
 if(!r.ok||d.ok!==true)throw Object.assign(Error(typeof d.error==='string'&&d.error?d.error:'Company lists unavailable (HTTP '+r.status+')'),{status:r.status,code:d.code});
 return d as T;
}
export const listSheets=async(archived:boolean)=>(await call<{sheets?:SheetSummary[]}>('list'+(archived?'?archived=1':''))).sheets||[];
export const getSavedSheet=async(id:number)=>(await call<{sheet:SavedSheet}>('get?id='+id)).sheet;
export const createSheet=async(input:{clientId:number;name:string;campaignId?:string;headers:string[];companies?:string[][]})=>(await call<{sheet:SavedSheet}>('create',input)).sheet;
export const saveSheet=async(s:Pick<SavedSheet,'sheetId'|'version'>,patch:Record<string,unknown>)=>(await call<{sheet:SavedSheet}>('save',{sheetId:s.sheetId,expectedVersion:s.version,patch})).sheet;
export const setSheetArchived=async(s:Pick<SavedSheet,'sheetId'|'version'>,archived:boolean)=>(await call<{sheet:SavedSheet}>(archived?'archive':'restore',{sheetId:s.sheetId,expectedVersion:s.version})).sheet;
export type ClientOption={clientId:number;name:string};
export async function cleanerClients():Promise<ClientOption[]>{
 const r=await fetch('/api/coe-cleaner/options',{cache:'no-store',credentials:'same-origin'}),d=await r.json().catch(()=>({})) as {ok?:boolean;error?:string;clients?:ClientOption[]};
 if(!r.ok||d.ok!==true)throw Error(d.error||'Clients unavailable (HTTP '+r.status+')');
 return d.clients||[];
}
export async function setArchived(ref:ListRef,archived:boolean):Promise<void>{
 await pendingSave(ref.kind+':'+ref.id);
 if(ref.kind==='contacts')await setContactListArchived(await getContactList(ref.id),archived);else await setSheetArchived(await getSavedSheet(ref.id),archived);
}

export type StoredList=ContactList|SavedSheet;
export const isContacts=(r:StoredList):r is ContactList=>'listId' in r;
const COMPANY_COLUMNS=['Company','Website'];
export function draftOf(r:StoredList):ListDraft{
 if(isContacts(r))return {name:r.name,sheet:{name:'RAW_DATA',headers:r.headers,rows:r.rows},excluded:new Set(r.excluded.filter(i=>i<r.rows.length)),links:r.sourceCompanyListIds};
 const headers=r.headers?.length?r.headers:COMPANY_COLUMNS;
 return {name:r.name,sheet:{name:'COMPANIES',headers,rows:r.companies.map(c=>headers.map((_,i)=>c[i]??''))},excluded:new Set(),links:[]};
}
const keyOf=(d:ListDraft)=>{const s=savedRows(d.sheet,d.excluded);return contactsKey(d.sheet.headers,s.rows,s.excluded)};
const isConflict=(e:unknown)=>(e as {status?:number})?.status===409;

/** Sends only what changed. CHUCK raises a list's version itself when it records Seamless
 * results or a finished import, so a version conflict is retried once when the rows and name
 * on the server are still the ones this draft started from. */
async function saveList(record:StoredList,draft:ListDraft,saved:ListDraft):Promise<StoredList>{
 const rowsChanged=!sameRows(draft,saved),renamed=draft.name.trim()!==saved.name.trim()&&!!draft.name.trim(),s=savedRows(draft.sheet,draft.excluded);
 const send=async(r:StoredList):Promise<StoredList>=>{
  if(isContacts(r)){
   const patch:ContactListPatch={},links=draft.links.filter(l=>!r.sourceCompanyListIds.includes(l));
   if(renamed)patch.name=draft.name.trim();
   if(rowsChanged)Object.assign(patch,{headers:draft.sheet.headers,rows:s.rows,excluded:s.excluded});
   if(links.length)patch.sourceCompanyListIds=[...r.sourceCompanyListIds,...links];
   return Object.keys(patch).length?saveContactList(r,patch):r;
  }
  const patch:Record<string,unknown>={};
  if(renamed)patch.name=draft.name.trim();
  if(rowsChanged)Object.assign(patch,{headers:draft.sheet.headers,companies:s.rows.map(row=>row.map(v=>String(v??'')))});
  return Object.keys(patch).length?saveSheet(r,patch):r;
 };
 try{return await send(record)}
 catch(e){
  if(!isConflict(e))throw e;
  const latest=isContacts(record)?await getContactList(record.listId):await getSavedSheet(record.sheetId),theirs=draftOf(latest);
  if(theirs.name.trim()!==saved.name.trim()||keyOf(theirs)!==keyOf(saved))throw Object.assign(Error('Someone else changed this list while you were editing.'),{status:409});
  return send(latest);
 }
}

export type OpenList<R extends StoredList>={record:R;draft:ListDraft;status:SaveStatus;edit:(next:SheetState)=>void;change:(next:Partial<ListDraft>)=>void;flush:()=>Promise<boolean>;write(fn:(r:R)=>Promise<R>,draft?:ListDraft):Promise<R>;reload:()=>void;current:()=>ListDraft};
/** One list open for editing. Leaving it, hiding the tab or closing the browser sends the last edits. */
export function useOpenList<R extends StoredList>(kind:ListKind,id:number|null):{list:OpenList<R>|null;error:string;reload:()=>void}{
 const [record,setRecord]=useState<R|null>(null),[draft,setDraft]=useState<ListDraft|null>(null),[status,setStatus]=useState<SaveStatus>({state:'saved',at:'',error:''}),[error,setError]=useState(''),[round,setRound]=useState(0);
 const saver=useRef<AutoSaver<StoredList,ListDraft>|null>(null),latest=useRef<ListDraft|null>(null);
 useEffect(()=>{let live=true;setRecord(null);setDraft(null);setError('');if(!id)return;
  void (async()=>{
   await pendingSave(kind+':'+id);
   const r=kind==='contacts'?await getContactList(id):await getSavedSheet(id);if(!live)return;
   const d=draftOf(r),s=new AutoSaver<StoredList,ListDraft>({key:kind+':'+id,record:r,draft:d,differs:(a,b)=>!sameDraft(a,b),save:saveList,onStatus:(st,rec)=>{setStatus(st);setRecord(rec as R)}});
   saver.current=s;latest.current=d;setStatus(s.status);setRecord(r as R);setDraft(d);
  })().catch(e=>{if(live)setError(e instanceof Error?e.message:'Could not open the list')});
  return()=>{live=false;saver.current?.close();saver.current=null};
 },[kind,id,round]);
 useEffect(()=>{
  const hide=()=>{if(document.visibilityState==='hidden')void saver.current?.flush()};
  const leave=(e:BeforeUnloadEvent)=>{const s=saver.current;if(s&&s.status.state!=='saved'){void s.flush();e.preventDefault();e.returnValue=''}};
  document.addEventListener('visibilitychange',hide);window.addEventListener('beforeunload',leave);
  return()=>{document.removeEventListener('visibilitychange',hide);window.removeEventListener('beforeunload',leave)};
 },[]);
 const change=useCallback((next:Partial<ListDraft>)=>{if(!latest.current||!saver.current)return;const d={...latest.current,...next};latest.current=d;setDraft(d);saver.current.edit(d)},[]);
 const edit=useCallback((s:SheetState)=>change({sheet:s.sheet,excluded:s.excluded}),[change]);
 const flush=useCallback(()=>saver.current?.flush()??Promise.resolve(true),[]);
 const write=useCallback(async(fn:(r:R)=>Promise<R>,d?:ListDraft)=>{if(!saver.current)throw Error('The list is closed.');return await saver.current.write(r=>fn(r as R),d) as R},[]);
 const reload=useCallback(()=>setRound(n=>n+1),[]),current=useCallback(()=>latest.current!,[]);
 return {list:record&&draft?{record,draft,status,edit,change,flush,write,reload,current}:null,error,reload};
}
