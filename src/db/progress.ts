import { db } from './db';
import { gradeLabel } from '../lib/format';
import type { Lesson, Semester, TimetableSlot, Unit } from './types';

/** 课次状态：课后按实际情况打标，停课/调课/取消也算一条记录（便于解释进度偏差） */
export const LESSON_STATUSES: Lesson['status'][] = ['未上', '已上', '停课', '调课', '取消'];

export const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** 达成度分档：≥90 达成，70–89 部分达成，<70 未达成 */
export function achievementTone(v?: number): 'green' | 'amber' | 'rose' | 'slate' {
  if (v === undefined || Number.isNaN(v)) return 'slate';
  if (v >= 90) return 'green';
  if (v >= 70) return 'amber';
  return 'rose';
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export async function listUnits(classId: number, semesterId: number): Promise<Unit[]> {
  const list = await db.units.where('classId').equals(classId).toArray();
  return list.filter((u) => u.semesterId === semesterId).sort((a, b) => a.order - b.order);
}

export async function createUnit(input: {
  classId: number;
  semesterId: number;
  sport: string;
  name: string;
  lessonCount: number;
}): Promise<number> {
  if (!Number.isSafeInteger(input.lessonCount) || input.lessonCount < 1) throw new Error('计划课时须为正整数');
  const sport = input.sport.trim();
  const name = input.name.trim();
  if (!name) throw new Error('单元名称不能为空');
  const list = await listUnits(input.classId, input.semesterId);
  const order = (list.length ? Math.max(...list.map((u) => u.order)) : 0) + 1;
  return db.units.add({
    classId: input.classId,
    semesterId: input.semesterId,
    sport: sport || '综合',
    name,
    order,
    lessonCount: input.lessonCount,
  });
}

export async function deleteUnit(id: number) {
  await db.transaction('rw', db.units, db.lessons, db.observations, db.attendance, async () => {
    const lessons = await db.lessons.where('unitId').equals(id).toArray();
    const lessonIds = lessons.map((l) => l.id!);
    if (lessonIds.length) {
      await db.observations.where('lessonId').anyOf(lessonIds).delete();
      await db.attendance.where('lessonId').anyOf(lessonIds).delete();
    }
    await db.lessons.where('unitId').equals(id).delete();
    await db.units.delete(id);
  });
}

export async function listLessons(classId: number, semesterId: number): Promise<Lesson[]> {
  const list = await db.lessons.where('classId').equals(classId).toArray();
  return list
    .filter((l) => l.semesterId === semesterId)
    .sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
}

export async function updateLesson(id: number, patch: Partial<Lesson>) {
  await db.lessons.update(id, patch);
}

export async function deleteLesson(id: number) {
  await db.transaction('rw', db.lessons, db.observations, db.attendance, async () => {
    await db.observations.where('lessonId').equals(id).delete();
    await db.attendance.where('lessonId').equals(id).delete();
    await db.lessons.delete(id);
  });
}

/** 按单元计划课时生成课次：每周 perWeek 节，按周递推日期 */
export async function generateLessons(
  unit: Unit,
  opts: { startDate: string; perWeek: number; period: number },
): Promise<number> {
  if (!unit.id) throw new Error('单元不存在');
  const existing = await db.lessons.where('unitId').equals(unit.id).count();
  const missing = unit.lessonCount - existing;
  if (missing <= 0) return 0;

  const all = await listLessons(unit.classId, unit.semesterId);
  let seq = all.length;
  const perWeek = Math.min(5, Math.max(1, Math.round(opts.perWeek)));
  const step = Math.max(1, Math.round(7 / perWeek));
  const rows: Lesson[] = [];
  for (let i = 0; i < missing; i += 1) {
    seq += 1;
    rows.push({
      unitId: unit.id,
      classId: unit.classId,
      semesterId: unit.semesterId,
      seq,
      date: addDays(opts.startDate, i * step),
      period: Math.max(1, Math.round(opts.period) || 1),
      status: '未上',
    });
  }
  await db.lessons.bulkAdd(rows);
  return rows.length;
}

export async function getSemester(id: number): Promise<Semester | undefined> {
  return db.semesters.get(id);
}

export function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  let cur = start;
  let guard = 0;
  while (cur <= end && guard < 400) {
    out.push(cur);
    cur = addDays(cur, 1);
    guard += 1;
  }
  return out;
}

/** 1=周一 … 7=周日 */
export function weekdayOf(iso: string): number {
  const d = new Date(`${iso}T00:00:00`);
  return ((d.getDay() + 6) % 7) + 1;
}

export function weekdayLabel(weekday: number): string {
  return WEEKDAY_LABELS[Math.max(0, Math.min(6, weekday - 1))];
}

export async function listSlots(classId: number, semesterId: number): Promise<TimetableSlot[]> {
  const list = await db.timetable.where('classId').equals(classId).toArray();
  return list
    .filter((s) => s.semesterId === semesterId)
    .sort((a, b) => a.weekday - b.weekday || a.period - b.period);
}

export async function addSlot(input: {
  classId: number;
  semesterId: number;
  weekday: number;
  period: number;
  venue?: string;
  note?: string;
}): Promise<number> {
  const weekday = Math.max(1, Math.min(7, Math.round(input.weekday)));
  if (!Number.isInteger(input.period) || input.period < 1 || input.period > 12) throw new Error('节次须为 1 至 12');
  const period = input.period;
  const dup = await db.timetable
    .filter(
      (s) =>
        s.classId === input.classId &&
        s.semesterId === input.semesterId &&
        s.weekday === weekday &&
        s.period === period,
    )
    .first();
  if (dup) throw new Error('这个时间点已经在课表里了');
  // 一位老师同一时间上不了两个班：跨班检查同一学期的时间点
  const taken = await slotTakenBy(input.semesterId, weekday, period, input.classId);
  if (taken) {
    throw new Error(
      `${weekdayLabel(weekday)} 第 ${period} 节 已经给了 ${taken}，同一时间只能排一个班`,
    );
  }
  return db.timetable.add({
    classId: input.classId,
    semesterId: input.semesterId,
    weekday,
    period,
    venue: input.venue?.trim() || undefined,
    note: input.note?.trim() || undefined,
  });
}

export async function updateSlotVenue(id: number, venue: string): Promise<void> {
  await db.timetable.update(id, { venue: venue.trim() || undefined });
}

/** 这个时间点是否已被别的班占用，返回「年级+班名」 */
export async function slotTakenBy(
  semesterId: number,
  weekday: number,
  period: number,
  exceptClassId?: number,
): Promise<string | null> {
  const hit = await db.timetable
    .filter(
      (s) =>
        s.semesterId === semesterId &&
        s.weekday === weekday &&
        s.period === period &&
        s.classId !== exceptClassId,
    )
    .first();
  if (!hit) return null;
  const cls = await db.classes.get(hit.classId);
  if (!cls) return '其他班级';
  return `${gradeLabel(cls.grade)}${cls.name}`;
}

/** 教师级冲突：同一学期里被两个以上班同时占用的时间点 */
export async function timetableConflicts(
  semesterId: number,
): Promise<{ weekday: number; period: number; classes: string[] }[]> {
  const slots = await db.timetable.filter((s) => s.semesterId === semesterId).toArray();
  const byKey = new Map<string, TimetableSlot[]>();
  slots.forEach((s) => {
    const key = `${s.weekday}|${s.period}`;
    const list = byKey.get(key) ?? [];
    list.push(s);
    byKey.set(key, list);
  });
  const out: { weekday: number; period: number; classes: string[] }[] = [];
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    const names: string[] = [];
    for (const s of list) {
      const cls = await db.classes.get(s.classId);
      names.push(cls ? `${gradeLabel(cls.grade)}${cls.name}` : '班级已删除');
    }
    out.push({ weekday: list[0].weekday, period: list[0].period, classes: names });
  }
  return out.sort((a, b) => a.weekday - b.weekday || a.period - b.period);
}

export async function removeSlot(id: number): Promise<void> {
  await db.timetable.delete(id);
}

/** 按固定课表把单元课时铺满整个学期：只在空着的“日期 × 节次”上补，不覆盖已有课次 */
export async function fillSchedule(
  classId: number,
  semesterId: number,
): Promise<{ created: number; plannedLeft: number; freeSlots: number; conflicts: number }> {
  const semester = await getSemester(semesterId);
  if (!semester) throw new Error('学期不存在');
  const slots = await listSlots(classId, semesterId);
  if (!slots.length) throw new Error('先填这个班的固定课表');

  const byWeekday = new Map<number, number[]>();
  slots.forEach((s) => {
    const list = byWeekday.get(s.weekday) ?? [];
    list.push(s.period);
    byWeekday.set(s.weekday, list);
  });

  const existing = await listLessons(classId, semesterId);
  const occupied = new Set(existing.map((l) => `${l.date}|${l.period}`));
  // 别的班已经在同一时间上过课，就不能再排进来（一位老师没法同时上两个班）
  const others = (await db.lessons.where('semesterId').equals(semesterId).toArray()).filter(
    (l) => l.classId !== classId,
  );
  const takenByOthers = new Set(others.map((l) => `${l.date}|${l.period}`));

  const free: { date: string; period: number }[] = [];
  let conflicts = 0;
  for (const date of datesBetween(semester.startDate, semester.endDate)) {
    const periods = (byWeekday.get(weekdayOf(date)) ?? []).sort((a, b) => a - b);
    for (const period of periods) {
      const key = `${date}|${period}`;
      if (occupied.has(key)) continue;
      if (takenByOthers.has(key)) {
        conflicts += 1;
        continue;
      }
      free.push({ date, period });
    }
  }

  const units = await listUnits(classId, semesterId);
  const quota = units.map((u) => ({
    unit: u,
    left: Math.max(0, u.lessonCount - existing.filter((l) => l.unitId === u.id && l.kind !== 'extra').length),
  }));

  let seq = existing.reduce((m, l) => Math.max(m, l.seq), 0);
  const rows: Lesson[] = [];
  let i = 0;
  for (const slot of free) {
    while (i < quota.length && quota[i].left <= 0) i += 1;
    if (i >= quota.length) break;
    const q = quota[i];
    q.left -= 1;
    seq += 1;
    rows.push({
      unitId: q.unit.id,
      classId,
      semesterId,
      seq,
      date: slot.date,
      period: slot.period,
      status: '未上',
    });
    if (q.left === 0) i += 1;
  }

  if (rows.length) await db.lessons.bulkAdd(rows);
  return {
    created: rows.length,
    plannedLeft: quota.reduce((n, q) => n + q.left, 0),
    freeSlots: free.length,
    conflicts,
  };
}

/** 单独插一节课（调休补课、活动冲突后补上、临时加课） */
export async function insertLesson(input: {
  classId: number;
  semesterId: number;
  date: string;
  period: number;
  unitId?: number;
  note?: string;
}): Promise<number> {
  const semester = await getSemester(input.semesterId);
  if (!semester || !input.date || input.date < semester.startDate || input.date > semester.endDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || new Date(`${input.date}T12:00:00`).toISOString().slice(0, 10) !== input.date) throw new Error('补课日期须填写且在本学期范围内');
  const all = await listLessons(input.classId, input.semesterId);
  if (!Number.isInteger(input.period) || input.period < 1 || input.period > 12) throw new Error('节次须为 1 至 12');
  const period = input.period;
  if (all.some((lesson) => lesson.date === input.date && lesson.period === period)) throw new Error(`${input.date} 第 ${period} 节本班已有课次，请选择其他时间`);
  const seq = all.reduce((m, l) => Math.max(m, l.seq), 0) + 1;
  // 同一时间别的班已经在上课 → 冲突，不能补
  const clash = (await db.lessons.where('semesterId').equals(input.semesterId).toArray()).find(
    (l) => l.classId !== input.classId && l.date === input.date && l.period === period,
  );
  if (clash) {
    const other = await db.classes.get(clash.classId);
    throw new Error(
      `${input.date} 第 ${period} 节 别的班已经在上课${other ? `（${gradeLabel(other.grade)}${other.name}）` : ''}`,
    );
  }
  return db.lessons.add({
    classId: input.classId,
    semesterId: input.semesterId,
    date: input.date,
    period,
    unitId: input.unitId,
    seq,
    status: '未上',
    kind: 'extra',
    note: input.note?.trim() || undefined,
  });
}

export interface ProgressSummary {
  unitCount: number;
  planned: number;
  total: number;
  done: number;
  avgAchievement?: number;
}

export async function progressSummary(
  classId: number,
  semesterId: number,
): Promise<ProgressSummary> {
  const [units, lessons] = await Promise.all([
    listUnits(classId, semesterId),
    listLessons(classId, semesterId),
  ]);
  const done = lessons.filter((l) => l.status === '已上');
  const scored = done.filter((l) => typeof l.achievement === 'number');
  return {
    unitCount: units.length,
    planned: units.reduce((n, u) => n + u.lessonCount, 0),
    total: lessons.length,
    done: done.length,
    avgAchievement: scored.length
      ? Math.round(scored.reduce((n, l) => n + (l.achievement ?? 0), 0) / scored.length)
      : undefined,
  };
}

