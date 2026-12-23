/** How a SAGI call's disposition becomes one of three outcomes. Source: Karan's
 * workbook InsideJob_SAGI_OS_Three_Outcome_Mapping.xlsx (23 Dec 2026), plus his
 * rules from the same day: a blank disposition under 45 s is No Answer (Not
 * Connected) and 45 s or more is Connected; a conversation is a Connected call
 * over 2 minutes; talk time counts Connected calls only. Spellings the workbook
 * does not list use the groups proposed to Karan on 23 Dec (no objection raised).
 * Anything else is Unclassified, never guessed. */
export type CallOutcome='connected'|'not_connected'|'wrong_number'|'unclassified'
export type PositiveKind='meeting'|'presentation'|'interested'|'callback'|'nda_rfq'
export type DispositionGroup={label:string;outcome:Exclude<CallOutcome,'unclassified'>;positive?:PositiveKind;aliases:string[]}
export const BLANK_CONNECTED_SECONDS=45
export const CONVERSATION_OVER_SECONDS=120
export const BLANK_DISPOSITIONS=['unmarked','unknown','']
export const BLANK_SHORT_LABEL='Unmarked, under 45 s'
export const BLANK_LONG_LABEL='Unmarked, 45 s or more'
export const DISPOSITION_GROUPS:DispositionGroup[]=[
 {label:'Connected',outcome:'connected',aliases:['connected','answered']},
 {label:'Interested',outcome:'connected',positive:'interested',aliases:['interested']},
 {label:'Not Interested',outcome:'connected',aliases:['not interested','not intrested','not interest','not int']},
 {label:'Call back / Follow up',outcome:'connected',positive:'callback',aliases:['call back','call back later','call again','follow up','follo up','next week']},
 {label:'Meeting',outcome:'connected',positive:'meeting',aliases:['meeting','schedule a meeting']},
 {label:'Presentation',outcome:'connected',positive:'presentation',aliases:['presentation','presentations']},
 {label:'NDA / RFQ / RFI / QBO',outcome:'connected',positive:'nda_rfq',aliases:['nda','rfq','rfi','qbo']},
 {label:'Not the right person',outcome:'connected',aliases:['not the right person','not the correct person','not the right peron','not right person','not the correct person to tallk','wrong person','noth the right person','not a right person']},
 {label:'No longer with the company',outcome:'connected',aliases:['no longer with the company','no longer with the compsny','retired']},
 {label:'Do not call',outcome:'connected',aliases:['do not call']},
 {label:'No Answer',outcome:'not_connected',aliases:['no answer','not_answered']},
 {label:'Voicemail',outcome:'not_connected',aliases:['voicemail','voice mail']},
 {label:'Busy',outcome:'not_connected',aliases:['busy']},
 {label:"Didn't ring",outcome:'not_connected',aliases:["didn't ring",'didnt ring']},
 {label:'Call drop / blocked',outcome:'not_connected',aliases:['google assistant - call drop',"spam protection can't call",'calling restriction']},
 {label:'DND',outcome:'not_connected',aliases:['dnd']},
 {label:'Wrong Number',outcome:'wrong_number',aliases:['wrong number','wrong nyumber']},
 {label:'Not in service / disconnected',outcome:'wrong_number',aliases:['not in service','number not in use','no longer in service','not in servioce','disconnected','no longer in services','invalid number','not in service/disconnected']},
]
const byAlias=new Map(DISPOSITION_GROUPS.flatMap(g=>g.aliases.map(a=>[a,g] as const)))
export const normalizeDisposition=(raw:string|null|undefined)=>String(raw??'').trim().replace(/\s+/g,' ').toLowerCase()
/** The group for a normalized disposition key as produced by `dispositionKeySql`. */
export function dispositionGroup(key:string):{label:string;outcome:CallOutcome;positive?:PositiveKind}{
 if(key==='#blank_short')return {label:BLANK_SHORT_LABEL,outcome:'not_connected'}
 if(key==='#blank_long')return {label:BLANK_LONG_LABEL,outcome:'connected'}
 return byAlias.get(key)??{label:key,outcome:'unclassified'}
}
export function callOutcome(raw:string|null|undefined,seconds:number|null|undefined):CallOutcome{
 const key=normalizeDisposition(raw)
 if(BLANK_DISPOSITIONS.includes(key))return (seconds??0)>=BLANK_CONNECTED_SECONDS?'connected':'not_connected'
 return byAlias.get(key)?.outcome??'unclassified'
}

const quote=(s:string)=>"'"+s.replace(/'/g,"''")+"'"
const list=(values:string[])=>'('+values.map(quote).join(',')+')'
const aliasesOf=(outcome:CallOutcome)=>DISPOSITION_GROUPS.filter(g=>g.outcome===outcome).flatMap(g=>g.aliases)
/** SQL disposition key: lower case, trimmed, double spaces collapsed. */
export const DISPOSITION_SQL="lower(trim(replace(replace(coalesce(disposition,''),'  ',' '),'  ',' ')))"
const BLANK_SQL=DISPOSITION_SQL+' IN '+list(BLANK_DISPOSITIONS)
export const CONNECTED_SQL='('+DISPOSITION_SQL+' IN '+list(aliasesOf('connected'))+' OR ('+BLANK_SQL+' AND coalesce(duration_seconds,0)>='+BLANK_CONNECTED_SECONDS+'))'
export const WRONG_NUMBER_SQL='('+DISPOSITION_SQL+' IN '+list(aliasesOf('wrong_number'))+')'
export const NOT_CONNECTED_SQL='('+DISPOSITION_SQL+' IN '+list(aliasesOf('not_connected'))+' OR ('+BLANK_SQL+' AND coalesce(duration_seconds,0)<'+BLANK_CONNECTED_SECONDS+'))'
export const BLANK_DISPOSITION_SQL='('+BLANK_SQL+')'
/** Key per call for the disposition breakdown; blanks split by the 45 s rule. */
export const DISPOSITION_KEY_SQL="CASE WHEN "+BLANK_SQL+" THEN CASE WHEN coalesce(duration_seconds,0)>="+BLANK_CONNECTED_SECONDS+" THEN '#blank_long' ELSE '#blank_short' END ELSE "+DISPOSITION_SQL+" END"
