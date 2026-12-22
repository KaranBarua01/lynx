// CHUCK marks an undecided Meeting as "Decision Pending" when a reviewer asks the
// SDR for more information: qbo_records.canonical_status changes while approved
// stays NULL and qbo_activity.approval_status stays PENDING. Requires aliases q and a.
export const DECISION_PENDING='Decision Pending'
export const decisionPendingSql="(q.qbo='Meeting' AND q.approved IS NULL AND coalesce(q.is_approved,0)=0 AND q.canonical_status='"+DECISION_PENDING+"' AND coalesce(a.approval_status,'PENDING')='PENDING')"
export const approvalLabelSql=(approved:string)=>"CASE WHEN "+approved+" THEN 'Approved' WHEN a.approval_status='REJECTED' THEN 'Rejected' WHEN "+decisionPendingSql+" THEN '"+DECISION_PENDING+"' ELSE 'Pending / unverified' END"
