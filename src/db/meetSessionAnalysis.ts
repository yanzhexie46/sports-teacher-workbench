import type { Entry,Meet,MeetEvent } from './types';
import { buildParticipationMatrix } from './meetMatrix';
import { eventSchedule,hasExactTime,schedulesOverlap } from './meetSchedule';

export function scheduleIssues(meet: Meet,events: MeetEvent[],entries: Entry[]) {
  const issues: Array<{key:string;kind:'conflict'|'potential';message:string}> = [];
  for (const pair of buildParticipationMatrix(events,entries,meet).pairs) {
    const a = eventSchedule(pair.first,meet),b = eventSchedule(pair.second,meet);
    const label = `${pair.first.name} · ${pair.first.group} / ${pair.second.name} · ${pair.second.group}：${pair.studentIds.length} 名共同运动员`;
    if (pair.conflict) issues.push({key:`athletes-${pair.first.id}-${pair.second.id}`,kind:'conflict',message:`确定兼项冲突：${label}，具体时间重叠`});
    else if (a.unit && b.unit && a.unit.id === b.unit.id && (!hasExactTime(a) || !hasExactTime(b))) issues.push({key:`potential-${pair.first.id}-${pair.second.id}`,kind:'potential',message:`需避让：${label}，同单元但具体时间未定`});
  }
  for (let i=0;i<events.length;i++) for (let j=i+1;j<events.length;j++) {
    if (events[i].category !== '田赛' || events[j].category !== '田赛') continue;
    const a=eventSchedule(events[i],meet),b=eventSchedule(events[j],meet);
    if (!a.venue || a.venue.trim().toLowerCase() !== b.venue?.trim().toLowerCase()) continue;
    const label = `${events[i].name} · ${events[i].group} / ${events[j].name} · ${events[j].group}，${a.venue}`;
    if (schedulesOverlap(events[i],events[j],meet)) issues.push({key:`venue-${events[i].id}-${events[j].id}`,kind:'conflict',message:`确定田赛场地冲突：${label}，具体时间重叠`});
    else if (a.unit && b.unit && a.unit.id === b.unit.id && (!hasExactTime(a) || !hasExactTime(b))) issues.push({key:`venue-potential-${events[i].id}-${events[j].id}`,kind:'potential',message:`需核对场地：${label}，具体时间未定`});
  }
  return issues;
}
