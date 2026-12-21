/** Static read-only D1 query. No schema change; no user input in SQL text.
 * Current-team visibility is not historical credit. Live injcoedb reports
 * CURRENT_SOURCE_ONLY and VERIFIED_EFFECTIVE_DATE as current reporting-line
 * evidence (2026-11-30). Both are accepted only for unambiguous current scope.
 * Unknown/conflicting evidence must not widen the scope.
 */
export const QBO_EXPORT_QUERY = `
WITH unique_members AS (
 SELECT slack_member_id, MIN(user_id) AS user_id, MIN(display_name) AS display_name
 FROM user_registry WHERE length(trim(slack_member_id))>0
 GROUP BY slack_member_id HAVING COUNT(*)=1
), active_people AS (
 SELECT u.user_id,u.slack_member_id,u.display_name,u.primary_role_code
 FROM user_registry u
 JOIN unique_members m ON m.user_id=u.user_id AND m.slack_member_id=u.slack_member_id
 JOIN org_people p ON p.member_id=u.slack_member_id
 WHERE u.operational_active=1 AND u.operational_team='SDR'
 AND u.primary_role_code IN ('SDR','ATL','TL')
 AND p.active=1 AND p.team='SDR' AND p.role=u.primary_role_code
 GROUP BY u.user_id,u.slack_member_id,u.display_name,u.primary_role_code HAVING COUNT(*)=1
), actor AS (
 SELECT * FROM active_people WHERE user_id=? AND primary_role_code='TL'
), active_edges AS (
 SELECT l.user_id,l.relation_scope,MIN(l.manager_user_id) AS manager_user_id
 FROM user_reporting_lines l
 WHERE l.relation_scope IN ('SDR_ATL','ATL_TL')
 AND l.effective_to_utc IS NULL
 AND (l.effective_from_utc IS NULL OR datetime(l.effective_from_utc)<=datetime('now'))
 GROUP BY l.user_id,l.relation_scope
 HAVING COUNT(DISTINCT l.manager_user_id)=1
 AND SUM(CASE WHEN l.evidence_status IN ('CURRENT_SOURCE_ONLY','VERIFIED_EFFECTIVE_DATE') AND l.manager_user_id IS NOT NULL THEN 0 ELSE 1 END)=0
), scope AS (
 SELECT s.user_id AS sdr_id,s.display_name AS sdr_name,
 a.display_name AS atl_name,t.display_name AS tl_name
 FROM actor t JOIN active_edges ta ON ta.manager_user_id=t.user_id AND ta.relation_scope='ATL_TL'
 JOIN active_people a ON a.user_id=ta.user_id AND a.primary_role_code='ATL'
 JOIN active_edges sa ON sa.manager_user_id=a.user_id AND sa.relation_scope='SDR_ATL'
 JOIN active_people s ON s.user_id=sa.user_id AND s.primary_role_code='SDR'
), unique_active_email AS (
 SELECT lower(trim(employee_email)) AS email, MIN(user_id) AS user_id
 FROM user_registry WHERE operational_active=1 AND length(trim(employee_email))>0
 GROUP BY lower(trim(employee_email)) HAVING COUNT(*)=1
), evidence AS (
 SELECT response_id,MIN(sdr_evidence) AS sdr_evidence,
 MIN(historically_recorded_sdr_user_id) AS hist_id,
 MIN(current_email_candidate_user_id) AS candidate_id
 FROM v_canonical_qbo_evidence_v3
 GROUP BY response_id HAVING COUNT(*)=1
)
SELECT q.id AS response_id,q.qbo AS qbo_type,q.record_type,q.account,q.company_name AS company,
 q.prospect_name AS prospect,q.job_title AS title,q.source,
 q.achievement_date,q.booked_date,q.actual_date AS scheduled_date,q.meeting_time,q.time_zone,
 q.meeting_datetime_ct,q.meeting_datetime_ist,q.approved AS master_approval,
 q.client_invited,q.invite_accepted,q.verdict AS source_verdict,q.event AS source_event,
 q.is_show,q.is_no_show,q.is_cancelled,q.is_rescheduled,
 q.material,q.volume,q.commodity_offered AS commodity,q.specific_part,q.urgency,
 q.sdr_rating,q.tl_rating,q.updated_at AS source_record_updated,
 a.approval_status AS workflow_approval,a.pm_prospect_showed,a.pm_client_showed,
 a.pm_rating,a.pm_update_date_utc AS pm_update_date,
 a.stage1_sdr_booking AS sdr_booking,a.stage1_atl_approval AS atl_approval,
 a.stage1_tl_review AS tl_review,a.stage1_sdr_scheduling AS sdr_scheduling,a.stage1_reporting AS reporting,
 a.sdr_followup_count AS followup_count,a.reschedule_count,
 a.next_sdr_followup_due_at_utc AS next_followup_due,a.next_sdr_followup_status AS next_followup_status,
 a.next_scheduled_action_due_at_utc AS next_action_due,a.updated_at_utc AS activity_updated,
 CASE WHEN a.response_id IS NULL THEN 0 ELSE 1 END AS activity_present,
 s.sdr_name,s.atl_name AS current_atl_name,s.tl_name AS current_tl_name,
 ratl.display_name AS recorded_atl_name,rtl.display_name AS recorded_tl_name,
 e.sdr_evidence AS attribution_basis
FROM actor t
CROSS JOIN qbo_records q
LEFT JOIN qbo_activity a ON a.response_id=q.id
JOIN evidence e ON e.response_id=q.id
LEFT JOIN unique_active_email em ON em.email=lower(trim(q.email))
LEFT JOIN unique_members rsdr ON rsdr.slack_member_id=q.workflow_sdr_member_id
LEFT JOIN unique_members ratl ON ratl.slack_member_id=q.workflow_atl_member_id
LEFT JOIN unique_members rtl ON rtl.slack_member_id=q.workflow_tl_member_id
LEFT JOIN scope s ON s.sdr_id=CASE
 WHEN e.sdr_evidence='INTAKE_RECORDED_SDR' AND e.hist_id IS NOT NULL
  AND (e.candidate_id IS NULL OR e.candidate_id=e.hist_id) THEN e.hist_id
 WHEN e.sdr_evidence='CURRENT_EMAIL_CANDIDATE_ONLY' AND e.hist_id IS NULL
  AND e.candidate_id=em.user_id THEN e.candidate_id
 END
WHERE q.qbo IN ('Meeting','NDA','RFQ')
 AND (? IS NULL OR q.id>?)
 AND NOT EXISTS(SELECT 1 FROM qbo_admin_archives ar WHERE ar.record_id=q.id AND ar.restored_at IS NULL)
 AND (
   (s.sdr_id IS NOT NULL AND
    (length(trim(COALESCE(q.workflow_sdr_member_id,'')))=0 OR rsdr.user_id=s.sdr_id)
    AND (e.sdr_evidence<>'CURRENT_EMAIL_CANDIDATE_ONLY'
      OR length(trim(COALESCE(q.workflow_tl_member_id,'')))=0 OR rtl.user_id=t.user_id))
   OR
   -- Incomplete SDR attribution is not an authorization bypass: a recorded
   -- stable TL identity must independently match this verified actor.
   (e.sdr_evidence IN ('UNRESOLVED_CURRENT_EMAIL','MISSING_SOURCE_EMAIL')
    AND e.hist_id IS NULL AND e.candidate_id IS NULL
    AND length(trim(COALESCE(q.workflow_sdr_member_id,'')))=0
    AND q.workflow_tl_member_id=t.slack_member_id AND rtl.user_id=t.user_id)
 )
ORDER BY q.id LIMIT ?
`

/** Initial page is the same scoped SQL without the nullable cursor predicate.
 * Never bind a cursor for the first page. This avoids treating a nullable
 * parameter as a data restriction; subsequent pages retain the same scope. */
export const QBO_EXPORT_FIRST_PAGE_QUERY=QBO_EXPORT_QUERY.replace(' AND (? IS NULL OR q.id>?)\n','')

/** The administrative export is the union of existing TL scopes, NOT an
 * unscoped qbo_records scan. Keep the exact evidence and archive predicates.
 * Correlate each SDR scope row to its own TL to prevent cross-team matches
 * or duplicate rows when more than one active TL exists.
 * Only the server-verified admin actor may select this query.
 */
export const QBO_EXPORT_ADMIN_QUERY=QBO_EXPORT_QUERY
 .replace("user_id=? AND primary_role_code='TL'","primary_role_code='TL'")
 .replace('SELECT s.user_id AS sdr_id','SELECT t.user_id AS scope_tl_id,s.user_id AS sdr_id')
 .replace('LEFT JOIN scope s ON s.sdr_id=CASE','LEFT JOIN scope s ON s.scope_tl_id=t.user_id AND s.sdr_id=CASE')
export const QBO_EXPORT_ADMIN_FIRST_PAGE_QUERY=QBO_EXPORT_ADMIN_QUERY.replace(' AND (? IS NULL OR q.id>?)\n','')


/** Explicit organization-wide export policy for verified SDR ATLs (2026-12-04).
 * Every nonarchived Meeting, NDA and RFQ is eligible, irrespective of cluster,
 * date, or missing/conflicting attribution. The actor CTE still requires an
 * active SDR ATL. Scope/evidence joins only describe ownership; unresolved
 * evidence remains unresolved, never invented. Existing TL/Admin queries unchanged.
 */
export const QBO_EXPORT_ATL_QUERY = `
WITH unique_members AS (
 SELECT slack_member_id, MIN(user_id) AS user_id, MIN(display_name) AS display_name
 FROM user_registry WHERE length(trim(slack_member_id))>0
 GROUP BY slack_member_id HAVING COUNT(*)=1
), active_people AS (
 SELECT u.user_id,u.slack_member_id,u.display_name,u.primary_role_code
 FROM user_registry u
 JOIN unique_members m ON m.user_id=u.user_id AND m.slack_member_id=u.slack_member_id
 JOIN org_people p ON p.member_id=u.slack_member_id
 WHERE u.operational_active=1 AND u.operational_team='SDR'
 AND u.primary_role_code IN ('SDR','ATL','TL')
 AND p.active=1 AND p.team='SDR' AND p.role=u.primary_role_code
 GROUP BY u.user_id,u.slack_member_id,u.display_name,u.primary_role_code HAVING COUNT(*)=1
), actor AS (
 SELECT * FROM active_people WHERE user_id=? AND primary_role_code='ATL'
), active_edges AS (
 SELECT l.user_id,l.relation_scope,MIN(l.manager_user_id) AS manager_user_id
 FROM user_reporting_lines l
 WHERE l.relation_scope IN ('SDR_ATL','ATL_TL')
 AND l.effective_to_utc IS NULL
 AND (l.effective_from_utc IS NULL OR datetime(l.effective_from_utc)<=datetime('now'))
 GROUP BY l.user_id,l.relation_scope
 HAVING COUNT(DISTINCT l.manager_user_id)=1
 AND SUM(CASE WHEN l.evidence_status IN ('CURRENT_SOURCE_ONLY','VERIFIED_EFFECTIVE_DATE') AND l.manager_user_id IS NOT NULL THEN 0 ELSE 1 END)=0
), scope AS (
 SELECT s.user_id AS sdr_id,a.user_id AS atl_id,t.user_id AS tl_id,
 a.display_name AS atl_name,t.display_name AS tl_name
 FROM active_people s
 LEFT JOIN active_edges sa ON sa.user_id=s.user_id AND sa.relation_scope='SDR_ATL'
 LEFT JOIN active_people a ON a.user_id=sa.manager_user_id AND a.primary_role_code='ATL'
 LEFT JOIN active_edges ta ON ta.user_id=a.user_id AND ta.relation_scope='ATL_TL'
 LEFT JOIN active_people t ON t.user_id=ta.manager_user_id AND t.primary_role_code='TL'
 WHERE s.primary_role_code='SDR'
), unique_active_email AS (
 SELECT lower(trim(employee_email)) AS email, MIN(user_id) AS user_id
 FROM user_registry WHERE operational_active=1 AND length(trim(employee_email))>0
 GROUP BY lower(trim(employee_email)) HAVING COUNT(*)=1
), evidence AS (
 SELECT response_id,MIN(sdr_evidence) AS sdr_evidence,
 MIN(historically_recorded_sdr_user_id) AS hist_id,
 MIN(current_email_candidate_user_id) AS candidate_id
 FROM v_canonical_qbo_evidence_v3
 GROUP BY response_id HAVING COUNT(*)=1
)
SELECT q.id AS response_id,q.qbo AS qbo_type,q.record_type,q.account,q.company_name AS company,
 q.prospect_name AS prospect,q.job_title AS title,q.source,
 q.achievement_date,q.booked_date,q.actual_date AS scheduled_date,q.meeting_time,q.time_zone,
 q.meeting_datetime_ct,q.meeting_datetime_ist,q.approved AS master_approval,
 q.client_invited,q.invite_accepted,q.verdict AS source_verdict,q.event AS source_event,
 q.is_show,q.is_no_show,q.is_cancelled,q.is_rescheduled,
 q.material,q.volume,q.commodity_offered AS commodity,q.specific_part,q.urgency,
 q.sdr_rating,q.tl_rating,q.updated_at AS source_record_updated,
 a.approval_status AS workflow_approval,a.pm_prospect_showed,a.pm_client_showed,
 a.pm_rating,a.pm_update_date_utc AS pm_update_date,
 a.stage1_sdr_booking AS sdr_booking,a.stage1_atl_approval AS atl_approval,
 a.stage1_tl_review AS tl_review,a.stage1_sdr_scheduling AS sdr_scheduling,a.stage1_reporting AS reporting,
 a.sdr_followup_count AS followup_count,a.reschedule_count,
 a.next_sdr_followup_due_at_utc AS next_followup_due,a.next_sdr_followup_status AS next_followup_status,
 a.next_scheduled_action_due_at_utc AS next_action_due,a.updated_at_utc AS activity_updated,
 CASE WHEN a.response_id IS NULL THEN 0 ELSE 1 END AS activity_present,
 CASE WHEN e.sdr_evidence='CURRENT_EMAIL_CANDIDATE_ONLY' AND (
  (length(trim(COALESCE(q.workflow_atl_member_id,'')))>0 AND (ratl.user_id IS NULL OR ratl.user_id IS NOT s.atl_id))
  OR (length(trim(COALESCE(q.workflow_tl_member_id,'')))>0 AND (rtl.user_id IS NULL OR rtl.user_id IS NOT s.tl_id))) THEN NULL ELSE matched.display_name END AS sdr_name,
 CASE WHEN e.sdr_evidence='CURRENT_EMAIL_CANDIDATE_ONLY' AND (
  (length(trim(COALESCE(q.workflow_atl_member_id,'')))>0 AND (ratl.user_id IS NULL OR ratl.user_id IS NOT s.atl_id))
  OR (length(trim(COALESCE(q.workflow_tl_member_id,'')))>0 AND (rtl.user_id IS NULL OR rtl.user_id IS NOT s.tl_id))) THEN NULL ELSE s.atl_name END AS current_atl_name,
 CASE WHEN e.sdr_evidence='CURRENT_EMAIL_CANDIDATE_ONLY' AND (
  (length(trim(COALESCE(q.workflow_atl_member_id,'')))>0 AND (ratl.user_id IS NULL OR ratl.user_id IS NOT s.atl_id))
  OR (length(trim(COALESCE(q.workflow_tl_member_id,'')))>0 AND (rtl.user_id IS NULL OR rtl.user_id IS NOT s.tl_id))) THEN NULL ELSE s.tl_name END AS current_tl_name,
 ratl.display_name AS recorded_atl_name,rtl.display_name AS recorded_tl_name,
 CASE WHEN matched.user_id IS NULL OR (e.sdr_evidence='CURRENT_EMAIL_CANDIDATE_ONLY' AND (
  (length(trim(COALESCE(q.workflow_atl_member_id,'')))>0 AND (ratl.user_id IS NULL OR ratl.user_id IS NOT s.atl_id))
  OR (length(trim(COALESCE(q.workflow_tl_member_id,'')))>0 AND (rtl.user_id IS NULL OR rtl.user_id IS NOT s.tl_id)))) THEN 'UNRESOLVED_OR_CONFLICTING'
 ELSE e.sdr_evidence END AS attribution_basis
FROM actor t
CROSS JOIN qbo_records q
LEFT JOIN qbo_activity a ON a.response_id=q.id
LEFT JOIN evidence e ON e.response_id=q.id
LEFT JOIN unique_active_email em ON em.email=lower(trim(q.email))
LEFT JOIN unique_members ratl ON ratl.slack_member_id=q.workflow_atl_member_id
LEFT JOIN unique_members rtl ON rtl.slack_member_id=q.workflow_tl_member_id
LEFT JOIN unique_members matched ON matched.user_id=CASE
 WHEN e.sdr_evidence='INTAKE_RECORDED_SDR' AND e.hist_id IS NOT NULL
  AND (e.candidate_id IS NULL OR e.candidate_id=e.hist_id) THEN e.hist_id
 WHEN e.sdr_evidence='CURRENT_EMAIL_CANDIDATE_ONLY' AND e.hist_id IS NULL
  AND e.candidate_id=em.user_id
  AND EXISTS(SELECT 1 FROM active_people cp WHERE cp.user_id=e.candidate_id AND cp.primary_role_code='SDR') THEN e.candidate_id
 END
 AND (length(trim(COALESCE(q.workflow_sdr_member_id,'')))=0 OR matched.slack_member_id=q.workflow_sdr_member_id)
LEFT JOIN scope s ON s.sdr_id=matched.user_id
WHERE q.qbo IN ('Meeting','NDA','RFQ')
 AND (? IS NULL OR q.id>?)
 AND NOT EXISTS(SELECT 1 FROM qbo_admin_archives ar WHERE ar.record_id=q.id AND ar.restored_at IS NULL)
ORDER BY q.id LIMIT ?
`
export const QBO_EXPORT_ATL_FIRST_PAGE_QUERY=QBO_EXPORT_ATL_QUERY.replace(' AND (? IS NULL OR q.id>?)\n','')

/** Organization-wide evidence used only to add records whose SDR was in the actor's
 * team on the record's own date (dated history; see qbo-export.ts). The caller has
 * already verified the TL/Admin actor, so this variant takes no actor parameter. */
const historyParts=[
 ["SELECT * FROM active_people WHERE user_id=? AND primary_role_code='ATL'","SELECT 0 AS user_id"],
 [" ELSE e.sdr_evidence END AS attribution_basis\nFROM actor t"," ELSE e.sdr_evidence END AS attribution_basis,\n matched.user_id AS matched_sdr_id\nFROM actor t"],
 // Email-only QBOs of a former SDR (the evidence view matches active SDR emails only).
 ["), evidence AS (","), former_sdr_email AS (\n SELECT lower(trim(u.employee_email)) AS email, MIN(u.user_id) AS user_id\n FROM user_registry u WHERE length(trim(coalesce(u.employee_email,'')))>0 AND coalesce(u.operational_active,0)<>1\n AND EXISTS(SELECT 1 FROM user_role_assignments r WHERE r.user_id=u.user_id AND r.role_code='SDR')\n AND NOT EXISTS(SELECT 1 FROM user_registry x WHERE x.operational_active=1 AND lower(trim(x.employee_email))=lower(trim(u.employee_email)))\n GROUP BY lower(trim(u.employee_email)) HAVING COUNT(*)=1\n), evidence AS ("],
 ["LEFT JOIN unique_active_email em ON em.email=lower(trim(q.email))","LEFT JOIN unique_active_email em ON em.email=lower(trim(q.email))\nLEFT JOIN former_sdr_email fe ON fe.email=lower(trim(q.email))"],
 ["  AND EXISTS(SELECT 1 FROM active_people cp WHERE cp.user_id=e.candidate_id AND cp.primary_role_code='SDR') THEN e.candidate_id\n END","  AND EXISTS(SELECT 1 FROM active_people cp WHERE cp.user_id=e.candidate_id AND cp.primary_role_code='SDR') THEN e.candidate_id\n WHEN e.sdr_evidence='UNRESOLVED_CURRENT_EMAIL' AND e.hist_id IS NULL AND e.candidate_id IS NULL THEN fe.user_id\n END"]
] as const
export const QBO_EXPORT_HISTORY_QUERY=historyParts.reduce((sql,[from,to])=>{if(!sql.includes(from))throw Error('Export query changed: '+from.slice(0,40));return sql.replace(from,to)},QBO_EXPORT_ATL_QUERY)
export const QBO_EXPORT_HISTORY_FIRST_PAGE_QUERY=QBO_EXPORT_HISTORY_QUERY.replace(' AND (? IS NULL OR q.id>?)\n','')
