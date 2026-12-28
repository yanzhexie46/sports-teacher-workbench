import { Link, useParams } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, GraduationCap } from 'lucide-react';
import { db } from '../db/db';
import { getStudentHistory } from '../db/repos';
import { RATING_FIELDS, listStudentObservations, obsAverage, obsLevel } from '../db/behavior';
import {
  FITNESS_ITEMS,
  itemLabel,
  levelOf,
  studentTests,
  thresholdsFor,
  type Threshold,
} from '../db/fitness';
import type { Grade } from '../db/types';
import { meetHistoryOfStudent } from '../db/meets';
import { DIMENSIONS, profileOfStudent, scoreFromThreshold, scoreLabel, scoreTone } from '../db/profile';
import RadarChart from '../components/RadarChart';
import { TrendChart } from '../components/TrendChart';
import { Badge, Card, PageHeader, Select, Table, Td, Th } from '../components/ui';
import { classLabel } from '../lib/format';

const PROFILE_TABS = [
  ['overview', '就读履历'],
  ['performance', '体测与成绩'],
  ['classroom', '课堂表现'],
] as const;
type ProfileTab = (typeof PROFILE_TABS)[number][0];

export default function StudentDetail() {
  const { id } = useParams();
  const studentId = Number(id);
  const [profileTab, setProfileTab] = useState<ProfileTab>('overview');
  const student = useLiveQuery(
    () => (Number.isFinite(studentId) ? db.students.get(studentId) : undefined),
    [studentId],
  );
  const history = useLiveQuery(
    () => (Number.isFinite(studentId) ? getStudentHistory(studentId) : Promise.resolve([])),
    [studentId],
  );

  const behaviors = useLiveQuery(
    () => (Number.isFinite(studentId) ? listStudentObservations(studentId) : Promise.resolve([])),
    [studentId],
  );

  const profile = useLiveQuery(
    () => (Number.isFinite(studentId) ? profileOfStudent(studentId) : undefined),
    [studentId, behaviors?.length],
  );

  /** 班级平均：同班同学各维度的平均值，用于和本人对比 */
  const classAvg = useLiveQuery(async () => {
    if (!Number.isFinite(studentId)) return undefined;
    const currentYear = await db.years.filter((y) => y.isCurrent).first();
    if (!currentYear) return undefined;
    const enr = await db.enrollments.where('studentId').equals(studentId).toArray();
    let classId: number | undefined;
    for (const e of enr) {
      const c = await db.classes.get(e.classId);
      if (c && c.yearId === currentYear.id) {
        classId = c.id;
        break;
      }
    }
    if (!classId) return undefined;
    const mates = (await db.enrollments.where('classId').equals(classId).toArray()).filter(
      (e) => e.studentId !== studentId && e.status !== '转出',
    );
    if (!mates.length) return undefined;
    const sums = new Map<string, { sum: number; n: number }>();
    for (const e of mates.slice(0, 60)) {
      const p = await profileOfStudent(e.studentId);
      if (!p) continue;
      for (const d of p.dims) {
        if (typeof d.score !== 'number') continue;
        const s = sums.get(d.key) ?? { sum: 0, n: 0 };
        s.sum += d.score;
        s.n += 1;
        sums.set(d.key, s);
      }
    }
    const out: Record<string, number> = {};
    sums.forEach((v, k) => {
      if (v.n) out[k] = Math.round(v.sum / v.n);
    });
    return Object.keys(out).length ? out : undefined;
  }, [studentId]);

  const fitnessRows = useLiveQuery(async () => {
    if (!Number.isFinite(studentId)) return { rows: [], th: new Map<string, Threshold>() };
    const list = await studentTests(studentId);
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
      const latest = [...enr].sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))[0];
      const cls = latest ? await db.classes.get(latest.classId) : undefined;
      grade = (cls?.grade ?? 7) as Grade;
    }
    const th = new Map<string, Threshold>();
    for (const item of new Set(list.map((t) => t.test.item))) {
      if (!FITNESS_ITEMS.some((i) => i.key === item)) continue;
      const t = await thresholdsFor(item, student?.gender ?? '男', grade);
      if (t) th.set(item, t);
    }
    return { rows: list, th };
  }, [studentId, student?.gender]);

  // 按项目汇总历次得分，用于趋势线（同一学期多次测试取最后一次）
  const trends = useMemo(() => {
    const rows = fitnessRows?.rows ?? [];
    const th = fitnessRows?.th;
    type Cell = { label: string; order: string; value: number; score: number };
    const byItem = new Map<string, Cell[]>();
    for (const { test, semester } of rows) {
      const meta = FITNESS_ITEMS.find((i) => i.key === test.item);
      const limit = th?.get(test.item);
      if (!meta || !limit || !semester) continue;
      const score = Math.round(scoreFromThreshold(test.value, limit, meta.direction));
      const label = `${semester.startDate.slice(0, 4)}${semester.name === '上学期' ? '上' : '下'}`;
      const arr = byItem.get(test.item) ?? [];
      const cell: Cell = { label, order: semester.startDate, value: test.value, score };
      const idx = arr.findIndex((c) => c.label === label);
      if (idx >= 0) arr[idx] = cell;
      else arr.push(cell);
      byItem.set(test.item, arr);
    }
    const order = (key: string) => FITNESS_ITEMS.findIndex((i) => i.key === key);
    return [...byItem.keys()]
      .sort((a, b) => order(a) - order(b))
      .map((item) => {
        const cells = [...(byItem.get(item) ?? [])].sort((a, b) => a.order.localeCompare(b.order));
        return {
          item,
          label: itemLabel(item, student?.gender ?? '男'),
          points: cells.map((c) => ({ label: c.label, value: c.score })),
        };
      });
  }, [fitnessRows, student?.gender]);
  // 体测成绩转成「项目 × 测试时间」的对照表
  const pivot = useMemo(() => {
    const rows = fitnessRows?.rows ?? [];
    const dates = [...new Set(rows.map((r) => r.semester ? `${r.semester.startDate} ${r.semester.name}` : `学期${r.test.semesterId}`).filter(Boolean))].sort();
    const orderOf = (key: string) => {
      const i = FITNESS_ITEMS.findIndex((x) => x.key === key);
      return i < 0 ? 99 : i;
    };
    const items = [...new Set(rows.map((r) => r.test.item))].sort((a, b) => orderOf(a) - orderOf(b));
    const cells = new Map<string, Map<string, { value: number; unit: string }>>();
    for (const { test, semester } of rows) {
      const column = semester ? `${semester.startDate} ${semester.name}` : `学期${test.semesterId}`;
      const m = cells.get(test.item) ?? new Map();
      m.set(column, { value: test.value, unit: test.unit });
      cells.set(test.item, m);
    }
    return { dates, items, cells };
  }, [fitnessRows]);

  // 运动会成绩转成「项目 × 运动会」的对照表
  const meetHistory = useLiveQuery(
    () => (Number.isFinite(studentId) ? meetHistoryOfStudent(studentId) : Promise.resolve([])),
    [studentId],
  );
  const meetPivot = useMemo(() => {
    const rows = meetHistory ?? [];
    const cols = [...new Set(rows.map((r) => `${r.date}|${r.meetName}`))].sort();
    const items = [...new Set(rows.map((r) => `${r.eventName}|${r.group}`))];
    const cells = new Map<string, Map<string, { result?: string; note: string }>>();
    for (const r of rows) {
      const key = `${r.eventName}|${r.group}`;
      const m = cells.get(key) ?? new Map();
      m.set(`${r.date}|${r.meetName}`, { result: r.result, note: r.note });
      cells.set(key, m);
    }
    return {
      cols: cols.map((c) => {
        const [date, name] = c.split('|');
        return { key: c, date, name };
      }),
      items,
      cells,
    };
  }, [meetHistory]);

  const [trendItem, setTrendItem] = useState('');
  const activeTrend = trends.find((t) => t.item === trendItem) ?? trends[0];
  // 只做一句小标注：和上一学期比是涨还是掉
  const trendDelta = (() => {
    const pts = activeTrend?.points ?? [];
    if (pts.length < 2) return null;
    const last = pts[pts.length - 1].value;
    const prev = pts[pts.length - 2].value;
    if (last == null || prev == null) return null;
    const diff = last - prev;
    if (diff === 0) return '与上一学期持平';
    return `较上一学期 ${diff > 0 ? '+' : ''}${diff} 分`;
  })();

  if (!student) {
    return (
      <div>
        <PageHeader title="学生档案" />
        <Card className="p-8 text-sm text-slate-500">学生不存在或已被删除。</Card>
      </div>
    );
  }

  return (
    <div>
      <Link
        to="/settings/students"
        className="mb-3 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600"
      >
        <ArrowLeft size={15} />
        返回学生名册
      </Link>
      <PageHeader
        title={student.name}
        description={`${student.gender} · 学号 ${student.schoolNo || '未填写'}`}
      />

      <div className="mb-4 flex flex-wrap gap-1 border-b border-slate-200" role="tablist" aria-label="学生档案内容">
        {PROFILE_TABS.map(([key, label], index) => (
          <button key={key} id={`student-tab-${key}`} type="button" role="tab" aria-controls={`student-panel-${key}`} aria-selected={profileTab === key} tabIndex={profileTab === key ? 0 : -1}
            onKeyDown={(event) => {
              let nextIndex = index;
              if (event.key === 'ArrowRight') nextIndex = (index + 1) % PROFILE_TABS.length;
              else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + PROFILE_TABS.length) % PROFILE_TABS.length;
              else if (event.key === 'Home') nextIndex = 0;
              else if (event.key === 'End') nextIndex = PROFILE_TABS.length - 1;
              else return;
              event.preventDefault();
              setProfileTab(PROFILE_TABS[nextIndex][0]);
              event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
            }}
            onClick={() => setProfileTab(key)}
            className={profileTab === key ? 'border-b-2 border-indigo-600 px-4 py-2 text-sm font-medium text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500' : 'border-b-2 border-transparent px-4 py-2 text-sm text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500'}>
            {label}
          </button>
        ))}
      </div>

      {profileTab === 'overview' ? <Card id="student-panel-overview" className="p-5" role="tabpanel" aria-labelledby="student-tab-overview" tabIndex={0}>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
            <GraduationCap size={16} className="text-slate-400" />
            就读履历
          </h2>
          {(history ?? []).length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">暂无就读记录</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {(history ?? []).map((h, index) => (
                <li
                  key={h.enrollment.id ?? index}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm"
                >
                  <div>
                    <div className="font-medium text-slate-800">
                      {h.class ? classLabel(h.class) : '未知班级'}
                    </div>
                    <div className="text-xs text-slate-400">
                      {h.year?.name ?? '—'} · {h.enrollment.classNo} 号 · 自 {h.enrollment.joinedAt}
                    </div>
                  </div>
                  <Badge tone={h.enrollment.status === '在读' ? 'green' : 'amber'}>
                    {h.enrollment.status}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          {student.specialNote ? <div className="mt-4 border-t border-slate-100 pt-3 text-sm"><span className="text-slate-500">教师备注：</span><span className="text-slate-700">{student.specialNote}</span></div> : null}
        </Card>
      : null}

      {profileTab === 'performance' ? <div id="student-panel-performance" className="space-y-4" role="tabpanel" aria-labelledby="student-tab-performance" tabIndex={0}>
      <Card className="mt-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-800">体测成绩</h2>
          <span className="text-xs text-slate-400">按测试时间从左到右排列，同一行对比同一项目的变化</span>
        </div>
        {(fitnessRows?.rows ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-slate-400">
            还没有体测数据。在「体测与素质」按项目录入后，这里会按测试时间排成一张对照表。
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th className="w-36">项目</Th>
                  {pivot.dates.map((d) => (
                    <Th key={d} className="min-w-[110px] text-center">
                      {d}
                    </Th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pivot.items.map((item) => (
                  <tr key={item}>
                    <Td className="text-slate-700">{itemLabel(item, student.gender)}</Td>
                    {pivot.dates.map((d) => {
                      const cell = pivot.cells.get(item)?.get(d);
                      if (!cell) {
                        return (
                          <Td key={d} className="text-center text-slate-300">
                            —
                          </Td>
                        );
                      }
                      const lv = FITNESS_ITEMS.some((i) => i.key === item)
                        ? levelOf(item, cell.value, fitnessRows?.th.get(item))
                        : undefined;
                      return (
                        <Td key={d} className="text-center">
                          <div className="font-medium text-slate-800">
                            {cell.value}
                            <span className="ml-0.5 text-xs font-normal text-slate-400">{cell.unit}</span>
                          </div>
                          {lv ? (
                            <div className={`text-xs ${lv === '不及格' ? 'text-rose-600' : 'text-slate-400'}`}>{lv}</div>
                          ) : null}
                        </Td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}

        <div className="mt-6 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-800">运动会成绩</h3>
            <span className="text-xs text-slate-400">按运动会时间从左到右排列，成绩下方是名次与积分</span>
          </div>
          {meetPivot.items.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">
              还没有运动会成绩。在「校运会 → 成绩与积分」录入后，这里会自动出现。
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    <Th className="w-40">项目</Th>
                    {meetPivot.cols.map((c) => (
                      <Th key={c.key} className="min-w-[120px] text-center">
                        <div>{c.date}</div>
                        <div className="text-[11px] font-normal text-slate-400">{c.name}</div>
                      </Th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {meetPivot.items.map((item) => {
                    const [name, group] = item.split('|');
                    return (
                      <tr key={item}>
                        <Td className="text-slate-700">
                          {name}
                          <span className="ml-1 text-xs text-slate-400">{group}</span>
                        </Td>
                        {meetPivot.cols.map((c) => {
                          const cell = meetPivot.cells.get(item)?.get(c.key);
                          if (!cell) {
                            return (
                              <Td key={c.key} className="text-center text-slate-300">
                                —
                              </Td>
                            );
                          }
                          return (
                            <Td key={c.key} className="text-center">
                              <div className="font-medium text-slate-800">{cell.result || '—'}</div>
                              {cell.note ? <div className="text-xs text-slate-400">{cell.note}</div> : null}
                            </Td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          )}
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">体育素质多维评价</h2>
            <p className="mt-1 text-xs text-slate-500">
              7 个体能维度来自体测成绩（按评分表折算 0–100 分），技能维度来自课堂技能评分。
              {profile ? `已采集 ${profile.measured}/${DIMENSIONS.length} 项。` : ''}
            </p>
          </div>
          {profile && profile.measured >= 3 ? (
            <div className="flex flex-wrap gap-2">
              {profile.strengths.map((d) => (
                <Badge key={`s-${d.key}`} tone="green">
                  强项 · {d.label} {d.score}
                </Badge>
              ))}
              {profile.gaps.length ? (
                profile.gaps.map((d) => (
                  <Badge key={`g-${d.key}`} tone="rose">
                    待提升 · {d.label} {d.score}
                  </Badge>
                ))
              ) : (
                <Badge tone="slate">无明显短板</Badge>
              )}
            </div>
          ) : null}
        </div>

        {!profile || profile.measured === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            还没有可用的评分数据。先在「体测与素质」录入成绩（至少 3 项才会出雷达图），课堂技能评分会自动并入。
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 min-w-0 gap-6 lg:grid-cols-[340px,1fr]">
            <div className="flex min-w-0 max-w-full items-center justify-center rounded-lg bg-slate-50/60 p-2">
              <RadarChart
                points={DIMENSIONS.map((d) => ({
                  label: d.label,
                  value: profile.dims.find((x) => x.key === d.key)?.score ?? null,
                }))}
                compare={classAvg ? DIMENSIONS.map((d) => classAvg[d.key] ?? null) : undefined}
                compareLabel="班级平均"
              />
            </div>

            <div className="min-w-0 overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    <Th className="w-28">维度</Th>
                    <Th>分数</Th>
                    <Th className="w-40">水平</Th>
                    <Th>原始成绩</Th>
                  </tr>
                </thead>
                <tbody>
                  {DIMENSIONS.map((def) => {
                    const d = profile.dims.find((x) => x.key === def.key);
                    return (
                      <tr key={def.key}>
                        <Td className="font-medium text-slate-800">{def.label}</Td>
                        <Td>
                          {typeof d?.score === 'number' ? (
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-indigo-500"
                                  style={{ width: `${Math.min(100, d.score)}%` }}
                                />
                              </div>
                              <span className="w-8 text-right text-sm font-semibold text-slate-800">{d.score}</span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">未采集</span>
                          )}
                        </Td>
                        <Td>
                          {typeof d?.score === 'number' ? (
                            <Badge tone={scoreTone(d.score)}>{scoreLabel(d.score)}</Badge>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </Td>
                        <Td className="text-xs text-slate-500">
                          {d?.raw !== undefined ? (
                            <>
                              {d.item ?? ''} {d.raw} {d.unit ?? ''}
                              {d.source === '课堂' ? <span className="ml-1 text-slate-400">（课堂平均分）</span> : null}
                            </>
                          ) : (
                            <span className="text-slate-400">{def.hint} 未录入</span>
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
              <p className="mt-2 text-xs text-slate-400">
                折算规则：及格线 = 60 分，良好线 = 80 分，优秀线 = 90 分，超出优秀按幅度加到 100 分封顶；技能分 = 课堂技能评分（1–5）× 20。
              </p>
            </div>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">体测趋势</h2>
            <p className="mt-0.5 text-xs text-slate-400">同一项目跨学期得分走势，60 分虚线为及格线</p>
          </div>
          {trends.length > 0 ? (
            <div className="flex items-center gap-3">
              {trendDelta ? <span className="text-xs text-slate-500">{trendDelta}</span> : null}
              <Select
                value={activeTrend?.item ?? ''}
                onChange={(e) => setTrendItem(e.target.value)}
                className="w-40"
              >
                {trends.map((t) => (
                  <option key={t.item} value={t.item}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
        </div>
        {!activeTrend || activeTrend.points.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">还没有跨学期的体测数据，先在「体测与素质」录入两学期以上成绩。</p>
        ) : activeTrend.points.length === 1 ? (
          <p className="mt-3 text-sm text-slate-400">
            {activeTrend.label} 目前只有一个学期的记录（{activeTrend.points[0].label} · {activeTrend.points[0].value} 分），录入下一学期成绩后这里会画出走势。
          </p>
        ) : (
          <div className="mt-3 max-w-[720px]">
            <TrendChart points={activeTrend.points} />
          </div>
        )}
      </Card>

      </div> : null}

      {profileTab === 'classroom' ? <Card id="student-panel-classroom" className="p-5" role="tabpanel" aria-labelledby="student-tab-classroom" tabIndex={0}>
        <h2 className="text-sm font-semibold text-slate-800">课堂表现</h2>
        {(behaviors ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-slate-400">
            还没有课堂记录。在「班级 → 课堂表现」按课次记录后，这里会按时间倒序汇总。
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {(behaviors ?? []).map(({ obs, lesson }) => {
              const avg = obsAverage(obs);
              const level = obsLevel(avg);
              return (
                <li key={obs.id} className="rounded-lg border border-slate-200 px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-medium text-slate-800">
                      {lesson?.date ?? '未知日期'}
                      <span className="ml-2 text-xs font-normal text-slate-400">
                        第 {lesson?.seq ?? '—'} 次课
                      </span>
                    </div>
                    {level ? (
                      <Badge tone={level.tone}>
                        {avg} · {level.label}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    {RATING_FIELDS.map((f) =>
                      typeof obs[f.key] === 'number' ? (
                        <span key={f.key}>
                          {f.label} <span className="font-medium text-slate-700">{obs[f.key]}</span>
                        </span>
                      ) : null,
                    )}
                    {(obs.tags ?? []).map((t) => (
                      <span key={t} className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700">
                        {t}
                      </span>
                    ))}
                  </div>
                  {obs.comment ? <p className="mt-1.5 text-sm text-slate-600">{obs.comment}</p> : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      : null}
    </div>
  );
}

