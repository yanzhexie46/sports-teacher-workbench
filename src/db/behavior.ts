import { db } from './db';
import type { Lesson, Observation } from './types';

/** 课堂观察的四个维度，1–5 分 */
export const RATING_FIELDS = [
  { key: 'participation', label: '参与', hint: '投入程度、练习密度' },
  { key: 'cooperation', label: '合作', hint: '小组配合、帮助同伴' },
  { key: 'skill', label: '技能', hint: '本课技术掌握' },
  { key: 'discipline', label: '纪律', hint: '队列、安全、听讲' },
] as const;

export type RatingKey = (typeof RATING_FIELDS)[number]['key'];

export const OBS_TAGS = ['积极', '进步明显', '合作好', '体能突出', '需关注'] as const;

export function obsAverage(o?: Observation): number | undefined {
  if (!o) return undefined;
  const vals = RATING_FIELDS.map((f) => o[f.key]).filter((v): v is number => typeof v === 'number');
  if (!vals.length) return undefined;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
}

export function obsLevel(avg?: number): { label: string; tone: 'green' | 'indigo' | 'amber' | 'rose' } | undefined {
  if (avg === undefined) return undefined;
  if (avg >= 4.5) return { label: '优秀', tone: 'green' };
  if (avg >= 4) return { label: '良好', tone: 'indigo' };
  if (avg >= 3) return { label: '中等', tone: 'amber' };
  return { label: '需关注', tone: 'rose' };
}

export function listObservations(lessonId: number) {
  return db.observations.where('lessonId').equals(lessonId).toArray();
}

export async function obsByStudent(lessonId: number): Promise<Map<number, Observation>> {
  const list = await listObservations(lessonId);
  return new Map(list.map((o) => [o.studentId, o]));
}

/** 同一课次同一学生只留一条记录，改哪项存哪项 */
export async function upsertObservation(
  lessonId: number,
  studentId: number,
  patch: Partial<Observation>,
): Promise<void> {
  const existing = await db.observations.where('lessonId').equals(lessonId).filter((o) => o.studentId === studentId).first();
  if (existing?.id) {
    const next = { ...existing, ...patch };
    const empty = !['participation','cooperation','skill','discipline'].some((key) => typeof next[key as keyof Observation] === 'number') && !(next.tags?.length) && !next.comment?.trim();
    if (empty) await db.observations.delete(existing.id); else await db.observations.update(existing.id, patch);
    return;
  }
  const row = { lessonId, studentId, createdAt: Date.now(), ...patch };
  if (!['participation','cooperation','skill','discipline'].some((key) => typeof row[key as keyof Observation] === 'number') && !row.tags?.length && !row.comment?.trim()) return;
  await db.observations.add(row);
}

export async function removeObservation(lessonId: number, studentId: number): Promise<void> {
  const existing = await db.observations.where('lessonId').equals(lessonId).filter((o) => o.studentId === studentId).first();
  if (existing?.id) await db.observations.delete(existing.id);
}

/** 学生个人纵向记录，附带课次日期与单元名 */
export async function listStudentObservations(studentId: number): Promise<
  Array<{ obs: Observation; lesson?: Lesson }>
> {
  const obs = await db.observations.where('studentId').equals(studentId).reverse().toArray();
  const ids = [...new Set(obs.map((o) => o.lessonId))];
  const lessons = await db.lessons.bulkGet(ids);
  const map = new Map<number, Lesson>();
  lessons.forEach((l) => {
    if (l?.id) map.set(l.id, l);
  });
  return obs
    .map((o) => ({ obs: o, lesson: map.get(o.lessonId) }))
    .sort((a, b) => (b.lesson?.date ?? '').localeCompare(a.lesson?.date ?? '') || b.obs.createdAt - a.obs.createdAt);
}

/** 最近一次课的观察，用于首页/学生页摘要 */
export async function latestObservations(classId: number): Promise<Observation[]> {
  const lessons = await db.lessons.where('classId').equals(classId).toArray();
  const latest = lessons
    .filter((l) => l.status === '已上')
    .sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period)[0];
  if (!latest?.id) return [];
  return listObservations(latest.id);
}

