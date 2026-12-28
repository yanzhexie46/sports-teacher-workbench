import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Activity, Users } from 'lucide-react';
import { db } from '../db/db';
import { listClasses, listSemesters, listStudentsOfClass } from '../db/repos';
import { DIMENSIONS, profileOfStudent, scoreTone, scoreLabel, type Profile } from '../db/profile';
import RadarChart from '../components/RadarChart';
import { Card, EmptyState, PageHeader, Select, Table, Td, Th, Badge } from '../components/ui';
import { classLabel } from '../lib/format';

const TONE_BG: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700',
  indigo: 'bg-indigo-50 text-indigo-700',
  amber: 'bg-amber-50 text-amber-700',
  rose: 'bg-rose-50 text-rose-700',
};

export default function ProfilesPage() {
  const years = useLiveQuery(() => db.years.orderBy('name').reverse().toArray(), []);
  const [yearId, setYearId] = useState<number | null>(null);
  const [semesterId, setSemesterId] = useState<number | null>(null);
  const [classId, setClassId] = useState<number | null>(null);

  const activeYearId = yearId ?? years?.find((y) => y.isCurrent)?.id ?? years?.[0]?.id ?? null;
  const semesters = useLiveQuery(() => (activeYearId ? listSemesters(activeYearId) : []), [activeYearId]);
  const activeSemesterId =
    semesterId ?? semesters?.find((s) => s.isCurrent)?.id ?? semesters?.[0]?.id ?? null;
  const classes = useLiveQuery(() => (activeYearId ? listClasses(activeYearId) : []), [activeYearId]);
  const activeClassId = classId ?? classes?.[0]?.id ?? null;

  const rows = useLiveQuery(async () => {
    if (!activeClassId || !activeSemesterId) return [];
    const roster = await listStudentsOfClass(activeClassId);
    const out: Array<{ id: number; name: string; studentNo?: string; profile?: Profile; avg?: number }> = [];
    for (const r of roster) {
      const p = await profileOfStudent(r.student.id!, activeSemesterId ?? undefined);
      const scores = (p?.dims ?? []).map((d) => d.score).filter((s): s is number => typeof s === 'number');
      const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined;
      out.push({ id: r.student.id!, name: r.student.name, studentNo: r.student.schoolNo, profile: p, avg });
    }
    return out;
  }, [activeClassId, activeSemesterId]);

  const withData = (rows ?? []).filter((r) => (r.profile?.measured ?? 0) > 0).length;

  // 班级各维度平均分：只有至少 1 人有该维度成绩时才计
  const classAvg = DIMENSIONS.map((d) => {
    const vals = (rows ?? [])
      .map((r) => r.profile?.dims.find((x) => x.key === d.key)?.score)
      .filter((s): s is number => typeof s === 'number');
    return {
      label: d.label,
      value: vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null,
      count: vals.length,
    };
  });
  const ranked = classAvg
    .filter((d) => typeof d.value === 'number')
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const best = ranked[0];
  const worst = ranked.length > 1 ? ranked[ranked.length - 1] : undefined;

  return (
    <div>
      <PageHeader
        title="素质画像"
        description="按班级看每个学生的 8 维评价：7 项体测 + 课堂技能评分，一眼看出谁擅长什么、短板在哪"
      />

      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[180px]">
            <div className="mb-1 text-xs text-slate-500">学年</div>
            <Select
              value={activeYearId ?? ''}
              onChange={(e) => {
                setYearId(Number(e.target.value));
                setSemesterId(null);
                setClassId(null);
              }}
            >
              {(years ?? []).map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                  {y.isCurrent ? '（当前）' : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-[180px]">
            <div className="mb-1 text-xs text-slate-500">学期</div>
            <Select value={activeSemesterId ?? ''} onChange={(e) => setSemesterId(Number(e.target.value))}>
              {(semesters ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.isCurrent ? '（当前）' : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-[180px]">
            <div className="mb-1 text-xs text-slate-500">班级</div>
            <Select value={activeClassId ?? ''} onChange={(e) => setClassId(Number(e.target.value))}>
              {(classes ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {classLabel(c)}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Users size={14} />
            共 {rows?.length ?? 0} 人 · 已有评分 {withData} 人
          </div>
        </div>
      </Card>

      {withData > 0 ? (
        <Card className="mb-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-800">班级 8 维平均</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                按已采集成绩的学生取平均，用来判断这个班的整体强项与薄弱环节
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {best ? (
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">
                  最强 {best.label} {best.value}
                </span>
              ) : null}
              {worst ? (
                <span className="rounded-full bg-rose-50 px-2.5 py-1 text-rose-700">
                  最弱 {worst.label} {worst.value}
                </span>
              ) : null}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-6">
            <div className="w-[340px] max-w-full">
              <RadarChart points={classAvg.map((d) => ({ label: d.label, value: d.value }))} size={340} />
            </div>
            <div className="grid flex-1 gap-1.5 text-xs sm:grid-cols-2">
              {classAvg.map((d) => (
                <div key={d.label} className="flex items-center justify-between gap-3 border-b border-slate-100 py-1">
                  <span className="text-slate-500">{d.label}</span>
                  <span className="text-slate-700">
                    {typeof d.value === 'number' ? `${d.value} 分` : '未采集'}
                    <span className="ml-1.5 text-slate-400">（{d.count} 人）</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      ) : null}

      {(classes ?? []).length === 0 ? (
        <EmptyState
          title="当前学年还没有班级"
          description="先去「班级管理」建班，再回来看班级画像。"
          action={
            <Link to="/settings/classes" className="text-sm font-medium text-indigo-600 hover:underline">
              去班级管理
            </Link>
          }
        />
      ) : (
        <Card>
          <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-800">
            <Activity size={16} className="text-indigo-600" />
            班级多维概览
            <span className="ml-2 text-xs font-normal text-slate-400">分数 0–100，颜色越绿越强</span>
          </div>
          {(rows ?? []).length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-400">这个班还没有学生。</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    <Th className="w-12">序号</Th>
                    <Th className="w-24">姓名</Th>
                    {DIMENSIONS.map((d) => (
                      <Th key={d.key} className="w-16 text-center">
                        <span title={d.hint}>{d.label}</span>
                      </Th>
                    ))}
                    <Th className="w-20 text-center">综合</Th>
                    <Th className="w-44">强项 / 短板</Th>
                  </tr>
                </thead>
                <tbody>
                  {(rows ?? []).map((r, idx) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <Td className="text-slate-400">{idx + 1}</Td>
                      <Td>
                        <Link to={`/students/${r.id}`} className="font-medium text-slate-800 hover:text-indigo-600">
                          {r.name}
                        </Link>
                      </Td>
                      {DIMENSIONS.map((d) => {
                        const dim = r.profile?.dims.find((x) => x.key === d.key);
                        const score = dim?.score;
                        return (
                          <Td key={d.key} className="text-center">
                            {typeof score === 'number' ? (
                              <span
                                className={`inline-block min-w-[34px] rounded px-1.5 py-0.5 text-xs font-medium ${TONE_BG[scoreTone(score)]}`}
                                title={`${scoreLabel(score)} · ${dim?.raw ?? ''} ${dim?.unit ?? ''}`}
                              >
                                {score}
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </Td>
                        );
                      })}
                      <Td className="text-center">
                        {typeof r.avg === 'number' ? (
                          <span className="font-semibold text-slate-800">{r.avg}</span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </Td>
                      <Td>
                        <div className="flex flex-wrap gap-1">
                          {(r.profile?.strengths ?? []).slice(0, 1).map((s) => (
                            <Badge key={s.key} tone="green">
                              {s.label}
                            </Badge>
                          ))}
                          {(r.profile?.gaps ?? []).slice(0, 1).map((s) => (
                            <Badge key={s.key} tone="rose">
                              {s.label}
                            </Badge>
                          ))}
                          {!r.profile || r.profile.measured === 0 ? (
                            <span className="text-xs text-slate-400">未采集</span>
                          ) : null}
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

