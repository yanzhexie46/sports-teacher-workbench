import type { ClassRecord, Enrollment, Entry, Meet, MeetEntryRules, MeetEvent, Student } from './types';

export type EventKind = 'individual' | 'relay' | 'team';
export function eventKind(event?: Pick<MeetEvent,'eventType'|'name'>): EventKind {
  if (event?.eventType === 'relay' || event?.eventType === 'team') return event.eventType;
  if (!event?.eventType && /接力/.test(event?.name ?? '')) return 'relay';
  if (!event?.eventType && /集体|团体|跳长绳/.test(event?.name ?? '')) return 'team';
  return 'individual';
}
export function entryMemberIds(entry: Pick<Entry,'studentId'|'relayMembers'|'members'>): number[] {
  return [...new Set(entry.members?.length ? entry.members : entry.relayMembers?.length ? entry.relayMembers : [entry.studentId])];
}
export interface EntryContext { meet: Meet; events: MeetEvent[]; entries: Entry[]; students: Student[]; classes: ClassRecord[]; enrollments: Enrollment[] }
export interface EntryCandidate { id?: number; event: MeetEvent; classId: number; studentId: number; relayMembers?: number[]; members?: number[] }
export interface EntryIssue { code: string; severity: 'warning' | 'blocked'; message: string }
export interface EntryValidation { status: 'pass' | 'warning' | 'blocked'; issues: EntryIssue[] }
export const RULE_LABELS: Array<[keyof MeetEntryRules,string]> = [
  ['athletesPerClass','每班运动员总人数'],['malePerClass','每班男生人数'],['femalePerClass','每班女生人数'],
  ['individualPerPerson','每人普通项目数'],['relayPerPerson','每人接力项目数'],['teamPerPerson','每人集体项目数'],['entriesPerClass','每项每班默认人数／队数'],
];
export function validateRuleValues(rules: MeetEntryRules) {
  for (const [key,label] of RULE_LABELS) if (rules[key] !== undefined && (!Number.isSafeInteger(rules[key]) || rules[key]! < 0)) throw new Error(`${label}须为非负整数，留空表示不限`);
}

/** Pure, shared validation for individual and batch callers. Counts athletes by ID, team entries by row.
 * Relay/collective participation has its own quota and never consumes individual-event quota.
 * Passing id audits an existing row by first excluding that row, so tightened rules never delete data. */
export function validateEntry(input: EntryCandidate, context: EntryContext): EntryValidation {
  const issues: EntryIssue[] = [];
  const block = (code: string,message: string) => issues.push({code,severity:'blocked',message});
  const { event,classId } = input;
  const kind = eventKind(event);
  const members = entryMemberIds(input);
  const raw = input.members?.length ? input.members : input.relayMembers?.length ? input.relayMembers : [input.studentId];
  const rules = context.meet.entryRules ?? {};
  try { validateRuleValues(rules); } catch (e) { block('rules', e instanceof Error ? e.message : '报名规则无效'); }
  if (event.meetId !== context.meet.id) block('meet','项目不属于当前运动会');
  if (members.length !== raw.length) block('duplicate-member','同一队伍不能重复选择队员');
  if (kind === 'relay' && members.length !== 4) block('relay-size','接力项目需选择 4 名不同队员');
  if (kind === 'team' && members.length < 2) block('team-size','集体项目需选择至少 2 名不同队员');
  if (kind === 'individual' && members.length !== 1) block('individual-size','个人项目每条报名只允许一名学生');
  const cls = context.classes.find((row) => row.id === classId);
  if (!cls || (context.meet.yearId !== undefined && cls.yearId !== context.meet.yearId)) block('class','班级不属于本届学年');
  if (cls && event.grade && cls.grade !== event.grade) block('grade','班级年级与项目组别不符');
  const gender = event.group.includes('男子') ? '男' : event.group.includes('女子') ? '女' : undefined;
  for (const id of members) {
    const student = context.students.find((row) => row.id === id);
    if (!student || !context.enrollments.some((row) => row.studentId === id && row.classId === classId)) block('member',`队员 ${student?.name ?? id} 不在该班名册中`);
    if (student && gender && student.gender !== gender) block('gender',`${student.name} 的性别与${event.group}不符`);
  }
  const events = new Map(context.events.filter((row) => row.meetId === context.meet.id).map((row) => [row.id!,row]));
  const entries = context.entries.filter((row) => row.id !== input.id || input.id === undefined).filter((row) => events.has(row.eventId));
  const same = entries.filter((row) => row.eventId === event.id);
  if (same.some((row) => entryMemberIds(row).some((id) => members.includes(id)))) block('duplicate','队员中有人已报名这个项目');
  const classLimit = event.limitPerClass ?? rules.entriesPerClass;
  if (classLimit !== undefined && same.filter((row) => row.classId === classId).length + 1 > classLimit) block('class-limit',`本项目每班限报 ${classLimit} ${kind === 'individual' ? '人' : '队'}`);
  const personLimit = event.limitPerPerson ?? (kind === 'individual' ? rules.individualPerPerson : kind === 'relay' ? rules.relayPerPerson : rules.teamPerPerson);
  for (const id of members) {
    const count = entries.filter((row) => eventKind(events.get(row.eventId)) === kind && entryMemberIds(row).includes(id)).length;
    if (personLimit !== undefined && count + 1 > personLimit) block('person-limit',`${context.students.find((row) => row.id === id)?.name ?? '队员'} 的${kind === 'individual' ? '普通' : kind === 'relay' ? '接力' : '集体'}项目已达每人 ${personLimit} 项上限`);
  }
  const participantIds = new Set(entries.filter((row) => row.classId === classId).flatMap(entryMemberIds).concat(members));
  if (rules.athletesPerClass !== undefined && participantIds.size > rules.athletesPerClass) block('athlete-limit',`本班运动员去重总人数超过 ${rules.athletesPerClass} 人`);
  for (const [sex,limit] of [['男',rules.malePerClass],['女',rules.femalePerClass]] as const) {
    const count = [...participantIds].filter((id) => context.students.find((row) => row.id === id)?.gender === sex).length;
    if (limit !== undefined && count > limit) block('gender-limit',`本班${sex}生运动员超过 ${limit} 人`);
  }
  return {status: issues.some((row) => row.severity === 'blocked') ? 'blocked' : issues.length ? 'warning' : 'pass', issues};
}
