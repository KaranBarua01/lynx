// Read-only projection of the existing research and schedule registers.
// Dates, ownership, receipts and status remain authoritative on the server.
import type {ResearchRegister,CoeScheduleRegister} from '../operations/campaign-client';
import {localDate,preparedRows} from '../../integrations/operations/campaign-schedule-v2.ts';
export type CoeTaskFocus={key:string;campaignId:string;cycleNumber?:number;deliveryId?:string};
export type CoeTaskCard=CoeTaskFocus&{clientId:number;week:number|null;title:string;clientName:string;ownerId:number|null;ownerName:string|null;label:string;date:string|null;originalDue:string|null;dateKind:'due'|'completion';status:string;state:'pending'|'progress'|'partial'|'submitted'|'blocked'|'paused';completed:boolean;overdue:boolean;rows:number|null;benchmark:number|null;workbooks:number};
export function coeTaskCards(research:ResearchRegister,schedule:CoeScheduleRegister|null):CoeTaskCard[]{
 const cards:CoeTaskCard[]=[];
 for(const r of research.rows){
  if(r.client_active!==1||r.simulation||['CLOSED','ARCHIVED'].includes(r.status)||r.schedule_version===2||!r.research_id||!r.research_status)continue;
  const completed=r.research_status==='COMPLETED';
  cards.push({key:r.research_id,campaignId:r.campaign_id,clientId:r.client_id,week:null,title:r.title,clientName:r.client_name,ownerId:r.research_owner_id,ownerName:r.research_owner,label:'LIST-01 · Initial list',date:r.research_due,originalDue:r.research_due,dateKind:'due',status:completed?'Submitted':r.research_status==='IN_PROGRESS'?'In progress':r.research_status==='AWAITING_APPROVAL'?'Awaiting approval':r.research_status==='BLOCKED'?'Blocked':'Pending',state:completed?'submitted':r.research_status==='BLOCKED'?'blocked':r.research_status==='IN_PROGRESS'?'progress':r.research_status==='AWAITING_APPROVAL'?'partial':'pending',completed,overdue:!completed&&!!r.research_due&&r.research_due<research.today,rows:null,benchmark:null,workbooks:r.mapped_workbooks});
 }
 for(const r of schedule?.rows||[]){
  const c=r.cycle;
  if(c.state==='CANCELLED')continue;
  for(const d of c.deliveries){
   if(d.status==='CANCELLED')continue;
   const completed=d.status==='COMPLETED',paused=!completed&&c.state==='PAUSED',partial=!completed&&d.submissions.length>0;
   const actual=completed&&d.actualCompletedAtUtc?localDate(d.actualCompletedAtUtc):null;
   const date=actual||d.forecastDue?.date||null;
   cards.push({key:d.id,campaignId:c.campaignId,cycleNumber:c.cycleNumber,deliveryId:d.id,clientId:c.clientId,week:d.week,title:r.title,clientName:r.clientName,ownerId:c.coeId,ownerName:r.coeName,label:'Weekly delivery · W'+d.week+(c.cycleNumber>1?' · C'+c.cycleNumber:''),date,originalDue:d.originalDue?.date||null,dateKind:actual?'completion':'due',status:completed?'Submitted':paused?'Paused':d.status==='BLOCKED'?'Blocked':partial?'Partial':d.status==='IN_PROGRESS'?'In progress':'Pending',state:completed?'submitted':paused?'paused':d.status==='BLOCKED'?'blocked':partial?'partial':d.status==='IN_PROGRESS'?'progress':'pending',completed,overdue:!completed&&!!d.originalDue&&d.originalDue.date<research.today,rows:preparedRows(d),benchmark:c.policy==='FIXED_WEEKLY'?null:c.contactBenchmark,workbooks:d.submissions.length});
  }
 }
 return [...new Map(cards.map(c=>[c.key,c])).values()].sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||a.clientName.localeCompare(b.clientName)||a.key.localeCompare(b.key));
}
export type CoeStation={key:string;date:string;cards:CoeTaskCard[];part:number;parts:number};
export const CARD_W=232,CARD_H=112,GAP=16,MARGIN=39,WORLD_H=444;
// Bound the rendered world, not the source. Large days split into accessible stations;
// every matching card is retained across pages.
export function coeStationPages(cards:CoeTaskCard[],today:string):CoeStation[][]{
 const groups=new Map<string,CoeTaskCard[]>([[today,[]]]);
 for(const c of cards){if(!c.date)continue;const row=groups.get(c.date)||[];row.push(c);groups.set(c.date,row)}
 const stations:CoeStation[]=[];
 for(const [date,items] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
  const parts=Math.max(1,Math.ceil(items.length/16));
  for(let i=0;i<parts;i++)stations.push({key:date+':'+i,date,cards:items.slice(i*16,(i+1)*16),part:i+1,parts});
 }
 const pages:CoeStation[][]=[];let page:CoeStation[]=[],count=0;
 for(const s of stations){if(page.length&&(page.length>=8||count+s.cards.length>32)){pages.push(page);page=[];count=0}page.push(s);count+=s.cards.length}
 if(page.length)pages.push(page);
 return pages;
}
export function coeLayout(stations:CoeStation[]){
 let cursor=MARGIN;
 const nodes=stations.map((s,i)=>{
  const top=s.cards.length===1?(i%2===0?1:0):Math.ceil(s.cards.length/2),bottom=s.cards.length-top;
  const n=Math.max(top,bottom,1),width=n*CARD_W+(n-1)*GAP,x=cursor+width/2,y=212+[-5,5,-7,4,-1,6][i%6];
  const cards=[...s.cards.slice(0,top).map((task,j)=>({task,above:true,x:x-(top*CARD_W+Math.max(0,top-1)*GAP)/2+j*(CARD_W+GAP),y:24+((i+j)%3)*9})),...s.cards.slice(top).map((task,j)=>({task,above:false,x:x-(bottom*CARD_W+Math.max(0,bottom-1)*GAP)/2+j*(CARD_W+GAP),y:286+((i+j)%3)*9}))];
  cursor+=width+35;return {...s,x,y,cards};
 });
 const width=Math.max(360,cursor-35+MARGIN);
 let rail=nodes.length?'M 12 '+nodes[0].y+' L '+nodes[0].x+' '+nodes[0].y:'';
 for(let i=1;i<nodes.length;i++){const a=nodes[i-1],b=nodes[i],dx=(b.x-a.x)*.46;rail+=' C '+(a.x+dx)+' '+a.y+', '+(b.x-dx)+' '+b.y+', '+b.x+' '+b.y}
 if(nodes.length)rail+=' L '+(width-12)+' '+nodes.at(-1)!.y;
 return {nodes,width,height:WORLD_H,rail};
}
export function coeBranchPath(s:{x:number;y:number},c:{x:number;y:number;above:boolean}){
 const cx=c.x+CARD_W/2,cy=c.above?c.y+CARD_H:c.y,sy=s.y+(c.above?-21:21),mid=(cy+sy)/2;
 return 'M '+cx+' '+cy+' C '+cx+' '+mid+', '+s.x+' '+mid+', '+s.x+' '+sy;
}
