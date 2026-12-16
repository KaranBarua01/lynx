import {chromium} from 'playwright'
import {resolveStorySelection,storyPeriodRange} from '../../src/lib/story-reporting-period.ts'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync} from 'node:fs'
const browser=await chromium.launch({headless:true})
const page=await browser.newPage({viewport:{width:1440,height:960}})
const errors=[],base='https://lynx-role-preview.test:4173'
let mockSuperAdmin=false,researchStatus='PENDING',researchVersion=0,researchOwner=4,researchNotes=[],researchBook=null,researchAdminWrites=0;
let signedIn=false,otpStarts=0,otpVerifies=0,sessionRole='sdr',targetQbos=8,targetVersion=1,targetWriteCalls=0,storyReschedules=0,storyFollowups=0,organizationReads=0,roleReads=0,lastRegisterQuery=null
const pmQueries=[]
let bulkScenario=false
const bulkWrites=[],bulkSaved=new Set()
const bulkStamp='2026-12-02T10:00:00Z'
let pmVersion=1,pmOutcomes=0,pmReschedules=0,pmAssignments=0,pmCanReassign=true,pmOutcome=null,pmAssigned='',newCampaign=null
const pmUpdatedAt=()=> '2026-12-02T10:00:'+String(pmVersion).padStart(2,'0')+'Z'
const pmMeeting=()=>({id:'101',account:'Example Client',company:'Example Prospect',prospect:'Example Buyer',prospectEmail:'buyer@example.test',prospectPhone:'555-0123',sdrEmail:'sdr@example.test',atl:'Example ATL',assignedPmMemberId:pmAssigned,assignedPmName:pmAssigned?'Example PM':'Unassigned',clientInvited:true,inviteAccepted:null,inviteAcceptedSource:'QFR_SOURCE',inviteAcceptedUpdatedAt:'',inviteAcceptedUpdatedBy:'',inviteAcceptedReason:'',meetingDateCt:today,meetingDateLocal:today,meetingTimeCt:pmReschedules?'10:00':'09:30',meetingTimeLocal:pmReschedules?'10:00 AM':'9:30 AM',meetingTimezone:'America/Chicago',meetingDatetimeIst:'',approved:true,approval:'Approved',status:pmOutcome?'Show':'Pending',origin:'CHUCK',writable:true,rescheduleAllowed:true,proposal:null,followupCount:1,latestFollowup:null,followupConfirmed:false,rescheduleCount:pmReschedules,pmOutcome,activityVersion:pmVersion,masterUpdatedAt:pmUpdatedAt()})
page.on('pageerror',e=>errors.push(e.message))
const people=[{user_id:1,display_name:'Example SDR',role:'SDR',team:'SDR'},{user_id:2,display_name:'Example ATL',role:'ATL',team:'SDR'},{user_id:3,display_name:'Example TL',role:'TL',team:'SDR'},{user_id:4,display_name:'Example COE',role:'COE',team:'COE'},{user_id:5,display_name:'Example COE ATL',role:'COE_ATL',team:'COE'},{user_id:6,display_name:'Example COE TL',role:'COE_TL',team:'COE'},{user_id:7,display_name:'Example PM',role:'PM',team:'APM'},{user_id:8,display_name:'Example APM',role:'APM',team:'APM'}]
const line=(user_id,manager_user_id,relation_scope)=>({user_id,manager_user_id,relation_scope})
const assign=(user_id,responsibility)=>({client_id:2001,user_id,responsibility,display_name:people.find(p=>p.user_id===user_id).display_name})
const ct=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),today=['year','month','day'].map(k=>ct.find(x=>x.type===k)?.value).join('-')
const monthStart=today.slice(0,7)+'-01',lastMonthEnd=new Date(Date.parse(monthStart+'T00:00:00Z')-86400000).toISOString().slice(0,10),lastMonthStart=lastMonthEnd.slice(0,7)+'-01'
const dayShift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
const priorPeriod=(from,to)=>({from:dayShift(from,-(Math.round((Date.parse(to)-Date.parse(from))/86400000)+1)),to:dayShift(from,-1)})
const q={response_id:101,client_id:2001,client_name:'Example Client',company:'Example Prospect',qbo:'Meeting',booked_date:today,achievement_date:today,eligible:1,approval:'Approved',approval_status:'APPROVED',sdr_user_id:1,sdr_evidence:'RECORDED'}
const data={ok:true,from:today,to:today,today,generated_at:new Date().toISOString(),read_only:true,viewer_user_id:1,people,lines:[line(1,2,'SDR_ATL'),line(2,3,'ATL_TL'),line(4,5,'ORG_MANAGER'),line(5,6,'ORG_MANAGER')],clients:[{client_id:2001,client_name:'Example Client'}],assignments:[assign(2,'ATL'),assign(4,'COE'),assign(8,'APM')],campaigns:[{client_id:2001,campaign_id:'2001-01-12-2026',title:'Example campaign',status:'DRAFT',due_date:today,owner:'Example PM',hypothesis:'Example hypothesis',objective:'Example objective',industry:'Industry',geography:'Region'}],tasks:[{client_id:2001,campaign_id:'2001-01-12-2026',record_id:'task',title:'Example task',status:'PENDING',due_date:today,stage:'Planning',owner_user_id:7,owner:'Example PM',requires_approval:1}],qbos:[q,{...q,response_id:102,eligible:0,approval:'Pending / unverified',approval_status:'PENDING',sdr_evidence:'CURRENT_DIRECTORY'}],followups:[{response_id:101,client_id:2001,client_name:'Example Client',company:'Example Prospect',owner_user_id:1,due_at:today+'T00:00:00Z'}],meetings:[{response_id:101,client_id:2001,client_name:'Example Client',company:'Example Prospect',date_ct:today,time_ct:'09:30',pm_user_id:7,pm:'Example PM',approval:'Approved',outcome:'Show',outcome_source:'PM recorded',rating:8}],workbooks:[{workbook_id:2001261201001,client_id:2001,client_name:'Example Client',workbook_name:'Example workbook.xlsx',processed_at:today+'T00:00:00Z',total_rows:200,sharing_status:'SHARED',verification_status:'APPROVED'}],delivery:[{client_id:2001,client_name:'Example Client',next_due:today}],verifications:[],qbo_truncated:false,followup_truncated:false,meeting_truncated:false}
const campaignVersions=new Map(),campaignRevision=new Map(),campaignBriefs=new Map(),campaignTaskState=new Map(),campaignEvidence=new Map(),deliverableStates=new Map(),briefVersions=new Map();
const taskWrites=[];
const fixtureBrief=c=>({type:'NEW',angle:'INDUSTRY',executionMonth:c.due_date.slice(0,7),slot:1,previousCampaignId:'',objective:c.objective||'',hypothesis:c.hypothesis||'',products:[],industries:[],subIndustries:[],geographies:[],companyTypes:[],companySize:'',applications:[],buyerFunctions:[],designations:[],qualification:'',exclusions:'',clientInstructions:'',references:[],targetCompanies:null,targetContacts:null,targetQbos:null,minimumRunDays:21})
const allCampaigns=()=>newCampaign?[...data.campaigns,newCampaign]:data.campaigns
const briefVersion=c=>briefVersions.get(c.campaign_id)??(c===newCampaign?0:1)
const currentBrief=c=>campaignBriefs.get(c.campaign_id)||(briefVersion(c)?fixtureBrief(c):{...fixtureBrief(c),type:'',angle:'',slot:null})
const campaignRecord=c=>({record_id:c.campaign_id,campaign_id:c.campaign_id,client_id:c.client_id,client_name:'Example Client',record_type:'CAMPAIGN',title:c.title,status:c.status,owner_user_id:7,owner_name:c.owner,due_date:c.due_date,record_version:campaignRevision.get(c.campaign_id)||0,created_by_user_id:7,updated_by_user_id:null,created_at_utc:today+'T00:00:00Z',updated_at_utc:today+'T00:00:00Z',tasks_total:10,tasks_completed:['PLAN-01',...fixtureDefinitions.map(d=>d[0])].filter(code=>taskState(c,code)==='COMPLETED').length,payload:{objective:currentBrief(c).objective,hypothesis:currentBrief(c).hypothesis,industry:c.industry,geography:c.geography,brief:currentBrief(c),briefVersion:briefVersion(c),storagePrefix:'clients/2001/'+c.campaign_id+'/'}})
const fixtureOffsets={'PLAN-01':-10,'PLAN-02':-9,'LIST-01':-7,'LIST-02':-5,'CONTENT-01':-5,'CONTENT-02':-5,'PREP-01':-2,'LAUNCH-01':0,'REVIEW-01':14,'REVIEW-02':21};
const campaignTask=c=>({...campaignRecord(c),due_date:dayShift(c.due_date,fixtureOffsets['PLAN-01']),record_id:c.campaign_id+':TASK:PLAN-01',record_type:'TASK',title:'Example task',status:taskState(c,'PLAN-01'),record_version:campaignTaskState.has(c.campaign_id)?1:0,payload:{stage:'Planning',taskCode:'PLAN-01',responsibility:'OWNER',requiresApproval:false}})
const fixtureDefinitions=[['PLAN-02','Define ideal customer profile',2,'ATL','Planning'],['LIST-01','Prepare prospect list',4,'COE','Prospect List'],['LIST-02','Review prospect list',2,'ATL','Prospect List'],['CONTENT-01','Prepare email drafts',7,'OWNER','Content'],['CONTENT-02','Publish calling playbook',2,'ATL','Content'],['PREP-01','Confirm SDR readiness',2,'ATL','Preparation'],['LAUNCH-01','Confirm campaign launch',7,'OWNER','Launch'],['REVIEW-01','Review performance',7,'OWNER','Review'],['REVIEW-02','Record continuation decision',7,'OWNER','Review']];
const taskState=(c,code)=>(code==='PLAN-01'?campaignTaskState.get(c.campaign_id):deliverableStates.get(c.campaign_id+':'+code))??(c!==newCampaign&&['PLAN-01','PLAN-02'].includes(code)?'COMPLETED':'PENDING');
const recordState=(c,code,status)=>code==='PLAN-01'?campaignTaskState.set(c.campaign_id,status):deliverableStates.set(c.campaign_id+':'+code,status);
const fixtureTasks=c=>[campaignTask(c),...fixtureDefinitions.map(([code,title,owner_user_id,responsibility,stage])=>({...campaignRecord(c),due_date:dayShift(c.due_date,fixtureOffsets[code]),record_id:c.campaign_id+':TASK:'+code,record_type:'TASK',title,owner_user_id,owner_name:people.find(p=>p.user_id===owner_user_id).display_name,status:taskState(c,code),record_version:deliverableStates.has(c.campaign_id+':'+code)?1:0,payload:{taskCode:code,responsibility,stage,requiresApproval:code==='LIST-02'}}))];
const viewerId=()=>people.find(p=>p.role.toLowerCase()===sessionRole)?.user_id;
const fixtureTaskRights=tasks=>Object.fromEntries(tasks.map(t=>[t.record_id,t.payload.responsibility==='COE'?researchRole()&&t.owner_user_id===viewerId():['pm','atl','tl','sdr','apm'].includes(sessionRole)]));
const fixtureWorkflow=c=>Object.fromEntries(fixtureTasks(c).map(t=>{
 const code=t.payload.taskCode,complete=t.status==='COMPLETED';
 return [t.record_id,{code,requirements:code==='PLAN-01'?['Saved structured brief','Objective','Hypothesis']:['Submitted '+t.title],missing:complete?[]:code==='PLAN-01'?['Record hypothesis']:['Deliverable not submitted'],dependencies:code==='PLAN-02'||code==='CONTENT-01'?['PLAN-01']:code==='CONTENT-02'?['PLAN-02']:[],needsNote:['LIST-02','PREP-01','LAUNCH-01','REVIEW-01','REVIEW-02'].includes(code),needsLaunchDate:code==='LAUNCH-01',needsDecision:code==='REVIEW-02',validated:complete,historicalGap:false}];
}));
const campaignPermissions=()=>{const editable=mockSuperAdmin||['pm','atl','tl','sdr','apm'].includes(sessionRole);return {brief:editable,objective:editable,targeting:editable,email:editable,call:editable}}
const researchRole=()=>['coe','coe_atl','coe_tl'].includes(sessionRole)||mockSuperAdmin;
const researchTask=(c,review=false)=>({...campaignRecord(c),record_id:c.campaign_id+':TASK:'+(review?'LIST-02':'LIST-01'),record_type:'TASK',title:review?'Review and approve prospect list':'Prepare prospect list',status:review?'PENDING':researchStatus,owner_user_id:review?2:researchOwner,owner_name:people.find(p=>p.user_id===(review?2:researchOwner))?.display_name,record_version:review?0:researchVersion,payload:{stage:'Prospect List',taskCode:review?'LIST-02':'LIST-01',responsibility:review?'ATL':'COE',requiresApproval:review}});
const researchGate=c=>({[researchTask(c).record_id]:{code:'LIST-01',requirements:['Verified workbook'],missing:researchBook?[]:['Map verified prospect workbook evidence'],dependencies:['PLAN-02'],needsNote:false,needsLaunchDate:false,needsDecision:false,validated:researchStatus==='COMPLETED',historicalGap:false},[researchTask(c,true).record_id]:{code:'LIST-02',requirements:['ATL review'],missing:researchStatus==='COMPLETED'?[]:['Complete LIST-01'],dependencies:['LIST-01'],needsNote:true,needsLaunchDate:false,needsDecision:false,validated:false,historicalGap:false}});
const workbookSource={id:2001261201001,kind:'WORKBOOK',label:'Example workbook.xlsx',date:today,owner:null,preparedRows:200,sharing:'SHARED',verification:'APPROVED'};
const contentSnapshot=c=>({ok:true,campaignId:c.campaign_id,expectedVersion:campaignRevision.get(c.campaign_id)||0,brief:currentBrief(c),briefVersion:briefVersion(c),permissions:campaignPermissions(),scripts:['CALL_PLAYBOOK','EMAIL_SEQUENCE'].map(kind=>{const editable=kind==='CALL_PLAYBOOK'?campaignPermissions().call:campaignPermissions().email;const history=(campaignVersions.get(c.campaign_id)||[]).filter(v=>v.payload.kind===kind&&(editable||v.status==='PUBLISHED'));return {kind,editable,history,published:history.find(v=>v.status==='PUBLISHED')||null,latest:history[0]||null,historyTruncated:false}})})
const sdrRow=()=>({id:'101',is_own:1,sdr:'Example SDR',sdr_user_id:1,contact_number:'555-0123',prospect_email:'buyer@example.test',job_title:'Buyer',client:'Example Client',client_id:2001,company:'Example Prospect',prospect:'Example Buyer',type:'Meeting',booked:today,achievement:today,qualifying:1,meeting_date:today,meeting_time:storyReschedules?'10:00':'09:30',approval:'Approved',outcome:'Pending / other',pm:'Example PM',invite:'Yes',confirmation:'Confirmed',next_followup:null,followups:1,last_followup:'NO_ANSWER',followup_state:storyFollowups?'No pending task':'Due today',due_today:storyFollowups?0:1,overdue:0,upcoming_callback:0,awaiting_confirmation:1,call_confirmed:0,followup_exhausted:0,followup_unknown:0,reschedulable:1})
const storyMeetingFixture=()=>({...data.meetings[0],contact_number:'555-0123',prospect_name:'Example Buyer',prospect_rsvp:'Accepted',client_rsvp:'No response',call_confirmation:'Confirmed',followup_count:1,followup_state:'Call confirmed',sdr_name:'Example SDR',recorded_atl:'Example ATL',time_ct:pmReschedules?'10:00':'09:30',pm:pmAssigned?'Example PM':'Unassigned',outcome:pmOutcome?'Show':'Pending / other',...(sessionRole==='pm'?{assigned:pmAssigned?1:0,assignment_version:pmVersion,assignment_updated_at:pmUpdatedAt()}: {})})
const storyMeetingFixtures=()=>bulkScenario?[201,202,203].map(id=>({...storyMeetingFixture(),response_id:id,company:'Bulk prospect '+id,outcome:'Pending / other',approval:'Approved',pm:id===203||bulkSaved.has(id)?'Example PM':'Unassigned',assigned:id===203||bulkSaved.has(id)?1:0,assignment_version:bulkSaved.has(id)?2:1,assignment_updated_at:bulkStamp})): [storyMeetingFixture()]
const payload=url=>{const view=url.searchParams.get('view');if(view==='portfolio')return {...data,qbos:[{client_id:2001,month:today.slice(0,7),qbos:1,approved_meetings:1,ndas:0,rfqs:0}],bookings:[{client_id:2001,booked:2,approved:1,rejected:0}],outcomes:[{client_id:2001,outcome:'Show',n:1}]};return data}
let allocationReads=0,allocationWrites=0,allocationPerformanceReads=0,allocationPatch=null,dailyWrites=0
const dailyDays=[today,dayShift(today,1),dayShift(today,2)]
let dailyFixture={ok:true,version:2,viewerId:1,canEdit:true,today,days:dailyDays,people:[{id:1,name:'Example SDR',leave:{[today]:false,[dailyDays[1]]:false,[dailyDays[2]]:false}},{id:9,name:'Teammate SDR',leave:{[today]:false,[dailyDays[1]]:false,[dailyDays[2]]:false}}],clients:[{id:2001,name:'Example Client',editable:true}],rows:[{clientId:2001,sdrId:1,standardCalls:525,overrides:{},editable:true},{clientId:2001,sdrId:9,standardCalls:100,overrides:{},editable:true}]}
let allocationFixture={ok:true,version:1,standard:350,role:'TL',canEdit:true,canSetDefault:true,warnings:[],unassigned:[],clusters:[{id:2,name:'Example ATL',override:null,incoming:0,outgoing:0}],people:[{id:1,name:'Example SDR',home:2,capacity:350,override:null,outsideAssigned:0,external:[]}],accounts:[{id:2001,name:'Example Client',cluster:2,target:600,alloc:{'1':25},version:1,editable:true}]}
await page.route(base+'/**',async route=>{
 const url=new URL(route.request().url())
 const respond=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)})
 if(url.pathname==='/api/lynx-call-allocation'){
  if(url.searchParams.get('view')==='daily'){
   if(route.request().method()==='POST'){
    assert.ok(['atl','tl'].includes(sessionRole));dailyWrites++
    const p=route.request().postDataJSON();assert.equal(p.expectedVersion,2);assert.deepEqual(p.leaves,[{sdrId:1,date:today,onLeave:true}]);assert.deepEqual(p.allocations,[{clientId:2001,sdrId:1,date:today,calls:0},{clientId:2001,sdrId:9,date:today,calls:625}])
    dailyFixture={...dailyFixture,version:3,people:[{...dailyFixture.people[0],leave:{...dailyFixture.people[0].leave,[today]:true}},dailyFixture.people[1]],rows:[{...dailyFixture.rows[0],overrides:{[today]:0}},{...dailyFixture.rows[1],overrides:{[today]:625}}]}
    return respond({ok:true,version:3,plan:dailyFixture})
   }
   assert.ok(['sdr','atl','tl'].includes(sessionRole))
   const canEdit=sessionRole!=='sdr'
   return respond({...dailyFixture,canEdit,clients:dailyFixture.clients.map(c=>({...c,editable:canEdit})),rows:dailyFixture.rows.map(r=>({...r,editable:canEdit}))})
  }
  assert.ok(['atl','tl'].includes(sessionRole))
  if(url.searchParams.get('view')==='performance'){allocationPerformanceReads++;return respond({ok:true,from:url.searchParams.get('from'),to:url.searchParams.get('to'),facts:[],callNote:'Fixture'})}
  if(route.request().method()==='POST'){
   allocationWrites++;const patch=route.request().postDataJSON();assert.equal(patch.expectedVersion,1)
   if(allocationWrites===1){allocationPatch=patch;return route.fulfill({status:429,headers:{'Retry-After':'1','Content-Type':'application/json'},body:JSON.stringify({ok:false,error:'Allocation request limit reached.'})})}
   assert.deepEqual(patch,allocationPatch,'Retry uses the same draft and version')
   assert.deepEqual(patch.clients,[{clientId:2001,atlId:2,target:600,alloc:{'1':525}}])
   allocationFixture={...allocationFixture,version:2,accounts:[{...allocationFixture.accounts[0],version:2,alloc:{'1':525}}]}
   return respond({ok:true,version:2,plan:allocationFixture})
  }
  allocationReads++;return respond(allocationFixture)
 }
 if(url.pathname==='/api/lynx-auth/status')return respond({ok:true,enabled:true})
 if(url.pathname==='/api/lynx-auth/session')return signedIn?respond({ok:true,user:{id:'test-employee',name:people.find(p=>p.role.toLowerCase()===sessionRole)?.display_name||'Management viewer',role:sessionRole,admin:mockSuperAdmin,superAdmin:mockSuperAdmin,readOnly:sessionRole==='management'}}):route.fulfill({status:401,contentType:'application/json',body:'{"ok":false}'})
 if(url.pathname==='/api/lynx-auth/directory')return respond({ok:true,people:[{id:'test-employee',name:'Example SDR'}]})
 if(url.pathname==='/api/lynx-auth/start'){assert.equal(route.request().method(),'POST');assert.deepEqual(route.request().postDataJSON(),{employeeId:'test-employee'});otpStarts++;return respond({ok:true,challengeId:'fixture-challenge'})}
 if(url.pathname==='/api/lynx-auth/verify'){assert.equal(route.request().method(),'POST');const input=route.request().postDataJSON();assert.equal(input.challengeId,'fixture-challenge');otpVerifies++;if(input.code!=='12345678')return route.fulfill({status:403,contentType:'application/json',body:'{"ok":false}'});signedIn=true;return respond({ok:true})}
 if(url.pathname==='/api/lynx-auth/logout'){signedIn=false;return respond({ok:true})}
 if(url.pathname==='/api/lynx-auth/activity')return respond({ok:true})
 if(url.pathname==='/api/lynx-auth/sdrtl/access')return sessionRole==='tl'?respond({ok:true,allowed:true,canPlan:true}):route.fulfill({status:403,contentType:'application/json',body:'{"ok":false}'})
 if(url.pathname==='/api/lynx-auth/sdrtl/client-target'){
  assert.equal(sessionRole,'tl');assert.equal(route.request().method(),'POST');const input=route.request().postDataJSON();assert.deepEqual(input,{clientId:2001,month:today.slice(0,7),targetQbos:12,expectedVersion:1,reason:'Agreed monthly target'});targetQbos=input.targetQbos;targetVersion++;targetWriteCalls++;return respond({ok:true,saved:true,version:targetVersion})
 }
 if(url.pathname==='/api/prototype/client-targets')return respond({ok:true,month:url.searchParams.get('month'),today,from:url.searchParams.get('month')+'-01',through:today,clients:[{client_id:2001,client_name:'Example Client',target_qbos:targetQbos,actual:3,version:targetVersion,changed_at_utc:null}]})
 if(url.pathname==='/api/lynx-auth/story/sdr-register'){assert.equal(sessionRole,'sdr');lastRegisterQuery=Object.fromEntries(url.searchParams);const row=sdrRow();return respond({ok:true,prior_total:12,prior_from:'2026-11-01',prior_to:'2026-11-30',...(url.searchParams.get('analytics')==='1'?{prior_from:priorPeriod(lastRegisterQuery.from,lastRegisterQuery.to).from,prior_to:priorPeriod(lastRegisterQuery.from,lastRegisterQuery.to).to,prior_daily:[{day:priorPeriod(lastRegisterQuery.from,lastRegisterQuery.to).from,total:12}]}:{}),assigned_clients:[{client_id:2001,client_name:'Example Client'},{client_id:2002,client_name:'Zero Client'}],schedule_summary:[{day:today,total:21}],qbos:Array.from({length:31},(_,i)=>({...row,id:String(101+i)})),meetings:Array.from({length:21},(_,i)=>({...row,id:String(101+i)})),qbo_truncated:false,meeting_truncated:false,canReschedule:true})}
 if(url.pathname==='/api/lynx-auth/story/sdr-cluster-meetings'){
  assert.equal(sessionRole,'sdr')
  assert.equal(route.request().method(),'GET')
  const owner=sdrRow(),peer={...owner,id:'901',company:'Cluster Peer Prospect',sdr:'Peer SDR',sdr_user_id:9,is_own:0,contact_number:null,prospect_email:null,reschedulable:0,meeting_time:'13:00'}
  return respond({ok:true,scope:'cluster',cluster_name:'Example ATL',member_count:2,meetingFrom:url.searchParams.get('from'),meetingTo:url.searchParams.get('to'),meetings:[peer,owner],meeting_truncated:false,schedule_summary:[{day:today,total:2}]})
 }
 if(url.pathname==='/api/lynx-auth/story/sdr-meeting')return respond({ok:true,meeting:{id:url.searchParams.get('id'),account:'Example Client',company:'Example Prospect',prospect:'Example Buyer',prospectEmail:'buyer@example.test',origin:'CHUCK',meetingDateLocal:today,meetingTimeLocal:'9:30 AM',meetingTimezone:'America/Chicago',meetingDateCt:today,meetingTimeCt:'09:30',rescheduleAllowed:true,activityVersion:1,masterUpdatedAt:'2026-12-01T00:00:00Z',status:'Pending',approval:'Approved'},timeline:[{id:'book',type:'APPROVED',at:'2026-12-01T10:00:00Z',actor:'Example ATL',status:'',notes:'',from:'',to:''}],followups:[{number:1,at:'2026-12-01T14:30:00Z',status:'NO_ANSWER',notes:'Previous DNP',actor:'Example SDR'}],followup:{version:1,masterUpdatedAt:'2026-12-01T00:00:00Z',count:1+storyFollowups,pending:storyFollowups?null:{id:'pending-1',stage:'H2',due:'2026-12-02T10:00:00Z'},planned:storyFollowups?[]:[{id:'pending-1',stage:'H2',due:'2026-12-02T10:00:00Z',reminder:'SENT'}],reason:storyFollowups?'No due follow-up':''}})
 if(url.pathname==='/api/lynx-auth/story/sdr-followup'){const x=route.request().postDataJSON();assert.equal(sessionRole,'sdr');assert.equal(x.id,'101');assert.equal(x.pendingTaskId,'pending-1');assert.equal(x.status,'NO_ANSWER');assert.equal(x.notes,'DNP from Story');assert.equal('actor' in x,false);storyFollowups++;return respond({ok:true,saved:true})}
 if(url.pathname==='/api/lynx-auth/story/sdr-reschedule'){const x=route.request().postDataJSON();assert.equal(sessionRole,'sdr');assert.equal(x.id,'101');assert.equal(x.expectedVersion,1);assert.equal(x.newClock,'10:00');assert.equal('actor' in x,false);assert.match(x.requestId,/^[0-9a-f-]{36}$/i);storyReschedules++;return respond({ok:true,saved:true,meetingCt:today+'T10:00:00',warning:'Check external calendar'})}
 if(url.pathname==='/api/lynx-auth/pm/access'&&['atl','tl'].includes(sessionRole)){assert.equal(route.request().method(),'GET');return respond({ok:true,allowed:false,role:sessionRole,readOnly:false,canOutcome:false,canReschedule:false,canUpdateInvite:false,canAssignPm:false,canReassignPm:false})}
 if(url.pathname.startsWith('/api/lynx-auth/pm/')){
  assert.equal(sessionRole,'pm')
  const action=url.pathname.split('/').at(-1)
  if(action==='access')return respond({ok:true,role:'pm',readOnly:false,canOutcome:true,canReschedule:true,canUpdateInvite:false,canAssignPm:true,canReassignPm:pmCanReassign})
  if(action==='pms')return respond({ok:true,options:[{value:'U0000000007',label:'Example PM'}]})
  if(action==='meeting'){assert.equal(url.searchParams.get('id'),'101');return respond({ok:true,meeting:pmMeeting(),timeline:[{eventId:'fixture-event',type:'APPROVED',at:pmUpdatedAt(),actor:'Example ATL',notes:'Original event',from:null,to:null,verdict:'',status:''}],followups:[{number:1,at:pmUpdatedAt(),status:'NO_ANSWER',notes:'Original follow-up',actor:'Example SDR'}]})}
  assert.ok(['assign','outcome','reschedule'].includes(action),'Story should not fetch a duplicate native meeting table')
  assert.equal(route.request().method(),'POST')
  const x=route.request().postDataJSON()
  if(action==='assign'&&bulkScenario){
   assert.ok(['201','202'].includes(x.id));assert.equal(x.expectedVersion,1);assert.equal(x.expectedUpdatedAt,bulkStamp);assert.equal(x.assignedPmMemberId,'U0000000007');assert.equal('actor' in x,false);assert.match(x.requestId,/^[0-9a-f-]{36}$/i);bulkWrites.push(x.id)
   if(x.id==='202')return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({ok:false,error:'Meeting changed. Reload before saving.'})})
   bulkSaved.add(Number(x.id));return respond({ok:true,saved:true,notification:'SENT'})
  }
  assert.equal(x.id,'101');assert.equal(x.expectedVersion,pmVersion);assert.equal(x.expectedUpdatedAt,pmUpdatedAt());assert.equal('actor' in x,false);assert.match(x.requestId,/^[0-9a-f-]{36}$/i)
  if(action==='assign'){assert.equal(x.assignedPmMemberId,'U0000000007');pmAssigned=x.assignedPmMemberId;pmAssignments++}
  if(action==='outcome'){assert.equal(x.prospectShowed,true);assert.equal(x.clientShowed,true);assert.equal(x.rating,8);assert.equal(x.notes,'Story outcome fixture');pmOutcomes++;pmOutcome={prospectShowed:true,clientShowed:true,rating:8,notes:x.notes,at:pmUpdatedAt(),actor:'Example PM'}}
  if(action==='reschedule'){assert.equal(x.newClock,'10:00');assert.equal(x.newZone,'America/Chicago');assert.equal(x.prospectEmail,'buyer@example.test');pmReschedules++}
  pmVersion++;return respond({ok:true,notification:'SENT'})
 }
 if(url.pathname==='/api/ops-campaigns/clients'){assert.ok(['pm','atl','tl','coe','coe_atl','coe_tl','apm','sdr'].includes(sessionRole));return respond({ok:true,clients:data.clients,canCreate:sessionRole!=='coe'})}
 if(url.pathname==='/api/ops-campaigns'&&route.request().method()==='POST'){assert.equal(sessionRole,'pm');assert.equal(newCampaign,null);const x=route.request().postDataJSON();assert.equal(x.clientId,2001);assert.equal(x.name,'Story campaign fixture');assert.match(x.requestId,/^[0-9a-f-]{36}$/i);assert.equal(x.brief,undefined);assert.equal(x.objective,'Find qualified buyers');newCampaign={client_id:2001,campaign_id:'2001-02-12-2026',title:x.name,status:'DRAFT',due_date:x.launchDate,owner:'Example PM',objective:x.objective,hypothesis:'',industry:'',geography:''};return respond({ok:true,campaign_id:newCampaign.campaign_id,storage_status:'INITIALIZED'})}
 if(url.pathname==='/api/ops-campaigns/research-register'){
  assert.ok(researchRole(),'COE queue requires actual verified role or admin');
  const rows=allCampaigns().map(c=>({campaign_id:c.campaign_id,client_id:c.client_id,title:c.title,status:c.status,launch_date:c.due_date,created_at_utc:today+'T00:00:00Z',client_active:1,client_name:'Example Client',campaign_owner:c.owner,simulation:0,research_id:researchTask(c).record_id,research_status:researchStatus,research_owner_id:researchOwner,research_owner:researchTask(c).owner_name,research_due:today,review_id:researchTask(c,true).record_id,review_status:'PENDING',review_owner:'Example ATL',review_due:today,mapped_workbooks:researchBook?.link.campaign_id===c.campaign_id?1:0}));
  return respond({ok:true,rows,total:rows.length,next:null,today,viewerUserId:mockSuperAdmin?7:people.find(p=>p.role.toLowerCase()===sessionRole).user_id,canAdmin:mockSuperAdmin})
 }
 if(url.pathname==='/api/ops-campaigns/client-register'){assert.ok(['pm','atl','tl','coe','coe_atl','coe_tl','apm','sdr'].includes(sessionRole));const total=allCampaigns().length,done=allCampaigns().flatMap(fixtureTasks).filter(t=>t.status==='COMPLETED').length;return respond({ok:true,today,clients:[{client_id:2001,client_name:'Example Client',open_campaigns:total,live_campaigns:0,draft_campaigns:total,other_campaigns:0,closed_campaigns:0,archived_campaigns:0,simulations:0,total_tasks:total*10,completed_tasks:done,pending_tasks:total*10-done,blocked_tasks:0,overdue_tasks:0,unassigned_tasks:0,my_open_tasks:allCampaigns().flatMap(fixtureTasks).filter(t=>t.owner_user_id===viewerId()&&t.status!=='COMPLETED').length}]})}
 if(url.pathname==='/api/ops-campaigns'&&route.request().method()==='GET'){assert.ok(['pm','atl','tl','coe','coe_atl','coe_tl','apm','sdr'].includes(sessionRole));const selected=url.searchParams.get('clientId');assert.ok(selected===null||selected==='2001');return respond({ok:true,client:selected?data.clients[0]:null,campaigns:allCampaigns().map(campaignRecord),scan_truncated:false})}
 if(url.pathname==='/api/ops-campaigns/choices'){assert.equal(url.searchParams.get('clientId'),'2001');return respond({ok:true,campaigns:allCampaigns().map(c=>({campaign_id:c.campaign_id,title:c.title})),scan_truncated:false})}
 if(url.pathname.startsWith('/api/ops-campaigns/')){
  assert.ok(['pm','atl','tl','coe','coe_atl','coe_tl','apm','sdr'].includes(sessionRole),'No write or private read from unrelated preview roles');
  const [, , , id,...rest]=url.pathname.split('/'),c=allCampaigns().find(c=>c.campaign_id===id);assert.ok(c,'Must open a canonical fixture campaign');
  if(researchRole()&&!rest.length)return respond({ok:true,campaign:campaignRecord(c),viewerUserId:viewerId(),initialBrief:fixtureBrief(c),tasks:[researchTask(c),researchTask(c,true)],notes:researchNotes,events:[],metrics:[],documents:[],workflow:researchGate(c),taskPermissions:fixtureTaskRights([researchTask(c),researchTask(c,true)]),scan_truncated:false,canAdmin:mockSuperAdmin});
  if(researchRole()&&rest[0]==='evidence'){
   const permissions={workbook:true,qbo:mockSuperAdmin,correct:mockSuperAdmin};
   if(rest[1]==='choices'){assert.equal(url.searchParams.get('kind'),'WORKBOOK');return respond({ok:true,choices:[{source:workbookSource,mapping:researchBook?.link||null,unavailable:false}],truncated:false})}
   if(route.request().method()==='POST'){const x=route.request().postDataJSON();assert.equal(x.kind,'WORKBOOK');assert.equal(x.sourceId,workbookSource.id);assert.equal(x.action,'MAP');assert.equal(researchBook,null);researchBook={source:workbookSource,link:{record_id:id+':METRIC:EVIDENCE:'+x.requestId,campaign_id:id,client_id:2001,record_version:0,evidenceKind:'WORKBOOK',sourceId:x.sourceId,created_by_user_id:4,mapper:'Example COE'}};return respond({ok:true})}
   const entries=researchBook?.link.campaign_id===id?[researchBook]:[];
   return respond({ok:true,permissions,integrityReady:true,entries,metrics:{mappedQbos:0,mappedWorkbooks:entries.length,qualifyingQbos:0,meetings:0,ndas:0,rfqs:0,approvalRate:null,showRate:null,preparedRows:entries.length?200:0,unresolvedQbos:0,unresolvedWorkbooks:0,daily:[]},truncated:false,workbookUnavailable:false})
  }
  if(researchRole()&&rest[0]==='tasks'){
   const x=route.request().postDataJSON();assert.equal(decodeURIComponent(rest[1]),researchTask(c).record_id);
   if(rest[2]==='notes'){assert.equal(x.category,'CLARIFICATION_REQUEST');assert.equal(x.text,'Confirm the target buyer titles');researchNotes.push({...researchTask(c),record_id:id+':NOTE:fixture',record_type:'NOTE',title:'Task note',created_by_name:'Example COE',created_by_user_id:4,payload:{taskId:researchTask(c).record_id,...x}});return respond({ok:true,note_id:id+':NOTE:fixture'})}
   assert.equal(sessionRole,'coe');assert.equal(x.expectedVersion,researchVersion);assert.ok(researchBook);researchStatus=x.status;researchVersion++;return respond({ok:true,status:researchStatus,record_version:researchVersion})
  }
  if(rest[0]==='admin'&&mockSuperAdmin){
   if(route.request().method()==='GET')return respond({ok:true,people:people.map(p=>({user_id:p.user_id,display_name:p.display_name,role:p.role})),truncated:false});
   const x=route.request().postDataJSON();assert.equal(x.action,'UPDATE_TASK');assert.equal(x.taskId,researchTask(c).record_id);assert.equal(x.expectedVersion,researchVersion);assert.equal(x.reason,'Correct research assignment');researchOwner=x.ownerUserId;researchStatus=x.status;researchVersion++;researchAdminWrites++;return respond({ok:true})
  }
  if(!rest.length){const tasks=fixtureTasks(c);return respond({ok:true,campaign:campaignRecord(c),viewerUserId:viewerId(),initialBrief:fixtureBrief(c),tasks,notes:[],events:[],metrics:[],documents:[],workflow:fixtureWorkflow(c),taskPermissions:fixtureTaskRights(tasks),scan_truncated:false,canAdmin:mockSuperAdmin})}
  if(rest[0]==='activity-metrics'){
   assert.equal(route.request().method(),'GET','Unlaunched fixture activity must be read-only');
   return respond({ok:true,rows:{},totals:{callsMade:0,callsConnected:0,emailsSent:0,repliesReceived:0},editable:false,launch:null,today,expectedVersion:campaignRevision.get(id)||0});
  }
  if(rest[0]==='continuation'){
   assert.equal(route.request().method(),'GET','Unlaunched fixture cannot extend');
   return respond({ok:true,cycles:[],plannedThrough:null,decision:null,reviewVersion:null,reviewDue:null,canManage:false,expectedVersion:campaignRevision.get(id)||0,today,briefVersion:briefVersion(c)});
  }
   if(rest[0]==='evidence'){
    const manager=['pm','atl','tl'].includes(sessionRole),permissions={qbo:manager,workbook:sessionRole==='coe',correct:manager},source={id:101,kind:'QBO',label:'Example Prospect',date:today,bookedDate:today,clientId:2001,clientName:'Example Client',owner:'Example SDR',ownerId:1,qboType:'Meeting',approval:'Approved',outcome:'Show',eligible:true};
    const crossSources=[{...source,id:201,label:'Cross-pitch A',clientId:2002,clientName:'Other Client',qboType:'NDA'},{...source,id:202,label:'Cross-pitch B',clientId:2002,clientName:'Other Client',qboType:'RFQ'}];
    if(rest[1]==='choices'){assert.ok(manager);const found=url.searchParams.get('client')==='2002'?crossSources:[source];return respond({ok:true,choices:found.map(s=>({source:s,mapping:campaignEvidence.get(s.id)?.link||null,unavailable:false})),truncated:false,options:{clients:[{id:2001,name:'Example Client'},{id:2002,name:'Other Client'}],sdrs:[{id:1,name:'Example SDR'}]}})}
    if(route.request().method()==='POST'){
     assert.ok(manager);const x=route.request().postDataJSON();assert.equal(x.kind,'QBO');
     if(x.action==='MAP_BATCH'){assert.deepEqual(x.sourceIds,[201,202]);for(const q of crossSources)campaignEvidence.set(q.id,{link:{record_id:id+':METRIC:EVIDENCE:'+x.requestId+':'+q.id,campaign_id:id,client_id:2001,sourceClientId:q.clientId,record_version:0,evidenceKind:'QBO',sourceId:q.id,created_by_user_id:2,mapper:'Example ATL'},source:q});return respond({ok:true,mapped:2})}
     assert.equal(x.sourceId,101);
     if(x.action==='UNLINK'){assert.equal(x.previousMappingId,campaignEvidence.get(101).link.record_id);campaignEvidence.delete(101)}
     else {assert.equal(x.previousMappingId,campaignEvidence.get(101)?.link.record_id||null);campaignEvidence.set(101,{link:{record_id:id+':METRIC:EVIDENCE:'+x.requestId,campaign_id:id,client_id:2001,record_version:0,evidenceKind:'QBO',sourceId:101,created_by_user_id:2,mapper:'Example ATL'},source})}
     return respond({ok:true})
    }
    const entries=[...campaignEvidence.values()].filter(e=>e.link.campaign_id===id),n=entries.filter(e=>e.source.clientId===2001).length;
    return respond({ok:true,permissions,integrityReady:true,entries,metrics:{mappedQbos:n,mappedWorkbooks:0,qualifyingQbos:n,meetings:n,ndas:0,rfqs:0,approvalRate:n?100:null,showRate:n?100:null,preparedRows:0,unresolvedQbos:0,unresolvedWorkbooks:0,daily:n?[{day:today,total:n,cumulative:n}]:[]},truncated:false,workbookUnavailable:false})
   }
  if(rest[0]==='content'&&!rest[1])return respond(contentSnapshot(c));
  if(rest[0]==='content'&&rest[1]&&route.request().method()==='POST'){
   const kind=rest[1],x=route.request().postDataJSON(),p=campaignPermissions();
   assert.equal(kind==='BRIEF'?p.brief:kind==='EMAIL_SEQUENCE'?p.email:p.call,true);
   assert.equal(x.expectedVersion,campaignRevision.get(id)||0);
   const revision=x.expectedVersion+1;campaignRevision.set(id,revision);
   const completed=[],pending=[];
   if(kind==='BRIEF'){
    assert.ok(['objective','targeting','all'].includes(x.briefScope));
    if(x.briefScope==='objective'){
     for(const k of ['products','industries','subIndustries','geographies','companyTypes','companySize','applications','buyerFunctions','designations','qualification','exclusions','clientInstructions','references'])assert.deepEqual(x.content[k],currentBrief(c)[k],'Other owner field must be unchanged: '+k);
    }
    if(x.briefScope==='targeting')for(const k of ['objective','hypothesis','targetQbos','targetCompanies','targetContacts','minimumRunDays'])assert.deepEqual(x.content[k],currentBrief(c)[k],'Targeting must preserve strategic field '+k);
    campaignBriefs.set(id,x.content);briefVersions.set(id,briefVersion(c)+1);
    const code=x.briefScope==='objective'?'PLAN-01':'PLAN-02';
    if(code==='PLAN-01'&&x.content.objective&&x.content.hypothesis||code==='PLAN-02'&&x.content.products.length&&x.content.industries.length&&taskState(c,'PLAN-01')==='COMPLETED'){recordState(c,code,'COMPLETED');completed.push(code)}else pending.push(code);
   }else{
    assert.ok(briefVersion(c)>0,'Structured brief must exist before script submission');
    campaignVersions.set(id,[{...campaignRecord(c),record_id:id+':DOCUMENT:CONTENT:'+kind+':'+revision,record_type:'DOCUMENT',status:x.publish?'PUBLISHED':'DRAFT',payload:{kind,revision,briefVersion:briefVersion(c),content:x.content}},...(campaignVersions.get(id)||[])]);
    if(x.publish){
     const code=kind==='EMAIL_SEQUENCE'?'CONTENT-01':'CONTENT-02',pre=kind==='EMAIL_SEQUENCE'?'PLAN-01':'PLAN-02';
     if(taskState(c,pre)==='COMPLETED'){recordState(c,code,'COMPLETED');completed.push(code)}else pending.push(code);
    }
   }
   return respond({ok:true,revision,briefVersion:briefVersion(c),automatic:{completed,pending}});
  }
  if(rest[0]==='tasks'&&route.request().method()==='PATCH'){
   const task=fixtureTasks(c).find(t=>t.record_id===decodeURIComponent(rest[1])),x=route.request().postDataJSON();assert.ok(task);assert.equal(fixtureTaskRights([task])[task.record_id],true);assert.equal(x.expectedVersion,task.record_version);assert.ok(['BLOCKED','IN_PROGRESS','COMPLETED'].includes(x.status));assert.ok(x.reason);taskWrites.push({id,code:task.payload.taskCode,status:x.status});recordState(c,task.payload.taskCode,x.status);return respond({ok:true,status:x.status,record_version:task.record_version+1})
  }
  assert.fail('Unexpected campaign fixture request '+url.pathname);
 }
 if(url.pathname==='/api/prototype/data'&&url.searchParams.get('view')==='organization-trend'){
  assert.equal(route.request().method(),'GET');const from=url.searchParams.get('from'),to=url.searchParams.get('to')
  const daily=Array.from({length:Math.round((Date.parse(to)-Date.parse(from))/86400000)+1},(_,i)=>({day:dayShift(from,i),total:(i+1)%3+1}))
  return respond({ok:true,from,to,today,daily})
 }
 if(url.pathname==='/api/prototype/data'&&url.searchParams.get('view')==='sdr-management'){
  assert.ok(['atl','tl'].includes(sessionRole));const from=url.searchParams.get('from'),to=url.searchParams.get('to'),p=priorPeriod(from,to),role=sessionRole.toUpperCase(),root=people.find(x=>x.role===role)
  return respond({...data,role,preview:false,owner_management:false,root,managers:[root],people:people.slice(0,3),scope:{atls:[2],sdrs:[1],ids:[1,2,3],sdrAtl:{'1':2}},from,to,prior_from:p.from,prior_to:p.to,prior:[{...q,achievement_date:p.from,booked_date:p.from}],meetingFrom:url.searchParams.get('meetingFrom'),meetingTo:url.searchParams.get('meetingTo'),meetings:[{...storyMeetingFixture(),...sdrRow(),response_id:101,atl_user_id:2,atl:'Example ATL'}],performance_meetings:[sdrRow()],meeting_truncated:false,performance_meeting_truncated:false,target_month:today.slice(0,7),targets:[{client_id:2001,target_qbos:8,actual:1,version:1}],staff_plans:null,client_plans:null,controls:null})
 }
 if(url.pathname==='/api/prototype/data'&&url.searchParams.get('view')==='pm-story'){
  assert.ok(['pm','atl','tl'].includes(sessionRole));assert.equal(route.request().method(),'GET')
  const from=url.searchParams.get('from'),to=url.searchParams.get('to'),clientId=url.searchParams.get('clientId');pmQueries.push(Object.fromEntries(url.searchParams))
  const clients=[...data.clients,{client_id:2002,client_name:'Zero Client'}],prod=[{client_id:2001,month:today.slice(0,7),qbos:1,approved_meetings:1,ndas:0,rfqs:0}]
  return respond({...data,from,to,prior_from:'2026-11-01',prior_to:'2026-11-30',meeting_from:url.searchParams.get('meetingFrom'),meeting_to:url.searchParams.get('meetingTo'),clients,qbos:prod,prior_qbos:[],bookings:[{client_id:2001,booked:2,approved:1,rejected:0}],prior_bookings:[],outcomes:[{client_id:2001,outcome:'Show',n:1}],prior_outcomes:[],trend:prod,trend_from:today.slice(0,7)+'-01',targets:[{client_id:2001,target_qbos:8,actual:1,version:1},{client_id:2002,target_qbos:null,actual:0,version:0}],target_month:today.slice(0,7),evidence:clientId==='2001'?[q]:[],evidence_truncated:false,excluded_qbos:1,campaigns:newCampaign?[...data.campaigns,newCampaign]:data.campaigns,meetings:clientId==='2002'?[]:storyMeetingFixtures()})
 }
 if(url.pathname==='/api/prototype/data'){assert.equal(route.request().method(),'GET');if(url.searchParams.get('view')==='organization-intelligence'){
    organizationReads++;
    const params=Object.fromEntries(url.searchParams),selection=resolveStorySelection(today,params);assert.ok(selection,'Valid reporting selection');assert.equal(params.from,selection.from);assert.equal(params.to,selection.to)
    const from=selection.period==='alltime'?dayShift(today,-800):selection.from,to=selection.to,prior={from:selection.priorFrom,to:selection.priorTo}
    const person={id:'s1',name:'Example SDR',cluster:'Example ATL'},c={id:'c2001',name:'Example Client',industry:'Active client',last:to,workbooks:3,prepared:450,live:1,blocked:1,overdue:2},z={id:'c2002',name:'Zero Client',industry:'Active client',last:null,workbooks:0,prepared:0,live:0,blocked:0,overdue:0},former={...z,id:'c2003',name:'Former Client',industry:'Inactive client',last:to}
    const clients=selection.scope==='inactive'?[former]:selection.scope==='all'?[c,z,former]:[c,z]
    const qbos=[...(selection.scope==='inactive'?[]:[{day:to,person:'s1',client:'c2001',type:'Meeting',count:10},{day:to,person:'s1',client:'c2001',type:'NDA',count:3},{day:to,person:'s1',client:'c2001',type:'RFQ',count:2},...(prior.to&&prior.to!==to?[{day:prior.to,person:'s1',client:'c2001',type:'Meeting',count:12}]:[])]),...(selection.scope==='active'?[]:[{day:to,person:'s1',client:'c2003',type:'NDA',count:4}])]
    return respond({ok:true,from,to,today,generated_at:new Date().toISOString(),intelligence:{people:[person,{id:'s9',name:'Zero SDR',cluster:'Example ATL'}],clients,qbos,bookings:selection.scope==='inactive'?[]:[{day:to,person:'s1',client:'c2001',type:'Approved',count:10},{day:to,person:'s1',client:'c2001',type:'Rejected',count:1}],meetings:selection.scope==='inactive'?[]:[{day:to,person:'s1',client:'c2001',type:'Show',count:3},{day:to,person:'s1',client:'c2001',type:'No show',count:1}],researchAvailable:true,unattributedWorkbooks:0,mergedWorkbooks:1,coverage:{unattributedSdr:0,unattributedClient:0,priorUnattributedSdr:0,priorUnattributedClient:0},priorFrom:prior.from,priorTo:prior.to,comparison:selection.comparison,comparisonFactor:selection.comparisonFactor,scope:selection.scope,period:selection.period}})
   }if(url.searchParams.get('view')==='organization'){organizationReads++;return respond({ok:true,from:url.searchParams.get('from'),to:url.searchParams.get('to'),today,generated_at:new Date().toISOString(),leaderboard:{sdr:[{id:'SDR-1',rank:1,name:'Example SDR',cluster:'Example ATL',members:1,total:15,meetings:10,ndas:3,rfqs:2,pace:2,approval:90,streak:3}],atl:[{id:'ATL-2',rank:1,name:'Example ATL',cluster:'Example TL',members:1,total:15,meetings:10,ndas:3,rfqs:2,pace:2,approval:90,streak:null}],tl:[{id:'TL-3',rank:1,name:'Example TL',cluster:'Department',members:1,total:15,meetings:10,ndas:3,rfqs:2,pace:2,approval:90,streak:null}],contributors:1,active_sdrs:1,attributed:15,unassigned:0,unallocated_atl:0,unallocated_tl:0},client_analysis:{rows:[{client_id:2001,client_name:'Example Client',total:15,meetings:10,ndas:3,rfqs:2,previous:12,booked:11,approved:10,rejected:1,shows:3,no_shows:1,pending_outcomes:1,workbooks:3,prepared_rows:450,live_campaigns:1,blocked_tasks:1,overdue_tasks:2},{client_id:2002,client_name:'Zero Client',total:0,meetings:0,ndas:0,rfqs:0,previous:1,booked:0,approved:0,rejected:0,shows:0,no_shows:0,pending_outcomes:0,workbooks:0,prepared_rows:0,live_campaigns:0,blocked_tasks:0,overdue_tasks:0}],research_available:true,unattributed_workbooks:0,merged_workbooks:1},contributing_clients:1,qbos:{total:15,meetings:10,ndas:3,rfqs:2},prior_qbos:{total:12,meetings:8,ndas:2,rfqs:2},previous_from:'2026-11-30',previous_to:'2026-11-30',bookings:{booked:11,approved:10,rejected:1},meetings:{scheduled:6,approved:5,shows:3,no_shows:1,pending:1,upcoming:1},research:{workbooks:3,prepared_rows:450},current:{active_clients:57,active_campaigns:6,overdue_tasks:2}})}if(url.searchParams.get('view')==='roles'){roleReads++;if(['coe','coe_atl','coe_tl','apm'].includes(sessionRole))return respond({...data,from:url.searchParams.get('from'),to:url.searchParams.get('to'),viewer_user_id:people.find(p=>p.role.toLowerCase()===sessionRole).user_id})}return respond(payload(url))}
 if(url.pathname.startsWith('/api/'))return route.fulfill({status:404,contentType:'application/json',body:'{"ok":false,"error":"Unmocked test endpoint"}'})
 const response=await route.fetch({maxRetries:route.request().method()==='GET'?2:0,url:'http://127.0.0.1:4173'+url.pathname+url.search,headers:{...route.request().headers(),host:'127.0.0.1:4173'}});return route.fulfill({response})
})
async function assertPlot(region,kind,{positive=true}={}){
 const plot=region.locator('.story-graph[data-chart-type="'+kind+'"]')
 await plot.waitFor()
 const stage=plot.locator('.story-graph-stage')
 const bounds=await stage.boundingBox()
 assert.ok(bounds&&bounds.height>=110&&bounds.height<=140&&bounds.width>100,'Story graph must have a visible compact plot area')
 assert.equal(await plot.locator('.story-graph-yaxis span').count(),3)
 assert.ok(await plot.locator('.story-graph-xaxis span').count()>0)
 assert.ok(await stage.locator('[data-plot-value]').count()>0)
 const visual=await stage.evaluate((el,kind)=>{
  const line=el.querySelector('[data-plot-line]'),mark=Array.from(el.querySelectorAll('[data-plot-value]')).find(v=>Number(v.dataset.plotValue)>0)
  const color=mark?getComputedStyle(kind==='column'?(mark.querySelector('i')||mark):mark).backgroundColor:''
  const r=mark?.getBoundingClientRect()
  return {line:line?.getAttribute('d')||'',stroke:line?getComputedStyle(line).stroke:'',positive:!!mark,markWidth:r?.width||0,markHeight:r?.height||0,color}
 },kind)
 if(kind==='line'){assert.ok(visual.line.startsWith(' M '));assert.notEqual(visual.stroke,'none');assert.notEqual(visual.stroke,'rgba(0, 0, 0, 0)')}
 if(positive){assert.equal(visual.positive,true);assert.ok(visual.markWidth>=4&&visual.markHeight>=4,'Positive values must actually render');assert.notEqual(visual.color,'rgba(0, 0, 0, 0)')}
}
mkdirSync('operations/tests/prototype-previews',{recursive:true})
try{
 const authenticateFixture=async({rejectFirst=false}={})=>{
  const search=page.getByPlaceholder('Search your name...')
  await search.fill('Example SDR')
  await page.getByText('1 name matches',{exact:false}).waitFor()
  await search.press('Enter')
  await page.getByRole('button',{name:'Continue with selected name',exact:true}).click()
  const otp=page.getByRole('textbox',{name:'Enter eight-digit verification code'})
  await otp.waitFor()
  if(rejectFirst){await otp.fill('00000000');await page.getByRole('button',{name:'Verify code',exact:true}).click();await page.getByRole('alert').getByText('Invalid or expired code.',{exact:false}).waitFor();assert.equal(signedIn,false);assert.equal(await page.locator('.og-shell').count(),0)}
  await otp.fill('12345678');await page.getByRole('button',{name:'Verify code',exact:true}).click()
 }
 await page.goto(base+'/',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/Login')
 await authenticateFixture({rejectFirst:true})
 await page.waitForURL('**/story/workspace')
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor()
 const ownAllocation=page.getByRole('region',{name:'Call allocation'})
 await ownAllocation.getByRole('table',{name:'Daily allocated calls'}).waitFor()
 assert.equal(await ownAllocation.getByRole('combobox',{name:'Allocation employee'}).inputValue(),'1')
 assert.equal(await ownAllocation.getByRole('row').count(),2)
 await ownAllocation.getByRole('combobox',{name:'Allocation employee'}).selectOption('')
 assert.equal(await ownAllocation.getByRole('row').count(),3)
 assert.equal(await ownAllocation.getByRole('button',{name:'Save Changes'}).count(),0)
 await ownAllocation.getByRole('combobox',{name:'Allocation employee'}).selectOption('1')
 console.log('PASS SDR allocation defaults to self, shows verified teammates, and exposes no write controls')
 const sdrRail=page.getByRole('complementary',{name:'SDR navigation'})
 await sdrRail.getByRole('link',{name:'Meeting execution',exact:true}).click()
 assert.equal(await page.evaluate(()=>document.activeElement?.id),'sdr-execution')
 await sdrRail.getByRole('link',{name:'Production & QBOs',exact:true}).click()
 assert.equal(await page.evaluate(()=>document.activeElement?.id),'sdr-production')
 assert.equal(otpStarts,1);assert.equal(otpVerifies,2)
 assert.equal(await page.locator('.story-entry-option').count(),0)
 await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Today’s Story',exact:true}).click()
 const storyFrame=page.frameLocator('iframe[title="Today’s Story — SDR and Client Intelligence"]')
 await storyFrame.getByRole('heading',{name:'Today’s Story.',exact:true}).waitFor()
 await storyFrame.getByRole('heading',{name:'SDR performance register',exact:true}).waitFor()
 assert.equal(await storyFrame.getByRole('tab',{name:'SDR',exact:true}).getAttribute('aria-selected'),'true')
 assert.equal(await storyFrame.getByRole('heading',{name:'Client analysis register',exact:true}).count(),0)
 await storyFrame.getByRole('tab',{name:'Client',exact:true}).click()
 await storyFrame.getByRole('heading',{name:'Client analysis register',exact:true}).waitFor()
 const orgClientRegister=storyFrame.getByRole('table',{name:'Client analysis register',exact:true})
 await orgClientRegister.waitFor()
 assert.equal(await orgClientRegister.getByRole('row').count(),3)
 await storyFrame.getByRole('button',{name:'No QBO',exact:true}).click()
 assert.equal(await orgClientRegister.getByRole('row').count(),2)
 assert.ok((await orgClientRegister.innerText()).includes('Zero Client'))
 await storyFrame.getByRole('button',{name:'Open exceptions',exact:true}).click()
 assert.ok((await orgClientRegister.innerText()).includes('Example Client'))
 await storyFrame.getByRole('button',{name:'All clients',exact:true}).click()
 await storyFrame.getByRole('textbox',{name:'Search clients'}).fill('2002')
 assert.equal(await orgClientRegister.getByRole('row').count(),2)
 await storyFrame.getByRole('textbox',{name:'Search clients'}).fill('')
 await storyFrame.getByRole('button',{name:'Expand window',exact:true}).click()
 await storyFrame.getByRole('dialog').getByRole('heading',{name:'All recorded observations'}).waitFor()
 await storyFrame.getByRole('button',{name:'Close window'}).click()
 await storyFrame.getByRole('tab',{name:'SDR',exact:true}).click()
 await storyFrame.getByRole('heading',{name:'SDR performance register',exact:true}).waitFor()
 assert.equal(await storyFrame.getByRole('heading',{name:'Client analysis register',exact:true}).count(),0)
 // Appearance belongs to the parent OG shell, not a second theme store.
 const storyAppearance=page.getByRole('button',{name:'Appearance controls',exact:true})
 await storyAppearance.click()
 const storyStudio=page.getByRole('dialog',{name:'LYNX OG appearance studio'})
 await storyStudio.getByRole('button',{name:/Reset OG appearance/}).click()
 const themeVar=key=>storyFrame.locator('html').evaluate((el,k)=>getComputedStyle(el).getPropertyValue(k).trim(),key)
 const shellVar=key=>page.locator('.og-shell').evaluate((el,k)=>getComputedStyle(el).getPropertyValue(k).trim(),key)
 const waitTheme=async()=>{
  const bg=await shellVar('--og-bg'),accent=await shellVar('--og-accent-read'),primary=await shellVar('--og-accent')
  await storyFrame.locator('html').evaluate((el)=>el.dataset.theme)
  for(let i=0;i<50;i++){if(await themeVar('--bg')===bg&&await themeVar('--accent')===accent&&await themeVar('--primary')===primary)return;await new Promise(r=>setTimeout(r,50))}
  throw Error('Story appearance did not match OG shell')
 }
 await waitTheme()
 const beforeThemeReads=organizationReads
 await storyStudio.getByRole('button',{name:'Choose Plum',exact:true}).click()
 await waitTheme()
 await storyStudio.locator('#customColor').fill('#146c70')
 await waitTheme()
 assert.equal(await storyStudio.locator('#customColor').inputValue(),'#146c70')
 await storyStudio.getByRole('slider',{name:'Darkness intensity'}).fill('70')
 await waitTheme()
 assert.equal(await storyFrame.locator('html').getAttribute('data-theme'),'dark')
 assert.equal(await themeVar('--paper'),await shellVar('--og-paper'))
 await storyStudio.getByRole('slider',{name:'Fine velvet grain'}).fill('17')
 await storyStudio.getByRole('button',{name:'Quiet',exact:true}).click()
 await storyStudio.getByRole('checkbox').uncheck()
 for(let i=0;i<50;i++){if(await storyFrame.locator('html').getAttribute('data-motion')==='quiet'&&await themeVar('--og-atmosphere-grain')==='0.17'&&await storyFrame.locator('#storyAura').getAttribute('class')==='og-atmosphere-aura hidden')break;await new Promise(r=>setTimeout(r,50))}
 assert.equal(await storyFrame.locator('html').getAttribute('data-motion'),'quiet')
 assert.equal(await themeVar('--og-atmosphere-grain'),'0.17')
 assert.equal(await storyFrame.locator('#storyAura').getAttribute('class'),'og-atmosphere-aura hidden')
 await storyStudio.getByRole('button',{name:'Close appearance studio'}).click()
 await storyFrame.getByRole('tab',{name:'Client',exact:true}).click()
 await storyFrame.getByRole('textbox',{name:'Search clients'}).fill('2002')
 await page.getByRole('button',{name:'Toggle light and deep darkness',exact:true}).click()
 await waitTheme()
 assert.equal(await storyFrame.getByRole('tab',{name:'Client',exact:true}).getAttribute('aria-selected'),'true')
 assert.equal(await storyFrame.getByRole('textbox',{name:'Search clients'}).inputValue(),'2002')
 assert.equal(organizationReads,beforeThemeReads,'Appearance changes must not re-fetch the intelligence data')
 await storyFrame.getByRole('textbox',{name:'Search clients'}).fill('')
 await storyFrame.getByRole('tab',{name:'SDR',exact:true}).click()
 await storyAppearance.click()
 await storyStudio.getByRole('button',{name:/Reset OG appearance/}).click()
 await waitTheme()
 await storyStudio.getByRole('button',{name:'Close appearance studio'}).click()
 console.log('PASS Today Story inherits OG palette, intermediate darkness, velvet, motion and glow without reloading reports')
 console.log('PASS Today Story exact SDR/Client tabs, canonical analysis, search, exception filters and evidence window')
 assert.equal(new URL(page.url()).pathname,'/story/')
 const storyNav=page.getByRole('navigation',{name:'Story navigation'})
 await storyNav.waitFor()
 assert.equal(await storyNav.getByRole('link').count(),3)
 assert.equal(await storyNav.getByRole('link',{name:'Clients',exact:true}).count(),1)
 assert.equal(await page.getByRole('button',{name:'Story menu',exact:true}).count(),0)
 assert.equal(await storyNav.evaluate(el=>getComputedStyle(el).flexDirection),'row')
 assert.equal(await storyNav.locator('svg').count(),3)
 const assertNativeFloatingDock=async()=>{
  const dock=await storyNav.evaluate(el=>{const host=el.parentElement,style=getComputedStyle(host),box=host.getBoundingClientRect();return {width:box.width,height:box.height,left:box.left,right:box.right,bottom:box.bottom,viewportWidth:innerWidth,viewportHeight:innerHeight,background:style.backgroundColor,border:style.borderTopWidth,position:style.position,hostPointer:style.pointerEvents,buttonPointers:[...el.querySelectorAll('a')].map(a=>getComputedStyle(a).pointerEvents)}})
  assert.equal(dock.position,'fixed');assert.equal(dock.background,'rgba(0, 0, 0, 0)');assert.equal(dock.border,'0px');assert.equal(dock.hostPointer,'none');assert.ok(dock.buttonPointers.every(p=>p==='auto'));assert.ok(dock.width<240&&dock.left>=0&&dock.right<=dock.viewportWidth&&dock.bottom<dock.viewportHeight,'Only a compact floating dock may occupy the bottom of Story: '+JSON.stringify(dock));assert.ok(Math.abs((dock.left+dock.right)/2-dock.viewportWidth/2)<2,'Dock must be horizontally centered')
 }
 const assertDesktopHeader=async()=>{
  const nav=await storyNav.evaluate(el=>{const host=el.parentElement,box=host.getBoundingClientRect(),header=host.closest('header'),hb=header?.getBoundingClientRect();return {inHeader:!!header,position:getComputedStyle(host).position,left:box.left,right:box.right,top:box.top,bottom:box.bottom,headerTop:hb?.top,headerBottom:hb?.bottom,labels:[...el.querySelectorAll('.story-header-label')].map(n=>({text:n.textContent,visible:getComputedStyle(n).display!=='none'})),links:[...el.querySelectorAll('a')].map(n=>{const b=n.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom}}),viewport:innerWidth}})
  assert.equal(nav.inHeader,true);assert.notEqual(nav.position,'fixed');assert.ok(nav.labels.length===3&&nav.labels.every(l=>l.visible&&l.text),'Desktop labels must be visible');assert.ok(nav.links.every(b=>b.left>=0&&b.right<=nav.viewport&&b.top>=nav.headerTop&&b.bottom<=nav.headerBottom),'Desktop navigation must fit inside header: '+JSON.stringify(nav));assert.equal(await page.locator('.story-mobile-navigation:visible').count(),0)
 }
 const assertFluidFrame=async(root,expectRail=true)=>{
  await root.waitFor()
  await page.evaluate(()=>window.scrollTo(0,0))
  const b=await root.evaluate(el=>{const r=el.getBoundingClientRect(),rail=el.querySelector('.pi-rail'),work=el.querySelector('.pi-main'),d=el.querySelector('.pi-directory-list'),header=document.querySelector('.og-shell-header');return {left:r.left,right:r.right,top:r.top,width:r.width,viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,headerBottom:header.getBoundingClientRect().bottom,railLeft:rail?.getBoundingClientRect().left,railTop:rail?.getBoundingClientRect().top,workRight:work?.getBoundingClientRect().right,workWidth:work?.getBoundingClientRect().width,bodyMax:getComputedStyle(el.closest('.og-stage2-body')).maxWidth,directoryOverflow:d?getComputedStyle(d).overflowY:null,directoryMax:d?getComputedStyle(d).maxHeight:null}})
  assert.equal(b.bodyMax,'none','Fluid shell must not retain old centered max-width')
  assert.ok(b.left>=0&&b.left<=30&&b.viewport-b.right>=-2&&b.viewport-b.right<=30,'Workspace must use viewport width: '+JSON.stringify(b))
  assert.ok(b.top-b.headerBottom>=-2&&b.top-b.headerBottom<=28,'Workspace must start directly below header: '+JSON.stringify(b))
  if(expectRail)assert.ok(Math.abs(b.railLeft-b.left)<=2&&Math.abs(b.workRight-b.right)<=2,'Rail and content share the viewport budget: '+JSON.stringify(b));else assert.equal(await root.locator('.pi-rail,.pi-layout').count(),0,'PM registers must not reserve sidebar space')
  assert.ok(b.scroll<=b.viewport+2,'Tables must scroll locally, not widen the document: '+JSON.stringify(b))
  if(b.directoryOverflow!==null){assert.equal(b.directoryOverflow,'visible');assert.equal(b.directoryMax,'none')}
  return b
 }
 await assertDesktopHeader()
 assert.equal(await page.locator('.nav-launch:visible').count(),0)
 await page.getByRole('button',{name:'Search workspaces',exact:true}).click()
 const workspaceSearch=page.locator('dialog.hub-dialog')
 await workspaceSearch.waitFor({state:'visible'})
 await workspaceSearch.getByRole('searchbox',{name:'Search workspace shortcuts'}).fill('My Workspace')
 await workspaceSearch.locator('a[href="/story/workspace"]').waitFor()
 await page.keyboard.press('Escape')
 await workspaceSearch.waitFor({state:'hidden'})
 await page.setViewportSize({width:390,height:844});await assertNativeFloatingDock();assert.equal(await page.locator('.story-header-navigation:visible').count(),0);await page.setViewportSize({width:1440,height:960});await assertDesktopHeader()
 await storyFrame.getByRole('heading',{name:'Production by contributor',exact:true}).waitFor()
 await storyFrame.getByRole('heading',{name:'Consistency fingerprint',exact:true}).waitFor()
 await storyFrame.getByRole('tab',{name:'Client',exact:true}).click()
 await storyFrame.getByRole('heading',{name:'Client momentum map',exact:true}).waitFor()
 await storyFrame.getByRole('tab',{name:'SDR',exact:true}).click()
 assert.equal(roleReads,0)
 await Promise.all([page.waitForResponse(r=>r.url().includes('view=organization-intelligence')&&new URL(r.url()).searchParams.get('from')===today&&new URL(r.url()).searchParams.get('to')===today),storyFrame.getByRole('combobox',{name:'Reporting period',exact:true}).selectOption('today')])
 await storyFrame.getByRole('heading',{name:'SDR performance register',exact:true}).waitFor()
 assert.ok(organizationReads>=2)
 await Promise.all([page.waitForResponse(r=>r.url().includes('view=organization-intelligence')&&new URL(r.url()).searchParams.get('from')===lastMonthStart&&new URL(r.url()).searchParams.get('to')===lastMonthEnd),storyFrame.getByRole('combobox',{name:'Reporting period',exact:true}).selectOption('lastmonth')])
 await storyFrame.getByRole('heading',{name:'SDR performance register',exact:true}).waitFor()
 const periodControl=storyFrame.getByRole('combobox',{name:'Reporting period',exact:true}),compareControl=storyFrame.getByRole('combobox',{name:'Compare against',exact:true}),scopeControl=storyFrame.getByRole('combobox',{name:'Client status',exact:true})
 const reportResponse=(expected)=>page.waitForResponse(r=>{const u=new URL(r.url());return u.searchParams.get('view')==='organization-intelligence'&&Object.entries(expected).every(([k,v])=>u.searchParams.get(k)===v)})
 const waitReport=async()=>{await storyFrame.getByRole('heading',{name:'SDR performance register',exact:true}).waitFor()}
 assert.equal(await storyFrame.locator('#customRanges').isVisible(),false)
 const threeMonths=storyPeriodRange('last3months',today)
 await Promise.all([reportResponse({period:'last3months',from:threeMonths.from,to:threeMonths.to}),periodControl.selectOption('last3months')]);await waitReport()
 assert.ok((await storyFrame.locator('.hero-side small').innerText()).includes('Weekly trend'))
 await Promise.all([reportResponse({period:'quarter'}),periodControl.selectOption('quarter')]);await waitReport()
 await Promise.all([reportResponse({comparison:'yearago'}),compareControl.selectOption('yearago')]);await waitReport()
 assert.ok((await storyFrame.locator('.hero-side small').innerText()).includes('Same period last year'))
 await Promise.all([reportResponse({comparison:'monthlyaverage'}),compareControl.selectOption('monthlyaverage')]);await waitReport()
 assert.ok((await storyFrame.locator('.hero-side small').innerText()).includes('adjusted to selected duration'))
 await Promise.all([reportResponse({scope:'inactive'}),scopeControl.selectOption('inactive')]);await waitReport()
 await storyFrame.getByRole('tab',{name:'Client',exact:true}).click()
 await storyFrame.getByRole('heading',{name:'Client analysis register',exact:true}).waitFor()
 assert.ok((await orgClientRegister.innerText()).includes('Former Client'));assert.ok(!(await orgClientRegister.innerText()).includes('Example Client'))
 await Promise.all([reportResponse({scope:'all'}),scopeControl.selectOption('all')]);await storyFrame.getByRole('heading',{name:'Client analysis register',exact:true}).waitFor()
 assert.ok((await orgClientRegister.innerText()).includes('Former Client'));assert.ok((await orgClientRegister.innerText()).includes('Example Client'))
 await storyFrame.getByRole('tab',{name:'SDR',exact:true}).click()
 await Promise.all([reportResponse({period:'alltime',comparison:'none'}),periodControl.selectOption('alltime')]);await waitReport()
 assert.ok(await compareControl.isDisabled());assert.ok((await storyFrame.locator('.hero-side small').innerText()).includes('Quarterly trend'))
 assert.equal(await storyFrame.getByRole('columnheader',{name:/Change/}).count(),0)
 const beforeCustom=organizationReads
 await periodControl.selectOption('custom')
 assert.equal(await storyFrame.locator('#customRanges').isVisible(),true)
 await storyFrame.getByRole('textbox',{name:'Reporting start date',exact:true}).count()
 await storyFrame.locator('#dateFrom').fill(dayShift(today,-40));await storyFrame.locator('#dateTo').fill(today)
 await compareControl.selectOption('custom')
 await storyFrame.locator('#compareFrom').fill(dayShift(today,-100));await storyFrame.locator('#compareTo').fill(dayShift(today,-60))
 assert.equal(organizationReads,beforeCustom,'Custom date entry must not send partial requests')
 await Promise.all([reportResponse({period:'custom',comparison:'custom',from:dayShift(today,-40),compareFrom:dayShift(today,-100)}),storyFrame.getByRole('button',{name:'Apply',exact:true}).click()]);await waitReport()
 await compareControl.selectOption('none')
 await storyFrame.locator('#dateFrom').fill(monthStart)
 await Promise.all([reportResponse({period:'custom',comparison:'none'}),storyFrame.getByRole('button',{name:'Apply',exact:true}).click()]);await waitReport()
 await Promise.all([reportResponse({period:'month',comparison:'none'}),periodControl.selectOption('month')]);await waitReport()
 await Promise.all([reportResponse({scope:'active'}),scopeControl.selectOption('active')]);await waitReport()
 await Promise.all([reportResponse({comparison:'previous'}),compareControl.selectOption('previous')]);await waitReport()
 assert.equal(await storyFrame.locator('#customRanges').isVisible(),false)
 await page.setViewportSize({width:390,height:844})
 assert.ok(await storyFrame.locator('html').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Compact Story toolbar remains contained on mobile')
 await page.setViewportSize({width:1440,height:960})
 console.log('PASS Today Story compact period, comparison, historical client scope, adaptive buckets, custom dates and all-time dropdowns')
 await page.screenshot({path:'operations/tests/prototype-previews/story-organization.png',fullPage:true})
 await storyNav.getByRole('link',{name:'My Workspace'}).click()
 await page.waitForURL('**/story/workspace')
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor()
 await storyNav.locator('a[aria-current="page"]').filter({has:page.locator('svg')}).waitFor()
 assert.equal(await storyNav.getByRole('link',{name:'My Workspace'}).getAttribute('aria-current'),'page')
 const qreg=page.getByRole('region',{name:'My QBO Register'}),mreg=page.getByRole('region',{name:'My Meeting Register'})
 await assertPlot(page.getByRole('region',{name:'QBO production by day'}),'line');await mreg.waitFor()
 await mreg.getByRole('columnheader',{name:'Mobile / contact number',exact:false}).waitFor()
 await mreg.getByRole('cell',{name:'555-0123',exact:true}).first().waitFor()
 await page.getByRole('table',{name:'Daily allocated calls'}).waitFor()
 assert.equal(await page.locator('main table:visible').count(),2,'Meeting and new SDR allocation registers are default visible tables')
 await page.getByText('QBO breakdown and evidence',{exact:true}).click()
 await qreg.waitFor()
 assert.equal(await page.locator('main table:visible').count(),3)
 const qDates=page.locator('[aria-label="QBO period"]'),mDates=page.locator('[aria-label="Meeting period"]')
 const waitSdr=(check)=>page.waitForResponse(r=>r.url().includes('/api/lynx-auth/story/sdr-register?')&&check(new URL(r.url()).searchParams))
 await Promise.all([waitSdr(p=>p.get('from')===lastMonthStart&&p.get('to')===lastMonthEnd),qDates.getByRole('button',{name:'Last Month',exact:true}).click()])
 assert.equal(lastRegisterQuery.meetingFrom,today)
 assert.equal(lastRegisterQuery.meetingTo,today)
 await mreg.getByRole('cell',{name:'9:30 AM',exact:true}).first().waitFor()
 await Promise.all([waitSdr(p=>p.get('from')===monthStart&&p.get('to')===today),qDates.getByRole('button',{name:'This month',exact:true}).click()])
 await Promise.all([waitSdr(p=>p.get('meetingFrom')===lastMonthStart&&p.get('meetingTo')===lastMonthEnd),mDates.getByRole('button',{name:'Last Month',exact:true}).click()])
 assert.equal(lastRegisterQuery.from,monthStart)
 await Promise.all([waitSdr(p=>p.get('meetingFrom')===today&&p.get('meetingTo')===today),mDates.getByRole('button',{name:'Today',exact:true}).click()])
 await page.getByRole('region',{name:'QBO production by day'}).waitFor();await mreg.waitFor()
 if(!await qreg.isVisible())await page.getByText('QBO breakdown and evidence',{exact:true}).click()
 await qreg.waitFor()
 assert.ok(await qreg.locator('tbody tr').count()<=15)
 assert.equal(await mreg.locator('tbody tr').count(),15)
 assert.equal(await qreg.getByRole('button',{name:'Reschedule',exact:true}).count(),0)
 await page.getByRole('button',{name:'Client Performance',exact:true}).click()
 await qreg.getByRole('cell',{name:'Example Client',exact:true}).waitFor()
 await qreg.getByRole('cell',{name:'Zero Client',exact:true}).waitFor()
 await assertPlot(page.getByRole('region',{name:'QBOs by client',exact:true}),'column')
 await page.getByRole('region',{name:'QBOs by client',exact:true}).getByRole('button',{name:/View QBO evidence.*Example Client/}).click()
 await page.getByRole('dialog',{name:'QBO evidence'}).waitFor()
 await page.keyboard.press('Escape')
 await page.getByRole('dialog',{name:'QBO evidence'}).waitFor({state:'hidden'})
 await page.getByRole('button',{name:'General Performance',exact:true}).click()
 await page.getByRole('button',{name:'Weekly',exact:true}).click()
 await assertPlot(page.getByRole('region',{name:'QBO production by week',exact:true}),'line')
 await qreg.getByRole('columnheader',{name:'Date / period'}).waitFor()
 const search=mreg.getByRole('textbox',{name:'Search My Meeting Register'})
 await search.fill('101')
 await mreg.locator('tbody tr').nth(0).waitFor()
 assert.equal(await mreg.locator('tbody tr').count(),1)
 await search.fill('')
 await mreg.getByRole('combobox',{name:'Rows per page — My Meeting Register'}).selectOption('10')
 assert.equal(await mreg.locator('tbody tr').count(),10)
 const [allRowsDownload]=await Promise.all([page.waitForEvent('download'),mreg.getByRole('button',{name:'Export CSV',exact:true}).click()])
 const allRowsCsv=readFileSync(await allRowsDownload.path(),'utf8')
 assert.ok(allRowsCsv.trim().split(/\r?\n/).length>11,'Export includes all matching rows rather than the current page')
 assert.ok(allRowsDownload.suggestedFilename().startsWith('lynx-my-meeting-register-'))
 await mreg.getByRole('combobox',{name:'Rows per page — My Meeting Register'}).selectOption('15')
 assert.equal(await mreg.getByRole('button',{name:'Update',exact:true}).count(),15,'Each personal owner row retains its update action')
 await mreg.getByRole('button',{name:'Update',exact:true}).first().click()
 const drawer=page.getByRole('dialog',{name:'Meeting journey'});await drawer.getByText('Previous DNP',{exact:true}).waitFor();await drawer.getByText('Two-hour call · Actionable now',{exact:true}).waitFor();await drawer.getByRole('combobox',{name:'Call result'}).selectOption('NO_ANSWER');await drawer.getByRole('textbox',{name:'SDR update'}).fill('DNP from Story');await drawer.getByRole('button',{name:'Submit follow-up update'}).click();await page.getByText('Follow-up recorded through CHUCK.',{exact:true}).waitFor();assert.equal(storyFollowups,1)
 await mreg.getByRole('button',{name:'Update',exact:true}).first().click();await drawer.getByText('No due follow-up',{exact:true}).first().waitFor();assert.equal(await drawer.getByRole('button',{name:'Submit follow-up update'}).count(),0);await drawer.getByRole('button',{name:'Reschedule',exact:true}).click()
 await page.getByRole('textbox',{name:'Local time',exact:true}).fill('10:00')
 assert.equal(await page.evaluate(()=>isSecureContext&&typeof crypto.randomUUID==='function'),true,'Reschedule requires secure browser UUID support')
 assert.equal(await page.locator('.ss-reschedule').evaluate(form=>form.checkValidity()),true,'Reschedule form must be valid')
 const rescheduleRequest=page.waitForRequest(r=>r.url().endsWith('/api/lynx-auth/story/sdr-reschedule')&&r.method()==='POST',{timeout:15000})
 await page.getByRole('button',{name:'Submit CHUCK reschedule'}).click()
 await rescheduleRequest.catch(async e=>{throw Error('Reschedule request missing: '+await page.locator('.swb-notice').textContent().catch(()=>'(no status)')+'; '+e.message)})
 await page.waitForFunction(()=>document.querySelector('.swb-notice')?.textContent?.includes('Meeting rescheduled through CHUCK.'),null,{timeout:15000}).catch(async e=>{throw Error('Reschedule did not confirm: '+await page.locator('.swb-notice').textContent().catch(()=>'(no status)')+'; '+e.message)})
 await mreg.getByRole('cell',{name:'10:00 AM',exact:true}).first().waitFor()
 assert.equal(storyReschedules,1)
 // Exercise the new cluster contract without changing the role or owner-only detail/write routes.
 await page.getByRole('button',{name:'Cluster Meetings',exact:true}).click()
 const cluster=page.getByRole('region',{name:'Cluster Meeting Register',exact:true})
 await cluster.getByRole('cell',{name:'Cluster Peer Prospect',exact:true}).waitFor()
 await cluster.getByRole('cell',{name:'1:00 PM',exact:true}).waitFor()
 assert.equal(await cluster.locator('tbody tr').first().getByRole('cell').first().innerText(),'101','CT chronological sort must precede source order')
 const ownerRow=cluster.locator('tbody tr').filter({has:page.getByRole('cell',{name:'101',exact:true})})
 const peerRow=cluster.locator('tbody tr').filter({has:page.getByRole('cell',{name:'901',exact:true})})
 await ownerRow.getByRole('button',{name:'Update',exact:true}).waitFor()
 assert.equal(await peerRow.getByRole('button').count(),0,'A teammate must not have a detail or write action')
 await peerRow.getByText('Read only',{exact:true}).waitFor()
 await peerRow.getByText('Owner only',{exact:true}).waitFor()
 await ownerRow.getByText('555-0123',{exact:true}).waitFor()
 await cluster.getByRole('button',{name:'Filter Company',exact:true}).click()
 const companyDropdown=page.getByRole('dialog',{name:'Filter Company',exact:true})
 await companyDropdown.getByRole('checkbox',{name:'Cluster Peer Prospect',exact:true}).check()
 await companyDropdown.getByRole('button',{name:'Apply filter',exact:true}).click()
 await cluster.getByRole('button',{name:'Filter Mobile / contact number',exact:true}).click()
 const contactDropdown=page.getByRole('dialog',{name:'Filter Mobile / contact number',exact:true})
 await contactDropdown.getByRole('checkbox',{name:'Owner only',exact:true}).waitFor()
 assert.equal(await contactDropdown.getByRole('checkbox',{name:'555-0123',exact:true}).count(),0,'Other column selections narrow options and preserve masks')
 await contactDropdown.getByRole('button',{name:'Close column filter',exact:true}).click()
 await cluster.getByRole('button',{name:'Clear all column filters',exact:true}).click()

 const [clusterDownload]=await Promise.all([page.waitForEvent('download'),cluster.getByRole('button',{name:'Export CSV',exact:true}).click()])
 const clusterCsv=readFileSync(await clusterDownload.path(),'utf8')
 assert.ok(clusterCsv.includes('Owner only'),'CSV must preserve the peer contact mask')
 assert.ok(clusterCsv.includes('555-0123'),'Owner contact remains visible')
 await page.getByRole('combobox',{name:'Filter cluster by SDR'}).selectOption('9')
 assert.equal(await cluster.locator('tbody tr').count(),1)
 assert.equal(await cluster.getByRole('button',{name:'Update',exact:true}).count(),0)
 await page.getByRole('button',{name:'My Meetings',exact:true}).click()
 await mreg.getByRole('button',{name:'Update',exact:true}).first().waitFor()
 const originalQboFrom=lastRegisterQuery.from
 const tomorrow=new Date(Date.parse(today+'T00:00:00Z')+86400000).toISOString().slice(0,10)
 const tomorrowButton=mDates.getByRole('button',{name:'Tomorrow',exact:true})
 await Promise.all([waitSdr(p=>p.get('meetingFrom')===tomorrow&&p.get('meetingTo')===tomorrow),tomorrowButton.click()])
 assert.equal(await tomorrowButton.getAttribute('aria-pressed'),'true')
 assert.equal(await page.getByRole('button',{name:'My Meetings',exact:true}).getAttribute('aria-pressed'),'true','Date change must preserve the selected meeting scope')
 await mreg.waitFor()
 assert.equal(lastRegisterQuery.from,originalQboFrom)
 assert.equal(lastRegisterQuery.meetingFrom,tomorrow)
 assert.equal(lastRegisterQuery.meetingTo,tomorrow)
 await page.screenshot({path:'operations/tests/prototype-previews/story-sdr-two-registers.png',fullPage:true})
 await page.goto(base+'/story/roles?role=PM&person=7',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/workspace')
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor()
 assert.equal(roleReads,0)
 // PM Story: Account Intelligence owns performance; all client selectors and date ranges are independent.
 {
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='pm'
 await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'})
 const pm=page.locator('main[data-story-section="pm-portfolio"]')
 await pm.getByRole('group',{name:'Portfolio registers'}).waitFor()
 for(const width of [1440,1650,1920]){await page.setViewportSize({width,height:960});await assertFluidFrame(pm,false);await assertDesktopHeader()}
 await page.setViewportSize({width:1440,height:960})
 const tabs=pm.getByRole('group',{name:'Portfolio registers'})
 const meeting=pm.getByRole('region',{name:'Meeting Register',exact:true}),campaigns=pm.getByRole('region',{name:'Campaign Register',exact:true})
 await tabs.getByRole('button',{name:'Meeting Register',exact:true}).waitFor()
 assert.equal(await tabs.getByRole('button').count(),2)
 assert.equal(await pm.getByRole('region',{name:'Performance Table',exact:true}).count(),0)
 await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).waitFor()
 assert.equal(await pm.getByRole('combobox',{name:'Meeting period',exact:true}).inputValue(),'today')
 await meeting.getByRole('cell',{name:'9:30 AM',exact:true}).waitFor()
 // Story header filters apply before pagination and stack without changing meeting actions.
 const responseFilter=meeting.getByRole('button',{name:'Filter Response ID',exact:true})
 await responseFilter.click()
 const filterDialog=page.getByRole('dialog',{name:'Filter Response ID',exact:true})
 assert.equal(await filterDialog.getByRole('combobox').count(),0,'No generic filter method selector')
 await filterDialog.getByRole('checkbox',{name:'101',exact:true}).check()
 await filterDialog.getByRole('button',{name:'Apply filter',exact:true}).click()
 await filterDialog.waitFor({state:'hidden'})
 assert.equal(await responseFilter.getAttribute('aria-pressed'),'true')
 assert.equal(await meeting.locator('tbody tr').count(),1)
 const [filteredDownload]=await Promise.all([page.waitForEvent('download'),meeting.getByRole('button',{name:'Export CSV',exact:true}).click()])
 const filteredCsv=readFileSync(await filteredDownload.path(),'utf8')
 assert.ok(filteredCsv.includes('"Response ID"'))
 assert.ok(filteredCsv.includes('"101"'))
 assert.ok(!filteredCsv.includes('"Mobile / contact number"'))
 assert.equal(filteredCsv.trim().split(/\r?\n/).length,2)
 await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).waitFor()
 const clientFilter=meeting.getByRole('button',{name:'Filter Client',exact:true})
 await clientFilter.click()
 const clientFilterDialog=page.getByRole('dialog',{name:'Filter Client',exact:true})
 assert.equal(await clientFilterDialog.getByRole('combobox').count(),0)
 await clientFilterDialog.getByRole('checkbox',{name:'Example Client',exact:true}).check()
 await clientFilterDialog.getByRole('button',{name:'Apply filter',exact:true}).click()
 assert.equal(await meeting.locator('tbody tr').count(),1)
 await meeting.getByRole('button',{name:'Filter Client RSVP',exact:true}).click()
 const rsvpDropdown=page.getByRole('dialog',{name:'Filter Client RSVP',exact:true})
 assert.equal(await rsvpDropdown.getByRole('combobox').count(),0)
 assert.equal(await rsvpDropdown.getByRole('searchbox').count(),0,'Short status dropdown needs no search field')
 assert.equal(await rsvpDropdown.getByRole('checkbox').count(),1,'Only recorded relevant status')
 await rsvpDropdown.getByRole('checkbox',{name:'No response',exact:true}).check()
 await rsvpDropdown.getByRole('button',{name:'Apply filter',exact:true}).click()
 await meeting.getByRole('button',{name:'Clear all column filters',exact:true}).click()
 await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).waitFor()
 assert.equal(await responseFilter.getAttribute('aria-pressed'),'false')

 await meeting.getByRole('columnheader',{name:'Prospect RSVP',exact:false}).waitFor()
 await meeting.getByRole('columnheader',{name:'Client RSVP',exact:false}).waitFor()
 await meeting.getByRole('columnheader',{name:'SDR confirmation',exact:false}).waitFor()
 assert.equal(await meeting.getByRole('columnheader',{name:'Mobile / contact number',exact:false}).count(),0)
 assert.equal(await meeting.getByRole('columnheader',{name:'Recorded follow-ups',exact:false}).count(),0)
 await meeting.getByRole('button',{name:'Columns',exact:true}).click()
 await meeting.getByRole('checkbox',{name:'Mobile / contact number',exact:true}).check()
 await meeting.getByRole('checkbox',{name:'Recorded follow-ups',exact:true}).check()
 await meeting.getByRole('button',{name:'Pin Client',exact:true}).click()
 await meeting.getByRole('button',{name:'Done',exact:true}).click()
 await meeting.getByRole('columnheader',{name:'Mobile / contact number',exact:false}).waitFor()
 await meeting.getByRole('cell',{name:'555-0123',exact:true}).waitFor()
 assert.equal(await meeting.locator('thead th[data-pinned=true]').count(),1)
 await meeting.getByRole('button',{name:'Columns',exact:true}).click()
 await meeting.getByRole('button',{name:'Reset layout',exact:true}).click()
 await meeting.getByRole('button',{name:'Done',exact:true}).click()
 assert.equal(await meeting.getByRole('columnheader',{name:'Mobile / contact number',exact:false}).count(),0)
 const picker=async(root,label,names)=>{
  await root.getByRole('button',{name:label,exact:true}).click()
  const group=root.getByRole('group',{name:label+' options',exact:true})
  await group.waitFor()
  await group.getByRole('button',{name:'Clear selection',exact:true}).click()
  for(const name of names)await group.getByRole('checkbox',{name,exact:true}).check()
  await group.getByRole('button',{name:'Done',exact:true}).click()
 }
 await picker(pm,'Meeting clients',['Zero Client'])
 assert.equal(await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).count(),0)
 const registerMenu=storyNav.getByRole('button',{name:'Choose workspace register',exact:true})
 await registerMenu.click()
 const menu=storyNav.getByRole('group',{name:'Workspace registers',exact:true})
 await menu.waitFor()
 assert.equal(await menu.getByRole('link').count(),2)
 assert.equal(await menu.getByRole('link',{name:'Meeting Register',exact:true}).getAttribute('aria-current'),'page')
 await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'})
 assert.equal(await registerMenu.evaluate(el=>document.activeElement===el),true)
 await registerMenu.click()
 await menu.getByRole('link',{name:'Campaign Register',exact:true}).click()
 await page.waitForURL(url=>url.pathname==='/story/workspace'&&url.searchParams.get('register')==='campaigns')
 await campaigns.waitFor()
 assert.equal(await tabs.getByRole('button',{name:'Campaign Register',exact:true}).getAttribute('aria-pressed'),'true')
 await page.goBack();await meeting.waitFor()
 assert.match(await pm.getByRole('button',{name:'Meeting clients',exact:true}).innerText(),/Zero Client/)
 assert.equal(await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).count(),0)
 await page.goForward();await campaigns.waitFor()
 await page.setViewportSize({width:390,height:844})
 await tabs.getByRole('button',{name:'Meeting Register',exact:true}).click()
 await meeting.waitFor();assert.equal(await tabs.getByRole('button',{name:'Meeting Register',exact:true}).getAttribute('aria-pressed'),'true')
 assert.equal(await page.locator('.story-workspace-chevron:visible').count(),0)
 await page.setViewportSize({width:1440,height:960})
 await tabs.getByRole('button',{name:'Campaign Register',exact:true}).click()
 await campaigns.getByRole('button',{name:'Open client campaigns 2001',exact:true}).click()
 await page.waitForURL(url=>url.pathname==='/story/client/2001'&&url.searchParams.get('view')==='campaigns')
 const clientCampaigns=page.locator('main[data-story-section="client-campaigns"]')
 await clientCampaigns.getByRole('combobox',{name:'Select campaign',exact:true}).waitFor()
 await clientCampaigns.getByRole('button',{name:'Create campaign',exact:true}).click()
 assert.equal(await clientCampaigns.getByRole('combobox',{name:'Client *',exact:true}).inputValue(),'2001')
 const briefImportRegion=clientCampaigns.getByRole('region',{name:'Import campaign intelligence'})
 const briefImportPaste=briefImportRegion.getByRole('textbox',{name:'Campaign intelligence text'})
 assert.equal(await briefImportPaste.inputValue(),'')
 assert.equal(await briefImportPaste.getAttribute('rows'),'3')
 assert.equal(await briefImportRegion.getByRole('button',{name:'Copy Instructions',exact:true}).count(),1)
 assert.equal(await briefImportRegion.getByText('Preview',{exact:true}).count(),0)
 await briefImportPaste.fill('# Not a heading')
 await briefImportRegion.getByRole('button',{name:'Apply to fields',exact:true}).click()
 await briefImportRegion.getByRole('alert').waitFor()
 assert.equal(await briefImportPaste.inputValue(),'# Not a heading')
 await briefImportPaste.fill('# Campaign Identity\n## Campaign name\nStory campaign fixture\n# Campaign Strategy\n## Objective\nFind qualified buyers')
 await briefImportRegion.getByRole('button',{name:'Apply to fields',exact:true}).click()
 await briefImportRegion.getByRole('status').filter({hasText:'Applied to form. Complete:'}).waitFor()
 assert.equal(await briefImportPaste.inputValue(),'')
 assert.equal(await clientCampaigns.getByRole('textbox',{name:'Campaign name *',exact:true}).inputValue(),'Story campaign fixture')
 page.once('dialog',d=>d.accept())
 await clientCampaigns.getByRole('button',{name:'Use minimal draft',exact:true}).click()
 await clientCampaigns.getByRole('textbox',{name:'Campaign name *',exact:true}).fill('Story campaign fixture')
 assert.equal(await clientCampaigns.getByLabel('Campaign type *',{exact:true}).count(),0)
 await clientCampaigns.getByLabel('Planned launch date *',{exact:true}).fill(today)
 await clientCampaigns.getByLabel('Campaign direction / objective *',{exact:true}).fill('Find qualified buyers')
 await clientCampaigns.getByRole('button',{name:'Create draft',exact:true}).click()
 const campaignDrawer=page.getByRole('region',{name:'Campaign control centre',exact:true})
 await campaignDrawer.getByRole('heading',{name:'Story campaign fixture',exact:true}).waitFor()
 await campaignDrawer.getByRole('region',{name:'Campaign journey canvas',exact:true}).waitFor()
 assert.equal(await campaignDrawer.getByRole('button',{name:'Overview',exact:true}).getAttribute('aria-pressed'),'true')
 assert.equal(await campaignDrawer.getByRole('button',{name:'Super Admin controls',exact:true}).count(),0)
 await page.waitForURL(url=>url.pathname==='/story/client/2001'&&url.searchParams.get('campaign')===newCampaign.campaign_id)
 const journey=campaignDrawer.getByRole('region',{name:'Campaign journey canvas',exact:true});
 await journey.waitFor();
 assert.equal(await journey.locator('.cj-phase').count(),3,'Journey is the default three-phase view');
 assert.equal(await journey.locator('button.cj-task').count(),10,'Journey uses all ten canonical responsibilities');
 assert.equal(await journey.locator('.cj-task[data-checkpoint="PLAN-02"]').getAttribute('data-editable'),'true','Responsible PM shares targeting');
 assert.equal(await journey.locator('.cj-task[data-checkpoint="CONTENT-02"]').getAttribute('data-editable'),'true','Calling playbook is a shared non-COE responsibility');
 const journeyRole=campaignDrawer.getByRole('combobox',{name:'Filter campaign responsibilities by owner',exact:true});
 await journeyRole.selectOption('role:am');
 assert.equal(await journey.locator('button.cj-task').count(),6,'AM role filter includes shared targeting');
 await journeyRole.selectOption('all');
 await journey.getByText('Awaiting launch confirmation',{exact:true}).waitFor();
 await campaignDrawer.getByRole('button',{name:'Schedule view',exact:true}).click();
 const campaignCanvas=campaignDrawer.getByRole('region',{name:'Collaborative campaign canvas',exact:true});
 await campaignCanvas.waitFor()
 assert.equal(await campaignCanvas.locator('.ct-lane').count(),5)
 assert.equal(await campaignCanvas.locator('button.ct-node').count(),10)
 const visibleBorders=await campaignCanvas.locator('button.ct-node').evaluateAll(nodes=>nodes.map(n=>{const s=getComputedStyle(n);return {width:parseFloat(s.borderTopWidth),style:s.borderTopStyle,color:s.borderTopColor}}))
 assert.ok(visibleBorders.every(b=>b.width>=1&&b.style==='solid'&&b.color!=='transparent'&&b.color!=='rgba(0, 0, 0, 0)'),'Every responsibility has a visible status border')
 const overdueNode=campaignCanvas.locator('.ct-node[data-checkpoint="PLAN-01"]')
 const futurePrerequisiteNode=campaignCanvas.locator('.ct-node[data-checkpoint="REVIEW-01"]')
 const borderTone=node=>node.evaluate(n=>getComputedStyle(n).getPropertyValue('--ct-border-tone').trim())
 const paletteTone=(node,name)=>node.evaluate((n,name)=>getComputedStyle(n).getPropertyValue(name).trim(),name)
 assert.equal(await overdueNode.getAttribute('data-tone'),'overdue','An overdue task retains deadline priority even when prerequisites are missing')
 assert.equal(await overdueNode.getAttribute('data-prerequisites'),'false','Amber must not override overdue status')
 const overdueBorderTone=await borderTone(overdueNode)
 assert.ok(overdueBorderTone,'Overdue border has a defined color')
 assert.equal(overdueBorderTone,await paletteTone(overdueNode,'--ct-overdue'),'Overdue border uses orange')
 assert.equal(await futurePrerequisiteNode.getAttribute('data-tone'),'pending','Future review has no overdue deadline')
 assert.equal(await futurePrerequisiteNode.getAttribute('data-prerequisites'),'true','Future review has missing prerequisites')
 const prerequisiteBorderTone=await borderTone(futurePrerequisiteNode)
 assert.ok(prerequisiteBorderTone,'Prerequisite border has a defined color')
 assert.equal(prerequisiteBorderTone,await paletteTone(futurePrerequisiteNode,'--ct-evidence'),'Future prerequisite border uses amber')
 assert.notEqual(overdueBorderTone,prerequisiteBorderTone,'Overdue and prerequisite colors must be distinct')
 assert.equal(await campaignDrawer.locator('.cs-attention-grid > button').count(),6)
 const timelineGeometry=await campaignCanvas.locator('.ct-node').evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[n.dataset.checkpoint,{x:parseFloat(n.style.left),date:n.dataset.due,tone:n.dataset.tone,y:parseFloat(n.style.top)}])))
 assert.ok(timelineGeometry['PLAN-02'].x>timelineGeometry['PLAN-01'].x,'Later dates must be to the right')
 assert.ok(Math.abs((timelineGeometry['REVIEW-02'].x-timelineGeometry['PLAN-01'].x)/(timelineGeometry['PLAN-02'].x-timelineGeometry['PLAN-01'].x)-31)<0.001,'Date positions must use actual elapsed calendar days')
 assert.equal(timelineGeometry['CONTENT-01'].x,timelineGeometry['CONTENT-02'].x,'Same-day nodes share an exact date position')
 assert.notEqual(timelineGeometry['CONTENT-01'].y,timelineGeometry['CONTENT-02'].y,'Same-day nodes are stacked')
 assert.equal(await campaignCanvas.locator('.ct-edge').count(),3,'Only recorded dependencies are drawn')
 await campaignDrawer.getByRole('button',{name:'Mine only',exact:true}).click()
 assert.equal(await campaignCanvas.locator('.ct-node').count(),5)
 assert.equal(await campaignCanvas.locator('.ct-node[data-editable=false]').count(),0)
 await campaignDrawer.getByRole('button',{name:'Mine only',exact:true}).click()
 await campaignCanvas.getByRole('button',{name:/Objective & hypothesis/}).click()
 const inline=campaignDrawer.locator('.cs-task-form')
 await inline.getByRole('heading',{name:'Required deliverable',exact:true}).waitFor()
 await inline.getByRole('heading',{name:'Before completion',exact:true}).waitFor()
 const workspaceWidth=await inline.boundingBox(),canvasWidth=await campaignCanvas.boundingBox()
 assert.ok(workspaceWidth&&canvasWidth&&workspaceWidth.width>=canvasWidth.width-2,'Selected responsibility must fill the canvas width')
 assert.equal(await inline.getByRole('heading',{name:'Campaign performance',exact:true}).count(),0,'Strategy must not render an unrelated performance panel')
 await inline.getByText('• Record hypothesis',{exact:true}).waitFor()
 assert.equal(await inline.getByLabel('Task status',{exact:true}).count(),0)
 await inline.getByRole('button',{name:'Edit brief',exact:true}).click()
 await inline.getByLabel('Campaign type *',{exact:true}).selectOption('NEW')
 await inline.getByLabel('Campaign angle *',{exact:true}).selectOption('INDUSTRY')
 assert.equal(await inline.getByLabel('Campaign slot *',{exact:true}).count(),0)
 assert.equal(await inline.getByLabel('Qualification criteria',{exact:true}).count(),0)
 await inline.getByLabel('Strategic reasoning / hypothesis',{exact:true}).fill('Fixture hypothesis')
 await inline.getByRole('button',{name:'Submit strategy deliverable',exact:true}).click()
 await inline.getByText('Deliverable submitted and responsibility completed automatically.',{exact:true}).waitFor()
 assert.equal(taskState(newCampaign,'PLAN-01'),'COMPLETED')
 await campaignCanvas.locator('.ct-node[data-checkpoint="PLAN-01"][data-tone="complete"]').waitFor()
 assert.equal(await overdueNode.getAttribute('data-prerequisites'),'false')
 const completedBorderTone=await borderTone(overdueNode)
 assert.equal(completedBorderTone,await paletteTone(overdueNode,'--ct-complete'),'Validated completion uses green')
 assert.notEqual(completedBorderTone,overdueBorderTone,'Validated completion replaces the overdue border color')
 assert.notEqual(completedBorderTone,prerequisiteBorderTone,'Completed and prerequisite colors must be distinct')
 assert.equal(await borderTone(futurePrerequisiteNode),prerequisiteBorderTone,'Unrelated prerequisite color remains unchanged')
 assert.equal(await campaignCanvas.getByRole('button',{name:/Objective & hypothesis/}).getAttribute('aria-pressed'),'true')
 await inline.getByRole('button',{name:'Close responsibility',exact:true}).click()
 await campaignCanvas.getByRole('button',{name:/ICP & targeting/}).click()
 await inline.getByText('Shared responsibility · edit and submit the deliverable',{exact:true}).waitFor()
 await inline.getByRole('button',{name:'Edit brief',exact:true}).click()
 assert.equal(await inline.getByLabel('Strategic reasoning / hypothesis',{exact:true}).count(),0,'Shared targeting edit cannot overwrite strategy')
 await inline.getByLabel('Qualification criteria',{exact:true}).fill('Verified buyer qualification')
 await inline.getByLabel('Exclusion criteria',{exact:true}).fill('None')
 await inline.getByText('Ideal customer profile',{exact:true}).click()
 for(const [label,value] of [['Product / capability','Machined parts'],['Industry','Industrial machinery'],['Geography','United States']]){
  await inline.getByRole('button',{name:'+ Add '+label.toLowerCase(),exact:true}).click()
  await inline.getByLabel(label+' 1',{exact:true}).fill(value)
 }
 await inline.getByRole('button',{name:'Submit targeting deliverable',exact:true}).click()
 await inline.getByText('Deliverable submitted and responsibility completed automatically.',{exact:true}).waitFor()
 assert.equal(taskState(newCampaign,'PLAN-02'),'COMPLETED','PM can complete the shared targeting checkpoint')
 await inline.getByRole('button',{name:'Close responsibility',exact:true}).click()
 await campaignCanvas.getByRole('button',{name:/Email drafts/}).click()
 await inline.getByRole('button',{name:'Write content',exact:true}).click()
 assert.equal(await inline.getByLabel('Day offset',{exact:true}).count(),0)
 const emailImport=inline.getByRole('region',{name:'Import email drafts',exact:true})
 const emailPaste=emailImport.getByRole('textbox',{name:'Email drafts text',exact:true})
 assert.equal(await emailPaste.inputValue(),'')
 await emailImport.getByRole('button',{name:'Copy Instructions',exact:true}).waitFor()
 await emailPaste.fill('## Unknown\nInvalid')
 await emailImport.getByRole('button',{name:'Apply to fields',exact:true}).click()
 await emailImport.getByRole('alert').waitFor()
 assert.equal(await emailPaste.inputValue(),'## Unknown\nInvalid')
 const emailText='## Email 1 Subject\nFixture subject\n\n## Email 1 Body\nFixture email body'
 await emailPaste.fill(emailText)
 await emailImport.getByRole('button',{name:'Apply to fields',exact:true}).click()
 assert.equal(await emailPaste.inputValue(),'')
 assert.equal((campaignVersions.get(newCampaign.campaign_id)||[]).length,0,'Applying content to form must not persist')
 assert.equal(await inline.getByLabel('Subject',{exact:true}).inputValue(),'Fixture subject')
 assert.equal(await inline.getByLabel('Email body',{exact:true}).inputValue(),'Fixture email body')
 page.once('dialog',dialog=>dialog.accept())
 await inline.getByRole('button',{name:'Submit email drafts',exact:true}).click()
 await inline.getByText('Fixture email body',{exact:true}).waitFor()
 await inline.getByText('Deliverable submitted and responsibility completed automatically.',{exact:true}).waitFor()
 assert.equal((campaignVersions.get(newCampaign.campaign_id)||[]).filter(v=>v.status==='PUBLISHED').length,1)
 assert.equal(taskState(newCampaign,'CONTENT-01'),'COMPLETED')
 assert.equal(taskWrites.length,0,'Valid content submissions must not need task-status mutations')
 await inline.getByRole('button',{name:'Close responsibility',exact:true}).click()
 await campaignCanvas.getByRole('button',{name:/Calling playbook/}).click()
 await inline.getByText('Shared responsibility · edit and submit the deliverable',{exact:true}).waitFor()
 await inline.getByRole('button',{name:'Write content',exact:true}).waitFor()
 assert.equal(await inline.getByRole('button',{name:'Publish version',exact:true}).count(),0)
 await inline.getByRole('button',{name:'Close responsibility',exact:true}).click()
 await campaignDrawer.getByRole('button',{name:'Back to client campaigns',exact:true}).click()
 await campaignDrawer.waitFor({state:'hidden'})
 await clientCampaigns.getByRole('region',{name:'Client campaigns',exact:true}).getByText('Story campaign fixture',{exact:true}).waitFor()
 assert.ok(newCampaign)
 await clientCampaigns.getByRole('combobox',{name:'Select campaign',exact:true}).selectOption('2001-01-12-2026')
 await campaignDrawer.getByRole('button',{name:'Strategy',exact:true}).click()
 await campaignDrawer.getByRole('button',{name:'Calling Playbook',exact:true}).click()
 await campaignDrawer.getByRole('button',{name:'Write content',exact:true}).waitFor()
 await campaignDrawer.getByRole('button',{name:'Results',exact:true}).click()
 await campaignDrawer.getByRole('button',{name:'+ Map QBO',exact:true}).waitFor()
 await campaignDrawer.getByRole('region',{name:'Campaign outreach activity',exact:true}).getByText('Daily activity becomes available after actual launch is confirmed.',{exact:true}).waitFor()
 await campaignDrawer.getByRole('button',{name:'Execution',exact:true}).click()
 await campaignDrawer.getByRole('button',{name:'Schedule view',exact:true}).click()
 const collaborative=campaignDrawer.getByRole('region',{name:'Collaborative campaign canvas',exact:true})
 await collaborative.waitFor()
 assert.equal(await collaborative.locator('.ct-lane').count(),5)
 const campaignSearch=campaignDrawer.getByRole('textbox',{name:'Search campaign responsibilities',exact:true})
 await campaignSearch.fill('unmatched fixture')
 await collaborative.getByText('No tasks match the selected attention filter.',{exact:true}).waitFor()
 await campaignSearch.fill('')
 await collaborative.locator('.ct-node').first().waitFor()
 const beforeZoom=await collaborative.locator('.ct-node[data-checkpoint="PLAN-02"]').evaluate(n=>parseFloat(n.style.left))
 await campaignDrawer.getByRole('button',{name:'Zoom in timeline',exact:true}).click()
 assert.ok(await collaborative.locator('.ct-node[data-checkpoint="PLAN-02"]').evaluate(n=>parseFloat(n.style.left))>beforeZoom)
 await campaignDrawer.getByRole('button',{name:'Fit campaign timeline',exact:true}).click()
 await campaignDrawer.getByText('Detailed checkpoint timeline and dependencies',{exact:true}).click()
 const studio=campaignDrawer.getByRole('region',{name:'Campaign task explorer',exact:true})
 await studio.getByRole('region',{name:'Campaign task whiteboard',exact:true}).waitFor()
 await studio.getByRole('button',{name:'Task: Example task',exact:true}).click()
 await studio.getByRole('complementary',{name:'Selected task details',exact:true}).getByText('Saved structured brief',{exact:true}).waitFor()
 await studio.getByRole('button',{name:'Close task details',exact:true}).click()
 await studio.getByRole('button',{name:'Zoom out',exact:true}).click()
 assert.match(await studio.getByRole('group',{name:'Task canvas navigation'}).innerText(),/83%/)
 await studio.getByRole('button',{name:'Reset task canvas',exact:true}).click()
 const taskHeight=studio.getByRole('combobox',{name:'Canvas height',exact:true})
 await taskHeight.selectOption('large')
 assert.ok(Math.abs((await studio.locator('.ic-board').boundingBox()).height-620)<=2)
 await taskHeight.selectOption('comfortable')
 await studio.getByRole('button',{name:'Board',exact:true}).click()
 await studio.getByRole('button',{name:'Task: Example task',exact:true}).waitFor()
 await studio.getByRole('textbox',{name:'Search tasks and owners',exact:true}).fill('unmatched fixture')
 assert.equal(await studio.getByRole('button',{name:'Task: Example task',exact:true}).count(),0)
 await studio.getByRole('textbox',{name:'Search tasks and owners',exact:true}).fill('')
 await studio.getByRole('button',{name:'List',exact:true}).click()
 await studio.locator('tr').filter({hasText:'Example task'}).getByRole('button',{name:'Open',exact:true}).click()
 await inline.getByRole('heading',{name:'Required deliverable',exact:true}).waitFor()
 assert.equal(await inline.getByLabel('Task status',{exact:true}).count(),0)
 await inline.getByRole('button',{name:'Close responsibility',exact:true}).click()
 await collaborative.getByRole('button',{name:/Actual launch confirmation/}).click()
 await inline.getByRole('heading',{name:'Confirm actual campaign launch',exact:true}).waitFor()
 assert.equal(await inline.getByRole('button',{name:'Start Campaign',exact:true}).isDisabled(),true,'Legacy fixture displays its server-reported missing deliverable')
 await inline.getByText('Report a blocker or request revalidation',{exact:true}).click()
 await inline.getByLabel('Reason',{exact:true}).fill('Waiting for approved prospect evidence')
 await inline.getByRole('button',{name:'Report blocked',exact:true}).click()
 await campaignDrawer.getByText('Blocker recorded.',{exact:true}).waitFor()
 assert.equal(taskState(data.campaigns[0],'LAUNCH-01'),'BLOCKED')
 assert.deepEqual(taskWrites.map(({code,status})=>({code,status})),[{code:'LAUNCH-01',status:'BLOCKED'}])
 await inline.getByRole('button',{name:'Close responsibility',exact:true}).click()
 await campaignDrawer.getByRole('button',{name:'Back to client campaigns',exact:true}).click()
 await campaignDrawer.waitFor({state:'hidden'})
 await clientCampaigns.getByRole('link',{name:'Campaign Register',exact:true}).click()
 const clientRegister=page.getByRole('region',{name:'Campaign Register',exact:true})
 await clientRegister.getByRole('button',{name:'Open client campaigns 2001',exact:true}).waitFor()
 assert.equal(await clientRegister.locator('tbody tr').count(),1)
 assert.equal(await clientRegister.getByText('Story campaign fixture',{exact:true}).count(),0)
 await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'})
 await tabs.getByRole('button',{name:'Meeting Register',exact:true}).waitFor()
 assert.match(await pm.getByRole('button',{name:'Meeting clients',exact:true}).innerText(),/All active clients/)
 await picker(pm,'Meeting clients',[])
 await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).waitFor()
 await pm.getByRole('combobox',{name:'Meeting status',exact:true}).selectOption('Show')
 assert.equal(await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).count(),0)
 await pm.getByRole('combobox',{name:'Meeting status',exact:true}).selectOption('all')
 await pm.getByRole('button',{name:'More filters',exact:false}).click()
 assert.equal(await pm.getByRole('combobox',{name:'Meeting approval',exact:true}).count(),0)
 assert.equal(await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).count(),1)
 await pm.getByRole('button',{name:'Clear additional filters'}).click()
 await pm.getByRole('button',{name:'Done',exact:true}).click()
 const dialog=page.getByRole('dialog',{name:'Meeting details and PM actions'})
 await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).click()
 await dialog.getByText('Original follow-up',{exact:true}).waitFor()
 await dialog.getByText('555-0123',{exact:true}).waitFor()
 assert.match(page.url(),/\/story\/workspace$/)
 assert.equal(await dialog.getByRole('button',{name:'Update Invite Accepted',exact:true}).count(),0)
 await dialog.getByRole('button',{name:'Assign PM',exact:true}).click()
 await dialog.getByRole('heading',{name:'Assign responsible PM',exact:true}).waitFor()
 const responsiblePm=dialog.getByRole('combobox',{name:'Responsible PM',exact:true})
 await responsiblePm.waitFor()
 await responsiblePm.selectOption('U0000000007')
 assert.equal(await responsiblePm.inputValue(),'U0000000007')
 await dialog.getByRole('button',{name:'Save PM assignment',exact:true}).click()
 await dialog.getByRole('button',{name:'Reassign PM',exact:true}).waitFor()
 await dialog.getByText('Assigned PM notified by Slack DM.',{exact:true}).waitFor()
 await dialog.getByRole('button',{name:'Record Show / No Show',exact:true}).click()
 await dialog.getByLabel('Prospect showed?',{exact:true}).selectOption('YES')
 await dialog.getByLabel('Client showed?',{exact:true}).selectOption('YES')
 await dialog.getByLabel('Rating (1–10) · required',{exact:true}).selectOption('8')
 await dialog.getByLabel('Notes (optional)',{exact:true}).fill('Story outcome fixture')
 await dialog.getByRole('button',{name:'Save original Ops outcome',exact:true}).click()
 await dialog.getByText('Outcome recorded through CHUCK Ops Meeting Update.',{exact:true}).waitFor()
 await dialog.getByRole('button',{name:'Reschedule meeting',exact:true}).click()
 await dialog.getByLabel('Meeting time (h:mm)',{exact:true}).fill('10:00')
 await dialog.getByRole('button',{name:'Submit original CHUCK reschedule',exact:true}).click()
 await dialog.getByText('Operational meeting schedule updated through CHUCK.',{exact:true}).waitFor()
 await dialog.getByRole('button',{name:'Close',exact:true}).click()
 await dialog.waitFor({state:'hidden'})
 assert.deepEqual([pmAssignments,pmOutcomes,pmReschedules],[1,1,1])
 await meeting.getByText('10:00 AM',{exact:true}).waitFor()
 pmCanReassign=false
 await meeting.getByRole('button',{name:'Manage meeting 101',exact:true}).click()
 await dialog.getByText('Original follow-up',{exact:true}).waitFor()
 assert.equal(await dialog.getByRole('button',{name:'Reassign PM',exact:true}).count(),0)
 await page.keyboard.press('Escape')
 await dialog.waitFor({state:'hidden'})
 await Promise.all([page.waitForResponse(r=>r.url().includes('view=pm-story')&&new URL(r.url()).searchParams.get('meetingFrom')===lastMonthStart&&new URL(r.url()).searchParams.get('meetingTo')===lastMonthEnd),pm.getByRole('combobox',{name:'Meeting period',exact:true}).selectOption('lastMonth')])
 assert.equal(await pm.getByRole('combobox',{name:'Meeting period',exact:true}).inputValue(),'lastMonth')
 await pm.getByText(lastMonthStart+' – '+lastMonthEnd,{exact:true}).waitFor()
 await page.screenshot({path:'operations/tests/prototype-previews/story-pm-portfolio.png',fullPage:true})
 await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Clients',exact:true}).waitFor()
 assert.equal(await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link').count(),3)
 await page.screenshot({path:'operations/tests/prototype-previews/story-floating-menu.png',fullPage:true})
 await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Clients',exact:true}).click()
 await page.waitForURL('**/story/clients')
 const intelligence=page.locator('main[data-story-section="account-intelligence"]')
 await intelligence.getByRole('region',{name:'Client portfolio',exact:true}).waitFor()
 for(const width of [1440,1650,1920]){
  await page.setViewportSize({width,height:960})
  await assertFluidFrame(intelligence)
 }
 await page.setViewportSize({width:1650,height:960})
 const expanded=await assertFluidFrame(intelligence)
 await intelligence.getByRole('button',{name:'Collapse client navigation',exact:true}).click()
 const collapsed=await assertFluidFrame(intelligence)
 assert.ok(collapsed.workWidth-expanded.workWidth>=160,'Collapsing rail must reclaim its width')
 await intelligence.getByRole('button',{name:'Expand client navigation',exact:true}).click()
 await page.setViewportSize({width:1440,height:960})
 await intelligence.getByRole('link',{name:'Portfolio performance',exact:true}).click()
 await intelligence.locator('.pi-controls summary').click()
 const perf=intelligence.getByRole('region',{name:'Performance Table',exact:true})
 const tableControls=intelligence.getByRole('region',{name:'Independent performance controls',exact:true})
 await intelligence.getByRole('heading',{name:'Account delivery outlook',exact:true}).waitFor()
 await assertPlot(intelligence.getByRole('region',{name:'Account performance',exact:true}),'column')
 await assertPlot(intelligence.getByRole('region',{name:'Monthly QBO trend',exact:true}),'line')
 await intelligence.getByText('Detailed account performance figures',{exact:true}).click()
 await perf.getByRole('link',{name:'Example Client ↗',exact:true}).waitFor()
 await perf.getByRole('link',{name:'Zero Client ↗',exact:true}).waitFor()
 assert.equal(await intelligence.getByRole('region',{name:'Meeting Register',exact:true}).count(),0)
 await intelligence.getByRole('combobox',{name:'ATL cluster',exact:true}).selectOption('2')
 assert.equal(await intelligence.locator('.pm-account-health').getByRole('link',{name:'Example Client',exact:true}).count(),1)
 assert.equal(await intelligence.locator('.pm-account-health').getByRole('link',{name:'Zero Client',exact:true}).count(),0)
 assert.equal(await perf.getByRole('link',{name:'Zero Client ↗',exact:true}).count(),1)
 await picker(intelligence,'Intelligence clients',['Zero Client'])
 await intelligence.getByText('No active client in this selection.',{exact:true}).waitFor()
 await perf.getByRole('link',{name:'Example Client ↗',exact:true}).waitFor()
 await picker(intelligence,'Intelligence clients',[])
 await intelligence.getByRole('combobox',{name:'ATL cluster',exact:true}).selectOption('')
 const tableButton=tableControls.getByRole('button',{name:'Performance clients',exact:true})
 await tableButton.click()
 const options=tableControls.getByRole('group',{name:'Performance clients options',exact:true})
 await options.getByRole('searchbox',{name:'Search Performance clients'}).fill('Zero')
 assert.equal(await options.getByRole('checkbox',{name:'Example Client',exact:true}).count(),0)
 await options.getByRole('checkbox',{name:'Zero Client',exact:true}).check()
 await options.getByRole('searchbox',{name:'Search Performance clients'}).fill('')
 await options.getByRole('checkbox',{name:'Example Client',exact:true}).check()
 assert.equal(await options.getByRole('checkbox',{checked:true}).count(),2)
 await options.getByRole('button',{name:'Done',exact:true}).click()
 await picker(tableControls,'Performance clients',['Zero Client'])
 assert.equal(await perf.getByRole('link',{name:'Example Client ↗',exact:true}).count(),0)
 assert.equal(await intelligence.locator('.pm-account-health').getByRole('link',{name:'Example Client',exact:true}).count(),1)
 const overviewPeriod=intelligence.getByRole('group',{name:'Performance period',exact:true})
 const tablePeriod=tableControls.getByRole('group',{name:'Performance table period',exact:true})
 const waitPm=(check)=>page.waitForResponse(r=>r.url().includes('view=pm-story')&&check(new URL(r.url()).searchParams))
 await Promise.all([waitPm(p=>p.get('from')===lastMonthStart&&p.get('to')===lastMonthEnd&&p.get('meetingFrom')!==today),overviewPeriod.getByRole('button',{name:'Last Month',exact:true}).click()])
 assert.equal(await tableControls.getByLabel('Performance table period from',{exact:true}).inputValue(),monthStart)
 assert.match(await tableButton.innerText(),/Zero Client/)
 await Promise.all([waitPm(p=>p.get('from')===lastMonthStart&&p.get('to')===lastMonthEnd&&p.get('meetingFrom')===today&&p.get('meetingTo')===today),tablePeriod.getByRole('button',{name:'Last Month',exact:true}).click()])
 assert.equal(await overviewPeriod.getByLabel('Performance period from',{exact:true}).inputValue(),lastMonthStart)
 await Promise.all([waitPm(p=>p.get('from')===monthStart&&p.get('to')===today&&p.get('meetingFrom')===today&&p.get('meetingTo')===today),tablePeriod.getByRole('button',{name:'This month',exact:true}).click()])
 assert.equal(await overviewPeriod.getByLabel('Performance period from',{exact:true}).inputValue(),lastMonthStart)
 assert.equal(await tableControls.getByLabel('Performance table period through',{exact:true}).inputValue(),today)
 await picker(tableControls,'Performance clients',[])
 const search=perf.getByRole('textbox',{name:'Search Performance Table'})
 await search.fill('Example')
 await overviewPeriod.getByRole('button',{name:'This month',exact:true}).click()
 assert.equal(await search.inputValue(),'Example')
 await perf.getByRole('link',{name:'Example Client ↗',exact:true}).waitFor()
 await page.screenshot({path:'operations/tests/prototype-previews/story-account-intelligence.png',fullPage:true})
 await page.setViewportSize({width:390,height:844})
 await tableButton.click()
 await options.waitFor()
 const panel=await options.boundingBox()
 assert.ok(panel&&panel.x>=0&&panel.x+panel.width<=392,'Multi-client dropdown fits mobile width')
 await page.keyboard.press('Escape')
 assert.equal(await tableButton.getAttribute('aria-expanded'),'false')
 const pmDimensions=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}))
 assert.ok(pmDimensions.scroll<=pmDimensions.width+2,'Account Intelligence mobile width: '+JSON.stringify(pmDimensions))
 await page.setViewportSize({width:1440,height:960})
 await perf.getByRole('link',{name:'Example Client ↗',exact:true}).click()
 await page.waitForURL('**/story/client/2001?*')
 const client=page.locator('main[data-story-section="pm-client"]')
 await client.getByRole('heading',{name:'Example Client',exact:true}).waitFor()
 await client.getByRole('heading',{name:'Requires attention'}).waitFor()
 const canvas=client.getByRole('region',{name:'Client intelligence canvas',exact:true})
 await canvas.waitFor()
 const board=canvas.locator('.ic-board'),whiteboard=canvas.getByRole('region',{name:'Client history whiteboard'})
 await board.scrollIntoViewIfNeeded()
 const initialBoard=await board.boundingBox()
 assert.ok(initialBoard&&Math.abs(initialBoard.height-442)<=2,'Client canvas defaults to 30% taller')
 const heightControl=canvas.getByRole('combobox',{name:'Canvas height',exact:true})
 const resizeHandle=canvas.getByRole('separator',{name:'Resize canvas height',exact:true})
 await heightControl.selectOption('large')
 assert.ok(Math.abs((await board.boundingBox()).height-620)<=2)
 await resizeHandle.focus();await page.keyboard.press('ArrowDown')
 assert.equal(await resizeHandle.getAttribute('aria-valuenow'),'640')
 assert.equal(await page.evaluate(()=>localStorage.getItem('lynx.canvas.height.client')),'640')
 await resizeHandle.scrollIntoViewIfNeeded()
 const grip=await resizeHandle.boundingBox()
 assert.ok(grip)
 await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2)
 await page.mouse.down();await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2-40,{steps:4});await page.mouse.up()
 assert.equal(await resizeHandle.getAttribute('aria-valuenow'),'600')
 await heightControl.selectOption('comfortable')
 assert.equal(await page.evaluate(()=>localStorage.getItem('lynx.canvas.height.client')),null)
 assert.ok(Math.abs((await board.boundingBox()).height-initialBoard.height)<=2)
 assert.equal(await client.getByRole('heading',{name:'Current assignments',exact:true}).count(),1)
 await canvas.getByRole('button',{name:'Campaigns',exact:true}).click()
 await canvas.getByRole('textbox',{name:'Find event or task owner'}).fill('Example campaign')
 await canvas.getByRole('button',{name:/Campaign (plan|created): Example campaign/}).click()
 await canvas.getByRole('button',{name:'Task: Example task',exact:true}).waitFor()
 await canvas.getByRole('button',{name:'Task: Example task',exact:true}).click()
 await canvas.getByRole('complementary',{name:'Selected canvas record'}).getByText('Example PM',{exact:false}).waitFor()
 assert.equal((await board.boundingBox()).height,initialBoard.height)
 await canvas.getByRole('button',{name:'Reset canvas',exact:true}).click()
 await canvas.getByRole('textbox',{name:'Find event or task owner'}).fill('')
 await canvas.getByRole('button',{name:'Meetings',exact:true}).click()
 await canvas.getByRole('button',{name:'Meeting scheduled: Example Prospect',exact:true}).click()
 await canvas.getByRole('button',{name:'Milestone: Approved',exact:true}).waitFor()
 await canvas.getByRole('button',{name:'Milestone: Approved',exact:true}).click()
 await canvas.getByRole('complementary',{name:'Selected canvas record'}).getByText('Original event',{exact:true}).waitFor()
 assert.equal((await board.boundingBox()).height,initialBoard.height)
 await canvas.getByRole('button',{name:'Reset canvas',exact:true}).click()
 await canvas.getByRole('button',{name:'All activity',exact:true}).click()
 const transformBefore=await whiteboard.locator('.ic-world').evaluate(el=>el.style.transform)
 await whiteboard.focus();await page.keyboard.press('ArrowRight')
 assert.notEqual(await whiteboard.locator('.ic-world').evaluate(el=>el.style.transform),transformBefore)
 await canvas.getByRole('button',{name:'Zoom out',exact:true}).click()
 assert.equal(await canvas.getByRole('group',{name:'Canvas navigation'}).innerText(),'85%')
 await canvas.getByRole('button',{name:'Reset canvas',exact:true}).click()
 await page.setViewportSize({width:390,height:844})
 assert.ok(await canvas.evaluate(el=>el.getBoundingClientRect().right<=document.documentElement.clientWidth+2),'Canvas must fit mobile viewport')
 assert.ok(await board.evaluate(el=>Math.abs(el.getBoundingClientRect().height-410)<=2),'Mobile canvas defaults to 30% taller')
 await page.setViewportSize({width:1440,height:960})
 const clientTabs=client.getByRole('group',{name:'Client views'})
 assert.equal(await clientTabs.getByRole('button').count(),5)
 await clientTabs.getByRole('button',{name:'Operations',exact:true}).click()
 await client.getByRole('group',{name:'Operations views'}).getByRole('button',{name:'Meetings',exact:true}).click()
 assert.equal(await client.getByRole('combobox',{name:'Meeting period',exact:true}).inputValue(),'today')
 await clientTabs.getByRole('button',{name:'Performance',exact:true}).click()
 await client.getByRole('heading',{name:'Opportunity creation over time'}).waitFor()
 await client.getByRole('region',{name:'QBO evidence'}).getByText('101',{exact:true}).waitFor()
 await clientTabs.getByRole('button',{name:'Intelligence',exact:true}).click()
 await client.getByRole('region',{name:'Recorded client workbooks'}).getByText('Example workbook.xlsx',{exact:true}).waitFor()
 await clientTabs.getByRole('button',{name:'Overview',exact:true}).click()
 await page.screenshot({path:'operations/tests/prototype-previews/story-pm-client.png',fullPage:true})
 // Dedicated multi-meeting batch: one success, one stale rejection, assigned rows unavailable to non-reassigners.
 bulkScenario=true
 await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'})
 const batchRegister=page.getByRole('region',{name:'Meeting Register',exact:true})
 await batchRegister.getByRole('checkbox',{name:'Select meeting 201',exact:true}).waitFor()
 assert.equal(await batchRegister.getByRole('checkbox',{name:'Select meeting 203',exact:true}).isDisabled(),true)
 await batchRegister.getByRole('checkbox',{name:'Select meeting 201',exact:true}).check()
 await batchRegister.getByRole('checkbox',{name:'Select meeting 202',exact:true}).check()
 await batchRegister.getByRole('button',{name:'Bulk Update (2)',exact:true}).click()
 const bulkDialog=page.getByRole('dialog',{name:'Bulk meeting assignment',exact:true})
 await bulkDialog.getByRole('combobox',{name:'Assign meetings to',exact:true}).selectOption('U0000000007')
 assert.equal(bulkWrites.length,0,'Review and select do not mutate meetings')
 await bulkDialog.getByRole('button',{name:'Confirm 2 assignments',exact:true}).click()
 await bulkDialog.getByText('1 saved · 0 unchanged · 1 not confirmed.',{exact:false}).waitFor()
 assert.deepEqual(bulkWrites,['201','202'])
 await bulkDialog.getByRole('cell',{name:'Rejected',exact:true}).waitFor()
 await bulkDialog.getByRole('button',{name:'Done',exact:true}).click()
 await bulkDialog.waitFor({state:'hidden'})
 bulkScenario=false
 for(const role of ['sdr','atl','tl']){
  // Tear down the old document before changing the mock authenticated session.
  await page.goto('about:blank',{waitUntil:'load'})
  sessionRole=role
  await page.goto(base+'/story/account-intelligence',{waitUntil:'domcontentloaded'})
  if(role==='atl'){
   const shared=page.locator('main[data-story-section="account-intelligence"]');await shared.getByRole('heading',{name:'Clients',exact:true}).waitFor();await shared.getByRole('region',{name:'Client portfolio',exact:true}).waitFor();await shared.getByText('Zero Client',{exact:true}).first().waitFor();
  }
  const section=page.locator('main[data-story-section="'+(role==='sdr'?'sdr-account-intelligence':role==='atl'?'account-intelligence':'management-account-intelligence')+'"]')
  await section.getByRole('heading',{name:'Clients',exact:true}).waitFor()
  if(role!=='atl'){
  await section.getByRole('region',{name:'Client contribution',exact:true}).waitFor()
  await section.getByRole('combobox',{name:'Account Intelligence client'}).selectOption('2001')
  await assertPlot(section.getByRole('region',{name:'Selected client production',exact:true}),'line')
  await assertPlot(section.getByRole('region',{name:'Client contribution',exact:true}),'column')
  assert.equal(await section.locator('table:visible').count(),0)
  }
  assert.equal(await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link').count(),role==='tl'?4:3)
  assert.equal(await section.locator('.g2-panel').count(),0)
  await page.screenshot({path:'operations/tests/prototype-previews/story-'+role+'-accounts.png',fullPage:true})
  if(role==='tl'){
   await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Client Management',exact:true}).click()
   const shared=page.locator('main[data-story-section="account-intelligence"]');await shared.getByRole('region',{name:'Client portfolio',exact:true}).waitFor();await shared.getByText('Zero Client',{exact:true}).first().waitFor()
   await shared.getByRole('link',{name:'Meeting operations',exact:true}).click();await page.getByRole('heading',{name:'Meeting operations',exact:true}).waitFor();await page.getByRole('region',{name:'Meeting Register',exact:true}).waitFor()
  }
  if(role!=='sdr'){
   await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'My Workspace',exact:true}).click()
   await page.getByRole('complementary',{name:'Management navigation'}).waitFor()
   await assertPlot(page.getByRole('region',{name:'Team QBO trend',exact:true}),'line')
   await assertPlot(page.getByRole('region',{name:role==='tl'?'ATL performance':'SDR performance',exact:true}),'column')
   await page.screenshot({path:'operations/tests/prototype-previews/story-'+role+'-plotted-performance.png',fullPage:true})
   await page.getByRole('button',{name:'Meeting Register',exact:true}).click()
   const managerRegister=page.getByRole('region',{name:'Management Meeting Register',exact:true})
   await managerRegister.getByRole('columnheader',{name:'Prospect RSVP',exact:false}).waitFor()
   await managerRegister.getByRole('columnheader',{name:'Client RSVP',exact:false}).waitFor()
   await managerRegister.getByRole('columnheader',{name:'SDR confirmation',exact:false}).waitFor()
   await managerRegister.getByRole('cell',{name:'Accepted',exact:true}).waitFor()
   assert.equal(await managerRegister.getByRole('button',{name:'Bulk Update',exact:false}).count(),0)
   await managerRegister.getByRole('button',{name:'Columns',exact:true}).click()
   assert.equal(await managerRegister.getByRole('checkbox',{name:'AM notes',exact:true}).count(),0)
   await managerRegister.getByRole('button',{name:'Done',exact:true}).click()
  }
 }
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='sdr'
 await page.goto(base+'/story/client/2001',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/workspace')
 await page.locator('main[data-story-section="sdr-workspace"]').waitFor()
 }
 // Actual ATL receives the same native campaign drawer with assigned responsibility authoring.
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='atl'
 await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'})
 const manager=page.locator('main[data-story-section="sdr-management"]')
 await manager.getByRole('button',{name:'Campaign Register',exact:true}).click()
 await manager.getByRole('button',{name:'Open client campaigns 2001',exact:true}).click()
 await page.getByRole('combobox',{name:'Select campaign',exact:true}).selectOption('2001-01-12-2026')
 const atlCampaign=page.getByRole('region',{name:'Campaign control centre',exact:true})
 await page.waitForURL(url=>url.pathname==='/story/client/2001'&&url.searchParams.get('campaign')==='2001-01-12-2026')
 await atlCampaign.getByRole('button',{name:'Results',exact:true}).click()
 await atlCampaign.getByRole('heading',{name:'No launch confirmed',exact:true}).waitFor()
 assert.equal(await atlCampaign.locator('.cs-performance-details').getAttribute('open'),null)
 await atlCampaign.getByRole('button',{name:'+ Map QBO',exact:true}).waitFor()
 await atlCampaign.getByRole('button',{name:'Execution',exact:true}).click()
 const atlJourney=atlCampaign.getByRole('region',{name:'Campaign journey canvas',exact:true})
 await atlCampaign.getByRole('button',{name:'Map QBO',exact:true}).click()
 const directMapping=atlCampaign.getByRole('region',{name:'Selected campaign outcome workspace',exact:true})
 await directMapping.getByRole('button',{name:'Select',exact:true}).click()
 await directMapping.getByRole('button',{name:'Map to campaign',exact:true}).click()
 await directMapping.getByText('Source mapped to this campaign.',{exact:true}).waitFor()
 assert.equal(campaignEvidence.get(101).link.campaign_id,'2001-01-12-2026')
 await directMapping.getByRole('button',{name:'+ Map QBO',exact:true}).click()
 const picker=directMapping.getByRole('region',{name:'Map QBO',exact:true})
 await picker.getByRole('combobox',{name:'QBO client',exact:true}).selectOption('2002')
 await picker.getByRole('button',{name:'Search',exact:true}).click()
 await picker.getByRole('checkbox',{name:'Select QBO 201',exact:true}).check()
 await picker.getByRole('checkbox',{name:'Select QBO 202',exact:true}).check()
 await picker.getByRole('button',{name:'Map Selected QBOs',exact:true}).click()
 await directMapping.getByText('2 QBOs mapped to this campaign.',{exact:true}).waitFor()
 assert.equal(campaignEvidence.get(201).link.sourceClientId,2002);assert.equal(campaignEvidence.get(202).link.campaign_id,'2001-01-12-2026')
 console.log('PASS cross-client QBO filter and multi-selection map original client IDs in one batch')
 await directMapping.getByRole('button',{name:'Close outcomes',exact:true}).click()
 await atlJourney.locator('.cj-outcome[data-outcome-date="'+today+'"]').waitFor()
 await atlJourney.getByText('Awaiting launch confirmation',{exact:true}).waitFor()
 await atlJourney.locator('.cj-outcome[data-outcome-date="'+today+'"]').click()
 const outcomeWorkspace=atlCampaign.getByRole('region',{name:'Selected campaign outcome workspace',exact:true})
 await outcomeWorkspace.getByText('Example Prospect',{exact:true}).waitFor()
 await outcomeWorkspace.getByRole('button',{name:'Close outcomes',exact:true}).click()
 await atlCampaign.getByRole('button',{name:'Schedule view',exact:true}).click()
 const atlCanvas=atlCampaign.getByRole('region',{name:'Collaborative campaign canvas',exact:true})
 await atlCanvas.locator('.ct-outcome-node[data-outcome-date="'+today+'"]').waitFor()
 assert.equal(await atlCanvas.locator('.ct-lane').count(),6,'A mapped achievement adds the outcomes lane without changing the ten responsibilities')
 assert.equal(await atlCanvas.locator('.ct-node').count(),10)
 assert.equal(await atlCanvas.locator('.ct-node[data-checkpoint="PLAN-02"]').getAttribute('data-editable'),'true','ATL retains shared targeting authority')
 await atlCanvas.getByRole('button',{name:/Calling playbook/}).click()
 const atlInline=atlCampaign.locator('.cs-task-form')
 await atlInline.getByRole('button',{name:'Write content',exact:true}).click()
 const callImport=atlInline.getByRole('region',{name:'Import calling playbook',exact:true})
 const callPaste=callImport.getByRole('textbox',{name:'Calling playbook text',exact:true})
 assert.equal(await callPaste.inputValue(),'')
 await callImport.getByRole('button',{name:'Copy Instructions',exact:true}).waitFor()
 const previousCallVersions=(campaignVersions.get(data.campaigns[0].campaign_id)||[]).length
 await callPaste.fill('## Opening statement\nFixture opening\n## Value proposition\nFixture value\n## Discovery questions\n- Fixture question?\n## Call to action\nFixture CTA')
 await callImport.getByRole('button',{name:'Apply to fields',exact:true}).click()
 assert.equal(await callPaste.inputValue(),'')
 assert.equal(await atlInline.getByLabel('Opening statement',{exact:true}).inputValue(),'Fixture opening')
 assert.equal(await atlInline.getByLabel('Value proposition',{exact:true}).inputValue(),'Fixture value')
 assert.equal(await atlInline.getByLabel('Discovery question 1',{exact:true}).inputValue(),'Fixture question?')
 assert.equal(await atlInline.getByLabel('Call to action',{exact:true}).inputValue(),'Fixture CTA')
 assert.equal((campaignVersions.get(data.campaigns[0].campaign_id)||[]).length,previousCallVersions,'Import is local only')
 page.once('dialog',dialog=>dialog.accept())
 await atlInline.getByRole('button',{name:'Publish version',exact:true}).click()
 await atlInline.getByText('Fixture opening',{exact:true}).waitFor()
 await atlInline.getByText('Deliverable submitted and responsibility completed automatically.',{exact:true}).waitFor()
 assert.equal(taskState(data.campaigns[0],'CONTENT-02'),'COMPLETED')
 assert.equal(taskWrites.length,1,'ATL publishes the playbook without a separate task-status request')
 await atlInline.getByRole('button',{name:'Close responsibility',exact:true}).click()
 await atlCanvas.getByRole('button',{name:/Email drafts/}).click()
 await atlInline.getByRole('button',{name:'Write content',exact:true}).waitFor()
 await atlInline.getByRole('button',{name:'Close responsibility',exact:true}).click()
 assert.equal(await atlCampaign.getByRole('button',{name:'Super Admin controls',exact:true}).count(),0)
 await atlCampaign.getByRole('button',{name:'Back to client campaigns',exact:true}).click()
 await atlCampaign.waitFor({state:'hidden'})
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='sdr'
 await page.goto(base+'/story/work/campaigns',{waitUntil:'domcontentloaded'})
 await page.getByRole('region',{name:'Campaign register workspace',exact:true}).waitFor()
 // Authorized TL target editor remains reachable by its existing direct route.
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='tl'
 await page.goto(base+'/story/targets',{waitUntil:'domcontentloaded'})
 await page.getByRole('button',{name:'Edit target'}).click()
 await page.getByRole('spinbutton',{name:'Monthly QBO target'}).fill('12')
 await page.getByRole('textbox',{name:'Target change reason'}).fill('Agreed monthly target')
 await page.getByRole('button',{name:'Save target',exact:true}).click()
 await page.getByText('Client target saved as version 2.').waitFor()
 assert.equal(targetWriteCalls,1)
 await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'})
 const tlWorkspaces=page.getByRole('navigation',{name:'SDR TL workspaces'})
 await tlWorkspaces.waitFor()
 for(const label of ['Today','People','Clients','Operations','Performance'])await tlWorkspaces.getByRole('button',{name:new RegExp(label+'
 const allocation=page.locator('.ca-root')
 await allocation.getByRole('button',{name:'Manage',exact:true}).click()
 const allocationDialog=page.getByRole('dialog',{name:'Example Client'})
 const increment=allocationDialog.getByRole('button',{name:'Add 25 Example SDR allocation',exact:true})
 const input=allocationDialog.getByRole('spinbutton',{name:'Example SDR allocation',exact:true})
 for(let i=0;i<20;i++)await increment.click()
 await page.waitForFunction(()=>document.querySelector('dialog[open] input[aria-label="Example SDR allocation"]')?.value==='525')
 assert.equal(await input.inputValue(),'525')
 // A burst before the next render must preserve every delta, too.
 await increment.evaluate(button=>{for(let i=0;i<10;i++)button.click()})
 await page.waitForFunction(()=>document.querySelector('dialog[open] input[aria-label="Example SDR allocation"]')?.value==='775')
 const decrement=allocationDialog.getByRole('button',{name:'Subtract 25 Example SDR allocation',exact:true})
 await decrement.evaluate(button=>{for(let i=0;i<10;i++)button.click()})
 await page.waitForFunction(()=>document.querySelector('dialog[open] input[aria-label="Example SDR allocation"]')?.value==='525')
 await input.fill('500')
 await increment.click()
 await page.waitForFunction(()=>document.querySelector('dialog[open] input[aria-label="Example SDR allocation"]')?.value==='525')
 assert.equal(await input.inputValue(),'525')
 assert.equal(allocationReads,1);assert.equal(allocationWrites,0)
 await allocationDialog.getByRole('button',{name:'Save Changes',exact:true}).click()
 await allocationDialog.getByText('Allocation request limit reached.',{exact:true}).waitFor()
 assert.equal(await allocationDialog.getByRole('spinbutton',{name:'Example SDR allocation',exact:true}).inputValue(),'525')
 assert.equal(allocationReads,1);assert.equal(allocationWrites,1)
 await allocationDialog.getByRole('button',{name:'Save Changes',exact:true}).click({timeout:5000})
 await allocationDialog.getByText('Changes saved',{exact:true}).waitFor()
 assert.equal(allocationReads,1);assert.equal(allocationWrites,2)
 await allocationDialog.getByRole('button',{name:'Done',exact:true}).click()
 await allocation.getByRole('button',{name:'Performance',exact:true}).click()
 await allocation.getByText(/Verified data/).waitFor()
 await allocation.getByRole('button',{name:'SDR workload',exact:true}).click()
 assert.equal(allocationPerformanceReads,1)
 console.log('PASS 20 allocation edits use no writes; 429 retains draft; explicit retry returns plan without reload; performance cache reused')
 await page.getByRole('button',{name:'Availability & Leave',exact:true}).click()
 const daily=page.getByRole('region',{name:'Daily allocation editor'})
 const leave=daily.getByRole('group',{name:'Mark employee leave',exact:true})
 const mark=leave.getByRole('button',{name:'Mark leave',exact:true})
 const cancel=leave.getByRole('button',{name:'Cancel leave',exact:true})
 await leave.waitFor({state:'visible'})
 await mark.waitFor({state:'visible'})
 assert.equal(await leave.getByRole('combobox').count(),2)
 assert.equal(await leave.getByRole('table').count(),0)
 assert.equal(await leave.getByRole('checkbox').count(),0)
 assert.ok(await mark.isDisabled())
 await leave.getByRole('combobox',{name:'Select SDR for leave',exact:true}).selectOption('1')
 const leaveDate=leave.getByRole('combobox',{name:'Leave day',exact:true})
 assert.equal(await leaveDate.inputValue(),today)
 assert.equal(await leaveDate.locator('option').count(),3)
 await leaveDate.selectOption(dailyDays[1])
 await mark.click()
 await cancel.waitFor()
 await daily.getByRole('row').filter({hasText:'Example SDR'}).getByText('On leave',{exact:true}).waitFor()
 await cancel.click()
 await mark.waitFor()
 assert.equal(dailyWrites,0)
 await leaveDate.selectOption(today)
 await mark.click()
 await cancel.waitFor()
 await daily.getByRole('row').filter({hasText:'Example SDR'}).getByText('On leave',{exact:true}).waitFor()
 assert.equal(dailyWrites,0)
 console.log('PASS compact leave selector: two fields, three dates, mark/cancel draft, immediate SDR row status, no immediate write')
 await daily.getByRole('spinbutton',{name:'Daily calls Example Client Example SDR',exact:true}).fill('0')
 await daily.getByRole('spinbutton',{name:'Daily calls Example Client Teammate SDR',exact:true}).fill('625')
 assert.equal(dailyWrites,0)
 await daily.getByRole('button',{name:'Save Changes',exact:true}).click()
 await daily.getByText('Daily changes saved',{exact:true}).waitFor()
 assert.equal(dailyWrites,1)
 await cancel.waitFor()
 await leaveDate.selectOption(dailyDays[1])
 assert.equal(await daily.getByRole('spinbutton',{name:'Daily calls Example Client Example SDR',exact:true}).inputValue(),'525')
 assert.equal(await daily.getByRole('spinbutton',{name:'Daily calls Example Client Teammate SDR',exact:true}).inputValue(),'100')
 console.log('PASS daily leave and redistribution use one save; next date retains standard plan')
 await page.getByRole('button',{name:'Standard Plan',exact:true}).click()
 await page.getByRole('button',{name:'SDR workload',exact:true}).click()
 const standardAvailability=page.getByRole('combobox',{name:'SDR availability date',exact:true})
 const standardRow=page.getByRole('row').filter({hasText:'Example SDR'})
 await standardRow.getByText('On leave',{exact:true}).waitFor()
 await standardAvailability.selectOption(dailyDays[1])
 await standardRow.getByText('Available',{exact:true}).waitFor()
 await page.getByRole('button',{name:'Adjust daily calls',exact:true}).click()
 const reopenedDate=page.getByRole('combobox',{name:'Leave day',exact:true})
 await reopenedDate.waitFor()
 assert.equal(await reopenedDate.inputValue(),dailyDays[1])
 assert.equal(dailyWrites,1)
 console.log('PASS standard SDR workload shows dated leave and opens the same date for temporary allocation edits')
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='sdr'
 await page.goto(base+'/Login',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/workspace')
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor()
 await page.getByRole('button',{name:'Workspace profile',exact:true}).click()
 const profile=page.locator('.og-profile-menu')
 assert.equal(await profile.getByRole('link',{name:'My Workspace',exact:true}).getAttribute('href'),'/story/workspace')
 assert.equal(await profile.getByRole('link',{name:'Existing tools',exact:true}).getAttribute('href'),'/MyWorkspace')
 assert.equal(await profile.getByRole('link',{name:'Open LYNX',exact:true}).count(),0)
 await profile.getByRole('link',{name:'Existing tools',exact:true}).click()
 await page.waitForURL('**/MyWorkspace')
 await page.locator('.og-home').waitFor()
 await page.getByRole('link',{name:'My Workspace',exact:true}).filter({has:page.locator('svg')}).first().click()
 await page.waitForURL('**/story/workspace')
 await page.goto(base+'/prototype',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'Your day, in focus.'}).waitFor()
 assert.equal(await page.getByRole('combobox',{name:'Story person'}).inputValue(),'1')
 await page.screenshot({path:'operations/tests/prototype-previews/story-today.png',fullPage:true})
 await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Work'}).click()
 await page.getByRole('heading',{name:'Move the work forward.'}).waitFor()
 await page.getByRole('link',{name:'Example Prospect',exact:true}).first().click()
 await page.getByRole('heading',{name:'Example Client',exact:true}).waitFor()
 assert.equal(await page.locator('.og3-chapter').count(),6)
 await page.screenshot({path:'operations/tests/prototype-previews/story-client.png',fullPage:true})
 for(const [nav,heading] of [['Clients','Every client has a story.'],['Performance','Progress with context.'],['Intelligence','Understand before deciding.']]){
  await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:nav,exact:true}).click()
  await page.getByRole('heading',{name:heading,exact:true}).waitFor()
 }
 await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Today'}).click()
 await page.getByRole('combobox',{name:'Story perspective'}).selectOption('PM')
 await page.waitForURL(url=>url.searchParams.get('role')==='PM')
 await page.getByRole('combobox',{name:'Story person'}).selectOption('7')
 await page.waitForURL(url=>url.searchParams.get('role')==='PM'&&url.searchParams.get('person')==='7')
 await page.getByRole('combobox',{name:'Story person'}).selectOption('all')
 await page.waitForURL(url=>url.searchParams.get('role')==='PM'&&url.searchParams.get('person')==='all')
 // Test the exact URL and the rendered all-role projection separately.
 await page.waitForFunction(()=>document.querySelector('select[aria-label="Story person"]')?.value==='all'&&document.querySelector('select[aria-label="Story perspective"]')?.value==='PM')
 await page.goto(base+'/prototype?role=PM&person=all&days=30',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'PM in focus.',exact:true}).waitFor().catch(async e=>{throw Error('PM aggregate route failed; '+JSON.stringify({url:page.url(),headings:await page.locator('main h1,main h2').allTextContents(),person:await page.getByRole('combobox',{name:'Story person'}).inputValue().catch(()=>null),errors})+'; '+e.message)})
 await page.getByRole('combobox',{name:'Story person'}).selectOption('7')
 await page.waitForURL(url=>url.searchParams.get('role')==='PM'&&url.searchParams.get('person')==='7')
 await page.getByRole('heading',{name:"Example PM's workday."}).waitFor()
 await page.getByRole('combobox',{name:'Story reporting period'}).selectOption('7')
 await page.getByRole('heading',{name:"Example PM's workday."}).waitFor()
 await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Performance'}).click()
 assert.match(page.url(),/days=7/)
 assert.match(page.url(),/person=7/)
 await page.setViewportSize({width:390,height:844})
 await page.screenshot({path:'operations/tests/prototype-previews/story-mobile.png',fullPage:true})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2))
 await page.setViewportSize({width:1440,height:960})
 await page.goto(base+'/prototype/Explore',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'Start with the work you do.'}).waitFor()
 assert.equal(await page.locator('.rw-role-link').count(),8)
 await page.screenshot({path:'operations/tests/prototype-previews/home.png',fullPage:true})
 const roles=[['SDR','SDR','My follow-ups'],['SDR/ATL','SDR ATL','Review queue'],['SDR/TL','SDR TL','ATL cluster comparison'],['COE','COE','Workbook register'],['COE/ATL','COE ATL','Contributor workload'],['COE/TL','COE TL','Research organization coverage'],['PM','PM','My meetings today'],['APM','APM','Assigned client portfolio']]
 for(const [route,title,section] of roles){
  await page.goto(base+'/prototype/'+route,{waitUntil:'domcontentloaded'})
  await page.getByRole('heading',{name:title+' Workspace',exact:true}).waitFor()
  await page.getByRole('heading',{name:section,exact:true}).waitFor()
  assert.equal(await page.locator('main[data-prototype-view^="role-"]').count(),1)
  assert.equal(await page.getByRole('combobox',{name:'Preview person'}).count(),1)
  assert.equal(await page.getByRole('combobox',{name:'Reporting period'}).count(),1)
  await page.screenshot({path:'operations/tests/prototype-previews/'+route.replaceAll('/','-')+'.png',fullPage:true})
 }
 await page.goto(base+'/prototype/SDR',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'My follow-ups'}).waitFor()
 assert.equal(await page.getByRole('combobox',{name:'Preview person'}).inputValue(),'1')
 await page.getByRole('combobox',{name:'Preview person'}).selectOption('all')
 assert.match(page.url(),/person=all/)
 await page.getByRole('combobox',{name:'Role workspace'}).selectOption('COE')
 await page.getByRole('heading',{name:'COE Workspace'}).waitFor()
 await page.getByRole('heading',{name:'Workbook register'}).waitFor()
 assert.equal(await page.getByRole('combobox',{name:'Preview person'}).inputValue(),'all')
 await page.getByRole('searchbox',{name:'Search worklist'}).fill('unmatched-example-query')
 await page.getByText('No matching records.',{exact:true}).first().waitFor()
 await page.setViewportSize({width:390,height:844})
 await page.getByRole('searchbox',{name:'Search worklist'}).fill('')
 await page.screenshot({path:'operations/tests/prototype-previews/coe-mobile.png',fullPage:true})
 const dimensions=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}))
 assert.ok(dimensions.scroll<=dimensions.width+2,'Mobile page should not overflow horizontally: '+JSON.stringify(dimensions))
 await page.setViewportSize({width:1440,height:960})
 await page.goto(base+'/prototype/Client360/2001',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'Example Client',exact:true}).waitFor()
 await page.getByRole('heading',{name:'Campaign hypotheses & progress'}).waitFor()
 await page.screenshot({path:'operations/tests/prototype-previews/client360.png',fullPage:true})
 await page.getByRole('link',{name:'Example campaign'}).click()
 await page.getByRole('dialog',{name:'Campaign details'}).waitFor()
 await page.keyboard.press('Escape')
 await page.getByRole('dialog',{name:'Campaign details'}).waitFor({state:'hidden'})
 // The retired alternate interface must resolve to native Story, not its own skin.
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='sdr'
 await page.goto(base+'/G2',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/workspace')
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor()
 assert.equal(await page.locator('.g2-story,.g2-panel').count(),0)
 await page.getByRole('navigation',{name:'Story navigation'}).waitFor()
 await page.goto(base+'/G2/account-intelligence',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/clients')
 await page.getByRole('heading',{name:'Clients',exact:true}).waitFor()
 await page.goto(base+'/G2/today',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/today')
 await page.frameLocator('iframe[title="Today’s Story — SDR and Client Intelligence"]').getByRole('heading',{name:'Today’s Story.',exact:true}).waitFor()
 assert.equal(await page.locator('.g2-story,.g2-panel').count(),0)
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='pm'
 await page.goto(base+'/G2/client/2001?days=30',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/client/2001?days=30')
 await page.getByRole('heading',{name:'Example Client',exact:true}).waitFor()
 console.log('PASS retired G2 bookmarks resolve to native gated Story, including client links')
 // Returning sessions always open their own workspace, never a mode chooser.
 for(const role of ['sdr','atl','tl','coe','coe_atl','coe_tl','pm','apm','management']){
  // Tear down the old document before changing the mock authenticated session.
  await page.goto('about:blank',{waitUntil:'load'})
  sessionRole=role
  await page.goto(base+'/Login',{waitUntil:'domcontentloaded'})
  await page.waitForURL('**/story/workspace')
  const nav=page.getByRole('navigation',{name:'Story navigation'})
  await nav.getByRole('link',{name:'My Workspace',exact:true}).waitFor()
  assert.equal(await nav.getByRole('link',{name:'My Workspace',exact:true}).getAttribute('aria-current'),'page')
  assert.equal(await page.locator('.story-entry-option').count(),0)
  if(role==='management'){await page.getByRole('button',{name:'Workspace profile',exact:true}).click();assert.equal(await page.locator('.og-profile-menu').getByRole('link',{name:'Existing tools',exact:true}).getAttribute('href'),'/MyWorkspace')}
 }
 // COE work queue uses actual role, maps a canonical workbook and submits the existing task.
 await page.goto('about:blank',{waitUntil:'load'});sessionRole='coe';
 await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'});
 const coeNav=page.getByRole('navigation',{name:'Story navigation'});
 await page.getByRole('heading',{name:'COE Workspace',exact:true}).waitFor();
 assert.equal(await page.getByRole('combobox',{name:'View as',exact:true}).count(),0);
 const coeCanvas=page.getByRole('region',{name:'COE linear task canvas'});
 await coeCanvas.getByRole('heading',{name:'My work.'}).waitFor();
 await coeNav.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 const coeMenu=coeNav.getByRole('group',{name:'Workspace registers',exact:true});
 assert.equal(await coeMenu.getByRole('link',{name:'Workspace Overview',exact:true}).getAttribute('aria-current'),'page');
 await coeMenu.getByRole('link',{name:'Delivery & Accounts',exact:true}).click();
 await page.waitForURL('**/story/work/coe-delivery');
 await page.getByRole('heading',{name:'Workbook register',exact:true}).waitFor();
 await coeNav.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 assert.equal(await coeMenu.getByRole('link',{name:'Delivery & Accounts',exact:true}).getAttribute('aria-current'),'page');
 await coeMenu.getByRole('link',{name:'Workspace Overview',exact:true}).click();
 await page.waitForURL('**/story/workspace');
 await coeCanvas.getByRole('heading',{name:'My work.'}).waitFor();
 const researchId='2001-01-12-2026';
 await coeCanvas.getByRole('textbox',{name:'Find client or campaign'}).fill(researchId);
 const taskCard=coeCanvas.locator('[data-task-key="'+researchId+':TASK:LIST-01"]');
 await taskCard.click();
 const selectedTask=page.getByRole('region',{name:'Selected research task'});
 await selectedTask.getByRole('heading',{name:'What to research',exact:true}).waitFor();
 await selectedTask.getByRole('region',{name:'Workbook mapping'}).waitFor();
 assert.equal(await taskCard.getAttribute('aria-pressed'),'true');
 assert.ok(page.url().endsWith('/story/workspace'));
 await coeCanvas.getByRole('button',{name:'Fit canvas',exact:true}).click();
 await coeCanvas.getByRole('button',{name:'Zoom in',exact:true}).click();
 // The COE drawing surface remains neutral when the actual OG accent changes.
 const canvasAppearance=page.getByRole('button',{name:'Appearance controls',exact:true});
 await canvasAppearance.click();
 const canvasStudio=page.getByRole('dialog',{name:'LYNX OG appearance studio'});
 await canvasStudio.getByRole('button',{name:/Reset OG appearance/}).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.cl-scroll')).backgroundColor==='rgb(255, 255, 255)');
 await canvasStudio.getByRole('button',{name:'Choose Deep teal',exact:true}).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.cl-wires linearGradient stop')).stopColor==='rgb(20, 108, 112)');
 const neutralTexture=await coeCanvas.locator('.cl-scroll').evaluate(el=>getComputedStyle(el).backgroundImage);
 await canvasStudio.getByRole('button',{name:'Choose Terracotta',exact:true}).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.cl-wires linearGradient stop')).stopColor==='rgb(162, 77, 61)');
 assert.equal(await coeCanvas.locator('.cl-scroll').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
 assert.equal(await coeCanvas.locator('.cl-scroll').evaluate(el=>getComputedStyle(el).backgroundImage),neutralTexture);
 assert.equal(await coeCanvas.locator('.cl-wires ellipse').count(),0,'No large accent glow on the drawing surface');
 await canvasStudio.getByRole('button',{name:'Close appearance studio'}).click();
 await page.getByRole('button',{name:'Toggle light and deep darkness',exact:true}).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.cl-scroll')).backgroundColor==='rgb(25, 28, 31)');
 await canvasAppearance.click();
 await canvasStudio.getByRole('button',{name:/Reset OG appearance/}).click();
 await canvasStudio.getByRole('button',{name:'Close appearance studio'}).click();
 await page.screenshot({path:'operations/tests/prototype-previews/coe-linear-overview.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'COE linear overview remains contained on mobile');
 await page.setViewportSize({width:1440,height:960});
 await selectedTask.getByRole('button',{name:'Submit research for ATL review'}).waitFor();
 assert.equal(await selectedTask.getByRole('button',{name:'Submit research for ATL review'}).isDisabled(),true);
 await selectedTask.getByRole('button',{name:'+ Map workbook',exact:true}).click();
 await selectedTask.getByRole('button',{name:'Select',exact:true}).click();
 await selectedTask.getByRole('button',{name:'Map to campaign',exact:true}).click();
 await selectedTask.getByText('Source mapped to this campaign.',{exact:true}).waitFor();
 await selectedTask.getByRole('button',{name:'Submit research for ATL review'}).click();
 await selectedTask.getByText('Research submitted. ATL review is the next required step.',{exact:true}).waitFor();
 assert.equal(researchStatus,'COMPLETED');
 await selectedTask.getByRole('button',{name:'Full campaign',exact:true}).click();
 const researchDetail=page.getByRole('region',{name:'COE campaign detail'});
 await researchDetail.getByRole('heading',{name:'Example campaign',exact:true}).waitFor();
 await researchDetail.getByRole('heading',{name:'Campaign strategy & content'}).waitFor();
 assert.equal(await researchDetail.getByRole('button',{name:'Edit brief',exact:true}).count(),0);
 assert.equal(await researchDetail.getByRole('button',{name:'Super Admin',exact:true}).count(),0);
 await researchDetail.getByRole('button',{name:'Feedback',exact:true}).click();
 await researchDetail.getByLabel('Message',{exact:true}).fill('Confirm the target buyer titles');
 await researchDetail.getByRole('button',{name:'Record feedback'}).click();
 await researchDetail.getByText('Confirm the target buyer titles',{exact:true}).waitFor();
 await page.setViewportSize({width:390,height:844});
 const mobileWorkspace=page.getByRole('navigation',{name:'Story navigation'});
 await mobileWorkspace.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 assert.equal(await mobileWorkspace.getByRole('link',{name:'Workspace Overview',exact:true}).getAttribute('aria-current'),'page');
 await page.keyboard.press('Escape');
 await researchDetail.getByRole('button',{name:'Research library',exact:true}).click();
 await researchDetail.getByRole('separator',{name:'Resize canvas height'}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'COE workspace remains contained on mobile');
 await page.setViewportSize({width:1440,height:960});
 // The admin link grants no impersonation; the backend must return canAdmin.
 await page.goto('about:blank',{waitUntil:'load'});sessionRole='pm';mockSuperAdmin=true;
 await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'});
 const ownerNav=page.getByRole('navigation',{name:'Story navigation'});
 assert.equal(await ownerNav.getByRole('link',{name:'COE Workspace',exact:true}).count(),0);
 await ownerNav.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 const ownerMenu=ownerNav.getByRole('group',{name:'Workspace registers',exact:true});
 assert.equal(await ownerMenu.getByRole('link').count(),2);
 assert.equal(await ownerMenu.getByRole('link',{name:'Delivery & Accounts',exact:true}).count(),0);
 await page.keyboard.press('Escape');
 const ownerView=page.getByRole('combobox',{name:'View as',exact:true});
 assert.equal(await ownerView.inputValue(),'');
 await ownerView.selectOption('COE');
 await page.waitForURL('**/story/work/coe-delivery');
 await page.getByRole('heading',{name:'COE Workspace',exact:true}).waitFor();
 assert.equal(await ownerView.inputValue(),'COE');
 await page.getByRole('combobox',{name:'Preview person',exact:true}).selectOption('4');
 await page.getByRole('heading',{name:'Workbook register',exact:true}).waitFor();
 assert.equal(await page.getByRole('combobox',{name:'Role workspace',exact:true}).count(),0);
 await page.getByRole('link',{name:'Campaign Research',exact:true}).click();
 await page.waitForURL('**/story/work/coe');
 assert.equal(await ownerView.inputValue(),'COE');
 await page.getByRole('button',{name:'Campaigns',exact:true}).click();
 await page.getByRole('button',{name:'Open research '+researchId,exact:true}).click();
 await researchDetail.getByRole('button',{name:'Super Admin',exact:true}).click();
 const adminPanel=researchDetail.getByRole('region',{name:'Super Admin campaign controls'});
 await adminPanel.getByRole('button',{name:'Edit task',exact:true}).first().click();
 await adminPanel.getByLabel('Responsible employee').selectOption('5');
 await adminPanel.getByLabel('Reason for change *').fill('Correct research assignment');
 await adminPanel.getByRole('button',{name:'Save administrative change'}).click();
 await adminPanel.getByText('Administrative update saved and audited.',{exact:true}).waitFor();
 assert.equal(researchOwner,5);assert.equal(researchAdminWrites,1);
 await ownerView.selectOption('');
 await page.waitForURL('**/story/workspace');
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor();
 assert.equal(await ownerView.inputValue(),'');
 await ownerNav.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 assert.equal(await ownerMenu.getByRole('link').count(),2);
 await page.keyboard.press('Escape');
 await page.goto('about:blank',{waitUntil:'load'});mockSuperAdmin=false;sessionRole='sdr';
 await page.goto(base+'/story/work/coe',{waitUntil:'domcontentloaded'});
 await page.waitForURL('**/story/workspace');
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor();
 console.log('PASS COE research brief, canonical workbook mapping, gated submission, feedback, mobile canvas, audited admin and denied unrelated access');
 // Fresh login on an explicit deep link must not redirect to the default.
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='sdr';signedIn=false
 await page.goto(base+'/story/today',{waitUntil:'domcontentloaded'})
 await authenticateFixture()
 await page.frameLocator('iframe[title="Today’s Story — SDR and Client Intelligence"]').getByRole('heading',{name:'Today’s Story.',exact:true}).waitFor()
 assert.equal(new URL(page.url()).pathname,'/story/today')
 assert.equal(otpStarts,2);assert.equal(otpVerifies,3)
 // A direct unauthorized PM route remains denied for the verified SDR.
 await page.goto(base+'/PM',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'Operations Hub access restricted',exact:true}).waitFor()
 await page.getByRole('button',{name:'Back to my workspace',exact:true}).click()
 await page.waitForURL('**/story/workspace')
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor()
 console.log('PASS fresh OTP, rejected OTP, all nine login roles, default Story workspace, legacy tools, native deep link and denied route')
 assert.deepEqual(errors,[])
 console.log('PASS eight role routes, self/default perspective, role switch, search, mobile width and Client 360 drawer')
}finally{await browser.close()}
)}).waitFor()
 await page.getByRole('region',{name:'Department daily briefing'}).waitFor()
 assert.equal(await page.getByRole('button',{name:'Quick actions'}).count(),0,'No duplicate quick-actions drawer')
 await tlWorkspaces.getByRole('button',{name:/People$/}).click()
 await page.getByRole('heading',{name:'Team management'}).waitFor()
 await page.getByRole('button',{name:'+ Add SDR',exact:true}).waitFor()
 assert.equal(await page.getByRole('button',{name:'Create campaign',exact:true}).count(),0,'No parallel campaign creator')
 await tlWorkspaces.getByRole('button',{name:/Clients$/}).click()
 await page.getByRole('heading',{name:'Client portfolio'}).waitFor()
 await page.getByRole('button',{name:'Campaign oversight',exact:true}).click()
 await page.getByRole('heading',{name:'Campaign Register'}).waitFor()
 await tlWorkspaces.getByRole('button',{name:/Performance$/}).click()
 await page.getByRole('heading',{name:'Performance intelligence'}).waitFor()
 await tlWorkspaces.getByRole('button',{name:/Operations$/}).click()
 await page.getByRole('button',{name:'Call allocation & leave'}).waitFor()
 await page.getByRole('heading',{name:'Cluster Control Centre'}).waitFor()
 const allocation=page.locator('.ca-root')
 await allocation.getByRole('button',{name:'Manage',exact:true}).click()
 const allocationDialog=page.getByRole('dialog',{name:'Example Client'})
 const increment=allocationDialog.getByRole('button',{name:'Add 25 Example SDR allocation',exact:true})
 const input=allocationDialog.getByRole('spinbutton',{name:'Example SDR allocation',exact:true})
 for(let i=0;i<20;i++)await increment.click()
 await page.waitForFunction(()=>document.querySelector('dialog[open] input[aria-label="Example SDR allocation"]')?.value==='525')
 assert.equal(await input.inputValue(),'525')
 // A burst before the next render must preserve every delta, too.
 await increment.evaluate(button=>{for(let i=0;i<10;i++)button.click()})
 await page.waitForFunction(()=>document.querySelector('dialog[open] input[aria-label="Example SDR allocation"]')?.value==='775')
 const decrement=allocationDialog.getByRole('button',{name:'Subtract 25 Example SDR allocation',exact:true})
 await decrement.evaluate(button=>{for(let i=0;i<10;i++)button.click()})
 await page.waitForFunction(()=>document.querySelector('dialog[open] input[aria-label="Example SDR allocation"]')?.value==='525')
 await input.fill('500')
 await increment.click()
 await page.waitForFunction(()=>document.querySelector('dialog[open] input[aria-label="Example SDR allocation"]')?.value==='525')
 assert.equal(await input.inputValue(),'525')
 assert.equal(allocationReads,1);assert.equal(allocationWrites,0)
 await allocationDialog.getByRole('button',{name:'Save Changes',exact:true}).click()
 await allocationDialog.getByText('Allocation request limit reached.',{exact:true}).waitFor()
 assert.equal(await allocationDialog.getByRole('spinbutton',{name:'Example SDR allocation',exact:true}).inputValue(),'525')
 assert.equal(allocationReads,1);assert.equal(allocationWrites,1)
 await allocationDialog.getByRole('button',{name:'Save Changes',exact:true}).click({timeout:5000})
 await allocationDialog.getByText('Changes saved',{exact:true}).waitFor()
 assert.equal(allocationReads,1);assert.equal(allocationWrites,2)
 await allocationDialog.getByRole('button',{name:'Done',exact:true}).click()
 await allocation.getByRole('button',{name:'Performance',exact:true}).click()
 await allocation.getByText(/Verified data/).waitFor()
 await allocation.getByRole('button',{name:'SDR workload',exact:true}).click()
 assert.equal(allocationPerformanceReads,1)
 console.log('PASS 20 allocation edits use no writes; 429 retains draft; explicit retry returns plan without reload; performance cache reused')
 await page.getByRole('button',{name:'Availability & Leave',exact:true}).click()
 const daily=page.getByRole('region',{name:'Daily allocation editor'})
 const leave=daily.getByRole('group',{name:'Mark employee leave',exact:true})
 const mark=leave.getByRole('button',{name:'Mark leave',exact:true})
 const cancel=leave.getByRole('button',{name:'Cancel leave',exact:true})
 await leave.waitFor({state:'visible'})
 await mark.waitFor({state:'visible'})
 assert.equal(await leave.getByRole('combobox').count(),2)
 assert.equal(await leave.getByRole('table').count(),0)
 assert.equal(await leave.getByRole('checkbox').count(),0)
 assert.ok(await mark.isDisabled())
 await leave.getByRole('combobox',{name:'Select SDR for leave',exact:true}).selectOption('1')
 const leaveDate=leave.getByRole('combobox',{name:'Leave day',exact:true})
 assert.equal(await leaveDate.inputValue(),today)
 assert.equal(await leaveDate.locator('option').count(),3)
 await leaveDate.selectOption(dailyDays[1])
 await mark.click()
 await cancel.waitFor()
 await daily.getByRole('row').filter({hasText:'Example SDR'}).getByText('On leave',{exact:true}).waitFor()
 await cancel.click()
 await mark.waitFor()
 assert.equal(dailyWrites,0)
 await leaveDate.selectOption(today)
 await mark.click()
 await cancel.waitFor()
 await daily.getByRole('row').filter({hasText:'Example SDR'}).getByText('On leave',{exact:true}).waitFor()
 assert.equal(dailyWrites,0)
 console.log('PASS compact leave selector: two fields, three dates, mark/cancel draft, immediate SDR row status, no immediate write')
 await daily.getByRole('spinbutton',{name:'Daily calls Example Client Example SDR',exact:true}).fill('0')
 await daily.getByRole('spinbutton',{name:'Daily calls Example Client Teammate SDR',exact:true}).fill('625')
 assert.equal(dailyWrites,0)
 await daily.getByRole('button',{name:'Save Changes',exact:true}).click()
 await daily.getByText('Daily changes saved',{exact:true}).waitFor()
 assert.equal(dailyWrites,1)
 await cancel.waitFor()
 await leaveDate.selectOption(dailyDays[1])
 assert.equal(await daily.getByRole('spinbutton',{name:'Daily calls Example Client Example SDR',exact:true}).inputValue(),'525')
 assert.equal(await daily.getByRole('spinbutton',{name:'Daily calls Example Client Teammate SDR',exact:true}).inputValue(),'100')
 console.log('PASS daily leave and redistribution use one save; next date retains standard plan')
 await page.getByRole('button',{name:'Standard Plan',exact:true}).click()
 await page.getByRole('button',{name:'SDR workload',exact:true}).click()
 const standardAvailability=page.getByRole('combobox',{name:'SDR availability date',exact:true})
 const standardRow=page.getByRole('row').filter({hasText:'Example SDR'})
 await standardRow.getByText('On leave',{exact:true}).waitFor()
 await standardAvailability.selectOption(dailyDays[1])
 await standardRow.getByText('Available',{exact:true}).waitFor()
 await page.getByRole('button',{name:'Adjust daily calls',exact:true}).click()
 const reopenedDate=page.getByRole('combobox',{name:'Leave day',exact:true})
 await reopenedDate.waitFor()
 assert.equal(await reopenedDate.inputValue(),dailyDays[1])
 assert.equal(dailyWrites,1)
 console.log('PASS standard SDR workload shows dated leave and opens the same date for temporary allocation edits')
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='sdr'
 await page.goto(base+'/Login',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/workspace')
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor()
 await page.getByRole('button',{name:'Workspace profile',exact:true}).click()
 const profile=page.locator('.og-profile-menu')
 assert.equal(await profile.getByRole('link',{name:'My Workspace',exact:true}).getAttribute('href'),'/story/workspace')
 assert.equal(await profile.getByRole('link',{name:'Existing tools',exact:true}).getAttribute('href'),'/MyWorkspace')
 assert.equal(await profile.getByRole('link',{name:'Open LYNX',exact:true}).count(),0)
 await profile.getByRole('link',{name:'Existing tools',exact:true}).click()
 await page.waitForURL('**/MyWorkspace')
 await page.locator('.og-home').waitFor()
 await page.getByRole('link',{name:'My Workspace',exact:true}).filter({has:page.locator('svg')}).first().click()
 await page.waitForURL('**/story/workspace')
 await page.goto(base+'/prototype',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'Your day, in focus.'}).waitFor()
 assert.equal(await page.getByRole('combobox',{name:'Story person'}).inputValue(),'1')
 await page.screenshot({path:'operations/tests/prototype-previews/story-today.png',fullPage:true})
 await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Work'}).click()
 await page.getByRole('heading',{name:'Move the work forward.'}).waitFor()
 await page.getByRole('link',{name:'Example Prospect',exact:true}).first().click()
 await page.getByRole('heading',{name:'Example Client',exact:true}).waitFor()
 assert.equal(await page.locator('.og3-chapter').count(),6)
 await page.screenshot({path:'operations/tests/prototype-previews/story-client.png',fullPage:true})
 for(const [nav,heading] of [['Clients','Every client has a story.'],['Performance','Progress with context.'],['Intelligence','Understand before deciding.']]){
  await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:nav,exact:true}).click()
  await page.getByRole('heading',{name:heading,exact:true}).waitFor()
 }
 await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Today'}).click()
 await page.getByRole('combobox',{name:'Story perspective'}).selectOption('PM')
 await page.waitForURL(url=>url.searchParams.get('role')==='PM')
 await page.getByRole('combobox',{name:'Story person'}).selectOption('7')
 await page.waitForURL(url=>url.searchParams.get('role')==='PM'&&url.searchParams.get('person')==='7')
 await page.getByRole('combobox',{name:'Story person'}).selectOption('all')
 await page.waitForURL(url=>url.searchParams.get('role')==='PM'&&url.searchParams.get('person')==='all')
 // Test the exact URL and the rendered all-role projection separately.
 await page.waitForFunction(()=>document.querySelector('select[aria-label="Story person"]')?.value==='all'&&document.querySelector('select[aria-label="Story perspective"]')?.value==='PM')
 await page.goto(base+'/prototype?role=PM&person=all&days=30',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'PM in focus.',exact:true}).waitFor().catch(async e=>{throw Error('PM aggregate route failed; '+JSON.stringify({url:page.url(),headings:await page.locator('main h1,main h2').allTextContents(),person:await page.getByRole('combobox',{name:'Story person'}).inputValue().catch(()=>null),errors})+'; '+e.message)})
 await page.getByRole('combobox',{name:'Story person'}).selectOption('7')
 await page.waitForURL(url=>url.searchParams.get('role')==='PM'&&url.searchParams.get('person')==='7')
 await page.getByRole('heading',{name:"Example PM's workday."}).waitFor()
 await page.getByRole('combobox',{name:'Story reporting period'}).selectOption('7')
 await page.getByRole('heading',{name:"Example PM's workday."}).waitFor()
 await page.getByRole('navigation',{name:'Story navigation'}).getByRole('link',{name:'Performance'}).click()
 assert.match(page.url(),/days=7/)
 assert.match(page.url(),/person=7/)
 await page.setViewportSize({width:390,height:844})
 await page.screenshot({path:'operations/tests/prototype-previews/story-mobile.png',fullPage:true})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2))
 await page.setViewportSize({width:1440,height:960})
 await page.goto(base+'/prototype/Explore',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'Start with the work you do.'}).waitFor()
 assert.equal(await page.locator('.rw-role-link').count(),8)
 await page.screenshot({path:'operations/tests/prototype-previews/home.png',fullPage:true})
 const roles=[['SDR','SDR','My follow-ups'],['SDR/ATL','SDR ATL','Review queue'],['SDR/TL','SDR TL','ATL cluster comparison'],['COE','COE','Workbook register'],['COE/ATL','COE ATL','Contributor workload'],['COE/TL','COE TL','Research organization coverage'],['PM','PM','My meetings today'],['APM','APM','Assigned client portfolio']]
 for(const [route,title,section] of roles){
  await page.goto(base+'/prototype/'+route,{waitUntil:'domcontentloaded'})
  await page.getByRole('heading',{name:title+' Workspace',exact:true}).waitFor()
  await page.getByRole('heading',{name:section,exact:true}).waitFor()
  assert.equal(await page.locator('main[data-prototype-view^="role-"]').count(),1)
  assert.equal(await page.getByRole('combobox',{name:'Preview person'}).count(),1)
  assert.equal(await page.getByRole('combobox',{name:'Reporting period'}).count(),1)
  await page.screenshot({path:'operations/tests/prototype-previews/'+route.replaceAll('/','-')+'.png',fullPage:true})
 }
 await page.goto(base+'/prototype/SDR',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'My follow-ups'}).waitFor()
 assert.equal(await page.getByRole('combobox',{name:'Preview person'}).inputValue(),'1')
 await page.getByRole('combobox',{name:'Preview person'}).selectOption('all')
 assert.match(page.url(),/person=all/)
 await page.getByRole('combobox',{name:'Role workspace'}).selectOption('COE')
 await page.getByRole('heading',{name:'COE Workspace'}).waitFor()
 await page.getByRole('heading',{name:'Workbook register'}).waitFor()
 assert.equal(await page.getByRole('combobox',{name:'Preview person'}).inputValue(),'all')
 await page.getByRole('searchbox',{name:'Search worklist'}).fill('unmatched-example-query')
 await page.getByText('No matching records.',{exact:true}).first().waitFor()
 await page.setViewportSize({width:390,height:844})
 await page.getByRole('searchbox',{name:'Search worklist'}).fill('')
 await page.screenshot({path:'operations/tests/prototype-previews/coe-mobile.png',fullPage:true})
 const dimensions=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}))
 assert.ok(dimensions.scroll<=dimensions.width+2,'Mobile page should not overflow horizontally: '+JSON.stringify(dimensions))
 await page.setViewportSize({width:1440,height:960})
 await page.goto(base+'/prototype/Client360/2001',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'Example Client',exact:true}).waitFor()
 await page.getByRole('heading',{name:'Campaign hypotheses & progress'}).waitFor()
 await page.screenshot({path:'operations/tests/prototype-previews/client360.png',fullPage:true})
 await page.getByRole('link',{name:'Example campaign'}).click()
 await page.getByRole('dialog',{name:'Campaign details'}).waitFor()
 await page.keyboard.press('Escape')
 await page.getByRole('dialog',{name:'Campaign details'}).waitFor({state:'hidden'})
 // The retired alternate interface must resolve to native Story, not its own skin.
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='sdr'
 await page.goto(base+'/G2',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/workspace')
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor()
 assert.equal(await page.locator('.g2-story,.g2-panel').count(),0)
 await page.getByRole('navigation',{name:'Story navigation'}).waitFor()
 await page.goto(base+'/G2/account-intelligence',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/clients')
 await page.getByRole('heading',{name:'Clients',exact:true}).waitFor()
 await page.goto(base+'/G2/today',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/today')
 await page.frameLocator('iframe[title="Today’s Story — SDR and Client Intelligence"]').getByRole('heading',{name:'Today’s Story.',exact:true}).waitFor()
 assert.equal(await page.locator('.g2-story,.g2-panel').count(),0)
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='pm'
 await page.goto(base+'/G2/client/2001?days=30',{waitUntil:'domcontentloaded'})
 await page.waitForURL('**/story/client/2001?days=30')
 await page.getByRole('heading',{name:'Example Client',exact:true}).waitFor()
 console.log('PASS retired G2 bookmarks resolve to native gated Story, including client links')
 // Returning sessions always open their own workspace, never a mode chooser.
 for(const role of ['sdr','atl','tl','coe','coe_atl','coe_tl','pm','apm','management']){
  // Tear down the old document before changing the mock authenticated session.
  await page.goto('about:blank',{waitUntil:'load'})
  sessionRole=role
  await page.goto(base+'/Login',{waitUntil:'domcontentloaded'})
  await page.waitForURL('**/story/workspace')
  const nav=page.getByRole('navigation',{name:'Story navigation'})
  await nav.getByRole('link',{name:'My Workspace',exact:true}).waitFor()
  assert.equal(await nav.getByRole('link',{name:'My Workspace',exact:true}).getAttribute('aria-current'),'page')
  assert.equal(await page.locator('.story-entry-option').count(),0)
  if(role==='management'){await page.getByRole('button',{name:'Workspace profile',exact:true}).click();assert.equal(await page.locator('.og-profile-menu').getByRole('link',{name:'Existing tools',exact:true}).getAttribute('href'),'/MyWorkspace')}
 }
 // COE work queue uses actual role, maps a canonical workbook and submits the existing task.
 await page.goto('about:blank',{waitUntil:'load'});sessionRole='coe';
 await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'});
 const coeNav=page.getByRole('navigation',{name:'Story navigation'});
 await page.getByRole('heading',{name:'COE Workspace',exact:true}).waitFor();
 assert.equal(await page.getByRole('combobox',{name:'View as',exact:true}).count(),0);
 const coeCanvas=page.getByRole('region',{name:'COE linear task canvas'});
 await coeCanvas.getByRole('heading',{name:'My work.'}).waitFor();
 await coeNav.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 const coeMenu=coeNav.getByRole('group',{name:'Workspace registers',exact:true});
 assert.equal(await coeMenu.getByRole('link',{name:'Workspace Overview',exact:true}).getAttribute('aria-current'),'page');
 await coeMenu.getByRole('link',{name:'Delivery & Accounts',exact:true}).click();
 await page.waitForURL('**/story/work/coe-delivery');
 await page.getByRole('heading',{name:'Workbook register',exact:true}).waitFor();
 await coeNav.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 assert.equal(await coeMenu.getByRole('link',{name:'Delivery & Accounts',exact:true}).getAttribute('aria-current'),'page');
 await coeMenu.getByRole('link',{name:'Workspace Overview',exact:true}).click();
 await page.waitForURL('**/story/workspace');
 await coeCanvas.getByRole('heading',{name:'My work.'}).waitFor();
 const researchId='2001-01-12-2026';
 await coeCanvas.getByRole('textbox',{name:'Find client or campaign'}).fill(researchId);
 const taskCard=coeCanvas.locator('[data-task-key="'+researchId+':TASK:LIST-01"]');
 await taskCard.click();
 const selectedTask=page.getByRole('region',{name:'Selected research task'});
 await selectedTask.getByRole('heading',{name:'What to research',exact:true}).waitFor();
 await selectedTask.getByRole('region',{name:'Workbook mapping'}).waitFor();
 assert.equal(await taskCard.getAttribute('aria-pressed'),'true');
 assert.ok(page.url().endsWith('/story/workspace'));
 await coeCanvas.getByRole('button',{name:'Fit canvas',exact:true}).click();
 await coeCanvas.getByRole('button',{name:'Zoom in',exact:true}).click();
 // The COE drawing surface remains neutral when the actual OG accent changes.
 const canvasAppearance=page.getByRole('button',{name:'Appearance controls',exact:true});
 await canvasAppearance.click();
 const canvasStudio=page.getByRole('dialog',{name:'LYNX OG appearance studio'});
 await canvasStudio.getByRole('button',{name:/Reset OG appearance/}).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.cl-scroll')).backgroundColor==='rgb(255, 255, 255)');
 await canvasStudio.getByRole('button',{name:'Choose Deep teal',exact:true}).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.cl-wires linearGradient stop')).stopColor==='rgb(20, 108, 112)');
 const neutralTexture=await coeCanvas.locator('.cl-scroll').evaluate(el=>getComputedStyle(el).backgroundImage);
 await canvasStudio.getByRole('button',{name:'Choose Terracotta',exact:true}).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.cl-wires linearGradient stop')).stopColor==='rgb(162, 77, 61)');
 assert.equal(await coeCanvas.locator('.cl-scroll').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
 assert.equal(await coeCanvas.locator('.cl-scroll').evaluate(el=>getComputedStyle(el).backgroundImage),neutralTexture);
 assert.equal(await coeCanvas.locator('.cl-wires ellipse').count(),0,'No large accent glow on the drawing surface');
 await canvasStudio.getByRole('button',{name:'Close appearance studio'}).click();
 await page.getByRole('button',{name:'Toggle light and deep darkness',exact:true}).click();
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.cl-scroll')).backgroundColor==='rgb(25, 28, 31)');
 await canvasAppearance.click();
 await canvasStudio.getByRole('button',{name:/Reset OG appearance/}).click();
 await canvasStudio.getByRole('button',{name:'Close appearance studio'}).click();
 await page.screenshot({path:'operations/tests/prototype-previews/coe-linear-overview.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'COE linear overview remains contained on mobile');
 await page.setViewportSize({width:1440,height:960});
 await selectedTask.getByRole('button',{name:'Submit research for ATL review'}).waitFor();
 assert.equal(await selectedTask.getByRole('button',{name:'Submit research for ATL review'}).isDisabled(),true);
 await selectedTask.getByRole('button',{name:'+ Map workbook',exact:true}).click();
 await selectedTask.getByRole('button',{name:'Select',exact:true}).click();
 await selectedTask.getByRole('button',{name:'Map to campaign',exact:true}).click();
 await selectedTask.getByText('Source mapped to this campaign.',{exact:true}).waitFor();
 await selectedTask.getByRole('button',{name:'Submit research for ATL review'}).click();
 await selectedTask.getByText('Research submitted. ATL review is the next required step.',{exact:true}).waitFor();
 assert.equal(researchStatus,'COMPLETED');
 await selectedTask.getByRole('button',{name:'Full campaign',exact:true}).click();
 const researchDetail=page.getByRole('region',{name:'COE campaign detail'});
 await researchDetail.getByRole('heading',{name:'Example campaign',exact:true}).waitFor();
 await researchDetail.getByRole('heading',{name:'Campaign strategy & content'}).waitFor();
 assert.equal(await researchDetail.getByRole('button',{name:'Edit brief',exact:true}).count(),0);
 assert.equal(await researchDetail.getByRole('button',{name:'Super Admin',exact:true}).count(),0);
 await researchDetail.getByRole('button',{name:'Feedback',exact:true}).click();
 await researchDetail.getByLabel('Message',{exact:true}).fill('Confirm the target buyer titles');
 await researchDetail.getByRole('button',{name:'Record feedback'}).click();
 await researchDetail.getByText('Confirm the target buyer titles',{exact:true}).waitFor();
 await page.setViewportSize({width:390,height:844});
 const mobileWorkspace=page.getByRole('navigation',{name:'Story navigation'});
 await mobileWorkspace.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 assert.equal(await mobileWorkspace.getByRole('link',{name:'Workspace Overview',exact:true}).getAttribute('aria-current'),'page');
 await page.keyboard.press('Escape');
 await researchDetail.getByRole('button',{name:'Research library',exact:true}).click();
 await researchDetail.getByRole('separator',{name:'Resize canvas height'}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'COE workspace remains contained on mobile');
 await page.setViewportSize({width:1440,height:960});
 // The admin link grants no impersonation; the backend must return canAdmin.
 await page.goto('about:blank',{waitUntil:'load'});sessionRole='pm';mockSuperAdmin=true;
 await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'});
 const ownerNav=page.getByRole('navigation',{name:'Story navigation'});
 assert.equal(await ownerNav.getByRole('link',{name:'COE Workspace',exact:true}).count(),0);
 await ownerNav.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 const ownerMenu=ownerNav.getByRole('group',{name:'Workspace registers',exact:true});
 assert.equal(await ownerMenu.getByRole('link').count(),2);
 assert.equal(await ownerMenu.getByRole('link',{name:'Delivery & Accounts',exact:true}).count(),0);
 await page.keyboard.press('Escape');
 const ownerView=page.getByRole('combobox',{name:'View as',exact:true});
 assert.equal(await ownerView.inputValue(),'');
 await ownerView.selectOption('COE');
 await page.waitForURL('**/story/work/coe-delivery');
 await page.getByRole('heading',{name:'COE Workspace',exact:true}).waitFor();
 assert.equal(await ownerView.inputValue(),'COE');
 await page.getByRole('combobox',{name:'Preview person',exact:true}).selectOption('4');
 await page.getByRole('heading',{name:'Workbook register',exact:true}).waitFor();
 assert.equal(await page.getByRole('combobox',{name:'Role workspace',exact:true}).count(),0);
 await page.getByRole('link',{name:'Campaign Research',exact:true}).click();
 await page.waitForURL('**/story/work/coe');
 assert.equal(await ownerView.inputValue(),'COE');
 await page.getByRole('button',{name:'Campaigns',exact:true}).click();
 await page.getByRole('button',{name:'Open research '+researchId,exact:true}).click();
 await researchDetail.getByRole('button',{name:'Super Admin',exact:true}).click();
 const adminPanel=researchDetail.getByRole('region',{name:'Super Admin campaign controls'});
 await adminPanel.getByRole('button',{name:'Edit task',exact:true}).first().click();
 await adminPanel.getByLabel('Responsible employee').selectOption('5');
 await adminPanel.getByLabel('Reason for change *').fill('Correct research assignment');
 await adminPanel.getByRole('button',{name:'Save administrative change'}).click();
 await adminPanel.getByText('Administrative update saved and audited.',{exact:true}).waitFor();
 assert.equal(researchOwner,5);assert.equal(researchAdminWrites,1);
 await ownerView.selectOption('');
 await page.waitForURL('**/story/workspace');
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor();
 assert.equal(await ownerView.inputValue(),'');
 await ownerNav.getByRole('button',{name:'Choose workspace register',exact:true}).click();
 assert.equal(await ownerMenu.getByRole('link').count(),2);
 await page.keyboard.press('Escape');
 await page.goto('about:blank',{waitUntil:'load'});mockSuperAdmin=false;sessionRole='sdr';
 await page.goto(base+'/story/work/coe',{waitUntil:'domcontentloaded'});
 await page.waitForURL('**/story/workspace');
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor();
 console.log('PASS COE research brief, canonical workbook mapping, gated submission, feedback, mobile canvas, audited admin and denied unrelated access');
 // Fresh login on an explicit deep link must not redirect to the default.
 // Tear down the old document before changing the mock authenticated session.
 await page.goto('about:blank',{waitUntil:'load'})
 sessionRole='sdr';signedIn=false
 await page.goto(base+'/story/today',{waitUntil:'domcontentloaded'})
 await authenticateFixture()
 await page.frameLocator('iframe[title="Today’s Story — SDR and Client Intelligence"]').getByRole('heading',{name:'Today’s Story.',exact:true}).waitFor()
 assert.equal(new URL(page.url()).pathname,'/story/today')
 assert.equal(otpStarts,2);assert.equal(otpVerifies,3)
 // A direct unauthorized PM route remains denied for the verified SDR.
 await page.goto(base+'/PM',{waitUntil:'domcontentloaded'})
 await page.getByRole('heading',{name:'Operations Hub access restricted',exact:true}).waitFor()
 await page.getByRole('button',{name:'Back to my workspace',exact:true}).click()
 await page.waitForURL('**/story/workspace')
 await page.getByRole('heading',{name:'My Workspace',exact:true}).waitFor()
 console.log('PASS fresh OTP, rejected OTP, all nine login roles, default Story workspace, legacy tools, native deep link and denied route')
 assert.deepEqual(errors,[])
 console.log('PASS eight role routes, self/default perspective, role switch, search, mobile width and Client 360 drawer')
}finally{await browser.close()}
