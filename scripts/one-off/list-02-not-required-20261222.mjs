// One-off (Karan, 22 Dec 2026): no list approval for now. Each open LIST-02
// ("Review and approve prospect list") task on a non-archived campaign becomes
// COMPLETED with a NOT_REQUIRED workflow receipt, written together with its
// immutable EVENT in one D1 batch (a single transaction). Anything that is not
// an open LIST-02 is refused: the builder throws before any statement is made,
// and every statement re-checks the same conditions in SQL.
// No imports, so this exact file can run wherever D1 batch execution is available.

export const RUN_ID = 'list02-not-required-20261222';
export const DECISION = 'Not required: no list approval for now (Karan, 22 Dec 2026, 5:03 PM IST)';
export const EVENT_TITLE = 'TASK_NOT_REQUIRED';
export const ROLLBACK_EVENT_TITLE = 'TASK_NOT_REQUIRED_REVERSED';

const OPEN_LIST02 =
  "t.record_type='TASK' AND t.status<>'COMPLETED' AND json_extract(t.payload_json,'$.taskCode')='LIST-02' " +
  "AND t.record_id=t.campaign_id||':TASK:LIST-02' AND c.record_type='CAMPAIGN' AND c.status<>'ARCHIVED'";

/** Read-only candidate list (also used for the before and after counts). */
export const SELECT_OPEN_SQL =
  'SELECT t.record_id, t.campaign_id, t.client_id, t.status, t.record_version, t.payload_json, c.status AS campaign_status ' +
  'FROM campaign_records t JOIN campaign_records c ON c.record_id=t.campaign_id WHERE ' + OPEN_LIST02 + ' ORDER BY t.record_id';
export const COUNT_RETIRED_SQL =
  "SELECT COUNT(*) AS n FROM campaign_records WHERE record_type='TASK' AND status='COMPLETED' " +
  "AND json_extract(payload_json,'$.workflowReceipt.runId')=? AND json_extract(payload_json,'$.workflowReceipt.completionSource')='NOT_REQUIRED'";
export const COUNT_EVENTS_SQL =
  "SELECT COUNT(*) AS n FROM campaign_records WHERE record_type='EVENT' AND title=? AND json_extract(payload_json,'$.runId')=?";

function assertCandidate(row) {
  const payload = typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json || {};
  const ok = typeof row.record_id === 'string' && typeof row.campaign_id === 'string' &&
    row.record_id === row.campaign_id + ':TASK:LIST-02' && payload.taskCode === 'LIST-02' &&
    row.status !== 'COMPLETED' && row.campaign_status !== 'ARCHIVED' &&
    Number.isSafeInteger(Number(row.record_version)) && Number(row.record_version) >= 0;
  if (!ok) throw new Error('Refused: not an open LIST-02 on a non-archived campaign: ' + String(row.record_id));
}

/** Two statements per task: the EVENT, then the status change that requires it. */
export function buildRetirement({ rows, actorUserId, at, runId = RUN_ID }) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('Nothing to retire.');
  if (!Number.isSafeInteger(actorUserId) || actorUserId < 1) throw new Error('A real actor user_id is required.');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(String(at))) throw new Error('UTC timestamp required.');
  const seen = new Set();
  const batch = [];
  for (const row of rows) {
    assertCandidate(row);
    if (seen.has(row.record_id)) throw new Error('Refused: duplicate task ' + row.record_id);
    seen.add(row.record_id);
    const version = Number(row.record_version);
    const eventId = row.campaign_id + ':EVENT:LIST02_NOT_REQUIRED:' + runId;
    const receipt = {
      policyVersion: 1, fingerprint: 'NOT_REQUIRED', completedVersion: version + 1, actorUserId,
      confirmedAt: at, confirmation: DECISION, completionSource: 'NOT_REQUIRED', runId
    };
    const event = {
      action: EVENT_TITLE, taskId: row.record_id, previousStatus: row.status, nextStatus: 'COMPLETED',
      previousVersion: version, reason: DECISION, actorUserId, decidedBy: 'Karan',
      executedBy: 'Cursor agent via scripts/one-off/list-02-not-required-20261222.mjs', runId, receipt
    };
    batch.push({
      sql: 'INSERT INTO campaign_records (record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) ' +
        "SELECT ?, t.campaign_id, t.client_id, 'EVENT', '" + EVENT_TITLE + "', CAST(? AS INTEGER), 'RECORDED', ?, CAST(? AS INTEGER) " +
        'FROM campaign_records t JOIN campaign_records c ON c.record_id=t.campaign_id WHERE t.record_id=? AND t.record_version=CAST(? AS INTEGER) AND ' + OPEN_LIST02,
      params: [eventId, String(actorUserId), JSON.stringify(event), String(actorUserId), row.record_id, String(version)]
    });
    batch.push({
      sql: "UPDATE campaign_records SET status='COMPLETED', payload_json=json_set(payload_json,'$.workflowReceipt',json(?)), " +
        "record_version=record_version+1, updated_by_user_id=CAST(? AS INTEGER), updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') " +
        "WHERE record_id=? AND record_type='TASK' AND record_version=CAST(? AS INTEGER) AND status<>'COMPLETED' " +
        "AND json_extract(payload_json,'$.taskCode')='LIST-02' " +
        "AND EXISTS(SELECT 1 FROM campaign_records e WHERE e.record_id=? AND e.record_type='EVENT' AND e.title='" + EVENT_TITLE + "')",
      params: [JSON.stringify(receipt), String(actorUserId), row.record_id, String(version), eventId]
    });
  }
  return batch;
}

/** Reverses one run: restores each task's previous status, drops the receipt,
 * and records a reversal EVENT (the original events stay, they are immutable). */
export function buildRollback({ actorUserId, runId = RUN_ID }) {
  if (!Number.isSafeInteger(actorUserId) || actorUserId < 1) throw new Error('A real actor user_id is required.');
  const match = "t.record_type='TASK' AND t.status='COMPLETED' AND json_extract(t.payload_json,'$.workflowReceipt.runId')=? " +
    "AND json_extract(t.payload_json,'$.workflowReceipt.completionSource')='NOT_REQUIRED'";
  return [
    {
      sql: 'INSERT INTO campaign_records (record_id,campaign_id,client_id,record_type,title,owner_user_id,status,payload_json,created_by_user_id) ' +
        "SELECT t.campaign_id||':EVENT:LIST02_NOT_REQUIRED_REVERSED:'||?, t.campaign_id, t.client_id, 'EVENT', '" + ROLLBACK_EVENT_TITLE + "', CAST(? AS INTEGER), 'RECORDED', " +
        "json_object('action','" + ROLLBACK_EVENT_TITLE + "','taskId',t.record_id,'runId',?,'restoredStatus',json_extract(e.payload_json,'$.previousStatus'),'actorUserId',CAST(? AS INTEGER)), CAST(? AS INTEGER) " +
        "FROM campaign_records t JOIN campaign_records e ON e.record_id=t.campaign_id||':EVENT:LIST02_NOT_REQUIRED:'||? WHERE " + match,
      params: [runId, String(actorUserId), runId, String(actorUserId), String(actorUserId), runId, runId]
    },
    {
      sql: "UPDATE campaign_records AS t SET status=(SELECT json_extract(e.payload_json,'$.previousStatus') FROM campaign_records e WHERE e.record_id=t.campaign_id||':EVENT:LIST02_NOT_REQUIRED:'||?), " +
        "payload_json=json_remove(t.payload_json,'$.workflowReceipt'), record_version=t.record_version+1, updated_by_user_id=CAST(? AS INTEGER), " +
        "updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE " + match +
        " AND EXISTS(SELECT 1 FROM campaign_records r WHERE r.record_id=t.campaign_id||':EVENT:LIST02_NOT_REQUIRED_REVERSED:'||?)",
      params: [runId, String(actorUserId), runId, runId]
    }
  ];
}
