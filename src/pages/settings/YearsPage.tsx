import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { db } from '../../db/db';
import { createYear, deleteYear, setCurrentYear } from '../../db/repos';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  Notice,
  PageHeader,
  Table,
  Td,
  Th,
} from '../../components/ui';
import { schoolYearName, schoolYearRange } from '../../lib/format';
import type { AcademicYear, Semester } from '../../db/types';

export default function YearsPage() {
  const years = useLiveQuery<AcademicYear[]>(() => db.years.toArray(), []);
  const semesters = useLiveQuery<Semester[]>(() => db.semesters.toArray(), []);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(schoolYearName());
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<AcademicYear | null>(null);

  const sorted = [...(years ?? [])].sort((a, b) => b.name.localeCompare(a.name));
  const startYear = Number(name.slice(0, 4));
  const range = Number.isFinite(startYear) ? schoolYearRange(startYear) : null;

  async function handleCreate() {
    setError('');
    if (!/^\d{4}-\d{4}$/.test(name.trim())) {
      setError('格式应为「2026-2027」');
      return;
    }
    const from = Number(name.slice(0, 4));
    const to = Number(name.slice(5, 9));
    if (to !== from + 1) {
      setError('起止年份需连续，例如 2026-2027');
      return;
    }
    try {
      await createYear(name.trim(), from);
      setOpen(false);
      const next = from + 1;
      setName(`${next}-${next + 1}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建失败');
    }
  }

  async function handleDelete() {
    if (!pendingDelete?.id) return;
    try {
      await deleteYear(pendingDelete.id);
      setPendingDelete(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败');
      setPendingDelete(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="学年与学期"
        description="每年自动生成上、下两个学期，所有班级和教学进度都挂在学年下面。"
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus size={16} />
            新建学年
          </Button>
        }
      />

      {error ? (
        <div className="mb-4">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}

      {sorted.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <p className="text-sm font-medium text-slate-700">还没有学年</p>
          <p className="mt-1 text-sm text-slate-500">先新建一个学年，才能建班级、排进度。</p>
          <Button className="mt-4" onClick={() => setOpen(true)}>
            <Plus size={16} />
            新建 {schoolYearName()} 学年
          </Button>
        </div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>学年</Th>
              <Th>起止日期</Th>
              <Th>学期</Th>
              <Th>状态</Th>
              <Th className="text-right">操作</Th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((year) => {
              const list = (semesters ?? [])
                .filter((s) => s.yearId === year.id)
                .sort((a, b) => (a.name === '上学期' ? 0 : 1) - (b.name === '上学期' ? 0 : 1));
              return (
                <tr key={year.id} className="hover:bg-slate-50/70">
                  <Td className="font-medium text-slate-900">{year.name}</Td>
                  <Td className="text-slate-500">
                    {year.startDate} ~ {year.endDate}
                  </Td>
                  <Td>
                    <div className="flex gap-1.5">
                      {list.map((s) => (
                        <Badge key={s.id} tone={s.isCurrent ? 'indigo' : 'slate'}>
                          {s.name}
                        </Badge>
                      ))}
                    </div>
                  </Td>
                  <Td>
                    {year.isCurrent ? (
                      <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-600">
                        <CheckCircle2 size={14} />
                        当前学年
                      </span>
                    ) : (
                      <button
                        className="text-sm text-indigo-600 hover:underline"
                        onClick={() => year.id && setCurrentYear(year.id)}
                      >
                        设为当前
                      </button>
                    )}
                  </Td>
                  <Td className="text-right">
                    <button
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                      onClick={() => setPendingDelete(year)}
                    >
                      <Trash2 size={14} />
                      删除
                    </button>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <Modal
        open={open}
        title="新建学年"
        description="会自动创建上学期和下学期两个学期"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button onClick={handleCreate}>创建</Button>
          </>
        }
      >
        <Field label="学年名称" hint={range ? `自动起止：${range.startDate} ~ ${range.endDate}` : ''}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="2026-2027"
            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
          />
        </Field>
        {error ? (
          <div className="mt-3">
            <Notice tone="error">{error}</Notice>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除学年"
        danger
        confirmText="删除"
        message={
          <>
            确定删除 <span className="font-medium text-slate-900">{pendingDelete?.name}</span>{' '}
            学年吗？该学年下的学期会一并删除，已有班级时无法删除。
          </>
        }
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}

