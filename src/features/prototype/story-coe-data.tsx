import {useEffect,useState,type ReactNode} from 'react';
import {Database,Download,RefreshCw,Upload} from 'lucide-react';
import {ACCEPTED_CLEANER_FILES,acceptedCleanerFile} from '../operations/coe-cleaner-model';

const btn='inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';
type Access={role:string;bridge:boolean;outreach:boolean;reuse:boolean};
type FileRef={r2Key:string;name:string};
type Job={job_id:string;command:string;status:string;total_rows:number;updated_rows:number;inserted_rows:number;skipped_rows:number;error_message:string};

async function call<T>(path:string,init?:RequestInit):Promise<T>{
 const r=await fetch('/api/coe-cleaner/data/'+path,{cache:'no-store',credentials:'same-origin',...init});
 let d:Record<string,unknown>={};try{d=await r.json()}catch{/* handled below */}
 if(!r.ok||d.ok!==true)throw Object.assign(Error(typeof d.error==='string'&&d.error?d.error:'Unavailable (HTTP '+r.status+')'),{data:d});
 return d as T;
}
const post=(body:unknown):RequestInit=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
async function upload(file:File):Promise<FileRef>{
 const bad=acceptedCleanerFile(file.name,file.size);if(bad)throw Error(bad);
 const form=new FormData();form.set('file',file);
 return (await call<{fileRef:FileRef}>('upload',{method:'POST',body:form})).fileRef;
}
const label=(k:string)=>k.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
function Numbers({value}:{value:Record<string,unknown>|null|undefined}){
 const rows=Object.entries(value||{}).filter(([,v])=>typeof v==='number');
 if(!rows.length)return null;
 return <div className="grid gap-2 sm:grid-cols-4 text-xs">{rows.map(([k,v])=><div key={k} className="rounded-xl border border-border p-2"><div className="text-muted-foreground">{label(k)}</div><strong>{(v as number).toLocaleString('en-IN')}</strong></div>)}</div>;
}
function useJob(jobId:string){
 const [job,setJob]=useState<Job|null>(null);
 useEffect(()=>{if(!jobId)return;let live=true;const tick=async()=>{try{const d=await call<{job:Job}>('job?id='+encodeURIComponent(jobId));if(live)setJob(d.job);if(live&&!['COMPLETED','FAILED'].includes(d.job.status))setTimeout(tick,5000)}catch{if(live)setTimeout(tick,8000)}};void tick();return()=>{live=false}},[jobId]);
 return job;
}
function JobLine({jobId}:{jobId:string}){const job=useJob(jobId);return <p className="text-xs" role="status">Job {jobId}: {job?job.status.toLowerCase():'starting'}{job?.error_message?' · '+job.error_message:''}</p>}
function Card({title,children,note}:{title:string;note:string;children:ReactNode}){return <section className={panel}><h3 className="font-semibold flex items-center gap-2"><Database size={15}/>{title}</h3><p className="text-xs text-muted-foreground">{note}</p>{children}</section>}

function BridgeCard(){
 const [preview,setPreview]=useState<Record<string,unknown>|null>(null),[active,setActive]=useState(''),[jobId,setJobId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const look=async()=>{setBusy(true);setError('');try{const d=await call<{preview:Record<string,unknown>;activeJob:string|null}>('bridge/preview',post({}));setPreview(d.preview);setActive(d.activeJob||'')}catch(e){setError(e instanceof Error?e.message:'Preview failed')}finally{setBusy(false)}};
 const apply=async()=>{if(!window.confirm('Merge the pending Bridge contacts into COE Master now?'))return;setBusy(true);setError('');try{const d=await call<{queued:boolean;jobId?:string;message?:string}>('bridge/apply',post({requestId:crypto.randomUUID()}));if(d.queued&&d.jobId)setJobId(d.jobId);else setNotice(d.message||'Nothing to merge.')}catch(e){setError(e instanceof Error?e.message:'Apply failed')}finally{setBusy(false)}};
 return <Card title="Bridge to COE Master" note="Merges cleaned contacts waiting in the Bridge into COE Master. The nightly 04:00 IST run keeps going; only one merge runs at a time.">
  <div className="flex flex-wrap gap-2"><button className={btn} type="button" disabled={busy} onClick={()=>void look()}><RefreshCw size={14}/>Preview</button><button className="ss-primary" type="button" disabled={busy||!preview||!!active||!!jobId} onClick={()=>void apply()}>Merge now</button></div>
  {active&&<p className="text-xs text-amber-700">A merge is already running ({active}). Wait for it to finish.</p>}
  <Numbers value={preview}/>{notice&&<p className="text-xs">{notice}</p>}{jobId&&<JobLine jobId={jobId}/>}{error&&<p role="alert" className="ss-error">{error}</p>}
 </Card>;
}

function OutreachCard(){
 const [type,setType]=useState<'email'|'call'>('email'),[file,setFile]=useState<File|null>(null),[ref,setRef]=useState<FileRef|null>(null);
 const [result,setResult]=useState<{headers:string[];mapping:Record<string,number>;unresolved:string[];totalRows:number;preview:Record<string,unknown>|null}|null>(null);
 const [mapping,setMapping]=useState<Record<string,number>>({}),[jobId,setJobId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const preview=async()=>{if(!file)return;setBusy(true);setError('');try{const r=ref||await upload(file);setRef(r);const d=await call<NonNullable<typeof result>>('outreach/preview',post({fileRef:r,type,...(Object.keys(mapping).length?{mapping:{...(result?.mapping||{}),...mapping}}:{})}));setResult(d);setMapping({})}catch(e){setError(e instanceof Error?e.message:'Preview failed')}finally{setBusy(false)}};
 const apply=async()=>{if(!ref||!result?.preview)return;if(!window.confirm('Apply these '+type+' outcomes to COE Master?'))return;setBusy(true);setError('');try{const d=await call<{jobId:string;already?:boolean}>('outreach/apply',post({fileRef:ref,type,mapping:result.mapping}));setJobId(d.jobId)}catch(e){setError(e instanceof Error?e.message:'Apply failed')}finally{setBusy(false)}};
 return <Card title="Outreach Update" note="Upload email delivery or call outcomes to update COE Master, the same as Outreach_Update in Slack. Each uploaded file can be applied once.">
  <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-xs">Type<select className={field} value={type} onChange={e=>{setType(e.target.value as 'email'|'call');setResult(null)}}><option value="email">Email delivery</option><option value="call">Call outcomes</option></select></label>
   <label className="grid gap-1 text-xs">File<input className={field} type="file" accept={ACCEPTED_CLEANER_FILES} onChange={e=>{setFile(e.target.files?.[0]||null);setRef(null);setResult(null);setJobId('')}}/></label>
   <button className={btn} type="button" disabled={busy||!file} onClick={()=>void preview()}><Upload size={14}/>Preview</button></div>
  {result&&result.unresolved.length>0&&<div className="flex flex-wrap items-end gap-2 text-xs"><span>Choose the columns:</span>{(['email','status'] as const).map(k=><label key={k} className="grid gap-1">{k==='email'?'Email Address':type==='call'?'Call Outcome':'Email Delivery'}<select className={field} value={mapping[k]??result.mapping[k]??-1} onChange={e=>setMapping(m=>({...m,[k]:Number(e.target.value)}))}><option value={-1}>Choose…</option>{result.headers.map((h,i)=><option key={i} value={i}>{h||'Column '+(i+1)}</option>)}</select></label>)}<button className={btn} type="button" disabled={busy} onClick={()=>void preview()}>Preview again</button></div>}
  {result?.preview&&<><p className="text-xs">{result.totalRows.toLocaleString('en-IN')} rows read.</p><Numbers value={result.preview}/><button className="ss-primary" type="button" disabled={busy||!!jobId} onClick={()=>void apply()}>Apply to COE Master</button></>}
  {jobId&&<JobLine jobId={jobId}/>}{error&&<p role="alert" className="ss-error">{error}</p>}
 </Card>;
}

function ReuseCard({clients}:{clients:{clientId:number;name:string}[]}){
 const [file,setFile]=useState<File|null>(null),[ref,setRef]=useState<FileRef|null>(null),[clientId,setClientId]=useState(''),[campaign,setCampaign]=useState('');
 const [prepared,setPrepared]=useState<{summary:Record<string,unknown>;preview:Record<string,unknown>;files:{xlsx:FileRef;csv:FileRef}}|null>(null);
 const [jobId,setJobId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const prepare=async()=>{if(!file||!clientId||!campaign.trim())return;setBusy(true);setError('');try{const r=ref||await upload(file);setRef(r);setPrepared(await call<NonNullable<typeof prepared>>('reuse/prepare',post({fileRef:r,clientId:Number(clientId),campaign:campaign.trim()})))}catch(e){setError(e instanceof Error?e.message:'Reuse failed')}finally{setBusy(false)}};
 const apply=async()=>{if(!ref||!prepared)return;if(!window.confirm('Save this reused sheet to the COE database and post it to #new_sheet?'))return;setBusy(true);setError('');try{const d=await call<{jobId:string}>('reuse/apply',post({fileRef:ref,clientId:Number(clientId),campaign:campaign.trim()}));setJobId(d.jobId)}catch(e){setError(e instanceof Error?e.message:'Save failed')}finally{setBusy(false)}};
 const href=(f:FileRef)=>'/api/coe-cleaner/data/file?key='+encodeURIComponent(f.r2Key);
 return <Card title="COE Reuse" note="Re-tag an already cleaned sheet for another client and campaign, the same as COE_Reuse in Slack. Removal rules apply again.">
  <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-xs">Cleaned sheet<input className={field} type="file" accept={ACCEPTED_CLEANER_FILES} onChange={e=>{setFile(e.target.files?.[0]||null);setRef(null);setPrepared(null);setJobId('')}}/></label>
   <label className="grid gap-1 text-xs">Client<select className={field} value={clientId} onChange={e=>{setClientId(e.target.value);setPrepared(null)}}><option value="">Choose a client</option>{clients.map(c=><option key={c.clientId} value={c.clientId}>{c.name}</option>)}</select></label>
   <label className="grid gap-1 text-xs">Campaign<input className={field} maxLength={120} value={campaign} onChange={e=>{setCampaign(e.target.value);setPrepared(null)}}/></label>
   <button className={btn} type="button" disabled={busy||!file||!clientId||!campaign.trim()} onClick={()=>void prepare()}><Upload size={14}/>Prepare</button></div>
  {prepared&&<><Numbers value={prepared.preview}/><div className="flex flex-wrap gap-2"><a className={btn} href={href(prepared.files.xlsx)}><Download size={14}/>{prepared.files.xlsx.name}</a><a className={btn} href={href(prepared.files.csv)}><Download size={14}/>{prepared.files.csv.name}</a><button className="ss-primary" type="button" disabled={busy||!!jobId} onClick={()=>void apply()}>Save</button></div></>}
  {jobId&&<JobLine jobId={jobId}/>}{error&&<p role="alert" className="ss-error">{error}</p>}
 </Card>;
}

export function StoryCoeData(){
 const [access,setAccess]=useState<Access|null>(null),[clients,setClients]=useState<{clientId:number;name:string}[]>([]),[error,setError]=useState('');
 useEffect(()=>{call<Access>('access').then(setAccess).catch(e=>setError(e instanceof Error?e.message:'Unavailable'));
  fetch('/api/coe-cleaner/options',{cache:'no-store',credentials:'same-origin'}).then(r=>r.json() as Promise<{ok?:boolean;clients?:{clientId:number;name:string}[]}>).then(d=>{if(d?.ok&&Array.isArray(d.clients))setClients(d.clients)}).catch(()=>{})},[]);
 if(error)return <p role="alert" className="ss-error">{error}</p>;
 if(!access)return <p role="status">Loading COE data tools…</p>;
 return <div className="space-y-4" data-story-section="coe-data">
  <ReuseCard clients={clients}/>
  {access.outreach&&<OutreachCard/>}
  {access.bridge&&<BridgeCard/>}
  {!access.bridge&&<p className="text-xs text-muted-foreground">Bridge to COE Master and Outreach Update are COE ATL and COE TL actions.</p>}
 </div>;
}
