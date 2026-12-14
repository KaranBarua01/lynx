import {validDate} from './campaign-core.ts';
/** Internal CHUCK transport contract. No browser role, token, or arbitrary routes. */
export const SLACK_CAMPAIGN_PATH='/api/internal/chuck-campaigns/v1/';
const campaign=/^[1-9]\d*-\d{2}-\d{2}-\d{4}(?:-\d{2})?$/;
const user=/^[UW][A-Z0-9]{8,16}$/;
const codes=new Set(['PLAN-01','PLAN-02','LIST-01','LIST-02','CONTENT-01','CONTENT-02','PREP-01','LAUNCH-01','REVIEW-01','REVIEW-02']);
export const isSlackCampaignCode=(code:string)=>codes.has(code);
export const slackCampaignOpen=(status:string)=>['DRAFT','PLANNING','PROSPECTING','LIVE','IN_REVIEW'].includes(status);
export const SLACK_CAMPAIGN_ROLES=['PM','ATL','COE','COE_ATL','COE_TL'] as const;
export const isSlackResearchRole=(role:string)=>['COE','COE_ATL','COE_TL'].includes(role);
export type SlackCampaignEnv={LYNX_CAMPAIGN_SLACK_ENABLED?:string;LYNX_CAMPAIGN_SLACK_BRIDGE_TOKEN?:string;LYNX_CAMPAIGN_SLACK_ALLOWED_USERS?:string};
export function slackCampaignAuthorized(request:Request,env:SlackCampaignEnv){
 const expected=env.LYNX_CAMPAIGN_SLACK_BRIDGE_TOKEN||'',actual=request.headers.get('x-chuck-campaign-bridge')||'';
 if(env.LYNX_CAMPAIGN_SLACK_ENABLED!=='true'||expected.length<32||expected.length>512||actual.length!==expected.length||request.method!=='POST')return false;
 let diff=0;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^actual.charCodeAt(i);
 return diff===0;
}
export function slackPilotUser(env:SlackCampaignEnv,id:string){
 return user.test(id)&&String(env.LYNX_CAMPAIGN_SLACK_ALLOWED_USERS||'').split(',').map(x=>x.trim()).filter(x=>user.test(x)).includes(id);
}
export function validSlackCampaignId(id:unknown):id is string{return typeof id==='string'&&id.length<=80&&campaign.test(id)}
export type SlackTaskSubmission={
 campaignId:string;taskId:string;slackUserId:string;expectedTaskVersion:number;
 expectedRootVersion:number;requestId:string;
 action:'complete'|'block'|'resume'|'content';reason?:string;actualLaunchDate?:string;decision?:string;content?:unknown;
};
export function parseSlackTaskSubmission(value:unknown):SlackTaskSubmission|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const p=value as Record<string,unknown>;
 if(Object.keys(p).some(k=>!['campaignId','taskId','slackUserId','expectedTaskVersion','expectedRootVersion','requestId','action','reason','actualLaunchDate','decision','content'].includes(k))||
 !validSlackCampaignId(p.campaignId)||typeof p.taskId!=='string'||!p.taskId.startsWith(p.campaignId+':TASK:')||(!isSlackCampaignCode(p.taskId.slice(p.campaignId.length+6))||p.taskId.endsWith(':TASK:LIST-01'))||
 typeof p.slackUserId!=='string'||!user.test(p.slackUserId)||!Number.isSafeInteger(p.expectedTaskVersion)||Number(p.expectedTaskVersion)<0||
 !Number.isSafeInteger(p.expectedRootVersion)||Number(p.expectedRootVersion)<0||
 typeof p.requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(p.requestId)||
 (typeof p.action!=='string'||!['complete','block','resume','content'].includes(p.action)))return null;
 const code=p.taskId.slice(p.campaignId.length+6);
 const contentCode=['PLAN-01','PLAN-02','CONTENT-01','CONTENT-02'].includes(code);
 if(p.action==='content'&&!contentCode||p.action==='complete'&&contentCode)return null;
 if(p.action==='content'){
  if(!p.content||typeof p.content!=='object'||Array.isArray(p.content)||p.reason!==undefined||p.actualLaunchDate!==undefined||p.decision!==undefined)return null;
 }else if(typeof p.reason!=='string'||p.reason.length>1000||p.reason.trim().length<10||p.content!==undefined||
 (p.action!=='complete'&&(p.actualLaunchDate!==undefined||p.decision!==undefined)))return null;
 if(p.actualLaunchDate!==undefined&&(p.action!=='complete'||code!=='LAUNCH-01'||typeof p.actualLaunchDate!=='string'||!validDate(p.actualLaunchDate)))return null;
 if(p.action==='complete'&&code==='LAUNCH-01'&&p.actualLaunchDate===undefined)return null;
 if(p.decision!==undefined&&(p.action!=='complete'||code!=='REVIEW-02'||typeof p.decision!=='string'||!['RETAIN','REFINE','REPLACE','STOP'].includes(p.decision)))return null;
 return p as SlackTaskSubmission;
}
export function slackCampaignUrl(clientId:number,campaignId:string){
 if(!Number.isSafeInteger(clientId)||clientId<=0||!validSlackCampaignId(campaignId)||!campaignId.startsWith(clientId+'-'))throw Error('Invalid campaign identity');
 return 'https://lynx.injindiaops.workers.dev/story/client/'+clientId+'?'+new URLSearchParams({view:'campaigns',campaign:campaignId}).toString();
}
