import { db } from './db';
import type { Grade, LessonPlan, Lesson, LessonSegment } from './types';


/** 教案分类用的运动项目（与单元里的 sport 保持一致） */
export const PLAN_SPORTS = [
  '田径',
  '篮球',
  '足球',
  '排球',
  '体操',
  '武术',
  '体能',
  '其他',
] as const;

export const PLAN_STAGES = ['初中', '小学', '高中'] as const;

/** 课型：决定内容块的重点，只是给老师一个起点 */
export const PLAN_KINDS = ['新授', '复习', '考核', '体能课'] as const;

export type PlanFilter = {
  stage?: string;
  sport?: string;
  grade?: Grade | 0;
  keyword?: string;
  unitId?: number | 0;
  /** 最近几天内更新；0/undefined 表示不限 */
  days?: number;
  templatesOnly?: boolean;
};

export async function listPlans(filter?: PlanFilter): Promise<LessonPlan[]> {
  let rows = await db.plans.toArray();
  if (filter?.stage) rows = rows.filter((p) => (p.stage ?? '初中') === filter.stage);
  if (filter?.sport) rows = rows.filter((p) => p.sport === filter.sport);
  if (filter?.grade) rows = rows.filter((p) => p.grade === filter.grade);
  if (filter?.unitId) rows = rows.filter((p) => p.unitId === filter.unitId);
  if (filter?.templatesOnly) rows = rows.filter((p) => p.isTemplate);
  if (filter?.days && filter.days > 0) {
    const from = Date.now() - filter.days * 86400000;
    rows = rows.filter((p) => (p.updatedAt ?? 0) >= from);
  }
  const kw = filter?.keyword?.trim();
  if (kw) {
    const terms = kw.split(/\s+/).filter(Boolean);
    rows = rows.filter((p) => {
      const hay = [
        p.title,
        p.sport,
        p.stage,
        p.grade ? `${p.grade}` : '',
        p.equipment,
        p.venue,
        p.tags?.join(' '),
        p.objectiveAbility,
        p.objectiveHealth,
        p.objectiveCharacter,
        p.keyPoint,
        p.difficultPoint,
        p.contentBlocks,
        p.contentTable?.map((s) => `${s.phase} ${s.content}`).join(' '),
        p.teachingMethod,
        p.learningMethod,
        p.formation,
        p.safety,
        p.reflection,
      ]
        .filter(Boolean)
        .join('\n');
      return terms.every((t) => hay.includes(t));
    });
  }
  return rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export async function getPlan(id: number): Promise<LessonPlan | undefined> {
  return db.plans.get(id);
}

export async function createPlan(input: Partial<LessonPlan> = {}): Promise<number> {
  validateSegments(input.contentTable);
  const now = Date.now();
  return db.plans.add({
    title: input.title?.trim() || '未命名教案',
    stage: input.stage ?? '初中',
    grade: input.grade,
    className: input.className,
    studentCount: input.studentCount,
    sport: input.sport,
    duration: input.duration ?? 1,
    lessonIndex: input.lessonIndex,
    venue: input.venue,
    equipment: input.equipment,
    objectiveAbility: input.objectiveAbility,
    objectiveHealth: input.objectiveHealth,
    objectiveCharacter: input.objectiveCharacter,
    keyPoint: input.keyPoint,
    difficultPoint: input.difficultPoint,
    contentTable: input.contentTable ?? defaultSegments(),
    contentBlocks: input.contentBlocks,
    teachingMethod: input.teachingMethod,

    learningMethod: input.learningMethod,
    formation: input.formation,
    formationImage: input.formationImage,
    density: input.density,
    heartRate: input.heartRate,
    safety: input.safety,
    reflection: input.reflection,
    tags: input.tags,
    unitId: input.unitId,
    isTemplate: input.isTemplate ?? false,
    source: input.source ?? '本地',
    sourceUrl: input.sourceUrl,
    fetchedAt: input.fetchedAt,
    createdAt: now,
    updatedAt: now,
  } as LessonPlan);
}

export function defaultSegments(): LessonSegment[] {
  return [
    { phase: '准备部分', minutes: 8, content: '' },
    { phase: '基本部分', minutes: 30, content: '' },
    { phase: '结束部分', minutes: 7, content: '' },
  ];
}

/** 旧版纯文本教学过程 → 分段表格（载入内置模板时兜底用） */
export function parseBlocks(text?: string): LessonSegment[] | undefined {
  if (!text?.trim()) return undefined;
  const lines = text.split('\n');
  const out: LessonSegment[] = [];
  let current: LessonSegment | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const head = line.match(/^【(.+?)】\s*(\d+)?\s*[′'分]?/);
    if (head) {
      if (current) out.push(current);
      current = { phase: head[1], minutes: head[2] ? Number(head[2]) : undefined, content: '' };
    } else if (current) {
      current.content = current.content ? `${current.content}\n${line}` : line;
    } else {
      current = { phase: '教学过程', content: line };
    }
  }
  if (current) out.push(current);
  return out.length ? out : undefined;
}

function validateSegments(segments?: LessonSegment[]) {
  if (segments?.some((segment) => segment.minutes !== undefined && (!Number.isFinite(segment.minutes) || segment.minutes <= 0))) throw new Error('分段时长须大于 0 分钟');
}

export async function updatePlan(id: number, patch: Partial<LessonPlan>): Promise<void> {
  validateSegments(patch.contentTable);
  await db.plans.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deletePlan(id: number): Promise<void> {
  await db.plans.delete(id);
  // 解掉课次上的引用，避免悬挂（planId 没建索引，用 filter 全表扫，量级很小）
  const lessons = await db.lessons.filter((l) => l.planId === id).toArray();
  for (const l of lessons) await db.lessons.update(l.id!, { planId: undefined });
}

export async function duplicatePlan(id: number): Promise<number> {
  const src = await db.plans.get(id);
  if (!src) throw new Error('教案不存在');
  const { id: _drop, createdAt: _c, ...rest } = src;
  return createPlan({ ...rest, title: `${src.title}（副本）`, isTemplate: false });
}

/** 另存为模板：复制一份并打上模板标记，原教案不动 */
export async function saveAsTemplate(id: number): Promise<number> {
  const src = await db.plans.get(id);
  if (!src) throw new Error('教案不存在');
  const { id: _drop, createdAt: _c, ...rest } = src;
  const tags = Array.from(new Set([...(src.tags ?? []), '模板']));
  return createPlan({ ...rest, title: `${src.title}（模板）`, tags, isTemplate: true, source: '本地' });
}

/** 从模板新建：清掉模板标记与班级信息，作为新教案 */
export async function createFromTemplate(templateId: number): Promise<number> {
  const src = await db.plans.get(templateId);
  if (!src) throw new Error('模板不存在');
  const { id: _drop, createdAt: _c, ...rest } = src;
  return createPlan({
    ...rest,
    title: src.title.replace(/（模板）$/, ''),
    isTemplate: false,
    className: '',
    reflection: '',
    source: '本地',
  });
}

export async function planMap(): Promise<Map<number, LessonPlan>> {
  const all = await db.plans.toArray();
  return new Map(all.map((p) => [p.id!, p]));
}

/** 把教案挂到某节课次上 */
export async function attachPlanToLesson(lessonId: number, planId: number | null): Promise<void> {
  await db.lessons.update(lessonId, { planId: planId ?? undefined });
}

/** 用课次反推一份教案草稿（上完课顺手存成模板） */
export async function planFromLesson(lesson: Lesson): Promise<number> {
  const unit = lesson.unitId ? await db.units.get(lesson.unitId) : undefined;
  return createPlan({
    title: unit ? `${unit.sport ?? ''}·${unit.name}（课后整理）`.replace(/^·/, '') : '课后整理教案',
    sport: unit?.sport,
    unitId: unit?.id,
    contentTable: [
      {
        phase: '本课记录',
        content: lesson.achievement
          ? `目标达成度 ${lesson.achievement}%\n${lesson.note ?? ''}`.trim()
          : (lesson.note ?? ''),
      },
    ],
    tags: ['课后整理'],
  });
}

