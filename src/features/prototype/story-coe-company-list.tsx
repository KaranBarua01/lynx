import {useEffect,useMemo,useRef,useState} from 'react';
import {Copy,Download,Search,X} from 'lucide-react';
import {getCampaignDetail} from '../operations/campaign-client';
import {parseCompanyPaste,blankCompanySheet,checkCompanies,coeMasterToRaw,mergeContactRows,setCell,companyIdLine,companySheetXlsx,storedSeamlessRows,waitingSeamlessJobs,COE_MASTER_EXPORT_FIELDS,CONTACT_RAW_HEADERS,type Sheet,type Cell,type CompanyCheck,type SavedSheet} from '../operations/coe-cleaner-model';

const btn='inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold disabled:opacity-40';
const field='rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground';
const panel='rounded-2xl border border-border bg-card p-4 min-w-0 space-y-3';
const SENIORITIES=['C-Level','VP','Director','Manager','Senior','Mid-Level','Entry Level','Other'];
const DEPARTMENTS=['Sales','Marketing','Engineering','Human Resources','Finance','IT','Operations','Support','Legal','Project Management','Other'];
const MAX_COMPANIES=200;
const AUTOSAVE_MS=1200;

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
export const getSavedSheet=(id:number)=>json<{sheet:SavedSheet}>('/api/coe-cleaner/sheets/get?id='+id).then(d=>d.sheet);
const rowsOf=(saved:SavedSheet|null):Sheet=>{
 if(!saved||!saved.companies.length)return blankCompanySheet();
 const rows=saved.companies.map(r=>[r[0]??'',r[1]??''] as Cell[]);
 return {...blankCompanySheet(),rows:[...rows,...blankCompanySheet(Math.max(0,5-rows.length)).rows]};
};
const filled=(sheet:Sheet)=>sheet.rows.filter(r=>String(r[0]).trim()||String(r[1]).trim()).map(r=>[String(r[0]),String(r[1])]);
const same=(a:string[][],b:string[][])=>JSON.stringify(a)===JSON.stringify(b.map(r=>[r[0]??'',r[1]??'']));

/** Saves a patch to the sheet. CHUCK bumps the version itself when Seamless work is
 * recorded, so a conflict is retried only when nobody else changed the companies. */
export async function saveSheetPatch(saved:SavedSheet,patch:Record<string,unknown>,lastCompanies:string[][]|null):Promise<SavedSheet>{
 try{return (await json<{sheet:SavedSheet}>('/api/coe-cleaner/sheets/save',post({sheetId:saved.sheetId,expectedVersion:saved.version,patch}))).sheet}
 catch(e){
  if((e as {status?:number}).status!==409)throw e;
  const latest=await getSavedSheet(saved.sheetId);
  if(lastCompanies&&!same(lastCompanies,latest.companies))throw Object.assign(Error('Someone else changed this sheet. Reload it to see their changes.'),{status:409});
  return (await json<{sheet:SavedSheet}>('/api/coe-cleaner/sheets/save',post({sheetId:latest.sheetId,expectedVersion:latest.version,patch}))).sheet;
 }
}

/** Company list to RAW contacts: contacts we already hold first (Domain Engine
 * over COE_MASTER, DNP respected), Seamless only for companies with none.
 * Rows without a website wait: no lookup and no Seamless spend. On a saved sheet,
 * every edit autosaves and websites already searched in Seamless are never paid for again. */
export function CompanyListContacts({clientId,campaignId,saved,onSaved,onReady}:{clientId:number;campaignId:string;saved:SavedSheet|null;onSaved:(s:SavedSheet)=>void;onReady:(r:Result)=>void}){
 const [sheet,setSheet]=useState<Sheet>(()=>rowsOf(saved)),[paste,setPaste]=useState(''),[name,setName]=useState(saved?.name||'');
 const [titles,setTitles]=useState(''),[departments,setDepartments]=useState<string[]>([]),[seniorities,setSeniorities]=useState<string[]>([]),[perCompany,setPerCompany]=useState('5');
 const [seamless,setSeamless]=useState<boolean|null>(null),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState('');
 const [saveState,setSaveState]=useState<'saved'|'saving'|'conflict'|'error'>('saved'),[savedAt,setSavedAt]=useState(saved?.updatedAt||'');
 const latest=useRef(saved),lastCompanies=useRef<string[][]>(saved?filled(rowsOf(saved)):[]),first=useRef(true);
 const readOnly=!!saved&&(!saved.canEdit||saved.archived);
 const checks=useMemo(()=>checkCompanies(sheet),[sheet]);
 const ready=checks.filter(c=>c.state==='ready');
 const idByDomain=useMemo(()=>{const m=new Map<string,number>();saved?.companyDomains?.forEach((d,i)=>{const id=saved.rowCompanyIds?.[i];if(d&&id)m.set(d,id)});return m},[saved]);
 const waiting=saved?waitingSeamlessJobs(saved):[];
 useEffect(()=>{latest.current=saved},[saved]);
 useEffect(()=>{json<{seamless:boolean}>('/api/coe-cleaner/contacts/availability').then(d=>setSeamless(d.seamless)).catch(()=>setSeamless(false))},[]);
 useEffect(()=>{if(!campaignId)return;const c=new AbortController();
  getCampaignDetail(campaignId,c.signal).then(d=>{const b=(d.campaign.payload.brief||{}) as {designations?:string[];buyerFunctions?:string[]};
   if(Array.isArray(b.designations)&&b.designations.length)setTitles(b.designations.join(', '));
   if(Array.isArray(b.buyerFunctions))setDepartments(b.buyerFunctions.filter(x=>DEPARTMENTS.includes(x)));
  }).catch(()=>{});return()=>c.abort()},[campaignId]);
 useEffect(()=>{
  if(first.current){first.current=false;return}
  if(!latest.current||readOnly||saveState==='conflict')return;
  const companies=filled(sheet),newName=name.trim();
  if(same(companies,lastCompanies.current)&&newName===latest.current.name)return;
  setSaveState('saving');
  const t=setTimeout(async()=>{
   const cur=latest.current;if(!cur)return;
   try{
    const patch:Record<string,unknown>={companies};if(newName&&newName!==cur.name)patch.name=newName;
    const next=await saveSheetPatch(cur,patch,lastCompanies.current);
    lastCompanies.current=companies;latest.current=next;onSaved(next);setSavedAt(next.updatedAt);setSaveState('saved');
   }catch(e){setSaveState((e as {status?:number}).status===409?'conflict':'error');setError(e instanceof Error?e.message:'Autosave failed')}
  },AUTOSAVE_MS);
  return()=>clearTimeout(t);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[sheet,name]);

 const addPaste=()=>{const p=parseCompanyPaste(paste);if(!p.rows.length)return;const kept=sheet.rows.filter(r=>String(r[0]).trim()||String(r[1]).trim());setSheet({...sheet,rows:[...kept,...p.rows]});setPaste('')};
 const label=(c:CompanyCheck)=>({ready:'',blank:'','no-website':'No website, skipped','bad-website':'Website not recognised, skipped',duplicate:'Duplicate website, skipped'})[c.state];
 const exportSheet=()=>{if(!saved)return;const blob=new Blob([companySheetXlsx(saved)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=(saved.name.replace(/[^A-Za-z0-9 _-]+/g,'').trim()||'company-sheet')+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};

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
   // Contacts this sheet already paid Seamless for, read before any new run is recorded.
   const before=saved?await getSavedSheet(saved.sheetId):null;
   const bought=before?storedSeamlessRows(before,new Set(needSeamless.map(c=>c.domain))):[];
   const boughtFor=new Map<string,number>();for(const r of Object.values(before?.seamless.results||{}))if(r.status==='READY')for(const p of r.perCompany)boughtFor.set(p.domain,(boughtFor.get(p.domain)||0)+p.contacts);
   let seamlessRows:Cell[][]=[],waitingCount=0,credits:number|null=null;
   if(needSeamless.length){
    try{
     setProgress('Finding contacts in Seamless for '+needSeamless.length+' companies…');
     const started=await json<{job:ContactsJob|null;alreadySearched?:string[]}>('/api/coe-cleaner/contacts/start',post({clientId,...(saved?{sheetId:saved.sheetId}:{}),companies:needSeamless.map(c=>({company:c.company,website:c.domain})),jobTitles:titles.split(',').map(t=>t.trim()).filter(Boolean),departments,seniorities,perCompany:limit}));
     const already=new Set(started.alreadySearched||[]);
     for(const c of needSeamless)if(already.has(c.domain))outcomes.push({company:c.company,domain:c.domain,note:boughtFor.has(c.domain)?(boughtFor.get(c.domain)||0)+' from Seamless (already bought for this sheet)':'Already sent to Seamless from this sheet; results not back yet'});
     let job=started.job;
     for(let i=0;job&&i<120&&job.status==='RUNNING';i++){
      await new Promise(r=>setTimeout(r,5000));
      job=(await json<{job:ContactsJob}>('/api/coe-cleaner/contacts/status?job='+encodeURIComponent(job.jobId))).job;
      setProgress('Seamless: '+job.searched+' / '+job.companies+' companies searched · '+job.phase.toLowerCase());
     }
     if(job){
      if(job.status==='FAILED')throw Error(job.error||'Seamless lookup failed');
      if(job.status!=='READY')throw Error('Seamless is still working. The results will be saved on this sheet; open it again in a few minutes.');
      seamlessRows=job.rows;credits=job.creditsUsed;
      const counts=new Map(job.perCompany.map(p=>[p.domain,p.contacts]));
      for(const c of needSeamless)if(!already.has(c.domain))outcomes.push({company:c.company,domain:c.domain,note:(counts.get(c.domain)||0)+' from Seamless'});
     }
    }catch(e){
     const code=(e as {code?:string}).code;
     const left=needSeamless.filter(c=>!outcomes.some(o=>o.domain===c.domain));
     waitingCount=left.length;
     for(const c of left)outcomes.push({company:c.company,domain:c.domain,note:code==='SEAMLESS_KEY_MISSING'?'No contacts yet; waiting for Seamless':'Seamless lookup failed: '+(e instanceof Error?e.message:'')});
    }
   }
   const merged=mergeContactRows(own,[...bought,...seamlessRows]);
   if(saved&&merged.rows.length){
    setProgress('Saving contacts to the sheet…');
    const cur=await getSavedSheet(saved.sheetId);
    const next=await saveSheetPatch(cur,{contacts:{headers:CONTACT_RAW_HEADERS,rows:merged.rows,outcomes,creditsUsed:credits}},null);
    latest.current=next;onSaved(next);
   }
   onReady({sheet:merged,outcomes,seamlessWaiting:waitingCount,creditsUsed:credits});
  }catch(e){setError(e instanceof Error?e.message:'Contact lookup failed')}
  finally{setBusy(false);setProgress('')}
 };

 const toggle=(list:string[],v:string,max:number)=>list.includes(v)?list.filter(x=>x!==v):list.length<max?[...list,v]:list;
 return <div className={panel}>
  {saved?<div className="ss-split"><div className="min-w-0 space-y-1">
    <label className="grid gap-1 text-xs">Sheet name<input className={field} aria-label="Sheet name" maxLength={120} value={name} disabled={readOnly} onChange={e=>setName(e.target.value)}/></label>
    <p className="text-sm font-semibold break-all" data-sheet-line>{companyIdLine(saved.name,saved.companyIds)}</p>
    <p className="text-xs text-muted-foreground">{saved.clientName} · #{saved.clientId}{saved.campaignId?' · '+saved.campaignId:''} · {readOnly?(saved.archived?'Archived (read only)':'Read only: only the creator, COE ATL/TL or a Super Admin can edit'):saveState==='saving'?'Saving…':saveState==='conflict'?'Not saved: someone else changed it':saveState==='error'?'Not saved':'Saved'+(savedAt?' '+new Date(savedAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):'')}</p>
   </div>
   <div className="flex flex-wrap gap-2"><button className={btn} type="button" onClick={()=>void navigator.clipboard?.writeText(companyIdLine(saved.name,saved.companyIds))}><Copy size={14}/>Copy line</button><button className={btn} type="button" onClick={exportSheet}><Download size={14}/>Export</button>{saveState==='conflict'&&<button className={btn} type="button" onClick={()=>void getSavedSheet(saved.sheetId).then(s=>{latest.current=s;lastCompanies.current=filled(rowsOf(s));setSheet(rowsOf(s));setName(s.name);onSaved(s);setSaveState('saved');setError('')})}>Reload</button>}</div>
  </div>:<h3 className="font-semibold">Company list</h3>}
  {waiting.length>0&&<p role="status" className="text-xs">Seamless is still finding contacts for {waiting.reduce((n,j)=>n+j.domains,0)} companies from this sheet. They are saved here when ready; nothing is charged twice.</p>}
  {saved?.contacts&&saved.contacts.rows.length>0&&<div className="flex flex-wrap items-center gap-2 text-xs"><span>{saved.contacts.rows.length} contacts saved on this sheet{saved.contacts.foundAt?' ('+new Date(saved.contacts.foundAt).toLocaleString()+')':''}.</span><button className={btn} type="button" onClick={()=>onReady({sheet:{name:'RAW_DATA',headers:saved.contacts!.headers,rows:saved.contacts!.rows},outcomes:saved.contacts!.outcomes,seamlessWaiting:0,creditsUsed:null})}>Use saved contacts</button></div>}
  {saved?.status==='CLEANED'&&<p className="text-xs">Cleaned{saved.cleanedWorkbookId?' · COE workbook #'+saved.cleanedWorkbookId:' · adding to the COE database…'}</p>}
  <p className="text-xs text-muted-foreground">Paste Company and Website columns from Excel or Google Sheets, or type them in. Rows without a website are marked red and wait: they are not looked up and cost nothing.</p>
  {!readOnly&&<div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-xs flex-1 min-w-60">Paste cells<textarea className={field} rows={3} value={paste} onChange={e=>setPaste(e.target.value)} placeholder={'Harbor Pump Co\tharborpump.com'}/></label><button className={btn} type="button" disabled={!paste.trim()} onClick={addPaste}>Add pasted rows</button><button className={btn} type="button" onClick={()=>setSheet({...sheet,rows:[...sheet.rows,...blankCompanySheet(5).rows]})}>Add 5 rows</button></div>}
  <div className="overflow-auto max-h-[420px] rounded-xl border border-border"><table className="min-w-full text-left text-xs" aria-label="Company list"><thead className="sticky top-0 bg-card"><tr><th className="p-2 border-b border-border">#</th>{saved&&<th className="p-2 border-b border-border">ID</th>}<th className="p-2 border-b border-border">Company</th><th className="p-2 border-b border-border">Website</th><th className="p-2 border-b border-border">Status</th>{!readOnly&&<th className="p-2 border-b border-border"><span className="sr-only">Remove</span></th>}</tr></thead>
   <tbody>{checks.map(c=><tr key={c.row} className={'border-b border-border'+(['no-website','bad-website'].includes(c.state)?' bg-rose-50 dark:bg-rose-950/40':c.state==='duplicate'?' bg-amber-50 dark:bg-amber-950/30':'')}>
    <td className="p-2 text-muted-foreground">{c.row+1}</td>
    {saved&&<td className="p-2 font-mono">{c.domain?idByDomain.get(c.domain)??'…':''}</td>}
    <td className="p-1"><input className={field+' w-full'} aria-label={'Company row '+(c.row+1)} disabled={readOnly} value={String(sheet.rows[c.row][0])} onChange={e=>setSheet(setCell(sheet,c.row,0,e.target.value))}/></td>
    <td className="p-1"><input className={field+' w-full'+(['no-website','bad-website'].includes(c.state)?' border-rose-500':'')} aria-label={'Website row '+(c.row+1)} disabled={readOnly} value={String(sheet.rows[c.row][1])} onChange={e=>setSheet(setCell(sheet,c.row,1,e.target.value))}/></td>
    <td className={'p-2 whitespace-nowrap'+(['no-website','bad-website'].includes(c.state)?' text-rose-700 font-semibold':'')}>{c.state==='ready'?c.domain:c.state==='duplicate'&&idByDomain.get(c.domain)?'Duplicate of ID '+idByDomain.get(c.domain)+', remove this row':label(c)}</td>
    {!readOnly&&<td className="p-1"><button className={btn+' px-2'} type="button" aria-label={'Remove row '+(c.row+1)} title={saved?'Remove from this sheet (the company ID stays in LYNX)':'Remove row'} disabled={c.state==='blank'} onClick={()=>setSheet({...sheet,rows:sheet.rows.filter((_,i)=>i!==c.row)})}><X size={12}/></button></td>}</tr>)}</tbody></table></div>
  <p className="text-xs">{ready.length} ready · {checks.filter(c=>c.state==='no-website').length} without a website{ready.length>MAX_COMPANIES?' · only the first '+MAX_COMPANIES+' are looked up per run':''}</p>
  {!readOnly&&<>
  <div className="grid gap-3 sm:grid-cols-2">
   <label className="grid gap-1 text-xs">Job titles for Seamless (comma separated)<input className={field} value={titles} maxLength={600} onChange={e=>setTitles(e.target.value)} placeholder="Procurement Manager, Sourcing Manager"/></label>
   <label className="grid gap-1 text-xs">Contacts per company<input className={field} inputMode="numeric" value={perCompany} onChange={e=>setPerCompany(e.target.value.replace(/[^0-9]/g,'').slice(0,2))}/></label>
   <fieldset className="text-xs"><legend>Seniority (up to 5)</legend><div className="flex flex-wrap gap-2">{SENIORITIES.map(s=><label key={s} className="flex items-center gap-1"><input type="checkbox" checked={seniorities.includes(s)} onChange={()=>setSeniorities(l=>toggle(l,s,5))}/>{s}</label>)}</div></fieldset>
   <fieldset className="text-xs"><legend>Department</legend><div className="flex flex-wrap gap-2">{DEPARTMENTS.map(d=><label key={d} className="flex items-center gap-1"><input type="checkbox" checked={departments.includes(d)} onChange={()=>setDepartments(l=>toggle(l,d,11))}/>{d}</label>)}</div></fieldset>
  </div>
  <p className="text-xs text-muted-foreground">Contacts we already hold in COE Master come first. Seamless is used only for companies with none{seamless===false?' (Seamless is not connected yet, so those companies will wait)':''}. Anyone already in COE Master is skipped before Seamless is charged{saved?', and a website already searched from this sheet is never charged again':''}.</p>
  </>}
  {error&&<p role="alert" className="ss-error">{error}</p>}{progress&&<p role="status" className="text-xs">{progress}</p>}
  {!readOnly&&<button className="ss-primary" type="button" disabled={busy||!ready.length||saveState==='saving'||saveState==='conflict'} onClick={()=>void find()}><Search size={14}/>{busy?'Finding contacts…':'Find contacts'}</button>}
 </div>;
}
