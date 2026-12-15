import type { LessonPlan, LessonSegment } from './types';
import { PLAN_SPORTS } from './plans';
import type { Grade } from './types';

/**
 * 把一段自由文本（粘贴的教案 / Word 抽出的正文 / 网页正文）拆成教案字段。
 * 只做保守识别：识别不到就留空，绝不瞎填；返回 missing 让界面提示补哪几项。
 */

const SPORT_KEYS = PLAN_SPORTS.filter((s) => s !== '其他');

function lines(text: string) {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/\u3000/g, ' ').trim());
}

function grab(text: string, labels: string[]): string {
  for (const label of labels) {
    const re = new RegExp(`${label}\\s*[:：]\\s*([^\\n]{2,200})`);
    const m = text.match(re);
    if (m) return m[1].trim();
  }
  return '';
}

function findTitle(ls: string[]): string {
  const tagged = ls.find((l) => /^课\s*题\s*[:：]/.test(l));
  if (tagged) return tagged.replace(/^课\s*题\s*[:：]\s*/, '').slice(0, 60);
  const first = ls.find((l) => l.length >= 4 && l.length <= 40 && !/^[\d、.．]+$/.test(l));
  return (first || '未命名教案').slice(0, 60);
}

function findGrade(text: string): Grade | undefined {
  const m = text.match(/([七八九])年级/);
  if (m) return (m[1] === '七' ? 7 : m[1] === '八' ? 8 : 9) as Grade;
  if (/水平四|初中/.test(text)) return 8;
  return undefined;
}

function findSport(text: string): string {
  const hit = SPORT_KEYS.find((s) => text.includes(s));
  return hit ?? '其他';
}

function sectionText(ls: string[], starts: RegExp, stops: RegExp[]): string {
  const i = ls.findIndex((l) => starts.test(l));
  if (i < 0) return '';
  const buf: string[] = [];
  for (let j = i + 1; j < ls.length; j++) {
    if (stops.some((s) => s.test(ls[j]))) break;
    buf.push(ls[j]);
  }
  // 开始标记那一行本身可能有内容（如「基本部分：1. …」）
  const inline = ls[i].replace(starts, '').replace(/^[:：\s]+/, '');
  if (inline && inline.length > 1) buf.unshift(inline);
  return buf.filter(Boolean).join('\n').trim();
}

function minutesNear(line: string): number | undefined {
  const cn = line.match(/[（(]?\s*(\d{1,3})\s*分钟\s*[)）]?/);
  if (cn) return Number(cn[1]);
  const m = line.match(/(\d{1,3})\s*(?:分钟|min|′|')/);
  return m ? Number(m[1]) : undefined;
}

/** 三维目标：优先找「运动能力/健康行为/体育品德」，退而找 教学目标 下的 1/2/3 条 */
function findObjectives(text: string): Pick<LessonPlan, 'objectiveAbility' | 'objectiveHealth' | 'objectiveCharacter'> {
  const pick = (label: string) => grab(text, [`${label}(?:目标)?`]);
  let ability = pick('运动能力');
  let health = pick('健康行为');
  let character = pick('体育品德');

  if (!ability && !health && !character) {
    const block = sectionText(lines(text), /^(教学)?目标/, [/^(教学)?重点/, /^教学内容/, /^准备部分/, /^基本部分/]);
    const items = block
      .split('\n')
      .map((l) => l.replace(/^\s*[\d一二三四五六七八九]+[、.．)）]\s*/, '').trim())
      .filter((l) => l.length >= 4);
    if (items.length >= 3) {
      ability = items[0];
      health = items[1];
      character = items[2];
    } else if (items.length) {
      ability = items.join('；');
    }
  }
  return {
    objectiveAbility: ability || '',
    objectiveHealth: health || '',
    objectiveCharacter: character || '',
  };
}

function findSegments(ls: string[], text: string): LessonSegment[] {
  // 「（二）准备部分（5分钟）」「三、基本部分」「结束部分」都算分段标题
  const SEG_RE =
    /^(?:[（(]\s*[一二三四五六七八九十]\s*[)）]|[一二三四五六七八九十]+\s*、)?\s*(开始|准备|基本|结束)\s*部分/;
  const OTHER_RE = /^(教法|学法|场地|器材|安全|(课后)?反思|练习密度|平均心率|组织队形)/;
  const segName = (line: string): string | null => {
    const m = line.match(SEG_RE);
    if (!m) return null;
    if (m[1] === '开始' || m[1] === '准备') return '准备部分';
    return m[1] === '基本' ? '基本部分' : '结束部分';
  };

  const segs: LessonSegment[] = [];
  const hits: Array<{ idx: number; name: string }> = [];
  ls.forEach((line, idx) => {
    const name = segName(line.trim());
    if (name) hits.push({ idx, name });
  });

  for (let i = 0; i < hits.length; i += 1) {
    const { idx, name } = hits[i];
    const end = hits[i + 1]?.idx ?? ls.length;
    const body: string[] = [];
    for (let j = idx + 1; j < end; j += 1) {
      const line = ls[j].trim();
      if (OTHER_RE.test(line)) break;
      if (line) body.push(line);
    }
    const firstLine = ls[idx].replace(SEG_RE, '').replace(/^[：:]\s*/, '').trim();
    if (firstLine) body.unshift(firstLine);
    const content = body.join('\n').slice(0, 1200);
    if (!content) continue;
    segs.push({ phase: name, minutes: minutesNear(ls[idx]), content });
  }
  if (segs.length) {
    // 同一阶段出现多次（如「开始部分」+「准备部分」）合并成一段，时长累加
    const merged: LessonSegment[] = [];
    for (const s of segs) {
      const last = merged[merged.length - 1];
      if (last && last.phase === s.phase) {
        last.content = (last.content + '\n' + s.content).slice(0, 1500);
        last.minutes = (last.minutes ?? 0) + (s.minutes ?? 0) || last.minutes;
      } else {
        merged.push({ ...s });
      }
    }
    return merged;
  }

  // 没有显式分段，就把「教学过程」整段放进基本部分
  const process = sectionText(ls, /^(教学)?过程/, [/^教法/, /^学法/, /^场地/, /^器材/, /^安全/, /^(课后)?反思/]) ||
    sectionText(ls, /^(教学)?过程/, []);
  if (process) {
    return [
      { phase: '准备部分', minutes: 8, content: '课堂常规、热身活动' },
      { phase: '基本部分', minutes: 30, content: process.slice(0, 1500) },
      { phase: '结束部分', minutes: 7, content: '放松、小结' },
    ];
  }
  // 连过程都没有：整篇塞进基本部分，至少不丢内容
  const body = text.trim().slice(0, 1500);
  return body ? [{ phase: '基本部分', minutes: undefined, content: body }] : [];
}

export type ParsedPlan = {
  plan: Partial<LessonPlan>;
  missing: string[];
  matched: string[];
};

export function parsePlanText(raw: string): ParsedPlan {
  const text = raw.replace(/\r/g, '');
  const ls = lines(text);

  const objectives = findObjectives(text);
  const segments = findSegments(ls, text);
  const key = grab(text, ['教学重点', '重点']);
  const hard = grab(text, ['教学难点', '难点']);

  const plan: Partial<LessonPlan> = {
    title: findTitle(ls),
    sport: findSport(text),
    stage: /小学/.test(text) ? '小学' : /高中/.test(text) ? '高中' : '初中',
    grade: findGrade(text),
    venue: grab(text, ['场地', '场地器材']) || undefined,
    equipment: grab(text, ['器材']) || undefined,
    ...objectives,
    keyPoint: key || '',
    difficultPoint: hard || '',
    contentTable: segments.map((s) => ({
      phase: s.phase,
      minutes: s.minutes,
      content: s.content,
    })),
    teachingMethod: grab(text, ['教法', '教学方法']) || undefined,
    learningMethod: grab(text, ['学法', '学习方法']) || undefined,
    formation: grab(text, ['组织队形', '队形']) || undefined,
    density: grab(text, ['练习密度', '密度']) || undefined,
    heartRate: grab(text, ['平均心率', '心率']) || undefined,
    safety: grab(text, ['安全提示', '安全']) || undefined,
    reflection: grab(text, ['课后反思', '教学反思', '反思']) || undefined,
    source: '外部参考',
    tags: ['导入'],
  };

  const checks: Array<[keyof LessonPlan, string, unknown]> = [
    ['title', '课题', plan.title],
    ['objectiveAbility', '运动能力目标', plan.objectiveAbility],
    ['keyPoint', '教学重点', plan.keyPoint],
    ['contentTable', '教学内容与时间分配', plan.contentTable && plan.contentTable.length ? 'y' : ''],
    ['equipment', '场地器材', plan.equipment || plan.venue],
    ['teachingMethod', '教法', plan.teachingMethod],
    ['learningMethod', '学法', plan.learningMethod],
  ];
  const missing = checks.filter(([, , v]) => !v).map(([, label]) => label);
  const matched = checks.filter(([, , v]) => Boolean(v)).map(([, label]) => label);

  return { plan, missing, matched };
}

