/** Every Control Centre threshold in one place (Karan can change these). Each has the
 * definition shown on hover. Read by the SDR TL tabs and the Today briefing. */
export const CONTROL_THRESHOLDS={
 // Account priority, checked in this order against the client's monthly target.
 account:{criticalMaxQbos:1,highBelowShare:0.5},
 // SDR risk types; an SDR can match several.
 sdrRisk:{minCallsForRates:2000,lowYieldPer1000:1,lowConnectShare:0.30,noRecentCallsWorkingDays:3,lowTlRating:3.0,minRatedMeetings:3},
 // Coaching hints (first match), TL and ATL only.
 coaching:{minCalls:2000,lowConnect:0.30,minConnections:300,lowEngagement:0.12,discoveryPer1000:1,conversionPer1000:2,minResolvedMeetings:5,lowShowRate:0.60,peerBenchmarkPer1000:2.5},
 // Summary cards.
 cards:{notDialingByIst:'19:30',noQboDays:14,emailGoalShare:0.5},
 // Assignment helper and plan vs actual.
 plan:{belowShare:0.8,aboveShare:1.2}
} as const

export const DEFINITIONS={
 Achieved:'Qualifying QBOs this month are at or above the client’s monthly target.',
 Critical:'Not at target and at most '+CONTROL_THRESHOLDS.account.criticalMaxQbos+' qualifying QBO this month.',
 High:'Not at target and below '+Math.round(CONTROL_THRESHOLDS.account.highBelowShare*100)+'% of the monthly target.',
 Watch:'Projected month-end below target. Projection = QBOs ÷ elapsed Mon–Fri days × Mon–Fri days in the month.',
 'On track':'Projected month-end at or above target.',
 'No target':'No monthly QBO target is recorded for this client.',
 noQbos:'Called this month but no qualifying QBO yet.',
 lowYield:'At least '+CONTROL_THRESHOLDS.sdrRisk.minCallsForRates.toLocaleString('en-US')+' calls and under '+CONTROL_THRESHOLDS.sdrRisk.lowYieldPer1000+' qualifying QBO per 1,000 calls.',
 lowConnect:'At least '+CONTROL_THRESHOLDS.sdrRisk.minCallsForRates.toLocaleString('en-US')+' calls and under '+Math.round(CONTROL_THRESHOLDS.sdrRisk.lowConnectShare*100)+'% connected.',
 noRecentCalls:'No SAGI call in the last '+CONTROL_THRESHOLDS.sdrRisk.noRecentCallsWorkingDays+' working days (Mon–Fri).',
 lowRating:'Average TL rating below '+CONTROL_THRESHOLDS.sdrRisk.lowTlRating+' on at least '+CONTROL_THRESHOLDS.sdrRisk.minRatedMeetings+' rated meetings this period.',
 notDialing:'Current SDRs with no SAGI call today by '+CONTROL_THRESHOLDS.cards.notDialingByIst+' IST (US Central morning), on a working day.',
 noQboRecently:'Active clients in scope with no qualifying QBO in the last '+CONTROL_THRESHOLDS.cards.noQboDays+' days.',
 underPlan:'Current SDRs whose calls today are below their planned calls for today (allocation as of today).',
 showRate:'Approved meetings scheduled in the period (CT date): shows ÷ (shows + no-shows), as in the Meeting register.',
 attendance:'Approved meetings scheduled in the period: shows ÷ all scheduled.',
 cost:'Cost as recorded by SuperAGI on each call, in SuperAGI credits (their billing unit). Outbound calls only.'
} as const
export type AccountPriority='Achieved'|'Critical'|'High'|'Watch'|'On track'|'No target'
export const ACCOUNT_PRIORITIES:AccountPriority[]=['Critical','High','Watch','On track','Achieved','No target']
export type SdrRisk='noQbos'|'lowYield'|'lowConnect'|'noRecentCalls'|'lowRating'
export const SDR_RISK_LABELS:Record<SdrRisk,string>={noQbos:'No QBOs this month',lowYield:'High activity, low yield',lowConnect:'Low connect rate',noRecentCalls:'No recent calls',lowRating:'Low TL rating'}
