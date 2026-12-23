import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {Building2,FileUp,History,ListPlus} from 'lucide-react';
import {ACCEPTED_CLEANER_FILES,companyListName,MAX_CONTACT_LIST_ROWS,acceptedCleanerFile,checkCompanies,coeMasterToRaw,COE_MASTER_EXPORT_FIELDS,CONTACT_RAW_HEADERS as H,normalizeDomain,parseCompanyPaste,readSheet,sheetNames,SOURCE_LABEL,type Cell,type CompanyCheck,type ContactList,type ContactListSummary,type Sheet,type SheetSummary} from '../operations/coe-cleaner-model';
import {checkEligibility,destinationKeys,detectMapping,mappedRows,rawDomains,REASON_LABEL,type Breakdown,type Checked} from '../operations/coe-add-contacts-model';
import {createSheet,getSavedSheet,listSheets} from './story-coe-lists';
import {Dialog} from './story-coe-ui';
import {getContactList,listContactLists} from './story-coe-contact-lists';
import {SeamlessStage,type SeamlessOutcome} from './story-coe-add-contacts-seamless';

const btn='cx-btn',field='cx-field';
const text=(v:Cell|undefined)=>String(v??'').trim();
type Source='company'|'previous'|'companies'|'file';
const SENIORITIES=['C-Level','VP','Director','Manager','Senior','Mid-Level','Entry Level','Other'];
export const DEPARTMENTS=['Sales','Marketing','Engineering','Human Resources','Finance','IT','Operations','Support','Legal','Project Management','Other'];
type Stage='source'|'input'|'sourcing'|'seamless'|'review'|'done';
export type AddResult={added:number;alreadyPresent:number};
type Review={rows:Cell[][];checked:Checked[];totals:Breakdown;failed:number;note:string};
export type Mode='ours-first'|'ours-only';
type DomainResult={website:string;dnp:boolean;contactCount:number;contacts:{id:number}[]};

async function json<T>(url:string,init?:RequestInit):Promise<T>{
 const r=await fetch(url,{cache:'no-store',credentials:'same-origin',...init});
 let d:{ok?:boolean;error?:string}&Record<string,unknown>={};try{d=await r.json()}catch{/* handled below */}
 if(!r.ok||d.ok===false)throw Error(typeof d.error==='string'&&d.error?d.error:'Request failed (HTTP '+r.status+')');
 return d as T;
}
const post=(body:unknown):RequestInit=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const col=(name:string)=>H.indexOf(name);

export async function domainFacts(domains:string[],onProgress:(s:string)=>void):Promise<Map<string,DomainResult>>{
 const out=new Map<string,DomainResult>();
 for(let i=0;i<domains.length;i+=100){
  onProgress('Checking companies with the Domain Engine… '+Math.min(domains.length,i+100)+' / '+domains.length);
  const d=await json<{results:DomainResult[]}>('/api/domain-intel/batch',post({domains:domains.slice(i,i+100)}));
  for(const r of d.results)out.set(r.website,r);
 }
 return out;
}
/** Review rows with the Cleaner's removal rules, DNP and the destination list applied. */
export async function review(clientId:number,rows:Cell[][],dest:Sheet,onProgress:(s:string)=>void,dnpKnown?:Set<string>):Promise<Omit<Review,'failed'|'note'>>{
 const emails=[...new Set(rows.map(r=>text(r[col('Email 1')]).toLowerCase()).filter(e=>e.includes('@')))];
 const qbo=new Set<string>(),wrongNumber=new Set<string>(),bounced=new Set<string>();
 for(let i=0;i<emails.length;i+=5000){
  onProgress('Checking QBO, wrong numbers and bounces… '+Math.min(emails.length,i+5000)+' / '+emails.length);
  const d=await json<{qbo:string[];wrongNumber:string[];bounced:string[]}>('/api/coe-cleaner/contact-lists/eligibility',post({clientId,emails:emails.slice(i,i+5000)}));
  d.qbo.forEach(e=>qbo.add(e));d.wrongNumber.forEach(e=>wrongNumber.add(e));d.bounced.forEach(e=>bounced.add(e));
 }
 let dnpDomains=dnpKnown;
 if(!dnpDomains){dnpDomains=new Set();for(const [site,r] of await domainFacts(rawDomains(rows),onProgress))if(r.dnp)dnpDomains.add(site)}
 const r=checkEligibility(rows,{qbo,wrongNumber,bounced,dnpDomains,destination:destinationKeys(dest)});
 return {rows,checked:r.rows,totals:r.totals};
}

export type CompanyPick={company:string;domain:string};
/** Our contacts (COE Master through the Domain Engine) for the chosen companies. DNP companies are skipped. */
export async function ourContacts(companies:CompanyPick[],perCompany:number|null,onProgress:(s:string)=>void){
 const facts=await domainFacts(companies.map(c=>c.domain),onProgress);
 const ids:number[]=[],need:CompanyPick[]=[],dnp=new Set<string>(),withOurs:CompanyPick[]=[];
 for(const c of companies){
  const r=facts.get(c.domain);
  if(r?.dnp){dnp.add(c.domain);continue}
  const found=(r?.contacts||[]).map(x=>x.id),take=perCompany?found.slice(0,perCompany):found;
  if(take.length){ids.push(...take);withOurs.push(c)}else need.push(c);
 }
 const rows:Cell[][]=[];
 for(let i=0;i<ids.length;i+=500){
  onProgress('Reading our contacts… '+Math.min(ids.length,i+500)+' / '+ids.length);
  const d=await json<{rows:Record<string,string|number|null>[]}>('/api/domain-intel/export',post({contactIds:ids.slice(i,i+500),fields:COE_MASTER_EXPORT_FIELDS}));
  rows.push(...d.rows.map(coeMasterToRaw));
 }
 return {rows,need,dnp,withOurs};
}

function Choice({icon,title,text:body,onClick}:{icon:ReactNode;title:string;text:string;onClick:()=>void}){
 return <button type="button" onClick={onClick}><span>{icon}</span>{title}<small>{body}</small></button>;
}
const Stats=({items,good,mark}:{items:readonly (readonly [string,ReactNode])[];good?:string;mark?:Record<`data-${string}`,string>})=><div className="cx-stats" {...mark}>{items.map(([k,v])=><div key={k} className={'cx-stat'+(k===good?' good':'')}><small>{k}</small><strong>{v}</strong></div>)}</div>;

/** The Add Contacts modal: four sources into one review, then an idempotent add to the list. */
export type AddContactsStart={companyListId:number;websites?:string[]};
export function AddContactsModal({list,sheet,onAdd,onClose,start,targeting}:{list:ContactList;sheet:Sheet;onAdd:(rows:Cell[][],linkCompanyLists:number[])=>AddResult;onClose:()=>void;
 /** Open on a company list, with only these websites ticked. */
 start?:AddContactsStart;
 /** Designations and departments from the campaign brief, offered as the Seamless filters. */
 targeting?:{titles:string[];departments:string[]}}){
 const [stage,setStage]=useState<Stage>('source'),[source,setSource]=useState<Source|null>(null),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState('');
 const [companyLists,setCompanyLists]=useState<SheetSummary[]>([]),[companyListId,setCompanyListId]=useState(''),[companies,setCompanies]=useState<CompanyCheck[]>([]),[picked,setPicked]=useState<Set<string>>(new Set()),[paste,setPaste]=useState('');
 const [previous,setPrevious]=useState<ContactListSummary[]>([]),[previousId,setPreviousId]=useState(''),[campaignFilter,setCampaignFilter]=useState('');
 const [file,setFile]=useState<File|null>(null),[bytes,setBytes]=useState<ArrayBuffer|null>(null),[sheetsIn,setSheetsIn]=useState<string[]>([]),[sheetName,setSheetName]=useState(''),[fileSheet,setFileSheet]=useState<Sheet|null>(null),[mapping,setMapping]=useState<number[]>([]);
 const [mode,setMode]=useState<Mode>('ours-first'),[perCompany,setPerCompany]=useState(''),[titles,setTitles]=useState(()=>(targeting?.titles||[]).join(', ')),[departments,setDepartments]=useState<string[]>(()=>targeting?.departments||[]),[seniorities,setSeniorities]=useState<string[]>([]);
 const [keepList,setKeepList]=useState(false),[keepName,setKeepName]=useState('');
 const [ours,setOurs]=useState<Awaited<ReturnType<typeof ourContacts>>|null>(null);
 const [result,setResult]=useState<Review|null>(null),[selected,setSelected]=useState<Set<number>>(new Set()),[added,setAdded]=useState<AddResult|null>(null);
 const [filterSource,setFilterSource]=useState(''),[filterState,setFilterState]=useState<'all'|'eligible'|'excluded'>('all'),[filterText,setFilterText]=useState(''),[filterTitle,setFilterTitle]=useState('');
 const [links,setLinks]=useState<number[]>([]);

 const run=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');try{await fn()}catch(e){setError(e instanceof Error?e.message:'Something went wrong')}finally{setBusy(false);setProgress('')}};
 const choose=(s:Source)=>{setSource(s);setStage('input');setError('');
  if(s==='company')void run(async()=>setCompanyLists((await listSheets(false)).filter(x=>x.clientId===list.clientId)));
  if(s==='previous')void run(async()=>setPrevious((await listContactLists({clientId:list.clientId})).filter(x=>x.listId!==list.listId)));
 };
 const setCompanyRows=(rows:Sheet)=>{const c=checkCompanies(rows).filter(x=>x.state!=='blank');setCompanies(c);setPicked(new Set(c.filter(x=>x.state==='ready').map(x=>x.website)))};
 const loadCompanyList=(id:string,only?:string[])=>{setCompanyListId(id);if(!id){setCompanies([]);return}
  void run(async()=>{const s=await getSavedSheet(Number(id));setCompanyRows({name:'COMPANIES',headers:['Company','Website'],rows:s.companies});
   if(only){const want=new Set(only.map(normalizeDomain));setPicked(p=>new Set([...p].filter(w=>want.has(normalizeDomain(w)))))}})};
 useEffect(()=>{if(!start)return;choose('company');loadCompanyList(String(start.companyListId),start.websites)},[]);// eslint-disable-line react-hooks/exhaustive-deps
 const flip=(all:string[],v:string,max:number)=>all.includes(v)?all.filter(x=>x!==v):all.length<max?[...all,v]:all;
 const chosenCompanies=()=>companies.filter(c=>c.state==='ready'&&picked.has(c.website)).map(c=>({company:c.company,domain:c.domain}));
 const limit=()=>{const n=Number(perCompany);return perCompany.trim()&&Number.isInteger(n)&&n>0?Math.min(n,50):null};

 const toReview=async(rows:Cell[][],extra:{failed?:number;note?:string;dnp?:Set<string>}={})=>{
  const r=await review(list.clientId,rows,sheet,setProgress,extra.dnp);
  setResult({...r,failed:extra.failed||0,note:extra.note||''});setSelected(new Set(r.checked.flatMap((c,i)=>c.eligible?[i]:[])));setStage('review');
 };
 const findOurs=()=>void run(async()=>{
  const chosen=chosenCompanies();if(!chosen.length)throw Error('Choose at least one company with a website.');
  if(source==='companies'&&keepList&&!companyListId){setProgress('Saving the company list…');
   const s=await createSheet({clientId:list.clientId,name:keepName.trim()||companyListName(list.clientName,''),campaignId:list.campaignId||undefined,headers:['Company','Website'],companies:chosen.map(c=>[c.company,c.domain])});setCompanyListId(String(s.sheetId));setLinks([s.sheetId])}
  const o=await ourContacts(chosen,limit(),setProgress);setOurs(o);
  if(source==='company'&&companyListId)setLinks([Number(companyListId)]);
  if(mode==='ours-only'||!o.need.length)await toReview(o.rows,{dnp:o.dnp,note:o.need.length?o.need.length+' companies have no contacts in our data (Seamless not used: Ours only).':''});
  else setStage('seamless');
 });
 const afterSeamless=(s:SeamlessOutcome)=>void run(async()=>{if(!ours)return;await toReview([...ours.rows,...s.rows],{dnp:ours.dnp,failed:s.failed,note:s.note})});
 const loadPrevious=()=>void run(async()=>{
  const l=await getContactList(Number(previousId));
  const m=detectMapping(l.headers),rows=mappedRows({name:'RAW_DATA',headers:l.headers,rows:l.rows.filter((_,i)=>!l.excluded.includes(i))},m,'Manual Entry');
  setLinks(l.sourceCompanyListIds);
  await toReview(rows,{note:'From "'+l.name+'". Each contact keeps its original source; "'+l.name+'" is not changed.'});
 });
 const pickFile=(f:File|null)=>{setFile(f);setFileSheet(null);setSheetsIn([]);if(!f)return;
  const bad=acceptedCleanerFile(f.name,f.size);if(bad){setError(bad);return}
  void run(async()=>{const b=await f.arrayBuffer();setBytes(b);const names=sheetNames(b,f.name);setSheetsIn(names);
   const score=(n:string)=>{try{return detectMapping(readSheet(b,f.name,n).headers).filter(i=>i>=0).length}catch{return -1}};
   openFileSheet(b,f.name,names.reduce((best,n)=>score(n)>score(best)?n:best,names[0]))});
 };
 const openFileSheet=(b:ArrayBuffer,name:string,sheetTitle:string)=>{setSheetName(sheetTitle);const s=readSheet(b,name,sheetTitle);setFileSheet(s);setMapping(detectMapping(s.headers))};
 const importFile=()=>void run(async()=>{if(!fileSheet)return;if(mapping[col('Email 1')]<0&&mapping[col('Contact Phone 1')]<0)throw Error('Map an email or a phone column.');
  await toReview(mappedRows(fileSheet,mapping),{note:'From '+file?.name+(sheetsIn.length>1?' · sheet "'+sheetName+'"':'')+'. Formulas and macros are not run; only cell values are read.'})});

 const shown=useMemo(()=>{if(!result)return [];const q=filterText.trim().toLowerCase();
  return result.rows.flatMap((r,i)=>{const c=result.checked[i];
   if(filterSource&&text(r[col('Source')])!==filterSource)return [];
   if(filterState==='eligible'&&!c.eligible)return [];if(filterState==='excluded'&&c.eligible)return [];
   if(filterTitle&&text(r[col('Title')]).toLowerCase()!==filterTitle)return [];
   if(q&&![r[col('Company Name')],r[col('Title')],r[col('First Name')],r[col('Last Name')],r[col('Email 1')]].some(v=>text(v).toLowerCase().includes(q)))return [];
   return [i]})},[result,filterSource,filterState,filterText,filterTitle]);
 const designations=useMemo(()=>{const m=new Map<string,[string,number]>();for(const r of result?.rows||[]){const t=text(r[col('Title')]);if(t){const e=m.get(t.toLowerCase());m.set(t.toLowerCase(),[e?.[0]||t,(e?.[1]||0)+1])}}return [...m].sort((a,b)=>b[1][1]-a[1][1]||a[1][0].localeCompare(b[1][0])).slice(0,200)},[result]);
 const sources=useMemo(()=>[...new Set((result?.rows||[]).map(r=>text(r[col('Source')])).filter(Boolean))],[result]);
 const add=()=>{if(!result||added)return;const rows=[...selected].sort((a,b)=>a-b).filter(i=>result.checked[i].eligible).map(i=>result.rows[i]);
  const r=onAdd(rows,links);setAdded(r);setStage('done')};
 const toggle=(i:number)=>setSelected(s=>{const n=new Set(s);if(n.has(i))n.delete(i);else n.add(i);return n});
 const t=result?.totals,room=Math.max(0,MAX_CONTACT_LIST_ROWS-sheet.rows.length),tooMany=selected.size>room;
 return <Dialog label="Add contacts" title="Add contacts" wide busy={busy} onClose={onClose} mark={{'data-add-contacts':''}} subtitle={<span data-destination>Adding to <strong>{list.name}</strong> · {list.clientName} · {sheet.rows.length.toLocaleString('en-IN')} contacts now</span>}>
  <div className="space-y-4">
   {stage!=='source'&&stage!=='done'&&<button className={btn} type="button" disabled={busy} onClick={()=>{setStage('source');setResult(null);setOurs(null);setError('');setCompanies([]);setCompanyListId('');setLinks([])}}>← Choose another source</button>}
   {error&&<p role="alert" className="cx-alert">{error}</p>}{progress&&<p role="status" className="text-xs">{progress}</p>}
   {stage==='source'&&<div className="cx-choices">
    <Choice icon={<ListPlus size={18}/>} title="From a company list" text="Pick companies from a saved company list, then find contacts: ours first, then Seamless." onClick={()=>choose('company')}/>
    <Choice icon={<History size={18}/>} title="From a previous contact list" text="Reuse contacts from another list for this client, with QBO, DNP and duplicate checks." onClick={()=>choose('previous')}/>
    <Choice icon={<Building2 size={18}/>} title="From new companies" text="Paste company names and websites, optionally save them as a company list, then find contacts." onClick={()=>choose('companies')}/>
    <Choice icon={<FileUp size={18}/>} title="From a file" text="Upload CSV or XLSX (Seamless exports, Cleaner files, research workbooks), map the columns, then check." onClick={()=>choose('file')}/>
   </div>}
   {stage==='input'&&(source==='company'||source==='companies')&&<div className="space-y-3">
    {source==='company'&&<label className="grid gap-1 text-xs max-w-md">Company list<select className={field} aria-label="Company list" value={companyListId} onChange={e=>loadCompanyList(e.target.value)}><option value="">Choose a company list</option>{companyLists.map(s=><option key={s.sheetId} value={s.sheetId}>{s.name} · {s.companyCount} companies</option>)}</select>{!busy&&!companyLists.length&&<small className="text-muted-foreground">No company lists for this client yet.</small>}</label>}
    {source==='companies'&&<div className="grid gap-2"><label className="grid gap-1 text-xs">Paste companies: one per line, company and website (tab or comma), or websites only<textarea className={field+' min-h-[110px] font-mono text-xs'} aria-label="Paste companies" value={paste} onChange={e=>setPaste(e.target.value)}/></label><div><button className={btn} type="button" disabled={!paste.trim()} onClick={()=>setCompanyRows(parseCompanyPaste(paste))}>Check companies</button></div></div>}
    {companies.length>0&&<><div className="flex flex-wrap items-center gap-2 text-xs"><strong>{picked.size} of {companies.filter(c=>c.state==='ready').length} companies chosen</strong><button className={btn} type="button" onClick={()=>setPicked(new Set(companies.filter(c=>c.state==='ready').map(c=>c.website)))}>Select all</button><button className={btn} type="button" onClick={()=>setPicked(new Set())}>Clear</button>{companies.some(c=>c.state!=='ready')&&<span className="text-muted-foreground">{companies.filter(c=>c.state!=='ready').length} skipped (no website, unrecognised website or duplicate)</span>}</div>
     <div className="cx-tablebox"><table className="cx-table" aria-label="Companies"><thead><tr><th></th><th>Company</th><th>Website</th><th>Check</th></tr></thead><tbody>{companies.map((c,i)=><tr key={i} ><td><input type="checkbox" aria-label={'Choose '+(c.company||c.website)} disabled={c.state!=='ready'} checked={picked.has(c.website)&&c.state==='ready'} onChange={()=>setPicked(p=>{const n=new Set(p);if(n.has(c.website))n.delete(c.website);else n.add(c.website);return n})}/></td><td>{c.company||'—'}</td><td>{c.domain||c.website||'—'}</td><td>{c.state==='ready'?'Ready':c.state==='no-website'?'No website':c.state==='bad-website'?'Website not recognised':'Duplicate website'}</td></tr>)}</tbody></table></div>
     <div><button className="ss-primary" type="button" disabled={busy||!picked.size} onClick={()=>setStage('sourcing')}>Next: how to find contacts →</button></div></>}
   </div>}
   {stage==='sourcing'&&<div className="space-y-3" data-sourcing>
    <fieldset className="grid gap-2 text-sm"><legend className="text-xs font-semibold">Where contacts come from</legend>
     <label className="flex items-center gap-2"><input type="radio" name="add-mode" checked={mode==='ours-first'} onChange={()=>setMode('ours-first')}/>Ours first, then Seamless <span className="text-xs text-muted-foreground">(recommended; Seamless only for companies with none of ours, after you confirm the credits)</span></label>
     <label className="flex items-center gap-2"><input type="radio" name="add-mode" checked={mode==='ours-only'} onChange={()=>setMode('ours-only')}/>Ours only <span className="text-xs text-muted-foreground">(no Seamless, no credits)</span></label>
    </fieldset>
    <div className="grid gap-3 sm:grid-cols-2">
     <label className="grid gap-1 text-xs">Contacts per company<input className={field} inputMode="numeric" placeholder="No limit" value={perCompany} onChange={e=>setPerCompany(e.target.value.replace(/[^0-9]/g,'').slice(0,2))}/><small className="text-muted-foreground">Blank means everyone matching (Seamless returns up to 50 per company).</small></label>
     {mode==='ours-first'&&<label className="grid gap-1 text-xs">Job titles for Seamless (comma separated)<input className={field} value={titles} placeholder="Procurement, Sourcing, Purchasing" onChange={e=>setTitles(e.target.value)}/></label>}
    </div>
    {mode==='ours-first'&&<div className="grid gap-3 sm:grid-cols-2 text-xs">
     <fieldset><legend className="font-semibold">Seniority for Seamless (up to 5, optional)</legend><div className="cx-chips mt-1">{SENIORITIES.map(x=><label key={x} className="cx-chip flex items-center gap-1"><input type="checkbox" checked={seniorities.includes(x)} onChange={()=>setSeniorities(l=>flip(l,x,5))}/>{x}</label>)}</div></fieldset>
     <fieldset><legend className="font-semibold">Department for Seamless (optional)</legend><div className="cx-chips mt-1">{DEPARTMENTS.map(x=><label key={x} className="cx-chip flex items-center gap-1"><input type="checkbox" checked={departments.includes(x)} onChange={()=>setDepartments(l=>flip(l,x,11))}/>{x}</label>)}</div></fieldset>
    </div>}
    {source==='companies'&&<div className="cx-aside"><label className="flex items-center gap-2"><input type="checkbox" checked={keepList} onChange={e=>setKeepList(e.target.checked)}/>Save these companies as a company list too</label>{keepList&&<label className="mt-2 grid gap-1">Company list name<input className={field} maxLength={120} value={keepName} placeholder={companyListName(list.clientName,'')} onChange={e=>setKeepName(e.target.value)}/></label>}</div>}
    <p className="text-xs text-muted-foreground">Checking our data is free. {mode==='ours-first'?'Nothing is spent in Seamless until you see the credit preview and confirm it.':'Seamless is not used.'}</p>
    <button className="ss-primary" type="button" disabled={busy} onClick={findOurs}>{busy?'Checking…':'Check our contacts →'}</button>
   </div>}
   {stage==='seamless'&&ours&&<SeamlessStage clientId={list.clientId} companyListId={companyListId?Number(companyListId):null} ours={{rows:ours.rows.length,companies:ours.withOurs.length,dnp:ours.dnp.size}} need={ours.need} perCompany={limit()} titles={titles.split(',').map(s=>s.trim()).filter(Boolean)} departments={departments} seniorities={seniorities} destination={list.name} onDone={afterSeamless} onSkip={()=>afterSeamless({rows:[],failed:0,note:ours.need.length+' companies with none of ours were not sent to Seamless.'})}/>}
   {stage==='input'&&source==='previous'&&<div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
    <label className="grid gap-1 text-xs">Campaign<select className={field} value={campaignFilter} onChange={e=>{setCampaignFilter(e.target.value);setPreviousId('')}}><option value="">All campaigns</option>{[...new Set(previous.map(p=>p.campaignId).filter(Boolean))].map(c=><option key={c!} value={c!}>{c}</option>)}</select></label>
    <label className="grid gap-1 text-xs">Previous contact list<select className={field} aria-label="Previous contact list" value={previousId} onChange={e=>setPreviousId(e.target.value)}><option value="">Choose a list</option>{previous.filter(p=>!campaignFilter||p.campaignId===campaignFilter).map(p=><option key={p.listId} value={p.listId}>{p.name} · {p.contactCount} contacts</option>)}</select></label>
    <button className="ss-primary" type="button" disabled={busy||!previousId} onClick={loadPrevious}>{busy?'Checking…':'Check eligibility →'}</button>
    {!busy&&!previous.length&&<p className="text-xs text-muted-foreground sm:col-span-3">No other contact lists for this client yet.</p>}
   </div>}
   {stage==='input'&&source==='file'&&<div className="space-y-3">
    <label className="grid gap-1 text-xs max-w-md">File (CSV or XLSX, up to 10 MB)<input className={field} type="file" aria-label="Contacts file" accept={ACCEPTED_CLEANER_FILES} onChange={e=>pickFile(e.target.files?.[0]||null)}/></label>
    {sheetsIn.length>1&&bytes&&file&&<label className="grid gap-1 text-xs max-w-md">Worksheet<select className={field} value={sheetName} onChange={e=>openFileSheet(bytes,file.name,e.target.value)}>{sheetsIn.map(n=><option key={n}>{n}</option>)}</select></label>}
    {fileSheet&&<><p className="text-xs"><strong>{fileSheet.rows.length} rows</strong> in "{fileSheet.name}". Check the columns below; unmapped fields stay blank.</p>
     <div className="grid gap-2 sm:grid-cols-4" data-mapping>{H.filter(h=>h!=='Source').map(h=><label key={h} className="grid gap-1 text-[11px]">{h}<select className={field+' py-1 text-xs'} value={mapping[col(h)]} onChange={e=>setMapping(m=>m.map((v,i)=>i===col(h)?Number(e.target.value):v))}><option value={-1}>—</option>{fileSheet.headers.map((x,i)=><option key={i} value={i}>{x||'Column '+(i+1)}</option>)}</select></label>)}</div>
     <button className="ss-primary" type="button" disabled={busy} onClick={importFile}>{busy?'Checking…':'Check contacts →'}</button></>}
   </div>}
   {stage==='review'&&result&&t&&<div className="space-y-3" data-review>
    <Stats mark={{'data-breakdown':''}} good="Eligible" items={[['Found',t.original],['QBO',t.qbo],['Do not prospect',t.dnp],['Already in list',t.duplicate],['Repeated',t.repeat],['Unreachable',t.unreachable],['Eligible',t.eligible]]}/>
    <p className="text-[11px] text-muted-foreground">Each contact is counted once, under its first reason. All reasons show on the row. QBO, wrong number and bounce use the Cleaner's own removal rules{result.failed?' · '+result.failed+' Seamless lookups failed':''}.{result.note?' '+result.note:''}</p>
    <div className="flex flex-wrap items-end gap-2">
     <input className={field+' py-1 text-xs'} aria-label="Filter contacts" placeholder="Company, name, title or email" value={filterText} onChange={e=>setFilterText(e.target.value)}/>
     <select className={field+' py-1 text-xs'} aria-label="Filter by source" value={filterSource} onChange={e=>setFilterSource(e.target.value)}><option value="">All sources</option>{sources.map(s=><option key={s} value={s}>{SOURCE_LABEL[s]||s}</option>)}</select>
     <select className={field+' py-1 text-xs'} aria-label="Filter by designation" value={filterTitle} onChange={e=>setFilterTitle(e.target.value)}><option value="">All designations</option>{designations.map(([k,[label,n]])=><option key={k} value={k}>{label} ({n})</option>)}</select>
     <select className={field+' py-1 text-xs'} aria-label="Filter by eligibility" value={filterState} onChange={e=>setFilterState(e.target.value as 'all')}><option value="all">All</option><option value="eligible">Eligible</option><option value="excluded">Excluded</option></select>
     <button className={btn} type="button" onClick={()=>setSelected(new Set(result.checked.flatMap((c,i)=>c.eligible?[i]:[])))}>Select all eligible</button>
     <button className={btn} type="button" onClick={()=>setSelected(s=>new Set([...s,...shown.filter(i=>result.checked[i].eligible)]))}>Select visible eligible</button>
     <button className={btn} type="button" onClick={()=>setSelected(new Set())}>Deselect all</button>
    </div>
    <div className="cx-tablebox"><table className="cx-table" aria-label="Contacts to add"><thead><tr>{['','Company','Name','Title','Email','Phone','Source','Eligibility'].map(h=><th key={h}>{h}</th>)}</tr></thead>
     <tbody>{shown.slice(0,1000).map(i=>{const r=result.rows[i],c=result.checked[i];return <tr key={i} className={c.eligible?undefined:'text-muted-foreground'}>
      <td><input type="checkbox" aria-label={'Select '+text(r[col('Email 1')])} disabled={!c.eligible} checked={selected.has(i)&&c.eligible} onChange={()=>toggle(i)}/></td>
      <td>{text(r[col('Company Name')])}</td><td className="whitespace-nowrap">{text(r[col('First Name')])} {text(r[col('Last Name')])}</td><td>{text(r[col('Title')])}</td><td>{text(r[col('Email 1')])}</td><td className="whitespace-nowrap">{text(r[col('Contact Phone 1')])}</td>
      <td className="whitespace-nowrap">{SOURCE_LABEL[text(r[col('Source')])]||text(r[col('Source')])}</td>
      <td>{c.eligible?'Eligible':'Excluded'}{c.reasons.length>0&&<span className="block text-[11px]">{c.reasons.map(x=>REASON_LABEL[x]).join(' · ')}</span>}</td></tr>})}</tbody></table>{shown.length>1000&&<p className="p-2 text-xs">Showing the first 1,000 of {shown.length}. Use the filters to narrow.</p>}</div>
    {tooMany&&<p role="alert" className="cx-alert" data-row-limit>A contact list holds up to {MAX_CONTACT_LIST_ROWS.toLocaleString()} rows. This list has {sheet.rows.length.toLocaleString()}, so select at most {room.toLocaleString()}, or start another list for the rest.</p>}
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs">{selected.size} selected · {shown.length} shown</span><button className="ss-primary" type="button" disabled={!selected.size||!!added||tooMany} onClick={add}>Add {selected.size} to "{list.name}"</button></div>
   </div>}
   {stage==='done'&&added&&result&&<div className="space-y-3" data-add-result>
    <Stats good="Added" items={[['Added',added.added],['Already present',added.alreadyPresent],['Excluded',result.totals.original-result.totals.eligible],['Failed',result.failed],['Remaining eligible',Math.max(0,result.totals.eligible-added.added-added.alreadyPresent)]]}/>
    <p className="text-xs">The list saves automatically. Check the new rows in the grid, then clean when it's ready.</p>
    <button className="ss-primary" type="button" onClick={onClose}>Done</button>
   </div>}
  </div>
 </Dialog>;
}
