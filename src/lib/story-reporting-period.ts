/** Shared Chicago-calendar reporting contract for the Story frame, parent and API. */
export const STORY_PERIODS=['today','yesterday','thisweek','lastweek','week','month','lastmonth','last30','quarter','lastquarter','last3months','last6months','year','lastyear','last12months','alltime','custom'] as const
export const STORY_COMPARISONS=['previous','yearago','monthlyaverage','custom','none'] as const
export const STORY_CLIENT_SCOPES=['active','inactive','all'] as const
export const MAX_STORY_DAYS=3660
export type StoryPeriod=typeof STORY_PERIODS[number]
export type StoryComparison=typeof STORY_COMPARISONS[number]
export type StoryClientScope=typeof STORY_CLIENT_SCOPES[number]
export type StoryRange={from:string;to:string}
export type StorySelection=StoryRange&{period:StoryPeriod;comparison:StoryComparison;scope:StoryClientScope;priorFrom:string|null;priorTo:string|null;comparisonFactor:number}
const iso=(n:number)=>new Date(n).toISOString().slice(0,10)
export const validStoryDay=(s:unknown):s is string=>typeof s==='string'&&/^[12]\d{3}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&iso(Date.parse(s+'T00:00:00Z'))===s
export const storyDayOffset=(s:string,n:number)=>iso(Date.parse(s+'T00:00:00Z')+n*86400000)
export const storyDayCount=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/86400000)+1
/** Preserve day of month, clamping at month-end (including leap years). */
export function storyMonthOffset(s:string,offset:number){
 const y=Number(s.slice(0,4)),m=Number(s.slice(5,7))-1,d=Number(s.slice(8,10))
 return iso(Date.UTC(y,m+offset,Math.min(d,new Date(Date.UTC(y,m+offset+1,0)).getUTCDate())))
}
export function storyPeriodRange(period:StoryPeriod,today:string):StoryRange|null{
 if(!validStoryDay(today))return null
 const month=today.slice(0,7)+'-01',year=today.slice(0,4)+'-01-01',dow=new Date(today+'T00:00:00Z').getUTCDay(),week=storyDayOffset(today,-((dow+6)%7)),quarter=storyMonthOffset(year,Math.floor((Number(today.slice(5,7))-1)/3)*3)
 const previous=(start:string,n:number)=>({from:storyMonthOffset(start,-n),to:storyDayOffset(start,-1)})
 switch(period){
  case 'today':return {from:today,to:today}
  case 'yesterday':return {from:storyDayOffset(today,-1),to:storyDayOffset(today,-1)}
  case 'thisweek':return {from:week,to:today}
  case 'lastweek':return {from:storyDayOffset(week,-7),to:storyDayOffset(week,-1)}
  case 'week':return {from:storyDayOffset(today,-6),to:today}
  case 'month':return {from:month,to:today}
  case 'lastmonth':return previous(month,1)
  case 'last30':return {from:storyDayOffset(today,-29),to:today}
  case 'quarter':return {from:quarter,to:today}
  case 'lastquarter':return previous(quarter,3)
  case 'last3months':return {from:storyMonthOffset(today,-3),to:today}
  case 'last6months':return {from:storyMonthOffset(today,-6),to:today}
  case 'year':return {from:year,to:today}
  case 'lastyear':return previous(year,12)
  case 'last12months':return {from:storyMonthOffset(today,-12),to:today}
  case 'alltime':return {from:today,to:today} // server expands to earliest recorded date
  case 'custom':return null
 }
}
export function validStoryRange(from:unknown,to:unknown,today:string):from is string{
 return validStoryDay(from)&&validStoryDay(to)&&from<=to&&to<=today&&storyDayCount(from,to)<=MAX_STORY_DAYS
}
export function resolveStorySelection(today:string,input:{period?:unknown;comparison?:unknown;scope?:unknown;from?:unknown;to?:unknown;compareFrom?:unknown;compareTo?:unknown}):StorySelection|null{
 const {period,comparison,scope}=input
 if(!STORY_PERIODS.includes(period as StoryPeriod)||!STORY_COMPARISONS.includes(comparison as StoryComparison)||!STORY_CLIENT_SCOPES.includes(scope as StoryClientScope)||!validStoryDay(today))return null
 const p=period as StoryPeriod,c=comparison as StoryComparison,s=scope as StoryClientScope
 if(p==='alltime'&&c!=='none')return null
 const range=p==='custom'?{from:input.from,to:input.to}:storyPeriodRange(p,today)
 if(!range||!validStoryRange(range.from,range.to,today))return null
 const from=String(range.from),to=String(range.to)
 let priorFrom:string|null=null,priorTo:string|null=null,comparisonFactor=1
 if(c==='previous'){priorTo=storyDayOffset(from,-1);priorFrom=storyDayOffset(priorTo,1-storyDayCount(from,to))}
 else if(c==='yearago'){priorFrom=storyMonthOffset(from,-12);priorTo=storyMonthOffset(to,-12)}
 else if(c==='monthlyaverage'){const start=from.slice(0,7)+'-01';priorFrom=storyMonthOffset(start,-12);priorTo=storyDayOffset(start,-1);comparisonFactor=storyDayCount(from,to)/storyDayCount(priorFrom,priorTo)}
 else if(c==='custom'){if(!validStoryRange(input.compareFrom,input.compareTo,today))return null;priorFrom=String(input.compareFrom);priorTo=String(input.compareTo)}
 if(priorFrom!==null&&!validStoryRange(priorFrom,priorTo,today))return null
 return {period:p,comparison:c,scope:s,from,to,priorFrom,priorTo,comparisonFactor}
}
