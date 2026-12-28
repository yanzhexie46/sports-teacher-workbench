import { validateEventSchedule } from './meetSchedule';
import { NINE_POINTS, scoreFor, validateScoring } from './meetScoring';
import { entryMemberIds, validateEntry, type EntryCandidate, type EntryValidation } from './meetRules';
import { loadEntryContext } from './meetEntryContext';
import { db } from './db';
import type { ClassRecord, Entry, Meet, MeetEvent, ResultRecord, SchoolRecord, Student } from './types';

export const POINTS_BY_RANK: Record<number,number> = Object.fromEntries(NINE_POINTS.map((value,index) => [index + 1,value]));

export function listMeets() {
  return db.meets.toArray();
}

export async function createMeet(input: Omit<Meet, 'id'>): Promise<number> {
  return db.meets.add(input);
}

export async function deleteMeet(meetId: number): Promise<void> {
  const events = await db.meetEvents.where('meetId').equals(meetId).toArray();
  for (const ev of events) {
    if (ev.id) await deleteEvent(ev.id);
  }
  await db.meets.delete(meetId);
}

export function listEvents(meetId: number) {
  return db.meetEvents.where('meetId').equals(meetId).toArray();
}

export async function addEvent(input: Omit<MeetEvent, 'id'>): Promise<number> {
  const meet = await db.meets.get(input.meetId);
  if (!meet) throw new Error('运动会不存在');
  if (input.unitId || input.minutesPerHeat !== undefined || input.minutesPerAthlete !== undefined || input.startTime || input.endTime) validateEventSchedule(input,meet);
  // 新建项目时从校记录榜带入已有记录（不覆盖手工填的值）
  const rec = await db.records
    .filter((r) => r.eventName === input.name && r.group === input.group)
    .first();
  const payload: Omit<MeetEvent, 'id'> = { ...input };
  if (rec && !payload.record) {
    payload.record = rec.mark;
    payload.recordHolder = payload.recordHolder || rec.holder;
    payload.recordYear = payload.recordYear || rec.year;
    payload.direction = payload.direction ?? rec.direction;
  }
  return db.meetEvents.add(payload);
}

/** 改项目设置（记录、达标、限额等）；改了记录/达标后，已有成绩需要重算积分 */
export async function updateEvent(eventId: number, patch: Partial<MeetEvent>): Promise<void> {
  await db.transaction('rw', db.meets, db.meetEvents, db.results, db.records, async () => {
    const current = await db.meetEvents.get(eventId);
    if (!current) throw new Error('项目不存在');
    validateScoring({...current,...patch});
    if (['unitId','eventDate','startTime','endTime','venue','minutesPerHeat','minutesPerAthlete'].some(key => key in patch)) {
      const meet = await db.meets.get(current.meetId);
      if (!meet) throw new Error('运动会不存在');
      validateEventSchedule({...current,...patch},meet);
    }
    await db.meetEvents.update(eventId, patch);
    if (['record','level2','direction','pointsTable','placesAwarded','teamMultiplier'].some((key) => key in patch)) await recalcEventPoints(eventId);
    if ('record' in patch) await syncRecordFromEvent({...current,...patch});
  });
}

/** 重新判定某项目所有成绩的双倍标记与积分 */
export async function recalcEventPoints(eventId: number): Promise<void> {
  const event = await db.meetEvents.get(eventId);
  if (!event) return;
  const rows = await db.results.where('eventId').equals(eventId).toArray();
  for (const r of rows) {
    const bonus = judgeBonus(event, r.result);
    const ranked = Number.isSafeInteger(r.rank) && r.rank! > 0;
    const score = scoreFor(event,ranked ? r.rank : undefined,bonus.multiplier);
    await db.results.update(r.id!, {
      recordBonus: bonus.recordBonus,
      levelBonus: bonus.levelBonus,
      multiplier: bonus.multiplier,
      basePoints: ranked ? score.basePoints : r.basePoints,
      points: ranked ? score.points : r.points,
    });
  }
}

export async function deleteEvent(eventId: number): Promise<void> {
  const entries = await db.entries.where('eventId').equals(eventId).toArray();
  if (entries.length) await db.entries.bulkDelete(entries.map((e) => e.id!));
  const results = await db.results.where('eventId').equals(eventId).toArray();
  if (results.length) await db.results.bulkDelete(results.map((r) => r.id!));
  await db.meetEvents.delete(eventId);
}

export interface EntryRow {
  entry: Entry;
  student?: Student;
  teamMembers?: Student[];
  cls?: ClassRecord;
}

export async function entriesOfEvent(eventId: number): Promise<EntryRow[]> {
  const entries = await db.entries.where('eventId').equals(eventId).toArray();
  const students = await db.students.bulkGet([...new Set(entries.flatMap((e) => entryMemberIds(e)))]);
  const classes = await db.classes.bulkGet([...new Set(entries.map((e) => e.classId))]);
  const sm = new Map(students.filter((s) => !!s).map((s) => [s!.id!, s!]));
  const cm = new Map(classes.filter((c) => !!c).map((c) => [c!.id!, c!]));
  return entries.map((entry) => ({
    entry,
    student: sm.get(entry.studentId),
    teamMembers: entryMemberIds(entry).map((id) => sm.get(id)).filter((student): student is Student => !!student),
    cls: cm.get(entry.classId),
  }));
}

/** The transaction serializes duplicate/limit checks and insertion; all paths use the pure validator. */
export async function addEntry(input: EntryCandidate): Promise<{ ok: boolean; message: string; validation?: EntryValidation }> {
  return db.transaction('rw', [db.meets,db.meetEvents,db.entries,db.students,db.classes,db.enrollments], async () => {
    const event = input.event.id ? await db.meetEvents.get(input.event.id) : undefined;
    if (!event) return {ok:false,message:'项目不存在'};
    const context = await loadEntryContext(event.meetId);
    if (!context) return {ok:false,message:'运动会不存在'};
    const validation = validateEntry({...input,event,id:undefined},context);
    if (validation.status === 'blocked') return {ok:false,message:validation.issues.map((row) => row.message).join('；'),validation};
    const members = entryMemberIds(input);
    await db.entries.add({ eventId:event.id!,classId:input.classId,studentId:members[0],relayMembers:input.relayMembers,members:input.members });
    return {ok:true,message:validation.issues.map((row) => row.message).join('；') || '已报名',validation};
  });
}

/** 径赛道次优先顺序：成绩好的靠中间（4、5、3、6、2、7、1、8 道） */
const LANE_PREFERENCE = [4, 5, 3, 6, 2, 7, 1, 8];

export interface HeatResult {
  /** 实际排了几人 */
  assigned: number;
  /** 组数 */
  heats: number;
  /** 是否分道（径赛 true，田赛/趣味 false） */
  laneBased: boolean;
}

/**
 * 按田径编排惯例分道：
 * - 径赛：按报名成绩（seed，没有就按报名顺序）排序 → 蛇形撒进各组，保证各组实力接近、组间人数差不超过 1；
 * - 组内按成绩名次给道次，优先 4/5/3/6 道居中，差的走边道；
 * - 田赛/趣味：不分道，按顺序排成 1 组（道次列仅作序号用）。
 */
export async function assignHeats(eventId: number, perHeat = 8, round: 'prelim' | 'final' = 'final'): Promise<HeatResult> {
  const event = await db.meetEvents.get(eventId);
  let entries = await db.entries.where('eventId').equals(eventId).toArray();
  if (round === 'final' && event?.rounds === 'prelim-final') {
    const roundResults = await db.results.where('eventId').equals(eventId).toArray();
    const qualified = new Set(roundResults.filter((result) => result.qualified).map((result) => result.studentId));
    entries = entries.filter((entry) => qualified.has(entry.studentId));
  }
  if (!entries.length) return { assigned: 0, heats: 0, laneBased: false };
  const laneBased = event?.category === '径赛';
  const ordered = [...entries].sort(
    (a, b) => (a.seed ?? 1e9) - (b.seed ?? 1e9) || (a.id ?? 0) - (b.id ?? 0),
  );

  if (!laneBased) {
    for (let i = 0; i < ordered.length; i++) {
      await db.entries.update(ordered[i].id!, round === 'prelim'
        ? { qualifyingHeat: 1, qualifyingLane: i + 1 }
        : { heat: 1, lane: i + 1 });
    }
    return { assigned: ordered.length, heats: 1, laneBased: false };
  }

  const lanes = Math.max(2, Math.min(perHeat, 8));
  const heatCount = Math.ceil(ordered.length / lanes);
  const buckets: typeof ordered[] = Array.from({ length: heatCount }, () => []);
  // 蛇形：第 1 名进第 1 组、第 2 名进第 2 组……折回来继续，避免强手扎堆
  ordered.forEach((e, idx) => {
    buckets[idx % heatCount].push(e);
  });

  for (let h = 0; h < buckets.length; h++) {
    const list = buckets[h];
    const usedLanes = new Set<number>();
    for (let i = 0; i < list.length; i++) {
      const heat = h + 1;
      const preferred = LANE_PREFERENCE.slice(0, lanes)[i];
      let lane = preferred && !usedLanes.has(preferred) ? preferred : 0;
      if (!lane) {
        for (let l = 1; l <= lanes; l++) {
          if (!usedLanes.has(l)) {
            lane = l;
            break;
          }
        }
      }
      usedLanes.add(lane);
      const entry = list[i];
      await db.entries.update(entry.id!, round === 'prelim'
        ? { qualifyingHeat: heat, qualifyingLane: lane }
        : { heat, lane });
    }
  }
  return { assigned: ordered.length, heats: heatCount, laneBased: true };
}

/** 清空编排，回到「手填组次/道次」状态 */
export async function clearHeats(eventId: number): Promise<void> {
  const entries = await db.entries.where('eventId').equals(eventId).toArray();
  for (const e of entries) await db.entries.update(e.id!, { heat: undefined, lane: undefined, qualifyingHeat: undefined, qualifyingLane: undefined });
  const results = await db.results.where('eventId').equals(eventId).toArray();
  for (const result of results) await db.results.update(result.id!, { qualifyingRank: undefined, qualified: false });
}

export async function removeEntry(eventId: number, studentId: number): Promise<void> {
  const hit = await db.entries.where('eventId').equals(eventId).filter((e) => e.studentId === studentId).first();
  if (hit?.id) await db.entries.delete(hit.id);
  const res = await db.results.where('eventId').equals(eventId).filter((r) => r.studentId === studentId).first();
  if (res?.id) await db.results.delete(res.id);
}

export async function resultsOfEvent(eventId: number): Promise<Map<number, ResultRecord>> {
  const list = await db.results.where('eventId').equals(eventId).toArray();
  return new Map(list.map((r) => [r.studentId, r]));
}

export function directionOf(event: Pick<MeetEvent, 'category' | 'direction'>): 'lower' | 'higher' {
  if (event.direction) return event.direction;
  return event.category === '径赛' ? 'lower' : 'higher';
}

/** 把 "7.85" / "1:02.5" / "4.20m" 之类解析成数字，失败返回 undefined */
export function parseMark(raw?: string): number | undefined {
  if (!raw) return undefined;
  const text = String(raw).trim().replace(/[^\d:.]/g, '');
  if (!text) return undefined;
  if (text.includes(':')) {
    const [m, s] = text.split(':');
    const mm = Number(m);
    const ss = Number(s);
    if (!Number.isFinite(mm) || !Number.isFinite(ss)) return undefined;
    return mm * 60 + ss;
  }
  const v = Number(text);
  return Number.isFinite(v) ? v : undefined;
}

/** 记录判定：越小越好或越大越好；返回是否达标 */
function beats(mark: number, standard: number, direction: 'lower' | 'higher'): boolean {
  return direction === 'lower' ? mark < standard : mark > standard;
}

export interface BonusJudgement {
  recordBonus: boolean;
  levelBonus: boolean;
  multiplier: 1 | 2;
  /** 例如「破校记录」「达二级」「破校记录 + 达二级（不叠加）」 */
  note?: string;
}

/** 双倍积分规则：破校记录 ×2，达国家二级 ×2，两项同时完成不叠加（仍 ×2） */
export function judgeBonus(event: MeetEvent, rawResult?: string): BonusJudgement {
  const mark = parseMark(rawResult);
  const dir = directionOf(event);
  if (mark === undefined) return { recordBonus: false, levelBonus: false, multiplier: 1 };

  const recordMark = parseMark(event.record);
  const levelMark = parseMark(event.level2);
  const recordBonus = recordMark !== undefined && beats(mark, recordMark, dir);
  const levelBonus = levelMark !== undefined && beats(mark, levelMark, dir);
  const multiplier = recordBonus || levelBonus ? 2 : 1;
  const notes: string[] = [];
  if (recordBonus) notes.push('破校记录');
  if (levelBonus) notes.push('达二级');
  let note: string | undefined;
  if (recordBonus && levelBonus) note = `${notes.join(' + ')}（不叠加）`;
  else if (notes.length) note = notes[0];
  return { recordBonus, levelBonus, multiplier, note };
}

export async function saveResult(input: {
  eventId: number;
  studentId: number;
  result?: string;
  attempts?: string[];
  rank?: number;
  round?: 'prelim' | 'final';
  event: MeetEvent;
}): Promise<BonusJudgement> {
  const currentEvent = await db.meetEvents.get(input.eventId);
  if (!currentEvent) throw new Error('项目不存在');
  validateScoring(currentEvent);
  scoreFor(currentEvent,input.rank);
  if (input.round === 'prelim') {
    const hit = await db.results.where('eventId').equals(input.eventId).filter((row) => row.studentId === input.studentId).first();
    const patch = { qualifyingResult: input.result, qualifyingRank: input.rank, qualified: false };
    if (hit?.id) await db.results.update(hit.id, patch);
    else await db.results.add({ eventId: input.eventId, studentId: input.studentId, ...patch });
    return { recordBonus: false, levelBonus: false, multiplier: 1 };
  }
  const attempts = input.attempts?.map((mark) => mark.trim());
  const marks = (attempts ?? []).map((mark) => ({ mark, value: parseMark(mark) })).filter((item): item is { mark: string; value: number } => item.value !== undefined);
  const bestAttempt = marks.sort((a, b) => directionOf(currentEvent) === 'lower' ? a.value - b.value : b.value - a.value)[0]?.mark;
  const result = bestAttempt ?? input.result;
  const bonus = judgeBonus(currentEvent, result);
  const score = scoreFor(currentEvent,input.rank,bonus.multiplier);
  const patch = {
    result,
    attempts,
    rank: input.rank,
    basePoints: score.basePoints,
    recordBonus: bonus.recordBonus,
    levelBonus: bonus.levelBonus,
    multiplier: bonus.multiplier,
    points: score.points,
  };
  const hit = await db.results.where('eventId').equals(input.eventId).filter((r) => r.studentId === input.studentId).first();
  if (hit?.id) {
    await db.results.update(hit.id, patch);
    return bonus;
  }
  await db.results.add({ eventId: input.eventId, studentId: input.studentId, ...patch });
  return bonus;
}

/** 每組前 N 名直晉，再按最好成績補足 Q 個名額；並列保留，交由裁判確認。 */
export async function advanceToFinal(eventId: number, placesPerHeat = 2, fastestCount = 2): Promise<number> {
  const event = await db.meetEvents.get(eventId);
  if (!event) return 0;
  const [entries, results] = await Promise.all([
    db.entries.where('eventId').equals(eventId).toArray(),
    db.results.where('eventId').equals(eventId).toArray(),
  ]);
  const resultMap = new Map(results.map((row) => [row.studentId, row]));
  const byHeat = new Map<number, Entry[]>();
  const calculatedRanks = new Map<number, number>();
  entries.forEach((entry) => {
    if (entry.qualifyingHeat) byHeat.set(entry.qualifyingHeat, [...(byHeat.get(entry.qualifyingHeat) ?? []), entry]);
  });
  const qualified = new Set<number>();
  for (const heatEntries of byHeat.values()) {
    const ranked = heatEntries.map((entry) => ({ entry, result: resultMap.get(entry.studentId) }))
      .map((row) => ({ ...row, mark: parseMark(row.result?.qualifyingResult) }))
      .filter((row): row is typeof row & { mark: number } => row.mark !== undefined)
      .sort((a, b) => directionOf(event) === 'lower' ? a.mark - b.mark : b.mark - a.mark);
    let priorMark: number | undefined;
    let priorRank = 0;
    ranked.forEach((row, index) => {
      if (priorMark !== row.mark) priorRank = index + 1;
      priorMark = row.mark;
      calculatedRanks.set(row.entry.studentId, priorRank);
      if (priorRank <= placesPerHeat) qualified.add(row.entry.studentId);
    });
  }
  const timed = entries.map((entry) => ({ entry, mark: parseMark(resultMap.get(entry.studentId)?.qualifyingResult) }))
    .filter((row): row is { entry: Entry; mark: number } => row.mark !== undefined)
    .sort((a, b) => directionOf(event) === 'lower' ? a.mark - b.mark : b.mark - a.mark);
  timed.filter((row) => !qualified.has(row.entry.studentId)).slice(0, fastestCount).forEach((row) => qualified.add(row.entry.studentId));
  await db.transaction('rw', db.results, async () => {
    for (const result of results) await db.results.update(result.id!, { qualifyingRank: calculatedRanks.get(result.studentId), qualified: qualified.has(result.studentId) });
  });
  return qualified.size;
}

// ---------- 校记录榜 ----------

export function listRecords() {
  return db.records.orderBy('eventName').toArray();
}

export async function saveRecord(input: Omit<SchoolRecord, 'id' | 'updatedAt'>): Promise<number> {
  const hit = await db.records
    .filter((r) => r.eventName === input.eventName && r.group === input.group)
    .first();
  const patch = { ...input, updatedAt: Date.now() };
  if (hit?.id) {
    await db.records.update(hit.id, patch);
    return hit.id;
  }
  return db.records.add(patch);
}

export async function deleteRecord(recordId: number): Promise<void> {
  await db.records.delete(recordId);
}

/** 项目设置里的校记录 → 记录榜（保持人/年份缺失时沿用榜单原值，避免把已有信息冲掉） */
export async function syncRecordFromEvent(event: MeetEvent): Promise<void> {
  const mark = parseMark(event.record);
  if (mark === undefined) return;
  const existing = await db.records
    .filter((r) => r.eventName === event.name && r.group === event.group)
    .first();
  await saveRecord({
    eventName: event.name,
    group: event.group,
    mark: String(event.record).trim(),
    holder: event.recordHolder?.trim() || existing?.holder || '待补',
    year:
      event.recordYear?.trim() ||
      existing?.year ||
      String(new Date().getFullYear()),
    direction: directionOf(event),
  });
}

/** 记录榜 → 该项目的校记录字段；不重算本届积分（本届判定按当时的记录算） */
export async function syncRecordToEvent(
  event: MeetEvent,
  mark: string,
  holder: string,
  year: string,
): Promise<void> {
  if (!event.id) return;
  await db.meetEvents.update(event.id, {
    record: mark,
    recordHolder: holder,
    recordYear: year,
  });
}

export interface MeetBestRow {
  event: MeetEvent;
  best: { studentId: number; student?: Student; mark: string; rank?: number };
  /** 该成绩是否被判为破校记录 */
  brokeRecord: boolean;
}

/** 本届各项目的最好成绩（按方向取最优），用于记录榜收录 */
export async function meetBests(meetId: number): Promise<MeetBestRow[]> {
  const events = await db.meetEvents.where('meetId').equals(meetId).toArray();
  const out: MeetBestRow[] = [];
  for (const event of events) {
    const results = await db.results.where('eventId').equals(event.id!).toArray();
    const scored = results
      .map((r) => ({ r, v: parseMark(r.result) }))
      .filter((x): x is { r: ResultRecord; v: number } => x.v !== undefined);
    if (!scored.length) continue;
    const dir = directionOf(event);
    scored.sort((a, b) => (dir === 'lower' ? a.v - b.v : b.v - a.v));
    const top = scored[0];
    const student = await db.students.get(top.r.studentId);
    out.push({
      event,
      best: { studentId: top.r.studentId, student, mark: top.r.result ?? '', rank: top.r.rank },
      brokeRecord: top.r.recordBonus === true,
    });
  }
  return out.sort((a, b) => a.event.name.localeCompare(b.event.name) || a.event.group.localeCompare(b.event.group));
}

/** 把本届破纪录的成绩写进校记录榜（同名项目+组别覆盖；已收录同一条则跳过） */
export async function archiveBests(meetId: number): Promise<number> {
  const meet = await db.meets.get(meetId);
  const year = (meet?.startDate ?? '').slice(0, 4) || String(new Date().getFullYear());
  const bests = await meetBests(meetId);
  const existing = await db.records.toArray();
  let saved = 0;
  for (const row of bests) {
    if (!row.brokeRecord) continue;
    const student = row.best.student;
    const holder = student?.name ?? `学生 ${row.best.studentId}`;
    const same = existing.find(
      (r) => r.eventName === row.event.name && r.group === row.event.group && r.mark === row.best.mark,
    );
    if (same) continue;
    await saveRecord({
      eventName: row.event.name,
      group: row.event.group,
      mark: row.best.mark,
      holder,
      year,
      direction: directionOf(row.event),
    });
    // 同时把新记录写回该项目的校记录字段（不重算本届积分，保住当时判定的 ×2）
    await syncRecordToEvent(row.event, row.best.mark, holder, year);
    saved += 1;
  }
  return saved;
}

// ---------- 学生运动会成绩 ----------

export interface StudentMeetRow {
  meetName: string;
  date: string;
  eventName: string;
  group: string;
  result?: string;
  rank?: number;
  points?: number;
  /** 名次 + 积分的一句话说明，例如「第 1 名 · 9 分」 */
  note: string;
}

/** 某个学生所有运动会的成绩（只含有成绩的），按日期升序 */
export async function meetHistoryOfStudent(studentId: number): Promise<StudentMeetRow[]> {
  const entries = await db.entries.filter(entry => entryMemberIds(entry).includes(studentId)).toArray();
  const rows: StudentMeetRow[] = [];
  for (const entry of entries) {
    const event = await db.meetEvents.get(entry.eventId);
    if (!event) continue;
    const res = await db.results
      .where('eventId')
      .equals(entry.eventId)
      .filter((r) => r.studentId === entry.studentId)
      .first();
    if (!res?.result) continue;
    const meet = await db.meets.get(event.meetId);
    const parts: string[] = [];
    if (res.rank) parts.push(`第 ${res.rank} 名`);
    if (res.points) parts.push(`${res.points} 分`);
    rows.push({
      meetName: meet?.name ?? '运动会',
      date: meet?.startDate ?? '',
      eventName: event.name,
      group: event.group,
      result: res.result,
      rank: res.rank,
      points: res.points,
      note: parts.join(' · '),
    });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

/** 团体总分：按班级累计名次积分 */export async function teamScores(meetId: number): Promise<Array<{ classId: number; cls?: ClassRecord; points: number; golds: number }>> {
  const events = await db.meetEvents.where('meetId').equals(meetId).toArray();
  if (!events.length) return [];
  const eventIds = events.map((e) => e.id!);
  const entries = await db.entries.where('eventId').anyOf(eventIds).toArray();
  const results = await db.results.where('eventId').anyOf(eventIds).toArray();
  const eventMap = new Map(events.map((event) => [event.id!,event]));
  const classOf = new Map(entries.map((e) => [`${e.eventId}|${e.studentId}`, e.classId]));
  const scores = new Map<number, { points: number; golds: number }>();
  results.forEach((r) => {
    const classId = classOf.get(`${r.eventId}|${r.studentId}`);
    if (!classId) return;
    const cur = scores.get(classId) ?? { points: 0, golds: 0 };
    const event = eventMap.get(r.eventId)!;
    const ranked = Number.isSafeInteger(r.rank) && r.rank! > 0;
    cur.points += ranked ? scoreFor(event,r.rank,judgeBonus(event,r.result).multiplier).points ?? 0 : r.points ?? 0;
    if (r.rank === 1 && (event.placesAwarded ?? event.pointsTable?.length ?? 8) > 0) cur.golds += 1;
    scores.set(classId, cur);
  });
  const classes = await db.classes.bulkGet([...scores.keys()]);
  const cm = new Map(classes.filter((c) => !!c).map((c) => [c!.id!, c!]));
  return [...scores.entries()]
    .map(([classId, v]) => ({ classId, cls: cm.get(classId), ...v }))
    .sort((a, b) => b.points - a.points);
}

