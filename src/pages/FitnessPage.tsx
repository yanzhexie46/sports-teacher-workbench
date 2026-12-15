import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import FitnessBoard from '../features/fitness/FitnessBoard';
import { getCurrentSemester, getCurrentYear, listClasses, listSemesters, listYears } from '../db/repos';
import { Card, EmptyState, Field, PageHeader, Select } from '../components/ui';
import { classLabel } from '../lib/format';

export default function FitnessPage() {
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
        title="体测与素质监控"
        description="按《国家学生体质健康标准》初中段录入，自动判等级并标出待关注学生"
      />

      {!years?.length ? (
        <EmptyState
          title="还没有学年数据"
          description="体测成绩挂在学期和学生下面，先去建档。"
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
                <Select value={activeSemesterId ?? ''} onChange={(e) => setSemesterId(Number(e.target.value))}>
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
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex items-end pb-1 text-xs leading-relaxed text-slate-400">
                建议按项目整班录入：测一项、录一项
              </div>
            </div>
          </Card>

          {activeClassId && activeSemesterId ? (
            <FitnessBoard classId={activeClassId} semesterId={activeSemesterId} />
          ) : (
            <EmptyState
              title="这个学年还没有班级"
              description="先建班，再录入体测。"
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

