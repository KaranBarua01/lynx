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
export function slackDeliveryRows(cycle:Cycle,recordVersion:number,today:string,targetingReady:boolean,receiptValid:(r:WorkbookReceipt,d:Delivery)=>boolean,evidenceAvailable=true){
 if(!['ACTIVE','PAUSED'].includes(cycle.state))return [];
 return cycle.deliveries.flatMap(d=>{
  const start=d.forecastStart?.date??d.releaseDate,due=d.forecastDue?.date;
  if(d.status==='CANCELLED'||!validDate(start)||!validDate(due)||start>due)return [];
  const receipts=d.submissions.filter(r=>r.verification?.status!=='REJECTED');
  const valid=receipts.filter(r=>evidenceAvailable&&receiptValid(r,d));
  // Do not turn a historical receipt into a current completion claim if its
  // source or mapping disappeared. A mixed verified/pending set is not verified.
  const evidenceChanged=receipts.length!==valid.length;
  const submitted=d.status==='COMPLETED'&&valid.length>0&&!evidenceChanged;
  const verified=submitted&&valid.every(r=>r.verification?.status==='VERIFIED');
  const status=submitted?'COMPLETED':d.status==='COMPLETED'?'BLOCKED':d.status;
  const ready=!submitted&&status!=='BLOCKED'&&cycle.state==='ACTIVE'&&targetingReady&&start<=today;
  const statusLabel=verified?'Verified':submitted?'Submitted - review pending':d.status==='COMPLETED'?
   (!evidenceAvailable&&receipts.length?'Evidence unavailable - use LYNX':evidenceChanged?'Evidence changed - use LYNX':'Rejected - use LYNX'):
   cycle.state==='PAUSED'?'Paused':status==='BLOCKED'?'Blocked':!targetingReady?'Waiting for targeting':start>today?'Scheduled':status;
  return [{taskId:d.id,taskCode:'LIST-01',taskVersion:recordVersion,mode:'LYNX_ONLY' as const,title:'Prospect workbook - week '+d.week+' (cycle '+cycle.cycleNumber+')',startDate:start,dueDate:due,status,validatedComplete:submitted,statusLabel,notify:ready}];
 });
}
