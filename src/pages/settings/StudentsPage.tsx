import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ClipboardPaste, Pencil, Plus, Search, Trash2, UserRound, X } from 'lucide-react';
import { db } from '../../db/db';
import {
  addStudentToClass,
  listClasses,
  listStudentsOfClass,
  removeFromClass,
  updateEnrollment,
  updateStudent,
  type StudentRow,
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
import { classLabel, gradeLabel } from '../../lib/format';
import type { AcademicYear, EnrollStatus, Gender } from '../../db/types';

interface ParsedRow {
  name: string;
  gender: Gender;
  schoolNo?: string;
}

function normalizeGender(value: string): Gender {
  const v = value.trim().toLowerCase();
  if (['女', 'f', 'female', '0', '2'].includes(v)) return '女';
  return '男';
}

export default function StudentsPage() {
  const years = useLiveQuery<AcademicYear[]>(() => db.years.toArray(), []);
  const classes = useLiveQuery(() => listClasses(), []);
  const [classId, setClassId] = useState<number | undefined>(undefined);
  const [form, setForm] = useState({ name: '', gender: '男' as Gender, schoolNo: '' });
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [editing, setEditing] = useState<StudentRow | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    gender: '男' as Gender,
    schoolNo: '',
    specialNote: '',
    classNo: '1',
    status: '在读' as EnrollStatus,
  });
  const [pendingDelete, setPendingDelete] = useState<StudentRow | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [query, setQuery] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  const orderedClasses = useMemo(() => {
    const yearIndex = new Map((years ?? []).map((y, i) => [y.id, i]));
    return [...(classes ?? [])].sort((a, b) => {
      const ya = yearIndex.get(a.yearId) ?? 0;
      const yb = yearIndex.get(b.yearId) ?? 0;
      if (ya !== yb) return ya - yb;
      return a.grade - b.grade || a.name.localeCompare(b.name, 'zh-CN');
    });
  }, [classes, years]);

  const activeClassId = classId ?? orderedClasses[0]?.id;
  const activeClass = orderedClasses.find((c) => c.id === activeClassId);

  const rows = useLiveQuery(
    () => (activeClassId ? listStudentsOfClass(activeClassId) : Promise.resolve([] as StudentRow[])),
    [activeClassId],
  );
  const visibleRows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return rows ?? [];
    return (rows ?? []).filter(({ student, enrollment }) =>
      student.name.toLocaleLowerCase().includes(q) ||
      (student.schoolNo ?? '').toLocaleLowerCase().includes(q) ||
      String(enrollment.classNo).includes(q),
    );
  }, [rows, query]);

  const parsedRows = useMemo<ParsedRow[]>(() => {
    return importText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(/[,，\t]+|\s+/).filter(Boolean);
        const [name = '', gender = '', schoolNo = ''] = parts;
        return { name, gender: normalizeGender(gender), schoolNo: schoolNo || undefined };
      })
      .filter((r) => r.name);
  }, [importText]);

  async function handleAdd() {
    if (!activeClassId) return;
    try {
      const res = await addStudentToClass(activeClassId, form);
      setMessage({ tone: 'success', text: res.skipped ? `已跳过：${form.name.trim()} 已在本班名册中` : `已添加 ${form.name.trim()}（${res.classNo} 号）` });
      setForm((f) => ({ ...f, name: '', schoolNo: '' }));
      nameRef.current?.focus();
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : '添加失败' });
    }
  }

  function openEdit(row: StudentRow) {
    setEditing(row);
    setEditForm({
      name: row.student.name,
      gender: row.student.gender,
      schoolNo: row.student.schoolNo ?? '',
      specialNote: row.student.specialNote ?? '',
      classNo: String(row.enrollment.classNo),
      status: row.enrollment.status,
    });
  }

  async function handleSaveEdit() {
    if (!editing) return;
    await updateStudent(editing.student.id!, {
      name: editForm.name.trim(),
      gender: editForm.gender,
      schoolNo: editForm.schoolNo.trim() || undefined,
      specialNote: editForm.specialNote.trim() || undefined,
    });
    await updateEnrollment(editing.enrollment.id!, {
      classNo: Number(editForm.classNo) || editing.enrollment.classNo,
      status: editForm.status,
    });
    setEditing(null);
    setMessage({ tone: 'success', text: '已保存修改' });
  }

  async function handleDelete() {
    if (!pendingDelete) return;
    await removeFromClass(pendingDelete.enrollment.id!);
    setMessage({ tone: 'success', text: `已从名册移除 ${pendingDelete.student.name}` });
    setPendingDelete(null);
  }

  async function handleImport() {
    if (!activeClassId || parsedRows.length === 0) return;
    let ok = 0;
    let failed = 0;
    let skipped = 0;
    for (const row of parsedRows) {
      try {
        const result = await addStudentToClass(activeClassId, {
          name: row.name,
          gender: row.gender,
          schoolNo: row.schoolNo,
        });
        if (result.skipped) skipped += 1; else ok += 1;
      } catch {
        failed += 1;
      }
    }
    setImportOpen(false);
    setImportText('');
    setMessage({
      tone: failed ? 'error' : 'success',
      text: `导入完成：成功 ${ok} 人，跳过 ${skipped} 人${failed ? `，失败 ${failed} 人` : ''}`,
    });
  }

  if (!classes || classes.length === 0) {
    return (
      <div>
        <PageHeader title="学生名册" />
        <Notice tone="info">
          还没有班级。请先到
          <Link to="/settings/classes" className="mx-1 font-medium text-indigo-600 hover:underline">
            班级管理
          </Link>
          建班，再录学生。
        </Notice>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="学生名册"
        description="学生档案全局唯一，通过「就读记录」挂到班级；转班、转出都保留历史。"
        actions={
          <Button variant="secondary" onClick={() => setImportOpen(true)}>
            <ClipboardPaste size={16} />
            粘贴导入
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <Field label="班级" className="w-64">
          <Select value={activeClassId ?? ''} onChange={(e) => setClassId(Number(e.target.value))}>
            {(years ?? []).map((year) => {
              const list = orderedClasses.filter((c) => c.yearId === year.id);
              if (list.length === 0) return null;
              return (
                <optgroup key={year.id} label={year.name}>
                  {list.map((c) => (
                    <option key={c.id} value={c.id}>
                      {gradeLabel(c.grade)}
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </Select>
        </Field>
        <Field label="姓名" className="w-40">
          <Input
            ref={nameRef}
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="输完按回车"
            onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          />
        </Field>
        <Field label="性别" className="w-24">
          <Select
            value={form.gender}
            onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value as Gender }))}
          >
            <option value="男">男</option>
            <option value="女">女</option>
          </Select>
        </Field>
        <Field label="学号" className="w-40">
          <Input
            value={form.schoolNo}
            onChange={(e) => setForm((f) => ({ ...f, schoolNo: e.target.value }))}
            placeholder="选填"
            onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          />
        </Field>
        <Button onClick={handleAdd} className="mb-[1px]">
          <Plus size={16} />
          添加并继续
        </Button>
        <div className="mb-[1px] ml-auto flex items-center gap-1.5 text-xs text-slate-400">
          <UserRound size={14} />
          {activeClass ? classLabel(activeClass) : ''} · {rows?.length ?? 0} 人
        </div>
      </div>

      {message ? (
        <div className="mb-4">
          <Notice tone={message.tone}>{message.text}</Notice>
        </div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <label className="relative block w-full max-w-sm">
          <Search size={15} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索姓名、学号或班内序号…"
            className="pl-9 pr-9"
            aria-label="搜索本班学生"
          />
          {query && <button type="button" aria-label="清除搜索" onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"><X size={14} /></button>}
        </label>
        {rows ? <span className="text-xs text-slate-500">显示 {visibleRows.length} / {rows.length} 人</span> : null}
      </div>

      {rows === undefined ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-400" role="status">
          正在加载学生名单…
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-700">这个班还没有学生</p>
          <p className="mt-1 text-sm text-slate-500">
            在上面的姓名框输入后按回车，可以连续录入；也可以整列粘贴名单。
          </p>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <p className="text-sm font-medium text-slate-700">没有找到学生</p>
          <button className="mt-2 text-sm text-indigo-600 hover:underline" onClick={() => setQuery('')}>清除搜索条件</button>
        </div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th className="w-16">序号</Th>
              <Th>姓名</Th>
              <Th className="w-16">性别</Th>
              <Th>状态</Th>
              <Th className="text-right">操作</Th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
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
                <Td>
                  <Badge tone={row.enrollment.status === '在读' ? 'green' : 'amber'}>
                    {row.enrollment.status}
                  </Badge>
                </Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    <button
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-slate-600 transition hover:bg-slate-100"
                      onClick={() => openEdit(row)}
                    >
                      <Pencil size={13} />
                      编辑
                    </button>
                    <button
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                      onClick={() => setPendingDelete(row)}
                    >
                      <Trash2 size={13} />
                      移除
                    </button>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      <p className="mt-3 text-xs text-slate-400">
        学号建议用「入学年份 + 序号」的全校统一学号；班内序号由系统自动递增，可手动改。
      </p>

      {/* 编辑 */}
      <Modal
        open={Boolean(editing)}
        title="编辑学生"
        onClose={() => setEditing(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button onClick={handleSaveEdit}>保存</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="姓名" className="col-span-2">
            <Input
              value={editForm.name}
              onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
            />
          </Field>
          <Field label="性别">
            <Select
              value={editForm.gender}
              onChange={(e) => setEditForm((f) => ({ ...f, gender: e.target.value as Gender }))}
            >
              <option value="男">男</option>
              <option value="女">女</option>
            </Select>
          </Field>
          <Field label="班内序号">
            <Input
              type="number"
              value={editForm.classNo}
              onChange={(e) => setEditForm((f) => ({ ...f, classNo: e.target.value }))}
            />
          </Field>
          <Field label="学号">
            <Input
              value={editForm.schoolNo}
              onChange={(e) => setEditForm((f) => ({ ...f, schoolNo: e.target.value }))}
            />
          </Field>
          <Field label="状态">
            <Select
              value={editForm.status}
              onChange={(e) =>
                setEditForm((f) => ({ ...f, status: e.target.value as EnrollStatus }))
              }
            >
              <option value="在读">在读</option>
              <option value="转入">转入</option>
              <option value="转出">转出</option>
              <option value="休学">休学</option>
            </Select>
          </Field>
          <Field label="备注（特异体质、伤病等）" className="col-span-2">
            <Input
              value={editForm.specialNote}
              onChange={(e) => setEditForm((f) => ({ ...f, specialNote: e.target.value }))}
              placeholder="例如：哮喘，长跑需免修"
            />
          </Field>
        </div>
      </Modal>

      {/* 粘贴导入 */}
      <Modal
        open={importOpen}
        title="粘贴导入学生"
        description="从 Excel 直接复制「姓名 性别 学号」三列，粘进来即可"
        width="max-w-2xl"
        onClose={() => setImportOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setImportOpen(false)}>
              取消
            </Button>
            <Button disabled={parsedRows.length === 0} onClick={handleImport}>
              导入 {parsedRows.length} 人
            </Button>
          </>
        }
      >
        <textarea
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          rows={8}
          placeholder={'王小明\t男\t20260001\n李小红\t女\t20260002'}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
        />
        {parsedRows.length > 0 ? (
          <div className="mt-3 rounded-lg bg-slate-50 px-3.5 py-3 text-sm">
            <div className="font-medium text-slate-700">预览 {parsedRows.length} 人</div>
            <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-600 sm:grid-cols-3">
              {parsedRows.slice(0, 9).map((r, i) => (
                <div key={`${r.name}-${i}`}>
                  {r.name} · {r.gender}
                  {r.schoolNo ? ` · ${r.schoolNo}` : ''}
                </div>
              ))}
              {parsedRows.length > 9 ? <div className="text-slate-400">……</div> : null}
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="从名册移除"
        danger
        confirmText="移除"
        message={
          <>
            确定把 <span className="font-medium text-slate-900">{pendingDelete?.student.name}</span>{' '}
            从 {activeClass ? classLabel(activeClass) : ''} 移除吗？成绩和体测数据会保留。
          </>
        }
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}

