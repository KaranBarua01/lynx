/** D1 queries behind features/prototype/dated-membership.ts. Single day: bind the
 * day's end twice. Period: bind [end of last day, end of first day]; the rows
 * carry their start/end so each record can be resolved by its own date. */
import {dayEndUtc} from '../../features/prototype/dated-membership.ts'

const roleWindow="(r.effective_from_utc IS NULL OR r.effective_from_utc<?) AND (r.effective_to_utc IS NULL OR r.effective_to_utc>=?)"
const lineWindow="(l.effective_from_utc IS NULL OR l.effective_from_utc<?) AND (l.effective_to_utc IS NULL OR l.effective_to_utc>=?)"

export const datedDirectorySql="SELECT DISTINCT u.user_id,u.display_name,r.role_code role,u.slack_member_id FROM user_role_assignments r JOIN user_registry u ON u.user_id=r.user_id "+
 "WHERE r.operational_team='SDR' AND r.role_code IN ('SDR','ATL','TL') AND "+roleWindow+" ORDER BY lower(u.display_name),u.user_id"
export const datedHierarchySql="SELECT DISTINCT l.user_id,l.manager_user_id,l.relation_scope FROM user_reporting_lines l "+
 "WHERE l.evidence_status<>'CONFLICT_REVIEW' AND "+lineWindow

export const datedRolesSql="SELECT u.user_id,u.display_name,r.role_code role,r.operational_team team,u.slack_member_id,r.effective_from_utc f,r.effective_to_utc t "+
 "FROM user_role_assignments r JOIN user_registry u ON u.user_id=r.user_id "+
 "WHERE r.role_code IN ('SDR','ATL','TL','COE','COE_ATL','COE_TL','PM','APM') AND "+roleWindow+" ORDER BY lower(u.display_name),u.user_id"
/** Includes lines under conflict review (flagged) so a view can fail closed on them. */
export const datedLinesSql="SELECT l.user_id,l.manager_user_id,l.relation_scope,l.effective_from_utc f,l.effective_to_utc t,coalesce(l.evidence_status,'') evidence_status FROM user_reporting_lines l "+
 "WHERE "+lineWindow+" ORDER BY l.user_id,l.manager_user_id"
export const periodBinds=(from:string,to:string)=>[dayEndUtc(to),dayEndUtc(from)] as const
