import type { Entry, Meet, MeetEvent } from './types';
import { entryMemberIds } from './meetRules';
import { schedulesOverlap } from './meetSchedule';

/** Each athlete contributes at most once per event, including all relay/collective members. */
export function buildParticipationMatrix(events: MeetEvent[],entries: Entry[],meet?: Meet) {
  const members = new Map(events.map((event) => [event.id!,new Set<number>()]));
  for (const entry of entries) for (const id of entryMemberIds(entry)) members.get(entry.eventId)?.add(id);
  const counts = events.map(() => events.map(() => 0));
  const pairs: Array<{first:MeetEvent;second:MeetEvent;studentIds:number[];conflict:boolean}> = [];
  for (let i=0;i<events.length;i++) {
    const first = members.get(events[i].id!)!;counts[i][i] = first.size;
    for (let j=i+1;j<events.length;j++) {
      const second = members.get(events[j].id!)!;
      const studentIds = [...first].filter((id) => second.has(id));
      counts[i][j] = counts[j][i] = studentIds.length;
      if (studentIds.length) pairs.push({first:events[i],second:events[j],studentIds,conflict:schedulesOverlap(events[i],events[j],meet)});
    }
  }
  return {members,counts,pairs};
}
