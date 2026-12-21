/** OTP-bound SDR TL identity and append-only audit history. */
export type SdrtlActor={userId:number;memberId:string;isOwner:boolean}
type Row=Record<string,unknown>
const fail=(error:string,status=400)=>({status,body:{ok:false,error}})
const ok=(body:Record<string,unknown>)=>({status:200,body:{ok:true,...body}})

export async function authorizeSdrtl(db:D1Database,publicId:string,memberId:string,ownerGrant:boolean):
 Promise<SdrtlActor|null>{
 try{
  const identity=await db.prepare(
   'SELECT u.user_id,u.primary_role_code,u.operational_team,u.operational_active '+
   'FROM lynx_otp_identities i JOIN user_registry u ON u.slack_member_id=i.slack_member_id '+
   'JOIN org_people p ON p.member_id=i.slack_member_id '+
   'WHERE i.public_id=? AND i.slack_member_id=? AND i.active=1 '+
   'AND i.verified_at_utc IS NOT NULL AND length(trim(i.verified_by))>0 '+
   'AND p.active=1 AND u.operational_active=1 LIMIT 1'
  ).bind(publicId,memberId).first<{
   user_id:number;primary_role_code:string;operational_team:string;operational_active:number
  }>()
  if(!identity||identity.operational_active!==1)return null
  if(ownerGrant)return {userId:identity.user_id,memberId,isOwner:true}
  // Any verified active SDR TL leads their own department. CHUCK limits every
  // write to that TL's ATLs, their SDRs and their clients; ATLs and admins get nothing here.
  return identity.operational_team==='SDR'&&identity.primary_role_code==='TL'
    ?{userId:identity.user_id,memberId,isOwner:false}:null
 }catch{return null}
}


export async function readSdrtlHistory(db:D1Database){
 try{
  const [admin,qbo]=await Promise.all([
   db.prepare(
    "SELECT event_id,actor_user_id,entity_type,entity_key,action,reason,"+
    "before_json,after_json,recorded_at_utc FROM admin_event_log_v1 "+
    "WHERE source_system='LYNX_SDRTL' ORDER BY recorded_at_utc DESC LIMIT 60"
   ).all<Row>(),
   db.prepare(
    "SELECT q.event_id,u.user_id AS actor_user_id,'qbo' AS entity_type,"+
    "q.record_id AS entity_key,'qbo.'||q.action AS action,q.reason,"+
    "q.before_json,q.after_json,q.recorded_at AS recorded_at_utc "+
    "FROM qbo_admin_action_audit q LEFT JOIN user_registry u "+
    "ON u.slack_member_id=q.actor_member_id "+
    "ORDER BY q.recorded_at DESC LIMIT 60"
   ).all<Row>()
  ])
  const events=[...(admin.results||[]),...(qbo.results||[])]
   .sort((a,b)=>String(b.recorded_at_utc||'').localeCompare(String(a.recorded_at_utc||'')))
   .slice(0,60)
  return ok({events})
 }catch{return fail('SDR management audit unavailable',503)}
}
