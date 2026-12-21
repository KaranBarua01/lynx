/** The one meeting outcome rule (Karan, 22 Dec 2026), as SQL over `qbo_records q`
 * LEFT JOIN `qbo_activity a`. SDR, ATL and TL credit: Show means the prospect attended.
 * Prospect present with the client absent stays a Show and is flagged as a client
 * no-show that needs a rebooking. Rebooking opens a new attempt under the same Response
 * ID and the SDR's Show still counts once: an earlier attempt whose final PM entry had
 * the prospect present keeps it. Mirrors CHUCK `meetingOutcomeRule.js`. */

/** PM attendance recorded for the meeting's current attempt. */
export const currentOutcomeSql="(a.pm_prospect_showed IN (0,1) AND a.pm_client_showed IN (0,1) AND (q.refresh_run_id='CHUCK_SLACK' OR a.pm_attempt_key='qfr|'||trim(coalesce(q.actual_date,''))||'|'||trim(coalesce(q.meeting_time,''))||'|'||trim(coalesce(q.time_zone,''))))"

const history="CASE WHEN json_valid(a.pm_outcome_history) THEN a.pm_outcome_history ELSE '[]' END"
const field=(entry:string,name:string)=>"json_extract("+entry+",'$."+name+"')"
// Final PM entry of each earlier attempt: the latest history entry per attempt key,
// excluding the attempt the current PM fields belong to; a stale (earlier) QFR attempt
// still held in the PM fields counts as earlier too.
const earlierAttempt=(entryCondition:(entry:string)=>string,pmCondition:string)=>
 "(EXISTS(SELECT 1 FROM json_each("+history+") h WHERE "+entryCondition('h.value')+
 " AND "+field('h.value','attempt_key')+" IS NOT a.pm_attempt_key"+
 " AND NOT EXISTS(SELECT 1 FROM json_each("+history+") h2 WHERE "+field('h2.value','attempt_key')+" IS "+field('h.value','attempt_key')+
 " AND "+field('h2.value','date')+">"+field('h.value','date')+"))"+
 " OR (a.pm_prospect_showed IN (0,1) AND a.pm_client_showed IN (0,1) AND NOT "+currentOutcomeSql+" AND "+pmCondition+"))"

export const earlierProspectShowSql=earlierAttempt(e=>field(e,'prospect_showed')+"=1","a.pm_prospect_showed=1")
const earlierClientNoShowSql=earlierAttempt(e=>field(e,'prospect_showed')+"=1 AND "+field(e,'client_showed')+"=0","a.pm_prospect_showed=1 AND a.pm_client_showed=0")
const cancelledSql="(coalesce(q.is_cancelled,0)=1 OR lower(trim(coalesce(q.verdict,''))) IN ('cancelled','canceled') OR lower(trim(coalesce(q.canonical_status,''))) IN ('cancelled','canceled'))"
const declinedSql="(lower(trim(coalesce(q.verdict,'')))='declined' OR lower(trim(coalesce(q.canonical_status,'')))='declined')"
const sourceVerdict="lower(trim(coalesce(nullif(q.verdict,''),q.canonical_status,'')))"

/** 1 when the current attempt is a client no-show still waiting for a rebooking. */
export const rebookingNeededSql="CASE WHEN NOT "+cancelledSql+" AND NOT "+declinedSql+" AND "+currentOutcomeSql+" AND a.pm_prospect_showed=1 AND a.pm_client_showed=0 THEN 1 ELSE 0 END"
/** 1 when any attempt of the meeting ended as a client no-show (counted once per Response ID). */
export const clientNoShowSql="CASE WHEN ("+currentOutcomeSql+" AND a.pm_prospect_showed=1 AND a.pm_client_showed=0) OR "+earlierClientNoShowSql+" THEN 1 ELSE 0 END"

const outcomeSql=(earlierShow:string)=>"CASE WHEN "+cancelledSql+" THEN 'Cancelled' WHEN "+declinedSql+" THEN 'Declined'"+
 " WHEN "+currentOutcomeSql+" THEN CASE WHEN a.pm_prospect_showed=1"+earlierShow+" THEN 'Show' ELSE 'No Show' END"+
 " WHEN "+sourceVerdict+" IN ('show','showed','attended','completed') THEN 'Show'"+
 (earlierShow?" WHEN "+earlierProspectShowSql+" THEN 'Show'":"")+
 " WHEN "+sourceVerdict+" IN ('no show','no-show','noshow') THEN 'No Show'"+
 " WHEN coalesce(q.is_rescheduled,0)=1 OR lower(coalesce(q.canonical_status,'')) LIKE '%reschedul%' OR lower(coalesce(q.verdict,'')) LIKE '%reschedul%' THEN 'Rescheduled'"+
 " ELSE 'Pending / other' END"
/** The meeting's current attempt: registers, agendas and client/AM lists. A rebooked
 * client no-show reads as Rescheduled until its new attempt is recorded. */
export const attemptOutcomeSql=outcomeSql("")
/** SDR, ATL and TL credit: one Show per Response ID once the prospect attended any attempt. */
export const meetingOutcomeSql=outcomeSql(" OR "+earlierProspectShowSql)
