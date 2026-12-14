/** Read-only projection of existing schedule deliveries. No new tasks or dates. */
import {dateShift,validDate} from './campaign-core.ts';
import type {Cycle} from './campaign-schedule-v2.ts';
export function slackDeliveryRows(cycle:Cycle,recordVersion:number,today:string,targetingReady:boolean){
 if(!['ACTIVE','PAUSED'].includes(cycle.state))return [];
 return cycle.deliveries.flatMap(d=>{
  const start=d.forecastStart?.date??d.releaseDate,due=d.forecastDue?.date;
  if(d.status==='CANCELLED'||!validDate(start)||!validDate(due)||start>due)return [];
  const receipts=d.submissions.filter(r=>r.preparedRows>0&&r.verification?.status!=='REJECTED');
  const submitted=d.status==='COMPLETED'&&receipts.length>0;
  const verified=submitted&&receipts.some(r=>r.verification?.status==='VERIFIED');
  if(start>dateShift(today,14)||submitted&&due<dateShift(today,-14))return [];
  const status=submitted?'COMPLETED':d.status==='COMPLETED'?'BLOCKED':d.status;
  const ready=!submitted&&status!=='BLOCKED'&&cycle.state==='ACTIVE'&&targetingReady&&start<=today;
  const statusLabel=verified?'Verified':submitted?'Submitted - review pending':d.status==='COMPLETED'?'Rejected - use LYNX':cycle.state==='PAUSED'?'Paused':status==='BLOCKED'?'Blocked':!targetingReady?'Waiting for targeting':start>today?'Scheduled':status;
  return [{taskId:d.id,taskCode:'LIST-01',taskVersion:recordVersion,mode:'LYNX_ONLY' as const,title:'Prospect workbook - week '+d.week+' (cycle '+cycle.cycleNumber+')',startDate:start,dueDate:due,status,validatedComplete:submitted,statusLabel,notify:ready}];
 });
}
