import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {getAdminControlAudit,SUPER_ADMIN_ONLY_AUDIT_SOURCES} from './admin-control-read.ts'

function d1(){
 const sql=new DatabaseSync(':memory:')
 sql.exec(`CREATE TABLE admin_event_log_v1(event_id TEXT PRIMARY KEY,request_id TEXT,event_sequence INTEGER,actor_user_id INTEGER,actor_member_id TEXT,
  entity_type TEXT,entity_key TEXT,action TEXT,source_system TEXT,before_json TEXT,after_json TEXT,context_json TEXT DEFAULT '{}',reason TEXT,recorded_at_utc TEXT,schema_version INTEGER DEFAULT 1);
 CREATE TABLE mapping_audit_log(change_id TEXT,entity_type TEXT,entity_key TEXT,action TEXT,field_name TEXT,old_value TEXT,new_value TEXT,changed_by_member_id TEXT,changed_at TEXT);
 CREATE TABLE user_registry(user_id INTEGER,slack_member_id TEXT);
 CREATE VIEW v_admin_history_unified_v1 AS
  SELECT event_id,request_id,event_sequence,actor_user_id,actor_member_id,entity_type,entity_key,action,source_system,before_json,after_json,context_json,reason,recorded_at_utc,schema_version FROM admin_event_log_v1
  UNION ALL SELECT m.change_id,m.change_id,0,(SELECT u.user_id FROM user_registry u WHERE u.slack_member_id=m.changed_by_member_id),m.changed_by_member_id,
   m.entity_type,m.entity_key,m.action,'LEGACY_MAPPING',json_object('field',m.field_name,'raw_value',m.old_value),json_object('field',m.field_name,'raw_value',m.new_value),
   '{}','Imported legacy mapping history (read-only)',m.changed_at,1 FROM mapping_audit_log m;
 INSERT INTO admin_event_log_v1 VALUES
  ('p1','r1',0,1005,'U0AVDCE4CNB','person','U0X','person.update','LYNX_ADMIN_CONTROL',NULL,'{"role":"SDR"}','{}','Validated change','2026-12-22T10:00:00Z',1),
  ('a0','chuck-anon:1',0,1005,'U0AVDCE4CNB','permission','slack:U0BH0RF89T8','chuck.anonymous_message.send','CHUCK_ANONYMOUS',NULL,'{"status":"ATTEMPT"}','{"message_text":"secret"}','Super Admin anonymous CHUCK message via /chuck-anonymous','2026-12-22T12:54:31Z',1),
  ('a1','chuck-anon:1',1,1005,'U0AVDCE4CNB','permission','slack:U0BH0RF89T8','chuck.anonymous_message.delivered','CHUCK_ANONYMOUS',NULL,'{"status":"DELIVERED"}','{}','Super Admin anonymous CHUCK message via /chuck-anonymous','2026-12-22T12:54:32Z',1);
 INSERT INTO mapping_audit_log VALUES('m1','account','Client A','assign','atl_name','Old','New','U0AVDCE4CNB','2026-11-11T11:00:00Z');`)
 const wrap=(q,a=[])=>({bind:(...b)=>wrap(q,b),async first(){return sql.prepare(q).get(...a)??null},
  async all(){return {success:true,results:sql.prepare(q).all(...a)}}})
 return {prepare:q=>wrap(q)}
}

test('Change History hides CHUCK_ANONYMOUS events and their count from everyone but Super Admins',async()=>{
 assert.deepEqual(SUPER_ADMIN_ONLY_AUDIT_SOURCES,['CHUCK_ANONYMOUS'])
 const db=d1()
 const viewer=await getAdminControlAudit(db)
 assert.deepEqual(viewer.events.map(e=>e.eventId),['p1','m1'])
 assert.equal(viewer.auditCount,1)
 assert.equal(JSON.stringify(viewer).includes('anonymous'),false)
 assert.equal(JSON.stringify(viewer).includes('U0BH0RF89T8'),false)
 assert.equal(viewer.historyTruncated,false)
 const owner=await getAdminControlAudit(db,{superAdmin:true})
 assert.deepEqual(owner.events.map(e=>e.eventId),['a1','a0','p1','m1'])
 assert.equal(owner.auditCount,3)
 assert.equal(JSON.stringify(owner).includes('secret'),false)
})

test('the gateway decides Super Admin on the server from the full-admin grant, never for management viewers',()=>{
 const g=readFileSync(new URL('./gateway.ts',import.meta.url),'utf8')
 const route=g.slice(g.indexOf("path==='/api/lynx-auth/admin/control/audit'"),g.indexOf(":await getAdminControlAudit(db,{superAdmin})")+60)
 assert.match(route,/const superAdmin=exposed\(found\.row,false,\s*await grantedFullAdmin\(db,found\.row\.public_id,[^)]*\),viewer\)\.superAdmin/)
 assert.match(route,/canonical:env\.CHUCK_CANONICAL_OPS_READS_ENABLED==='true',superAdmin/)
 assert.match(route,/getAdminControlAudit\(db,\{superAdmin\}\)/)
})
