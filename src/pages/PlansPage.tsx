import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Copy, FileText, FileUp, ImagePlus, Plus, Printer, Save, Sparkles, Trash2, X } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  Notice,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
  Textarea,
} from '../components/ui';
import { GRADES, gradeLabel } from '../lib/format';
import { db } from '../db/db';
import type { Grade, LessonPlan, LessonSegment, Unit } from '../db/types';
import {
  PLAN_SPORTS,
  PLAN_STAGES,
  createFromTemplate,
  createPlan,
  defaultSegments,
  deletePlan,
  duplicatePlan,
  listPlans,
  saveAsTemplate,
  updatePlan,
} from '../db/plans';
import { loadTemplates } from '../db/planTemplates';
import { PLAN_PRINT_CSS, planBlocks, planFileName, planHtml } from '../db/planExport';
import { downloadDocx } from '../lib/docx';
import { printDoc } from '../lib/exporters';
import PlanWebSearch from '../features/plans/PlanWebSearch';
import PlanImport from '../features/plans/PlanImport';

const DAY_OPTIONS = [
  { value: 0, label: '不限时间' },
  { value: 7, label: '最近 7 天' },
  { value: 30, label: '最近 30 天' },
  { value: 90, label: '最近 90 天' },
];

const MAX_SEGMENT_MINUTES = 180;

function isPositiveInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

export default function PlansPage() {
  const [tab, setTab] = useState<'mine' | 'web'>('mine');
  const [stage, setStage] = useState('');
  const [sport, setSport] = useState('');
  const [grade, setGrade] = useState(0);
  const [days, setDays] = useState(0);
  const [unitId, setUnitId] = useState(0);
  const [keyword, setKeyword] = useState('');
  const [templatesOnly, setTemplatesOnly] = useState(false);

  const [activeId, setActiveId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Partial<LessonPlan> | null>(null);
  const [msg, setMsg] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [err, setErr] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const [tagText, setTagText] = useState('');
  const [pendingCopy, setPendingCopy] = useState<'copy' | 'template' | null>(null);

  const plans = useLiveQuery(() => listPlans(), []);
  const units = useLiveQuery(() => db.units.toArray(), []);

  // 提示条 3 秒后自动消失，避免删完教案还挂着「已删除」
  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => setMsg(''), 3000);
    return () => clearTimeout(timer);
  }, [msg]);

  const filtered = useMemo(() => {
    const kw = keyword.trim();
    const terms = kw ? kw.split(/\s+/).filter(Boolean) : [];
    const from = days > 0 ? Date.now() - days * 86400000 : 0;
    return (plans ?? []).filter((p) => {
      if (templatesOnly && !p.isTemplate) return false;
      if (stage && (p.stage ?? '初中') !== stage) return false;
      if (sport && p.sport !== sport) return false;
      if (grade && p.grade !== grade) return false;
      if (unitId && p.unitId !== unitId) return false;
      if (from && (p.updatedAt ?? 0) < from) return false;
      if (terms.length) {
        const hay = [
          p.title,
          p.sport,
          p.equipment,
          p.venue,
          p.tags?.join(' '),
          p.objectiveAbility,
          p.objectiveHealth,
          p.objectiveCharacter,
          p.keyPoint,
          p.difficultPoint,
          p.contentBlocks,
          p.contentTable?.map((s) => `${s.phase} ${s.content}`).join(' '),
          p.teachingMethod,
          p.learningMethod,
          p.formation,
          p.safety,
          p.reflection,
        ]
          .filter(Boolean)
          .join('\n');
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [plans, templatesOnly, stage, sport, grade, unitId, days, keyword]);

  const active = useMemo(() => (plans ?? []).find((p) => p.id === activeId) ?? null, [plans, activeId]);

  useEffect(() => {
    if (active) {
      const saved = sessionStorage.getItem(`pe-plan-draft-${active.id}`);
      let cached: { draft: Partial<LessonPlan>; tags: string } | undefined;
      try { cached = saved ? JSON.parse(saved) : undefined; } catch { /* Ignore corrupt draft cache. */ }
      setDraft(cached?.draft ?? { ...active, contentTable: active.contentTable ?? defaultSegments() });
      setTagText(cached?.tags ?? (active.tags ?? []).join('、'));
      if (cached) setMsg('已恢复这篇教案的未保存草稿');
    }
  }, [activeId, active?.updatedAt]);

  async function handleSeed() {
    const { added, updated } = await loadTemplates();
    setMsg(`内置模板：新增 ${added} 篇，保留已有内容（更新 ${updated} 篇）`);
  }

  async function handleNew() {
    const id = await createPlan({
      title: '',
      sport: sport || '田径',
      grade: (grade || 7) as Grade,
      stage: (stage as LessonPlan['stage']) || '初中',
      contentTable: defaultSegments(),
      density: '群体 75% / 个体 50%',
      heartRate: '140–160 次/分',
    });
    setActiveId(id);
    setMsg('已新建教案草稿');
  }

  async function handleSave() {
    if (!draft || !active) return;
    if (!draft.title?.trim()) {
      setErr('课题不能为空');
      return;
    }
    if (!isPositiveInteger(draft.studentCount)) {
      setErr('人数须为正整数，请输入大于 0 的整数。');
      return;
    }
    if (!isPositiveInteger(draft.duration ?? 1)) {
      setErr('课时数须为正整数，请输入大于 0 的整数。');
      return;
    }
    const segmentsToSave = draft.contentTable ?? [];
    if (segmentsToSave.length === 0) {
      setErr('教学内容至少保留一段，请添加分段后保存。');
      return;
    }
    const invalidSegment = segmentsToSave.find((segment) =>
      !Number.isInteger(segment.minutes) || (segment.minutes ?? 0) < 1 || (segment.minutes ?? 0) > MAX_SEGMENT_MINUTES,
    );
    if (invalidSegment) {
      setErr(`每段时长必填，且须为 1–${MAX_SEGMENT_MINUTES} 分钟的整数，请检查后保存。`);
      return;
    }
    const tags = Array.from(
      new Set(
        tagText
          .split(/[、,，\s]+/)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    );
    // 学段-项目-器材 三类标签自动补全，便于「按标签检索」
    const auto = [draft.stage ?? '初中', draft.sport, (draft.equipment ?? '').split(/[、，,]/)[0]]
      .filter(Boolean)
      .map((t) => String(t).trim())
      .filter(Boolean);
    await updatePlan(active.id!, { ...draft, duration: draft.duration ?? 1, tags: Array.from(new Set([...tags, ...auto.map((t) => `#${t}`)])) });
    sessionStorage.removeItem(`pe-plan-draft-${active.id}`);
    setMsg('已保存');
    setErr('');
    return true;
  }

  function hasUnsavedDraft() {
    if (!active || !draft) return false;
    const saved = { ...active, contentTable: active.contentTable ?? defaultSegments() };
    const current = { ...saved, ...draft };
    return JSON.stringify(current) !== JSON.stringify(saved) || tagText !== (active.tags ?? []).join('、');
  }

  async function finishPendingCopy(useDraft: boolean) {
    if (!active || !pendingCopy) return;
    const action = pendingCopy;
    setPendingCopy(null);
    if (useDraft) {
      const saved = await handleSave();
      if (!saved) return;
    }
    const id = action === 'copy' ? await duplicatePlan(active.id!) : await saveAsTemplate(active.id!);
    setActiveId(id);
    setMsg(action === 'copy' ? '已复制为新教案' : '已另存为模板，可在「模板」筛选里找到');
  }

  async function handleCopy() {
    if (!active) return;
    if (hasUnsavedDraft()) { setPendingCopy('copy'); return; }
    const id = await duplicatePlan(active.id!);
    setActiveId(id);
    setMsg('已复制为新教案');
  }

  async function handleSaveAsTemplate() {
    if (!active) return;
    if (hasUnsavedDraft()) { setPendingCopy('template'); return; }
    const id = await saveAsTemplate(active.id!);
    setMsg('已另存为模板，可在「模板」筛选里找到');
    setActiveId(id);
  }

  function draftPlan(): LessonPlan | null {
    if (!active) return null;
    return { ...active, ...(draft ?? {}) };
  }

  function handleExportWord() {
    const plan = draftPlan();
    if (!plan) return;
    downloadDocx(planFileName(plan), planBlocks(plan));
    setMsg('已导出 Word（A4 纵向，可直接打印或交检查）');
  }

  function handlePrint() {
    const plan = draftPlan();
    if (!plan) return;
    printDoc(planFileName(plan), planHtml(plan), PLAN_PRINT_CSS);
  }

  async function handleDelete() {
    if (!active) return;
    // 无论删除是否抛错，都要关掉确认框并清空编辑区，避免弹窗卡住
    try {
      await deletePlan(active.id!);
      sessionStorage.removeItem(`pe-plan-draft-${active.id}`);
      setMsg('已删除');
    } catch (e) {
      setErr(`删除失败：${(e as Error).message}`);
    } finally {
      setConfirmDel(false);
      setActiveId(null);
      setDraft(null);
    }
  }

  const set = (patch: Partial<LessonPlan>) => setDraft((d) => {
    const next = { ...d, ...patch };
    if (activeId) sessionStorage.setItem(`pe-plan-draft-${activeId}`, JSON.stringify({ draft: next, tags: tagText }));
    return next;
  });

  const segments: LessonSegment[] = draft?.contentTable ?? [];
  const totalMinutes = segments.reduce((n, s) => n + (s.minutes ?? 0), 0);

  function updateSegment(i: number, patch: Partial<LessonSegment>) {
    const next = segments.map((s, idx) => (idx === i ? { ...s, ...patch } : s));
    set({ contentTable: next });
  }
  function addSegment() {
    set({ contentTable: [...segments, { phase: '基本部分', minutes: 5, content: '' }] });
  }
  function removeSegment(i: number) {
    set({ contentTable: segments.filter((_, idx) => idx !== i) });
  }

  async function pickImage(file: File | undefined) {
    if (!file) return;
    if (file.size > 400 * 1024) {
      setErr('简图请小于 400KB（可以先压缩或截图裁小）');
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    set({ formationImage: dataUrl });
    setErr('');
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="教案库"
        description="按《义务教育体育课程标准（2022 年版）》组织：三维目标（运动能力 / 健康行为 / 体育品德）、分段教学表、教法学法、组织队形；本地保存，可挂到课次"
        actions={
          <>
            <Button variant="secondary" onClick={() => void handleSeed()}>
              <Sparkles size={16} />
              载入内置模板
            </Button>
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <FileUp size={16} />
              导入教案
            </Button>
            <Button onClick={() => void handleNew()}>
              <Plus size={16} />
              新建教案
            </Button>
          </>
        }
      />

      {msg ? <Notice tone="success">{msg}</Notice> : null}
      {err ? <Notice tone="error">{err}</Notice> : null}

      <div className="mb-4 flex gap-2">
        {(['mine', 'web'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={
              'rounded-lg px-3.5 py-1.5 text-sm font-medium transition ' +
              (tab === t
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50')
            }
          >
            {t === 'mine' ? `我的教案（${plans?.length ?? 0}）` : '联网参考'}
          </button>
        ))}
      </div>

      <PlanImport
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(id) => {
          setTab('mine');
          setActiveId(id);
          setImportOpen(false);
        }}
      />

      {tab === 'web' ? (
        <PlanWebSearch
          onImported={(id) => {
            setTab('mine');
            setActiveId(id);
          }}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[330px_1fr]">
          <Card className="overflow-hidden">
            <div className="space-y-2 border-b border-slate-200 p-4">
              <Input
                placeholder="全文搜索：课题 / 目标 / 内容 / 器材"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                className="py-1 text-xs"
              />
              <div className="flex gap-2">
                <Select value={stage} onChange={(e) => setStage(e.target.value)} className="w-24 py-1 text-xs">
                  <option value="">全学段</option>
                  {PLAN_STAGES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
                <Select value={sport} onChange={(e) => setSport(e.target.value)} className="py-1 text-xs">
                  <option value="">全部项目</option>
                  {PLAN_SPORTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
                <Select
                  value={grade}
                  onChange={(e) => setGrade(Number(e.target.value))}
                  className="w-24 py-1 text-xs"
                >
                  <option value={0}>全年级</option>
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {gradeLabel(g)}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex gap-2">
                <Select
                  value={unitId}
                  onChange={(e) => setUnitId(Number(e.target.value))}
                  className="py-1 text-xs"
                >
                  <option value={0}>全部单元</option>
                  {(units ?? []).map((u: Unit) => (
                    <option key={u.id} value={u.id}>
                      {u.sport} · {u.name}
                    </option>
                  ))}
                </Select>
                <Select
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                  className="w-28 py-1 text-xs"
                >
                  {DAY_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={templatesOnly}
                  onChange={(e) => setTemplatesOnly(e.target.checked)}
                />
                只看模板
              </label>
            </div>
            <div className="max-h-[64vh] overflow-auto">
              {filtered.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-400">
                  没有匹配的教案。可以点右上「载入内置模板」先拿 17 篇打底。
                </div>
              ) : (
                filtered.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActiveId(p.id!)}
                    className={
                      'block w-full border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ' +
                      (p.id === activeId ? 'bg-indigo-50/70' : '')
                    }
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-800">{p.title}</span>
                      {p.isTemplate ? <Badge tone="indigo">模板</Badge> : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      {p.stage ?? '初中'}
                      {p.sport ? <span>{p.sport}</span> : null}
                      {p.grade ? <span>{gradeLabel(p.grade)}</span> : null}
                      <span>{p.duration ?? 1} 课时</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </Card>

          {!active || !draft ? (
            <Card className="p-8">
              <EmptyState
                title="选一篇教案开始编辑"
                description="左侧选一篇，或点右上「新建教案」。内置模板可「从模板新建」，也可以复制后改成自己的版本。"
              />
            </Card>
          ) : (
            <Card className="p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <FileText size={16} className="text-indigo-600" />
                  <span>编号 #{active.id}</span>
                  <span>· 更新于 {new Date(active.updatedAt).toLocaleString('zh-CN')}</span>
                  {active.isTemplate ? <Badge tone="indigo">模板</Badge> : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {active.isTemplate ? (
                    <Button
                      variant="secondary"
                      onClick={async () => {
                        const id = await createFromTemplate(active.id!);
                        setActiveId(id);
                        setMsg('已从模板新建一份教案，改完保存即可');
                      }}
                    >
                      从此模板新建
                    </Button>
                  ) : null}
                  <Button variant="secondary" onClick={() => void handleCopy()}>
                    <Copy size={16} />
                    复制
                  </Button>
                  <Button variant="secondary" onClick={() => void handleSaveAsTemplate()}>
                    另存为模板
                  </Button>
                  <Button variant="secondary" onClick={() => handleExportWord()}>
                    <FileText size={16} />
                    导出 Word
                  </Button>
                  <Button variant="secondary" onClick={() => handlePrint()}>
                    <Printer size={16} />
                    打印 A4
                  </Button>
                  <Button variant="secondary" onClick={() => setConfirmDel(true)}>
                    <Trash2 size={16} />
                    删除
                  </Button>
                  <Button onClick={() => void handleSave()}>
                    <Save size={16} />
                    保存
                  </Button>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-4">
                <Field label="课题" className="md:col-span-2">
                  <Input value={draft.title ?? ''} onChange={(e) => set({ title: e.target.value })} />
                </Field>
                <Field label="学段">
                  <Select
                    value={draft.stage ?? '初中'}
                    onChange={(e) => set({ stage: e.target.value as LessonPlan['stage'] })}
                  >
                    {PLAN_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="年级">
                  <Select
                    value={draft.grade ?? ''}
                    onChange={(e) => set({ grade: Number(e.target.value) as Grade })}
                  >
                    <option value="">通用</option>
                    {GRADES.map((g) => (
                      <option key={g} value={g}>
                        {gradeLabel(g)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="班级">
                  <Input
                    value={draft.className ?? ''}
                    onChange={(e) => set({ className: e.target.value })}
                    placeholder="七年级1班（模板可留空）"
                  />
                </Field>
                <Field label="人数">
                  <Input
                    type="number"
                    min={1}
                    step={1}
                    value={draft.studentCount ?? ''}
                    onChange={(e) => set({ studentCount: e.target.value ? Number(e.target.value) : undefined })}
                    placeholder="45"
                  />
                </Field>
                <Field label="课时数">
                  <Input
                    type="number"
                    min={1}
                    step={1}
                    value={draft.duration ?? 1}
                    onChange={(e) => set({ duration: Number(e.target.value) })}
                  />
                </Field>
                <Field label="第几课时">
                  <Input
                    value={draft.lessonIndex ?? ''}
                    onChange={(e) => set({ lessonIndex: e.target.value })}
                    placeholder="第 2 课时"
                  />
                </Field>
                <Field label="运动项目">
                  <Select value={draft.sport ?? ''} onChange={(e) => set({ sport: e.target.value })}>
                    <option value="">未填</option>
                    {PLAN_SPORTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="场地">
                  <Input value={draft.venue ?? ''} onChange={(e) => set({ venue: e.target.value })} />
                </Field>
                <Field label="器材" className="md:col-span-2">
                  <Input
                    value={draft.equipment ?? ''}
                    onChange={(e) => set({ equipment: e.target.value })}
                    placeholder="篮球每 2 人 1 个、标志桶 8 个"
                  />
                </Field>
              </div>

              <div className="mt-4 text-xs text-slate-400">
                学习目标按 2022 课标核心素养三维写：运动能力、健康行为、体育品德；每节课留约 10 分钟体能练习。
              </div>
              <div className="mt-2 grid gap-3 md:grid-cols-3">
                <Field label="运动能力目标">
                  <Textarea
                    rows={3}
                    value={draft.objectiveAbility ?? ''}
                    onChange={(e) => set({ objectiveAbility: e.target.value })}
                    placeholder="能做出……，80% 学生……"
                  />
                </Field>
                <Field label="健康行为目标">
                  <Textarea
                    rows={3}
                    value={draft.objectiveHealth ?? ''}
                    onChange={(e) => set({ objectiveHealth: e.target.value })}
                    placeholder="知道……，会……，能自我调控强度"
                  />
                </Field>
                <Field label="体育品德目标">
                  <Textarea
                    rows={3}
                    value={draft.objectiveCharacter ?? ''}
                    onChange={(e) => set({ objectiveCharacter: e.target.value })}
                    placeholder="遵守规则、主动合作、坚持完成"
                  />
                </Field>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <Field label="教学重点">
                  <Input value={draft.keyPoint ?? ''} onChange={(e) => set({ keyPoint: e.target.value })} />
                </Field>
                <Field label="教学难点">
                  <Input
                    value={draft.difficultPoint ?? ''}
                    onChange={(e) => set({ difficultPoint: e.target.value })}
                  />
                </Field>
              </div>

              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700">教学内容与时间分配</span>
                  <span className="text-xs text-slate-400">合计 {totalMinutes} 分钟（建议 40–45）</span>
                </div>
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <Table>
                    <thead>
                      <tr>
                        <Th className="w-28">阶段</Th>
                        <Th className="w-20">时长(分)</Th>
                        <Th>内容与组织</Th>
                        <Th className="w-12" />
                      </tr>
                    </thead>
                    <tbody>
                      {segments.map((s, i) => (
                        <tr key={i} className="align-top">
                          <Td>
                            <Input
                              value={s.phase}
                              onChange={(e) => updateSegment(i, { phase: e.target.value })}
                              className="py-1 text-xs"
                            />
                          </Td>
                          <Td>
                            <Input
                              type="number"
                              min={1}
                              max={MAX_SEGMENT_MINUTES}
                              step={1}
                              value={s.minutes ?? ''}
                              onChange={(e) =>
                                updateSegment(i, { minutes: e.target.value ? Number(e.target.value) : undefined })
                              }
                              className="w-16 min-w-[56px] px-1 py-1 text-center text-xs"
                            />
                          </Td>
                          <Td>
                            <Textarea
                              rows={3}
                              value={s.content}
                              onChange={(e) => updateSegment(i, { content: e.target.value })}
                              className="py-1 text-xs"
                              placeholder="逐条写：练什么、做几次、怎么组织（含体能练习约 10 分钟）"
                            />
                          </Td>
                          <Td>
                            <button
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              onClick={() => removeSegment(i)}
                              title="删除这一行"
                            >
                              <X size={14} />
                            </button>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
                <div className="mt-2">
                  <Button variant="secondary" className="px-2 py-1 text-xs" onClick={addSegment}>
                    <Plus size={14} />
                    加一行
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <Field label="教法">
                  <Textarea
                    rows={3}
                    value={draft.teachingMethod ?? ''}
                    onChange={(e) => set({ teachingMethod: e.target.value })}
                    placeholder="讲解示范法、分组练习法、比赛法……"
                  />
                </Field>
                <Field label="学法">
                  <Textarea
                    rows={3}
                    value={draft.learningMethod ?? ''}
                    onChange={(e) => set({ learningMethod: e.target.value })}
                    placeholder="观察模仿、合作练习、自评互评……"
                  />
                </Field>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <Field label="组织队形（文字）">
                  <Textarea
                    rows={3}
                    value={draft.formation ?? ''}
                    onChange={(e) => set({ formation: e.target.value })}
                    placeholder="四列横队集合 → 分组散点练习 → 分组比赛"
                  />
                </Field>
                <Field label="组织队形简图（可上传图片，≤400KB）">
                  <div className="flex items-start gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                      <ImagePlus size={16} />
                      选择图片
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void pickImage(e.target.files?.[0])}
                      />
                    </label>
                    {draft.formationImage ? (
                      <div className="flex items-start gap-2">
                        <img
                          src={draft.formationImage}
                          alt="组织队形简图"
                          className="h-24 rounded border border-slate-200 object-contain"
                        />
                        <button
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          onClick={() => set({ formationImage: undefined })}
                          title="移除图片"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </Field>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-4">
                <Field label="预计练习密度">
                  <Input value={draft.density ?? ''} onChange={(e) => set({ density: e.target.value })} />
                </Field>
                <Field label="平均心率">
                  <Input value={draft.heartRate ?? ''} onChange={(e) => set({ heartRate: e.target.value })} />
                </Field>
                <Field label="关联单元">
                  <Select
                    value={draft.unitId ?? ''}
                    onChange={(e) => set({ unitId: e.target.value ? Number(e.target.value) : undefined })}
                  >
                    <option value="">不关联</option>
                    {(units ?? []).map((u: Unit) => (
                      <option key={u.id} value={u.id}>
                        {u.sport} · {u.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="标签（顿号或空格分隔）">
                  <Input
                    value={tagText}
                    onChange={(e) => { setTagText(e.target.value); if (activeId) sessionStorage.setItem(`pe-plan-draft-${activeId}`, JSON.stringify({ draft, tags: e.target.value })); }}
                    placeholder="新授、中考项目"
                  />
                </Field>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <Field label="安全提示">
                  <Textarea
                    rows={3}
                    value={draft.safety ?? ''}
                    onChange={(e) => set({ safety: e.target.value })}
                  />
                </Field>
                <Field label="课后反思">
                  <Textarea
                    rows={3}
                    value={draft.reflection ?? ''}
                    onChange={(e) => set({ reflection: e.target.value })}
                    placeholder="上完再回来补：哪里顺、哪里卡、下次怎么改"
                  />
                </Field>
              </div>
            </Card>
          )}
        </div>
      )}

      <Modal open={confirmDel} onClose={() => setConfirmDel(false)} title="删除这份教案？">
        <p className="text-sm text-slate-600">
          删除后已挂它上课的课次会解除关联，但课次本身和已记录的成绩不受影响。
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmDel(false)}>
            取消
          </Button>
          <Button variant="danger" onClick={() => void handleDelete()}>
            删除
          </Button>
        </div>
      </Modal>
      <Modal
        open={pendingCopy !== null}
        onClose={() => setPendingCopy(null)}
        title="发现未保存的教案草稿"
        description="选择复制或另存为模板时使用的版本。"
      >
        <p className="text-sm text-slate-600">当前草稿尚未保存。你可以先保存后继续，或按已保存版本继续，也可以取消操作。</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => setPendingCopy(null)}>取消</Button>
          <Button variant="secondary" onClick={() => void finishPendingCopy(false)}>按已保存版继续</Button>
          <Button onClick={() => void finishPendingCopy(true)}>先保存再继续</Button>
        </div>
      </Modal>
    </div>
  );
}

