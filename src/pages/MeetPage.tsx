import { MeetSchedulePanel } from '../features/meets/MeetSchedulePanel';
import { ScoringPanel } from '../features/meets/ScoringPanel';
import { CopyEventsPanel } from '../features/meets/CopyEventsPanel';
import { MeetMatrixPanel } from '../features/meets/MeetMatrixPanel';
import { schedulesOverlap,eventSchedule,hasExactTime,validateEventSchedule } from '../db/meetSchedule';
import { scoringSummary } from '../db/meetScoring';
import { MeetRulesPanel } from '../features/meets/MeetRulesPanel';
import { entryMemberIds, eventKind, validateEntry } from '../db/meetRules';
import { loadEntryContext } from '../db/meetEntryContext';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useScopedQuery as useLiveQuery } from '../lib/useScopedQuery';
import { SavedInput } from '../components/SavedInput';
import { Flag, Medal, Plus, Trash2, Users } from 'lucide-react';
import { db } from '../db/db';
import type { EntryRow } from '../db/meets';
import { getCurrentYear, listClasses, listStudentsOfClass } from '../db/repos';
import {
  addEntry,
  addEvent,
  archiveBests,
  assignHeats,
  clearHeats,
  createMeet,
  deleteEvent,
  deleteMeet,
  deleteRecord,
  entriesOfEvent,
  listEvents,
  listMeets,
  listRecords,
  meetBests,
  removeEntry,
  advanceToFinal,
  resultsOfEvent,
  saveResult,
  updateEvent,
  teamScores,
} from '../db/meets';
import type { Grade, Meet, MeetEvent, Student } from '../db/types';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, Table, Td, Th } from '../components/ui';
import { classLabel, gradeLabel, todayISO } from '../lib/format';
import { downloadCSV, htmlEsc, printDoc } from '../lib/exporters';
import { downloadXlsx } from '../lib/xlsx';
import { downloadDocx } from '../lib/docx';
import { buildOrderBook, buildSignupSheets } from '../db/meetExport';

const TABS = [
  { key: 'events', label: '1 · 项目' },
  { key: 'entries', label: '2 · 报名与编排' },
  { key: 'results', label: '3 · 成绩' },
  { key: 'matrix', label: '兼项矩阵' },
  { key: 'schedule', label: '赛程' },
] as const;

type SheetEntry = EntryRow & { student: Student };

function hasEventTime(event: MeetEvent,meet?: Meet): boolean { return hasExactTime(eventSchedule(event,meet)); }
function scheduleLabel(event: MeetEvent,meet?: Meet) {
  const slot=eventSchedule(event,meet);
  return `${slot.unit ? slot.unit.name+' · ' : ''}${slot.date ?? '日期待定'}${hasExactTime(slot) ? ` ${slot.start}–${slot.end}` : ' · 具体时间待定'} · ${slot.venue || '场地未填'}`;
}
function eventTimesOverlap(a: MeetEvent,b: MeetEvent,meet?: Meet): boolean { return schedulesOverlap(a,b,meet); }

async function findStudentScheduleConflicts(events: MeetEvent[], event: MeetEvent, studentId: number): Promise<string[]> {
  const conflicts: string[] = [];
  const meet=await db.meets.get(event.meetId);
  for (const other of events) {
    if (other.id === event.id || !eventTimesOverlap(event, other,meet)) continue;
    const entries = await entriesOfEvent(other.id!);
    if (entries.some((row) => entryMemberIds(row.entry).includes(studentId))) {
      conflicts.push(`${other.name}（${other.startTime}–${other.endTime}）`);
    }
  }
  return conflicts;
}

const PRESET_EVENTS: Array<Pick<MeetEvent, 'name' | 'category' | 'eventType' | 'rounds' | 'attempts'>> = [
  { name: '50 米', category: '径赛', eventType: 'track', rounds: 'prelim-final' },
  { name: '100 米', category: '径赛', eventType: 'track', rounds: 'prelim-final' },
  { name: '200 米', category: '径赛', eventType: 'track', rounds: 'prelim-final' },
  { name: '400 米', category: '径赛', eventType: 'track', rounds: 'prelim-final' },
  { name: '800 米', category: '径赛', eventType: 'track', rounds: 'single' },
  { name: '1000 米', category: '径赛', eventType: 'track', rounds: 'single' },
  { name: '4×100 米接力', category: '径赛', eventType: 'relay', rounds: 'prelim-final' },
  { name: '跳高', category: '田赛', eventType: 'field-height' },
  { name: '跳远', category: '田赛', eventType: 'field-distance', attempts: 3 },
  { name: '立定跳远', category: '田赛', eventType: 'field-distance', attempts: 3 },
  { name: '实心球', category: '田赛', eventType: 'field-distance', attempts: 3 },
];

export default function MeetPage() {
  const [searchParams] = useSearchParams();
  const meets = useLiveQuery(() => listMeets(), []);
  const currentYear = useLiveQuery(() => getCurrentYear(), []);
  const [meetId, setMeetId] = useState<number | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>(() => {
    const requested = searchParams.get('tab');
    return TABS.some((item) => item.key === requested) ? requested as (typeof TABS)[number]['key'] : 'events';
  });
  /** 成绩册导出/打印按班级过滤；0 表示全部班级 */
  const [resultClassId, setResultClassId] = useState(0);
  const [collapsedEventGroups, setCollapsedEventGroups] = useState<Set<string>>(() => new Set());

  const activeMeetId = meetId ?? meets?.[0]?.id ?? null;
  const meet = (meets ?? []).find((m) => m.id === activeMeetId);

  /** 本届已有报名的班级，用于成绩册按班导出 */
  const meetClasses = useLiveQuery(async () => {
    if (!activeMeetId) return [];
    const evs = await listEvents(activeMeetId);
    if (!evs.length) return [];
    const rows = await db.entries.where('eventId').anyOf(evs.map((e) => e.id!)).toArray();
    const ids = [...new Set(rows.map((r) => r.classId))];
    const classes = await db.classes.bulkGet(ids);
    return classes
      .filter((c): c is NonNullable<typeof c> => !!c)
      .sort((a, b) => a.grade - b.grade || a.name.localeCompare(b.name));
  }, [activeMeetId]);

  const resultClassLabel = resultClassId
    ? (meetClasses ?? []).filter((c) => c.id === resultClassId).map(classLabel)[0] ?? ''
    : '';

  const entryCounts = useLiveQuery(async () => {
    const all = await db.entries.toArray();
    const m = new Map<number, number>();
    all.forEach((e) => m.set(e.eventId, (m.get(e.eventId) ?? 0) + 1));
    return m;
  }, []);

  const events = useLiveQuery(
    async () => (activeMeetId ? listEvents(activeMeetId) : []),
    [activeMeetId],
  );

  const [meetOpen, setMeetOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [presetGrade, setPresetGrade] = useState<Grade>(7);
  const [presetGender, setPresetGender] = useState<'男子' | '女子'>('男子');
  const [flowMessage, setFlowMessage] = useState('');
  const [meetName, setMeetName] = useState('');
  const [meetStart, setMeetStart] = useState(todayISO());
  const [meetEnd, setMeetEnd] = useState(todayISO());
  const [meetVenue, setMeetVenue] = useState('校田径场');

  const [eventOpen, setEventOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleEvent, setScheduleEvent] = useState<MeetEvent | null>(null);
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleStart, setScheduleStart] = useState('');
  const [scheduleEnd, setScheduleEnd] = useState('');
  const [scheduleVenue, setScheduleVenue] = useState('');
  const [evName, setEvName] = useState('50 米');
  const [evKind,setEvKind] = useState<'auto'|'individual'|'relay'|'team'>('auto');
  const [evCategory, setEvCategory] = useState<MeetEvent['category']>('径赛');
  const [evGrade, setEvGrade] = useState<Grade>(7);
  const [evGender, setEvGender] = useState<'男子' | '女子'>('男子');
  const [gradeFilter, setGradeFilter] = useState(0);
  const [evPerClass, setEvPerClass] = useState('3');
  const [evPerPerson, setEvPerPerson] = useState('2');
  const [evRecord, setEvRecord] = useState('');
  const [evRecordHolder, setEvRecordHolder] = useState('');
  const [evRecordYear, setEvRecordYear] = useState('');
  const [evLevel2, setEvLevel2] = useState('');
  const [evDirection, setEvDirection] = useState<'lower' | 'higher'>('lower');

  const [eventId, setEventId] = useState<number | null>(null);
  useEffect(() => {
    if (events?.length && !events.some((e) => e.id === eventId)) setEventId(events[0].id ?? null);
    if (!events?.length) setEventId(null);
  }, [events, eventId]);

  const activeEvent = (events ?? []).find((e) => e.id === eventId);
  const visibleEventGroups = (() => {
    const groups = new Map<string, { category: MeetEvent['category']; group: string; grade?: number; events: MeetEvent[] }>();
    for (const event of (events ?? []).filter((item) => !gradeFilter || (item.grade ?? 7) === gradeFilter)) {
      const key = `${event.category}|${event.group}`;
      const current = groups.get(key) ?? { category: event.category, group: event.group, grade: event.grade, events: [] };
      current.events.push(event);
      groups.set(key, current);
    }
    const categoryOrder: Record<MeetEvent['category'], number> = { 径赛: 0, 田赛: 1, 趣味: 2 };
    return [...groups.values()].sort((a, b) => categoryOrder[a.category] - categoryOrder[b.category] || (a.grade ?? 0) - (b.grade ?? 0) || a.group.localeCompare(b.group, 'zh-CN'));
  })();

  function openScheduleSettings(event: MeetEvent) {
    setScheduleEvent(event);
    setScheduleDate(eventSchedule(event,meet).date ?? '');
    setScheduleStart(event.startTime ?? '');
    setScheduleEnd(event.endTime ?? '');
    setScheduleVenue(event.venue ?? '');
    setScheduleOpen(true);
  }

  async function saveScheduleSettings() {
    if (!scheduleEvent?.id) return;
    if (Boolean(scheduleStart) !== Boolean(scheduleEnd) || (scheduleStart && !scheduleDate)) {
      alert('请同时填写比赛日期、开始时间和结束时间；不安排时段时可只填写场地。');
      return;
    }
    if (scheduleStart && scheduleEnd <= scheduleStart) {
      alert('结束时间需要晚于开始时间。');
      return;
    }
    const candidate: MeetEvent = {
      ...scheduleEvent,
      eventDate: scheduleDate || undefined,
      startTime: scheduleStart || undefined,
      endTime: scheduleEnd || undefined,
      venue: scheduleVenue.trim() || undefined,
    };
    try { if(meet) validateEventSchedule(candidate,meet); } catch(e) { alert(e instanceof Error ? e.message : '安排无效');return; }
    const allEvents = await listEvents(scheduleEvent.meetId);
    const overlaps = allEvents.filter((other) => other.id !== candidate.id && eventTimesOverlap(candidate, other,meet));
    const warnings: string[] = [];
    for (const other of overlaps) {
      const candidateVenue = (eventSchedule(candidate,meet).venue || '').trim().toLocaleLowerCase();
      const otherVenue = (eventSchedule(other,meet).venue || '').trim().toLocaleLowerCase();
      if (candidateVenue && candidateVenue === otherVenue) {
        warnings.push(`场地冲突：${other.name}（${other.startTime}–${other.endTime}，${other.venue || meet?.venue}）`);
      }
      const [candidateEntries, otherEntries] = await Promise.all([
        entriesOfEvent(candidate.id!),
        entriesOfEvent(other.id!),
      ]);
      const otherStudentIds = new Set(otherEntries.flatMap((row) => entryMemberIds(row.entry)));
      const sharedStudents = [...new Set(candidateEntries.flatMap(row => entryMemberIds(row.entry)))].filter(id => otherStudentIds.has(id));
      if (sharedStudents.length) {
        warnings.push(`人员冲突：与「${other.name}」有 ${sharedStudents.length} 名相同学生同时参赛`);
      }
    }
    if (warnings.length && !confirm(`${warnings.join('\n')}\n\n仍要保存这个时段吗？`)) return;
    await updateEvent(candidate.id!, {
      eventDate: candidate.eventDate,
      startTime: candidate.startTime,
      endTime: candidate.endTime,
      venue: candidate.venue,
    });
    setScheduleOpen(false);
    setFlowMessage(`已保存「${candidate.name}」的时间与场地。`);
  }

  async function handleCreateMeet() {
    if (!meetName.trim()) return;
    const id = await createMeet({
      name: meetName.trim(),
      startDate: meetStart,
      endDate: meetEnd,
      venue: meetVenue,
      yearId: currentYear?.id,
    });
    setMeetId(id);
    setMeetOpen(false);
    setMeetName('');
  }

  async function handleAddEvent() {
    if (!activeMeetId) return;
    await addEvent({
      meetId: activeMeetId,
      name: evName,
      category: evCategory,
      eventType: evKind === 'team' ? 'team' : evKind === 'relay' || (evKind === 'auto' && evName.includes('接力')) ? 'relay' : evCategory === '田赛' ? (evName === '跳高' ? 'field-height' : 'field-distance') : 'track',
      rounds: evKind !== 'team' && evCategory === '径赛' ? 'prelim-final' : 'single',
      attempts: evCategory === '田赛' && evName !== '跳高' ? 3 : undefined,
      group: `${gradeLabel(evGrade)}${evGender}`,
      grade: evGrade,
      limitPerClass: Number(evPerClass) || undefined,
      limitPerPerson: Number(evPerPerson) || undefined,
      direction: evDirection,
      record: evRecord.trim() || undefined,
      recordHolder: evRecordHolder.trim() || undefined,
      recordYear: evRecordYear.trim() || undefined,
      level2: evLevel2.trim() || undefined,
    });
    setEventOpen(false);
    setEvRecord('');
    setEvRecordHolder('');
    setEvRecordYear('');
    setEvLevel2('');
  }

  async function seedPresets() {
    if (!activeMeetId) return;
    const existing = await listEvents(activeMeetId);
    const group = `${gradeLabel(presetGrade)}${presetGender}`;
    let added = 0;
    for (const p of PRESET_EVENTS) {
      if (existing.some((event) => event.name === p.name && event.group === group)) continue;
      await addEvent({
        meetId: activeMeetId,
        name: p.name,
        category: p.category,
        eventType: p.eventType,
        rounds: p.rounds,
        attempts: p.attempts,
        group,
        grade: presetGrade,
        limitPerClass: 3,
        limitPerPerson: 2,
      });
      added += 1;
    }
    const refreshedEvents = await listEvents(activeMeetId);
    const firstEventInGroup = refreshedEvents.find((event) => event.group === group && PRESET_EVENTS.some((preset) => preset.name === event.name));
    if (firstEventInGroup?.id) setEventId(firstEventInGroup.id);
    setPresetOpen(false);
    setGradeFilter(presetGrade);
    setTab('entries');
    setFlowMessage(added ? `已为${group}添加 ${added} 个常见项目，接下来可以报名。` : `${group}的常见项目已存在，没有重复添加。`);
  }

  /** 收集整场运动会的项目 + 报名名单（学生已删除的记录会被过滤掉） */
  async function collectSheet() {
    if (!activeMeetId) return [];
    const evs = await listEvents(activeMeetId);
    const out: Array<{ ev: MeetEvent; entries: SheetEntry[] }> = [];
    for (const ev of evs) {
      const rows = await entriesOfEvent(ev.id!);
      out.push({ ev, entries: rows.filter((r): r is SheetEntry => !!r.student) });
    }
    return out;
  }

  function sheetTitle(): string {
    return meet ? `${meet.name}` : '校运会';
  }

  async function exportOrderCSV() {
    const data = await collectSheet();
    if (!data.length) {
      alert('还没有项目，先添加项目再导出秩序册。');
      return;
    }
    const rows: Array<Array<string | number>> = [['项目', '类别', '组别', '比赛日期', '时间', '场地', '组次', '道次', '序号', '班级', '姓名', '性别']];
    for (const { ev, entries } of data) {
      const list = [...entries].sort(
        (a, b) => (a.entry.heat ?? 99) - (b.entry.heat ?? 99) || (a.entry.lane ?? 99) - (b.entry.lane ?? 99),
      );
      if (!list.length) {
        rows.push([ev.name, ev.category, ev.group, eventSchedule(ev,meet).date ?? '', hasEventTime(ev,meet) ? `${eventSchedule(ev,meet).start}–${eventSchedule(ev,meet).end}` : '具体时间待定', eventSchedule(ev,meet).venue || '', '', '', '', '', '', '']);
      }
      list.forEach((e, i) => {
        rows.push([
          ev.name,
          ev.category,
          ev.group,
          eventSchedule(ev,meet).date ?? '',
          hasEventTime(ev,meet) ? `${eventSchedule(ev,meet).start}–${eventSchedule(ev,meet).end}` : '具体时间待定',
          eventSchedule(ev,meet).venue || '',
          e.entry.heat ?? '',
          e.entry.lane ?? '',
          i + 1,
          e.cls ? classLabel(e.cls) : '',
          e.student.name,
          e.student.gender,
        ]);
      });
    }
    downloadCSV(`秩序册-${sheetTitle()}-${todayISO()}.csv`, rows);
  }

  /** 报名表（121 统一版）：按 年级 × 性别 分 sheet，另附参赛单位与项目清单 */
  async function exportSignupXlsx() {
    if (!activeMeetId) return;
    try {
      const { sheets, fileName, overflow } = await buildSignupSheets(activeMeetId);
      const hasRows = sheets.some((s) => s.rows.length > 4);
      if (!hasRows) {
        alert('还没有报名数据，先在「报名」里选学生报名。');
        return;
      }
      downloadXlsx(fileName, sheets);
      if (overflow > 0) {
        alert(`已导出，但有 ${overflow} 条报名因模板只有 3 个项目列而未能写入，请手动补。`);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : '导出报名表失败');
    }
  }

  /** 秩序册（Word）：对齐 121 的六节目录 */
  async function exportOrderDocx() {
    if (!activeMeetId) return;
    try {
      const { blocks, fileName, counts } = await buildOrderBook(activeMeetId);
      if (!counts.people) {
        alert('还没有报名数据，导出前先在「报名」里录名单。');
        return;
      }
      downloadDocx(fileName, blocks);
    } catch (err) {
      alert(err instanceof Error ? err.message : '导出秩序册失败');
    }
  }

  function coverHtml(totalEntries: number, projectCount: number, classCount: number): string {
    const meta = meet
      ? `${meet.startDate}${meet.endDate && meet.endDate !== meet.startDate ? ` ~ ${meet.endDate}` : ''} · ${meet.venue || '场地未填'}`
      : '';
    return `<div class="cover">
      <div class="cover-kicker">秩序册</div>
      <h1 class="cover-title">${htmlEsc(sheetTitle())}</h1>
      <div class="cover-meta">${htmlEsc(meta)}</div>
      <table class="cover-table"><tbody>
        <tr><th>比赛项目</th><td>${projectCount} 项</td></tr>
        <tr><th>报名人次</th><td>${totalEntries} 人次</td></tr>
        <tr><th>参赛班级</th><td>${classCount} 个班</td></tr>
      </tbody></table>
          <div class="cover-note">本册按报名名单编排，组次 / 道次以现场检录为准；如需调整请在「校运会 → 报名与编排」里改。</div>
    </div>`;
  }

  async function printOrder(mode: 'event' | 'class' = 'event') {
    const data = await collectSheet();
    if (!data.length) {
      alert('还没有项目，先添加项目再打印秩序册。');
      return;
    }
    const totalEntries = data.reduce((n, d) => n + d.entries.length, 0);
    const classSet = new Map<number, string>();
    data.forEach((d) =>
      d.entries.forEach((e) => {
        if (e.cls) classSet.set(e.cls.id!, classLabel(e.cls));
      }),
    );

    if (mode === 'class') {
      // 按班级装订：每班一页，方便发到各班手上
      const byClass = new Map<number, Array<{ ev: MeetEvent; e: SheetEntry }>>();
      data.forEach(({ ev, entries }) => {
        entries.forEach((e) => {
          const key = e.cls?.id ?? 0;
          const list = byClass.get(key) ?? [];
          list.push({ ev, e });
          byClass.set(key, list);
        });
      });
      const parts = [...byClass.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([classId, rows]) => {
          const clsName = classSet.get(classId) ?? '班级已删除';
          const sorted = rows
            .slice()
            .sort(
              (a, b) =>
                a.ev.name.localeCompare(b.ev.name, 'zh') ||
                a.ev.group.localeCompare(b.ev.group, 'zh') ||
                a.e.student.name.localeCompare(b.e.student.name, 'zh'),
            )
            .map(
              ({ ev, e }, i) => {
                const slot = scheduleLabel(ev,meet);
                return `<tr><td class="num">${i + 1}</td><td>${htmlEsc(ev.name)}${slot ? `<div class="sub">${htmlEsc(slot)}</div>` : ''}</td><td>${htmlEsc(
                  ev.group,
                )}</td><td class="num">${e.entry.heat ?? ''}</td><td class="num">${
                  e.entry.lane ?? ''
                }</td><td>${htmlEsc(e.student.name)}</td><td>${htmlEsc(e.student.gender)}</td></tr>`;
              },
            )
            .join('');
          return `<h2 class="page">${htmlEsc(clsName)} · 报名项目（${rows.length} 人次）</h2>
          <table><thead><tr><th style="width:50px">序号</th><th>项目</th><th style="width:90px">组别</th><th style="width:60px">组次</th><th style="width:60px">道次</th><th style="width:100px">姓名</th><th style="width:50px">性别</th></tr></thead><tbody>${sorted}</tbody></table>`;
        });

      printDoc(
        `秩序册（按班级）· ${sheetTitle()}`,
        `${coverHtml(totalEntries, data.length, classSet.size)}${parts.join('')}`,
      );
      return;
    }

    const parts = data.map(({ ev, entries }) => {
      const list = [...entries].sort(
        (a, b) => (a.entry.heat ?? 99) - (b.entry.heat ?? 99) || (a.entry.lane ?? 99) - (b.entry.lane ?? 99),
      );
      const schedule = scheduleLabel(ev,meet);
      if (!list.length)
        return `<h2 class="page">${htmlEsc(ev.name)} · ${htmlEsc(ev.group)}<span class="sub">${htmlEsc([ev.category, schedule].filter(Boolean).join(' · '))}</span></h2><div class="empty">暂无报名</div>`;
      const body = list
        .map(
          (e, i) =>
            `<tr><td class="num">${i + 1}</td><td class="num">${e.entry.heat ?? ''}</td><td class="num">${
              e.entry.lane ?? ''
            }</td><td>${htmlEsc(e.cls ? classLabel(e.cls) : '—')}</td><td>${htmlEsc(
              e.student.name,
            )}</td><td>${htmlEsc(e.student.gender)}</td></tr>`,
        )
        .join('');
      const hint = list.some((e) => e.entry.heat) ? '' : '（组次/道次未编排，可回报名页点「自动安排组次与道次」）';
      return `<h2 class="page">${htmlEsc(ev.name)} · ${htmlEsc(ev.group)}<span class="sub">${htmlEsc(
        [ev.category, `${list.length} 人`, schedule, hint].filter(Boolean).join(' · '),
      )}</span></h2>
        <table><thead><tr><th style="width:50px">序号</th><th style="width:60px">组次</th><th style="width:60px">道次</th><th>班级</th><th style="width:110px">姓名</th><th style="width:60px">性别</th></tr></thead><tbody>${body}</tbody></table>`;
    });

    printDoc(
      `秩序册 · ${sheetTitle()}`,
      `${coverHtml(totalEntries, data.length, classSet.size)}${parts.join('')}`,
    );
  }

  async function collectResults() {
    const eventsData = await collectSheet();
    type Line = {
      rank: number;
      classId: number;
      cls: string;
      name: string;
      result: string;
      points: number;
      note: string;
    };
    const rows: Array<{ ev: MeetEvent; lines: Line[] }> = [];
    for (const { ev, entries } of eventsData) {
      const res = await resultsOfEvent(ev.id!);
      const lines = entries
        .map((e) => {
          const r = res.get(e.student.id!);
          if (!r) return null;
          const note =
            r.recordBonus && r.levelBonus
              ? '破校记录 + 达二级（不叠加）'
              : r.recordBonus
                ? '破校记录'
                : r.levelBonus
                  ? '达二级'
                  : '';
          return {
            rank: r.rank ?? 0,
            classId: e.entry.classId,
            cls: e.cls ? classLabel(e.cls) : '—',
            name: e.student.name,
            result: r.result ?? '',
            points: r.points ?? 0,
            note,
          };
        })
        .filter((x): x is Line => !!x)
        .sort((a, b) => (a.rank || 999) - (b.rank || 999));
      rows.push({ ev, lines });
    }
    return rows;
  }

  /** 按班级过滤成绩行；classId 为 0 表示全部 */
  async function collectResultsByClass(classId: number) {
    const data = await collectResults();
    if (!classId) return data;
    return data.map(({ ev, lines }) => ({ ev, lines: lines.filter((l) => l.classId === classId) }));
  }

  async function exportResultCSV() {
    const data = await collectResultsByClass(resultClassId);
    const rows: Array<Array<string | number>> = [['项目', '组别', '名次', '班级', '姓名', '成绩', '积分', '加分说明']];
    data.forEach(({ ev, lines }) => {
      lines.forEach((l) => rows.push([ev.name, ev.group, l.rank || '', l.cls, l.name, l.result, l.points, l.note]));
    });
    if (!resultClassId) {
      const scores = await teamScores(activeMeetId!);
      rows.push([]);
      rows.push(['团体总分', '班级', '金牌', '总分']);
      scores.forEach((s, i) => rows.push([i + 1, s.cls ? classLabel(s.cls) : '—', s.golds, s.points]));
    }
    const suffix = resultClassId ? `-${resultClassLabel}` : '';
    downloadCSV(`成绩册-${sheetTitle()}${suffix}-${todayISO()}.csv`, rows);
  }

  async function printResults() {
    const data = await collectResultsByClass(resultClassId);
    const scores = await teamScores(activeMeetId!);
    const parts = data
      .filter((d) => d.lines.length)
      .map(({ ev, lines }) => {
        const body = lines
          .map(
            (l) =>
              `<tr><td class="num">${l.rank || '—'}</td><td>${htmlEsc(l.cls)}</td><td>${htmlEsc(l.name)}</td><td class="num">${htmlEsc(l.result)}</td><td class="num">${l.points || ''}</td><td>${htmlEsc(l.note)}</td></tr>`,
          )
          .join('');
        return `<h2>${htmlEsc(ev.name)} · ${htmlEsc(ev.group)}</h2><table><thead><tr><th style="width:60px">名次</th><th>班级</th><th style="width:110px">姓名</th><th style="width:100px">成绩</th><th style="width:70px">积分</th><th style="width:150px">加分</th></tr></thead><tbody>${body}</tbody></table>`;
      });
    const teamBody = scores
      .map(
        (s, i) =>
          `<tr><td class="num">${i + 1}</td><td>${htmlEsc(s.cls ? classLabel(s.cls) : '—')}</td><td class="num">${s.golds}</td><td class="num">${s.points}</td></tr>`,
      )
      .join('');
    const teamTable = `<h2>团体总分</h2><table><thead><tr><th style="width:60px">名次</th><th>班级</th><th style="width:80px">金牌</th><th style="width:80px">总分</th></tr></thead><tbody>${teamBody || '<tr><td colspan="4">暂无成绩</td></tr>'}</tbody></table>`;
    const meta = meet ? `${meet.startDate} ~ ${meet.endDate} · ${meet.venue || '场地未填'}` : '';
    printDoc(
      `成绩册 · ${sheetTitle()}`,
      `<h1>${htmlEsc(sheetTitle())} 成绩册</h1><div class="meta">${htmlEsc(meta)}</div>${parts.join('') || '<div class="empty">还没有录入成绩</div>'}${teamTable}`,
    );
  }

  return (
    <div>
      <PageHeader
        title="田径运动会"
        description="在工作台内完成田径项目、接力报名、预赛决赛编排、田赛试次、成绩积分与打印"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setMeetOpen(true)}>
              <Plus size={16} />
              新建运动会
            </Button>
          </div>
        }
      />

      {!meets?.length ? (
        <EmptyState
          title="还没有运动会"
          description="先建一场（例如「2026 年秋季田径运动会」），再设项目、收报名。"
          action={<Button onClick={() => setMeetOpen(true)}>新建运动会</Button>}
        />
      ) : (
        <>
          <Card className="mb-4 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[260px] flex-1">
                <div className="mb-1 text-xs text-slate-500">选择运动会</div>
                <Select value={activeMeetId ?? ''} onChange={(e) => setMeetId(Number(e.target.value))}>
                  {(meets ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="text-xs leading-relaxed text-slate-500">
                {meet ? (
                  <>
                    {meet.startDate} ~ {meet.endDate} · {meet.venue || '场地未填'} · 共 {events?.length ?? 0} 个项目
                  </>
                ) : null}
              </div>
              {meet ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (confirm(`删除「${meet.name}」及其全部项目、报名、成绩？`)) {
                      void deleteMeet(meet.id!).then(() => setMeetId(null));
                    }
                  }}
                >
                  <Trash2 size={15} />
                  删除本场
                </Button>
              ) : null}
            </div>
          </Card>

          <div className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                aria-current={tab === t.key ? 'step' : undefined}
                onClick={() => setTab(t.key)}
                className={
                  tab === t.key
                    ? 'shrink-0 whitespace-nowrap border-b-2 border-indigo-600 px-4 py-2 text-sm font-medium text-indigo-600'
                    : 'shrink-0 whitespace-nowrap border-b-2 border-transparent px-4 py-2 text-sm text-slate-500 hover:text-slate-800'
                }
              >
                {t.label}
              </button>
            ))}
          </div>

          {flowMessage ? <div role="status" aria-live="polite" className="mb-3 rounded-lg bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">{flowMessage}</div> : null}

          {activeMeetId ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5">
              <div className="text-xs text-slate-500">
                {tab === 'results'
                  ? '录入成绩与名次后，积分和团体分会自动计算。'
                  : tab === 'entries'
                    ? '选择项目、班级和学生；报名后可自动安排组次与道次。已安排时段会提示撞项。'
                    : tab === 'schedule' ? '分配比赛单元、核对预计用时和时段冲突。' : tab === 'matrix' ? '查看共同运动员、安排避让，并核对具体时段冲突。' : '先从常见项目开始，也可按需要添加单个项目。'
                }
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {tab === 'results' ? (
                  <>
                    <Select
                      value={resultClassId}
                      onChange={(e) => setResultClassId(Number(e.target.value))}
                      className="w-44"
                    >
                      <option value={0}>全部班级</option>
                      {(meetClasses ?? []).map((c) => (
                        <option key={c.id} value={c.id}>
                          {classLabel(c)}
                        </option>
                      ))}
                    </Select>
                    <Button variant="secondary" onClick={() => void exportResultCSV()}>
                      导出成绩册 CSV
                    </Button>
                    <Button variant="secondary" onClick={() => void printResults()}>
                      打印成绩册
                    </Button>
                  </>
                ) : tab === 'entries' ? <Button variant="secondary" onClick={() => setExportOpen(true)}>导出与打印</Button> : null}
              </div>
            </div>
          ) : null}

          {tab === 'events' ? (
            <><ScoringPanel key={activeMeetId} meetId={activeMeetId!} events={events ?? []} />
            <CopyEventsPanel key={`copy-${activeMeetId}`} meetId={activeMeetId!} events={events ?? []} />
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <Flag size={16} className="text-indigo-600" />
                  项目一览
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Select
                    value={gradeFilter}
                    onChange={(ev) => setGradeFilter(Number(ev.target.value))}
                    className="w-32 py-1 text-xs"
                  >
                    <option value={0}>全部年级</option>
                    <option value={7}>七年级</option>
                    <option value={8}>八年级</option>
                    <option value={9}>九年级</option>
                  </Select>
                  <Button variant="secondary" className="whitespace-nowrap" onClick={() => setPresetOpen(true)}>
                    添加常见项目
                  </Button>
                  <Button className="whitespace-nowrap" onClick={() => setEventOpen(true)}>
                    <Plus size={16} />
                    添加项目
                  </Button>
                </div>
              </div>
              {(events ?? []).length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-slate-400">
                  还没有项目。添加一组常见项目后即可开始报名，也可以只添加需要的项目。
                </div>
              ) : visibleEventGroups.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-slate-400">这个年级还没有项目。</div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {visibleEventGroups.map((group) => (
                    <section key={`${group.category}|${group.group}`}>
                      <button type="button" aria-expanded={!collapsedEventGroups.has(`${group.category}|${group.group}`)} onClick={() => setCollapsedEventGroups((previous) => {
                        const next = new Set(previous);
                        const key = `${group.category}|${group.group}`;
                        if (next.has(key)) next.delete(key); else next.add(key);
                        return next;
                      })} className="flex w-full flex-wrap items-center gap-2 bg-slate-50 px-5 py-3 text-left text-sm font-semibold text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500">
                        <Badge tone={group.category === '径赛' ? 'indigo' : group.category === '田赛' ? 'green' : 'amber'}>{group.category}</Badge>
                        <span>{group.group}</span>
                        <span className="text-xs font-normal text-slate-500">{group.events.length} 个项目 · {group.events.reduce((sum, event) => sum + (entryCounts?.get(event.id!) ?? 0), 0)} 人次报名</span>
                        <span className="ml-auto text-xs font-normal text-indigo-600">{collapsedEventGroups.has(`${group.category}|${group.group}`) ? '展开' : '收起'}</span>
                      </button>
                      {!collapsedEventGroups.has(`${group.category}|${group.group}`) ? <>
                      <Table>
                        <thead>
                          <tr><Th>项目</Th><Th className="w-24">报名数</Th><Th className="w-24">设置</Th></tr>
                        </thead>
                        <tbody>
                          {group.events.map((e) => (
                      <tr key={e.id} className="hover:bg-slate-50/70">
                        <Td className="font-medium text-slate-900">
                          {e.name}
                          <span className="mt-1 block text-[10px] font-normal text-slate-500">{scoringSummary(e)}</span>
                          <div className="mt-0.5 text-xs font-normal text-slate-500">{scheduleLabel(e,meet)}</div>
                        </Td>
                        <Td className="text-slate-500">{entryCounts?.get(e.id!) ?? 0}</Td>
                        <Td>
                          <details className="group relative">
                            <summary className="cursor-pointer rounded px-2 py-1 text-xs text-indigo-600 hover:bg-indigo-50">设置</summary>
                            <div className="absolute right-0 z-10 mt-1 w-56 space-y-2 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
                              <Button variant="secondary" className="w-full justify-center" onClick={(ev) => { openScheduleSettings(e); ev.currentTarget.closest('details')?.removeAttribute('open'); }}>
                                设置时间与场地
                              </Button>
                              <label className="block text-[11px] text-slate-500">每班限报
                                <SavedInput key={`${e.id}-class-limit`} type="number" min={1} defaultValue={e.limitPerClass ?? ''} className="mt-1 py-1 text-xs" onBlur={(ev) => void updateEvent(e.id!, { limitPerClass: Number(ev.target.value) || undefined })} />
                              </label>
                              <label className="block text-[11px] text-slate-500">每人限报
                                <SavedInput key={`${e.id}-person-limit`} type="number" min={1} defaultValue={e.limitPerPerson ?? ''} className="mt-1 py-1 text-xs" onBlur={(ev) => void updateEvent(e.id!, { limitPerPerson: Number(ev.target.value) || undefined })} />
                              </label>
                              <label className="block text-[11px] text-slate-500">校记录
                                <SavedInput key={`${e.id}-record`} defaultValue={e.record ?? ''} placeholder="成绩" className="mt-1 py-1 text-xs" onBlur={(ev) => void updateEvent(e.id!, { record: ev.target.value.trim() || undefined })} />
                              </label>
                              <label className="block text-[11px] text-slate-500">国家二级达标
                                <SavedInput key={`${e.id}-level2`} defaultValue={e.level2 ?? ''} placeholder="成绩" className="mt-1 py-1 text-xs" onBlur={(ev) => void updateEvent(e.id!, { level2: ev.target.value.trim() || undefined })} />
                              </label>
                              <Button variant="danger" className="w-full justify-center" onClick={() => {
                                if (confirm(`删除项目「${e.name}」（${e.group}）及其报名、成绩？`)) void deleteEvent(e.id!);
                              }}><Trash2 size={14} />删除项目</Button>
                            </div>
                          </details>
                        </Td>
                      </tr>
                          ))}
                        </tbody>
                      </Table>
                      </> : null}
                    </section>
                  ))}
                </div>
              )}
            </Card></>
          ) : null}

          {tab === 'schedule' ? <MeetSchedulePanel key={`schedule-${activeMeetId}`} meetId={activeMeetId!} /> : null}
          {tab === 'matrix' ? <MeetMatrixPanel key={`matrix-${activeMeetId}`} meetId={activeMeetId!} /> : null}
          {tab === 'entries' ? (
            <EntriesPanel events={events ?? []} eventId={eventId} setEventId={setEventId} event={activeEvent} meet={meet} />
          ) : null}

          {tab === 'results' ? (
            <ResultsPanel
              meetId={activeMeetId!}
              events={events ?? []}
              eventId={eventId}
              setEventId={setEventId}
              event={activeEvent}
            />
          ) : null}
        </>
      )}

      <Modal
        open={presetOpen}
        title="添加一组常见项目"
        description="只为选定年级和组别添加项目；再次添加会跳过已存在的项目。"
        onClose={() => setPresetOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPresetOpen(false)}>取消</Button>
            <Button onClick={() => void seedPresets()}>添加 11 个项目</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="年级">
            <Select value={presetGrade} onChange={(e) => setPresetGrade(Number(e.target.value) as Grade)}>
              <option value={7}>七年级</option><option value={8}>八年级</option><option value={9}>九年级</option>
            </Select>
          </Field>
          <Field label="组别">
            <Select value={presetGender} onChange={(e) => setPresetGender(e.target.value as '男子' | '女子')}>
              <option value="男子">男子</option><option value="女子">女子</option>
            </Select>
          </Field>
        </div>
        <p className="mt-3 text-xs text-slate-500">包括短跑、中长跑、接力、跳高、跳远和实心球；限报默认每班 3 人、每人 2 项。</p>
      </Modal>

      <Modal
        open={exportOpen}
        title="导出与打印"
        description="选择要给检录、班级或裁判使用的材料。"
        onClose={() => setExportOpen(false)}
        footer={<Button variant="secondary" onClick={() => setExportOpen(false)}>完成</Button>}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant="secondary" onClick={() => { setExportOpen(false); void exportSignupXlsx(); }}>导出报名表（121）</Button>
          <Button variant="secondary" onClick={() => { setExportOpen(false); void exportOrderDocx(); }}>导出秩序册 Word</Button>
          <Button variant="secondary" onClick={() => { setExportOpen(false); void exportOrderCSV(); }}>导出秩序册 CSV</Button>
          <Button variant="secondary" onClick={() => { setExportOpen(false); void printOrder('event'); }}>打印秩序册（按项目）</Button>
          <Button variant="secondary" onClick={() => { setExportOpen(false); void printOrder('class'); }}>打印秩序册（按班级）</Button>
        </div>
      </Modal>

      <Modal
        open={meetOpen}
        title="新建运动会"
        onClose={() => setMeetOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMeetOpen(false)}>
              取消
            </Button>
            <Button onClick={handleCreateMeet}>创建</Button>
          </>
        }
      >
        <Field label="名称">
          <Input
            value={meetName}
            onChange={(e) => setMeetName(e.target.value)}
            placeholder="例如：2026 年秋季田径运动会"
          />
        </Field>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Field label="开始日期">
            <Input type="date" value={meetStart} onChange={(e) => setMeetStart(e.target.value)} />
          </Field>
          <Field label="结束日期">
            <Input type="date" value={meetEnd} onChange={(e) => setMeetEnd(e.target.value)} />
          </Field>
        </div>
        <Field label="场地" className="mt-3">
          <Input value={meetVenue} onChange={(e) => setMeetVenue(e.target.value)} />
        </Field>
      </Modal>

      <Modal
        open={scheduleOpen}
        title={`设置比赛时间与场地${scheduleEvent ? ` · ${scheduleEvent.name}` : ''}`}
        description="填写后可检查同一时间的场地与学生冲突；时间可留空。"
        onClose={() => setScheduleOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setScheduleOpen(false)}>取消</Button>
            <Button onClick={() => void saveScheduleSettings()}>保存安排</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="比赛日期">
            <Input type="date" disabled={!!scheduleEvent?.unitId} value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} />
          </Field>
          <Field label="比赛场地">
            <Input value={scheduleVenue} onChange={(e) => setScheduleVenue(e.target.value)} placeholder="沿用运动会场地" />
          </Field>
          <Field label="开始时间">
            <Input type="time" value={scheduleStart} onChange={(e) => setScheduleStart(e.target.value)} />
          </Field>
          <Field label="结束时间">
            <Input type="time" value={scheduleEnd} onChange={(e) => setScheduleEnd(e.target.value)} />
          </Field>
        </div>
        <p className="mt-3 text-xs text-slate-500">同场地时段重叠，或同一学生在重叠时段报名多个项目时，保存前会提示核对。</p>
      </Modal>

      <Modal
        open={eventOpen}
        title="添加项目"
        onClose={() => setEventOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEventOpen(false)}>
              取消
            </Button>
            <Button onClick={handleAddEvent}>添加</Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="项目名称">
            <Input value={evName} onChange={(e) => setEvName(e.target.value)} />
          </Field>
          <Field label="类别">
            <Select value={evCategory} onChange={(e) => setEvCategory(e.target.value as MeetEvent['category'])}>
              <option value="径赛">径赛</option>
              <option value="田赛">田赛</option>
              <option value="趣味">趣味</option>
            </Select>
          </Field>
          <Field label="报名类型"><Select aria-label="报名类型" value={evKind} onChange={(e) => setEvKind(e.target.value as typeof evKind)}><option value="auto">按项目识别</option><option value="individual">个人</option><option value="relay">四人接力</option><option value="team">集体（至少两人）</option></Select></Field>
          <Field label="参赛年级">
            <Select value={evGrade} onChange={(e) => setEvGrade(Number(e.target.value) as Grade)}>
              <option value={7}>七年级</option>
              <option value={8}>八年级</option>
              <option value={9}>九年级</option>
            </Select>
          </Field>
          <Field label="组别">
            <Select value={evGender} onChange={(e) => setEvGender(e.target.value as '男子' | '女子')}>
              <option value="男子">男子</option>
              <option value="女子">女子</option>
            </Select>
          </Field>
        </div>

        <details className="mt-4 rounded-lg border border-slate-200 px-3 py-2.5">
          <summary className="cursor-pointer text-sm font-medium text-slate-600">报名限制与记录规则（选填）</summary>
          <div className="mt-3 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="每班限报">
                <Input type="number" min={1} value={evPerClass} onChange={(e) => setEvPerClass(e.target.value)} />
              </Field>
              <Field label="每人限报">
                <Input type="number" min={1} value={evPerPerson} onChange={(e) => setEvPerPerson(e.target.value)} />
              </Field>
            </div>
            <div className="rounded-lg bg-slate-50/60 p-3">
              <div className="mb-2 text-xs font-medium text-slate-600">记录与达标（用于双倍积分）</div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="成绩方向">
                  <Select value={evDirection} onChange={(e) => setEvDirection(e.target.value as 'lower' | 'higher')}>
                    <option value="lower">越小越好（径赛 / 耐力）</option>
                    <option value="higher">越大越好（田赛 / 跳远 / 投掷）</option>
                  </Select>
                </Field>
                <Field label="校记录成绩">
                  <Input value={evRecord} onChange={(e) => setEvRecord(e.target.value)} placeholder="例如 7.20 或 5.60" />
                </Field>
                <Field label="记录保持者">
                  <Input value={evRecordHolder} onChange={(e) => setEvRecordHolder(e.target.value)} placeholder="选填，如 张同学" />
                </Field>
                <Field label="记录年份">
                  <Input value={evRecordYear} onChange={(e) => setEvRecordYear(e.target.value)} placeholder="选填，如 2024" />
                </Field>
                <Field label="国家二级达标成绩">
                  <Input value={evLevel2} onChange={(e) => setEvLevel2(e.target.value)} placeholder="例如 6.50" />
                </Field>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                破校记录 ×2、达二级 ×2；两项同时完成仍只 ×2（不叠加）。成绩按上面的方向判定大小。
              </p>
            </div>
          </div>
        </details>
      </Modal>
    </div>
  );
}

function EntriesPanel({
  events,
  eventId,
  setEventId,
  event,
  meet,
}: {
  events: MeetEvent[];
  eventId: number | null;
  setEventId: (id: number) => void;
  event?: MeetEvent;
  meet?: Meet;
}) {
  const currentYear = useLiveQuery(() => getCurrentYear(), []);
  const registrationMeet = useLiveQuery(async () => event ? db.meets.get(event.meetId) : undefined,[event?.meetId]);
  const registrationYearId = registrationMeet?.yearId ?? currentYear?.id;
  const allClasses = useLiveQuery(
    async () => (registrationYearId ? listClasses(registrationYearId) : []),
    [registrationYearId],
  );
  // 项目按年级分开比赛：只列该年级的班
  const classes = (allClasses ?? []).filter((c) => !event?.grade || c.grade === event.grade);
  const [classId, setClassId] = useState<number | null>(null);
  const activeClassId = classes.some((c) => c.id === classId) ? classId : (classes[0]?.id ?? null);
  const roster = useLiveQuery(
    async () => (activeClassId ? listStudentsOfClass(activeClassId) : []),
    [activeClassId],
  );
  const rows = useLiveQuery(
    async () => (eventId ? entriesOfEvent(eventId) : []),
    [eventId],
  );
  const context = useLiveQuery(() => event ? loadEntryContext(event.meetId) : Promise.resolve(undefined), [event?.meetId]);
  const kind = eventKind(event);
  const grouped = kind !== 'individual';
  const [message, setMessage] = useState('');
  const [pick, setPick] = useState('');
  const [relayPicks, setRelayPicks] = useState<string[]>([]);
  const [round, setRound] = useState<'prelim' | 'final'>('prelim');
  useEffect(() => { setPick('');setRelayPicks([]); },[eventId,activeClassId]);
  const useRounds = event?.rounds === 'prelim-final';

  const needGender = event?.group.includes('男子')
    ? '男'
    : event?.group.includes('女子')
      ? '女'
      : null;
  const entered = new Set((rows ?? []).flatMap((r) => entryMemberIds(r.entry)));

  async function handleAdd() {
    if (!event?.id || !activeClassId || !context || (!grouped && !pick)) return;
    const studentIds = grouped ? relayPicks.map(Number) : [Number(pick)];
    if (event.eventType === 'relay' && studentIds.length !== 4) { setMessage('接力项目请选择 4 名队员。'); return; }
    const conflictLists = await Promise.all(studentIds.map((studentId) => findStudentScheduleConflicts(events, event, studentId)));
    const conflicts = [...new Set(conflictLists.flat())];
    if (conflicts.length && !confirm(`队员中有人已报名同一时段的项目：\n${conflicts.join('\n')}\n\n仍要继续报名吗？`)) return;
    const res = await addEntry({ event, studentId: studentIds[0], relayMembers: kind === 'relay' ? studentIds : undefined, members: kind === 'team' ? studentIds : undefined, classId: activeClassId });
    const memberNames = studentIds.map((id) => roster?.find((row) => row.student.id === id)?.student.name).filter(Boolean).join('、');
    setMessage(res.ok ? `已报名${grouped ? '队伍' : ''}：${memberNames}` : res.message);
    setPick('');
    setRelayPicks([]);
  }

  if (!events.length) {
    return <Card className="p-8 text-sm text-slate-500">先在「项目设置」里添加项目，再来收报名。</Card>;
  }

  return (
    <div className="space-y-4">
      {event ? <MeetRulesPanel key={event.meetId} meetId={event.meetId} /> : null}
      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-4">
          <Field label="项目">
            <Select value={eventId ?? ''} onChange={(e) => setEventId(Number(e.target.value))}>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} · {e.group}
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
          {grouped ? <fieldset className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 p-3">
            <legend className="px-1 text-xs font-medium text-slate-600">{kind === 'relay' ? '选择 4 名接力队员' : '选择至少 2 名集体队员'}</legend>
            <div className="space-y-1">{(roster ?? []).filter((row) => !needGender || row.student.gender === needGender).map((row) => <label key={row.student.id} className="flex items-center gap-2 py-1 text-sm text-slate-700">
              <input type="checkbox" checked={relayPicks.includes(String(row.student.id))} disabled={entered.has(row.student.id!) || (kind === 'relay' && relayPicks.length >= 4 && !relayPicks.includes(String(row.student.id)))} onChange={(e) => setRelayPicks((previous) => e.target.checked ? [...previous, String(row.student.id)] : previous.filter((id) => id !== String(row.student.id)))} />
              <span>{row.enrollment.classNo} 号 · {row.student.name}</span>{entered.has(row.student.id!) ? <span className="text-xs text-slate-400">已报</span> : null}
            </label>)}</div>
          </fieldset> : <Field label="学生">
            <Select value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">选择学生</option>
              {(roster ?? [])
                .filter((r) => !entered.has(r.student.id!))
                .filter((r) => !needGender || r.student.gender === needGender)
                .map((r) => (
                  <option key={r.student.id} value={r.student.id}>
                    {r.enrollment.classNo} 号 · {r.student.name}
                  </option>
                ))}
            </Select>
          </Field>}
          <div className="flex items-end">
            <Button onClick={handleAdd} disabled={!context || !roster || (kind === 'relay' ? relayPicks.length !== 4 : kind === 'team' ? relayPicks.length < 2 : !pick)}>
              <Plus size={16} />
              报名
            </Button>
          </div>
        </div>
        {message ? <div role="status" aria-live="polite" className="mt-2 text-xs text-slate-500">{message}</div> : null}
        {event ? (
          <div className="mt-2 text-xs text-slate-400">
            每班限报 {event.limitPerClass ?? context?.meet.entryRules?.entriesPerClass ?? '不限'} {grouped ? '队' : '人'} · 本类型每人限报 {event.limitPerPerson ?? (kind === 'individual' ? context?.meet.entryRules?.individualPerPerson : kind === 'relay' ? context?.meet.entryRules?.relayPerPerson : context?.meet.entryRules?.teamPerPerson) ?? '不限'} 项 · 已报{' '}
            {rows?.length ?? 0} {grouped ? '队' : '人'}
            {` · ${scheduleLabel(event,meet)}`}
          </div>
        ) : null}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Users size={16} className="text-slate-400" />
            已报名单
            <span className="ml-1 text-xs font-normal text-slate-400">
              {event?.eventType === 'field-distance' ? `远度项目每人 ${event.attempts ?? 3} 次，最佳成绩排名` : '径赛按成绩蛇形分组、4/5/3/6 道居中'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {useRounds ? <Select aria-label="编排轮次" value={round} onChange={(e) => setRound(e.target.value as 'prelim' | 'final')} className="w-32 py-1 text-xs"><option value="prelim">预赛</option><option value="final">决赛</option></Select> : null}
            <Button
              variant="secondary"
              disabled={!(rows ?? []).length}
              onClick={async () => {
                const r = await assignHeats(eventId!, 8, useRounds ? round : 'final');
                setMessage(
                  r.laneBased
                    ? `已编排 ${r.assigned} 人：${r.heats} 组，按成绩蛇形分配、中间道优先`
                    : `已按报名顺序排好 ${r.assigned} 人（田赛不分道）`,
                );
              }}
            >
              自动安排组次与道次
            </Button>
            {(rows ?? []).some((r) => r.entry.heat || r.entry.lane || r.entry.qualifyingHeat || r.entry.qualifyingLane) ? (
              <details className="relative">
                <summary className="cursor-pointer rounded-md px-2.5 py-2 text-sm text-slate-500 hover:bg-slate-100">更多</summary>
                <div className="absolute right-0 z-10 mt-1 w-48 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
                  <Button variant="danger" className="w-full justify-center" onClick={() => {
                    if (confirm('清空当前项目所有报名者的组次和道次？')) {
                      void clearHeats(eventId!).then(() => setMessage('已清空组次/道次，可手动填写'));
                    }
                  }}>清空编排</Button>
                </div>
              </details>
            ) : null}
          </div>
        </div>
        {(rows ?? []).length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-400">还没有人报名。</div>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>班级</Th>
                <Th>姓名</Th>
                <Th>性别</Th>
                <Th className="w-20">{useRounds && round === 'prelim' ? '预赛组' : '决赛组'}</Th>
                <Th className="w-20">道次</Th>
                <Th className="w-16" />
              </tr>
            </thead>
            <tbody>
              {(rows ?? []).map((r) => {
                const issues = context && event ? validateEntry({...r.entry,event},context).issues : [];
                return (
                <tr key={r.entry.id} className={issues.length ? 'bg-rose-50' : undefined}>
                  <Td className="text-slate-600">{r.cls ? classLabel(r.cls) : '—'}</Td>
                  <Td className="font-medium text-slate-900">
                    {grouped ? r.teamMembers?.map((student) => student.name).join(' / ') ?? '队伍' : r.student?.name ?? '—'}
                    {issues.length ? <span role="note" className="mt-1 block text-xs font-normal text-rose-700">{issues.map((row) => row.message).join('；')}</span> : null}
                    {needGender && r.student && r.student.gender !== needGender ? (
                      <span className="ml-2 text-[11px] font-normal text-rose-600">性别不符</span>
                    ) : null}
                  </Td>
                  <Td className="text-slate-500">{r.student?.gender ?? '—'}</Td>
                  <Td className="text-slate-600">{(useRounds && round === 'prelim' ? r.entry.qualifyingHeat : r.entry.heat) ?? '—'}</Td>
                  <Td className="text-slate-600">{(useRounds && round === 'prelim' ? r.entry.qualifyingLane : r.entry.lane) ?? '—'}</Td>
                  <Td>
                    <button
                      type="button"
                      aria-label={`移除${r.student?.name ?? '学生'}的报名`}
                      className="rounded p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      onClick={() => void removeEntry(eventId!, r.entry.studentId)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </Td>
                </tr>
              ); })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function ResultsPanel({
  meetId,
  events,
  eventId,
  setEventId,
  event,
}: {
  meetId: number;
  events: MeetEvent[];
  eventId: number | null;
  setEventId: (id: number) => void;
  event?: MeetEvent;
}) {
  const [round, setRound] = useState<'prelim' | 'final'>('final');
  const [roundMessage, setRoundMessage] = useState('');
  const [resultError,setResultError] = useState('');
  async function saveScore(input: Parameters<typeof saveResult>[0]) { try { await saveResult(input);setResultError(''); } catch (e) { setResultError(e instanceof Error ? e.message : '成绩保存失败'); } }
  const rows = useLiveQuery(
    async () => (eventId ? entriesOfEvent(eventId) : []),
    [eventId],
  );
  const results = useLiveQuery(
    async () => (eventId ? resultsOfEvent(eventId) : new Map()),
    [eventId],
  );
  const scores = useLiveQuery(async () => teamScores(meetId), [meetId]);
  const currentRows = (rows ?? []).filter((row) => round !== 'final' || event?.rounds !== 'prelim-final' || results?.get(row.entry.studentId)?.qualified);

  const ranked = useMemo(() => {
    return (rows ?? [])
      .filter((r) => round === 'prelim' ? results?.get(r.entry.studentId)?.qualifyingRank : results?.get(r.entry.studentId)?.rank)
      .sort((a, b) => (round === 'prelim' ? results?.get(a.entry.studentId)?.qualifyingRank ?? 99 : results?.get(a.entry.studentId)?.rank ?? 99) - (round === 'prelim' ? results?.get(b.entry.studentId)?.qualifyingRank ?? 99 : results?.get(b.entry.studentId)?.rank ?? 99));
  }, [rows, results, round]);

  if (!events.length) {
    return <Card className="p-8 text-sm text-slate-500">先在「项目设置」里添加项目。</Card>;
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full max-w-md">
          <Field label="录入哪个项目的成绩">
            <Select value={eventId ?? ''} onChange={(e) => setEventId(Number(e.target.value))}>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} · {e.group}
                </option>
              ))}
            </Select>
          </Field>
          </div>
          {event?.rounds === 'prelim-final' ? <>
            <Field label="轮次"><Select value={round} onChange={(e) => setRound(e.target.value as 'prelim' | 'final')} className="w-32"><option value="prelim">预赛</option><option value="final">决赛</option></Select></Field>
            {round === 'prelim' ? <Button variant="secondary" onClick={async () => { const count = await advanceToFinal(eventId!, 2, 2); setRoundMessage(`已按每组前 2 名 + 最快 2 名标记 ${count} 名晋级者；请核对后安排决赛。`); }}>自动标记晋级</Button> : null}
          </> : null}
        </div>
        <p className="mt-2 text-xs text-slate-400">{round === 'prelim' ? '预赛录入后可按每组前二名及最快成绩自动标记晋级者；预赛不计团体分。' : `决赛按项目设置计算：${scoringSummary(event ?? {})}；预赛晋级与计分名额分开。`}</p>
        {resultError ? <p role="alert" className="mt-2 text-sm text-rose-700">{resultError}</p> : null}
        {roundMessage ? <p role="status" className="mt-2 text-xs text-indigo-700">{roundMessage}</p> : null}
      </Card>

      <Card>
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-800">
          <Medal size={16} className="text-amber-500" />
          {event ? `${event.name} · ${event.group}` : '成绩'}
        </div>
        {currentRows.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-400">这个项目还没人报名。</div>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>班级</Th>
                <Th className="w-28">姓名</Th>
                {event?.eventType === 'field-distance' ? <><Th className="w-24">试次 1</Th><Th className="w-24">试次 2</Th><Th className="w-24">试次 3</Th><Th className="w-24">最佳</Th></> : <Th className="w-40">成绩</Th>}
                <Th className="w-24">名次</Th>
                <Th className="w-24">积分</Th>
                <Th className="w-36">加分</Th>
              </tr>
            </thead>
            <tbody>
              {currentRows.map((r) => {
                const res = results?.get(r.entry.studentId);
                return (
                  <tr key={r.entry.id}>
                    <Td className="text-slate-600">{r.cls ? classLabel(r.cls) : '—'}</Td>
                    <Td className="font-medium text-slate-900">{r.student?.name ?? '—'}</Td>
                    {event?.eventType === 'field-distance' ? <>
                      {[0, 1, 2].map((attemptIndex) => <Td key={attemptIndex}>
                        <SavedInput key={`${eventId}-${r.entry.studentId}-attempt-${attemptIndex}`} type="number" step="0.01" min={0} defaultValue={res?.attempts?.[attemptIndex] ?? ''} aria-label={`${r.student?.name ?? '学生'}试次${attemptIndex + 1}`} className="w-20 py-1 text-sm" onBlur={(e) => {
                          if (!event) return;
                          if (e.target.value.trim() === (res?.attempts?.[attemptIndex] ?? '')) return;
                          const attempts = [...(res?.attempts ?? ['', '', ''])];
                          attempts[attemptIndex] = e.target.value.trim();
                          void saveScore({ eventId: eventId!, studentId: r.entry.studentId, attempts, rank: res?.rank, event });
                        }} />
                      </Td>)}
                      <Td className="font-medium">{res?.result ?? '—'}</Td>
                    </> : <Td>
                      <SavedInput
                        key={`${eventId}-${round}-${r.entry.studentId}-result`}
                        defaultValue={round === 'prelim' ? res?.qualifyingResult ?? '' : res?.result ?? ''}
                        placeholder="13.52 / 4.20 / 7"
                        className="w-32 py-1 text-sm"
                        onBlur={(e) => {
                          if (!event) return;
                          const value = e.target.value.trim();
                          if (value === (round === 'prelim' ? res?.qualifyingResult ?? '' : res?.result ?? '')) return;
                          void saveScore({
                            eventId: eventId!,
                            studentId: r.entry.studentId,
                            result: value || undefined,
                            attempts: round === 'final' ? res?.attempts : undefined,
                            rank: round === 'prelim' ? res?.qualifyingRank : res?.rank,
                            round,
                            event,
                          });
                        }}
                      />
                    </Td>}
                    <Td>
                      <SavedInput
                        key={`${eventId}-${round}-${r.entry.studentId}-rank`}
                        type="number"
                        min={1}
                        step={1}
                        defaultValue={(round === 'prelim' ? res?.qualifyingRank : res?.rank) ?? ''}
                        placeholder="—"
                        className="w-20 py-1 text-sm"
                        onBlur={(e) => {
                          if (!event) return;
                          const raw = e.target.value.trim();
                          if (raw === String((round === 'prelim' ? res?.qualifyingRank : res?.rank) ?? '')) return;
                          void saveScore({
                            eventId: eventId!,
                            studentId: r.entry.studentId,
                            result: round === 'prelim' ? res?.qualifyingResult : res?.result,
                            attempts: round === 'final' ? res?.attempts : undefined,
                            rank: raw === '' ? undefined : Number(raw),
                            round,
                            event,
                          });
                        }}
                      />
                    </Td>
                    <Td>
                      <span className="font-medium text-slate-800">{round === 'prelim' ? (res?.qualified ? <Badge tone="green">已晋级</Badge> : res?.qualifyingRank ? '待定' : '—') : res?.points ?? '—'}</span>
                      {round === 'final' && (event?.teamMultiplier ?? 1) > 1 ? <span className="ml-1 text-xs text-indigo-600">项目 ×{event?.teamMultiplier}</span> : null}
                      {(res?.multiplier ?? 1) > 1 ? (
                        <span className="ml-1 rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-600">
                          ×2
                        </span>
                      ) : null}
                    </Td>
                    <Td>
                      {res?.recordBonus || res?.levelBonus ? (
                        <div className="flex flex-wrap gap-1">
                          {res.recordBonus ? <Badge tone="rose">破校记录</Badge> : null}
                          {res.levelBonus ? <Badge tone="amber">达二级</Badge> : null}
                          {res.recordBonus && res.levelBonus ? (
                            <span className="text-[11px] text-slate-400">不叠加</span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-800">团体总分</h2>
          {(scores ?? []).length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">录入名次后这里会自动累计。</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th className="w-16">名次</Th>
                  <Th>班级</Th>
                  <Th className="w-24">金牌</Th>
                  <Th className="w-24">总分</Th>
                </tr>
              </thead>
              <tbody>
                {(scores ?? []).map((s, i) => (
                  <tr key={s.classId}>
                    <Td className="text-slate-400">{i + 1}</Td>
                    <Td className="font-medium text-slate-900">{s.cls ? classLabel(s.cls) : '—'}</Td>
                    <Td>{s.golds}</Td>
                    <Td className="font-semibold">{s.points}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-800">本项目前三名</h2>
          {ranked.slice(0, 3).length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">还没填名次。</p>
          ) : (
            <ol className="mt-3 space-y-2 text-sm">
              {ranked.slice(0, 3).map((r, i) => (
                <li key={r.entry.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                  <span className="flex items-center gap-2">
                    <Badge tone={i === 0 ? 'amber' : i === 1 ? 'slate' : 'indigo'}>{i + 1}</Badge>
                    <span className="font-medium text-slate-800">{r.student?.name}</span>
                    <span className="text-xs text-slate-400">{r.cls ? classLabel(r.cls) : ''}</span>
                  </span>
                  <span className="text-xs text-slate-500">
                    {results?.get(r.entry.studentId)?.result ?? ''}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      <RecordsPanel meetId={meetId} />
    </div>
  );
}

/** 校记录榜：跨届保存的校记录，本届破纪录可一键收录 */
function RecordsPanel({ meetId }: { meetId: number }) {
  const records = useLiveQuery(() => listRecords(), []);
  const bests = useLiveQuery(() => meetBests(meetId), [meetId]);
  const meetEvents = useLiveQuery(() => listEvents(meetId), [meetId]);
  const [msg, setMsg] = useState('');

  const broken = useMemo(() => (bests ?? []).filter((b) => b.brokeRecord), [bests]);
  /** 还没收录进记录榜的破纪录成绩 */
  const pending = useMemo(
    () =>
      broken.filter(
        (b) =>
          !(records ?? []).some(
            (r) => r.eventName === b.event.name && r.group === b.event.group && r.mark === b.best.mark,
          ),
      ),
    [broken, records],
  );

  async function archive() {
    const n = await archiveBests(meetId);
    setMsg(n > 0 ? `已收录 ${n} 项新纪录到校记录榜` : '没有新的破纪录成绩需要收录');
  }

  function exportCSV() {
    const rows: Array<Array<string | number>> = [['项目', '组别', '校记录', '保持者', '年份']];
    (records ?? []).forEach((r) => rows.push([r.eventName, r.group, r.mark, r.holder, r.year]));
    downloadCSV(`校记录榜-${todayISO()}.csv`, rows);
  }

  function printRecords() {
    const body = (records ?? [])
      .map(
        (r) =>
          `<tr><td>${htmlEsc(r.eventName)}</td><td>${htmlEsc(r.group)}</td><td class="num">${htmlEsc(r.mark)}</td><td>${htmlEsc(r.holder)}</td><td class="num">${htmlEsc(r.year)}</td></tr>`,
      )
      .join('');
    printDoc(
      '校记录榜',
      `<h1>校记录榜</h1><div class="meta">导出日期 ${todayISO()}</div><table><thead><tr><th>项目</th><th style="width:110px">组别</th><th style="width:110px">校记录</th><th style="width:120px">保持者</th><th style="width:80px">年份</th></tr></thead><tbody>${body || '<tr><td colspan="5">还没有校记录</td></tr>'}</tbody></table>`,
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
        <div>
          <div className="text-sm font-semibold text-slate-800">校记录榜</div>
          <div className="mt-0.5 text-xs text-slate-500">
            跨届保存；本届破校记录的成绩可以一键收录，同名项目+组别会覆盖旧记录
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void archive()}>
            收录本届破纪录
          </Button>
          <Button variant="secondary" onClick={exportCSV}>
            导出 CSV
          </Button>
          <Button variant="secondary" onClick={printRecords}>
            打印
          </Button>
        </div>
      </div>

      {msg ? <div className="px-5 pt-3 text-xs text-indigo-600">{msg}</div> : null}

      {pending.length ? (
        <div className="px-5 pt-3 text-xs text-slate-500">
          本届待收录：
          {pending
            .slice(0, 4)
            .map((b) => `${b.event.name}·${b.event.group} ${b.best.mark}（${b.best.student?.name ?? '—'}）`)
            .join('、')}
          {pending.length > 4 ? ` 等 ${pending.length} 项` : ''}
        </div>
      ) : null}

      {(records ?? []).length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-slate-400">
          还没有校记录。录入成绩并填了项目记录后，点「收录本届破纪录」就会写进这里。
        </div>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>项目</Th>
              <Th className="w-32">组别</Th>
              <Th className="w-28">校记录</Th>
              <Th className="w-32">保持者</Th>
              <Th className="w-24">年份</Th>
              <Th className="w-16" />
            </tr>
          </thead>
          <tbody>
            {(records ?? []).map((r) => {
              const ev = (meetEvents ?? []).find((e) => e.name === r.eventName && e.group === r.group);
              const evMark = ev?.record ?? '';
              const mismatch = !!evMark && evMark.trim() !== r.mark.trim();
              return (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <Td className="font-medium text-slate-900">{r.eventName}</Td>
                  <Td className="text-slate-600">{r.group}</Td>
                  <Td>
                    <div className="font-semibold text-slate-800">{r.mark}</div>
                    {mismatch ? (
                      <div className="text-[11px] text-slate-400">项目设置里是 {evMark}</div>
                    ) : null}
                  </Td>
                  <Td className="text-slate-700">{r.holder}</Td>
                  <Td className="text-slate-500">{r.year}</Td>
                  <Td>
                    <button
                      type="button"
                      title="删除这条记录"
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      onClick={() => void deleteRecord(r.id!)}
                    >
                      <Trash2 size={14} />
                    </button>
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

