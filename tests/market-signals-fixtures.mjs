/** Invented editions for the Market Intelligence tests. Companies, facts and links are fictional. */
const signal=(key,company,industry,tier,more={})=>({candidate_key:key,change_hint:'unknown',change_note:'Made up.',category:'other',external_reference:null,
 subject:{company_name:company},location:{country:'US',region:null,place:null},industry,product:null,event_on:null,deadline:{date:null,basis:'not_stated',source_id:null},
 evidence:[],unknowns:['Everything here is invented.'],assessment:{tier,possible_needs:[],reason:'Made up.'},...more})
const source=(n,day)=>({source_id:'S'+n,publisher:'Example Gazette (made up)',url:'https://example.com/'+n,published_on:day,fact:'Made-up fact '+n+'.'})
const article=(id,section,headline,keys,paragraphs)=>({id,section,headline:'Made-up story: '+headline,deck:'An invented item for testing the reader.',signal_keys:keys,paragraphs,what_to_watch:'Nothing. This story is invented.'})

/** Three articles and five signals: a direct request with a date to confirm, two in one story, and one hiring post. */
export function madeUpEdition(day,runType='scheduled',change=()=>{}){
 const signals=[
  signal('a','Paper Gear Works','Paper gears','A',{category:'rfq_tender',external_reference:'MADE-UP-1',product:'Paper gear',deadline:{date:'2027-01-15',basis:'unverified_report',source_id:'S1'},evidence:[source(1,day)]}),
  signal('b','Cloud Valve Company','Cloud valves','B',{evidence:[source(2,day)]}),
  signal('c','Moon Castings','Moon castings','B',{change_hint:'late_capture',event_on:'2026-12-01',evidence:[source(3,day),source(4,day)]}),
  signal('d','Rain Tooling','Rain tooling','C',{evidence:[source(5,day)]}),
  signal('e','Paper Gear Works','Paper gears',null,{category:'hiring',evidence:[source(6,day)]})]
 const articles=[
  article('paper-gears','Lead story','a paper gear maker asks for suppliers',['a'],[{text:'Paper Gear Works is a fictional company. '.repeat(6).trim(),source_ids:['S1']},{text:'The same invented notice covers this paragraph.',source_ids:['S1']}]),
  article('cloud-and-moon','Factory investment','cloud valves and a foundry on the moon',['b','c'],[{text:'Cloud valves now ship in two colors.',source_ids:['S2']},{text:'A foundry opened on the moon.',source_ids:['S3','S4']}]),
  article('rain-and-hiring','Hiring','rain tooling, and a job for a gear counter',['d','e'],[{text:'Rain is now tooled.',source_ids:['S5']},{text:'A gear counter is wanted.',source_ids:['S6']}])]
 const edition={id:Number(day.replaceAll('-','')),date:day,edition_version:1,schema_version:'1.0',revision:1,run_type:runType,report_date:day,report_timezone:'Asia/Kolkata',prepared_on:day,lookback_hours:72,
  coverage:runType==='manual_test'?'partial':'complete',collection_note:'Made-up edition for tests. None of it is real news.',articles,signals}
 change(edition)
 const tier=t=>edition.signals.filter(s=>s.category!=='hiring'&&s.assessment.tier===t).length
 return {counts:{tier_a:tier('A'),tier_b:tier('B'),tier_c:tier('C'),hiring:edition.signals.filter(s=>s.category==='hiring').length},article_count:edition.articles.length,total_signals:edition.signals.length,...edition}
}
export const quiet=e=>{e.articles=[];e.signals=[];e.collection_note='Made-up note: nothing worth reporting.'}
export const rowOf=e=>({id:e.id,edition_date:e.date,revision:e.revision,run_type:e.run_type,coverage:e.coverage,lead_headline:e.articles[0]?.headline??null,article_count:e.article_count,total_signals:e.total_signals,...e.counts,published_at:e.date+' 06:53:52',updated_at:e.date+' 06:53:52'})

/** Behaves like the external Worker's reader, including hiding tests unless they are asked for. `fail` maps an id, or 'list', to a reason. */
export function archive(editions,fail={}){
 const calls=[]
 return {calls,
  async listEditions(options){calls.push(['list',options]);return fail.list?{ok:false,reason:fail.list}:{ok:true,editions:editions.filter(e=>options.includeTest||e.run_type!=='manual_test').map(rowOf)}},
  async getEdition(id,options){
   calls.push(['get',id,options])
   if(fail[id])return {ok:false,reason:fail[id]}
   const e=editions.find(x=>x.id===id&&(options.includeTest||x.run_type!=='manual_test'))
   return e?{ok:true,meta:rowOf(e),edition:e}:{ok:false,reason:'not_found'}
  }}
}
