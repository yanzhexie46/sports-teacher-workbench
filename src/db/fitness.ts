import { db } from './db';
import type { FitnessStandard, FitnessTest, Gender, Grade, Semester } from './types';

/** 体测项目：key 与 FitnessTest.item 一致。legacy 项只在旧数据里出现，不再作为录入项 */
export const FITNESS_ITEMS = [
  { key: '50米', unit: '秒', direction: 'lower' as const },
  { key: '耐力', unit: '秒', direction: 'lower' as const },
  { key: '立定跳远', unit: 'cm', direction: 'higher' as const },
  { key: '引体向上', unit: '次', direction: 'higher' as const },
  { key: '仰卧起坐', unit: '次', direction: 'higher' as const },
  { key: '坐位体前屈', unit: 'cm', direction: 'higher' as const },
  { key: '肺活量', unit: 'ml', direction: 'higher' as const },
  { key: '力量', unit: '次', direction: 'higher' as const, legacy: true },
] as const;

/** 录入下拉里可选的项目（排除历史遗留项） */
export const ENTRY_ITEMS = FITNESS_ITEMS.filter((i) => !('legacy' in i));

export const BODY_ITEMS = [
  { key: '身高', unit: 'cm' },
  { key: '体重', unit: 'kg' },
] as const;

export type Level = '优秀' | '良好' | '及格' | '不及格';

export interface Threshold {
  pass: number;
  good: number;
  excellent: number;
}

type GradeTable = Record<Grade, Threshold>;

/**
 * 默认阈值：按常见校标整理，只区分「及格 / 良好 / 优秀」三条线。
 * 可在「评分表」里改，改完存进 fitnessStandards 表。
 */
const DEFAULTS: Record<string, Record<Gender, GradeTable>> = {
  肺活量: {
    男: {
      7: { pass: 2200, good: 2700, excellent: 3200 },
      8: { pass: 2400, good: 2900, excellent: 3400 },
      9: { pass: 2600, good: 3100, excellent: 3600 },
    },
    女: {
      7: { pass: 1850, good: 2300, excellent: 2700 },
      8: { pass: 1950, good: 2450, excellent: 2900 },
      9: { pass: 2050, good: 2600, excellent: 3100 },
    },
  },
  '50米': {
    男: {
      7: { pass: 9.4, good: 8.6, excellent: 7.9 },
      8: { pass: 9.2, good: 8.4, excellent: 7.7 },
      9: { pass: 9.0, good: 8.2, excellent: 7.5 },
    },
    女: {
      7: { pass: 10.4, good: 9.6, excellent: 8.9 },
      8: { pass: 10.2, good: 9.4, excellent: 8.7 },
      9: { pass: 10.0, good: 9.2, excellent: 8.5 },
    },
  },
  坐位体前屈: {
    男: {
      7: { pass: 2, good: 8, excellent: 13 },
      8: { pass: 3, good: 9, excellent: 14 },
      9: { pass: 4, good: 10, excellent: 15 },
    },
    女: {
      7: { pass: 4, good: 11, excellent: 16 },
      8: { pass: 5, good: 12, excellent: 17 },
      9: { pass: 6, good: 13, excellent: 18 },
    },
  },
  立定跳远: {
    男: {
      7: { pass: 175, good: 195, excellent: 215 },
      8: { pass: 185, good: 205, excellent: 225 },
      9: { pass: 195, good: 215, excellent: 235 },
    },
    女: {
      7: { pass: 150, good: 165, excellent: 180 },
      8: { pass: 155, good: 170, excellent: 185 },
      9: { pass: 160, good: 175, excellent: 190 },
    },
  },
  力量: {
    男: {
      7: { pass: 3, good: 5, excellent: 8 },
      8: { pass: 3, good: 6, excellent: 9 },
      9: { pass: 4, good: 7, excellent: 10 },
    },
    女: {
      7: { pass: 30, good: 38, excellent: 45 },
      8: { pass: 32, good: 40, excellent: 48 },
      9: { pass: 34, good: 42, excellent: 50 },
    },
  },
  引体向上: {
    男: {
      7: { pass: 3, good: 5, excellent: 8 },
      8: { pass: 3, good: 6, excellent: 9 },
      9: { pass: 4, good: 7, excellent: 10 },
    },
    女: {
      7: { pass: 1, good: 3, excellent: 5 },
      8: { pass: 1, good: 3, excellent: 6 },
      9: { pass: 2, good: 4, excellent: 7 },
    },
  },
  仰卧起坐: {
    男: {
      7: { pass: 28, good: 36, excellent: 44 },
      8: { pass: 30, good: 38, excellent: 46 },
      9: { pass: 32, good: 40, excellent: 48 },
    },
    女: {
      7: { pass: 28, good: 36, excellent: 44 },
      8: { pass: 30, good: 38, excellent: 46 },
      9: { pass: 32, good: 40, excellent: 48 },
    },
  },
  耐力: {
    男: {
      7: { pass: 305, good: 275, excellent: 245 },
      8: { pass: 295, good: 265, excellent: 235 },
      9: { pass: 285, good: 255, excellent: 225 },
    },
    女: {
      7: { pass: 300, good: 265, excellent: 235 },
      8: { pass: 295, good: 260, excellent: 230 },
      9: { pass: 290, good: 255, excellent: 225 },
    },
  },
};

export function strengthLabel(gender: Gender): string {
  return gender === '男' ? '引体向上（次）' : '1 分钟仰卧起坐（次）';
}

export function enduranceLabel(gender: Gender): string {
  return gender === '男' ? '1000 米（秒）' : '800 米（秒）';
}

export function itemUnit(item: string): string {
  if (item === '力量') return '次';
  if (item === '耐力') return '秒';
  const found = FITNESS_ITEMS.find((i) => i.key === item);
  return found?.unit ?? '';
}

export function itemLabel(item: string, gender: Gender): string {
  if (item === '力量') return strengthLabel(gender);
  if (item === '耐力') return enduranceLabel(gender);
  return item;
}

const cache = new Map<string, Threshold>();

function tableKey(item: string, gender: Gender, grade: Grade) {
  return `${item}|${gender}|${grade}`;
}

/** 读取阈值：优先用库里可编辑的评分表，没有就用默认值 */
export async function thresholdsFor(item: string, gender: Gender, grade: Grade): Promise<Threshold | undefined> {
  const key = tableKey(item, gender, grade);
  if (cache.has(key)) return cache.get(key);
  const rows = await db.fitnessStandards.where('item').equals(item).toArray();
  const hit = rows.find((r) => r.gender === gender && r.stage === `${grade}年级`);
  if (hit) {
    try {
      const parsed = JSON.parse(hit.scoreTable) as Threshold;
      cache.set(key, parsed);
      return parsed;
    } catch {
      /* 坏数据回退默认 */
    }
  }
  const fallback = DEFAULTS[item]?.[gender]?.[grade];
  return fallback;
}

export function levelOf(item: string, value: number, t: Threshold | undefined): Level | undefined {
  const def = FITNESS_ITEMS.find((i) => i.key === item);
  if (!t || !def) return undefined;
  const higher = def.direction === 'higher';
  if (higher) {
    if (value >= t.excellent) return '优秀';
    if (value >= t.good) return '良好';
    if (value >= t.pass) return '及格';
    return '不及格';
  }
  if (value <= t.excellent) return '优秀';
  if (value <= t.good) return '良好';
  if (value <= t.pass) return '及格';
  return '不及格';
}

export const LEVEL_TONE: Record<Level, 'green' | 'indigo' | 'amber' | 'rose'> = {
  优秀: 'green',
  良好: 'indigo',
  及格: 'amber',
  不及格: 'rose',
};

export function bmiOf(height?: number, weight?: number): number | undefined {
  if (!height || !weight) return undefined;
  const m = height / 100;
  return Math.round((weight / (m * m)) * 10) / 10;
}

export function bmiLevel(bmi?: number): { label: string; tone: 'green' | 'indigo' | 'amber' | 'rose' } | undefined {
  if (bmi === undefined) return undefined;
  if (bmi < 15.4) return { label: '偏瘦', tone: 'indigo' };
  if (bmi <= 22.1) return { label: '正常', tone: 'green' };
  if (bmi <= 24.5) return { label: '超重', tone: 'amber' };
  return { label: '肥胖', tone: 'rose' };
}

/** 一个学期一批：batchId 稳定，重复录入就是覆盖 */
export function batchIdOf(semesterId: number): string {
  return `S${semesterId}`;
}

export async function testsOfSemester(semesterId: number): Promise<FitnessTest[]> {
  return db.fitnessTests.where('semesterId').equals(semesterId).toArray();
}

export async function saveTest(input: {
  semesterId: number;
  studentId: number;
  item: string;
  value: number;
  unit: string;
  testedAt: string;
}): Promise<void> {
  const limits: Record<string, [number, number]> = {
    '50米': [3, 60], '耐力': [60, 3600], '立定跳远': [20, 400],
    '引体向上': [0, 100], '仰卧起坐': [0, 200], '坐位体前屈': [-50, 60],
    '肺活量': [100, 10000], '身高': [50, 250], '体重': [10, 300],
  };
  const range = limits[input.item];
  if (!Number.isFinite(input.value) || (range && (input.value < range[0] || input.value > range[1]))) {
    throw new Error(`${input.item}成绩超出可录入范围${range ? `（${range[0]}–${range[1]} ${input.unit}）` : ''}，请检查单位和数值。`);
  }
  const batchId = batchIdOf(input.semesterId);
  const existing = await db.fitnessTests
    .where('studentId')
    .equals(input.studentId)
    .filter((t) => t.semesterId === input.semesterId && t.item === input.item)
    .first();
  if (existing?.id) {
    await db.fitnessTests.update(existing.id, { value: input.value, unit: input.unit, testedAt: input.testedAt });
    return;
  }
  await db.fitnessTests.add({ ...input, batchId });
}

export async function removeTest(semesterId: number, studentId: number, item: string): Promise<void> {
  const existing = await db.fitnessTests
    .where('studentId')
    .equals(studentId)
    .filter((t) => t.semesterId === semesterId && t.item === item)
    .first();
  if (existing?.id) await db.fitnessTests.delete(existing.id);
}

/** 学生个人历次成绩（按学期倒序） */
export async function studentTests(studentId: number): Promise<
  Array<{ test: FitnessTest; semester?: Semester }>
> {
  const tests = await db.fitnessTests.where('studentId').equals(studentId).toArray();
  const sems = await db.semesters.bulkGet([...new Set(tests.map((t) => t.semesterId))]);
  const map = new Map<number, Semester>();
  sems.forEach((s) => {
    if (s?.id) map.set(s.id, s);
  });
  return tests
    .map((test) => ({ test, semester: map.get(test.semesterId) }))
    .sort((a, b) => (b.test.testedAt ?? '').localeCompare(a.test.testedAt ?? ''));
}

/** 把默认阈值写进库，方便以后在评分表里改 */
export async function ensureStandards(): Promise<void> {
  const count = await db.fitnessStandards.count();
  if (count > 0) return;
  const rows: FitnessStandard[] = [];
  for (const item of Object.keys(DEFAULTS)) {
    for (const gender of ['男', '女'] as Gender[]) {
      for (const grade of [7, 8, 9] as Grade[]) {
        rows.push({
          stage: `${grade}年级`,
          gender,
          item,
          scoreTable: JSON.stringify(DEFAULTS[item][gender][grade]),
          version: '默认阈值',
        });
      }
    }
  }
  await db.fitnessStandards.bulkAdd(rows);
}

export async function updateThreshold(
  item: string,
  gender: Gender,
  grade: Grade,
  t: Threshold,
): Promise<void> {
  const stage = `${grade}年级`;
  const existing = await db.fitnessStandards
    .where('item')
    .equals(item)
    .filter((r) => r.gender === gender && r.stage === stage)
    .first();
  if (existing?.id) {
    await db.fitnessStandards.update(existing.id, { scoreTable: JSON.stringify(t), version: '自定义' });
  } else {
    await db.fitnessStandards.add({
      stage,
      gender,
      item,
      scoreTable: JSON.stringify(t),
      version: '自定义',
    });
  }
  cache.delete(tableKey(item, gender, grade));
}

