import {useEffect,useMemo,useRef,useState} from 'react';
import {normalizeDomain,storedSeamlessRows,type Cell} from '../operations/coe-cleaner-model';
import {getSavedSheet} from './story-coe-company-list';
import type {CompanyPick} from './story-coe-add-contacts';

export type SeamlessOutcome={rows:Cell[][];failed:number;note:string};
type Candidate={i:number;company:string;domain:string;name:string;title:string};
type Job={jobId:string;status:'RUNNING'|'CONFIRM'|'READY'|'FAILED'|'CANCELLED';phase:string;error:string;companies:number;searched:number;found:number;notFound:number;creditsUsed:number|null;rows:Cell[][];confirm?:{creditsPerContact:number;candidates:Candidate[]}};
const btn='inline-flex items-center gap-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold disabled:opacity-40';
const MAX_COMPANIES=200;
/** Measured on 22 Dec: searches cost about 1 credit each (57 credits = 75 searches + 9 contacts at 6). */
const SEARCH_CREDITS_PER_COMPANY=1;

async function call<T>(path:string,body?:unknown):Promise<T>{
 const r=await fetch('/api/coe-cleaner/contacts/'+path,{cache:'no-store',credentials:'same-origin',...(body!==undefined?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 let d:{ok?:boolean;error?:string;code?:string}&Record<string,unknown>={};try{d=await r.json()}catch{/* handled below */}
 if(!r.ok||d.ok!==true)throw Object.assign(Error(typeof d.error==='string'&&d.error?d.error:'Seamless unavailable (HTTP '+r.status+')'),{code:d.code||''});
 return d as T;
}
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));

/** Two confirms, nothing spent before each: search (about 1 credit per company), then buy the
 * contacts you keep (up to 6 credits each). CHUCK refuses a buy whose total was not confirmed. */
export function SeamlessStage({clientId,companyListId,ours,need,perCompany,titles,destination,onDone,onSkip}:{clientId:number;companyListId:number|null;ours:{rows:number;companies:number;dnp:number};need:CompanyPick[];perCompany:number|null;titles:string[];destination:string;onDone:(o:SeamlessOutcome)=>void;onSkip:()=>void}){
 const [available,setAvailable]=useState<boolean|null>(null),[phase,setPhase]=useState<'preview'|'searching'|'pick'|'buying'>('preview'),[job,setJob]=useState<Job|null>(null),[chosen,setChosen]=useState<Set<number>>(new Set()),[error,setError]=useState(''),[progress,setProgress]=useState('');
 const stored=useRef<{rows:Cell[][];domains:Set<string>}>({rows:[],domains:new Set()});
 const searchList=need.slice(0,MAX_COMPANIES);
 useEffect(()=>{call<{seamless:boolean}>('availability').then(d=>setAvailable(d.seamless)).catch(()=>setAvailable(false))},[]);
 const poll=async(id:string,until:Job['status'][])=>{
  for(let i=0;i<240;i++){
   const j=(await call<{job:Job}>('status?job='+encodeURIComponent(id))).job;setJob(j);
   if(until.includes(j.status))return j;
   setProgress(j.phase==='SEARCH'?'Searching Seamless… '+j.searched+' / '+j.companies+' companies':'Getting contact details from Seamless…');
   await sleep(3000);
  }
  throw Error('Seamless is taking longer than expected. The search is saved; try again in a few minutes.');
 };
 const search=async()=>{setPhase('searching');setError('');
  try{
   if(companyListId){
    const s=await getSavedSheet(companyListId),domains=new Set(searchList.map(c=>c.domain));
    stored.current={rows:storedSeamlessRows(s,domains),domains:new Set()};
    for(const r of Object.values(s.seamless.results||{}))if(r.status==='READY')for(const p of r.perCompany)if(domains.has(normalizeDomain(p.domain)))stored.current.domains.add(normalizeDomain(p.domain));
   }
   const started=await call<{job:Job|null;alreadySearched?:string[]}>('start',{clientId,...(companyListId?{sheetId:companyListId}:{}),companies:searchList.map(c=>({company:c.company,website:c.domain})),jobTitles:titles,perCompany,confirmFirst:true});
   const reused=stored.current.rows,already=(started.alreadySearched||[]).length;
   const note=(reused.length?reused.length+' Seamless contacts reused from earlier searches on this company list (no new credits). ':'')+(already?already+' companies were already searched from this company list. ':'');
   if(!started.job){onDone({rows:reused,failed:0,note});return}
   const j=await poll(started.job.jobId,['CONFIRM','READY','FAILED','CANCELLED']);
   if(j.status==='FAILED')throw Error(j.error||'Seamless search failed');
   if(j.status!=='CONFIRM'){onDone({rows:reused,failed:0,note:note+'Seamless found no one new matching at these companies.'});return}
   setChosen(new Set(j.confirm!.candidates.map(c=>c.i)));setPhase('pick');
  }catch(e){setError(e instanceof Error?e.message:'Seamless search failed');setPhase('preview')}finally{setProgress('')}
 };
 const per=job?.confirm?.creditsPerContact||6,max=chosen.size*per;
 const buy=async()=>{if(!job)return;setPhase('buying');setError('');
  try{
   await call('confirm',{jobId:job.jobId,candidates:[...chosen].sort((a,b)=>a-b),maxCredits:max});
   const j=await poll(job.jobId,['READY','FAILED']);
   if(j.status==='FAILED')throw Error(j.error||'Seamless lookup failed');
   onDone({rows:[...stored.current.rows,...j.rows],failed:j.notFound,note:'Seamless: '+j.found+' contacts bought'+(j.creditsUsed!==null?', '+j.creditsUsed+' credits used':'')+(j.notFound?', '+j.notFound+' not found':'')+'.'+(stored.current.rows.length?' '+stored.current.rows.length+' reused from earlier searches.':'')});
  }catch(e){setError(e instanceof Error?e.message:'Seamless lookup failed');setPhase('pick')}finally{setProgress('')}
 };
 const cancel=async()=>{if(!job)return;try{await call('cancel',{jobId:job.jobId})}catch{/* the search simply expires */}onDone({rows:stored.current.rows,failed:0,note:'Seamless search cancelled; nothing bought.'})};
 const byCompany=useMemo(()=>{const m=new Map<string,number>();for(const c of job?.confirm?.candidates||[])m.set(c.company||c.domain,(m.get(c.company||c.domain)||0)+1);return m},[job]);
 const stat=(k:string,v:number|string)=><div className="rounded-xl border border-border p-2"><div className="text-muted-foreground">{k}</div><strong className="text-base">{v}</strong></div>;

 return <div className="space-y-3" data-seamless-stage>
  {error&&<p role="alert" className="ss-error">{error}</p>}{progress&&<p role="status" className="text-xs">{progress}</p>}
  {(phase==='preview'||phase==='searching')&&<>
   <div className="grid gap-2 text-xs sm:grid-cols-4" data-credit-preview>{stat('Our contacts',ours.rows+' at '+ours.companies+' companies')}{stat('Do not prospect (skipped)',ours.dnp)}{stat('Need Seamless',need.length)}{stat('Search: up to',searchList.length*SEARCH_CREDITS_PER_COMPANY+' credits')}</div>
   <p className="text-xs">Step 1 of 2 · Searching Seamless for <strong>{searchList.length}</strong> {searchList.length===1?'company':'companies'} with none of ours costs about {SEARCH_CREDITS_PER_COMPANY} credit per company (measured on 22 Dec). Nothing is bought yet: you'll see who Seamless has and the exact maximum before buying anyone.{need.length>MAX_COMPANIES?' Only the first '+MAX_COMPANIES+' companies can be searched in one run.':''} Results go to "{destination}".</p>
   {available===false&&<p role="status" className="text-xs text-amber-700">Seamless is not connected, so only our contacts can be used.</p>}
   <div className="flex flex-wrap gap-2"><button className="ss-primary" type="button" disabled={phase==='searching'||!available} onClick={()=>void search()}>{phase==='searching'?'Searching…':'Confirm: search Seamless (up to '+searchList.length*SEARCH_CREDITS_PER_COMPANY+' credits)'}</button><button className={btn} type="button" disabled={phase==='searching'} onClick={onSkip}>Skip Seamless, use ours only</button></div>
  </>}
  {(phase==='pick'||phase==='buying')&&job?.confirm&&<>
   <div className="grid gap-2 text-xs sm:grid-cols-4" data-buy-preview>{stat('Seamless has',job.confirm.candidates.length+' contacts')}{stat('At',byCompany.size+' companies')}{stat('Chosen',chosen.size)}{stat('Buy: up to',max+' credits')}</div>
   <p className="text-xs">Step 2 of 2 · Buying costs up to {per} credits per contact (Full Contact). Untick anyone you don't want. People already in our data were left out before this list.</p>
   <div className="flex flex-wrap gap-2 text-xs"><button className={btn} type="button" onClick={()=>setChosen(new Set(job.confirm!.candidates.map(c=>c.i)))}>Select all</button><button className={btn} type="button" onClick={()=>setChosen(new Set())}>Deselect all</button></div>
   <div className="max-h-[260px] overflow-auto rounded-xl border border-border"><table className="min-w-full text-xs" aria-label="Seamless contacts to buy"><thead className="sticky top-0 bg-card"><tr><th className="p-2 w-8"></th><th className="p-2 text-left">Company</th><th className="p-2 text-left">Name</th><th className="p-2 text-left">Title</th></tr></thead>
    <tbody>{job.confirm.candidates.map(c=><tr key={c.i} className="border-t border-border"><td className="p-2"><input type="checkbox" aria-label={'Buy '+c.name} checked={chosen.has(c.i)} onChange={()=>setChosen(s=>{const n=new Set(s);if(n.has(c.i))n.delete(c.i);else n.add(c.i);return n})}/></td><td className="p-2">{c.company||c.domain}</td><td className="p-2">{c.name}</td><td className="p-2">{c.title}</td></tr>)}</tbody></table></div>
   <div className="flex flex-wrap gap-2"><button className="ss-primary" type="button" disabled={phase==='buying'||!chosen.size} onClick={()=>void buy()}>{phase==='buying'?'Buying…':'Confirm: buy '+chosen.size+' contacts (up to '+max+' credits)'}</button><button className={btn} type="button" disabled={phase==='buying'} onClick={()=>void cancel()}>Cancel, buy nobody</button></div>
  </>}
 </div>;
}
