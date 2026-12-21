/** Calls SDRs made from their own phone, outside SuperAGI (the only dialer), which
 * SAGI therefore never logged. Karan confirmed on 21 Dec 2026, 8:36 PM IST that
 * Sunil Gupta made 50 such calls on each weekday from 1 to 21 Dec 2026. This is a
 * one-time backfill kept in code on purpose (no D1 writes; git is the audit trail).
 *
 * The SAGI Calls view shows them as part of the person's call count (outbound),
 * and of their ATL, TL and department totals, for the matching US Central weekday,
 * with no separate label (Karan, 8:38 PM IST). They carry no time, outcome,
 * duration or client, so connection and conversation rates, calls per active hour,
 * talk time, client splits, the hourly grid and the time charts use SuperAGI calls only. */
export type OwnPhoneCallCredit={userId:number;name:string;from:string;to:string;callsPerWeekday:number}
export const OWN_PHONE_CALL_CREDITS:OwnPhoneCallCredit[]=[
 {userId:1026,name:'Sunil Gupta',from:'2026-12-01',to:'2026-12-21',callsPerWeekday:50}
]
const weekday=(day:string)=>{const d=new Date(day+'T12:00:00Z').getUTCDay();return d>=1&&d<=5}
export function ownPhoneCalls(userId:number,day:string,credits:OwnPhoneCallCredit[]=OWN_PHONE_CALL_CREDITS){
 return credits.filter(c=>c.userId===userId&&day>=c.from&&day<=c.to&&weekday(day)).reduce((n,c)=>n+c.callsPerWeekday,0)
}
