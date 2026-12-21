import type { Meet, MeetEvent } from './types';
export interface EventSchedule { date?: string; start?: string; end?: string; venue?: string }
export function eventSchedule(event: MeetEvent,meet?: Meet): EventSchedule {
  return {date:event.eventDate,start:event.startTime,end:event.endTime,venue:event.venue || meet?.venue};
}
export function hasExactTime(schedule: EventSchedule) {
  return !!schedule.date && /^\d{4}-\d{2}-\d{2}$/.test(schedule.date) && !!schedule.start && !!schedule.end && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(schedule.start) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(schedule.end) && schedule.start < schedule.end;
}
export function schedulesOverlap(a: MeetEvent,b: MeetEvent,meet?: Meet) {
  const first = eventSchedule(a,meet), second = eventSchedule(b,meet);
  return hasExactTime(first) && hasExactTime(second) && first.date === second.date && first.start! < second.end! && second.start! < first.end!;
}
