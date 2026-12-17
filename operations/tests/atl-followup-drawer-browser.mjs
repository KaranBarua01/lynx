import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
const browser=await chromium.launch({headless:true})
const base='https://lynx-atl-drawer.test:4173'
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const people=[{user_id:1,display_name:'Example SDR',role:'SDR',team:'SDR'},{user_id:2,display_name:'Example ATL',role:'ATL',team:'SDR'},{user_id:3,display_name:'Example TL',role:'TL',team:'SDR'},{user_id:4,display_name:'Other ATL',role:'ATL',team:'SDR'},{user_id:5,display_name:'Other SDR',role:'SDR',team:'SDR'}]
const record={id:'101',response_id:101,client_name:'Example Client',date_ct:today,time_ct:'09:30',prospect_name:'Example Buyer',sdr_name:'Example SDR',recorded_atl:'Example ATL',prospect_rsvp:'Accepted',client_rsvp:'No response',call_confirmation:'Not recorded',followup_count:0,followup_state:'Due today',client:'Example Client',client_id:2001,sdr_user_id:1,meeting_date:today,meeting_time:'09:30',approval:'Approved',company:'Example Prospect',prospect:'Example Buyer',contact_number:'+1 202-555-0101',outcome:'Pending / other',pm:'Unassigned',followups:0,due_today:1,overdue:0}
const meeting={id:'101',account:'Example Client',company:'Example Prospect',prospect:'Example Buyer',prospectEmail:'buyer@example.test',prospectPhone:'+1 202-555-0101',sdrEmail:'sdr@example.test',atl:'Example ATL',assignedPmMemberId:'',assignedPmName:'Unassigned',clientInvited:true,inviteAccepted:null,inviteAcceptedSource:'QFR_SOURCE',inviteAcceptedUpdatedAt:'',inviteAcceptedUpdatedBy:'',inviteAcceptedReason:'',meetingDateCt:today,meetingDateLocal:today,meetingTimeCt:'09:30',meetingTimeLocal:'9:30 AM',meetingTimezone:'America/Chicago',meetingDatetimeIst:'',approved:true,approval:'Approved',status:'Pending',origin:'QFR',writable:true,rescheduleAllowed:true,proposal:null,followupCount:0,latestFollowup:null,followupConfirmed:false,rescheduleCount:0,pmOutcome:null,activityVersion:1,masterUpdatedAt:'2026-12-02T10:00:00Z'}
const peerRecord={...record,id:'102',response_id:102,time_ct:'11:30',sdr_name:'Other SDR',recorded_atl:'Other ATL',sdr_user_id:5,atl_user_id:4,sdr:'Other SDR',atl:'Other ATL',contact_number:'+1 202-555-0102',meeting_time:'11:30'}
let writes=0
async function contrast(locator){
 return locator.evaluate(el=>{
  const ctx=document.createElement('canvas').getContext('2d')
  const color=c=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=c;ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3)}
  const lum=rgb=>rgb.map(v=>{const x=v/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((n,x,i)=>n+x*[.2126,.7152,.0722][i],0)
  const fg=lum(color(getComputedStyle(el).color)),bg=lum([255,255,255]);return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)
 })
}
try{
 for(const role of ['atl','tl']){
  const page=await browser.newPage({viewport:{width:1440,height:960}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  let detailReads=0,delegatedReads=0,deny=false,recordingWrites=0,qboWrites=0,reschedules=0
  const selectedId=role==='atl'?'102':'101'
  let masterUpdatedAt=meeting.masterUpdatedAt,company=meeting.company,ndaCompany='Original NDA company',ndaAt=meeting.masterUpdatedAt,ndaWrites=0,evidenceDate=today
  await page.route(base+'/**',async route=>{
   const url=new URL(route.request().url()),path=url.pathname
   const respond=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)})
   if(path==='/api/lynx-auth/status')return respond({ok:true,enabled:true})
   if(path==='/api/lynx-auth/session')return respond({ok:true,user:{id:'fixture-'+role,name:role==='atl'?'Example ATL':'Example TL',role,admin:false,readOnly:false}})
   if(path==='/api/lynx-auth/activity')return respond({ok:true})
   if(path==='/api/lynx-auth/sdrtl/access'||path==='/api/lynx-auth/sdrtl/org/capabilities')return respond({ok:true,allowed:true,canPlan:false,canApply:false,canOnboard:false})
   if(path==='/api/prototype/data'&&url.searchParams.get('view')==='sdr-management'){
    const from=url.searchParams.get('from'),to=url.searchParams.get('to')
    evidenceDate=from
    const evidenceBase={client_id:2001,client_name:'Example Client',sdr_user_id:1,sdr_evidence:'RECORDED',booked_date:from,achievement_date:from,eligible:1,approval:'Approved',approval_status:'APPROVED'}
    const evidence=[{...evidenceBase,response_id:201,qbo:'NDA',company:ndaCompany},{...evidenceBase,response_id:202,qbo:'RFQ',company:'Historical RFQ company'},{...evidenceBase,response_id:103,qbo:'Meeting',company:'Historical pending prospect',eligible:0,achievement_date:null,approval:'Pending / unverified',approval_status:'PENDING'},{...evidenceBase,response_id:104,qbo:'Meeting',company:'Historical rejected prospect',eligible:0,achievement_date:null,approval:'Rejected',approval_status:'REJECTED'}]
    return respond({ok:true,role:role.toUpperCase(),preview:false,owner_management:false,root:people[role==='atl'?1:2],managers:[people[role==='atl'?1:2]],people:people.slice(0,3),scope:{atls:[2],sdrs:[1],ids:[1,2,3],sdrAtl:{'1':2}},clients:[{client_id:2001,client_name:'Example Client'}],assignments:[{client_id:2001,user_id:2,responsibility:'ATL',display_name:'Example ATL'}],qbos:evidence,prior:[],prior_from:from,prior_to:to,from,to,today,meetingFrom:url.searchParams.get('meetingFrom'),meetingTo:url.searchParams.get('meetingTo'),meetings:role==='atl'?[{...record,atl_user_id:2,sdr:'Example SDR',atl:'Example ATL'},peerRecord]:[record],meeting_people:role==='atl'?people:people.slice(0,3),meeting_sdr_atl:role==='atl'?{'1':2,'5':4}:{'1':2},meeting_truncated:false,performance_meetings:[record],performance_meeting_truncated:false,targets:null,staff_plans:null,client_plans:null,target_month:today.slice(0,7),controls:null})
   }
   if(path==='/api/lynx-auth/pm/access')return respond({ok:true,role,allowed:true,readOnly:false,canOutcome:false,canReschedule:role==='atl',canUpdateInvite:true,canAssignPm:false,canReassignPm:false})
   if(path==='/api/lynx-auth/pm/meeting'){
    const id=url.searchParams.get('id');detailReads++
    if(role==='atl'&&['103','104'].includes(id))return respond({ok:true,meeting:{...meeting,id,company:id==='103'?'Historical pending prospect':'Historical rejected prospect',approved:false,approval:id==='103'?'Pending / unverified':'Rejected',status:'Pending',meetingDateCt:evidenceDate,meetingDateLocal:evidenceDate,writable:false,rescheduleAllowed:false},timeline:[],followups:[]})
    assert.equal(id,selectedId)
    return respond({ok:true,meeting:{...meeting,id:selectedId,company,prospectPhone:role==='atl'?'+1 202-555-0102':'+1 202-555-0101',masterUpdatedAt,followupCount:writes,activityVersion:1+reschedules,meetingTimeLocal:reschedules?'10:00 AM':meeting.meetingTimeLocal,meetingTimeCt:reschedules?'10:00':meeting.meetingTimeCt,rescheduleCount:reschedules},timeline:[],followups:[]})
   }
   if(path==='/api/lynx-auth/pm/reschedule'){
    assert.equal(role,'atl');assert.equal(route.request().method(),'POST');
    const x=route.request().postDataJSON();assert.equal(x.id,selectedId);assert.equal(x.expectedVersion,1+reschedules);assert.equal(x.expectedUpdatedAt,masterUpdatedAt);assert.equal(x.newClock,'10:00');assert.equal(x.newZone,'America/Chicago');assert.equal(x.prospectEmail,meeting.prospectEmail);assert.equal('actor' in x,false);
    reschedules++;masterUpdatedAt='2026-12-03T14:00:00Z';return respond({ok:true,saved:true,warning:'Review external calendar invitation'});
   }
   if(path==='/api/lynx-auth/story/sdr-meeting'){
    assert.equal(role,'atl');assert.equal(url.searchParams.get('id'),selectedId);delegatedReads++
    if(deny)return respond({ok:false,error:'Meeting has no verified active SDR follow-up owner'},404)
    return respond({ok:true,meeting:{...meeting,id:selectedId,rescheduleAllowed:false},delegation:{ownerName:'Other SDR',phone:'555-0123'},followups:[],followup:{version:1,masterUpdatedAt:meeting.masterUpdatedAt,count:writes,pending:writes?null:{id:'pending-1',stage:'H2',due:'2026-12-03T10:00:00Z'},planned:[],reason:writes?'No due, actionable follow-up for the current schedule.':''}})
   }
   if(path==='/api/lynx-auth/story/sdr-followup'){
    assert.equal(role,'atl');assert.equal(route.request().method(),'POST')
    const x=route.request().postDataJSON();assert.equal(x.id,selectedId);assert.equal(x.pendingTaskId,'pending-1');assert.equal(x.status,'NO_ANSWER');assert.equal(x.notes,'Delegated test call');assert.equal('actor' in x,false);assert.equal('taskOwner' in x,false)
    writes++;return respond({ok:true,saved:true})
   }
   if(path.startsWith('/api/lynx-auth/atl/qbo/')){
     assert.equal(role,'atl');const id=url.searchParams.get('id');
     if(id==='201'||id==='202'){
      const action=path.split('/').at(-1),nda=id==='201';
      if(action==='record')return respond({ok:true,record:{id,account:'Example Client',qbo:nda?'NDA':'RFQ',approved:'Yes',is_approved:1,updated_at:nda?ndaAt:meeting.masterUpdatedAt,company_name:nda?ndaCompany:'Historical RFQ company',call_summary:'Historical summary'},fields:['company_name','call_summary'],canEdit:true,canReplaceRecording:false,audioAvailable:false,recordingLink:null,slackSync:ndaWrites&&nda?'SYNCED':null,history:[],reason:''})
      assert.equal(id,'201');const payload=route.request().postDataJSON();assert.equal(payload.id,id);assert.equal(payload.expectedUpdatedAt,ndaAt);assert.deepEqual(payload.patch,{company_name:'Corrected NDA company'});assert.equal('actor' in payload,false);
      if(action==='preview')return respond({ok:true,ticket:'signed-nda-fixture',before:{company_name:ndaCompany},after:payload.patch});
      if(action==='edit'){assert.equal(payload.ticket,'signed-nda-fixture');assert.equal(payload.confirmation,'APPLY');ndaCompany=payload.patch.company_name;ndaWrites++;ndaAt='2026-12-03T13:00:00Z';return respond({ok:true,applied:true,slackSync:'SYNCED'})}
      throw Error('Unexpected non-meeting operation '+action)
     }
     assert.equal(id,selectedId);
     const action=path.split('/').at(-1);
     if(action==='record')return respond({ok:true,record:{id:selectedId,account:'Example Client',qbo:'Meeting',approved:'Yes',is_approved:1,updated_at:masterUpdatedAt,company_name:company,call_summary:'Original summary'},fields:['company_name','call_summary'],canEdit:true,canReplaceRecording:true,audioAvailable:!!recordingWrites,recordingLink:null,slackSync:recordingWrites||qboWrites?'SYNCED':null,reason:'',history:[...(recordingWrites?[{recorded_at:masterUpdatedAt,actor_member_id:'Other ATL',reason:'Correct shared audio reference',action:'edit'}]:[]),...(qboWrites?[{recorded_at:masterUpdatedAt,actor_member_id:'Other ATL',reason:'Correct prospect company name',action:'edit'}]:[])]})
     const payload=route.request().postDataJSON();
     if(action==='preview'){assert.equal(payload.id,selectedId);assert.equal(payload.expectedUpdatedAt,masterUpdatedAt);assert.deepEqual(payload.patch,{company_name:'Corrected company'});return respond({ok:true,ticket:'signed-fixture',before:{company_name:company},after:payload.patch})}
     if(action==='edit'){assert.equal(payload.ticket,'signed-fixture');assert.equal(payload.confirmation,'APPLY');assert.equal(payload.expectedUpdatedAt,masterUpdatedAt);company=payload.patch.company_name;qboWrites++;masterUpdatedAt='2026-12-03T11:00:00Z';return respond({ok:true,applied:true,slackSync:'SYNCED'})}
     if(action==='replace-recording'){assert.equal(payload.replacement,'F1234567890');assert.equal(payload.expectedUpdatedAt,masterUpdatedAt);assert.equal(payload.confirmation,'REPLACE_RECORDING');assert.equal('actor' in payload,false);recordingWrites++;masterUpdatedAt='2026-12-03T12:00:00Z';return respond({ok:true,applied:true,slackSync:'SYNCED'})}
    }
    if(path.startsWith('/api/'))return respond({ok:false,error:'Unmocked fixture endpoint'},404)
   const response=await route.fetch({maxRetries:route.request().method()==='GET'?2:0,url:'http://127.0.0.1:4173'+path+url.search,headers:{...route.request().headers(),host:'127.0.0.1:4173'}})
   return route.fulfill({response})
  })
  await page.goto(base+'/story/workspace',{waitUntil:'domcontentloaded'})
  const main=page.locator('main[data-story-section="sdr-management"]')
  const tlTabs=page.getByRole('navigation',{name:'SDR TL workspaces'})
  // TLs reach the register through the Operations workspace; ATLs keep the management rail.
  if(role==='tl'){await tlTabs.getByRole('button',{name:/Operations$/}).click();await main.getByRole('button',{name:'Meeting register',exact:true}).click()}
  else await main.getByRole('button',{name:'Meeting Register',exact:true}).click()
  const register=main.getByRole('region',{name:'Management Meeting Register',exact:true})
  await register.getByRole('button',{name:'Manage meeting 101',exact:true}).waitFor()
   await register.getByRole('columnheader',{name:'Mobile / contact number',exact:false}).waitFor()
   await register.getByRole('cell',{name:'+1 202-555-0101',exact:true}).waitFor()
   if(role==='atl'){
    const filter=main.getByRole('combobox',{name:'ATL',exact:true});assert.equal(await filter.inputValue(),'2');assert.equal(await register.getByText('102',{exact:true}).count(),0);assert.equal(await register.getByText('101',{exact:true}).count(),1);
    await filter.selectOption('4');await register.getByText('102',{exact:true}).waitFor();await register.getByRole('cell',{name:'+1 202-555-0102',exact:true}).waitFor();assert.equal(await register.getByText('101',{exact:true}).count(),0);
    await filter.selectOption('');await register.getByText('101',{exact:true}).waitFor();assert.equal(await register.getByRole('button',{name:/^Manage meeting (101|102)$/}).count(),2);
    await filter.selectOption('4');await register.getByText('102',{exact:true}).waitFor();
    assert.equal(await register.getByRole('button',{name:'Follow-up Update',exact:true}).count(),0);assert.equal(await register.getByRole('button',{name:'Edit / audio',exact:true}).count(),0);
   }
  // Recreate the reported dark shell / light portal combination.
  await page.evaluate(()=>{const shell=document.querySelector('.og-shell');shell.style.color='rgb(248,250,252)'})
  await register.getByRole('button',{name:'Manage meeting '+selectedId,exact:true}).click()
  const native=page.getByRole('dialog',{name:'Meeting details and PM actions'})
  await native.getByRole('button',{name:'Update Invite Accepted',exact:true}).waitFor()
   await native.getByText(role==='atl'?'+1 202-555-0102':'+1 202-555-0101',{exact:true}).waitFor()
  assert.ok(await contrast(native.getByRole('heading',{name:'Example Client ↔ Example Prospect'}))>=4.5,'Meeting heading must remain readable on a white drawer in a dark shell')
  assert.ok(await contrast(native.getByText(writes+' recorded',{exact:true}))>=4.5,'Meeting values must remain readable')
  const follow=native.getByRole('button',{name:'Update SDR Follow-up',exact:true})
  assert.equal(await native.getByRole('button',{name:'Reschedule meeting',exact:true}).count(),role==='atl'?1:0)
  assert.equal(await native.getByRole('button',{name:'Record Show / No Show',exact:true}).count(),0)
  assert.equal(await native.getByRole('button',{name:'Cancel meeting',exact:true}).count(),0)
  if(role==='tl'){
   assert.equal(await follow.count(),0,'TL must not acquire delegated follow-up permission');assert.equal(await native.getByRole('navigation',{name:'Meeting sections'}).count(),0)
   assert.equal(delegatedReads,0)
  }else{
   await follow.waitFor()
   mkdirSync('operations/tests/prototype-previews',{recursive:true})
   await page.screenshot({path:'operations/tests/prototype-previews/atl-native-meeting-drawer.png'})
   // Denied preflight must not show a writable form.
   deny=true;await follow.click()
   const delegated=native.getByRole('region',{name:'ATL follow-up update'})
   await delegated.getByRole('alert').getByText('Meeting has no verified active SDR follow-up owner',{exact:false}).waitFor()
   assert.equal(await delegated.getByRole('button',{name:'Submit follow-up update'}).count(),0)
   assert.equal(await native.count(),1)
   await native.getByRole('button',{name:'Overview',exact:true}).click()
   await follow.waitFor()
   // Existing form and exact pending task are reused with no actor override.
   deny=false;await follow.click()
   await delegated.getByText('On behalf of Other SDR',{exact:true}).waitFor()
   await delegated.getByRole('combobox',{name:'Call result'}).selectOption('NO_ANSWER')
   await delegated.getByRole('textbox',{name:'SDR update'}).fill('Delegated test call')
   await delegated.getByRole('button',{name:'Submit follow-up update'}).click()
   await native.getByText('Follow-up recorded through CHUCK.',{exact:true}).waitFor()
   assert.equal(writes,1);assert.equal(detailReads,2);assert.equal(delegatedReads,2)
   assert.equal(await delegated.count(),0)
    await native.getByRole('button',{name:'QBO Details',exact:true}).click()
    await native.getByLabel('Company',{exact:true}).fill('Corrected company')
    await native.getByLabel('Reason for correction',{exact:true}).fill('Correct prospect company name')
    await native.getByRole('button',{name:'Review changes',exact:true}).click()
    await native.getByRole('button',{name:'Save correction',exact:true}).click()
    await native.getByText('QBO correction saved. Slack cards updated',{exact:true}).first().waitFor()
    assert.equal(qboWrites,1)
    await native.getByRole('button',{name:'Recording',exact:true}).click()
    await native.getByLabel('New recording',{exact:false}).fill('F1234567890')
    await native.getByLabel('Reason for replacement',{exact:true}).fill('Correct shared audio reference')
    page.once('dialog',dialog=>dialog.accept())
    await native.getByRole('button',{name:'Replace recording',exact:true}).click()
    await native.getByText('Recording replaced. Slack cards updated',{exact:true}).first().waitFor()
    assert.equal(recordingWrites,1);assert.equal(await native.count(),1)
    await native.getByRole('button',{name:'Activity History',exact:true}).click()
    await native.getByText('Correction history (2)',{exact:true}).waitFor()
    await native.getByText('Correct shared audio reference',{exact:false}).waitFor()
    await native.getByRole('button',{name:'Overview',exact:true}).click()
    await native.getByRole('button',{name:'Reschedule meeting',exact:true}).click()
    await native.getByLabel('Meeting time (h:mm)',{exact:true}).fill('10:00')
    await native.getByRole('button',{name:'Submit original CHUCK reschedule',exact:true}).click()
    await native.getByText('Operational meeting schedule updated through CHUCK.',{exact:false}).waitFor()
    assert.equal(reschedules,1)
  }
  await native.getByRole('button',{name:'Close',exact:true}).click()
  await native.waitFor({state:'hidden'})
  // The performance drawer is now the only historical QBO index.
  if(role==='tl')await tlTabs.getByRole('button',{name:/Performance$/}).click()
  else await main.getByRole('button',{name:'Cluster Control Centre',exact:true}).click()
  assert.equal(await main.getByRole('button',{name:'Team QBO Records',exact:true}).count(),0)
  assert.equal(await main.getByRole('region',{name:'Verified team QBOs',exact:true}).count(),0)
  await main.getByRole('button',{name:role==='atl'?'SDR Performance':'SDR performance',exact:true}).click()
  const period=main.getByRole('combobox',{name:'Performance period',exact:true})
  await period.selectOption('lastMonth')
  const figures=main.locator('details.story-chart-details')
  await figures.locator('summary').click()
  const grid=main.getByRole('region',{name:(role==='atl'?'Cluster Control Centre':'SDR TL Control Centre')+' — sdr',exact:true})
  await grid.getByRole('row').filter({hasText:'Example SDR'}).getByRole('button',{name:'Details',exact:true}).click()
  const evidenceDrawer=page.getByRole('dialog',{name:'Example SDR',exact:true})
  const evidence=evidenceDrawer.getByRole('region',{name:'Underlying QBO evidence',exact:true})
  await evidence.getByRole('heading',{name:'Underlying QBO evidence · 4',exact:true}).waitFor()
  assert.notEqual(evidenceDate.slice(0,7),today.slice(0,7))
  await evidence.getByText('Historical pending prospect',{exact:false}).waitFor()
  await evidence.getByText('Historical rejected prospect',{exact:false}).waitFor()
  if(role==='atl'){
   const type=evidence.getByRole('combobox',{name:'QBO type',exact:true})
   const approval=evidence.getByRole('combobox',{name:'Recorded approval',exact:true})
   const search=evidence.getByRole('searchbox',{name:'Search QBO evidence',exact:true})
   await type.selectOption('NDA')
   assert.equal(await evidence.getByRole('button',{name:'Open RFQ #202',exact:true}).count(),0)
   await search.fill('201')
   await evidence.getByRole('button',{name:'Open NDA #201',exact:true}).click()
   const nda=page.getByRole('dialog',{name:'QBO #201',exact:true})
   await nda.getByLabel('Company',{exact:true}).fill('Corrected NDA company')
   assert.equal(await evidenceDrawer.count(),0)
   assert.equal(await nda.getByRole('heading',{name:'Call recording',exact:true}).count(),0)
   await nda.getByLabel('Reason for correction',{exact:true}).fill('Correct historical NDA company')
   await nda.getByRole('button',{name:'Review changes',exact:true}).click()
   await nda.getByRole('button',{name:'Save correction',exact:true}).click()
   await nda.getByText('QBO correction saved. Slack cards updated',{exact:true}).waitFor()
   assert.equal(ndaWrites,1)
   await nda.getByRole('button',{name:'Back to evidence',exact:true}).click()
   await evidence.getByText('Corrected NDA company',{exact:false}).waitFor()
   assert.equal(await type.inputValue(),'NDA')
   assert.equal(await search.inputValue(),'201')
   await evidence.getByRole('button',{name:'Clear filters',exact:true}).click()
   await type.selectOption('RFQ')
   await evidence.getByRole('button',{name:'Open RFQ #202',exact:true}).click()
   const rfq=page.getByRole('dialog',{name:'QBO #202',exact:true})
   await rfq.getByLabel('Company',{exact:true}).waitFor()
   assert.equal(await rfq.getByLabel('Company',{exact:true}).inputValue(),'Historical RFQ company')
   assert.equal(await rfq.getByRole('heading',{name:'Call recording',exact:true}).count(),0)
   await rfq.getByRole('button',{name:'Back to evidence',exact:true}).click()
   await type.selectOption('Meeting')
   await approval.selectOption('Pending / unverified')
   assert.equal(await evidence.getByRole('button',{name:'Open Meeting #104',exact:true}).count(),0)
   await evidence.getByRole('button',{name:'Open Meeting #103',exact:true}).click()
   await native.getByRole('navigation',{name:'Meeting sections',exact:true}).waitFor()
   await native.getByRole('heading',{name:'Example Client ↔ Historical pending prospect',exact:true}).waitFor()
   assert.equal(await evidenceDrawer.count(),0)
   assert.equal(await native.getByRole('button',{name:'Reschedule meeting',exact:true}).isDisabled(),true)
   await native.getByRole('button',{name:'Close',exact:true}).click()
   await approval.selectOption('Rejected')
   await evidence.getByRole('button',{name:'Open Meeting #104',exact:true}).click()
   await native.getByRole('heading',{name:'Example Client ↔ Historical rejected prospect',exact:true}).waitFor()
   await native.getByRole('button',{name:'Close',exact:true}).click()
   await evidence.getByRole('button',{name:'Open Meeting #104',exact:true}).waitFor()
  }else{
   assert.equal(await evidence.getByRole('button',{name:/Open (Meeting|NDA|RFQ) #/}).count(),0,'TL evidence remains read only')
  }
  await evidenceDrawer.getByRole('button',{name:'Close',exact:true}).click()
  assert.deepEqual(errors,[])
  await page.close()
 }
 console.log('ATL shared drawer and historical evidence: cross-cluster operations, mobile, single-window corrections, NDA/RFQ, pending/rejected meetings, preserved filters and TL read-only passed')
}finally{await browser.close()}
