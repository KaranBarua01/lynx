/** COE work queue. One authoritative campaign register; no secondary research records. */
import {numericId} from './campaign-core.ts';
export const isResearchRole=(role:string)=>['coe','coe_atl','coe_tl'].includes(role);
export const canUseResearchRegister=(role:string)=>role==='super_admin'||isResearchRole(role);
export type ResearchActor={role:string;user_id:number};
export type ResearchQuery={after:string;clientId:number|null;search:string;status:'all'|'work'|'open'|'closed'|'archived'|'simulation'};
export const RESEARCH_PAGE_SIZE=60;
const campaignId=/^\d+-\d{2}-\d{2}-\d{4}(?:-\d{2})?$/;
export function parseResearchQuery(params:URLSearchParams):ResearchQuery|null{
 if([...params.keys()].some(k=>!['after','clientId','q','status'].includes(k))||new Set(params.keys()).size!==params.size)return null;
 const after=params.get('after')||'',raw=params.get('clientId'),search=(params.get('q')||'').trim(),status=params.get('status')||'all';
 if(after&&!campaignId.test(after)||raw!==null&&(!/^[1-9]\d*$/.test(raw)||!numericId(Number(raw)))||search.length>100||!['all','work','open','closed','archived','simulation'].includes(status))return null;
 return {after,clientId:raw===null?null:Number(raw),search,status:status as ResearchQuery['status']};
}
/** Require exactly one active, role-valid, non-conflicting current COE assignment.
 * Team access follows only verified COE ORG_MANAGER reporting edges. */
/** Clients with exactly one active, role-valid, non-conflicting current COE assignment. */
const coeAssigned=`SELECT a.client_id,MIN(a.user_id) owner FROM v_client_team_assignment_rows a
 LEFT JOIN user_registry u ON u.user_id=a.user_id
 WHERE a.responsibility='COE' AND a.effective_to_utc IS NULL
 GROUP BY a.client_id HAVING COUNT(DISTINCT a.user_id)=1
 AND SUM(CASE WHEN coalesce(a.evidence_status,'CONFLICT_REVIEW')='CONFLICT_REVIEW' OR coalesce(u.operational_active,0)<>1 OR coalesce(u.primary_role_code,'') NOT IN ('COE','COE_ATL','COE_TL') THEN 1 ELSE 0 END)=0`;
/** Every COE-assigned active client, for a verified COE ATL or TL, or the verified owner's preview (`super_admin`). */
export function allCoeClientsScope(actor:ResearchActor){
 if(actor.role==='super_admin')return {sql:'SELECT c.client_id FROM client_registry c JOIN ('+coeAssigned+') a ON a.client_id=c.client_id WHERE c.operational_active=1',params:[] as (string|number)[]};
 if(actor.role!=='coe_atl'&&actor.role!=='coe_tl')return {sql:'SELECT client_id FROM client_registry WHERE 1=0',params:[] as (string|number)[]};
 return {sql:'SELECT c.client_id FROM client_registry c JOIN ('+coeAssigned+') a ON a.client_id=c.client_id WHERE c.operational_active=1 AND EXISTS(SELECT 1 FROM user_registry viewer WHERE viewer.user_id=? AND viewer.operational_active=1 AND viewer.primary_role_code=?)',params:[actor.user_id,actor.role.toUpperCase()] as (string|number)[]};
}
export function researchClientScope(actor:ResearchActor,ownOnly=false){
 if(actor.role==='super_admin')return {sql:'SELECT client_id FROM client_registry',params:[]};
 if(!isResearchRole(actor.role))return {sql:'SELECT client_id FROM client_registry WHERE 1=0',params:[]};
 const assigned=coeAssigned;
 const edges=`SELECT l.user_id,MIN(l.manager_user_id) manager_user_id FROM user_reporting_lines l
 LEFT JOIN user_registry child ON child.user_id=l.user_id
 LEFT JOIN user_registry manager ON manager.user_id=l.manager_user_id
 WHERE l.relation_scope='ORG_MANAGER' AND l.effective_to_utc IS NULL
 GROUP BY l.user_id HAVING COUNT(DISTINCT l.manager_user_id)=1
 AND SUM(CASE WHEN coalesce(l.evidence_status,'CONFLICT_REVIEW')='CONFLICT_REVIEW' OR coalesce(child.operational_active,0)<>1 OR coalesce(manager.operational_active,0)<>1
 OR NOT coalesce((child.primary_role_code='COE' AND manager.primary_role_code IN ('COE_ATL','COE_TL')) OR (child.primary_role_code='COE_ATL' AND manager.primary_role_code='COE_TL'),0) THEN 1 ELSE 0 END)=0`;
 const direct='EXISTS(SELECT 1 FROM ('+edges+') l WHERE l.user_id=a.owner AND l.manager_user_id=?)';
 const indirect='EXISTS(SELECT 1 FROM ('+edges+') l JOIN ('+edges+') p ON p.user_id=l.manager_user_id WHERE l.user_id=a.owner AND p.manager_user_id=?)';
 const directOnly=ownOnly||actor.role==='coe';
 return {sql:'SELECT c.client_id FROM client_registry c JOIN ('+assigned+') a ON a.client_id=c.client_id WHERE c.operational_active=1 AND EXISTS(SELECT 1 FROM user_registry viewer WHERE viewer.user_id=? AND viewer.operational_active=1 AND viewer.primary_role_code=?) AND (a.owner=?'+(directOnly?'':' OR '+direct+(actor.role==='coe_tl'?' OR '+indirect:''))+')',
 params:[actor.user_id,actor.role.toUpperCase(),actor.user_id,...(directOnly?[]:actor.role==='coe_tl'?[actor.user_id,actor.user_id]:[actor.user_id])]};
}
export function researchRegisterQuery(actor:ResearchActor,q:ResearchQuery){
 const scope=researchClientScope(actor),admin=actor.role==='super_admin';
 const filter=["c.record_type='CAMPAIGN'","c.client_id IN ("+scope.sql+")"];
 const params:(string|number)[]=[...scope.params];
 if(!admin)filter.push("c.status<>'ARCHIVED' AND coalesce(json_extract(c.payload_json,'$.simulation'),0)=0");
 if(q.clientId!==null){filter.push('c.client_id=?');params.push(q.clientId)}
 if(q.search){filter.push("instr(lower(c.title||' '||coalesce(cr.display_name,cr.account_key)||' '||c.campaign_id),lower(?))>0");params.push(q.search)}
 const ordinary="coalesce(json_extract(c.payload_json,'$.simulation'),0)=0";
 const v2="coalesce(json_extract(c.payload_json,'$.scheduleV2.version'),0)=2";
 if(q.status==='work')filter.push("cr.operational_active=1 AND c.status NOT IN ('CLOSED','ARCHIVED') AND "+ordinary+" AND (coalesce(t.status,'MISSING')<>'COMPLETED' OR coalesce(r.status,'MISSING')<>'COMPLETED' OR ("+v2+" AND EXISTS(SELECT 1 FROM campaign_records s,json_each(s.payload_json,'$.scheduleV2.deliveries') w WHERE s.campaign_id=c.campaign_id AND (s.record_type='CAMPAIGN' OR (s.record_type='DOCUMENT' AND json_extract(s.payload_json,'$.kind')='SCHEDULE_CYCLE')) AND json_extract(s.payload_json,'$.scheduleV2.state')='ACTIVE' AND json_extract(w.value,'$.status') NOT IN ('COMPLETED','CANCELLED'))))");
 if(q.status==='open')filter.push("c.status NOT IN ('CLOSED','ARCHIVED') AND "+ordinary);
 if(q.status==='closed')filter.push("c.status='CLOSED' AND "+ordinary);
 if(q.status==='archived')filter.push("c.status='ARCHIVED' AND "+ordinary);
 if(q.status==='simulation')filter.push('NOT ('+ordinary+')');
 const where=filter.join(' AND ');
 const joins=` FROM campaign_records c JOIN client_registry cr ON cr.client_id=c.client_id
 LEFT JOIN user_registry u ON u.user_id=c.owner_user_id
 LEFT JOIN campaign_records t ON t.record_id=c.campaign_id||':TASK:LIST-01' AND t.record_type='TASK' AND t.campaign_id=c.campaign_id AND t.client_id=c.client_id
 LEFT JOIN user_registry coe ON coe.user_id=t.owner_user_id
 LEFT JOIN campaign_records r ON r.record_id=c.campaign_id||':TASK:LIST-02' AND r.record_type='TASK' AND r.campaign_id=c.campaign_id AND r.client_id=c.client_id
 LEFT JOIN user_registry atl ON atl.user_id=r.owner_user_id`;
 return {sql:`SELECT c.campaign_id,c.client_id,c.title,c.status,c.due_date AS launch_date,c.created_at_utc,
 cr.operational_active AS client_active,coalesce(cr.display_name,cr.account_key) AS client_name,u.display_name AS campaign_owner,
 coalesce(json_extract(c.payload_json,'$.simulation'),0) AS simulation,
 coalesce(json_extract(c.payload_json,'$.scheduleV2.version'),0) AS schedule_version,
 t.record_id AS research_id,t.status AS research_status,t.owner_user_id AS research_owner_id,coe.display_name AS research_owner,t.due_date AS research_due,
 r.record_id AS review_id,r.status AS review_status,atl.display_name AS review_owner,r.due_date AS review_due,
 (SELECT count(*) FROM campaign_records e WHERE e.campaign_id=c.campaign_id AND e.record_type='METRIC' AND e.status='LINKED' AND json_extract(e.payload_json,'$.evidenceKind')='WORKBOOK') AS mapped_workbooks
 `+joins+' WHERE '+where+' AND c.campaign_id>? ORDER BY c.campaign_id LIMIT '+(RESEARCH_PAGE_SIZE+1),
 params:[...params,q.after],countSql:'SELECT count(*) AS total'+joins+' WHERE '+where,countParams:params};
}
export async function researchScopeIncludes(db:D1Database,actor:ResearchActor,clientId:number){
 const scope=researchClientScope(actor);
 return !!await db.prepare('SELECT 1 AS ok WHERE ? IN ('+scope.sql+')').bind(clientId,...scope.params).first();
}
