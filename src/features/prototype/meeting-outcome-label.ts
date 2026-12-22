/** Display only (Karan, 22 Dec 2026): a Show whose current attempt had the client absent reads
 * 'Show (needs rescheduling)'. It still counts as a Show in every rate and count; the PM team
 * reschedules in Viktor and by email, so there is no LYNX rebook action. */
export const NEEDS_RESCHEDULING_LABEL='Show (needs rescheduling)'
const flagged=(v:unknown)=>v===1||v===true||v==='1'
export const meetingOutcomeLabel=(outcome:string|null|undefined,needsRescheduling:unknown)=>
 outcome==='Show'&&flagged(needsRescheduling)?NEEDS_RESCHEDULING_LABEL:(outcome??null)
