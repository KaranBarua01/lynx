/** Today Story inherits the canonical OG palette; no new preference storage. */
import {appearancePalette,blend,contrast,normalizeAppearance,type Appearance} from '../lynx-og/theme.ts'
import {workspaceVariables} from '../lynx-og/workspace-palette.ts'

export function storyAppearanceMessage(input:Appearance){
 const prefs=normalizeAppearance(input),p=appearancePalette(prefs),w=workspaceVariables(p)
 const ink=(background:string)=>[p.text,p.bg,'#000000','#ffffff'].find(c=>contrast(c,background)>=4.5)!
 const heat=(fraction:number)=>{
  const bg=blend(p.paper,p.accentRead,fraction)
  return {bg,ink:ink(bg)}
 }
 const h1=heat(.22),h2=heat(.43),h3=heat(.70),h4=heat(1)
 return {type:'lynx-story-appearance',dark:p.isDark,motion:prefs.motion,grain:prefs.grain/100,glow:prefs.glow,glowOpacity:prefs.glowOpacity/100,glowSize:prefs.glowSize,
  colors:{bg:p.bg,paper:p.paper,paper2:p.paper2,text:p.text,muted:p.muted,faint:p.faint,line:p.line,soft:p.soft,
   accent:p.accentRead,primary:p.accent,onAccent:p.onAccent,accent2:w['--og-chart-secondary'],gold:w['--og-warning-text'],negative:w['--og-danger-text'],success:w['--og-success-text'],
   heat1:h1.bg,heat1Ink:h1.ink,heat2:h2.bg,heat2Ink:h2.ink,heat3:h3.bg,heat3Ink:h3.ink,heat4:h4.bg,heat4Ink:h4.ink}}
}
