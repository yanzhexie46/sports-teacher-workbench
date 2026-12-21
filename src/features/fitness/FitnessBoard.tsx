import { useEffect, useMemo, useState } from 'react';
import { useScopedQuery as useLiveQuery } from '../../lib/useScopedQuery';
import { SavedInput } from '../../components/SavedInput';
import { AlertTriangle, ClipboardList, Download, Printer, Settings2 } from 'lucide-react';
import { db } from '../../db/db';
import { listStudentsOfClass } from '../../db/repos';
import {
  BODY_ITEMS,
  ENTRY_ITEMS,
  FITNESS_ITEMS,
  LEVEL_TONE,
  bmiLevel,
  bmiOf,
  ensureStandards,
  itemLabel,
  itemUnit,
  levelOf,
  removeTest,
  saveTest,
  testsOfSemester,
  thresholdsFor,
  updateThreshold,
  type Level,
  type Threshold,
} from '../../db/fitness';
import type { Gender, Grade } from '../../db/types';
import { scoreFromThreshold } from '../../db/profile';
import { Badge, Button, Card, Input, Modal, Select, Table, Td, Th } from '../../components/ui';
import { classLabel, todayISO } from '../../lib/format';
import { downloadXlsx } from '../../lib/xlsx';
import { htmlEsc, printDoc } from '../../lib/exporters';

const LEVELS: Level[] = ['优秀', '良好', '及格', '不及格'];

export default function FitnessBoard({ classId, semesterId }: { classId: number; semesterId: number }) {
  const [item, setItem] = useState<string>('50米');
  const [stdOpen, setStdOpen] = useState(false);
  const [inputError, setInputError] = useState('');

  const cls = useLiveQuery(() => db.classes.get(classId), [classId]);
  const roster = useLiveQuery(() => listStudentsOfClass(classId), [classId]);
  const semester = useLiveQuery(() => db.semesters.get(semesterId), [semesterId]);

  const grade = (cls?.grade ?? 7) as Grade;

  const data = useLiveQuery(async () => {
    const tests = await testsOfSemester(semesterId);
    const rows = await listStudentsOfClass(classId);
    const ids = new Set(rows.map((r) => r.student.id!));
    const mine = tests.filter((t) => ids.has(t.studentId));
    const th = new Map<string, Threshold>();
    for (const it of FITNESS_ITEMS) {
      for (const g of ['男', '女'] as Gender[]) {
        const t = await thresholdsFor(it.key, g, grade);
        if (t) th.set(`${it.key}|${g}`, t);
      }
    }
    return { mine, th };
  }, [classId, semesterId, grade]);

  useEffect(() => {
    void ensureStandards();
  }, []);

  const byStudentItem = useMemo(() => {
    const map = new Map<string, number>();
    (data?.mine ?? []).forEach((t) => map.set(`${t.studentId}|${t.item}`, t.value));
    return map;
  }, [data?.mine]);

  const isBody = BODY_ITEMS.some((b) => b.key === item);
  const unit = isBody ? BODY_ITEMS.find((b) => b.key === item)?.unit ?? '' : itemUnit(item);

  function levelFor(studentId: number, gender: Gender): Level | undefined {
    const v = byStudentItem.get(`${studentId}|${item}`);
    if (v === undefined || isBody) return undefined;
    return levelOf(item, v, data?.th.get(`${item}|${gender}`));
  }

  // 各项目平均分/及格率：把不同单位换算成同一把尺子（0–100 分）
  const overview = useMemo(() => {
    const rows = roster ?? [];
    return ENTRY_ITEMS.map((it) => {
      let sum = 0;
      let scored = 0;
      let passed = 0;
      for (const r of rows) {
        const value = byStudentItem.get(`${r.student.id}|${it.key}`);
        const limit = data?.th.get(`${it.key}|${r.student.gender}`);
        if (value === undefined || !limit) continue;
        const s = scoreFromThreshold(value, limit, it.direction);
        sum += s;
        scored += 1;
        if (s >= 60) passed += 1;
      }
      return {
        label: itemLabel(it.key, '男'),
        n: scored,
        total: rows.length,
        avg: scored ? Math.round(sum / scored) : null,
        passRate: scored ? Math.round((passed / scored) * 100) : null,
      };
    });
  }, [roster, byStudentItem, data?.th]);

  const counts = useMemo(() => {    const c: Record<Level, number> = { 优秀: 0, 良好: 0, 及格: 0, 不及格: 0 };
    (roster ?? []).forEach((r) => {
      const lv = levelFor(r.student.id!, r.student.gender);
      if (lv) c[lv] += 1;
    });
    return c;
  }, [roster, byStudentItem, item, data]);

  const fileBase = () => {
    const clsName = cls ? classLabel(cls) : '班级';
    return `体测成绩_${clsName}_${semester?.name ?? ''}`.replace(/[\\/:*?"<>|]/g, '');
  };

  /** 导出 Excel：一张横向成绩表（可供 Excel 统计/打印）+ 一张明细表 */
  function exportExcel() {
    const rows = roster ?? [];
    const items = ENTRY_ITEMS;
    const head = [
      '序号',
      '姓名',
      '性别',
      ...items.map((it) => `${it.key === '耐力' ? '耐力（800/1000 米）' : it.key}（${itemUnit(it.key)}）`),
      'BMI',
    ];
    const matrix = rows.map((r) => {
      const sid = r.student.id!;
      const height = byStudentItem.get(`${sid}|身高`);
      const weight = byStudentItem.get(`${sid}|体重`);
      const bmi = bmiOf(height, weight);
      return [
        r.enrollment.classNo,
        r.student.name,
        r.student.gender,
        ...items.map((it) => byStudentItem.get(`${sid}|${it.key}`) ?? ''),
        bmi ?? '',
      ] as Array<string | number>;
    });

    const detailHead = ['序号', '姓名', '性别', '项目', '成绩', '单位', '等级', '测试日期'];
    const nameOf = new Map(rows.map((r) => [r.student.id!, r]));
    const detail = (data?.mine ?? [])
      .slice()
      .sort((a, b) => a.studentId - b.studentId || a.item.localeCompare(b.item))
      .map((t) => {
        const row = nameOf.get(t.studentId);
        if (!row) return null;
        const s = row.student;
        const body = BODY_ITEMS.find((b) => b.key === t.item);
        const lv = body
          ? ''
          : levelOf(t.item, t.value, data?.th.get(`${t.item}|${s.gender}`)) ?? '';
        return [
          row.enrollment.classNo,
          s.name,
          s.gender,
          t.item,
          t.value,
          body?.unit ?? itemUnit(t.item),
          lv,
          t.testedAt,
        ] as Array<string | number>;
      })
      .filter(Boolean) as Array<Array<string | number>>;

    downloadXlsx(fileBase(), [
      {
        name: '成绩表',
        header: true,
        rows: [head, ...matrix],
        widths: [6, 10, 6, ...items.map(() => 12), 8],
      },
      {
        name: '明细',
        header: true,
        rows: [detailHead, ...detail],
        widths: [8, 10, 6, 12, 8, 8, 8, 12],
      },
    ]);
  }

  /** 打印成绩表：A4 横向，适合直接发给家长/贴班级 */
  function printSheet() {
    const rows = roster ?? [];
    const items = ENTRY_ITEMS;
    const head = [
      '序号',
      '姓名',
      '性别',
      ...items.map(
        (it) => `${itemLabel(it.key, '男').replace(/（.*/, '')}<br/><span style="color:#64748b;font-weight:400">${itemUnit(it.key)}</span>`,
      ),
      'BMI',
    ];
    const body = rows
      .map((r) => {
        const sid = r.student.id!;
        const bmi = bmiOf(byStudentItem.get(`${sid}|身高`), byStudentItem.get(`${sid}|体重`));
        const cells = items
          .map((it) => {
            const v = byStudentItem.get(`${sid}|${it.key}`);
            if (v === undefined) return '<td class="num">—</td>';
            const lv = levelOf(it.key, v, data?.th.get(`${it.key}|${r.student.gender}`));
            const color = lv === '不及格' ? '#dc2626' : '#0f172a';
            return `<td class="num" style="color:${color}">${htmlEsc(v)}</td>`;
          })
          .join('');
        return `<tr><td>${r.enrollment.classNo}</td><td>${htmlEsc(r.student.name)}</td><td>${htmlEsc(
          r.student.gender,
        )}</td>${cells}<td class="num">${bmi ?? '—'}</td></tr>`;
      })
      .join('');

    printDoc(
      fileBase(),
      `<h1>${htmlEsc(cls ? classLabel(cls) : '班级')} · 体质健康测试成绩</h1>
       <div class="meta">${htmlEsc(semester?.name ?? '')} · 共 ${rows.length} 人 · 测试项目 ${items.length} 项</div>
       <table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`,
    );
  }

  const recorded = (roster ?? []).filter((r) => byStudentItem.has(`${r.student.id!}|${item}`)).length;

  // 补差名单：任意一项不及格
  const weakList = useMemo(() => {
    const out: Array<{ name: string; items: string[] }> = [];
    (roster ?? []).forEach((r) => {
      const bad: string[] = [];
      ENTRY_ITEMS.forEach((it) => {
        const v = byStudentItem.get(`${r.student.id!}|${it.key}`);
        if (v === undefined) return;
        const lv = levelOf(it.key, v, data?.th.get(`${it.key}|${r.student.gender}`));
        if (lv === '不及格') bad.push(itemLabel(it.key, r.student.gender));
      });
      if (bad.length) out.push({ name: r.student.name, items: bad });
    });
    return out;
  }, [roster, byStudentItem, data]);

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px]">
            <div className="mb-1 text-xs text-slate-500">录入项目</div>
            <Select value={item} onChange={(e) => setItem(e.target.value)}>
              {ENTRY_ITEMS.map((i) => (
                <option key={i.key} value={i.key}>
                  {i.key === '耐力' ? '耐力（800 / 1000 米）' : i.key === '引体向上' ? '上肢力量 · 引体向上（次）' : i.key === '仰卧起坐' ? '核心力量 · 1 分钟仰卧起坐（次）' : i.key}
                </option>
              ))}
              {BODY_ITEMS.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.key}（{b.unit}）
                </option>
              ))}
            </Select>
          </div>
          <div className="flex-1 text-xs leading-relaxed text-slate-500">
            已录 <span className="font-semibold text-slate-800">{recorded}</span> / {roster?.length ?? 0} 人 ·
            单位 {unit}
            {!isBody ? ' · 录入后自动判等级（按评分表）' : ' · 身高体重用于算 BMI，不判等级'}
          </div>
          {!isBody ? (
            <Button variant="secondary" onClick={() => setStdOpen(true)}>
              <Settings2 size={15} />
              评分表
            </Button>
          ) : null}
          <Button variant="secondary" onClick={exportExcel}>
            <Download size={15} />
            导出 Excel
          </Button>
          <Button variant="secondary" onClick={printSheet}>
            <Printer size={15} />
            打印成绩表
          </Button>
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-800">
          <ClipboardList size={16} className="text-indigo-600" />
          {isBody ? `${item}录入` : itemLabel(item, '男').replace(/（.*/, '') + '成绩录入'}
          <span className="text-xs font-normal text-slate-400">
            边测边填，离开输入框即保存
            {item === '耐力' ? ' · 男生 1000 米、女生 800 米，按用时秒数录入' : ''}
            {item === '引体向上' ? ' · 按完成次数录入' : ''}
            {item === '仰卧起坐' ? ' · 1 分钟完成次数' : ''}
          </span>
        </div>
        {inputError ? <p role="alert" className="px-5 py-2 text-sm text-rose-700">{inputError}</p> : null}
        <Table>
          <thead>
            <tr>
              <Th className="w-16">序号</Th>
              <Th className="w-32">姓名</Th>
              <Th className="w-16">性别</Th>
              <Th className="w-40">成绩（{unit}）</Th>
              {!isBody ? <Th className="w-24">等级</Th> : <Th className="w-32">BMI</Th>}
              <Th className="w-12" />
            </tr>
          </thead>
          <tbody>
            {(roster ?? []).map((r) => {
              const value = byStudentItem.get(`${r.student.id!}|${item}`);
              const lv = levelFor(r.student.id!, r.student.gender);
              const height = byStudentItem.get(`${r.student.id!}|身高`);
              const weight = byStudentItem.get(`${r.student.id!}|体重`);
              const bmi = bmiOf(height, weight);
              const bl = bmiLevel(bmi);
              return (
                <tr key={r.enrollment.id} className="hover:bg-slate-50/70">
                  <Td className="text-slate-400">{r.enrollment.classNo}</Td>
                  <Td className="font-medium text-slate-900">{r.student.name}</Td>
                  <Td className="text-slate-500">{r.student.gender}</Td>
                  <Td>
                    <div className="w-32">
                      <SavedInput
                        key={`${classId}-${semesterId}-${item}-${r.student.id}`}
                        disabled={!data}
                        type="number"
                        step="0.1"
                        defaultValue={value ?? ''}
                        placeholder="—"
                        className="py-1 text-sm"
                        onBlur={async (e) => {
                          const raw = e.target.value.trim();
                          if (raw === '') {
                            if (value !== undefined) void removeTest(semesterId, r.student.id!, item);
                            return;
                          }
                          const num = Number(raw);
                          if (!Number.isFinite(num)) { setInputError('请输入有效数值。'); return; }
                          if (num === value) return;
                          try { await saveTest({
                            semesterId,
                            studentId: r.student.id!,
                            item,
                            value: num,
                            unit,
                            testedAt: todayISO(),
                          }); setInputError(''); } catch (error) { setInputError(error instanceof Error ? error.message : '成绩保存失败。'); }
                        }}
                      />
                    </div>
                  </Td>
                  {!isBody ? (
                    <Td>
                      {lv ? <Badge tone={LEVEL_TONE[lv]}>{lv}</Badge> : <span className="text-slate-300">未测</span>}
                    </Td>
                  ) : (
                    <Td>
                      {bl ? (
                        <Badge tone={bl.tone}>
                          {bmi} · {bl.label}
                        </Badge>
                      ) : (
                        <span className="text-slate-300">缺身高/体重</span>
                      )}
                    </Td>
                  )}
                  <Td>
                    {value !== undefined ? (
                      <button
                        className="rounded p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        title="清除这项成绩"
                        onClick={() => void removeTest(semesterId, r.student.id!, item)}
                      >
                        ×
                      </button>
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-800">本项目等级分布</h2>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {LEVELS.map((lv) => (
              <div key={lv} className="rounded-lg border border-slate-200 px-3 py-2 text-center">
                <div className="text-xs text-slate-400">{lv}</div>
                <div className="mt-1 text-lg font-semibold text-slate-900">{counts[lv]}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            等级按上面选的项目统计，切换项目即可看各项分布。阈值来自评分表，可随时调整。
          </p>
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
            <AlertTriangle size={15} className="text-amber-500" />
            待关注名单（任一项不及格）
          </h2>
          {weakList.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">当前项目没有不及格学生。</p>
          ) : (
            <ul className="mt-3 space-y-1.5 text-sm text-slate-600">
              {weakList.map((w) => (
                <li key={w.name} className="flex items-center justify-between">
                  <span>{w.name}</span>
                  <span className="text-xs text-rose-600">{w.items.join('、')}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-4">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-800">
          <ClipboardList size={16} className="text-slate-400" />
          本班各项目概览
          <span className="ml-1 text-xs font-normal text-slate-400">
            得分按评分表折算成 0–100，方便跨项目比较；只统计已录入的成绩
          </span>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th className="w-40">项目</Th>
                <Th className="w-28">已录</Th>
                <Th className="w-28">平均得分</Th>
                <Th className="w-28">及格率</Th>
                <Th>说明</Th>
              </tr>
            </thead>
            <tbody>
              {overview.map((o) => (
                <tr key={o.label}>
                  <Td className="font-medium text-slate-800">{o.label}</Td>
                  <Td className="text-slate-600">
                    {o.n} / {o.total}
                  </Td>
                  <Td className="text-slate-600">{o.avg === null ? '—' : `${o.avg} 分`}</Td>
                  <Td className="text-slate-600">{o.passRate === null ? '—' : `${o.passRate}%`}</Td>
                  <Td className="text-xs text-slate-400">
                    {o.n === 0
                      ? '还没有成绩'
                      : o.avg !== null && o.avg < 60
                        ? '整体偏弱，建议先安排针对性练习'
                        : o.passRate !== null && o.passRate < 80
                          ? '有学生未及格，见下方待关注名单'
                          : ''}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Card>

      {stdOpen ? (
        <StandardModal item={item} grade={grade} onClose={() => setStdOpen(false)} />
      ) : null}
    </div>
  );
}

function StandardModal({ item, grade, onClose }: { item: string; grade: Grade; onClose: () => void }) {
  const [rows, setRows] = useState<Array<{ gender: Gender; grade: Grade; t: Threshold }>>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void (async () => {
      const next: Array<{ gender: Gender; grade: Grade; t: Threshold }> = [];
      for (const gender of ['男', '女'] as Gender[]) {
        for (const g of [7, 8, 9] as Grade[]) {
          const t = await thresholdsFor(item, gender, g);
          next.push({
            gender,
            grade: g,
            t: t ?? { pass: 0, good: 0, excellent: 0 },
          });
        }
      }
      setRows(next);
    })();
  }, [item]);

  async function save() {
    setSaving(true);
    try {
      for (const r of rows) await updateThreshold(item, r.gender, r.grade, r.t);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      title={`评分表 · ${item}`}
      description={`当前班级为 ${grade} 年级；三列分别是及格线、良好线、优秀线，越小越好的项目（50 米、耐力）按反向判等级`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button onClick={save} disabled={saving}>
            保存
          </Button>
        </>
      }
    >
      <Table>
        <thead>
          <tr>
            <Th className="w-20">性别</Th>
            <Th className="w-20">年级</Th>
            <Th>及格</Th>
            <Th>良好</Th>
            <Th>优秀</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.gender}-${r.grade}`}>
              <Td>{r.gender}</Td>
              <Td>{r.grade} 年级</Td>
              {(['pass', 'good', 'excellent'] as const).map((k) => (
                <Td key={k}>
                  <Input
                    type="number"
                    step="0.1"
                    value={r.t[k]}
                    className="w-24 py-1 text-sm"
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      const next = [...rows];
                      next[i] = { ...r, t: { ...r.t, [k]: v } };
                      setRows(next);
                    }}
                  />
                </Td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
    </Modal>
  );
}

