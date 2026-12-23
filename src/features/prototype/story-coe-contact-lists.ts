import type {Cell,ContactList,ContactListSummary} from '../operations/coe-cleaner-model';

export class ContactListError extends Error{constructor(message:string,readonly status:number,readonly code:string){super(message)}}
export const contactListsOff=(e:unknown)=>e instanceof ContactListError&&e.code==='CONTACT_LISTS_NOT_READY';

async function call<T>(path:string,init?:RequestInit):Promise<T>{
 const r=await fetch('/api/coe-cleaner/contact-lists/'+path,{cache:'no-store',credentials:'same-origin',...init});
 let d:{ok?:boolean;error?:string;code?:string}&Record<string,unknown>={};
 try{d=await r.json()}catch{/* non-JSON means the service is unavailable */}
 if(!r.ok||d.ok!==true)throw new ContactListError(typeof d.error==='string'&&d.error?d.error:'Contact lists unavailable (HTTP '+r.status+')',r.status,typeof d.code==='string'?d.code:'');
 return d as T;
}
const post=<T>(path:string,body:unknown)=>call<T>(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

export type ContactListFilter={clientId?:number;campaignId?:string;companyListId?:number;archived?:boolean}
export async function listContactLists(f:ContactListFilter={}):Promise<ContactListSummary[]>{
 const q=new URLSearchParams();
 if(f.clientId)q.set('clientId',String(f.clientId));if(f.campaignId)q.set('campaignId',f.campaignId);if(f.companyListId)q.set('companyListId',String(f.companyListId));if(f.archived)q.set('archived','1');
 return (await call<{lists:ContactListSummary[]}>('list'+(q.size?'?'+q:''))).lists;
}
export const getContactList=async(id:number)=>(await call<{list:ContactList}>('get?id='+id)).list;
export type NewContactList={clientId:number;name?:string;campaignId?:string;campaignTitle?:string;deliveryId?:string;headers:string[];rows:Cell[][];excluded?:number[];sourceCompanyListIds?:number[]}
export const createContactList=async(input:NewContactList)=>(await post<{list:ContactList}>('create',input)).list;
export type ContactListPatch={cleanerJobId?:string;name?:string;campaignId?:string|null;deliveryId?:string|null;headers?:string[];rows?:Cell[][];excluded?:number[];sourceCompanyListIds?:number[]}
export const saveContactList=async(list:Pick<ContactList,'listId'|'version'>,patch:ContactListPatch)=>(await post<{list:ContactList}>('save',{listId:list.listId,expectedVersion:list.version,patch})).list;
export const setContactListArchived=async(list:Pick<ContactList,'listId'|'version'>,archived:boolean)=>(await post<{list:ContactList}>(archived?'archive':'restore',{listId:list.listId,expectedVersion:list.version})).list;
export const submitContactList=async(list:Pick<ContactList,'listId'|'version'>,deliveryId:string|null)=>(await post<{list:ContactList}>('submit',{listId:list.listId,expectedVersion:list.version,...(deliveryId?{deliveryId}:{})})).list;
export type Revision={listId:number;version:number;at:string;keptAt:string;reason:string;name:string;headers:string[];rows:Cell[][];excluded:number[]}
export const getRevision=async(listId:number,version:number)=>(await call<{revision:Revision}>('revision?id='+listId+'&version='+version)).revision;
export const restoreRevision=async(list:Pick<ContactList,'listId'|'version'>,revision:number)=>(await post<{list:ContactList}>('restore-revision',{listId:list.listId,expectedVersion:list.version,revision})).list;
