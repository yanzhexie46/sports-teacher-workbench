import { db } from './db';
import { addEvent, updateEvent } from './meets';
import { eventKind } from './meetRules';
import type { Grade, MeetEvent } from './types';

export interface CopyTarget { group: string; grade?: Grade }
export interface CopyOptions { filter: 'all'|'track'|'field'|'relay'|'team'; policy: 'skip'|'overwrite'; limits: boolean; scoring: boolean; venue: boolean; times: boolean }
export function copyType(event: MeetEvent) {
  const kind = eventKind(event);
  return kind !== 'individual' ? kind : event.eventType ?? (event.category === '田赛' ? event.name.includes('跳高') ? 'field-height' : 'field-distance' : 'track');
}
export function matchesCopyFilter(event: MeetEvent,filter: CopyOptions['filter']) {
  return filter === 'all' || (filter === 'track' && event.category === '径赛') || (filter === 'field' && event.category === '田赛') || (filter === 'relay' && eventKind(event) === 'relay') || (filter === 'team' && eventKind(event) === 'team');
}
function key(event: MeetEvent) { return JSON.stringify([event.group,event.name.trim(),copyType(event)]); }

export async function copyEvents(meetId: number,sourceGroup: string,targets: CopyTarget[],options: CopyOptions) {
  if (!targets.length || targets.some((target) => !target.group.trim() || target.group === sourceGroup || (target.grade !== undefined && ![7,8,9].includes(target.grade)))) throw new Error('请选择有效的其他目标组别');
  if (!['all','track','field','relay','team'].includes(options.filter) || !['skip','overwrite'].includes(options.policy)) throw new Error('复制筛选或冲突策略无效');
  const unique = [...new Map(targets.map((target) => [target.group.trim(),{...target,group:target.group.trim()}])).values()];
  return db.transaction('rw',db.meets,db.meetEvents,db.results,db.records,async () => {
    if (!(await db.meets.get(meetId))) throw new Error('运动会不存在');
    const all = await db.meetEvents.where('meetId').equals(meetId).toArray();
    const sources = all.filter((event) => event.group === sourceGroup && matchesCopyFilter(event,options.filter));
    if (!sources.length) throw new Error('源组别没有符合筛选的项目');
    const result = {added:0,skipped:0,overwritten:0};
    for (const target of unique) for (const source of sources) {
      const patch: Omit<MeetEvent,'id'|'meetId'> = {name:source.name,category:source.category,eventType:source.eventType,rounds:source.rounds,attempts:source.attempts,minutesPerHeat:source.minutesPerHeat,minutesPerAthlete:source.minutesPerAthlete,direction:source.direction,group:target.group,grade:target.grade};
      if (options.limits) Object.assign(patch,{limitPerClass:source.limitPerClass,limitPerPerson:source.limitPerPerson});
      if (options.scoring) Object.assign(patch,{pointsTable:source.pointsTable,placesAwarded:source.placesAwarded,teamMultiplier:source.teamMultiplier});
      if (options.venue) patch.venue = source.venue;
      if (options.times) Object.assign(patch,{unitId:source.unitId,eventDate:source.eventDate,startTime:source.startTime,endTime:source.endTime});
      const identity = key({...source,group:target.group});
      const existing = all.filter((event) => key(event) === identity);
      if (existing.length && options.policy === 'skip') { result.skipped++;continue; }
      if (existing.length > 1) throw new Error(`目标组别「${target.group}」存在同名同类型重复项目，请先整理后再覆盖`);
      if (existing.length) { await updateEvent(existing[0].id!,patch);Object.assign(existing[0],patch);result.overwritten++; }
      else { const id = await addEvent({...patch,meetId});all.push({...patch,meetId,id});result.added++; }
    }
    return result;
  });
}
