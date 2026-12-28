import { useEffect, useMemo, useState } from 'react';
import { useScopedQuery as useLiveQuery } from '../lib/useScopedQuery';
import { SavedInput } from '../components/SavedInput';
import { Plus, Trash2, Users } from 'lucide-react';
import { db } from '../db/db';
import { getCurrentYear, listClasses, listStudentsOfClass } from '../db/repos';
import {
  ATTENDANCE,
  PHASES,
  addAthlete,
  addPlan,
  athleteStats,
  createTeam,
  deletePlan,
  deleteTeam,
  listAthletes,
  listLogDates,
  listPlans,
  listTeams,
  logsOfDate,
  markAllPresent,
  removeAthlete,
  saveLog,
  updateAthlete,
  updatePlan,
} from '../db/teams';
import type { TrainingLog, TrainingPlan } from '../db/types';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
} from '../components/ui';

type Tab = 'roster' | 'plans' | 'logs' | 'archive';

const TABS: { key: Tab; label: string }[] = [
  { key: 'roster', label: '队员' },
  { key: 'plans', label: '训练计划' },
  { key: 'logs', label: '训练日志' },
  { key: 'archive', label: '成绩档案' },
];

export default function TeamPage() {
  const [teamId, setTeamId] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('roster');
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const teams = useLiveQuery(() => listTeams(), []);

  useEffect(() => {
    if (teams && teams.length && !teams.some((t) => t.id === teamId)) {
      setTeamId(teams[0].id!);
    }
    if (teams && teams.length === 0) setTeamId(null);
  }, [teams, teamId]);

  const team = teams?.find((t) => t.id === teamId);

  return (
    <div>
      <PageHeader
        title="运动队"
        description="带训计划、每次训练的出勤与负荷、队内运动员的成绩档案"
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus size={16} /> 新建运动队
          </Button>
        }
      />

      {teams && teams.length === 0 ? (
        <EmptyState
          title="还没有运动队"
          description="先建一支队（例如「校田径队」），再把学生加进队伍。"
          action={<Button onClick={() => setCreating(true)}>新建运动队</Button>}
        />
      ) : (
        <>
          <Card className="mb-4">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="选择运动队" className="min-w-[260px]">
                <Select value={teamId ?? ''} onChange={(e) => setTeamId(Number(e.target.value))}>
                  {(teams ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.sport}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex-1 text-sm text-slate-500">
                {team ? (
                  <span>
                    {team.sport} · 教练 {team.coach || '未填写'}
                  </span>
                ) : null}
              </div>
              <Button variant="ghost" onClick={() => setConfirmDelete(true)} disabled={!teamId}>
                <Trash2 size={16} /> 删除本队
              </Button>
            </div>
          </Card>

          <div className="mb-4 flex gap-1 border-b border-slate-200">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={
                  tab === t.key
                    ? 'border-b-2 border-indigo-500 px-4 py-2 text-sm font-medium text-indigo-600'
                    : 'border-b-2 border-transparent px-4 py-2 text-sm text-slate-500 hover:text-slate-700'
                }
              >
                {t.label}
              </button>
            ))}
          </div>

          {notice && <div className="mb-3 rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-700">{notice}</div>}

          {teamId && tab === 'roster' && <Roster teamId={teamId} onNotice={setNotice} />}
          {teamId && tab === 'plans' && <Plans teamId={teamId} onNotice={setNotice} />}
          {teamId && tab === 'logs' && <Logs teamId={teamId} onNotice={setNotice} />}
          {teamId && tab === 'archive' && <Archive teamId={teamId} />}
        </>
      )}

      {creating && (
        <NewTeamModal
          onClose={() => setCreating(false)}
          onDone={(id) => {
            setCreating(false);
            setTeamId(id);
            setNotice('已创建运动队');
          }}
        />
      )}

      {confirmDelete && teamId && (
        <ConfirmDialog
          open={confirmDelete}
          title="删除这支运动队？"
          message="队员名单、训练计划和训练日志会一起删除，学生档案不受影响。"
          confirmText="删除"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await deleteTeam(teamId);
            setConfirmDelete(false);
            setNotice('已删除运动队');
          }}
        />
      )}
    </div>
  );
}

function NewTeamModal({ onClose, onDone }: { onClose: () => void; onDone: (id: number) => void }) {
  const [name, setName] = useState('校田径队');
  const [sport, setSport] = useState('田径');
  const [coach, setCoach] = useState('');
  const [error, setError] = useState('');

  return (
    <Modal open title="新建运动队" onClose={onClose}>
      <div className="space-y-3">
        <Field label="队名">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：校田径队" />
        </Field>
        <Field label="项目">
          <Select value={sport} onChange={(e) => setSport(e.target.value)}>
            {['田径', '篮球', '足球', '排球', '乒乓球', '健美操', '跳绳'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>
        <Field label="教练">
          <Input value={coach} onChange={(e) => setCoach(e.target.value)} placeholder="选填" />
        </Field>
        {error && <div className="text-sm text-rose-600">{error}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            onClick={async () => {
              const r = await createTeam({ name, sport, coach });
              if (!r.ok) return setError(r.message);
              onDone(r.id as number);
            }}
          >
            创建
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Roster({ teamId, onNotice }: { teamId: number; onNotice: (s: string) => void }) {
  const rows = useLiveQuery(() => listAthletes(teamId), [teamId]);
  const classes = useLiveQuery(async () => {
    const y = await getCurrentYear();
    return y?.id ? listClasses(y.id) : [];
  }, []);
  const [classId, setClassId] = useState<number | null>(null);
  const [studentId, setStudentId] = useState<number | null>(null);
  const [event, setEvent] = useState('');

  useEffect(() => {
    if (classes && classes.length && !classes.some((c) => c.id === classId)) setClassId(classes[0].id!);
  }, [classes, classId]);

  const students = useLiveQuery(
    async () => (classId ? (await listStudentsOfClass(classId)).map((r) => r.student) : []),
    [classId],
  );

  return (
    <Card>
      <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 pb-4">
        <Field label="班级" className="min-w-[160px]">
          <Select
            value={classId ?? ''}
            onChange={(e) => {
              setClassId(Number(e.target.value));
              setStudentId(null);
            }}
          >
            {(classes ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.grade}年级{c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="学生" className="min-w-[180px]">
          <Select value={studentId ?? ''} onChange={(e) => setStudentId(Number(e.target.value))}>
            <option value="">选择学生</option>
            {(students ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="专项" className="w-40">
          <Input value={event} onChange={(e) => setEvent(e.target.value)} placeholder="如 100 米 / 跳远" />
        </Field>
        <Button
          disabled={!studentId}
          onClick={async () => {
            if (!studentId) return;
            const r = await addAthlete({ teamId, studentId, event });
            if (!r.ok) return onNotice(r.message);
            onNotice('已加入队伍');
            setStudentId(null);
            setEvent('');
          }}
        >
          <Plus size={16} /> 加入队伍
        </Button>
        <div className="ml-auto text-sm text-slate-500">共 {rows?.length ?? 0} 人</div>
      </div>

      {!rows || rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-400">还没有队员，先在上方选择学生加入。</div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th className="w-14">序号</Th>
              <Th>姓名</Th>
              <Th>班级</Th>
              <Th className="w-44">专项</Th>
              <Th className="w-32">加入日期</Th>
              <Th className="w-20">操作</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ athlete, student, cls }, i) => (
              <tr key={athlete.id}>
                <Td className="text-slate-400">{i + 1}</Td>
                <Td className="font-medium">
                  {student.name}
                  <span className="ml-2 text-xs text-slate-400">{student.gender}</span>
                </Td>
                <Td className="text-slate-600">{cls ? `${cls.grade}年级${cls.name}` : '—'}</Td>
                <Td>
                  <SavedInput
                    key={`${teamId}-${athlete.id}-event`}
                    defaultValue={athlete.event ?? ''}
                    placeholder="专项"
                    onBlur={async (e) => {
                      const v = e.target.value.trim();
                      if (v !== (athlete.event ?? '')) await updateAthlete(athlete.id!, { event: v || undefined });
                    }}
                  />
                </Td>
                <Td className="text-slate-500">{athlete.joinedAt || '—'}</Td>
                <Td>
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      if (!confirm('确认移出该队员？这将删除其在本队的全部训练日志。')) return;
                      await removeAthlete(athlete.id!);
                      onNotice('已移出队伍');
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function Plans({ teamId, onNotice }: { teamId: number; onNotice: (s: string) => void }) {
  const plans = useLiveQuery(() => listPlans(teamId), [teamId]);
  const [open, setOpen] = useState(false);

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm text-slate-500">按阶段和周期排训练内容，改完直接失焦保存。</div>
        <Button onClick={() => setOpen(true)}>
          <Plus size={16} /> 添加周计划
        </Button>
      </div>
      {!plans || plans.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-400">还没有训练计划。</div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th className="w-28">阶段</Th>
              <Th className="w-20">周次</Th>
              <Th>训练内容</Th>
              <Th className="w-28">负荷量</Th>
              <Th className="w-24">强度</Th>
              <Th className="w-16">操作</Th>
            </tr>
          </thead>
          <tbody>
            {plans.map((p) => (
              <tr key={p.id}>
                <Td>
                  <Select
                    value={p.phase}
                    onChange={async (e) => {
                      try { await updatePlan(p.id!, { phase: e.target.value as TrainingPlan['phase'] }); } catch(error) { onNotice(error instanceof Error ? error.message : '修改失败'); }
                    }}
                  >
                    {PHASES.map((ph) => (
                      <option key={ph}>{ph}</option>
                    ))}
                  </Select>
                </Td>
                <Td className="text-slate-500">第 {p.weekNo} 周</Td>
                <Td>
                  <SavedInput
                    key={`${teamId}-${p.id}-content`}
                    defaultValue={p.content}
                    onBlur={async (e) => {
                      const v = e.target.value.trim();
                      if (v && v !== p.content) await updatePlan(p.id!, { content: v });
                    }}
                  />
                </Td>
                <Td>
                  <SavedInput
                    key={`${teamId}-${p.id}-volume`}
                    defaultValue={p.volume ?? ''}
                    placeholder="如 3×200m"
                    onBlur={async (e) => {
                      const v = e.target.value.trim();
                      if (v !== (p.volume ?? '')) await updatePlan(p.id!, { volume: v || undefined });
                    }}
                  />
                </Td>
                <Td>
                  <SavedInput
                    key={`${teamId}-${p.id}-intensity`}
                    defaultValue={p.intensity ?? ''}
                    placeholder="中/大"
                    onBlur={async (e) => {
                      const v = e.target.value.trim();
                      if (v !== (p.intensity ?? '')) await updatePlan(p.id!, { intensity: v || undefined });
                    }}
                  />
                </Td>
                <Td>
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      if (!confirm('确认删除该周训练计划？')) return;
                      await deletePlan(p.id!);
                      onNotice('已删除该周计划');
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {open && (
        <AddPlanModal
          teamId={teamId}
          nextWeek={Math.max(0, ...(plans ?? []).map((plan) => plan.weekNo)) + 1}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            onNotice('已添加周计划');
          }}
        />
      )}
    </Card>
  );
}

function AddPlanModal({
  teamId,
  nextWeek,
  onClose,
  onDone,
}: {
  teamId: number;
  nextWeek: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<TrainingPlan['phase']>('准备期');
  const [weekNo, setWeekNo] = useState(nextWeek);
  const [content, setContent] = useState('');
  const [volume, setVolume] = useState('');
  const [intensity, setIntensity] = useState('中');
  const [error, setError] = useState('');

  return (
    <Modal open title="添加周计划" onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="阶段">
            <Select value={phase} onChange={(e) => setPhase(e.target.value as TrainingPlan['phase'])}>
              {PHASES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </Select>
          </Field>
          <Field label="周次">
            <Input type="number" value={weekNo} onChange={(e) => setWeekNo(Number(e.target.value))} />
          </Field>
        </div>
        <Field label="训练内容">
          <Input value={content} onChange={(e) => setContent(e.target.value)} placeholder="例如：起跑器练习 + 30m 加速跑" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="负荷量">
            <Input value={volume} onChange={(e) => setVolume(e.target.value)} placeholder="如 6×30m" />
          </Field>
          <Field label="强度">
            <Select value={intensity} onChange={(e) => setIntensity(e.target.value)}>
              {['小', '中', '中大', '大'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </Select>
          </Field>
        </div>
        {error && <div className="text-sm text-rose-600">{error}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            onClick={async () => {
              const r = await addPlan({ teamId, phase, weekNo, content, volume: volume || undefined, intensity });
              if (!r.ok) return setError(r.message);
              onDone();
            }}
          >
            添加
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Logs({ teamId, onNotice }: { teamId: number; onNotice: (s: string) => void }) {
  const rows = useLiveQuery(() => listAthletes(teamId), [teamId]);
  const dates = useLiveQuery(() => listLogDates(teamId), [teamId]);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [version, setVersion] = useState(0);

  const logs = useLiveQuery(() => logsOfDate(teamId, date), [teamId, date, version]);
  const byAthlete = useMemo(() => {
    const m = new Map<number, TrainingLog>();
    (logs ?? []).forEach((l) => {
      if (l.athleteId) m.set(l.athleteId, l);
    });
    return m;
  }, [logs]);

  const save = async (athleteId: number, patch: Partial<TrainingLog>) => {
    if (!date) { onNotice('请选择训练日期'); return; }
    if (!logs) return;
    if (patch.completion !== undefined && (!Number.isFinite(patch.completion) || patch.completion < 0 || patch.completion > 100)) { onNotice('完成度须在 0–100% 之间'); return; }
    if (patch.rpe !== undefined && (!Number.isFinite(patch.rpe) || patch.rpe < 1 || patch.rpe > 10)) { onNotice('RPE 须在 1–10 之间'); return; }
    if (patch.duration !== undefined && (!Number.isFinite(patch.duration) || patch.duration <= 0)) { onNotice('训练时长须大于 0 分钟'); return; }
    await saveLog({ teamId, date, athleteId, ...patch });
    setVersion((v) => v + 1);
  };

  return (
    <Card>
      <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 pb-4">
        <Field label="训练日期" className="w-44">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Button
          variant="secondary"
          onClick={async () => {
            if (!date) { onNotice('请选择训练日期'); return; }
            if ((logs ?? []).some((log) => log.attendance === '请假' || log.attendance === '缺席') && !confirm(`${date} 已有请假或缺席记录，确定全部改为出勤吗？`)) return;
            await markAllPresent(teamId, date, (rows ?? []).map((r) => r.athlete));
            setVersion((v) => v + 1);
            onNotice(`已把 ${date} 全部标记为出勤`);
          }}
        >
          <Users size={16} /> 全员出勤
        </Button>
        {!date ? <p className="text-sm text-rose-600">请选择训练日期后录入</p> : null}
        <div className="ml-auto text-sm text-slate-500">
          已记录 {byAthlete.size} / {rows?.length ?? 0} 人
        </div>
      </div>

      {dates && dates.length > 0 && (
        <div className="flex flex-wrap gap-2 py-3">
          {dates.slice(0, 8).map((d) => (
            <button
              key={d}
              onClick={() => setDate(d)}
              className={
                d === date
                  ? 'rounded-full bg-indigo-50 px-3 py-1 text-xs text-indigo-700'
                  : 'rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-500 hover:border-slate-300'
              }
            >
              {d}
            </button>
          ))}
        </div>
      )}

      {!rows || rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-400">队伍里还没有队员。</div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th className="w-14">序号</Th>
              <Th>姓名</Th>
              <Th className="w-28">出勤</Th>
              <Th className="w-24">完成度</Th>
              <Th className="w-24">RPE</Th>
              <Th className="w-28">时长(分)</Th>
              <Th>备注</Th>
            </tr>
          </thead>
          <tbody>
            {(logs && date ? rows : []).map(({ athlete, student }, i) => {
              const log = byAthlete.get(athlete.id!);
              return (
                <tr key={athlete.id}>
                  <Td className="text-slate-400">{i + 1}</Td>
                  <Td className="font-medium">{student.name}</Td>
                  <Td>
                    <Select
                      value={log?.attendance ?? ''}
                      onChange={(e) =>
                        save(athlete.id!, { attendance: (e.target.value || undefined) as TrainingLog['attendance'] })
                      }
                    >
                      <option value="">未记录</option>
                      {ATTENDANCE.map((a) => (
                        <option key={a}>{a}</option>
                      ))}
                    </Select>
                  </Td>
                  <Td>
                    <SavedInput
                      key={`${teamId}-${date}-${athlete.id}-completion`}
                      type="number"
                      min={0} max={100}
                      defaultValue={log?.completion ?? ''}
                      placeholder="%"
                      onBlur={(e) => save(athlete.id!, { completion: e.target.value ? Number(e.target.value) : undefined })}
                    />
                  </Td>
                  <Td>
                    <SavedInput
                      key={`${teamId}-${date}-${athlete.id}-rpe`}
                      type="number"
                      min={1} max={10}
                      defaultValue={log?.rpe ?? ''}
                      placeholder="1-10"
                      onBlur={(e) => save(athlete.id!, { rpe: e.target.value ? Number(e.target.value) : undefined })}
                    />
                  </Td>
                  <Td>
                    <SavedInput
                      key={`${teamId}-${date}-${athlete.id}-duration`}
                      type="number"
                      min={0}
                      defaultValue={log?.duration ?? ''}
                      placeholder="分钟"
                      onBlur={(e) => save(athlete.id!, { duration: e.target.value ? Number(e.target.value) : undefined })}
                    />
                  </Td>
                  <Td>
                    <SavedInput
                      key={`${teamId}-${date}-${athlete.id}-note`}
                      defaultValue={log?.note ?? ''}
                      placeholder="伤情 / 状态"
                      onBlur={(e) => save(athlete.id!, { note: e.target.value.trim() || undefined })}
                    />
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}

function Archive({ teamId }: { teamId: number }) {
  const stats = useLiveQuery(() => athleteStats(teamId), [teamId]);
  const [studentId, setStudentId] = useState<number | null>(null);

  const results = useLiveQuery(async () => {
    if (!studentId) return [];
    const rows = await db.results.where('studentId').equals(studentId).toArray();
    const out: { id?: number; event: string; result?: string; rank?: number; points?: number }[] = [];
    for (const r of rows) {
      const ev = await db.meetEvents.get(r.eventId);
      out.push({
        id: r.id,
        event: ev ? `${ev.name} · ${ev.group}` : '未知项目',
        result: r.result,
        rank: r.rank,
        points: r.points,
      });
    }
    return out;
  }, [studentId]);

  const tests = useLiveQuery(async () => {
    if (!studentId) return [];
    const rows = await db.fitnessTests.where('studentId').equals(studentId).toArray();
    return rows.sort((a, b) => b.testedAt.localeCompare(a.testedAt)).slice(0, 6);
  }, [studentId]);

  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-3 text-sm text-slate-500">训练出勤与负荷汇总，点一行查看这名运动员的成绩档案。</div>
        {!stats || stats.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400">还没有队员数据。</div>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>姓名</Th>
                <Th>班级</Th>
                <Th>专项</Th>
                <Th className="w-24">训练次数</Th>
                <Th className="w-36">出勤 / 请假 / 缺席</Th>
                <Th className="w-24">出勤率</Th>
                <Th className="w-20">平均 RPE</Th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr
                  key={s.studentId}
                  className={studentId === s.studentId ? 'bg-indigo-50/60' : 'cursor-pointer hover:bg-slate-50'}
                  onClick={() => setStudentId(studentId === s.studentId ? null : s.studentId)}
                >
                  <Td className="font-medium">{s.name}</Td>
                  <Td className="text-slate-600">{s.className}</Td>
                  <Td className="text-slate-600">{s.event || '—'}</Td>
                  <Td className="text-slate-600">{s.sessions}</Td>
                  <Td>
                    <span className="text-green-600">{s.present}</span>
                    <span className="text-slate-300"> / </span>
                    <span className="text-amber-600">{s.leave}</span>
                    <span className="text-slate-300"> / </span>
                    <span className="text-rose-600">{s.absent}</span>
                  </Td>
                  <Td>
                    <Badge tone={!s.sessions ? 'slate' : s.rate >= 90 ? 'green' : s.rate >= 70 ? 'amber' : 'rose'}>{s.sessions ? `${s.rate}%` : '—'}</Badge>
                  </Td>
                  <Td className="text-slate-600">{s.avgRpe ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {studentId && (
        <div className="grid grid-cols-2 gap-4">
          <Card>
            <div className="mb-2 text-sm font-medium text-slate-700">运动会成绩</div>
            {!results || results.length === 0 ? (
              <div className="py-6 text-center text-sm text-slate-400">没有参赛记录。</div>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {results.map((r) => (
                  <li key={r.id} className="flex items-center justify-between py-2">
                    <span className="text-slate-600">{r.event}</span>
                    <span className="text-slate-500">
                      {r.result} {r.rank ? `· 第 ${r.rank} 名` : ''} {r.points ? `· ${r.points} 分` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <div className="mb-2 text-sm font-medium text-slate-700">体测记录（最近 6 条）</div>
            {!tests || tests.length === 0 ? (
              <div className="py-6 text-center text-sm text-slate-400">没有体测数据。</div>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {tests.map((t) => (
                  <li key={t.id} className="flex items-center justify-between py-2">
                    <span className="text-slate-600">{t.item}</span>
                    <span className="text-slate-500">
                      {t.value} {t.unit} {t.level ? `· ${t.level}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

