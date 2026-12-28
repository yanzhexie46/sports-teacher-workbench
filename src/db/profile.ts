import { db } from './db';
import type { FitnessTest, Gender, Grade, Observation } from './types';
import { thresholdsFor, type Threshold } from './fitness';

export interface DimensionDef {
  key: string;
  label: string;
  /** 该维度对应的体测项目（按优先级） */
  items: string[];
  hint: string;
}

/** 多维评价的 8 个维度：7 个体能维度来自体测，技能维度来自课堂表现 */
export const DIMENSIONS: DimensionDef[] = [
  { key: 'speed', label: '速度', items: ['50米'], hint: '50 米跑' },
  { key: 'endurance', label: '耐力', items: ['耐力'], hint: '800 / 1000 米' },
  { key: 'power', label: '爆发力', items: ['立定跳远'], hint: '立定跳远' },
  { key: 'upper', label: '上肢力量', items: ['引体向上'], hint: '引体向上' },
  { key: 'core', label: '核心力量', items: ['仰卧起坐'], hint: '1 分钟仰卧起坐' },
  { key: 'flex', label: '柔韧', items: ['坐位体前屈'], hint: '坐位体前屈' },
  { key: 'cardio', label: '心肺', items: ['肺活量'], hint: '肺活量' },
  { key: 'skill', label: '技能', items: [], hint: '课堂技能评分' },
];

/** 旧数据里的「力量」：男生记引体向上、女生记仰卧起坐 */
function legacyStrength(gender: Gender): string {
  return gender === '男' ? 'upper' : 'core';
}

export interface DimScore {
  key: string;
  label: string;
  hint: string;
  score?: number;
  raw?: number;
  unit?: string;
  item?: string;
  source: '测试' | '课堂' | '未采集';
}

export interface Profile {
  dims: DimScore[];
  strengths: DimScore[];
  gaps: DimScore[];
  measured: number;
}

/** 把成绩按阈值折算成 0–100 分：及格线=60、良好线=80、优秀线=90，超出优秀最多到 100 */
export function scoreFromThreshold(value: number, t: Threshold, direction: 'higher' | 'lower'): number {
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  if (direction === 'higher') {
    if (value >= t.excellent) return clamp(90 + ((value - t.excellent) / Math.max(t.excellent, 1)) * 100);
    if (value >= t.good) return clamp(80 + ((value - t.good) / Math.max(t.excellent - t.good, 0.01)) * 10);
    if (value >= t.pass) return clamp(60 + ((value - t.pass) / Math.max(t.good - t.pass, 0.01)) * 20);
    return clamp((value / Math.max(t.pass, 0.01)) * 60);
  }
  if (value <= t.excellent) return clamp(90 + ((t.excellent - value) / Math.max(t.excellent, 0.01)) * 100);
  if (value <= t.good) return clamp(80 + ((t.good - value) / Math.max(t.good - t.excellent, 0.01)) * 10);
  if (value <= t.pass) return clamp(60 + ((t.pass - value) / Math.max(t.pass - t.good, 0.01)) * 20);
  return clamp((t.pass / Math.max(value, 0.01)) * 60);
}

export function scoreTone(score: number): 'green' | 'indigo' | 'amber' | 'rose' {
  if (score >= 85) return 'green';
  if (score >= 70) return 'indigo';
  if (score >= 60) return 'amber';
  return 'rose';
}

export function scoreLabel(score: number): string {
  if (score >= 85) return '优势';
  if (score >= 70) return '均衡';
  if (score >= 60) return '偏弱';
  return '短板';
}

/** 取每个项目最近一次成绩 */
function latestByItem(tests: FitnessTest[]): Map<string, FitnessTest> {
  const m = new Map<string, FitnessTest>();
  for (const t of tests) {
    const prev = m.get(t.item);
    if (!prev || (t.testedAt ?? '').localeCompare(prev.testedAt ?? '') >= 0) m.set(t.item, t);
  }
  return m;
}

export interface ProfileInput {
  tests: FitnessTest[];
  observations: Observation[];
  gender: Gender;
  grade: Grade;
}

/** 纯计算：把体测记录 + 课堂表现折算成 8 维分数 */
export async function buildProfile(input: ProfileInput): Promise<Profile> {
  const latest = latestByItem(input.tests);
  const dims: DimScore[] = [];

  for (const def of DIMENSIONS) {
    if (def.key === 'skill') {
      const rated = input.observations.filter((o) => typeof o.skill === 'number' && o.skill > 0);
      if (!rated.length) {
        dims.push({ ...def, source: '未采集' });
        continue;
      }
      const avg = rated.reduce((s, o) => s + (o.skill ?? 0), 0) / rated.length;
      dims.push({
        key: def.key,
        label: def.label,
        hint: def.hint,
        score: Math.round(avg * 20),
        raw: Math.round(avg * 10) / 10,
        unit: '分（5 分制）',
        source: '课堂',
      });
      continue;
    }

    let hit: FitnessTest | undefined;
    for (const item of def.items) {
      hit = latest.get(item);
      if (hit) break;
    }
    // 兼容旧数据：只有「力量」一条记录时，按性别并入上肢/核心
    if (!hit && (def.key === 'upper' || def.key === 'core') && legacyStrength(input.gender) === def.key) {
      hit = latest.get('力量');
    }
    if (!hit || typeof hit.value !== 'number') {
      dims.push({ ...def, source: '未采集' });
      continue;
    }
    const meta = ['50米', '耐力', '立定跳远', '引体向上', '仰卧起坐', '坐位体前屈', '肺活量', '力量'].includes(hit.item);
    const direction: 'higher' | 'lower' = hit.item === '50米' || hit.item === '耐力' ? 'lower' : 'higher';
    const t = meta ? await thresholdsFor(hit.item, input.gender, input.grade) : undefined;
    const score = t ? Math.round(scoreFromThreshold(hit.value, t, direction)) : undefined;
    dims.push({
      key: def.key,
      label: def.label,
      hint: def.hint,
      score,
      raw: hit.value,
      unit: hit.unit,
      item: hit.item,
      source: score === undefined ? '未采集' : '测试',
    });
  }

  const scored = dims.filter((d) => typeof d.score === 'number');
  // 强项只从 70 分以上取，避免「唯一一项测得低」也被标成强项
  const strengths = [...scored]
    .filter((d) => (d.score ?? 0) >= 70)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, 2);
  // 只把真正偏弱的维度列为「待提升」，全都在 70 分以上就不硬凑短板
  const gaps = [...scored]
    .filter((d) => (d.score ?? 100) < 70)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
    .slice(0, 2);
  return { dims, strengths, gaps, measured: scored.length };
}

/** 组合查询：学生档案页用 */
export async function profileOfStudent(studentId: number, semesterId?: number): Promise<Profile | undefined> {
  const student = await db.students.get(studentId);
  if (!student) return undefined;
  const tests = await db.fitnessTests.where('studentId').equals(studentId).filter(t => semesterId === undefined || t.semesterId === semesterId).toArray();
  let observations = await db.observations.where('studentId').equals(studentId).toArray();
  if (semesterId !== undefined) {
    const lessons = new Set((await db.lessons.where('semesterId').equals(semesterId).toArray()).map(l => l.id));
    observations = observations.filter(o => lessons.has(o.lessonId));
  }

  const enr = await db.enrollments.where('studentId').equals(studentId).toArray();
  const currentYear = await db.years.filter((y) => y.isCurrent).first();
  let grade: Grade | undefined;
  for (const e of enr) {
    const c = await db.classes.get(e.classId);
    if (c && currentYear && c.yearId === currentYear.id) {
      grade = c.grade;
      break;
    }
  }
  if (!grade) {
    const latestEnr = [...enr].sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))[0];
    const cls = latestEnr ? await db.classes.get(latestEnr.classId) : undefined;
    grade = (cls?.grade ?? 7) as Grade;
  }

  return buildProfile({ tests, observations, gender: student.gender, grade: grade ?? 7 });
}

