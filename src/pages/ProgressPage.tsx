import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import ProgressBoard from '../features/progress/ProgressBoard';
import { getCurrentSemester, getCurrentYear, listClasses, listSemesters, listYears } from '../db/repos';
import { Card, EmptyState, Field, PageHeader, Select } from '../components/ui';
import { classLabel } from '../lib/format';
import { SchoolTimesSettings } from '../components/SchoolTimesSettings';

export default function ProgressPage() {
  const years = useLiveQuery(() => listYears(), []);
  const currentYear = useLiveQuery(() => getCurrentYear(), []);
  const currentSemester = useLiveQuery(() => getCurrentSemester(), []);

  const [yearId, setYearId] = useState<number | null>(null);
  const [semesterId, setSemesterId] = useState<number | null>(null);
  const [classId, setClassId] = useState<number | null>(null);

  const activeYearId = yearId ?? currentYear?.id ?? null;

  const semesters = useLiveQuery(
    async () => (activeYearId ? listSemesters(activeYearId) : []),
    [activeYearId],
  );
  const classes = useLiveQuery(
    async () => (activeYearId ? listClasses(activeYearId) : []),
    [activeYearId],
  );

  const activeSemesterId = useMemo(() => {
    if (!semesters?.length) return null;
    if (semesterId && semesters.some((s) => s.id === semesterId)) return semesterId;
    if (activeYearId === currentYear?.id && currentSemester?.yearId === activeYearId) {
      return currentSemester.id ?? null;
    }
    return semesters[0].id ?? null;
  }, [semesters, semesterId, activeYearId, currentYear?.id, currentSemester]);

  const activeClassId = useMemo(() => {
    if (!classes?.length) return null;
    if (classId && classes.some((c) => c.id === classId)) return classId;
    return classes[0].id ?? null;
  }, [classes, classId]);

  useEffect(() => {
    if (activeClassId && activeClassId !== classId) setClassId(activeClassId);
  }, [activeClassId, classId]);

  useEffect(() => {
    if (activeSemesterId && activeSemesterId !== semesterId) setSemesterId(activeSemesterId);
  }, [activeSemesterId, semesterId]);

  return (
    <div>
      <PageHeader
        title="教学进度"
        actions={<SchoolTimesSettings />}
        description="先按学校统一课表填固定时间点，再一键铺课次；单元按顺序占用这些课时"
      />

      {!years?.length ? (
        <EmptyState
          title="还没有学年数据"
          description="教学进度挂在学年和班级下面，先去建档。"
          action={
            <Link to="/settings/years" className="text-sm font-medium text-indigo-600 hover:underline">
              去创建学年
            </Link>
          }
        />
      ) : (
        <>
          <Card className="mb-4 p-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label="学年">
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
              </Field>
              <Field label="学期">
                <Select
                  value={activeSemesterId ?? ''}
                  onChange={(e) => setSemesterId(Number(e.target.value))}
                >
                  {(semesters ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.isCurrent ? '（当前）' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="班级">
                <Select value={activeClassId ?? ''} onChange={(e) => setClassId(Number(e.target.value))}>
                  {(classes ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {classLabel(c)}
                      {c.headTeacher ? ` · ${c.headTeacher}` : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex items-end pb-1 text-xs leading-relaxed text-slate-400">
                换班级看到的是独立进度，互不覆盖
              </div>
            </div>
          </Card>

          {activeClassId && activeSemesterId ? (
            <ProgressBoard classId={activeClassId} semesterId={activeSemesterId} />
          ) : (
            <EmptyState
              title="这个学年还没有班级"
              description="先建班，再给班级排教学进度。"
              action={
                <Link to="/settings/classes" className="text-sm font-medium text-indigo-600 hover:underline">
                  去班级管理
                </Link>
              }
            />
          )}
        </>
      )}
    </div>
  );
}

