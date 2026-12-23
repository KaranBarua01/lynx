import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {callOutcome,dispositionGroup,normalizeDisposition,DISPOSITION_GROUPS,CONNECTED_SQL} from '../../features/prototype/sagi-disposition-outcomes.ts'
import {datedRolesSql,datedLinesSql,periodBinds} from './dated-membership-sql.ts'
import {datedMembership,toDatedRoles,toDatedLines} from '../../features/prototype/dated-membership.ts'
import {OWN_PHONE_CALL_CREDITS,ownPhoneCalls} from '../../features/prototype/sagi-own-phone-calls.ts'
import {readFileSync} from 'node:fs'
import {ctToday} from './prototype.ts'
import {CallInsightsError,fetchCallInsights,forgetViews,recallView,rememberView,RETRY_WAITS_MS} from '../../features/prototype/call-insights-load.ts'
import {readSlots,unpackMinutes,slotToCallRow} from '../../features/prototype/sagi-call-slots.ts'
import {handleCallInsights,MAX_RANGE_DAYS,rangeScope,sdrSelfScope,busiestMinuteSql,contactsSql,clearCallSources,resolveFocus,focusOptions,utcStamp,slotSql,minutesSql,freshnessSql,workspaceSql,employeeSql,datedDirectorySql,datedHierarchySql,CALL_INSIGHTS_PATH} from './call-insights-api.ts'
import {managementScope} from '../../features/prototype/story-sdr-management-model.ts'
import {buildCallInsights,shiftDay,busiestMinuteWindows,withBusiestMinutes,CALL_INSIGHTS_SCHEMA,teamAverage,teamCallerNames,dayRange,ctDayOf,hourOfDayLabel,istHourOfDayKey,chicagoDayWindow,istClock,ctClock,istHourKey,istHourLabel,normalizeCallerName,employeeNameIndex,BURST_CALLS_PER_MINUTE} from '../../features/prototype/call-insights-model.ts'

const PRIVATE=['contact_number','contact_email','contact_name','call_notes','call_recording_url','superagi_number','provider_user_id','cost_incurred']
const callLogs="CREATE TABLE sagi_call_logs(workspace_label TEXT NOT NULL,sagi_call_id TEXT NOT NULL,client_account TEXT,sdr_name TEXT,started_at_utc TEXT NOT NULL,call_date_local TEXT NOT NULL,call_hour_local INTEGER NOT NULL,call_timezone TEXT NOT NULL,direction TEXT NOT NULL,disposition TEXT NOT NULL DEFAULT 'Unknown',call_status TEXT,duration_seconds INTEGER,source_updated_at_utc TEXT,ingested_at_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,last_seen_at_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,provider_user_id TEXT,provider_workspace_id TEXT,superagi_number TEXT,superagi_number_name TEXT,cost_incurred REAL,contact_number TEXT,contact_email TEXT,contact_name TEXT,call_notes TEXT,call_recording_url TEXT,PRIMARY KEY(workspace_label,sagi_call_id))"

test('every SAGI query names explicit non-private columns',()=>{
 for(const sql of [slotSql,minutesSql,busiestMinuteSql,freshnessSql,workspaceSql,employeeSql]){
  assert.doesNotMatch(sql,/SELECT\s+(\w+\.)?\*/i,'No SELECT * on SAGI tables')
  for(const column of PRIVATE)assert.ok(!sql.includes(column),column+' must never be read by call insights')
 }
})

test('US Central day window follows daylight time and stored UTC dates',()=>{
 assert.deepEqual(chicagoDayWindow('2026-12-17'),{fromUtc:'2026-12-17T06:00:00.000Z',toUtc:'2026-12-18T06:00:00.000Z',utcDates:['2026-12-17','2026-12-18']})
 assert.deepEqual(chicagoDayWindow('2026-07-01'),{fromUtc:'2026-07-01T05:00:00.000Z',toUtc:'2026-07-02T05:00:00.000Z',utcDates:['2026-07-01','2026-07-02']})
 const fallBack=chicagoDayWindow('2026-11-01');assert.equal(fallBack.fromUtc,'2026-11-01T05:00:00.000Z');assert.equal(fallBack.toUtc,'2026-11-02T06:00:00.000Z')
 assert.equal(istClock('2026-12-17T14:11'),'7:41 PM');assert.equal(ctClock('2026-12-17T14:11'),'8:11 AM')
 assert.equal(istClock('2026-12-17T18:35'),'12:05 AM');assert.equal(istClock('2026-12-17T06:29'),'11:59 AM')
 assert.equal(ctClock('2026-07-01T13:05'),'8:05 AM');assert.equal(istClock('2026-07-01T13:05'),'6:35 PM')
 assert.equal(istHourLabel(istHourKey('2026-12-17T18:35')),'12 AM');assert.ok(istHourKey('2026-12-17T18:35')>istHourKey('2026-12-17T18:25'),'IST hours sort across midnight')
 assert.equal(normalizeCallerName('  Ojas   SINGH '),'ojas singh')
})

test('caller names match exactly after case, spacing and punctuation only, never fuzzily',()=>{
 for(const [sagi,employee] of [['Amal Sudhir','Amal sudhir'],['  amal   SUDHIR ','Amal sudhir'],['K. Ravi','K Ravi'],["D'Souza Anil",'DSouza Anil'],['Jean-Luc_Roy,','Jean Luc Roy']])assert.equal(normalizeCallerName(sagi),normalizeCallerName(employee),sagi)
 for(const [sagi,employee] of [['Saranya Ch','CH Saranya'],['Prarthana S','Prarthana Santhosh'],['Jeet Kumar','Jeetender Kumar'],['Harshvardhan Jadhav','Harshvardhan Sunil Jadhav']])assert.notEqual(normalizeCallerName(sagi),normalizeCallerName(employee),sagi)
 const result=buildCallInsights({day:'2026-12-16',level:'ATL',rows:[{sdr_name:'Amal Sudhir',minute_utc:'2026-12-16T14:00',direction:'outbound',calls:4,connected:2,conversations:1,talk_seconds:70,talk_unknown:0,status_unknown:0}],inbound:[],workspaces:[],employees:[{user_id:1114,names:['Amal sudhir']}],team:[{id:1114,name:'Amal sudhir',atlId:2,atlName:'Ana'}],teamAtls:[2]})
 assert.equal(result.team.calls,4);assert.equal(result.sdrs[0].matched,true)
})

/** The two source queries, as the API runs them. */
function readCalls(sql,dates,from,to,filter=null){
 const ws=filter?JSON.stringify([...filter]):null
 return {...readSlots(sql.prepare(slotSql).all(dates,from,to)),minuteCounts:unpackMinutes(sql.prepare(minutesSql).all(dates,from,to,ws,ws??'[]'))}
}
function fixtureDb(){
 const sql=new DatabaseSync(':memory:');sql.exec(callLogs)
 const insert=sql.prepare("INSERT INTO sagi_call_logs(workspace_label,sagi_call_id,sdr_name,started_at_utc,call_date_local,call_hour_local,call_timezone,direction,call_status,duration_seconds,contact_number,contact_email,call_recording_url) VALUES(?,?,?,?,?,?,'UTC',?,?,?,'+15550100','buyer@example.test','https://recording.example.test/x')")
 let n=0
 const call=(ws,name,at,direction,status,duration)=>insert.run(ws,String(++n),name,at,at.slice(0,10),Number(at.slice(11,13)),direction,status,duration)
 for(let i=0;i<7;i++)call('W1','Asha Rao','2026-12-17T14:11:'+String(i*5).padStart(2,'0')+'.000Z','outbound','no-answer',0)
 call('W1','Asha Rao','2026-12-17T15:02:00.000Z','outbound','completed',45)
 call('W1','asha  rao','2026-12-17T15:20:00.000Z','outbound','completed',12)
 call('W1','Asha Rao','2026-12-17T15:30:00.000Z','outbound','voicemail',20)
 call('W2','Ben Ode','2026-12-17T14:11:30.000Z','outbound','completed',120)
 call('W2','Other Team','2026-12-17T16:00:00.000Z','outbound','completed',40)
 call('W2','Typo Name','2026-12-17T16:01:00.000Z','outbound','completed',31)
 call('W2','Logan Roliff','2026-12-17T16:02:00.000Z','outbound','completed',90)
 call('W1','Unassigned','2026-12-17T17:00:00.000Z','inbound','no-answer',0)
 call('W3','Unassigned','2026-12-17T17:05:00.000Z','inbound','busy',0)
 call('W1','Asha Rao','2026-12-17T17:10:00.000Z','inbound','completed',60)
 call('W1','Asha Rao','2026-12-17T05:59:59.000Z','outbound','completed',300) // previous Central day
 call('W1','Asha Rao','2026-12-18T06:00:00.000Z','outbound','completed',300) // next Central day
 return sql
}

test('SQL aggregates the Central day and the model attributes, reconciles and flags bursts',()=>{
 const sql=fixtureDb();try{
  const w=chicagoDayWindow('2026-12-17'),dates=JSON.stringify(w.utcDates)
  const {rows,inbound,minuteCounts}=readCalls(sql,dates,w.fromUtc,w.toUtc)
  for(const r of rows)for(const k of Object.keys(r))assert.ok(!PRIVATE.includes(k))
  const result=buildCallInsights({day:'2026-12-17',level:'TL',rows,minuteCounts,inbound,
   workspaces:[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:2},{workspace_label:'W2',client_id:32,client_name:'Beta',atl_id:9}],
   employees:[{user_id:1,names:['Asha Rao']},{user_id:4,names:['Ben O.','Ben Ode']},{user_id:5,names:['Other Team']},{user_id:6,names:['Missing SDR']}],
   team:[{id:1,name:'Asha Rao',atlId:2,atlName:'Ana'},{id:4,name:'Ben O.',atlId:2,atlName:'Ana'},{id:6,name:'Missing SDR',atlId:2,atlName:'Ana'}],teamAtls:[2]})
  assert.equal(result.reconciliation.total,17)
  assert.deepEqual({...result.reconciliation},{total:17,team:12,otherEmployees:1,unattributed:1,unattributedNames:1,ambiguous:0,noAgent:2,excludedNonSdr:1})
  // Fixture dispositions are 'Unknown' (blank): only blank calls of 45 s or more connect; none runs over 2 min.
  assert.equal(result.team.calls,12);assert.equal(result.team.connected,3);assert.equal(result.team.conversations,0);assert.equal(result.team.talkSeconds,45+60+120)
  assert.equal(result.team.answered,4);assert.equal(result.team.blank,12);assert.equal(result.team.wrongNumbers,0);assert.equal(result.team.unclassified,0)
  const asha=result.sdrs.find(s=>s.id===1)
  assert.equal(asha.calls,11);assert.equal(asha.inbound,1);assert.deepEqual([asha.busiestMinute.calls,asha.busiestMinute.ist,asha.busiestMinute.ct,asha.busiestMinute.day],[7,'7:41 PM','8:11 AM','2026-12-17']);assert.deepEqual([asha.busiestHour.calls,asha.busiestHour.ist],[7,'7 PM – 8 PM']);assert.equal(asha.burstMinutes,1);assert.ok(7>BURST_CALLS_PER_MINUTE)
  assert.deepEqual(asha.firstCall,{ist:'7:41 PM',ct:'8:11 AM',day:'2026-12-17'});assert.deepEqual(asha.lastCall,{ist:'10:40 PM',ct:'11:10 AM',day:'2026-12-17'});assert.equal(asha.activeHours,4);assert.equal(asha.callsPerActiveHour,2.8)
  assert.deepEqual(asha.clients.map(c=>[c.name,c.calls]),[['Alpha',11]])
  const missing=result.sdrs.find(s=>s.id===6);assert.equal(missing.matched,false);assert.equal(missing.callsPerActiveHour,null);assert.equal(missing.busiestMinute,null);assert.equal(missing.busiestHour,null)
  assert.deepEqual(result.team.peakMinute,{key:'2026-12-17T14:11',ist:'7:41 PM',ct:'8:11 AM',day:'2026-12-17',calls:7,sdrId:1,sdrName:'Asha Rao'})
  assert.equal(result.minutes.find(m=>m.key==='2026-12-17T14:11').calls,8,'the minute chart still totals every SDR')
  assert.deepEqual([result.team.peakHour.ist,result.team.peakHour.calls,result.team.peakHour.sdrName],['7 PM – 8 PM',7,'Asha Rao']);assert.equal(result.team.burstMinutes,1)
  assert.deepEqual(result.hours.map(h=>[h.label,h.calls]),[['7 PM',8],['8 PM',2],['9 PM',1],['10 PM',1]])
  assert.deepEqual(result.grid.hours.map(h=>h.label),['7 PM','8 PM','9 PM','10 PM'])
  assert.deepEqual(result.grid.sdrs.find(r=>r.id===1).cells,[[7,0],[2,1],[1,0],[1,1]])
  assert.deepEqual(result.clients.map(c=>[c.name,c.calls,c.sdrs]),[['Alpha',11,1],['Beta',1,1]])
  assert.equal(result.unattributed.calls,1);assert.equal(result.unattributed.conversations,0)
  assert.deepEqual(result.missedInbound,{org:2,orgInbound:3,team:1,workspaces:[{workspace:'W1',clientId:31,client:'Alpha',missed:1,inbound:2}],unmappedWorkspaces:1})
 }finally{sql.close()}
})

test('names shared by several employees are never attributed',()=>{
 const result=buildCallInsights({day:'2026-12-17',level:'TL',rows:[{sdr_name:'Sam Lee',minute_utc:'2026-12-17T14:00',direction:'outbound',calls:3,connected:1,conversations:0,talk_seconds:10,talk_unknown:0,status_unknown:0}],inbound:[],workspaces:[],employees:[{user_id:1,names:['Sam Lee']},{user_id:2,names:['sam lee']}],team:[{id:1,name:'Sam Lee',atlId:null,atlName:null}],teamAtls:[]})
 assert.equal(result.reconciliation.ambiguous,3);assert.equal(result.reconciliation.unattributed,3);assert.equal(result.team.calls,0);assert.equal(result.sdrs[0].matched,false);assert.equal(result.missedInbound.team,null)
})

const get=(query='',headers={})=>new Request('https://lynx.example.test'+CALL_INSIGHTS_PATH+query,{headers})
test('call insights is a GET-only, same-site, signed-in endpoint with a strict query',async()=>{
 assert.equal((await handleCallInsights(new Request('https://lynx.example.test'+CALL_INSIGHTS_PATH,{method:'POST'}),{})).status,405)
 assert.equal((await handleCallInsights(get('',{'Sec-Fetch-Site':'cross-site'}),{})).status,403)
 assert.equal((await handleCallInsights(get('?sdr=1'),{})).status,400)
 assert.equal((await handleCallInsights(get('?day=2026-12-17&day=2026-12-18'),{})).status,400)
 const anonymous=await handleCallInsights(get('?day=2026-12-17'),{});assert.equal(anonymous.status,401);assert.equal(anonymous.headers.get('Cache-Control'),'private, no-store')
 assert.equal((await handleCallInsights(new Request('https://lynx.example.test/api/lynx-call-insights/x'),{})).status,404)
})
test('sync timestamps are returned as unambiguous UTC',()=>{
 assert.equal(utcStamp('2026-12-18 11:09:14'),'2026-12-18T11:09:14Z')
 assert.equal(utcStamp('2026-12-18T07:10:51.000Z'),'2026-12-18T07:10:51.000Z')
 assert.equal(utcStamp(null),null)
})

test('ATL view carries only its own SDRs and its own clients, never org-wide or unattributed calls',()=>{
 const sql=fixtureDb();try{
  const w=chicagoDayWindow('2026-12-17'),dates=JSON.stringify(w.utcDates)
  const {rows,inbound,minuteCounts}=readCalls(sql,dates,w.fromUtc,w.toUtc)
  const result=buildCallInsights({day:'2026-12-17',level:'ATL',rows,minuteCounts,inbound,
   workspaces:[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:2},{workspace_label:'W2',client_id:32,client_name:'Beta',atl_id:9}],
   employees:[{user_id:1,names:['Asha Rao']},{user_id:4,names:['Ben Ode']},{user_id:5,names:['Other Team']}],
   team:[{id:1,name:'Asha Rao',atlId:2,atlName:'Ana'}],teamAtls:[2]})
  assert.equal(result.level,'ATL')
  assert.equal(result.reconciliation,null);assert.equal(result.unattributed,null)
  assert.equal(result.missedInbound.org,null);assert.equal(result.missedInbound.orgInbound,null);assert.equal(result.missedInbound.unmappedWorkspaces,null)
  assert.deepEqual(result.missedInbound.workspaces.map(x=>x.workspace),['W1']);assert.equal(result.missedInbound.team,1)
  assert.equal(result.team.calls,11);assert.deepEqual(result.sdrs.map(s=>s.id),[1])
  assert.equal(result.hours.reduce((n,h)=>n+h.calls,0),11);assert.equal(result.minutes.reduce((n,m)=>n+m.calls,0),11)
  assert.deepEqual(result.team.peakMinute,{key:'2026-12-17T14:11',ist:'7:41 PM',ct:'8:11 AM',day:'2026-12-17',calls:7,sdrId:1,sdrName:'Asha Rao'})
  const body=JSON.stringify(result)
  for(const outsider of ['Ben Ode','Other Team','Typo Name','Logan Roliff','Beta','W2','W3'])assert.ok(!body.includes(outsider),outsider+' must not reach the ATL view')
 }finally{sql.close()}
})

const migration=readFileSync(new URL('../../../operations/schema-plans/user-registry-sagi-caller-name-20261218.sql',import.meta.url),'utf8')
const rollback=readFileSync(new URL('../../../operations/schema-plans/user-registry-sagi-caller-name-20261218-rollback.sql',import.meta.url),'utf8')
test('SAGI caller name column is additive, filled for confirmed employees and reversible',()=>{
 const sql=new DatabaseSync(':memory:');try{
  sql.exec("CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY,slack_member_id TEXT NOT NULL UNIQUE,display_name TEXT); CREATE TABLE org_people(member_id TEXT,name TEXT); INSERT INTO user_registry VALUES(1043,'U1','Muksidul I'),(1031,'U2','Jeetender Kumar'),(1182,'U3','Prarthana Santhosh'),(1006,'U4','Tanishqa Chaurasia'),(1028,'U5','Somnath Ramchandra Patil'),(1114,'U6','Amal sudhir'); INSERT INTO org_people VALUES('U1','Muksidul I')")
  sql.exec(migration)
  const rows=sql.prepare(employeeSql).all()
  assert.deepEqual(Object.fromEntries(rows.map(r=>[r.user_id,r.sagi_caller_name])),{1006:'Tanishqa C',1028:'Somnath Patil',1031:'Jeet Kumar',1043:'MUKSIDUL ISLAM',1114:null,1182:'Prarthana S'})
  assert.throws(()=>sql.exec("UPDATE user_registry SET sagi_caller_name=' padded ' WHERE user_id=1114"),/CHECK/)
  sql.exec(rollback)
  assert.ok(!sql.prepare("SELECT name FROM pragma_table_info('user_registry')").all().some(c=>c.name==='sagi_caller_name'))
  assert.equal(sql.prepare('SELECT count(*) n FROM user_registry').get().n,6)
 }finally{sql.close()}
})

test('a confirmed SAGI caller name attributes calls only when it maps to exactly one employee',()=>{
 const row=(name,calls)=>({sdr_name:name,minute_utc:'2026-12-17T14:00',direction:'outbound',calls,connected:0,conversations:0,talk_seconds:0,talk_unknown:0,status_unknown:0})
 const team=[{id:1043,name:'Muksidul I',atlId:2,atlName:'Ana'},{id:1031,name:'Jeetender Kumar',atlId:2,atlName:'Ana'}]
 const mapped=buildCallInsights({day:'2026-12-17',level:'TL',rows:[row('MUKSIDUL ISLAM',5),row('jeet  kumar',3),row('Muksidul Islam.',2)],inbound:[],workspaces:[],employees:[{user_id:1043,names:['Muksidul I','MUKSIDUL ISLAM']},{user_id:1031,names:['Jeetender Kumar','Jeet Kumar']}],team,teamAtls:[2]})
 assert.equal(mapped.team.calls,10);assert.deepEqual(mapped.sdrs.map(s=>[s.id,s.calls]),[[1043,7],[1031,3]]);assert.equal(mapped.reconciliation.unattributed,0)
 const shared=buildCallInsights({day:'2026-12-17',level:'TL',rows:[row('Jeet Kumar',4)],inbound:[],workspaces:[],employees:[{user_id:1031,names:['Jeetender Kumar','Jeet Kumar']},{user_id:1099,names:['Jeet Kumar']}],team,teamAtls:[2]})
 assert.equal(shared.team.calls,0);assert.equal(shared.reconciliation.ambiguous,4);assert.equal(shared.sdrs.find(s=>s.id===1031).matched,false)
 const partial=buildCallInsights({day:'2026-12-17',level:'TL',rows:[row('Jeet',4),row('Muksidul',1)],inbound:[],workspaces:[],employees:[{user_id:1043,names:['Muksidul I','MUKSIDUL ISLAM']},{user_id:1031,names:['Jeetender Kumar','Jeet Kumar']}],team,teamAtls:[2]})
 assert.equal(partial.team.calls,0);assert.equal(partial.reconciliation.unattributed,5)
})

const deptScope={atls:[2,9],sdrs:[1,4],ids:[3,2,9,1,4],sdrAtl:{'1':2,'4':9}},clusterScope={atls:[2],sdrs:[1],ids:[2,1],sdrAtl:{'1':2}}
const staffName=id=>({1:'Asha Rao',2:'Ana',3:'Tara',4:'Ben Ode',9:'Ira'})[id]??null
test('call activity selections stay inside the verified TL department or ATL cluster',()=>{
 assert.deepEqual(resolveFocus(null,'TL',deptScope,staffName).team.map(m=>m.id),[1,4])
 const cluster=resolveFocus('atl:2','TL',deptScope,staffName);assert.equal(cluster.level,'ATL');assert.deepEqual(cluster.team.map(m=>m.id),[1]);assert.deepEqual(cluster.teamAtls,[2]);assert.deepEqual(cluster.focus,{type:'atl',id:2,name:'Ana'})
 const sdr=resolveFocus('sdr:4','TL',deptScope,staffName);assert.equal(sdr.level,'SDR');assert.deepEqual(sdr.team,[{id:4,name:'Ben Ode',atlId:9,atlName:'Ira'}]);assert.deepEqual(sdr.teamAtls,[])
 for(const bad of ['atl:99','sdr:55','sdr:2','atl:1','team:2','atl:2 ','sdr:-4','sdr:04','sdr:1&x'])assert.equal(resolveFocus(bad,'TL',deptScope,staffName),null,bad)
 assert.equal(resolveFocus(null,'ATL',clusterScope,staffName).focus.type,'cluster')
 assert.deepEqual(resolveFocus('sdr:1','ATL',clusterScope,staffName).team.map(m=>m.id),[1])
 for(const bad of ['atl:2','atl:9','sdr:4'])assert.equal(resolveFocus(bad,'ATL',clusterScope,staffName),null,bad)
 assert.deepEqual(focusOptions('ATL',clusterScope,staffName),{atls:[],sdrs:[{id:1,name:'Asha Rao',atlId:2}],clients:[]})
 assert.deepEqual(focusOptions('TL',deptScope,staffName).atls,[{id:2,name:'Ana',sdrs:1},{id:9,name:'Ira',sdrs:1}])
})

test('a selected cluster or SDR never carries another cluster or SDR’s calls',()=>{
 const sql=fixtureDb();try{
  const w=chicagoDayWindow('2026-12-17'),dates=JSON.stringify(w.utcDates)
  const {rows,inbound,minuteCounts}=readCalls(sql,dates,w.fromUtc,w.toUtc)
  const workspaces=[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:2},{workspace_label:'W2',client_id:32,client_name:'Beta',atl_id:9}]
  const employees=[{user_id:1,names:['Asha Rao']},{user_id:4,names:['Ben Ode']},{user_id:5,names:['Other Team']}]
  const view=focus=>{const s=resolveFocus(focus,'TL',deptScope,staffName);return buildCallInsights({day:'2026-12-17',level:s.level,rows,minuteCounts,inbound,workspaces,employees,team:s.team,teamAtls:s.teamAtls})}
  const ana=view('atl:2'),anaBody=JSON.stringify(ana)
  assert.equal(ana.team.calls,11);assert.equal(ana.reconciliation,null);assert.deepEqual(ana.missedInbound.workspaces.map(x=>x.workspace),['W1'])
  for(const outsider of ['Ben Ode','Ira','Beta','W2','Other Team','Typo Name','Logan Roliff'])assert.ok(!anaBody.includes(outsider),outsider)
  const ben=view('sdr:4'),benBody=JSON.stringify(ben)
  assert.equal(ben.level,'SDR');assert.equal(ben.team.calls,1);assert.deepEqual(ben.hours.map(h=>[h.label,h.calls]),[['7 PM',1]]);assert.deepEqual(ben.team.firstCall,{ist:'7:41 PM',ct:'8:11 AM',day:'2026-12-17'})
  assert.deepEqual(ben.sdrs[0].clients.map(c=>[c.name,c.calls]),[['Beta',1]])
  assert.equal(ben.reconciliation,null);assert.equal(ben.unattributed,null);assert.equal(ben.missedInbound.team,null);assert.deepEqual(ben.missedInbound.workspaces,[])
  for(const outsider of ['Asha Rao','Alpha','W1','Other Team','Typo Name'])assert.ok(!benBody.includes(outsider),outsider)
 }finally{sql.close()}
})

const clientWorkspaces=[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:2},{workspace_label:'W2',client_id:32,client_name:'Beta',atl_id:9},{workspace_label:'W9',client_id:99,client_name:'Gamma',atl_id:77}]
test('client selections are limited to clients mapped to the TL department or ATL cluster',()=>{
 assert.deepEqual(focusOptions('TL',deptScope,staffName,clientWorkspaces).clients,[{id:31,name:'Alpha'},{id:32,name:'Beta'}])
 assert.deepEqual(focusOptions('ATL',clusterScope,staffName,clientWorkspaces).clients,[{id:31,name:'Alpha'}])
 const alpha=resolveFocus('client:31','TL',deptScope,staffName,clientWorkspaces)
 assert.equal(alpha.level,'CLIENT');assert.deepEqual([...alpha.workspaceFilter],['W1']);assert.deepEqual(alpha.focus,{type:'client',id:31,name:'Alpha'})
 assert.equal(resolveFocus('client:99','TL',deptScope,staffName,clientWorkspaces),null)
 assert.equal(resolveFocus('client:32','ATL',clusterScope,staffName,clientWorkspaces),null)
 assert.equal(resolveFocus('client:31','ATL',clusterScope,staffName,clientWorkspaces).focus.name,'Alpha')
})

test('a client view counts only that client’s workspace calls by in-scope SDRs; unmapped workspaces are labelled',()=>{
 const sql=fixtureDb();try{
  sql.prepare("INSERT INTO sagi_call_logs(workspace_label,sagi_call_id,sdr_name,started_at_utc,call_date_local,call_hour_local,call_timezone,direction,call_status,duration_seconds) VALUES('Sagi_Duramold','dm1','Ben Ode','2026-12-17T14:40:00.000Z','2026-12-17',14,'UTC','outbound','completed',50)").run()
  const w=chicagoDayWindow('2026-12-17'),dates=JSON.stringify(w.utcDates)
  const {rows,inbound,minuteCounts}=readCalls(sql,dates,w.fromUtc,w.toUtc)
  const employees=[{user_id:1,names:['Asha Rao']},{user_id:4,names:['Ben Ode']},{user_id:5,names:['Other Team']}]
  const s=resolveFocus('client:31','TL',deptScope,staffName,clientWorkspaces)
  const alpha=buildCallInsights({day:'2026-12-17',level:s.level,rows,minuteCounts:readCalls(sql,dates,w.fromUtc,w.toUtc,s.workspaceFilter).minuteCounts,inbound,workspaces:clientWorkspaces,employees,team:s.team,teamAtls:s.teamAtls,workspaceFilter:s.workspaceFilter}),body=JSON.stringify(alpha)
  assert.equal(alpha.team.calls,11);assert.deepEqual(alpha.sdrs.map(x=>x.id),[1]);assert.equal(alpha.reconciliation,null)
  assert.deepEqual(alpha.clients.map(c=>c.name),['Alpha']);assert.deepEqual(alpha.missedInbound.workspaces.map(x=>x.workspace),['W1'])
  for(const outsider of ['Ben Ode','Beta','W2','Duramold','Other Team','Typo Name'])assert.ok(!body.includes(outsider),outsider)
  const ben=resolveFocus('sdr:4','TL',deptScope,staffName,clientWorkspaces)
  const benView=buildCallInsights({day:'2026-12-17',level:ben.level,rows,minuteCounts,inbound,workspaces:clientWorkspaces,employees,team:ben.team,teamAtls:ben.teamAtls})
  assert.deepEqual(benView.sdrs[0].clients.map(c=>[c.name,c.clientId,c.calls,c.connected,c.talkSeconds]),[['Beta',32,1,1,120],['Unmapped: Sagi_Duramold',null,1,1,50]])
  assert.deepEqual(benView.grid.clients.map(c=>c.name),['Beta','Unmapped: Sagi_Duramold'])
 }finally{sql.close()}
})

test('workspace client mapping follows sagi_workspace_mapping.account to client_registry',()=>{
 const sql=new DatabaseSync(':memory:');try{
  sql.exec("CREATE TABLE sagi_workspace_mapping(workspace_label TEXT PRIMARY KEY,account TEXT); CREATE TABLE client_registry(client_id INTEGER PRIMARY KEY,account_key TEXT,display_name TEXT); CREATE TABLE sdr_call_allocation(id INTEGER PRIMARY KEY,atl_id INTEGER); CREATE TABLE client_team_assignments(client_id INTEGER,atl_id INTEGER); INSERT INTO sagi_workspace_mapping VALUES('Sagi_Acro',' acro '),('Sagi_Pacrim',NULL),('SAGI_TTech','T-Tech'); INSERT INTO client_registry VALUES(2002,'Acro',NULL),(2048,'T-Tech','T Tech Inc'); INSERT INTO sdr_call_allocation VALUES(2002,7); INSERT INTO client_team_assignments VALUES(2048,8)")
  assert.deepEqual(sql.prepare(workspaceSql).all().map(r=>({...r})).sort((a,b)=>a.client_id-b.client_id),[{workspace_label:'Sagi_Acro',client_id:2002,client_name:'Acro',atl_id:7},{workspace_label:'SAGI_TTech',client_id:2048,client_name:'T Tech Inc',atl_id:8}])
 }finally{sql.close()}
})

const names1221=readFileSync(new URL('../../../operations/schema-plans/user-registry-sagi-caller-names-20261221.sql',import.meta.url),'utf8')
const names1221Rollback=readFileSync(new URL('../../../operations/schema-plans/user-registry-sagi-caller-names-20261221-rollback.sql',import.meta.url),'utf8')
test('21 Dec SAGI caller names fill only empty values, match exactly and roll back',()=>{
 const sql=new DatabaseSync(':memory:');try{
  sql.exec("CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY,slack_member_id TEXT NOT NULL UNIQUE,display_name TEXT); CREATE TABLE org_people(member_id TEXT,name TEXT)")
  sql.exec(migration)
  const ids=[1013,1010,1045,1042,1023,1022,1118,1036,1006]
  for(const id of ids)sql.prepare('INSERT INTO user_registry(user_id,slack_member_id,display_name) VALUES(?,?,?)').run(id,'U'+id,'Person '+id)
  sql.exec("UPDATE user_registry SET sagi_caller_name='Tanishqa C' WHERE user_id=1006")
  sql.exec(names1221);sql.exec(names1221)
  const got=Object.fromEntries(sql.prepare(employeeSql).all().map(r=>[r.user_id,r.sagi_caller_name]))
  assert.deepEqual(got,{1006:'Tanishqa C',1010:'Pratyusha',1013:'Sharol Princy',1022:'Harshvardhan  Jadhav',1023:'Faizan Shaikh',1036:'Archana Accamma',1042:'Saranya Ch',1045:'PUSHKRAJ PUJARI',1118:'Harsha Reddy'})
  const index=employeeNameIndex(sql.prepare(employeeSql).all().map(r=>({user_id:r.user_id,names:[r.display_name,r.full_name,r.sagi_caller_name].filter(n=>typeof n==='string')})))
  assert.deepEqual([...index.get('harshvardhan jadhav')],[1022])
  sql.exec("UPDATE user_registry SET sagi_caller_name='Other Name' WHERE user_id=1013")
  sql.exec(names1221Rollback)
  const after=Object.fromEntries(sql.prepare(employeeSql).all().map(r=>[r.user_id,r.sagi_caller_name]))
  assert.equal(after[1013],'Other Name');assert.equal(after[1006],'Tanishqa C');assert.equal(after[1022],null);assert.equal(after[1118],null)
 }finally{sql.close()}
})

function datedTeamDb(){
 const sql=new DatabaseSync(':memory:')
 sql.exec(`CREATE TABLE user_registry(user_id INTEGER PRIMARY KEY,display_name TEXT,slack_member_id TEXT);
  CREATE TABLE user_role_assignments(user_id INTEGER,operational_team TEXT,role_code TEXT,effective_from_utc TEXT,effective_to_utc TEXT);
  CREATE TABLE user_reporting_lines(user_id INTEGER,manager_user_id INTEGER,relation_scope TEXT,effective_from_utc TEXT,effective_to_utc TEXT,evidence_status TEXT);
  INSERT INTO user_registry VALUES(10,'Tara TL','U10'),(20,'Bea ATL','U20'),(21,'Ravi ATL','U21'),(30,'Leaver SDR','U30'),(31,'Stayer SDR','U31'),(32,'Mover SDR','U32'),(33,'Closed Role Only','U33');
  INSERT INTO user_role_assignments VALUES(10,'SDR','TL',NULL,NULL),(20,'SDR','ATL',NULL,NULL),(21,'SDR','ATL',NULL,NULL),
   (30,'SDR','SDR',NULL,'2026-12-21T12:45:00.000Z'),(31,'SDR','SDR','2026-11-30T13:22:34.905Z',NULL),(32,'SDR','SDR',NULL,NULL),(33,'SDR','SDR',NULL,'2026-12-21T12:45:00.000Z');
  INSERT INTO user_reporting_lines VALUES(20,10,'ATL_TL',NULL,NULL,'CURRENT_SOURCE_ONLY'),(21,10,'ATL_TL',NULL,NULL,'CURRENT_SOURCE_ONLY'),
   (30,20,'SDR_ATL',NULL,'2026-12-21T12:45:00.000Z','CURRENT_SOURCE_ONLY'),(31,20,'SDR_ATL','2026-11-30T13:22:34.905Z',NULL,'VERIFIED_EFFECTIVE_DATE'),
   (32,21,'SDR_ATL',NULL,'2026-12-10T09:00:00.000Z','CURRENT_SOURCE_ONLY'),(32,20,'SDR_ATL','2026-12-10T09:00:00.000Z',NULL,'VERIFIED_EFFECTIVE_DATE'),
   (33,20,'SDR_ATL',NULL,NULL,'CURRENT_SOURCE_ONLY'),(31,21,'SDR_ATL',NULL,NULL,'CONFLICT_REVIEW');`)
 return sql
}
const teamOn=(sql,day,role,root)=>{
 const end=chicagoDayWindow(day).toUtc
 const people=sql.prepare(datedDirectorySql).all(end,end).map(r=>({user_id:Number(r.user_id),display_name:String(r.display_name),role:String(r.role)}))
 const lines=sql.prepare(datedHierarchySql).all(end,end).map(r=>({user_id:Number(r.user_id),manager_user_id:Number(r.manager_user_id),relation_scope:String(r.relation_scope)}))
 return managementScope(people,lines,role,root)
}
test('team membership follows dated history: a leaver keeps every past day and drops off from the exit day',()=>{
 const sql=datedTeamDb();try{
  assert.deepEqual(teamOn(sql,'2026-12-17','ATL',20).sdrs.sort(),[30,31,32,33])
  assert.deepEqual(teamOn(sql,'2026-12-20','ATL',20).sdrs.sort(),[30,31,32,33])
  // Exit on 21 Dec (role and line end 12:45 UTC): not in the team for 21 Dec or later.
  assert.deepEqual(teamOn(sql,'2026-12-21','ATL',20).sdrs.sort(),[31,32])
  assert.deepEqual(teamOn(sql,'2026-12-22','ATL',20).sdrs.sort(),[31,32])
  // A closed role alone removes the person even if a stale reporting line is still open.
  assert.ok(!teamOn(sql,'2026-12-21','ATL',20).sdrs.includes(33))
  // Before the move the mover counts under the old ATL only; joining starts the team the same day.
  assert.deepEqual(teamOn(sql,'2026-12-09','ATL',21).sdrs,[32])
  assert.deepEqual(teamOn(sql,'2026-12-09','ATL',20).sdrs.sort(),[30,31,33])
  assert.deepEqual(teamOn(sql,'2026-11-29','ATL',20).sdrs.sort(),[30,33])
  assert.deepEqual(teamOn(sql,'2026-12-17','TL',10).sdrs.sort(),[30,31,32,33])
  // Lines under conflict review never count.
  assert.ok(!teamOn(sql,'2026-12-17','ATL',21).sdrs.includes(31))
 }finally{sql.close()}
})
test('a deactivated SDR keeps past calls under their ATL instead of moving to other employees',()=>{
 const sql=datedTeamDb();try{
  const call=(day,minute)=>({sdr_name:'Leaver SDR',minute_utc:day+'T'+minute,direction:'outbound',workspace_label:'W1',calls:5,connected:1,conversations:1,talk_seconds:60,talk_unknown:0,status_unknown:0})
  const employees=[{user_id:30,names:['Leaver SDR']},{user_id:31,names:['Stayer SDR']}]
  const run=(day,rows)=>{const scope=teamOn(sql,day,'ATL',20);return buildCallInsights({day,level:'TL',rows,inbound:[],workspaces:[],employees,
   team:scope.sdrs.map(id=>({id,name:String(id),atlId:20,atlName:'Bea ATL'})),teamAtls:scope.atls})}
  const past=run('2026-12-17',[call('2026-12-17','15:00')])
  assert.equal(past.team.calls,5);assert.equal(past.reconciliation.otherEmployees,0);assert.equal(past.sdrs.find(s=>s.id===30).calls,5)
  const exitDay=run('2026-12-21',[call('2026-12-21','15:00')])
  assert.equal(exitDay.team.calls,0);assert.equal(exitDay.reconciliation.otherEmployees,5);assert.ok(!exitDay.sdrs.some(s=>s.id===30))
 }finally{sql.close()}
})

test('own-phone calls count in totals on weekdays 1-21 Dec only and never distort rates, clients or time charts',()=>{
 const row=(name,minute,calls,connected,workspace='W1')=>({sdr_name:name,minute_utc:minute,direction:'outbound',workspace_label:workspace,calls,connected,conversations:connected,talk_seconds:connected*40,talk_unknown:0,status_unknown:0})
 const credits=[{userId:1026,name:'Sunil Gupta',from:'2026-12-01',to:'2026-12-21',callsPerWeekday:50}]
 const employees=[{user_id:1026,names:['Sunil Gupta']},{user_id:7,names:['Asha Rao']}]
 const team=[{id:1026,name:'Sunil Gupta',atlId:2,atlName:'Ana'},{id:7,name:'Asha Rao',atlId:2,atlName:'Ana'}]
 const workspaces=[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:2}]
 const view=(day,rows,level='TL',filter=null)=>buildCallInsights({day,level,rows,inbound:[],workspaces,employees,team,teamAtls:[2],workspaceFilter:filter,ownPhoneCredits:credits})
 const on=view('2026-12-17',[row('Sunil Gupta','2026-12-17T14:00',10,4),row('Asha Rao','2026-12-17T14:01',3,1)])
 const sunil=on.sdrs.find(s=>s.id===1026),asha=on.sdrs.find(s=>s.id===7)
 assert.equal(sunil.calls,10);assert.equal(sunil.ownPhoneCalls,50);assert.equal(sunil.outbound,60);assert.equal(asha.ownPhoneCalls,0);assert.equal('ownPhoneNote' in sunil,false)
 assert.equal(sunil.connected,4);assert.equal(sunil.talkSeconds,160);assert.equal(sunil.callsPerActiveHour,10)
 assert.equal(on.team.calls,13);assert.equal(on.team.ownPhoneCalls,50);assert.equal(on.team.connected,5)
 assert.equal(on.hours.reduce((n,h)=>n+h.calls,0),13);assert.equal(on.minutes.reduce((n,m)=>n+m.calls,0),13)
 assert.deepEqual(sunil.clients.map(c=>c.calls),[10]);assert.deepEqual(on.clients.map(c=>c.calls),[13]);assert.equal(on.grid.sdrs.find(r=>r.id===1026).cells.reduce((n,c)=>n+c[0],0),10)
 assert.equal(on.reconciliation.total,13);assert.equal('manualCalls' in on.reconciliation,false)
 assert.deepEqual(on.sdrs.map(s=>s.id),[1026,7])
 for(const day of ['2026-11-30','2026-12-19','2026-12-20','2026-12-22'])assert.equal(view(day,[row('Sunil Gupta',day+'T14:00',10,4)]).team.ownPhoneCalls,0,day)
 for(const day of ['2026-12-01','2026-12-21'])assert.equal(view(day,[row('Sunil Gupta',day+'T14:00',10,4)]).team.ownPhoneCalls,50,day)
 assert.equal(view('2026-12-17',[row('Sunil Gupta','2026-12-17T14:00',10,4)],'CLIENT',new Set(['W1'])).team.ownPhoneCalls,0)
 const otherCluster=buildCallInsights({day:'2026-12-17',level:'ATL',rows:[row('Sunil Gupta','2026-12-17T14:00',10,4)],inbound:[],workspaces,employees,team:[team[1]],teamAtls:[9],ownPhoneCredits:credits})
 assert.equal(otherCluster.team.ownPhoneCalls,0);assert.equal(otherCluster.team.calls,0);assert.ok(!JSON.stringify(otherCluster).includes('Sunil'))
 assert.deepEqual(OWN_PHONE_CALL_CREDITS,[{userId:1026,name:'Sunil Gupta',from:'2026-12-01',to:'2026-12-21',callsPerWeekday:50}])
 assert.equal(ownPhoneCalls(1026,'2026-12-21'),50);assert.equal(ownPhoneCalls(1026,'2026-12-20'),0);assert.equal(ownPhoneCalls(1025,'2026-12-17'),0)
})

test('a date range totals each US Central day and IST hour of day, with days active and dated peaks',()=>{
 const row=(name,minute,calls,connected,workspace='W1')=>({sdr_name:name,minute_utc:minute,direction:'outbound',workspace_label:workspace,calls,connected,conversations:connected,talk_seconds:connected*40,talk_unknown:0,status_unknown:0})
 const employees=[{user_id:1026,names:['Sunil Gupta']},{user_id:7,names:['Asha Rao']}]
 const team=[{id:1026,name:'Sunil Gupta',atlId:2,atlName:'Ana'},{id:7,name:'Asha Rao',atlId:2,atlName:'Ana'}]
 const workspaces=[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:2}]
 const credits=[{userId:1026,name:'Sunil Gupta',from:'2026-12-01',to:'2026-12-21',callsPerWeekday:50}]
 const rows=[row('Sunil Gupta','2026-12-17T14:00',4,2),row('Asha Rao','2026-12-17T14:01',3,1),row('Sunil Gupta','2026-12-18T14:10',7,1),row('Sunil Gupta','2026-12-19T03:05',2,0),row('Asha Rao','2026-12-19T15:00',1,1)]
 const r=buildCallInsights({day:'2026-12-17',to:'2026-12-19',level:'TL',rows,inbound:[],workspaces,employees,team,teamAtls:[2],ownPhoneCredits:credits})
 assert.equal(r.multiDay,true);assert.equal(r.days,3);assert.equal(r.to,'2026-12-19');assert.deepEqual(r.window,{fromUtc:'2026-12-17T06:00:00.000Z',toUtc:'2026-12-20T06:00:00.000Z'})
 assert.equal(ctDayOf('2026-12-19T03:05'),'2026-12-18');assert.equal(ctDayOf('2026-12-19T15:00'),'2026-12-19')
 assert.deepEqual(r.daily.map(d=>[d.day,d.calls,d.ownPhoneCalls,d.sdrs]),[['2026-12-17',7,50,2],['2026-12-18',9,50,1],['2026-12-19',1,0,1]])
 assert.equal(r.team.calls,17);assert.equal(r.team.ownPhoneCalls,100);assert.deepEqual(r.minutes,[])
 assert.deepEqual(r.hours.map(h=>[h.label,h.calls]),[['7 PM',14],['8 PM',1],['8 AM',2]])
 assert.equal(hourOfDayLabel(istHourOfDayKey('2026-12-19T03:05')),'8 AM');assert.ok(istHourOfDayKey('2026-12-19T03:05')>istHourOfDayKey('2026-12-17T18:35'),'after-midnight IST hours sort after evening hours')
 const sunil=r.sdrs.find(s=>s.id===1026)
 assert.equal(sunil.activeDays,2);assert.equal(sunil.firstCall,null);assert.equal(sunil.lastCall,null);assert.equal(sunil.ownPhoneCalls,100);assert.deepEqual([sunil.busiestMinute.ist,sunil.busiestMinute.ct,sunil.busiestMinute.day],['7:40 PM','8:10 AM','2026-12-18'])
 assert.equal(r.team.firstCall,null);assert.deepEqual({calls:r.team.peakMinute.calls,day:r.team.peakMinute.day},{calls:7,day:'2026-12-18'})
 assert.deepEqual(r.grid.hours.map(h=>h.label),['7 PM','8 PM','9 PM','10 PM','11 PM','12 AM','1 AM','2 AM','3 AM','4 AM','5 AM','6 AM','7 AM','8 AM'])
 assert.deepEqual(r.grid.sdrs.find(g=>g.id===1026).cells.filter(c=>c[0]),[[11,3],[2,0]])
 const single=buildCallInsights({day:'2026-12-17',level:'TL',rows:rows.slice(0,2),inbound:[],workspaces,employees,team,teamAtls:[2],ownPhoneCredits:credits})
 assert.equal(single.multiDay,false);assert.equal(single.team.calls,7);assert.equal(single.minutes.length,2);assert.deepEqual(single.team.firstCall,{ist:'7:30 PM',ct:'8:00 AM',day:'2026-12-17'})
 assert.equal(MAX_RANGE_DAYS,31);assert.equal(dayRange('2026-12-01','2026-12-31').length,31)
})

test('range queries need both from and to and never mix them with day',async()=>{
 for(const q of ['?from=2026-12-01','?to=2026-12-02','?day=2026-12-17&from=2026-12-01&to=2026-12-02','?from=2026-12-01&to=2026-12-02&from=2026-12-03'])assert.equal((await handleCallInsights(get(q),{})).status,400,q)
 assert.equal((await handleCallInsights(get('?from=2026-12-01&to=2026-12-07'),{})).status,401)
})

test('a range keeps an SDR who changed ATL inside it, under their latest ATL; single days are unchanged',()=>{
 const sql=datedTeamDb();try{
  const membershipFor=(from,to)=>datedMembership(toDatedRoles(sql.prepare(datedRolesSql).all(...periodBinds(from,to))),toDatedLines(sql.prepare(datedLinesSql).all(...periodBinds(from,to))),['SDR'])
  const range=(from,to,role,root)=>rangeScope(membershipFor(from,to),dayRange(from,to),role,root).scope
  const tl=range('2026-12-05','2026-12-15','TL',10)
  assert.ok(tl.sdrs.includes(32),'mover stays in the TL range');assert.equal(tl.sdrAtl['32'],20,'latest ATL wins')
  assert.ok(range('2026-12-05','2026-12-15','ATL',20).sdrs.includes(32),'new ATL sees the mover')
  assert.ok(range('2026-12-05','2026-12-15','ATL',21).sdrs.includes(32),'old ATL keeps the mover for their days')
  assert.ok(!range('2026-12-11','2026-12-15','ATL',21).sdrs.includes(32),'after the move only the new ATL has the mover')
  for(const [day,root] of [['2026-12-09',21],['2026-12-09',20],['2026-12-17',20],['2026-12-21',20]])assert.deepEqual(range(day,day,'ATL',root).sdrs.sort(),teamOn(sql,day,'ATL',root).sdrs.sort(),day+' '+root)
  assert.equal(range('2026-12-05','2026-12-15','ATL',99),null)
 }finally{sql.close()}
})

test('dispositions map to Karan’s three outcomes; blanks split at 45 s; unknown spellings stay unclassified',()=>{
 for(const [d,s,o] of [['Connected',5,'connected'],['Not Intrested',10,'connected'],['  follo up ',0,'connected'],['Not the right Person',3,'connected'],['Do not call',2,'connected'],['No Answer',300,'not_connected'],['Voice Mail',40,'not_connected'],["Didn't ring",0,'not_connected'],['DND',0,'not_connected'],['Wrong Number',20,'wrong_number'],['No Longer in Service',5,'wrong_number'],['Invalid number',5,'wrong_number'],['Unmarked',44,'not_connected'],['Unmarked',45,'connected'],['',200,'connected'],[null,10,'not_connected'],['Unknown',46,'connected'],['Gatekeeper',90,'unclassified']])assert.equal(callOutcome(d,s),o,String(d)+' '+s)
 assert.deepEqual(dispositionGroup('#blank_long'),{label:'Unmarked, 45 s or more',outcome:'connected'});assert.equal(dispositionGroup('#blank_short').outcome,'not_connected')
 assert.equal(dispositionGroup('meeting').positive,'meeting');assert.equal(dispositionGroup('presentations').positive,'presentation');assert.equal(dispositionGroup('gatekeeper').outcome,'unclassified')
 assert.equal(normalizeDisposition('  Not   the Right  Person '),'not the right person')
 const aliases=DISPOSITION_GROUPS.flatMap(g=>g.aliases);assert.equal(new Set(aliases).size,aliases.length,'each spelling belongs to one group')
})

test('SQL outcomes match the mapping call by call; minute and disposition queries count bands, positives and blanks',()=>{
 const sql=new DatabaseSync(':memory:');try{
  sql.exec(callLogs)
  const ins=sql.prepare("INSERT INTO sagi_call_logs(workspace_label,sagi_call_id,sdr_name,started_at_utc,call_date_local,call_hour_local,call_timezone,direction,disposition,call_status,duration_seconds,contact_number) VALUES(?,?,?,?,'2026-12-17',14,'UTC','outbound',?,?,?,?)")
  const calls=[['W1','Asha Rao','Not interested','completed',150,'+15550001'],['W1','Asha Rao','Not intrested','completed',40,'+15550001'],['W1','Asha Rao','No Answer','completed',130,'+15550002'],['W1','Asha Rao','Unmarked','completed',44,'+15550003'],['W1','Asha Rao','Unmarked','completed',300,'+15550004'],['W2','Asha Rao','Meeting','completed',400,'+15550005'],['W2','Asha Rao','Wrong Number','completed',20,'+15550006'],['W2','Asha Rao','Gatekeeper','completed',60,'+15550007'],['W2','Ben Ode','Presentation','completed',200,'+15550008'],['W1','Ben Ode','Voicemail','voicemail',25,'+15550001']]
  calls.forEach((c,i)=>ins.run(c[0],'x'+i,c[1],'2026-12-17T14:'+String(10+i).padStart(2,'0')+':00.000Z',c[2],c[3],c[4],c[5]))
  for(const r of sql.prepare("SELECT disposition,duration_seconds,CASE WHEN "+CONNECTED_SQL+" THEN 1 ELSE 0 END connected FROM sagi_call_logs").all())assert.equal(r.connected===1,callOutcome(r.disposition,r.duration_seconds)==='connected',r.disposition+' '+r.duration_seconds)
  for(const r of sql.prepare(slotSql).all('["2026-12-17"]','2026-12-17T00:00:00.000Z','2026-12-18T00:00:00.000Z'))for(const c of sql.prepare("SELECT duration_seconds FROM sagi_call_logs WHERE disposition IS ? AND workspace_label=? AND sdr_name=?").all(r.disposition,r.workspace_label,r.sdr_name)){
   const row=slotToCallRow(r),o=callOutcome(r.disposition,c.duration_seconds);if(r.calls===1&&sql.prepare("SELECT COUNT(*) n FROM sagi_call_logs WHERE disposition IS ? AND workspace_label=? AND sdr_name=?").get(r.disposition,r.workspace_label,r.sdr_name).n===1)assert.deepEqual([row.connected,row.wrong_numbers,row.unclassified],[+(o==='connected'),+(o==='wrong_number'),+(o==='unclassified')],r.disposition)
  }
  const w=chicagoDayWindow('2026-12-17'),dates=JSON.stringify(w.utcDates)
  const {rows,dispositionRows,minuteCounts}=readCalls(sql,dates,w.fromUtc,w.toUtc)
  const employees=[{user_id:1,names:['Asha Rao']},{user_id:4,names:['Ben Ode']}],team=[{id:1,name:'Asha Rao',atlId:2,atlName:'Ana'},{id:4,name:'Ben Ode',atlId:2,atlName:'Ana'}]
  const workspaces=[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:2},{workspace_label:'W2',client_id:32,client_name:'Beta',atl_id:2}]
  const r=buildCallInsights({day:'2026-12-17',level:'TL',rows,minuteCounts,dispositionRows,inbound:[],workspaces,employees,team,teamAtls:[2]})
  assert.equal(r.team.calls,10);assert.equal(r.team.connected,5);assert.equal(r.team.conversations,4);assert.equal(r.team.wrongNumbers,1);assert.equal(r.team.unclassified,1);assert.equal(r.team.blank,2);assert.equal(r.team.longNotConnected,1);assert.equal(r.team.answered,9)
  assert.equal(r.team.talkSeconds,150+40+300+400+200)
  const label=l=>r.dispositions.find(x=>x.label===l)
  assert.deepEqual({calls:label('Not Interested').calls,bands:label('Not Interested').bands,outcome:label('Not Interested').outcome},{calls:2,bands:[1,0,1,0],outcome:'connected'})
  assert.deepEqual(label('No Answer').bands,[0,0,1,0]);assert.equal(label('Unmarked, under 45 s').calls,1);assert.equal(label('Unmarked, 45 s or more').calls,1);assert.equal(label('gatekeeper').outcome,'unclassified')
  assert.deepEqual(r.team.positives,{meeting:1,presentation:1,interested:0,callback:0,nda_rfq:0})
  assert.equal(r.sdrs.find(s=>s.id===1).positives.meeting,1);assert.equal(r.sdrs.find(s=>s.id===4).positives.presentation,1)
  assert.deepEqual(r.clients.find(c=>c.name==='Beta').positives,{meeting:1,presentation:1,interested:0,callback:0,nda_rfq:0});assert.equal(r.clients.find(c=>c.name==='Beta').wrongNumbers,1)
  const asha=r.sdrs.find(s=>s.id===1);assert.equal(asha.calls,8);assert.equal(asha.connected,4);assert.equal(asha.conversations,3)
 }finally{sql.close()}
})

test('contacts count unique prospects and reach without ever returning a dialed number',()=>{
 const returned=contactsSql.slice(contactsSql.lastIndexOf('GROUP BY 1,2) SELECT')+'GROUP BY 1,2) '.length)
 assert.ok(!returned.includes('contact_number'));assert.ok(!returned.replace('COUNT(DISTINCT prospect)','').replace('COUNT(DISTINCT CASE WHEN reached=1 THEN prospect END)','').replaceAll('FROM prospects','').includes('prospect'),'the number is only counted, never returned')
 for(const col of ['contact_email','contact_name','call_notes','call_recording_url'])assert.ok(!contactsSql.includes(col))
 const sql=new DatabaseSync(':memory:');try{
  sql.exec(callLogs)
  const ins=sql.prepare("INSERT INTO sagi_call_logs(workspace_label,sagi_call_id,sdr_name,started_at_utc,call_date_local,call_hour_local,call_timezone,direction,disposition,call_status,duration_seconds,contact_number) VALUES(?,?,?,?,'2026-12-17',14,'UTC','outbound',?,?,?,?)")
  const calls=[['W1','Asha Rao','No Answer',0,'+15550001'],['W1','Asha Rao','Not interested',60,'+15550001'],['W1','Asha Rao','No Answer',0,'+15550002'],['W2','Asha Rao','Busy',0,'+15550003'],['W1','Ben Ode','Connected',30,'+15550002'],['W1','Other Team','Connected',30,'+15550009']]
  calls.forEach((c,i)=>ins.run(c[0],'c'+i,c[1],'2026-12-17T14:'+String(10+i).padStart(2,'0')+':00.000Z',c[2],'completed',c[3],c[4]))
  const w=chicagoDayWindow('2026-12-17'),dates=JSON.stringify(w.utcDates)
  const {rows}=readCalls(sql,dates,w.fromUtc,w.toUtc)
  const callers=teamCallerNames(rows,[{user_id:1,names:['Asha Rao']},{user_id:4,names:['Ben Ode']},{user_id:5,names:['Other Team']}],[{id:1,name:'Asha Rao',atlId:2,atlName:'Ana'},{id:4,name:'Ben Ode',atlId:2,atlName:'Ana'}])
  assert.deepEqual([...callers.entries()].sort(),[['Asha Rao',1],['Ben Ode',4]])
  const names=JSON.stringify([...callers.keys()])
  const counts=(...ws)=>sql.prepare(contactsSql).all(dates,w.fromUtc,w.toUtc,names,...ws).map(r=>({...r})),all=counts(null,'[]'),total=all.find(r=>r.sdr_name===null),bySdr=all.filter(r=>r.sdr_name!==null)
  assert.deepEqual(total,{sdr_name:null,dials:5,contacts:3,reached:2})
  assert.deepEqual(bySdr.map(r=>({...r})).sort((a,b)=>a.sdr_name.localeCompare(b.sdr_name)),[{sdr_name:'Asha Rao',dials:4,contacts:3,reached:1},{sdr_name:'Ben Ode',dials:1,contacts:1,reached:1}])
  assert.deepEqual(counts('["W1"]','["W1"]').find(r=>r.sdr_name===null),{sdr_name:null,dials:4,contacts:2,reached:2});assert.deepEqual(counts('["none"]','["none"]'),[{sdr_name:null,dials:0,contacts:0,reached:0}])
  for(const r of [total,...bySdr])assert.ok(!Object.values(r).some(v=>String(v).startsWith('+1555')),'no dialed number in results')
 }finally{sql.close()}
})

test('an SDR sees only their own calls, compared with their dated ATL cluster average',()=>{
 const sql=datedTeamDb();try{
  const membershipFor=(from,to)=>datedMembership(toDatedRoles(sql.prepare(datedRolesSql).all(...periodBinds(from,to))),toDatedLines(sql.prepare(datedLinesSql).all(...periodBinds(from,to))),['SDR'])
  const self=(from,to,root)=>sdrSelfScope(membershipFor(from,to),dayRange(from,to),root)
  const on17=self('2026-12-17','2026-12-17',31);assert.equal(on17.atlId,20);assert.deepEqual(on17.atls,[20]);assert.deepEqual(on17.clusterSdrs.sort(),[30,31,32,33])
  assert.deepEqual(self('2026-12-22','2026-12-22',31).clusterSdrs.sort(),[31,32],'a leaver drops out of the comparison from the exit day')
  const mover=self('2026-12-05','2026-12-15',32)
  assert.equal(mover.atlId,20,'latest ATL names the cluster');assert.deepEqual(mover.atls.sort(),[20,21]);assert.ok(mover.clusterSdrs.includes(30),'compares with each day\'s own cluster')
  assert.deepEqual(self('2026-12-05','2026-12-09',32).clusterSdrs,[32],'before the move only the old cluster')
  assert.deepEqual(self('2026-12-17','2026-12-17',99),{atlId:null,atls:[],clusterSdrs:[],directory:self('2026-12-17','2026-12-17',99).directory},'no ATL, no comparison')
 }finally{sql.close()}
 const row=(name,minute,calls,connected,extra={})=>({sdr_name:name,minute_utc:minute,direction:'outbound',workspace_label:'W1',calls,connected,conversations:Math.floor(connected/2),talk_seconds:connected*60,talk_unknown:0,status_unknown:0,...extra})
 const employees=[{user_id:1,names:['Me SDR']},{user_id:2,names:['Peer One']},{user_id:3,names:['Peer Two']},{user_id:4,names:['Other Cluster']}]
 const workspaces=[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:20}]
 const rows=[row('Me SDR','2026-12-17T14:00',10,4),row('Peer One','2026-12-17T14:00',20,8),row('Peer One','2026-12-17T15:00',10,2),row('Other Cluster','2026-12-17T14:00',99,50),row('Unknown Caller','2026-12-17T14:00',7,7)]
 const mine=buildCallInsights({day:'2026-12-17',level:'SDR',rows,inbound:[],workspaces,employees,team:[{id:1,name:'Me SDR',atlId:20,atlName:'Bea ATL'}],teamAtls:[]})
 assert.equal(mine.team.calls,10);assert.equal(mine.reconciliation,null);assert.equal(mine.unattributed,null);assert.equal(mine.missedInbound.team,null)
 const text=JSON.stringify(mine);for(const other of ['Peer One','Peer Two','Other Cluster','Unknown Caller'])assert.ok(!text.includes(other),other)
 const cluster=buildCallInsights({day:'2026-12-17',level:'ATL',rows,inbound:[],workspaces,employees,team:[1,2,3].map(id=>({id,name:'',atlId:null,atlName:null})),teamAtls:[20]})
 const avg=teamAverage(cluster)
 assert.equal(avg.sdrs,2,'only SDRs with calls; a silent SDR is not counted as zero')
 assert.equal(avg.calls,20);assert.equal(avg.connected,7);assert.equal(avg.talkSeconds,420);assert.equal(avg.connectionRate,35);assert.equal(avg.callsPerActiveHour,12.5)
 assert.ok(!/Me SDR|Peer|Other|Unknown/.test(JSON.stringify(avg)),'averages carry no names')
 assert.equal(teamAverage(buildCallInsights({day:'2026-12-17',level:'ATL',rows:[],inbound:[],workspaces,employees,team:[{id:2,name:'',atlId:null,atlName:null}],teamAtls:[20]})),null)
})

test('peak calls per minute is the most calls one SDR started in a minute, never a sum across SDRs',()=>{
 const row=(name,minute,calls,workspace='W1')=>({sdr_name:name,minute_utc:minute,direction:'outbound',workspace_label:workspace,calls,connected:0,conversations:0,talk_seconds:0,talk_unknown:0,status_unknown:0})
 const employees=[{user_id:1,names:['Asha Rao']},{user_id:2,names:['Bilal Khan']},{user_id:3,names:['Chen Li']},{user_id:9,names:['Outside Team']}]
 const team=[1,2,3].map(id=>({id,name:employees.find(e=>e.user_id===id).names[0],atlId:20,atlName:'Bea ATL'}))
 const workspaces=[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:20},{workspace_label:'W2',client_id:32,client_name:'Beta',atl_id:20}]
 const view=(rows,extra={})=>buildCallInsights({day:'2026-12-17',level:'ATL',rows,inbound:[],workspaces,employees,team,teamAtls:[20],...extra})
 const rows=[row('Asha Rao','2026-12-17T14:00',4),row('Bilal Khan','2026-12-17T14:00',4),row('Chen Li','2026-12-17T15:30',6,'W2'),row('Chen Li','2026-12-17T15:31',2),row('Outside Team','2026-12-17T14:00',20)]
 const r=view(rows)
 assert.equal(r.minutes.find(m=>m.key==='2026-12-17T14:00').calls,8,'chart minute totals both SDRs')
 assert.deepEqual({calls:r.team.peakMinute.calls,sdr:r.team.peakMinute.sdrName,ist:r.team.peakMinute.ist},{calls:6,sdr:'Chen Li',ist:'9:00 PM'},'one SDR\'s 6 beats two SDRs\' 4 + 4; other teams never count')
 assert.deepEqual(r.sdrs.map(s=>[s.name,s.busiestMinute.calls]),[['Chen Li',6],['Asha Rao',4],['Bilal Khan',4]])
 const tie=view(rows.slice(0,2))
 assert.deepEqual([tie.team.peakMinute.calls,tie.team.peakMinute.sdrName],[4,'Asha Rao'],'ties go to the earliest minute, then name')
 const client=buildCallInsights({day:'2026-12-17',level:'CLIENT',rows,inbound:[],workspaces,employees,team,teamAtls:[20],workspaceFilter:new Set(['W1'])})
 assert.deepEqual([client.team.peakMinute.calls,client.team.peakMinute.sdrName],[4,'Asha Rao'],'a client view counts only that client\'s calls')
 assert.equal(view([]).team.peakMinute,null)
 assert.equal(teamAverage(r).busiestMinuteCalls,4.7,'team average of each SDR\'s own peak')
 assert.equal(teamAverage(r).busiestHourCalls,5.3)
})

test('busiest minute and hour belong to one SDR on one date, with the dispositions used inside them',()=>{
 const sql=new DatabaseSync(':memory:');try{
  sql.exec(callLogs)
  const ins=sql.prepare("INSERT INTO sagi_call_logs(workspace_label,sagi_call_id,sdr_name,started_at_utc,call_date_local,call_hour_local,call_timezone,direction,disposition,call_status,duration_seconds,contact_number) VALUES(?,?,?,?,?,?,'UTC','outbound',?,'completed',?,'+15550001')")
  let n=0;const call=(name,at,disposition,seconds,workspace='W1')=>ins.run(workspace,'b'+n++,name,at+'.000Z',at.slice(0,10),Number(at.slice(11,13)),disposition,seconds)
  // Asha, 17 Dec, 8-9 PM IST (14:30-15:30 UTC): 5 calls. The same clock hour on 18 Dec has 4 and must not be added to it.
  call('Asha Rao','2026-12-17T14:29:59','Busy',0)
  call('Asha Rao','2026-12-17T14:30:00','No Answer',0);call('Asha Rao','2026-12-17T14:50:01','Not interested',60);call('ASHA RAO','2026-12-17T14:50:30','Not intrested',30);call('Asha Rao','2026-12-17T14:50:59','Unmarked',10,'W2');call('Asha Rao','2026-12-17T15:29:59','Meeting',400)
  call('Asha Rao','2026-12-17T15:30:00','Voicemail',0)
  for(const m of ['31','32','33','34'])call('Asha Rao','2026-12-18T14:'+m+':00','Voicemail',0)
  // Ben's hour (5-6 AM IST) crosses the UTC date.
  call('Ben Ode','2026-12-17T23:45:00','Busy',0);call('Ben Ode','2026-12-18T00:15:00','Wrong Number',20);call('Ben Ode','2026-12-17T14:50:10','Interested',90)
  call('Outside Team','2026-12-17T14:50:05','Meeting',300)
  const from=chicagoDayWindow('2026-12-17'),to=chicagoDayWindow('2026-12-18'),dates=JSON.stringify([...new Set([...from.utcDates,...to.utcDates])])
  const employees=[{user_id:1,names:['Asha Rao']},{user_id:4,names:['Ben Ode']},{user_id:9,names:['Outside Team']}],team=[{id:1,name:'Asha Rao',atlId:2,atlName:'Ana'},{id:4,name:'Ben Ode',atlId:2,atlName:'Ana'}]
  const workspaces=[{workspace_label:'W1',client_id:31,client_name:'Alpha',atl_id:2},{workspace_label:'W2',client_id:32,client_name:'Beta',atl_id:2}]
  const run=(level,filter=null)=>{
   const {rows,minuteCounts}=readCalls(sql,dates,from.fromUtc,to.toUtc,filter),ws=filter?JSON.stringify([...filter]):null
   const base=buildCallInsights({day:'2026-12-17',to:'2026-12-18',level,rows,minuteCounts,inbound:[],workspaces,employees,team,teamAtls:[2],workspaceFilter:filter})
   assert.ok(base.sdrs.every(s=>s.busiestMinute.dispositions===null&&s.busiestMinute.connected===null),'missing detail is null, never zero')
   const found=sql.prepare(busiestMinuteSql).all(JSON.stringify(busiestMinuteWindows(base,teamCallerNames(rows,employees,team,filter))),ws,ws??'[]')
   return withBusiestMinutes(base,found.map(r=>({...slotToCallRow(r),sdrId:r.sdr_id})),workspaces)
  }
  const r=run('TL'),asha=r.sdrs.find(s=>s.id===1),ben=r.sdrs.find(s=>s.id===4),used=p=>p.dispositions.map(x=>[x.label,x.calls])
  assert.deepEqual([asha.busiestHour.calls,asha.busiestHour.ist,asha.busiestHour.day,asha.busiestHour.activeMinutes],[5,'8 PM – 9 PM','2026-12-17',3])
  assert.deepEqual(used(asha.busiestHour),[['Not Interested',2],['Meeting',1],['No Answer',1],['Unmarked, under 45 s',1]])
  assert.deepEqual([asha.busiestHour.connected,asha.busiestHour.conversations,asha.busiestHour.talkSeconds,asha.busiestHour.blank],[3,1,490,1])
  assert.deepEqual(asha.busiestHour.clients,[{name:'Alpha',calls:4},{name:'Beta',calls:1}])
  assert.deepEqual([asha.busiestMinute.calls,asha.busiestMinute.ist],[3,'8:20 PM']);assert.deepEqual(used(asha.busiestMinute),[['Not Interested',2],['Unmarked, under 45 s',1]])
  assert.deepEqual([ben.busiestHour.calls,ben.busiestHour.ist],[2,'5 AM – 6 AM']);assert.deepEqual(used(ben.busiestHour),[['Busy',1],['Wrong Number',1]])
  for(const s of r.sdrs)for(const p of [s.busiestMinute,s.busiestHour])assert.equal(p.dispositions.reduce((a,x)=>a+x.calls,0),p.calls,'dispositions add up to the calls')
  assert.deepEqual([r.team.peakHour.sdrName,r.team.peakHour.calls,r.team.peakHour.day],['Asha Rao',5,'2026-12-17'],'one SDR on one date, not the team or several days added up')
  const beta=run('CLIENT',new Set(['W2']));assert.deepEqual(beta.sdrs.map(s=>[s.id,s.busiestHour.calls,used(s.busiestHour)]),[[1,1,[['Unmarked, under 45 s',1]]]])
  assert.ok(!JSON.stringify(r).includes('+1555'))
 }finally{sql.close()}
})
test('a busiest hour that crosses US Central midnight counts only the selected day',()=>{
 const row=(minute,calls)=>({sdr_name:'Asha Rao',minute_utc:minute,direction:'outbound',workspace_label:'W1',calls,connected:0,conversations:0,talk_seconds:0,talk_unknown:0,status_unknown:0})
 const r=buildCallInsights({day:'2026-12-17',level:'SDR',rows:[row('2026-12-17T06:10',3)],inbound:[],workspaces:[],employees:[{user_id:1,names:['Asha Rao']}],team:[{id:1,name:'Asha Rao',atlId:2,atlName:'Ana'}],teamAtls:[]})
 assert.deepEqual([r.sdrs[0].busiestHour.ist,r.sdrs[0].busiestHour.fromUtc,r.sdrs[0].busiestHour.toUtc],['11 AM – 12 PM','2026-12-17T06:00:00.000Z','2026-12-17T06:30:00.000Z'])
})

/** The real handler over a SQLite database, signed in as the given employee. */
async function signedIn(role,userId){
 const sql=datedTeamDb(),token='x'.repeat(43),hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex'),day=shiftDay(ctToday(),-2)
 sql.exec(callLogs)
 sql.exec(`CREATE TABLE lynx_otp_sessions(token_hash TEXT,public_id TEXT,revoked_ms INTEGER,idle_expires_ms INTEGER,absolute_expires_ms INTEGER);
  CREATE TABLE lynx_otp_identities(public_id TEXT,slack_member_id TEXT,display_name TEXT,role TEXT,active INTEGER,verified_at_utc TEXT);
  CREATE TABLE org_people(member_id TEXT,name TEXT,role TEXT,team TEXT,active INTEGER);
  ALTER TABLE user_registry ADD COLUMN primary_role_code TEXT;ALTER TABLE user_registry ADD COLUMN operational_team TEXT DEFAULT 'SDR';ALTER TABLE user_registry ADD COLUMN operational_active INTEGER DEFAULT 1;ALTER TABLE user_registry ADD COLUMN sagi_caller_name TEXT;
  UPDATE user_registry SET primary_role_code=CASE WHEN user_id=10 THEN 'TL' WHEN user_id IN(20,21) THEN 'ATL' ELSE 'SDR' END;
  INSERT INTO org_people SELECT slack_member_id,display_name,primary_role_code,'SDR',1 FROM user_registry;
  CREATE TABLE sagi_workspace_mapping(workspace_label TEXT,account TEXT);CREATE TABLE client_registry(client_id INTEGER,display_name TEXT,account_key TEXT);
  CREATE TABLE sdr_call_allocation(id INTEGER,atl_id INTEGER);CREATE TABLE client_team_assignments(client_id INTEGER,atl_id INTEGER);
  INSERT INTO sagi_workspace_mapping VALUES('W1','alpha');INSERT INTO client_registry VALUES(31,'Alpha','alpha');INSERT INTO sdr_call_allocation VALUES(31,20);`)
 sql.prepare('INSERT INTO lynx_otp_sessions VALUES(?,?,NULL,?,?)').run(hash,'me',Date.now()+6e5,Date.now()+12e5)
 sql.prepare("INSERT INTO lynx_otp_identities VALUES('me',?,'Me',?,1,'2026-11-01')").run('U'+userId,role)
 let n=0;const call=(name,minute,disposition,seconds,number='+15550001')=>sql.prepare("INSERT INTO sagi_call_logs(workspace_label,sagi_call_id,sdr_name,started_at_utc,call_date_local,call_hour_local,call_timezone,direction,disposition,call_status,duration_seconds,contact_number,last_seen_at_utc) VALUES('W1',?,?,?,?,14,'UTC','outbound',?,'completed',?,?,'2026-12-22 10:00:00')").run('h'+n++,name,day+'T'+minute+':00.000Z',day,disposition,seconds,number)
 call('Stayer SDR','14:10','Meeting',200);call('Stayer SDR','14:10','No Answer',0,'+15550002');call('Stayer SDR','15:40','Busy',0);call('Mover SDR','14:10','Interested',90,'+15550003')
 const log=[],state={fail:null},run=(q,args)=>{log.push(q);if(state.fail?.(q))throw Error('D1_ERROR: Network connection lost.');return {success:true,results:sql.prepare(q).all(...args)}}
 const prepare=q=>{const make=args=>({q,args,bind:(...a)=>make(a),all:async()=>run(q,args),first:async()=>run(q,args).results[0]??null});return make([])}
 const env={LYNX_SLACK_OTP_ENABLED:'true',LYNX_OTP_HASH_SECRET:'h'.repeat(32),LYNX_OTP_DISPATCH_TOKEN:'d'.repeat(32),CHUCK_OTP_DELIVERY:{fetch(){}},LYNX_OTP_RATE_LIMITER:{limit:async()=>({success:true})},injcoedb:{prepare,batch:async list=>list.map(s=>run(s.q,s.args))}}
 clearCallSources()
 return {sql,day,log,state,call,open:q=>handleCallInsights(get('?day='+day+(q??''),{Cookie:'__Host-lynx-otp='+token}),env)}
}
const quiet=async run=>{const error=console.error,lines=[];console.error=x=>lines.push(String(x));try{await run()}finally{console.error=error}return lines}

test('the handler answers from the compact queries and reuses them across selections until the next sync',async()=>{
 const t=await signedIn('tl',10);try{
  const first=await t.open(),body=await first.json();assert.equal(first.status,200,JSON.stringify(body))
  assert.equal(body.schema,CALL_INSIGHTS_SCHEMA);assert.equal(body.team.calls,4);assert.equal(body.team.connected,2);assert.deepEqual(body.contacts.team,{dials:4,contacts:3,reached:2})
  const stayer=body.sdrs.find(s=>s.id===31);assert.deepEqual(stayer.busiestMinute.dispositions.map(d=>[d.label,d.calls]),[['Meeting',1],['No Answer',1]]);assert.deepEqual([stayer.busiestHour.calls,stayer.busiestHour.dispositions.length],[2,2])
  assert.match(first.headers.get('Server-Timing'),/^scope;dur=\d+, calls;dur=\d+, detail;dur=\d+, total;dur=\d+$/);assert.equal(first.headers.get('Cache-Control'),'private, no-store')
  assert.ok(!JSON.stringify(body).includes('+1555'))
  const reads=()=>t.log.filter(q=>q===slotSql).length;assert.equal(reads(),1)
  const one=await (await t.open('&focus=sdr:31')).json();assert.equal(one.team.calls,3);assert.equal(reads(),1,'same dates reuse the calls already read')
  assert.ok(!JSON.stringify(one.sdrs).includes('Mover SDR'),'scope is applied after the shared read')
  assert.equal((await t.open('&focus=sdr:999')).status,403)
  t.call('Stayer SDR','16:00','Busy',0);t.sql.exec("UPDATE sagi_call_logs SET last_seen_at_utc='2026-12-22 11:00:00'")
  assert.equal((await (await t.open()).json()).team.calls,5,'a new sync is never hidden');assert.equal(reads(),2)
 }finally{t.sql.close()}
})
test('a signed-in SDR gets only their own calls and a nameless team average',async()=>{
 const t=await signedIn('sdr',31);try{
  const body=await (await t.open()).json();assert.equal(body.role,'SDR');assert.equal(body.team.calls,3);assert.equal(body.comparison.sdrs,2)
  assert.ok(!JSON.stringify(body).includes('Mover SDR'));assert.equal((await t.open('&focus=sdr:32')).status,403)
 }finally{t.sql.close()}
})
test('a failed secondary lookup keeps the page; a failed main read is a clear 503 and is never cached',async()=>{
 const t=await signedIn('tl',10);try{
  t.state.fail=q=>q===contactsSql||q===busiestMinuteSql
  const logs=await quiet(async()=>{const r=await t.open(),b=await r.json();assert.equal(r.status,200);assert.equal(b.team.calls,4);assert.equal(b.contacts,null);const m=b.sdrs.find(s=>s.id===31).busiestMinute;assert.deepEqual([m.calls,m.connected,m.dispositions],[2,null,null])})
  assert.deepEqual(logs.map(l=>JSON.parse(l).stage).sort(),['busiest-minute','contacts']);assert.ok(!logs.join().includes('Stayer'))
  clearCallSources();t.state.fail=q=>q===slotSql
  await quiet(async()=>{const r=await t.open();assert.equal(r.status,503);assert.match((await r.json()).error,/No activity was inferred/)})
  t.state.fail=null;assert.equal((await t.open()).status,200)
 }finally{t.sql.close()}
})
test('the page retries temporary failures, stops on real refusals, times out and spots an older page version',async()=>{
 const ok={ok:true,schema:CALL_INSIGHTS_SCHEMA},json=(status,body)=>Response.json(body,{status}),waits=[]
 const load=(replies,extra={})=>{let i=0;const calls=[],signal=extra.signal??new AbortController().signal;return fetchCallInsights('from=a',{signal,wait:async ms=>{waits.push(ms)},fetcher:async(url,o)=>{calls.push(url);const r=replies[Math.min(i++,replies.length-1)];if(r instanceof Error)throw r;return typeof r==='function'?r(o):r.clone()},...extra}).then(body=>({body,calls:calls.length}),error=>({error,calls:calls.length}))}
 assert.equal((await load([json(503,{ok:false,error:'x'}),new TypeError('Failed to fetch'),json(200,ok)])).calls,3);assert.deepEqual(waits,RETRY_WAITS_MS)
 assert.equal((await load([json(401,{ok:false,error:'login'}),json(200,ok)])).calls,2,'a database hiccup in the login check recovers')
 for(const status of [400,403,429]){const r=await load([json(status,{ok:false,error:'no '+status})]);assert.equal(r.calls,1);assert.equal(r.error.message,'no '+status)}
 const down=await load([json(503,{ok:false,error:'still down'})]);assert.equal(down.calls,3);assert.equal(down.error.message,'still down')
 const hung=o=>new Promise((_,no)=>o.signal.addEventListener('abort',()=>no(new DOMException('aborted','AbortError')))),slow=await load([hung],{timeoutMs:5});assert.equal(slow.calls,3);assert.match(slow.error.message,/took too long/)
 const old=await load([json(200,{ok:true,schema:CALL_INSIGHTS_SCHEMA+1})]);assert.ok(old.error instanceof CallInsightsError&&old.error.needsReload);assert.equal(old.calls,1)
 const left=new AbortController();left.abort();assert.equal((await load([json(503,{ok:false})],{signal:left.signal})).calls,1,'leaving the view stops retrying')
})
test('recently opened views are kept briefly, per login, and the oldest are dropped',()=>{
 forgetViews();rememberView('a|q',{n:1},1000)
 assert.deepEqual(recallView('a|q',60000,2000),{n:1});assert.equal(recallView('a|q',60000,70000),null);assert.equal(recallView('b|q',60000,2000),null)
 for(let i=0;i<20;i++)rememberView('k'+i,i,2000)
 assert.equal(recallView('a|q',60000,2000),null);assert.equal(recallView('k19',60000,2000),19);forgetViews()
})
