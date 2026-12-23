/** Autosave for one open research list. Saves run one at a time, an edit made while a save is
 * in flight goes out in the next one, and closing the list sends what is still unsaved. */
export type SaveState='saved'|'dirty'|'saving'|'error'|'conflict'
export type SaveStatus={state:SaveState;at:string;error:string}
type Versioned={version:number;updatedAt:string}
type Options<R,D>={
 key:string;record:R;draft:D;delay?:number
 /** True when the two drafts differ in something that is stored. */
 differs:(a:D,b:D)=>boolean
 save:(record:R,draft:D,saved:D)=>Promise<R>
 onStatus:(s:SaveStatus,record:R)=>void
}
const RETRY_MS=[5000,15000,45000]
const inFlight=new Map<string,Promise<unknown>>()
/** Resolves once the last save of this list, from any screen, has finished. */
export const pendingSave=async(key:string)=>{await inFlight.get(key)?.catch(()=>{})}
const statusOf=(e:unknown)=>Number((e as {status?:number})?.status)||0

export class AutoSaver<R extends Versioned,D>{
 private o:Options<R,D>
 private timer:ReturnType<typeof setTimeout>|undefined
 private running:Promise<boolean>|null=null
 private saved:D
 private retries=0
 private closed=false
 record:R
 draft:D
 status:SaveStatus
 constructor(o:Options<R,D>){this.o=o;this.record=o.record;this.draft=o.draft;this.saved=o.draft;this.status={state:'saved',at:o.record.updatedAt,error:''}}
 get dirty(){return this.o.differs(this.draft,this.saved)}
 private set(state:SaveState,error=''){this.status={state,at:this.record.updatedAt,error};if(!this.closed)this.o.onStatus(this.status,this.record)}
 private later(ms:number){clearTimeout(this.timer);this.timer=setTimeout(()=>{void this.start(false)},ms)}
 edit(draft:D){
  this.draft=draft
  if(this.status.state==='conflict'||this.running)return
  if(!this.dirty){clearTimeout(this.timer);if(this.status.state!=='saved')this.set('saved');return}
  this.retries=0
  if(this.status.state!=='dirty')this.set('dirty')
  this.later(this.o.delay??1500)
 }
 /** Save everything now. False when something could not be saved. */
 async flush():Promise<boolean>{
  clearTimeout(this.timer)
  while(this.running)await this.running
  return this.dirty?this.start(true):this.status.state!=='conflict'
 }
 private start(all:boolean):Promise<boolean>{
  if(this.running)return this.running
  const p=this.run(all).finally(()=>{this.running=null;if(inFlight.get(this.o.key)===p)inFlight.delete(this.o.key)})
  this.running=p;inFlight.set(this.o.key,p);return p
 }
 private async run(all:boolean):Promise<boolean>{
  while(this.dirty&&this.status.state!=='conflict'){
   const sent=this.draft
   this.set('saving')
   try{this.record=await this.o.save(this.record,sent,this.saved);this.saved=sent;this.retries=0}
   catch(e){
    const code=statusOf(e),message=e instanceof Error?e.message:'Could not save'
    this.set(code===409?'conflict':'error',message)
    // A list that is too large or not editable will not save on a second try.
    if(code!==409&&(code===0||code>=500)&&this.retries<RETRY_MS.length)this.later(RETRY_MS[this.retries++])
    return false
   }
   if(this.dirty&&!all&&!this.closed){this.set('dirty');this.later(this.o.delay??1500);return false}
  }
  if(!this.dirty)this.set('saved')
  return !this.dirty
 }
 /** One more write that must follow the edits, such as recording a clean. */
 async write(fn:(record:R)=>Promise<R>,draft?:D):Promise<R>{
  if(!await this.flush())throw Error(this.status.error||'The latest edits are not saved yet.')
  const p=fn(this.record);inFlight.set(this.o.key,p)
  try{this.record=await p;if(draft!==undefined)this.saved=draft;this.set(this.dirty?'dirty':'saved');if(this.dirty)this.later(this.o.delay??1500);return this.record}
  finally{if(inFlight.get(this.o.key)===p)inFlight.delete(this.o.key)}
 }
 /** Leave the list: the last edits are sent, and nothing more is reported to the screen. */
 close(){clearTimeout(this.timer);if(this.closed)return;this.closed=true;if(this.running)void this.running.then(()=>{if(this.dirty)void this.start(true)});else if(this.dirty&&this.status.state!=='conflict')void this.start(true)}
}
