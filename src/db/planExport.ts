/**
 * 把一篇教案排成「学校检查用」的表格稿：
 * - Word（.docx）：一页 A4，抬头信息表 + 目标表 + 重点难点 + 分段表 + 教法学法 + 队形 + 负荷 + 安全 + 反思
 * - 打印：同一版式，用 HTML 表格输出，浏览器打印/另存 PDF
 */

import type { DocBlock } from '../lib/docx';
import type { LessonPlan } from './types';
import { gradeLabel } from '../lib/format';

const NEED = '　'; // 全角空格占位，保证空行也有下划线可手写

/** 去掉目标文本里重复的「运动能力：」前缀（表头已经写了维度名） */
function stripLabel(text: string | undefined, label: string): string {
  const t = (text ?? '').trim();
  if (!t) return NEED;
  return t.replace(new RegExp(`^${label}[：:]\\s*`), '').trim() || NEED;
}

function segRows(plan: LessonPlan): string[][] {
  const rows = plan.contentTable?.length
    ? plan.contentTable
    : plan.contentBlocks
      ? [{ phase: '教学过程', minutes: Number(plan.duration) || 45, content: plan.contentBlocks }]
      : [];
  if (!rows.length) {
    return [
      ['准备部分', '8', NEED],
      ['基本部分', '30', NEED],
      ['结束部分', '7', NEED],
    ];
  }
  return rows.map((s) => [s.phase || '', s.minutes ? String(s.minutes) : '', s.content || NEED]);
}

function infoRows(plan: LessonPlan): string[][] {
  return [
    ['课题', plan.title || NEED, '学段', plan.stage || '初中'],
    ['年级', plan.grade ? gradeLabel(plan.grade) : NEED, '班级', plan.className || NEED],
    ['人数', plan.studentCount ? `${plan.studentCount} 人` : NEED, '课时', `${plan.duration || 1} 课时`],
    ['场地', plan.venue || NEED, '器材', plan.equipment || NEED],
  ];
}

/** 打印时的版式：整篇教案压在一页 A4 内，字体小一点，边距紧一点 */
export const PLAN_PRINT_CSS = `
  .plan { font-size: 11.5px; }
  .plan h1 { font-size: 20px; text-align: center; margin: 0 0 10px; letter-spacing: .08em; }
  .plan h2 { font-size: 13px; margin: 10px 0 4px; border-left: 3px solid #4f46e5; padding-left: 6px; }
  .plan table.t { margin-bottom: 6px; font-size: 11.5px; }
  .plan table.t th, .plan table.t td { border: 1px solid #94a3b8; padding: 4px 6px; vertical-align: top; }
  .plan table.t th.k { background: #f1f5f9; width: 68px; font-weight: 600; white-space: nowrap; }
  .plan table.t td.c { text-align: center; white-space: nowrap; }
  .plan table.t td.v { line-height: 1.6; }
  .plan p.body { margin: 0 0 6px; line-height: 1.7; min-height: 22px; border-bottom: 1px dotted #cbd5e1; }
  .plan .fig { text-align: center; margin: 4px 0 8px; }
  .plan .fig img { max-height: 120px; max-width: 100%; }
  .plan .sign { margin-top: 14px; font-size: 11px; color: #475569; }
  @media print {
    body { margin: 8mm 10mm; }
    .plan table.t { break-inside: auto; }
    .plan h2 { break-after: avoid; }
  }
`;

export function planBlocks(plan: LessonPlan): DocBlock[] {
  const blocks: DocBlock[] = [
    { type: 'title', text: '体育与健康课教案' },
    { type: 'h2', text: '基本信息' },
    { type: 'table', rows: infoRows(plan), widths: [1, 4, 1, 3], header: false, align: 'left' },

    { type: 'h2', text: '学习目标（2022 课标核心素养）' },
    {
      type: 'table',
      rows: [
        ['运动能力', stripLabel(plan.objectiveAbility, '运动能力')],
        ['健康行为', stripLabel(plan.objectiveHealth, '健康行为')],
        ['体育品德', stripLabel(plan.objectiveCharacter, '体育品德')],
      ],
      widths: [1.4, 8],
      header: false,
      align: 'left',
    },

    { type: 'h2', text: '教学重点与难点' },
    {
      type: 'table',
      rows: [
        ['教学重点', plan.keyPoint || NEED],
        ['教学难点', plan.difficultPoint || NEED],
      ],
      widths: [1.4, 8],
      header: false,
      align: 'left',
    },

    { type: 'h2', text: '教学内容与时间分配' },
    {
      type: 'table',
      rows: [['阶段', '时长(分)', '教学内容、教法与组织'], ...segRows(plan)],
      widths: [1.4, 0.9, 7.5],
      align: 'left',
    },

    { type: 'h2', text: '教法与学法' },
    {
      type: 'table',
      rows: [
        ['教法', plan.teachingMethod || NEED],
        ['学法', plan.learningMethod || NEED],
      ],
      widths: [1.4, 8],
      header: false,
      align: 'left',
    },

    { type: 'h2', text: '组织队形' },
    { type: 'p', text: plan.formation || NEED },

    { type: 'h2', text: '预计练习密度与平均心率' },
    {
      type: 'table',
      rows: [
        ['练习密度', plan.density || '群体 ≥75% / 个体 ≥50%', '平均心率', plan.heartRate || '140–160 次/分'],
      ],
      widths: [1.2, 3.2, 1.2, 3.2],
      header: false,
      align: 'left',
    },

    { type: 'h2', text: '安全提示' },
    { type: 'p', text: plan.safety || NEED },

    { type: 'h2', text: '课后反思' },
    { type: 'p', text: plan.reflection || NEED },
    { type: 'p', text: '' },
    { type: 'p', text: '授课教师：____________　　日期：____________　　指导教师签字：____________' },
  ];
  return blocks;
}

export function planFileName(plan: LessonPlan): string {
  const name = `${plan.title || '教案'}_${plan.className || (plan.grade ? gradeLabel(plan.grade) : '通用')}`;
  return name.replace(/[\\/:*?"<>|]/g, '_');
}

function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br/>');
}

/** A4 打印版：一张纸装下一篇教案，样式内联，交给 printDoc 使用 */
export function planHtml(plan: LessonPlan): string {
  const info = infoRows(plan)
    .map(
      (row) =>
        `<tr>${row
          .map((c, i) =>
            i % 2 === 0
              ? `<th class="k">${esc(c)}</th>`
              : `<td class="v">${esc(c)}</td>`,
          )
          .join('')}</tr>`,
    )
    .join('');

  const goals = [
    ['运动能力', plan.objectiveAbility],
    ['健康行为', plan.objectiveHealth],
    ['体育品德', plan.objectiveCharacter],
  ]
    .map(
      ([k, v]) =>
        `<tr><th class="k">${k}</th><td class="v">${esc(stripLabel(String(v ?? ''), String(k)))}</td></tr>`,
    )
    .join('');

  const segs = segRows(plan)
    .map(
      ([phase, minutes, content]) =>
        `<tr><td class="c">${esc(phase)}</td><td class="c">${esc(minutes)}</td><td class="v">${esc(content)}</td></tr>`,
    )
    .join('');

  return `
<div class="plan">
  <h1>体育与健康课教案</h1>
  <table class="t">
    <tbody>${info}</tbody>
  </table>
  <h2>学习目标（2022 课标核心素养）</h2>
  <table class="t"><tbody>${goals}</tbody></table>
  <h2>教学重点与难点</h2>
  <table class="t"><tbody>
    <tr><th class="k">教学重点</th><td class="v">${esc(plan.keyPoint || NEED)}</td></tr>
    <tr><th class="k">教学难点</th><td class="v">${esc(plan.difficultPoint || NEED)}</td></tr>
  </tbody></table>
  <h2>教学内容与时间分配</h2>
  <table class="t">
    <thead><tr><th style="width:70px">阶段</th><th style="width:56px">时长(分)</th><th>教学内容、教法与组织</th></tr></thead>
    <tbody>${segs}</tbody>
  </table>
  <h2>教法与学法</h2>
  <table class="t"><tbody>
    <tr><th class="k">教法</th><td class="v">${esc(plan.teachingMethod || NEED)}</td></tr>
    <tr><th class="k">学法</th><td class="v">${esc(plan.learningMethod || NEED)}</td></tr>
  </tbody></table>
  <h2>组织队形</h2>
  <p class="body">${esc(plan.formation || NEED)}</p>
  ${plan.formationImage ? `<div class="fig"><img src="${plan.formationImage}" alt="组织队形简图"/></div>` : ''}
  <h2>预计练习密度与平均心率</h2>
  <table class="t"><tbody><tr>
    <th class="k">练习密度</th><td class="v">${esc(plan.density || '群体 ≥75% / 个体 ≥50%')}</td>
    <th class="k">平均心率</th><td class="v">${esc(plan.heartRate || '140–160 次/分')}</td>
  </tr></tbody></table>
  <h2>安全提示</h2>
  <p class="body">${esc(plan.safety || NEED)}</p>
  <h2>课后反思</h2>
  <p class="body">${esc(plan.reflection || NEED)}</p>
  <p class="sign">授课教师：____________　　日期：____________　　指导教师签字：____________</p>
</div>`;
}

