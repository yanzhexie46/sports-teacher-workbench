import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, Users } from 'lucide-react';
import { db } from '../db/db';
import { listStudentsOfClass } from '../db/repos';
import ProgressBoard from '../features/progress/ProgressBoard';
import BehaviorBoard from '../features/behavior/BehaviorBoard';
import FitnessBoard from '../features/fitness/FitnessBoard';
import { Badge, Card, PageHeader, Table, Td, Th } from '../components/ui';
import { classLabel } from '../lib/format';

const TABS = [
  { key: 'roster', label: '名册' },
  { key: 'progress', label: '教学进度' },
  { key: 'fitness', label: '体测' },
  { key: 'behavior', label: '课堂表现' },
] as const;

export default function ClassDetail() {
  const { id } = useParams();
  const classId = Number(id);
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('roster');

  const cls = useLiveQuery(() => (Number.isFinite(classId) ? db.classes.get(classId) : undefined), [classId]);
  const year = useLiveQuery(
    () => (cls?.yearId ? db.years.get(cls.yearId) : undefined),
    [cls?.yearId],
  );
  const rows = useLiveQuery(
    () => (Number.isFinite(classId) ? listStudentsOfClass(classId) : Promise.resolve([])),
    [classId],
  );

  const semester = useLiveQuery(async () => {
    if (!cls?.yearId) return undefined;
    const list = await db.semesters.where('yearId').equals(cls.yearId).toArray();
    return list.find((s) => s.isCurrent) ?? list[0];
  }, [cls?.yearId]);

  if (!cls) {
    return (
      <div>
        <PageHeader title="班级详情" />
        <Card className="p-8 text-sm text-slate-500">班级不存在或已被删除。</Card>
      </div>
    );
  }

  return (
    <div>
      <Link
        to="/settings/classes"
        className="mb-3 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-indigo-600"
      >
        <ArrowLeft size={15} />
        返回班级列表
      </Link>
      <PageHeader
        title={classLabel(cls)}
        description={`${year?.name ?? ''} 学年 · 班主任 ${cls.headTeacher || '未填写'} · 在读 ${rows?.length ?? 0} 人`}
        actions={<Badge tone="indigo">{year?.name ?? '—'}</Badge>}
      />

      <div className="mb-4 flex gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={
              tab === t.key
                ? 'border-b-2 border-indigo-600 px-4 py-2 text-sm font-medium text-indigo-600'
                : 'border-b-2 border-transparent px-4 py-2 text-sm text-slate-500 hover:text-slate-800'
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'roster' ? (
        <div>
          <div className="mb-3 flex items-center gap-1.5 text-xs text-slate-400">
            <Users size={14} />
            按班内序号排列，点击姓名进入学生档案
          </div>
          <Table>
            <thead>
              <tr>
                <Th className="w-16">序号</Th>
                <Th>姓名</Th>
                <Th className="w-16">性别</Th>
                <Th>学号</Th>
                <Th>状态</Th>
              </tr>
            </thead>
            <tbody>
              {(rows ?? []).map((row) => (
                <tr key={row.enrollment.id} className="hover:bg-slate-50/70">
                  <Td className="text-slate-400">{row.enrollment.classNo}</Td>
                  <Td>
                    <Link
                      to={`/students/${row.student.id}`}
                      className="font-medium text-slate-900 hover:text-indigo-600"
                    >
                      {row.student.name}
                    </Link>
                  </Td>
                  <Td className="text-slate-500">{row.student.gender}</Td>
                  <Td className="font-mono text-xs text-slate-500">{row.student.schoolNo || '—'}</Td>
                  <Td>
                    <Badge tone={row.enrollment.status === '在读' ? 'green' : 'amber'}>
                      {row.enrollment.status}
                    </Badge>
                  </Td>
                </tr>
              ))}
              {(rows ?? []).length === 0 ? (
                <tr>
                  <Td className="py-10 text-center text-slate-400">
                    暂无学生，去「学生名册」添加
                  </Td>
                  <Td /><Td /><Td /><Td />
                </tr>
              ) : null}
            </tbody>
          </Table>
        </div>
      ) : tab === 'progress' ? (
        semester?.id ? (
          <ProgressBoard classId={cls.id!} semesterId={semester.id} />
        ) : (
          <Card className="p-8 text-sm text-slate-500">这个学年还没有学期数据，去「学年与学期」看看。</Card>
        )
      ) : tab === 'behavior' ? (
        semester?.id ? (
          <BehaviorBoard classId={cls.id!} semesterId={semester.id} />
        ) : (
          <Card className="p-8 text-sm text-slate-500">这个学年还没有学期数据，去「学年与学期」看看。</Card>
        )
      ) : tab === 'fitness' ? (
        semester?.id ? (
          <FitnessBoard classId={cls.id!} semesterId={semester.id} />
        ) : (
          <Card className="p-8 text-sm text-slate-500">这个学年还没有学期数据，去「学年与学期」看看。</Card>
        )
      ) : (
        <Card className="p-8 text-sm text-slate-500">未知页签。</Card>
      )}
    </div>
  );
}

