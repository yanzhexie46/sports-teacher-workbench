import { db } from './db';
import type {
  Athlete,
  ClassRecord,
  Student,
  Team,
  TrainingLog,
  TrainingPlan,
} from './types';

export const PHASES: TrainingPlan['phase'][] = ['准备期', '竞赛期', '恢复期'];
export const ATTENDANCE: NonNullable<TrainingLog['attendance']>[] = ['出勤', '请假', '缺席'];

export function attendanceTone(a?: TrainingLog['attendance']) {
  if (a === '出勤') return 'green' as const;
  if (a === '请假') return 'amber' as const;
  if (a === '缺席') return 'rose' as const;
  return 'slate' as const;
}

export async function listTeams(): Promise<Team[]> {
  const all = await db.teams.toArray();
  return all.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
}

export async function createTeam(input: { name: string; sport: string; coach?: string }) {
  const name = input.name.trim();
  if (!name) return { ok: false as const, message: '请填写队名' };
  const dup = await db.teams.filter((t) => t.name === name).first();
  if (dup) return { ok: false as const, message: '已有同名运动队' };
  const id = await db.teams.add({ name, sport: input.sport, coach: input.coach || undefined });
  return { ok: true as const, id };
}

export async function deleteTeam(teamId: number) {
  await db.transaction('rw', [db.teams, db.athletes, db.trainingPlans, db.trainingLogs], async () => {
    await db.athletes.where('teamId').equals(teamId).delete();
    await db.trainingPlans.where('teamId').equals(teamId).delete();
    await db.trainingLogs.where('teamId').equals(teamId).delete();
    await db.teams.delete(teamId);
  });
}

export interface AthleteRow {
  athlete: Athlete;
  student: Student;
  cls?: ClassRecord;
}

export async function listAthletes(teamId: number): Promise<AthleteRow[]> {
  const athletes = await db.athletes.where('teamId').equals(teamId).toArray();
  const currentYear = await db.years.filter((y) => y.isCurrent).first();
  const rows: AthleteRow[] = [];
  for (const athlete of athletes) {
    const student = await db.students.get(athlete.studentId);
    if (!student) continue;
    const enrs = await db.enrollments.where('studentId').equals(athlete.studentId).toArray();
    let cls: ClassRecord | undefined;
    let picked = false;
    if (currentYear?.id) {
      for (const e of enrs) {
        const c = await db.classes.get(e.classId);
        if (c && c.yearId === currentYear.id) {
          cls = c;
          picked = true;
          break;
        }
      }
    }
    if (!picked && enrs.length) {
      const latest = enrs[enrs.length - 1];
      cls = await db.classes.get(latest.classId);
    }
    rows.push({ athlete, student, cls });
  }
  return rows.sort(
    (a, b) => (a.cls?.grade ?? 0) - (b.cls?.grade ?? 0) || a.student.name.localeCompare(b.student.name, 'zh-Hans-CN'),
  );
}

export async function addAthlete(input: { teamId: number; studentId: number; event?: string }) {
  const dup = await db.athletes
    .where('teamId')
    .equals(input.teamId)
    .filter((a) => a.studentId === input.studentId)
    .first();
  if (dup) return { ok: false as const, message: '该学生已在这支队伍里' };
  await db.athletes.add({
    teamId: input.teamId,
    studentId: input.studentId,
    event: input.event || undefined,
    joinedAt: new Date().toISOString().slice(0, 10),
  });
  return { ok: true as const };
}

export async function updateAthlete(id: number, patch: Partial<Athlete>) {
  await db.athletes.update(id, patch);
}

export async function removeAthlete(id: number) {
  await db.transaction('rw', [db.athletes, db.trainingLogs], async () => {
    await db.athletes.delete(id);
    await db.trainingLogs.filter((l) => l.athleteId === id).delete();
  });
}

export async function listPlans(teamId: number): Promise<TrainingPlan[]> {
  const plans = await db.trainingPlans.where('teamId').equals(teamId).toArray();
  const order = (p: TrainingPlan) => PHASES.indexOf(p.phase);
  return plans.sort((a, b) => order(a) - order(b) || a.weekNo - b.weekNo);
}

export async function addPlan(input: Omit<TrainingPlan, 'id'>) {
  if (!input.content.trim()) return { ok: false as const, message: '请填写训练内容' };
  if (!Number.isSafeInteger(input.weekNo) || input.weekNo < 1) return { ok: false as const, message: '周次须为正整数' };
  const duplicate = await db.trainingPlans.where('teamId').equals(input.teamId).filter((plan) => plan.phase === input.phase && plan.weekNo === input.weekNo).first();
  if (duplicate) return { ok: false as const, message: '该阶段的这一周已有训练计划' };
  const id = await db.trainingPlans.add({ ...input, content: input.content.trim() });
  return { ok: true as const, id };
}

export async function updatePlan(id: number, patch: Partial<TrainingPlan>) {
  await db.transaction('rw',db.trainingPlans,async () => {
    const current=await db.trainingPlans.get(id);
    if (!current) throw new Error('计划不存在');
    const next={...current,...patch};
    if (!Number.isSafeInteger(next.weekNo) || next.weekNo < 1) throw new Error('周次须为正整数');
    const duplicate=await db.trainingPlans.where('teamId').equals(next.teamId).filter(p => p.id !== id && p.phase === next.phase && p.weekNo === next.weekNo).first();
    if (duplicate) throw new Error('该阶段的这一周已有训练计划');
    await db.trainingPlans.update(id,patch);
  });
}

export async function deletePlan(id: number) {
  await db.trainingPlans.delete(id);
}

export async function logsOfDate(teamId: number, date: string): Promise<TrainingLog[]> {
  return db.trainingLogs.where('teamId').equals(teamId).filter((l) => l.date === date).toArray();
}

export async function listLogDates(teamId: number): Promise<string[]> {
  const logs = await db.trainingLogs.where('teamId').equals(teamId).toArray();
  return Array.from(new Set(logs.map((l) => l.date))).sort((a, b) => b.localeCompare(a));
}

export async function saveLog(input: {
  teamId: number;
  date: string;
  athleteId?: number;
  attendance?: TrainingLog['attendance'];
  completion?: number;
  rpe?: number;
  duration?: number;
  note?: string;
}) {
  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !Number.isFinite(Date.parse(input.date))) throw new Error('请选择有效训练日期');
  const existing = await db.trainingLogs
    .where('teamId')
    .equals(input.teamId)
    .filter((l) => l.date === input.date && l.athleteId === input.athleteId)
    .first();
  if (existing?.id) {
    const next={...existing,...input};
    if (!next.attendance && next.completion === undefined && next.rpe === undefined && next.duration === undefined && !next.note?.trim()) await db.trainingLogs.delete(existing.id);
    else await db.trainingLogs.update(existing.id, input);
    return;
  }
  if (!input.attendance && input.completion === undefined && input.rpe === undefined && input.duration === undefined && !input.note?.trim()) return;
  await db.trainingLogs.add(input);
}

export async function markAllPresent(teamId: number, date: string, athletes: Athlete[]) {
  if (!date) throw new Error('请选择训练日期');
  for (const a of athletes) {
    await saveLog({ teamId, date, athleteId: a.id, attendance: '出勤' });
  }
}

export interface AthleteStat {
  athleteId?: number;
  studentId: number;
  name: string;
  className: string;
  event?: string;
  sessions: number;
  present: number;
  leave: number;
  absent: number;
  rate: number;
  avgRpe?: number;
}

export async function athleteStats(teamId: number): Promise<AthleteStat[]> {
  const rows = await listAthletes(teamId);
  const logs = await db.trainingLogs.where('teamId').equals(teamId).toArray();
  return rows.map(({ athlete, student, cls }) => {
    const mine = logs.filter((l) => l.athleteId === athlete.id && l.attendance);
    const present = mine.filter((l) => l.attendance === '出勤').length;
    const leave = mine.filter((l) => l.attendance === '请假').length;
    const absent = mine.filter((l) => l.attendance === '缺席').length;
    const rpes = logs.filter(l => l.athleteId === athlete.id).map((l) => l.rpe).filter((v): v is number => typeof v === 'number');
    return {
      athleteId: athlete.id,
      studentId: student.id!,
      name: student.name,
      className: cls ? `${cls.grade}年级${cls.name}` : '—',
      event: athlete.event,
      sessions: mine.length,
      present,
      leave,
      absent,
      rate: mine.length ? Math.round((present / mine.length) * 100) : 0,
      avgRpe: rpes.length ? Math.round((rpes.reduce((s, v) => s + v, 0) / rpes.length) * 10) / 10 : undefined,
    };
  });
}

