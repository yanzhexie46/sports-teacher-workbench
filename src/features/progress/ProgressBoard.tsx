import { useState } from 'react';
import { useScopedQuery as useLiveQuery } from '../../lib/useScopedQuery';
import { SavedInput } from '../../components/SavedInput';
import { CalendarDays, CalendarPlus, ListChecks, Plus, Trash2, X } from 'lucide-react';
import {
  LESSON_STATUSES,
  WEEKDAY_LABELS,
  achievementTone,
  addSlot,
  createUnit,
  deleteLesson,
  deleteUnit,
  fillSchedule,
  getSemester,
  insertLesson,
  listLessons,
  listSlots,
  listUnits,
  removeSlot,
  timetableConflicts,
  updateSlotVenue,
  updateLesson,
  weekdayLabel,
} from '../../db/progress';
import type { Lesson } from '../../db/types';
import { attachPlanToLesson, listPlans } from '../../db/plans';
import { Badge, Button, Card, Field, Input, Modal, Select, Table, Td, Th } from '../../components/ui';
import { todayISO } from '../../lib/format';

export default function ProgressBoard({
  classId,
  semesterId,
  defaultDate,
}: {
  classId: number;
  semesterId: number;
  defaultDate?: string;
}) {
  const units = useLiveQuery(() => listUnits(classId, semesterId), [classId, semesterId]);
  const lessons = useLiveQuery(() => listLessons(classId, semesterId), [classId, semesterId]);
  const slots = useLiveQuery(() => listSlots(classId, semesterId), [classId, semesterId]);
  const conflicts = useLiveQuery(() => timetableConflicts(semesterId), [semesterId]);
  const semester = useLiveQuery(() => getSemester(semesterId), [semesterId]);
  const plans = useLiveQuery(() => listPlans(), []);
  const [attachLesson, setAttachLesson] = useState<Lesson | null>(null);
  const [attachId, setAttachId] = useState<number | ''>('');

  const [unitOpen, setUnitOpen] = useState(false);
  const [sport, setSport] = useState('篮球');
  const [unitName, setUnitName] = useState('');
  const [lessonCount, setLessonCount] = useState('6');
  const [error, setError] = useState('');

  const [slotOpen, setSlotOpen] = useState(false);
  const [slotWeekday, setSlotWeekday] = useState('1');
  const [slotPeriod, setSlotPeriod] = useState('3');
  const [slotVenue, setSlotVenue] = useState('');
  const [fillMsg, setFillMsg] = useState('');

  const [extraOpen, setExtraOpen] = useState(false);
  const [extraDate, setExtraDate] = useState(defaultDate ?? todayISO());
  const [extraPeriod, setExtraPeriod] = useState('3');
  const [extraUnit, setExtraUnit] = useState('');
  const [extraNote, setExtraNote] = useState('');

  const planned = (units ?? []).reduce((n, u) => n + u.lessonCount, 0);
  const done = (lessons ?? []).filter((l) => l.status === '已上');
  const scored = done.filter((l) => typeof l.achievement === 'number');
  const avg = scored.length
    ? Math.round(scored.reduce((n, l) => n + (l.achievement ?? 0), 0) / scored.length)
    : undefined;

  async function handleCreateUnit() {
    setError('');
    try {
      const count = Number(lessonCount);
      if (!Number.isSafeInteger(count) || count < 1) throw new Error('计划课时须为正整数');
      await createUnit({
        classId,
        semesterId,
        sport,
        name: unitName,
        lessonCount: Number(lessonCount) || 1,
      });
      setUnitName('');
      setUnitOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '添加失败');
    }
  }

  async function handleAddSlot() {
    setError('');
    try {
      await addSlot({
        classId,
        semesterId,
        weekday: Number(slotWeekday),
        period: Number(slotPeriod) || 1,
        venue: slotVenue,
      });
      setSlotOpen(false);
      setSlotVenue('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '添加失败');
    }
  }

  async function handleFill() {
    setError('');
    setFillMsg('');
    try {
      const r = await fillSchedule(classId, semesterId);
      const skip = r.conflicts > 0 ? `；另有 ${r.conflicts} 个时间点别的班已在上课，已跳过` : '';
      setFillMsg(
        (r.created === 0
          ? `没有可补的课次（空课时 ${r.freeSlots} 个，单元剩余课时 ${r.plannedLeft} 节）`
          : `已按课表排 ${r.created} 节课次${r.plannedLeft > 0 ? `，单元还剩 ${r.plannedLeft} 节没排` : ''}`) +
          skip,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '排课失败');
    }
  }

  async function handleInsertLesson() {
    setError('');
    try {
      if (!extraDate) throw new Error('请选择补课日期');
      const chosenPeriod = Number(extraPeriod);
      if (!Number.isInteger(chosenPeriod) || chosenPeriod < 1 || chosenPeriod > 12) throw new Error('节次须为 1 至 12');
      await insertLesson({
        classId,
        semesterId,
        date: extraDate,
        period: Number(extraPeriod) || 1,
        unitId: extraUnit ? Number(extraUnit) : undefined,
        note: extraNote,
      });
      setExtraOpen(false);
      setExtraNote('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '添加失败');
    }
  }

  const unitNameOf = (id?: number) => (units ?? []).find((u) => u.id === id);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { label: '单元', value: units?.length ?? 0, unit: '个' },
          { label: '计划课时', value: planned, unit: '节' },
          { label: '已排课次', value: lessons?.length ?? 0, unit: '节' },
          { label: '已完成', value: done.length, unit: '节' },
          { label: '平均达成度', value: avg ?? '—', unit: avg === undefined ? '' : '%' },
        ].map((s) => (
          <Card key={s.label} className="px-4 py-3">
            <div className="text-xs text-slate-500">{s.label}</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-xl font-semibold text-slate-900">{s.value}</span>
              <span className="text-xs text-slate-400">{s.unit}</span>
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <CalendarDays size={16} className="text-indigo-600" />
            固定课表
            <span className="text-xs font-normal text-slate-400">
              {semester
                ? `${semester.startDate} ~ ${semester.endDate}，按学校统一课表填`
                : '填这个班每周固定上课的时间'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
            variant="secondary"
            onClick={() => {
              setError('');
              setSlotOpen(true);
            }}
          >
              <Plus size={16} />
              添加时间点
            </Button>
            <Button onClick={handleFill}>
              <CalendarPlus size={16} />
              按课表排课
            </Button>
          </div>
        </div>

        {(slots ?? []).length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-400">
            还没有固定课表。加上「周几 · 第几节」，就能一次铺出整学期的课次。
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 px-5 py-4">
            {(slots ?? []).map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700"
              >
                {weekdayLabel(s.weekday)} · 第 {s.period} 节
                <SavedInput
                  key={`${classId}-${semesterId}-${s.id}-venue`}
                  aria-label={`${weekdayLabel(s.weekday)}第${s.period}节场地`}
                  defaultValue={s.venue ?? ''}
                  placeholder="场地"
                  className="w-24 border-0 bg-transparent px-1 py-0 text-xs shadow-none focus-visible:ring-1"
                  onBlur={(e) => void updateSlotVenue(s.id!, e.currentTarget.value)}
                />
                <button
                  type="button"
                  aria-label={`移除${weekdayLabel(s.weekday)}第${s.period}节固定课表`}
                  className="text-slate-400 transition hover:text-rose-600"
                  title="从课表移除"
                  onClick={() => void removeSlot(s.id!)}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            <span className="text-xs text-slate-400">共 {(slots ?? []).length} 个时间点／周</span>
          </div>
        )}

        {(conflicts ?? []).length > 0 ? (
          <div className="border-t border-amber-100 bg-amber-50/60 px-5 py-2 text-xs leading-relaxed text-amber-800">
            同一时间被多个班占用，一位老师没法同时上两节课，需要调整：
            {(conflicts ?? [])
              .slice(0, 3)
              .map((c) => ` ${weekdayLabel(c.weekday)} 第 ${c.period} 节（${c.classes.join(' / ')}）`)
              .join('；')}
            {(conflicts ?? []).length > 3 ? ` 等 ${(conflicts ?? []).length} 处` : ''}
          </div>
        ) : null}

        <div className="border-t border-slate-100 px-5 py-2 text-xs leading-relaxed text-slate-500">
          调休、运动会等冲突：在课次表把那一节改成「停课」并写清原因；事后要补上的，用课次表右上角「补一节课」单独加。
        </div>
        {fillMsg ? <div className="px-5 pb-2 text-xs text-emerald-600">{fillMsg}</div> : null}
        {error && !slotOpen && !extraOpen ? (
          <div className="px-5 pb-2 text-xs text-rose-600">{error}</div>
        ) : null}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <ListChecks size={16} className="text-indigo-600" />
            单元编排
            <span className="text-xs font-normal text-slate-400">按顺序推进，单元的课时会依次铺进课表空位</span>
          </div>
          <Button onClick={() => setUnitOpen(true)}>
            <Plus size={16} />
            添加单元
          </Button>
        </div>

        {(units ?? []).length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-400">
            还没有单元。先添加一个单元（例如「篮球 · 行进间运球」），单元的课时会按顺序铺进课表空位。
          </div>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th className="w-16">顺序</Th>
                <Th>项目</Th>
                <Th>单元名称</Th>
                <Th className="w-24">计划课时</Th>
                <Th className="w-28">已排课次</Th>
                <Th className="w-24">已完成</Th>
                <Th className="w-48">操作</Th>
              </tr>
            </thead>
            <tbody>
              {(units ?? []).map((u) => {
                const own = (lessons ?? []).filter((l) => l.unitId === u.id);
                const ownRegular = own.filter((l) => l.kind !== 'extra');
                const ownExtra = own.length - ownRegular.length;
                const ownDone = own.filter((l) => l.status === '已上').length;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <Td className="text-slate-400">{u.order}</Td>
                    <Td>
                      <Badge tone="indigo">{u.sport}</Badge>
                    </Td>
                    <Td className="font-medium text-slate-900">{u.name}</Td>
                    <Td>{u.lessonCount} 节</Td>
                    <Td className={ownRegular.length > u.lessonCount ? 'text-amber-600' : ''}>
                      <div>{ownRegular.length} 节</div>
                      {ownExtra > 0 ? (
                        <div className="text-[11px] font-normal text-slate-400">
                          另含 {ownExtra} 节补课
                        </div>
                      ) : null}
                    </Td>
                    <Td>{ownDone} 节</Td>
                    <Td>
                      <button
                        className="rounded p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        title="删除单元及其课次"
                        onClick={() => {
                          if (confirm(`删除单元「${u.name}」及其全部课次？`)) void deleteUnit(u.id!);
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <ListChecks size={16} className="text-slate-400" />
            课次与目标达成
            <span className="text-xs font-normal text-slate-400">
              课后回来改状态、填达成度，改动即时保存
            </span>
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              setError('');
              setExtraUnit('');
              setExtraOpen(true);
            }}
          >
            <Plus size={16} />
            补一节课
          </Button>
        </div>
        {(lessons ?? []).length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-400">
            还没有课次。先在上面填好固定课表，再点「按课表排课」。
          </div>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th className="w-16">序号</Th>
                <Th className="w-36">日期</Th>
                <Th className="w-20">节次</Th>
                <Th className="min-w-[200px]">单元 / 内容</Th>
                <Th className="w-32">状态</Th>
                <Th className="w-32">目标达成</Th>
                <Th className="w-44">教案</Th>
                <Th>备注</Th>
                <Th className="w-14" />
              </tr>
            </thead>
            <tbody>
              {(lessons ?? []).map((l) => {
                const unit = unitNameOf(l.unitId);
                return (
                  <tr key={l.id} className="hover:bg-slate-50/70">
                    <Td className="text-slate-400">{l.seq}</Td>
                    <Td className="whitespace-nowrap font-mono text-xs">
                      {l.date}
                      {l.kind === 'extra' ? (
                        <span className="ml-1 rounded bg-amber-50 px-1 py-0.5 font-sans text-[10px] text-amber-700">
                          补
                        </span>
                      ) : null}
                    </Td>
                    <Td className="text-slate-500">第 {l.period} 节</Td>
                    <Td>
                      {unit ? (
                        <span>
                          <span className="text-xs text-slate-400">{unit.sport} · </span>
                          <span className="text-slate-800">{unit.name}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">未挂单元</span>
                      )}
                    </Td>
                    <Td>
                      <Select
                        value={l.status}
                        className="py-1 text-xs"
                        onChange={(e) => void updateLesson(l.id!, { status: e.target.value as Lesson['status'] })}
                      >
                        {LESSON_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </Select>
                    </Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <SavedInput
                          key={`${classId}-${semesterId}-${l.id}-achievement`}
                          type="number"
                          min={0}
                          max={100}
                          defaultValue={l.achievement ?? ''}
                          placeholder="—"
                          className="w-20 py-1 text-xs"
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            if (!raw) { void updateLesson(l.id!, { achievement: undefined }); return; }
                            const value = Number(raw);
                            if (!Number.isFinite(value) || value < 0 || value > 100) { alert('达成度须为 0 到 100 之间的数值，未保存'); e.target.value = String(l.achievement ?? ''); return; }
                            if (l.status !== '已上') { alert('当前课次尚未标记为已上，达成度暂不保存'); e.target.value = String(l.achievement ?? ''); return; }
                            void updateLesson(l.id!, { achievement: value });
                          }}
                        />
                        {typeof l.achievement === 'number' ? (
                          <Badge tone={achievementTone(l.achievement)}>{l.achievement}%</Badge>
                        ) : null}
                      </div>
                    </Td>
                    <Td>
                      {(() => {
                        const plan = (plans ?? []).find((p) => p.id === l.planId);
                        return (
                          <div className="flex items-center gap-2">
                            <span className={plan ? 'truncate text-xs text-slate-700' : 'text-xs text-slate-400'}>
                              {plan ? plan.title : '未挂'}
                            </span>
                            <button
                              className="shrink-0 rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-500 hover:border-indigo-300 hover:text-indigo-600"
                              onClick={() => {
                                setAttachLesson(l);
                                setAttachId(l.planId ?? '');
                              }}
                            >
                              {plan ? '换' : '挂'}
                            </button>
                          </div>
                        );
                      })()}
                    </Td>
                    <Td>
                      <SavedInput
                        key={`${classId}-${semesterId}-${l.id}-note`}
                        defaultValue={l.note ?? ''}
                        placeholder="例如：雨天改室内、内容压缩"
                        className="py-1 text-xs"
                        onBlur={(e) => {
                          const note = e.target.value.trim();
                          if (note !== (l.note ?? '')) void updateLesson(l.id!, { note: note || undefined });
                        }}
                      />
                    </Td>
                    <Td>
                      <button
                        className="rounded p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        title="删除课次"
                        onClick={() => {
                          if (confirm(`删除第 ${l.seq} 次课（${l.date}）？`)) void deleteLesson(l.id!);
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <Modal
        open={unitOpen}
        title="添加单元"
        description="单元绑定在「班级 × 学期」上，各班的进度互不影响"
        onClose={() => setUnitOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setUnitOpen(false)}>
              取消
            </Button>
            <Button onClick={handleCreateUnit}>添加</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="运动项目">
            <Input value={sport} onChange={(e) => setSport(e.target.value)} placeholder="篮球 / 田径 / 体操" />
          </Field>
          <Field label="计划课时">
            <Input
              type="number"
              min={1}
              value={lessonCount}
              onChange={(e) => setLessonCount(e.target.value)}
            />
          </Field>
        </div>
        <Field label="单元名称" className="mt-3">
          <Input
            value={unitName}
            onChange={(e) => setUnitName(e.target.value)}
            placeholder="例如：行进间运球与传接球配合"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreateUnit();
            }}
          />
        </Field>
        {error ? <div className="mt-3 text-sm text-rose-600">{error}</div> : null}
      </Modal>

      <Modal
        open={slotOpen}
        title="添加固定课表时间点"
        description="照学校统一课表填：这个班每周几、第几节上体育"
        onClose={() => { setSlotOpen(false); setError(''); }}
        footer={
          <>
            <Button variant="secondary" onClick={() => { setSlotOpen(false); setError(''); }}>
              取消
            </Button>
            <Button onClick={handleAddSlot}>添加</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="星期">
            <Select value={slotWeekday} onChange={(e) => setSlotWeekday(e.target.value)}>
              {WEEKDAY_LABELS.map((label, i) => (
                <option key={label} value={i + 1}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="第几节">
            <Input
              type="number"
              min={1}
              max={12}
              value={slotPeriod}
              onChange={(e) => setSlotPeriod(e.target.value)}
            />
          </Field>
          <Field label="场地（选填）" className="col-span-2">
            <Input value={slotVenue} onChange={(e) => setSlotVenue(e.target.value)} placeholder="例如：田径场" />
          </Field>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          一个班一周几节体育，就加几个时间点；同一时间点全教师只能排一个班，和别的班撞了会提示是谁占着。
        </p>
        {error ? <div className="mt-2 text-sm text-rose-600">{error}</div> : null}
      </Modal>

      <Modal
        open={extraOpen}
        title="补一节课"
        description="调休补课、活动冲突后补上，或临时加课"
        onClose={() => { setExtraOpen(false); setError(''); }}
        footer={
          <>
            <Button variant="secondary" onClick={() => { setExtraOpen(false); setError(''); }}>
              取消
            </Button>
            <Button onClick={handleInsertLesson}>添加课次</Button>
          </>
        }
      >
        <div className="grid grid-cols-3 gap-3">
          <Field label="日期">
            <Input type="date" value={extraDate} onChange={(e) => setExtraDate(e.target.value)} />
          </Field>
          <Field label="第几节">
            <Input
              type="number"
              min={1}
              max={12}
              value={extraPeriod}
              onChange={(e) => setExtraPeriod(e.target.value)}
            />
          </Field>
          <Field label="挂到单元">
            <Select value={extraUnit} onChange={(e) => setExtraUnit(e.target.value)}>
              <option value="">不挂单元</option>
              {(units ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.sport} · {u.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="备注" className="mt-3">
          <Input
            value={extraNote}
            onChange={(e) => setExtraNote(e.target.value)}
            placeholder="例如：调休补课 / 运动会后补上"
          />
        </Field>
        {error ? <div className="mt-2 text-sm text-rose-600">{error}</div> : null}
      </Modal>

      <Modal
        open={!!attachLesson}
        title="给这节课挂教案"
        description={
          attachLesson
            ? `第 ${attachLesson.seq} 次课 · ${attachLesson.date} 第 ${attachLesson.period} 节`
            : ''
        }
        onClose={() => setAttachLesson(null)}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={async () => {
                if (!attachLesson) return;
                await attachPlanToLesson(attachLesson.id!, null);
                setAttachLesson(null);
              }}
            >
              解除挂载
            </Button>
            <Button variant="secondary" onClick={() => setAttachLesson(null)}>
              取消
            </Button>
            <Button
              onClick={async () => {
                if (!attachLesson) return;
                await attachPlanToLesson(attachLesson.id!, attachId === '' ? null : Number(attachId));
                setAttachLesson(null);
              }}
            >
              保存
            </Button>
          </>
        }
      >
        <Field label="选择教案">
          <Select value={attachId} onChange={(e) => setAttachId(e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">不挂教案</option>
            {(plans ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.sport && !p.title.startsWith(p.sport) ? `${p.sport} · ` : ''}
                {p.title}
              </option>
            ))}
          </Select>
        </Field>
        <p className="mt-2 text-xs text-slate-500">
          没找到合适的？去「教案库」新建一篇，或把课次里的做法存成模板，再回来挂上。
        </p>
      </Modal>
    </div>
  );
}

