import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUpRight, Copy, GraduationCap, Plus, Trash2 } from 'lucide-react';
import { db } from '../../db/db';
import {
  copyClassStructure,
  createClass,
  deleteClass,
  listClasses,
  nextClassName,
  promoteYear,
} from '../../db/repos';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  Notice,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
} from '../../components/ui';
import { GRADES, classLabel, gradeLabel } from '../../lib/format';
import type { AcademicYear, ClassRecord, Grade } from '../../db/types';

export default function ClassesPage() {
  const years = useLiveQuery<AcademicYear[]>(() => db.years.toArray(), []);
  const [yearId, setYearId] = useState<number | undefined>(undefined);
  const [form, setForm] = useState({ grade: 7 as Grade, name: '', headTeacher: '', expectedSize: '45' });
  const [message, setMessage] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ClassRecord | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyFrom, setCopyFrom] = useState<number | undefined>(undefined);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promoteTo, setPromoteTo] = useState<number | undefined>(undefined);

  const currentYear = years?.find((y) => y.isCurrent) ?? years?.[0];
  const activeYearId = yearId ?? currentYear?.id;

  const classes = useLiveQuery(
    () => (activeYearId ? listClasses(activeYearId) : Promise.resolve([] as ClassRecord[])),
    [activeYearId],
  );

  const counts = useLiveQuery(async () => {
    const rows = await db.enrollments.toArray();
    const map = new Map<number, number>();
    for (const row of rows) {
      if (row.status !== '在读') continue;
      map.set(row.classId, (map.get(row.classId) ?? 0) + 1);
    }
    return map;
  }, []);

  const suggested = useLiveQuery(
    () => (activeYearId ? nextClassName(activeYearId, form.grade) : Promise.resolve('')),
    [activeYearId, form.grade],
  );

  useEffect(() => {
    if (suggested) setForm((f) => ({ ...f, name: suggested }));
  }, [suggested]);

  const sortedClasses = [...(classes ?? [])].sort(
    (a, b) => a.grade - b.grade || a.name.localeCompare(b.name, 'zh-CN'),
  );

  async function handleAdd() {
    if (!activeYearId) return;
    try {
      await createClass({
        yearId: activeYearId,
        grade: form.grade,
        name: form.name,
        headTeacher: form.headTeacher.trim() || undefined,
        expectedSize: form.expectedSize.trim() ? Number(form.expectedSize) : undefined,
      });
      setMessage({ tone: 'success', text: `已添加 ${gradeLabel(form.grade)}${form.name}` });
      setForm((f) => ({ ...f, headTeacher: '' }));
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : '添加失败' });
    }
  }

  async function handleDelete() {
    if (!pendingDelete?.id) return;
    try {
      await deleteClass(pendingDelete.id);
      setPendingDelete(null);
      setMessage({ tone: 'success', text: `已删除 ${classLabel(pendingDelete)}` });
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : '删除失败' });
      setPendingDelete(null);
    }
  }

  async function handleCopy() {
    if (!activeYearId || !copyFrom) return;
    const res = await copyClassStructure(copyFrom, activeYearId);
    setCopyOpen(false);
    setMessage({
      tone: 'success',
      text: `复制完成：新建 ${res.created} 个班级（源学年共 ${res.total} 个）。学生不带过来，请按需导入名册。`,
    });
  }

  async function handlePromote() {
    if (!activeYearId || !promoteTo) return;
    const res = await promoteYear(activeYearId, promoteTo);
    setPromoteOpen(false);
    setMessage({
      tone: 'success',
      text: `升级完成：新建 ${res.created} 个班级，带入 ${res.enrolled} 名学生，${res.graduates} 个毕业班未升级。`,
    });
  }

  const otherYears = (years ?? []).filter((y) => y.id !== activeYearId);

  if (!years || years.length === 0) {
    return (
      <div>
        <PageHeader title="班级管理" />
        <Notice tone="info">
          还没有学年。请先到
          <Link to="/settings/years" className="mx-1 font-medium text-indigo-600 hover:underline">
            学年与学期
          </Link>
          建一个学年。
        </Notice>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="班级管理"
        description="每个学年独立建班；同名班级在不同学年互不影响，进度和名册都按班级走。"
        actions={
          <>
            <Button variant="secondary" onClick={() => setCopyOpen(true)}>
              <Copy size={15} />
              复制上学年结构
            </Button>
            <Button variant="secondary" onClick={() => setPromoteOpen(true)}>
              <GraduationCap size={16} />
              升年级向导
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <Field label="学年" className="w-44">
          <Select value={activeYearId ?? ''} onChange={(e) => setYearId(Number(e.target.value))}>
            {(years ?? []).map((y) => (
              <option key={y.id} value={y.id}>
                {y.name}
                {y.isCurrent ? '（当前）' : ''}
              </option>
            ))}
          </Select>
        </Field>
        <div className="w-px self-stretch bg-slate-200" />
        <Field label="年级" className="w-28">
          <Select
            value={form.grade}
            onChange={(e) => setForm((f) => ({ ...f, grade: Number(e.target.value) as Grade }))}
          >
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {gradeLabel(g)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="班级名称" className="w-32">
          <Input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="1班"
            onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          />
        </Field>
        <Field label="班主任" className="w-36">
          <Input
            value={form.headTeacher}
            onChange={(e) => setForm((f) => ({ ...f, headTeacher: e.target.value }))}
            placeholder="选填"
          />
        </Field>
        <Field label="预计班额" className="w-full sm:w-56">
          <Input
            type="number"
            min={1}
            step={1}
            value={form.expectedSize}
            onChange={(e) => setForm((f) => ({ ...f, expectedSize: e.target.value }))}
          />
          <span className="text-xs text-slate-500">仅作参考，实际人数以导入名单为准</span>
        </Field>
        <Button onClick={handleAdd} className="mb-[1px]">
          <Plus size={16} />
          添加班级
        </Button>
      </div>

      {message ? (
        <div className="mb-4">
          <Notice tone={message.tone === 'success' ? 'success' : message.tone === 'error' ? 'error' : 'info'}>
            {message.text}
          </Notice>
        </div>
      ) : null}

      {sortedClasses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-700">这个学年还没有班级</p>
          <p className="mt-1 text-sm text-slate-500">用上面的表单添加，或从上一学年复制结构。</p>
        </div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>班级</Th>
              <Th>年级</Th>
              <Th>班主任</Th>
              <Th>在读人数</Th>
              <Th>预计班额</Th>
              <Th className="text-right">操作</Th>
            </tr>
          </thead>
          <tbody>
            {sortedClasses.map((c) => {
              const size = counts?.get(c.id!) ?? 0;
              return (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <Td>
                    <Link
                      to={`/classes/${c.id}`}
                      className="font-medium text-slate-900 hover:text-indigo-600"
                    >
                      {classLabel(c)}
                    </Link>
                  </Td>
                  <Td className="text-slate-500">{gradeLabel(c.grade)}</Td>
                  <Td className="text-slate-500">{c.headTeacher || '—'}</Td>
                  <Td>
                    <span className={size > 0 ? 'font-medium text-slate-800' : 'text-slate-400'}>
                      {size} 人
                    </span>
                  </Td>
                  <Td className="text-slate-500">{c.expectedSize ? `${c.expectedSize} 人` : '—'}</Td>
                  <Td className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Link
                        to={`/classes/${c.id}`}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-slate-600 transition hover:bg-slate-100"
                      >
                        名册
                        <ArrowUpRight size={13} />
                      </Link>
                      <button
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                        onClick={() => setPendingDelete(c)}
                      >
                        <Trash2 size={14} />
                        删除
                      </button>
                    </div>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <p className="mt-3 text-xs text-slate-400">
        提示：删除班级需要先清空该班学生；九年级在升年级向导中自动视为毕业，不会带入下一学年。
      </p>

      <Modal
        open={copyOpen}
        title="复制班级结构"
        description="只复制年级和班级名称，不带学生"
        onClose={() => setCopyOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCopyOpen(false)}>
              取消
            </Button>
            <Button disabled={!copyFrom} onClick={handleCopy}>
              复制到 {years?.find((y) => y.id === activeYearId)?.name}
            </Button>
          </>
        }
      >
        <Field label="从哪个学年复制">
          <Select value={copyFrom ?? ''} onChange={(e) => setCopyFrom(Number(e.target.value))}>
            <option value="">请选择学年</option>
            {(years ?? [])
              .filter((y) => y.id !== activeYearId)
              .map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                </option>
              ))}
          </Select>
        </Field>
        <div className="mt-3">
          <Notice tone="info">已存在的同名班级会跳过，不会重复创建。</Notice>
        </div>
      </Modal>

      <Modal
        open={promoteOpen}
        title="升年级向导"
        description="把本学年的班级整体升一级，并把在读学生带到新学年"
        onClose={() => setPromoteOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPromoteOpen(false)}>
              取消
            </Button>
            <Button disabled={!promoteTo} onClick={handlePromote}>
              开始升级
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-lg bg-slate-50 px-3.5 py-3 text-sm text-slate-600">
            <div className="font-medium text-slate-800">
              {years?.find((y) => y.id === activeYearId)?.name} →{' '}
              {otherYears.find((y) => y.id === promoteTo)?.name ?? '（未选择）'}
            </div>
            <ul className="mt-2 space-y-1 text-xs text-slate-500">
              <li>· 七年级 → 八年级，八年级 → 九年级，班级名称保持不变</li>
              <li>· 九年级视为毕业，不升级</li>
              <li>· 只带「在读」状态的学生，班内序号沿用</li>
            </ul>
          </div>
          <Field label="升入哪个学年">
            <Select value={promoteTo ?? ''} onChange={(e) => setPromoteTo(Number(e.target.value))}>
              <option value="">请选择学年</option>
              {otherYears.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                </option>
              ))}
            </Select>
          </Field>
          {otherYears.length === 0 ? (
            <Notice tone="info">
              只有一个学年，请先到「学年与学期」新建下一学年再回来。
            </Notice>
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除班级"
        danger
        confirmText="删除"
        message={
          <>
            确定删除 <span className="font-medium text-slate-900">{pendingDelete ? classLabel(pendingDelete) : ''}</span>{' '}
            吗？班级中有学生时无法删除。
          </>
        }
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleDelete}
      />

      <div className="mt-6 flex flex-wrap gap-2 text-xs text-slate-400">
        <Badge tone="slate">当前学年 {currentYear?.name ?? '—'}</Badge>
        <Badge tone="slate">共 {sortedClasses.length} 个班</Badge>
      </div>
    </div>
  );
}

