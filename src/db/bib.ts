/**
 * 参赛号码（号码布）编号规则，与 121 编排系统一致：
 *   4 位数字 = 分队序号（2 位）+ 班内报名顺序（2 位）
 *   分队序号按「年级 × 每级班数」排：七年级 01–10、八年级 11–20、九年级 21–30
 *   班内顺序按整个班级排（男女混在一条序列里），例如七年级1班第 1 个报名的学生 = 0101
 */

import { db } from './db';
import { entryMemberIds } from './meetRules';
import type { ClassRecord } from './types';

const PER_GRADE = 10;

/** 从班级名里取出班号：「1班」→ 1、「3班」→ 3 */
export function classNoOf(cls: ClassRecord): number {
  const m = /(\d+)\s*班/.exec(cls.name ?? '');
  if (m) return Number(m[1]);
  return 1;
}

/** 分队序号：初中学段按 7/8/9 年级，每级 10 个班 */
export function classBlock(grade: number, classNo: number): number {
  return (grade - 7) * PER_GRADE + classNo;
}

export interface BibInfo {
  /** 分队序号，如 01 / 11 */
  block: number;
  /** 班内该性别报名顺序，如 1 */
  seq: number;
  /** 4 位参赛号码，如 0101 */
  bib: string;
}

export function makeBib(block: number, seq: number): string {
  return `${String(block).padStart(2, '0')}${String(seq).padStart(2, '0')}`;
}

/**
 * 给一届运动会的全部报名学生排号码。
 * 顺序 = 该班该性别在本届的报名先后（entries.id 升序），男女各自从 01 开始。
 */
export async function buildBibs(meetId: number): Promise<Map<number, BibInfo>> {
  const meet = await db.meets.get(meetId);
  const events = await db.meetEvents.where('meetId').equals(meetId).toArray();
  const eventIds = events.map((e) => e.id!);
  if (!eventIds.length) return new Map();
  const original = await db.entries.where('eventId').anyOf(eventIds).toArray();
  const entries = original.flatMap((entry) => entryMemberIds(entry).map((studentId) => ({...entry,studentId})));
  entries.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));

  const studentIds = [...new Set(entries.map((e) => e.studentId))];
  const students = await db.students.bulkGet(studentIds);
  const stuMap = new Map(students.filter(Boolean).map((s) => [s!.id!, s!]));

  // 学生归属的班级以「本学年就读记录」为准，避免报名时选错班级导致号码串班
  const yearId = meet?.yearId ?? (await db.years.filter((y) => y.isCurrent).first())?.id;
  const enrs = await db.enrollments.where('studentId').anyOf(studentIds).toArray();
  const classIds = [...new Set([...enrs.map((e) => e.classId), ...entries.map((e) => e.classId)])];
  const classes = await db.classes.bulkGet(classIds);
  const clsMap = new Map(classes.filter(Boolean).map((c) => [c!.id!, c!]));

  const homeClass = new Map<number, ClassRecord>();
  for (const enr of enrs) {
    const cls = clsMap.get(enr.classId);
    if (!cls) continue;
    if (yearId !== undefined && cls.yearId !== yearId) continue;
    if (!homeClass.has(enr.studentId)) homeClass.set(enr.studentId, cls);
  }

  const seqMap = new Map<number, number>(); // block → 已排人数（以班级为单位，不按男女分两套）
  const out = new Map<number, BibInfo>();
  const usedBib = new Set<string>();
  for (const e of entries) {
    if (out.has(e.studentId)) continue; // 一个运动员只占一个号码
    const stu = stuMap.get(e.studentId);
    const cls = homeClass.get(e.studentId) ?? clsMap.get(e.classId);
    if (!cls || !stu) continue;
    const block = classBlock(cls.grade, classNoOf(cls));
    const seq = (seqMap.get(block) ?? 0) + 1;
    seqMap.set(block, seq);
    let bib = makeBib(block, seq);
    // 兜底：万一号码仍撞车（脏数据），顺延到下一个可用序号
    let bump = seq;
    while (usedBib.has(bib)) {
      bump += 1;
      bib = makeBib(block, bump);
    }
    usedBib.add(bib);
    out.set(e.studentId, { block, seq: bump, bib });
  }
  return out;
}

/** 号码区间文案：`0101–0123`（只取该班该性别的号码） */
export function bibRange(bibs: Map<number, BibInfo>, studentIds: number[]): string {
  const list = studentIds
    .map((id) => bibs.get(id))
    .filter((b): b is BibInfo => !!b)
    .map((b) => b.bib)
    .sort();
  if (!list.length) return '—';
  return list.length === 1 ? list[0] : `${list[0]}–${list[list.length - 1]}`;
}

