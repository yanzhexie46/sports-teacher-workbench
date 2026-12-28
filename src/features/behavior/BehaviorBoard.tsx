import { useEffect, useMemo, useState } from 'react';
import { useScopedQuery as useLiveQuery } from '../../lib/useScopedQuery';
import { SavedInput } from '../../components/SavedInput';
import { ClipboardCheck, Sparkles, Trash2 } from 'lucide-react';
import { listStudentsOfClass } from '../../db/repos';
import { listLessons } from '../../db/progress';
import {
  OBS_TAGS,
  RATING_FIELDS,
  obsAverage,
  obsByStudent,
  obsLevel,
  removeObservation,
  upsertObservation,
} from '../../db/behavior';
import type { Lesson, Observation } from '../../db/types';
import { Badge, Button, Card, Select, Table, Td, Th } from '../../components/ui';

export default function BehaviorBoard({ classId, semesterId }: { classId: number; semesterId: number }) {
  const lessons = useLiveQuery(() => listLessons(classId, semesterId), [classId, semesterId]);
  const roster = useLiveQuery(() => listStudentsOfClass(classId), [classId]);

  const [lessonId, setLessonId] = useState<number | null>(null);

  const defaultLesson = useMemo(() => {
    const list = lessons ?? [];
    const done = list.filter((l) => l.status === '已上');
    return (done.length ? done[done.length - 1] : list[0]) as Lesson | undefined;
  }, [lessons]);

  useEffect(() => {
    if (defaultLesson?.id && lessonId === null) setLessonId(defaultLesson.id);
  }, [defaultLesson?.id, lessonId]);

  const obs = useLiveQuery(
    () => (lessonId ? obsByStudent(lessonId) : Promise.resolve(new Map<number, Observation>())),
    [lessonId],
  );

  const lesson = (lessons ?? []).find((l) => l.id === lessonId);
  const recorded = obs?.size ?? 0;
  const avgs = [...(obs?.values() ?? [])].map((o) => obsAverage(o)).filter((v): v is number => v !== undefined);
  const classAvg = avgs.length ? Math.round((avgs.reduce((a, b) => a + b, 0) / avgs.length) * 10) / 10 : undefined;

  async function patch(studentId: number, p: Partial<Observation>) {
    if (!lessonId || !obs) return;
    await upsertObservation(lessonId, studentId, p);
  }

  async function toggleTag(studentId: number, tag: string) {
    const cur = obs?.get(studentId)?.tags ?? [];
    const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag];
    await patch(studentId, { tags: next });
  }

  async function bulkFour() {
    if (!lessonId || !roster?.length) return;
    if (!confirm(`给全班 ${roster.length} 人记「各项 4 分」，已有评分会被覆盖，标签与评语保留，继续？`)) return;
    for (const row of roster) {
      await upsertObservation(lessonId, row.student.id!, {
        participation: 4,
        cooperation: 4,
        skill: 4,
        discipline: 4,
      });
    }
  }

  if (!lessons?.length) {
    return (
      <Card className="p-8 text-sm text-slate-500">
        这个学期还没有课次。先到「教学进度」填好固定课表并按课表排课，才能按课记录课堂表现。
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[280px] flex-1">
            <div className="mb-1 text-xs text-slate-500">选择课次</div>
            <Select value={lessonId ?? ''} onChange={(e) => setLessonId(Number(e.target.value))}>
              {(lessons ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.date} · 第 {l.seq} 次课 · 第 {l.period} 节 · {l.status}
                </option>
              ))}
            </Select>
          </div>
          <div className="text-xs leading-relaxed text-slate-500">
            已记录 <span className="font-semibold text-slate-800">{recorded}</span> / {roster?.length ?? 0} 人
            {classAvg !== undefined ? (
              <>
                {' '}
                · 班均 <span className="font-semibold text-slate-800">{classAvg}</span>
              </>
            ) : null}
          </div>
          <Button variant="secondary" onClick={bulkFour}>
            <Sparkles size={15} />
            全班 4 分
          </Button>
        </div>

        {lesson ? (
          <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
            <ClipboardCheck size={14} />
            {lesson.date} 第 {lesson.period} 节{lesson.status === '已上' ? '（已上课）' : '（未标记已上）'} ·
            只填需要记录的学生即可，改动即时保存
          </div>
        ) : null}
      </Card>

      <Card>
        <Table>
          <thead>
            <tr>
              <Th className="w-14">序号</Th>
              <Th className="w-24">姓名</Th>
              {RATING_FIELDS.map((f) => (
                <Th key={f.key} className="w-20">
                  <span title={f.hint}>{f.label}</span>
                </Th>
              ))}
              <Th className="w-28">综合</Th>
              <Th className="min-w-[210px]">标签</Th>
              <Th className="w-56">评语</Th>
              <Th className="w-12" />
            </tr>
          </thead>
          <tbody>
            {(roster ?? []).map((row) => {
              const o = obs?.get(row.student.id!);
              const avg = obsAverage(o);
              const level = obsLevel(avg);
              return (
                <tr key={row.enrollment.id} className="align-top hover:bg-slate-50/70">
                  <Td className="text-slate-400">{row.enrollment.classNo}</Td>
                  <Td className="font-medium text-slate-900">{row.student.name}</Td>
                  {RATING_FIELDS.map((f) => (
                    <Td key={f.key}>
                      <Select
                        value={o?.[f.key] ?? ''}
                        className="py-1 text-xs"
                        onChange={(e) => {
                          const v = e.target.value;
                          void patch(row.student.id!, { [f.key]: v === '' ? undefined : Number(v) });
                        }}
                      >
                        <option value="">—</option>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </Select>
                    </Td>
                  ))}
                  <Td>
                    {level ? <Badge tone={level.tone}>{avg} {level.label}</Badge> : <span className="text-slate-300">—</span>}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {OBS_TAGS.map((tag) => {
                        const on = o?.tags?.includes(tag);
                        return (
                          <button
                            key={tag}
                            onClick={() => void toggleTag(row.student.id!, tag)}
                            className={
                              on
                                ? 'whitespace-nowrap rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700'
                                : 'whitespace-nowrap rounded-full border border-slate-200 px-2 py-0.5 text-xs text-slate-400 hover:border-slate-300 hover:text-slate-600'
                            }
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </Td>
                  <Td>
                    <SavedInput
                      key={`${classId}-${semesterId}-${lessonId}-${row.student.id}-comment`}
                      disabled={!obs}
                      defaultValue={o?.comment ?? ''}
                      placeholder="一句话反馈"
                      className="py-1 text-xs"
                      onBlur={(e) => {
                        const comment = e.target.value.trim();
                        if (comment !== (o?.comment ?? '')) void patch(row.student.id!, { comment: comment || undefined });
                      }}
                    />
                  </Td>
                  <Td>
                    {o ? (
                      <button
                        className="rounded p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        title="清除这条记录"
                        onClick={() => {
                          if (confirm(`清除 ${row.student.name} 这节课的记录？`)) void removeObservation(lessonId!, row.student.id!);
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

