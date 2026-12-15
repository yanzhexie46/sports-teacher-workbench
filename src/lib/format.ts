import type { ClassRecord, Grade, Semester } from '../db/types';

export const GRADES: Grade[] = [7, 8, 9];

export function gradeLabel(grade: Grade): string {
  return `${'七八九'[grade - 7]}年级`;
}

export function classLabel(c: Pick<ClassRecord, 'grade' | 'name'>): string {
  return `${gradeLabel(c.grade)}${c.name}`;
}

export function todayISO(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 根据日期推断当前学期（8 月–次年 1 月为上学期） */
export function guessSemesterName(date = new Date()): Semester['name'] {
  const m = date.getMonth() + 1;
  return m >= 8 || m === 1 ? '上学期' : '下学期';
}

/** 生成学年名：2026-2027 */
export function schoolYearName(year = new Date().getFullYear()): string {
  return `${year}-${year + 1}`;
}

/** 学年起止：9 月 1 日 – 次年 8 月 31 日 */
export function schoolYearRange(startYear: number): { startDate: string; endDate: string } {
  return { startDate: `${startYear}-09-01`, endDate: `${startYear + 1}-08-31` };
}

export function uid(prefix = ''): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

