import {useEffect,useMemo,useState} from 'react';
import {Search} from 'lucide-react';
import {getCampaignDetail} from '../operations/campaign-client';
import {parseCompanyPaste,blankCompanySheet,checkCompanies,coeMasterToRaw,mergeContactRows,setCell,COE_MASTER_EXPORT_FIELDS,type Sheet,type Cell,type CompanyCheck} from '../operations/coe-cleaner-model';

const btn='inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';
const SENIORITIES=['C-Level','VP','Director','Manager','Senior','Mid-Level','Entry Level','Other'];
const DEPARTMENTS=['Sales','Marketing','Engineering','Human Resources','Finance','IT','Operations','Support','Legal','Project Management','Other'];
const MAX_COMPANIES=200;

type DomainResult={website:string;dnp:boolean;contactCount:number;contacts:{id:number}[]};
type ContactsJob={jobId:string;status:'RUNNING'|'READY'|'FAILED';phase:string;error:string;companies:number;searched:number;found:number;notFound:number;skippedKnown:number;creditsUsed:number|null;rows:Cell[][];perCompany:{domain:string;contacts:number}[]};
export type CompanyOutcome={company:string;domain:string;note:string};
type Result={sheet:Sheet;outcomes:CompanyOutcome[];seamlessWaiting:number;creditsUsed:number|null};

async function json<T>(url:string,init?:RequestInit):Promise<T>{
 const r=await fetch(url,{cache:'no-store',credentials:'same-origin',...init});
 let d:Record<string,unknown>={};try{d=await r.json()}catch{/* handled below */}
 if(!r.ok||d.ok===false)throw Object.assign(Error(typeof d.error==='string'&&d.error?d.error:'Lookup unavailable (HTTP '+r.status+')'),{status:r.status,code:d.code});
 return d as T;
}
const post=(body:unknown):RequestInit=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

/** Company list to RAW contacts: contacts we already hold first (Domain Engine
 * over COE_MASTER, DNP respected), Seamless only for companies with none.
 * Rows without a website wait: no lookup and no Seamless spend. */
export function CompanyListContacts({clientId,campaignId,onReady}:{clientId:number;campaignId:string;onReady:(r:Result)=>void}){
 const [sheet,setSheet]=useState<Sheet>(()=>blankCompanySheet()),[paste,setPaste]=useState('');
 const [titles,setTitles]=useState(''),[departments,setDepartments]=useState<string[]>([]),[seniorities,setSeniorities]=useState<string[]>([]),[perCompany,setPerCompany]=useState('5');
 const [seamless,setSeamless]=useState<boolean|null>(null),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState('');
 const checks=useMemo(()=>checkCompanies(sheet),[sheet]);
 const ready=checks.filter(c=>c.state==='ready');
 useEffect(()=>{json<{seamless:boolean}>('/api/coe-cleaner/contacts/availability').then(d=>setSeamless(d.seamless)).catch(()=>setSeamless(false))},[]);
 useEffect(()=>{if(!campaignId)return;const c=new AbortController();
  getCampaignDetail(campaignId,c.signal).then(d=>{const b=(d.campaign.payload.brief||{}) as {designations?:string[];buyerFunctions?:string[]};
   if(Array.isArray(b.designations)&&b.designations.length)setTitles(b.designations.join(', '));
   if(Array.isArray(b.buyerFunctions))setDepartments(b.buyerFunctions.filter(x=>DEPARTMENTS.includes(x)));
  }).catch(()=>{});return()=>c.abort()},[campaignId]);

 const addPaste=()=>{const p=parseCompanyPaste(paste);if(!p.rows.length)return;const kept=sheet.rows.filter(r=>String(r[0]).trim()||String(r[1]).trim());setSheet({...sheet,rows:[...kept,...p.rows]});setPaste('')};
 const label=(c:CompanyCheck)=>({ready:'',blank:'','no-website':'No website, skipped','bad-website':'Website not recognised, skipped',duplicate:'Duplicate website, skipped'})[c.state];

 const find=async()=>{setBusy(true);setError('');
  try{
   const companies=ready.slice(0,MAX_COMPANIES),limit=Math.max(1,Math.min(25,Number(perCompany)||5));
   const outcomes:CompanyOutcome[]=checks.filter(c=>c.state!=='blank'&&c.state!=='ready').map(c=>({company:c.company,domain:c.website,note:label(c)}));
   const byDomain=new Map<string,DomainResult>();
   for(let i=0;i<companies.length;i+=100){
    setProgress('Checking contacts we already have… '+Math.min(companies.length,i+100)+' / '+companies.length);
    const d=await json<{results:DomainResult[]}>('/api/domain-intel/batch',post({domains:companies.slice(i,i+100).map(c=>c.domain)}));
    for(const r of d.results)byDomain.set(r.website,r);
   }
   const ownIds:number[]=[],needSeamless:CompanyCheck[]=[];
   for(const c of companies){
    const r=byDomain.get(c.domain);
    if(r?.dnp){outcomes.push({company:c.company,domain:c.domain,note:'Do not prospect, skipped'});continue}
    const ids=(r?.contacts||[]).slice(0,limit).map(x=>x.id);
    if(ids.length){ownIds.push(...ids);outcomes.push({company:c.company,domain:c.domain,note:ids.length+' from COE Master'});continue}
    needSeamless.push(c);
   }
   const own:Cell[][]=[];
   for(let i=0;i<ownIds.length;i+=500){
    setProgress('Reading contacts we already have…');
    const d=await json<{rows:Record<string,string|number|null>[]}>('/api/domain-intel/export',post({contactIds:ownIds.slice(i,i+500),fields:COE_MASTER_EXPORT_FIELDS}));
    own.push(...d.rows.map(coeMasterToRaw));
   }
   let seamlessRows:Cell[][]=[],waiting=0,credits:number|null=null;
   if(needSeamless.length){
    try{
     setProgress('Finding contacts in Seamless for '+needSeamless.length+' companies…');
     let job=(await json<{job:ContactsJob}>('/api/coe-cleaner/contacts/start',post({clientId,companies:needSeamless.map(c=>({company:c.company,website:c.domain})),jobTitles:titles.split(',').map(t=>t.trim()).filter(Boolean),departments,seniorities,perCompany:limit}))).job;
     for(let i=0;i<120&&job.status==='RUNNING';i++){
      await new Promise(r=>setTimeout(r,5000));
      job=(await json<{job:ContactsJob}>('/api/coe-cleaner/contacts/status?job='+encodeURIComponent(job.jobId))).job;
      setProgress('Seamless: '+job.searched+' / '+job.companies+' companies searched · '+job.phase.toLowerCase());
     }
     if(job.status==='FAILED')throw Error(job.error||'Seamless lookup failed');
     if(job.status!=='READY')throw Error('Seamless is still working. Try again in a few minutes.');
     seamlessRows=job.rows;credits=job.creditsUsed;
     const counts=new Map(job.perCompany.map(p=>[p.domain,p.contacts]));
     for(const c of needSeamless)outcomes.push({company:c.company,domain:c.domain,note:(counts.get(c.domain)||0)+' from Seamless'});
    }catch(e){
     const code=(e as {code?:string}).code;
     waiting=needSeamless.length;
     for(const c of needSeamless)outcomes.push({company:c.company,domain:c.domain,note:code==='SEAMLESS_KEY_MISSING'?'No contacts yet; waiting for Seamless':'Seamless lookup failed: '+(e instanceof Error?e.message:'')});
    }
   }
   onReady({sheet:mergeContactRows(own,seamlessRows),outcomes,seamlessWaiting:waiting,creditsUsed:credits});
  }catch(e){setError(e instanceof Error?e.message:'Contact lookup failed')}
  finally{setBusy(false);setProgress('')}
 };

 const toggle=(list:string[],v:string,max:number)=>list.includes(v)?list.filter(x=>x!==v):list.length<max?[...list,v]:list;
 return <div className={panel}>
  <h3 className="font-semibold">Company list</h3>
  <p className="text-xs text-muted-foreground">Paste Company and Website columns from Excel or Google Sheets, or type them in. Rows without a website are marked red and wait: they are not looked up and cost nothing.</p>
  <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-xs flex-1 min-w-60">Paste cells<textarea className={field} rows={3} value={paste} onChange={e=>setPaste(e.target.value)} placeholder={'Harbor Pump Co\tharborpump.com'}/></label><button className={btn} type="button" disabled={!paste.trim()} onClick={addPaste}>Add pasted rows</button><button className={btn} type="button" onClick={()=>setSheet({...sheet,rows:[...sheet.rows,...blankCompanySheet(5).rows]})}>Add 5 rows</button></div>
  <div className="overflow-auto max-h-[420px] rounded-xl border border-border"><table className="min-w-full text-left text-xs" aria-label="Company list"><thead className="sticky top-0 bg-card"><tr><th className="p-2 border-b border-border">#</th><th className="p-2 border-b border-border">Company</th><th className="p-2 border-b border-border">Website</th><th className="p-2 border-b border-border">Status</th></tr></thead>
   <tbody>{checks.map(c=><tr key={c.row} className={'border-b border-border'+(['no-website','bad-website'].includes(c.state)?' bg-rose-50 dark:bg-rose-950/40':c.state==='duplicate'?' bg-amber-50 dark:bg-amber-950/30':'')}>
    <td className="p-2 text-muted-foreground">{c.row+1}</td>
    <td className="p-1"><input className={field+' w-full'} aria-label={'Company row '+(c.row+1)} value={String(sheet.rows[c.row][0])} onChange={e=>setSheet(setCell(sheet,c.row,0,e.target.value))}/></td>
    <td className="p-1"><input className={field+' w-full'+(['no-website','bad-website'].includes(c.state)?' border-rose-500':'')} aria-label={'Website row '+(c.row+1)} value={String(sheet.rows[c.row][1])} onChange={e=>setSheet(setCell(sheet,c.row,1,e.target.value))}/></td>
    <td className={'p-2 whitespace-nowrap'+(['no-website','bad-website'].includes(c.state)?' text-rose-700 font-semibold':'')}>{c.state==='ready'?c.domain:label(c)}</td></tr>)}</tbody></table></div>
  <p className="text-xs">{ready.length} ready · {checks.filter(c=>c.state==='no-website').length} without a website{ready.length>MAX_COMPANIES?' · only the first '+MAX_COMPANIES+' are looked up per run':''}</p>
  <div className="grid gap-3 sm:grid-cols-2">
   <label className="grid gap-1 text-xs">Job titles for Seamless (comma separated)<input className={field} value={titles} maxLength={600} onChange={e=>setTitles(e.target.value)} placeholder="Procurement Manager, Sourcing Manager"/></label>
   <label className="grid gap-1 text-xs">Contacts per company<input className={field} inputMode="numeric" value={perCompany} onChange={e=>setPerCompany(e.target.value.replace(/[^0-9]/g,'').slice(0,2))}/></label>
   <fieldset className="text-xs"><legend>Seniority (up to 5)</legend><div className="flex flex-wrap gap-2">{SENIORITIES.map(s=><label key={s} className="flex items-center gap-1"><input type="checkbox" checked={seniorities.includes(s)} onChange={()=>setSeniorities(l=>toggle(l,s,5))}/>{s}</label>)}</div></fieldset>
   <fieldset className="text-xs"><legend>Department</legend><div className="flex flex-wrap gap-2">{DEPARTMENTS.map(d=><label key={d} className="flex items-center gap-1"><input type="checkbox" checked={departments.includes(d)} onChange={()=>setDepartments(l=>toggle(l,d,11))}/>{d}</label>)}</div></fieldset>
  </div>
  <p className="text-xs text-muted-foreground">Contacts we already hold in COE Master come first. Seamless is used only for companies with none{seamless===false?' (Seamless is not connected yet, so those companies will wait)':''}. Anyone already in COE Master is skipped before Seamless is charged.</p>
  {error&&<p role="alert" className="ss-error">{error}</p>}{progress&&<p role="status" className="text-xs">{progress}</p>}
  <button className="ss-primary" type="button" disabled={busy||!ready.length} onClick={()=>void find()}><Search size={14}/>{busy?'Finding contacts…':'Find contacts'}</button>
 </div>;
}
