/** Read-only projection of current, verified schedule evidence. No new tasks or dates. */
import {validDate} from './campaign-core.ts';
import type {Cycle,Delivery,WorkbookReceipt} from './campaign-schedule-v2.ts';
export type SlackWorkbookSource={processedAtUtc:string;preparedRows:number};
export function slackWorkbookReceiptMatches(receipt:WorkbookReceipt,delivery:Delivery,cycle:Cycle,mapping:Record<string,unknown>|undefined,source:SlackWorkbookSource|undefined){
 return !!mapping&&!!source&&mapping.evidenceKind==='WORKBOOK'&&mapping.sourceId===receipt.workbookId&&
  mapping.deliveryId===delivery.id&&mapping.cycleNumber===cycle.cycleNumber&&
  mapping.preparedRows===receipt.preparedRows&&mapping.processedAtUtc===receipt.sourceCreatedAtUtc&&
  Number.isSafeInteger(receipt.preparedRows)&&receipt.preparedRows>0&&source.preparedRows===receipt.preparedRows&&
  source.processedAtUtc===receipt.sourceCreatedAtUtc&&mapping.simulation!==true&&mapping.simulation!==1;
}
/** Rejected receipts remain immutable history. Only currently accepted
 * sources can satisfy the handoff; replacement workbooks may be verified
 * without requiring a previously rejected receipt to become approved. */
function deliveryEvidence(cycle:Cycle,d:Delivery,receiptValid:(r:WorkbookReceipt,d:Delivery)=>boolean,evidenceAvailable:boolean){
 const receipts=d.submissions.filter(r=>r.verification?.status!=='REJECTED');
 const valid=receipts.filter(r=>evidenceAvailable&&receiptValid(r,d));
 const evidenceChanged=receipts.length!==valid.length;
 const submitted=d.status==='COMPLETED'&&valid.length>0&&!evidenceChanged;
 const verified=submitted&&valid.every(r=>r.verification?.status==='VERIFIED');
 return {submitted,verified,evidenceChanged,hasReceipts:d.submissions.length>0,rejected:d.submissions.length>0&&receipts.length===0};
}
export function slackDeliveryRows(cycle:Cycle,recordVersion:number,today:string,targetingReady:boolean,receiptValid:(r:WorkbookReceipt,d:Delivery)=>boolean,evidenceAvailable=true){
 if(!['ACTIVE','PAUSED'].includes(cycle.state))return [];
 return cycle.deliveries.flatMap(d=>{
  const start=d.forecastStart?.date??d.releaseDate,due=d.forecastDue?.date;
  if(d.status==='CANCELLED'||!validDate(start)||!validDate(due)||start>due)return [];
  const e=deliveryEvidence(cycle,d,receiptValid,evidenceAvailable);
  // Legacy capacity schedules have submission-only completion. Fixed weekly
  // schedules explicitly require ATL verification before the verified badge.
  const weekly=cycle.policy==='FIXED_WEEKLY';
  const complete=weekly?e.verified:e.submitted;
  const status=complete?'COMPLETED':e.submitted?'AWAITING_APPROVAL':d.status==='COMPLETED'?'BLOCKED':d.status;
  const ready=cycle.state==='ACTIVE'&&targetingReady&&start<=today&&(!e.submitted&&(status!=='BLOCKED'||e.rejected));
  const statusLabel=e.verified?'Verified':e.submitted?'Submitted - review pending':d.status==='COMPLETED'?
   (!evidenceAvailable&&e.hasReceipts?'Evidence unavailable - use LYNX':e.evidenceChanged?'Evidence changed - use LYNX':'Rejected - correction required'):
   cycle.state==='PAUSED'?'Paused':status==='BLOCKED'?'Blocked':!targetingReady?'Waiting for targeting':start>today?'Scheduled':status;
  return [{taskId:d.id,taskCode:'LIST-01',taskVersion:recordVersion,mode:'LYNX_ONLY' as const,title:'Prospect workbook - week '+d.week+' (cycle '+cycle.cycleNumber+')',startDate:start,dueDate:due,status,validatedComplete:complete,statusLabel,notify:ready}];
 });
}
/** One review assignment per weekly delivery. No new task records or Slack
 * mutation authority; the review opens the existing LYNX verification UI. */
export function slackDeliveryReviewRows(cycle:Cycle,recordVersion:number,today:string,targetingReady:boolean,receiptValid:(r:WorkbookReceipt,d:Delivery)=>boolean,evidenceAvailable=true){
 if(cycle.policy!=='FIXED_WEEKLY'||!['ACTIVE','PAUSED'].includes(cycle.state))return [];
 return cycle.deliveries.flatMap(d=>{
  const start=d.forecastStart?.date??d.releaseDate,due=d.forecastDue?.date;
  if(d.status==='CANCELLED'||!validDate(start)||!validDate(due)||start>due)return [];
  const e=deliveryEvidence(cycle,d,receiptValid,evidenceAvailable);
  const status=e.verified?'COMPLETED':e.submitted?'AWAITING_APPROVAL':e.rejected||e.evidenceChanged?'BLOCKED':'PENDING';
  const statusLabel=e.verified?'Verified':e.submitted?'Ready for ATL verification':e.rejected?'Waiting for corrected workbook':e.evidenceChanged||!evidenceAvailable&&e.hasReceipts?'Evidence unavailable - use LYNX':cycle.state==='PAUSED'?'Paused':!targetingReady?'Waiting for targeting':start>today?'Scheduled':'Waiting for workbook submission';
  return [{taskId:d.id+':VERIFY',taskCode:'LIST-02',taskVersion:recordVersion,mode:'LYNX_ONLY' as const,title:'Verify prospect workbook - week '+d.week+' (cycle '+cycle.cycleNumber+')',startDate:start,dueDate:due,status,validatedComplete:e.verified,statusLabel,notify:cycle.state==='ACTIVE'&&e.submitted&&!e.verified}];
 });
}
