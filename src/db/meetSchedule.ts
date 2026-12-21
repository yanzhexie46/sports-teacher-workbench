import type { Entry, Meet, MeetEvent, MeetUnit, ResultRecord } from './types';
import { entryMemberIds, eventKind } from './meetRules';
export interface EventSchedule { date?: string; start?: string; end?: string; venue?: string; unit?: MeetUnit; problem?: string }
export function eventSchedule(event: MeetEvent,meet?: Meet): EventSchedule {
  const unit = (meet?.units ?? []).find((row) => row.id === event.unitId);
  if (unit) {
    const candidate = {date:unit.date,start:event.startTime,end:event.endTime,venue:event.venue || unit.venue || meet?.venue,unit};
    if (!event.startTime && !event.endTime) return candidate;
    if (!hasExactTime(candidate) || event.startTime! < unit.startTime || event.endTime! > unit.endTime) return {...candidate,start:undefined,end:undefined,problem:'具体时间无效或超出单元，请调整'};
    return candidate;
  }
  if (event.unitId) return {date:event.eventDate,start:event.startTime,end:event.endTime,venue:event.venue || meet?.venue,problem:'原赛程单元不存在，暂显示项目原有安排，请重新分配'};
  return {date:event.eventDate,start:event.startTime,end:event.endTime,venue:event.venue || meet?.venue};
}

export function minutesBetween(start: string,end: string) {
  const value = (time: string) => Number(time.slice(0,2))*60+Number(time.slice(3));
  return value(end)-value(start);
}
function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isFinite(parsed.getTime()) && `${parsed.getFullYear()}-${String(parsed.getMonth()+1).padStart(2,'0')}-${String(parsed.getDate()).padStart(2,'0')}` === date;
}
export function validateUnits(units: MeetUnit[],meet: Meet) {
  if (!Array.isArray(units)) throw new Error('比赛单元须为列表');
  const ids = new Set<string>();
  for (const unit of units) {
    if (!unit || !unit.id || !unit.name?.trim() || ids.has(unit.id)) throw new Error('单元名称不能为空，编号不能重复');
    ids.add(unit.id);
    if (!validDate(unit.date) || !hasExactTime({date:unit.date,start:unit.startTime,end:unit.endTime})) throw new Error('单元日期或时间无效，结束须晚于开始');
    if (unit.date < meet.startDate || unit.date > meet.endDate) throw new Error('单元日期须在本届运动会起止日期内');
  }
}
export function validateEventSchedule(event: MeetEvent,meet: Meet) {
  for (const value of [event.minutesPerHeat,event.minutesPerAthlete]) if (value !== undefined && (!Number.isFinite(value) || value <= 0 || value > 1440)) throw new Error('预计用时须为大于0且不超过1440的分钟数');
  if (event.unitId && !(meet.units ?? []).some((unit) => unit.id === event.unitId)) throw new Error('所选比赛单元不存在');
  if (!event.unitId && event.eventDate && !validDate(event.eventDate)) throw new Error('比赛日期无效');
  if (event.startTime || event.endTime) {
    const schedule = eventSchedule(event,meet);
    if (!hasExactTime(schedule) || schedule.problem) throw new Error('请填写完整、有效且处于单元范围内的起止时间');
  }
}

export interface DurationEstimate { minutes: number; heats: number; athletes: number; detail: string }
/** Race rounds = heats × minutes/heat (8 lanes when not arranged).
 * Field = distinct athletes × minutes/athlete INCLUDING every attempt.
 * Unknown finalists reserve the existing UI default (top 2/heat + next fastest 2), capped at entry count. */
export function estimateDuration(event: MeetEvent,allEntries: Entry[],results: ResultRecord[] = []): DurationEstimate {
  const entries = allEntries.filter((entry) => entry.eventId === event.id);
  const athletes = new Set(entries.flatMap(entryMemberIds)).size;
  if (!entries.length) return {minutes:0,heats:0,athletes:0,detail:'尚无报名，预计0分钟'};
  const kind = eventKind(event);
  if (kind === 'team') {
    const per = event.minutesPerHeat ?? 5;
    return {minutes:entries.length*per,heats:entries.length,athletes,detail:`集体 ${entries.length} 队 × ${per} 分钟/队`};
  }
  if (event.category === '田赛') {
    const per = event.minutesPerAthlete ?? (event.eventType === 'field-height' || event.name.includes('跳高') ? 3 : event.attempts ?? 3);
    return {minutes:athletes*per,heats:1,athletes,detail:`田赛 ${athletes} 人 × ${per} 分钟/人（含全部试次）`};
  }
  const distance = Number(event.name.match(/(\d+(?:\.\d+)?)\s*(?:米|m)/i)?.[1] ?? 0);
  const per = event.minutesPerHeat ?? (kind === 'relay' ? 5 : distance > 400 ? Math.ceil(distance/200)+2 : 3);
  const heats = (rows: Entry[],field: 'heat'|'qualifyingHeat') => Math.max(Math.ceil(rows.length/8),new Set(rows.map((entry) => entry[field]).filter((value) => value !== undefined)).size);
  if (event.rounds === 'prelim-final') {
    const prelim = heats(entries,'qualifyingHeat');
    const qualified = new Set(results.filter((result) => result.eventId === event.id && result.qualified).map((result) => result.studentId));
    const finalists = entries.filter((entry) => qualified.has(entry.studentId));
    const final = qualified.size ? heats(finalists,'heat') : Math.ceil(Math.min(entries.length,prelim*2+2)/8);
    return {minutes:(prelim+final)*per,heats:prelim+final,athletes,detail:`预赛 ${prelim} 组 + 决赛 ${final} 组 × ${per} 分钟/组${qualified.size ? '' : '（晋级未定，按每组前2+最快2预留）'}`};
  }
  const count = heats(entries,'heat');
  return {minutes:count*per,heats:count,athletes,detail:`${count} 组 × ${per} 分钟/组${entries.every((entry) => entry.heat) ? '' : '（未编排按8道估算）'}`};
}
export function hasExactTime(schedule: EventSchedule) {
  return !!schedule.date && /^\d{4}-\d{2}-\d{2}$/.test(schedule.date) && !!schedule.start && !!schedule.end && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(schedule.start) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(schedule.end) && schedule.start < schedule.end;
}
export function schedulesOverlap(a: MeetEvent,b: MeetEvent,meet?: Meet) {
  const first = eventSchedule(a,meet), second = eventSchedule(b,meet);
  return hasExactTime(first) && hasExactTime(second) && first.date === second.date && first.start! < second.end! && second.start! < first.end!;
}
