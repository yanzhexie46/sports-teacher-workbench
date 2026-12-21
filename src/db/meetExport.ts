import { eventSchedule,estimateDuration } from './meetSchedule';
/**
 * 校运会与 121 编排系统之间的衔接：
 * - 报名表（.xlsx）：按 121「统一版」模板的版式生成，可直接导入 121
 * - 秩序册（.docx）：按 121 秩序册的六个部分组织（代表队统计 / 项目统计 / 代表队名单 / 竞赛日程 / 竞赛分组 / 赛会纪录）
 */

import { db } from './db';
import { entryMemberIds, eventKind } from './meetRules';
import type { ClassRecord, Entry, Meet, MeetEvent, Student } from './types';
import { classLabel, gradeLabel } from '../lib/format';
import type { CellValue, SheetSpec } from '../lib/xlsx';
import type { DocBlock } from '../lib/docx';
import { bibRange, buildBibs, type BibInfo } from './bib';



interface Bundle {
  meet: Meet;
  events: MeetEvent[];
  classes: Map<number, ClassRecord>;
  students: Map<number, Student>;
  entries: Entry[];
  /** 参赛号码（分队序号 + 班内顺序） */
  bibs: Map<number, BibInfo>;
}

async function loadBundle(meetId: number): Promise<Bundle> {
  const meet = await db.meets.get(meetId);
  if (!meet) throw new Error('运动会不存在');
  const events = await db.meetEvents.where('meetId').equals(meetId).toArray();
  const entries = await db.entries.where('eventId').anyOf(events.map((e) => e.id!)).toArray();
  const classIds = [...new Set(entries.map((e) => e.classId))];
  const studentIds = [...new Set(entries.flatMap(entryMemberIds))];
  const classes = await db.classes.bulkGet(classIds);
  const students = await db.students.bulkGet(studentIds);
  return {
    meet,
    events,
    entries,
    classes: new Map(classes.filter(Boolean).map((c) => [c!.id!, c!])),
    students: new Map(students.filter(Boolean).map((s) => [s!.id!, s!])),
    bibs: await buildBibs(meetId),
  };
}

export interface SignupBuild {
  sheets: SheetSpec[];
  fileName: string;
  /** 有多少条报名落在模板的 3 个项目列之外，导出时会丢 */
  overflow: number;
}

/** 生成 121 统一版报名表（按 年级 × 性别 分 sheet） */
export async function buildSignupSheets(meetId: number): Promise<SignupBuild> {
  const b = await loadBundle(meetId);
  const grades = [...new Set(Array.from(b.classes.values()).map((c) => c.grade))].sort(
    (x, y) => x - y,
  );

  // 先按 学生 汇总项目，避免同一人跨行拆散
  type Row = { student: Student; cls: ClassRecord; personal: string[]; team: string[] };
  const byGradeGender = new Map<string, Map<number, Row>>();
  let overflow = 0;

  for (const e of b.entries.flatMap((entry) => entryMemberIds(entry).map((studentId) => ({...entry,studentId})))) {
    const ev = b.events.find((x) => x.id === e.eventId);
    const st = b.students.get(e.studentId);
    const cls = b.classes.get(e.classId);
    if (!ev || !st || !cls) continue;
    const key = `${cls.grade}|${st.gender}`;
    const students = byGradeGender.get(key) ?? new Map<number, Row>();
    const row = students.get(st.id!) ?? { student: st, cls, personal: [], team: [] };
    const bucket = eventKind(ev) !== 'individual' ? row.team : row.personal;
    if (bucket.length < 3) bucket.push(ev.name);
    else if (eventKind(ev) === 'individual') overflow += 1;
    students.set(st.id!, row);
    byGradeGender.set(key, students);
  }

  const sheets: SheetSpec[] = [];
  const participatingYears = new Set(
    Array.from(b.classes.values())
      .map((c) => c.yearId)
      .filter((id): id is number => typeof id === 'number'),
  );
  const allClasses = await db.classes.toArray();

  for (const grade of grades) {
    const groupName = gradeLabel(grade);
    // 参赛单位按「同一年级、同一学年」的完整班级名单给，方便 121 做下拉
    const gradeClasses = allClasses
      .filter((c) => c.grade === grade && participatingYears.has(c.yearId))
      .sort((x, y) => x.name.localeCompare(y.name, 'zh'));
    const maleEvents = [
      ...new Set(b.events.filter((e) => e.group?.includes('男')).map((e) => e.name)),
    ];
    const femaleEvents = [
      ...new Set(b.events.filter((e) => e.group?.includes('女')).map((e) => e.name)),
    ];

    for (const gender of ['男', '女'] as const) {
      const sheetName = `${groupName}${gender === '男' ? '男子' : '女子'}`;
      const rows: CellValue[][] = [
        [`${sheetName} 报名表（统一版）`],
        [`运动会：${b.meet.name}`, '', '', `分组：${groupName}`, `性别：${gender}`],
        [
          '填写注意事项：1.不要删除表格中的任意一列内容；2.必填项：单位、姓名、性别、报名项目；3.号码＝分队序号(2位)+班内报名顺序(2位)，如 0101＝七年级1班第 1 位，可直接用于号码布。',
        ],
        ['单位', '号码', '姓名', '性别', '报名项目1', '报名项目2', '报名项目3', '集体项目1', '集体项目2', '集体项目3'],
      ];

      const list = [...(byGradeGender.get(`${grade}|${gender}`)?.values() ?? [])].sort((x, y) => {
        const bx = b.bibs.get(x.student.id!)?.bib ?? '';
        const by = b.bibs.get(y.student.id!)?.bib ?? '';
        const c = bx.localeCompare(by);
        return c !== 0 ? c : x.student.name.localeCompare(y.student.name, 'zh');
      });

      for (const r of list) {
        rows.push([
          classLabel(r.cls),
          b.bibs.get(r.student.id!)?.bib ?? '',
          r.student.name,
          gender,
          r.personal[0] ?? '',
          r.personal[1] ?? '',
          r.personal[2] ?? '',
          r.team[0] ?? '',
          r.team[1] ?? '',
          r.team[2] ?? '',
        ]);
      }

      sheets.push({
        name: sheetName,
        rows,
        widths: [18, 10, 12, 8, 14, 14, 14, 14, 14, 14],
        titleRow: 1,
        noteRow: 3,
        headerRow: 4,
        freezeRows: 4,
        merges: ['A1:J1', 'A3:J3'],
      });
    }

    sheets.push({
      name: `${groupName}参赛单位`,
      rows: [['参赛单位'], ...gradeClasses.map((c) => [classLabel(c)])],
      widths: [30],
      headerRow: 1,
    });
    sheets.push({
      name: `${groupName}男子项目`,
      rows: [['男子项目'], ...maleEvents.map((n) => [n])],
      widths: [30],
      headerRow: 1,
    });
    sheets.push({
      name: `${groupName}女子项目`,
      rows: [['女子项目'], ...femaleEvents.map((n) => [n])],
      widths: [30],
      headerRow: 1,
    });
  }

  const suffix = grades.length === 1 ? gradeLabel(grades[0]) : '全部年级';
  return { sheets, fileName: `${b.meet.name}_${suffix}报名表.xlsx`, overflow };
}

export interface OrderBookBuild {
  blocks: DocBlock[];
  fileName: string;
  counts: { classes: number; people: number; events: number };
}

/** 生成秩序册（.docx）：六个部分对齐 121 的秩序册目录 */
export async function buildOrderBook(meetId: number): Promise<OrderBookBuild> {
  const b = await loadBundle(meetId);
  const blocks: DocBlock[] = [];

  // 统计口径
  const peopleByClass = new Map<number, { male: Set<number>; female: Set<number> }>();
  for (const e of b.entries.flatMap((entry) => entryMemberIds(entry).map((studentId) => ({...entry,studentId})))) {
    const st = b.students.get(e.studentId);
    if (!st) continue;
    const rec = peopleByClass.get(e.classId) ?? { male: new Set(), female: new Set() };
    if (st.gender === '男') rec.male.add(st.id!);
    else rec.female.add(st.id!);
    peopleByClass.set(e.classId, rec);
  }
  const classIds = [...peopleByClass.keys()].sort((x, y) => {
    const cx = b.classes.get(x);
    const cy = b.classes.get(y);
    if (!cx || !cy) return 0;
    return cx.grade - cy.grade || cx.name.localeCompare(cy.name, 'zh');
  });
  const people = [...peopleByClass.values()].reduce((n, r) => n + r.male.size + r.female.size, 0);

  blocks.push({ type: 'title', text: `${b.meet.name} 秩序册` });
  blocks.push({ type: 'p', text: `${b.meet.startDate} 至 ${b.meet.endDate}`, align: 'center' });
  if (b.meet.venue) blocks.push({ type: 'p', text: b.meet.venue, align: 'center' });
  blocks.push({ type: 'p', text: '' });
  blocks.push({
    type: 'p',
    text: '说明：本册由工作台内置编排生成，未定的具体时间和场地请核对后补充；预计用时仅供排程参考。',
    align: 'center',
  });
  blocks.push({ type: 'pageBreak' });

  blocks.push({ type: 'h1', text: '目　录' });
  ['一、代表队统计', '二、项目统计', '三、代表队名单', '四、竞赛日程表', '五、竞赛分组表', '六、赛会纪录'].forEach(
    (t) => blocks.push({ type: 'p', text: t }),
  );
  blocks.push({ type: 'pageBreak' });

  // 一、代表队统计
  blocks.push({ type: 'h1', text: '一、代表队统计' });
  const teamRows: string[][] = [['序号', '参赛单位', '组别', '号码范围', '人数', '男子', '女子', '总人数']];
  classIds.forEach((id, i) => {
    const cls = b.classes.get(id);
    const rec = peopleByClass.get(id)!;
    teamRows.push([
      String(i + 1),
      cls ? classLabel(cls) : '班级已删除',
      cls ? gradeLabel(cls.grade) : '',
      bibRange(b.bibs, [...rec.male, ...rec.female]),
      String(rec.male.size + rec.female.size),
      String(rec.male.size),
      String(rec.female.size),
      String(rec.male.size + rec.female.size),
    ]);
  });
  teamRows.push(['', '合计', '', '', String(people), '', '', String(people)]);
  blocks.push({ type: 'table', rows: teamRows, widths: [7, 22, 11, 18, 8, 8, 8, 8] });
  blocks.push({ type: 'pageBreak' });

  // 二、项目统计（只列有报名的项目，空项目不出现在秩序册里）
  blocks.push({ type: 'h1', text: '二、项目统计' });
  const activeEvents = b.events.filter((ev) => b.entries.some((e) => e.eventId === ev.id));
  const eventRows: string[][] = [['项目', '组别', '男子人数', '女子人数']];
  for (const ev of activeEvents) {
    let male = 0;
    let female = 0;
    for (const e of b.entries.filter((x) => x.eventId === ev.id).flatMap((entry) => entryMemberIds(entry).map((studentId) => ({...entry,studentId})))) {
      const st = b.students.get(e.studentId);
      if (!st) continue;
      if (st.gender === '男') male += 1;
      else female += 1;
    }
    eventRows.push([ev.name, ev.group, String(male), String(female)]);
  }
  blocks.push({ type: 'table', rows: eventRows, widths: [30, 24, 16, 16] });
  blocks.push({ type: 'pageBreak' });

  // 三、代表队名单
  blocks.push({ type: 'h1', text: '三、代表队名单' });
  for (const id of classIds) {
    const cls = b.classes.get(id);
    const rec = peopleByClass.get(id)!;
    blocks.push({ type: 'h2', text: cls ? classLabel(cls) : '班级已删除' });
    blocks.push({
      type: 'p',
      text: `领队：　　　　　教练：　　　　　队医：　　　　　人数：${rec.male.size + rec.female.size} 人`,
    });
    const boys = [...rec.male];
    const girls = [...rec.female];
    const fmt = (ids: number[]) =>
      ids
        .map((sid) => ({ sid, stu: b.students.get(sid), bib: b.bibs.get(sid)?.bib ?? '' }))
        .filter((x): x is { sid: number; stu: Student; bib: string } => !!x.stu)
        .sort((x, y) => x.bib.localeCompare(y.bib))
        .map((x) => `${x.bib} ${x.stu.name}`)
        .join('　　');
    blocks.push({ type: 'p', text: `男子：${boys.length ? fmt(boys) : '—'}` });
    blocks.push({ type: 'p', text: `女子：${girls.length ? fmt(girls) : '—'}` });
  }
  blocks.push({ type: 'pageBreak' });

  // 四、竞赛日程表
  blocks.push({ type: 'h1', text: '四、竞赛日程表' });
  blocks.push({
    type: 'p',
    text: '单元日期、具体时间、场地和预计用时自动带入。未定具体时间的项目仅列单元窗口；预计用时按串行计算，多场地并行需核对。',
  });
  const awaitResults=await db.results.where('eventId').anyOf(b.events.map(event=>event.id!)).toArray();
  const scheduleRows: string[][] = [['序号', '项目', '组别', '赛次', '人数', '组数', '日期 / 时间', '场地', '比赛单元 / 预计用时']];
  b.events
    .filter((ev) => b.entries.some((e) => e.eventId === ev.id))
    .forEach((ev, i) => {
      const list = b.entries.filter((x) => x.eventId === ev.id);
      const heats = new Set(list.map((x) => x.heat ?? 1));
      const slot=eventSchedule(ev,b.meet),estimate=estimateDuration(ev,b.entries,awaitResults);
      scheduleRows.push([
        String(i + 1),
        ev.name,
        ev.group,
        ev.rounds === 'prelim-final' ? '预赛 + 决赛' : '决赛',
        String(list.length),
        String(heats.size || 1),
        `${slot.date ?? ''} ${slot.start && slot.end ? `${slot.start}–${slot.end}` : '具体时间待定'}${slot.unit ? `（单元窗口 ${slot.unit.startTime}–${slot.unit.endTime}）` : ''}`,
        slot.venue || '',
        `${slot.unit?.name ?? '未分配'} / ${Number(estimate.minutes.toFixed(1))} 分钟；${estimate.detail}`,
      ]);
    });
  blocks.push({ type: 'table', rows: scheduleRows, widths: [5, 18, 13, 12, 6, 6, 25, 15, 25] });
  blocks.push({ type: 'pageBreak' });

  // 五、竞赛分组表（径赛按道次，田赛/趣味按出场序号）
  blocks.push({ type: 'h1', text: '五、竞赛分组表' });
  for (const ev of b.events) {
    const list = b.entries.filter((x) => x.eventId === ev.id);
    if (!list.length) continue;
    const laneBased = ev.category === '径赛';
    const heats = [...new Set(list.map((x) => x.heat ?? 1))].sort((x, y) => x - y);
    blocks.push({ type: 'h2', text: `${ev.name} · ${ev.group}（${list.length} 人 / ${heats.length} 组）` });
    for (const heat of heats) {
      const inHeat = list
        .filter((x) => (x.heat ?? 1) === heat)
        .sort((x, y) => (x.lane ?? 99) - (y.lane ?? 99));
      blocks.push({ type: 'p', text: `第 ${heat} 组`, bold: true });
      const rows: string[][] = [[laneBased ? '道次' : '序号', '号码', '姓名', '单位']];
      const usedLanes = new Set<number>();
      inHeat.forEach((e) => {
        const cls = b.classes.get(e.classId);
        // 道次去重：同组内出现重复或空缺时，补一个没被占用的道次，避免两人共用一道
        let lane = e.lane && !usedLanes.has(e.lane) ? e.lane : 0;
        if (!lane) {
          for (let l = 1; l <= 99; l++) {
            if (!usedLanes.has(l)) {
              lane = l;
              break;
            }
          }
        }
        usedLanes.add(lane);
        rows.push([
          String(lane),
          entryMemberIds(e).map((id) => b.bibs.get(id)?.bib ?? '').join(' / '),
          entryMemberIds(e).map((id) => b.students.get(id)?.name ?? '').join(' / '),
          cls ? classLabel(cls) : '',
        ]);
      });
      blocks.push({ type: 'table', rows, widths: [12, 16, 24, 32] });
    }
  }
  blocks.push({ type: 'pageBreak' });

  // 六、赛会纪录
  blocks.push({ type: 'h1', text: '六、赛会纪录' });
  const records = (await db.records.toArray()).sort(
    (x, y) => x.eventName.localeCompare(y.eventName, 'zh') || x.group.localeCompare(y.group, 'zh'),
  );
  if (!records.length) {
    blocks.push({ type: 'p', text: '暂无校记录。可在「校运会 → 成绩与积分」里收录本届破纪录成绩。' });
  } else {
    const rows: string[][] = [['项目', '组别', '成绩', '保持者', '年份']];
    records.forEach((r) => rows.push([r.eventName, r.group, r.mark, r.holder, r.year]));
    blocks.push({ type: 'table', rows, widths: [26, 22, 16, 20, 12] });
  }

  return {
    blocks,
    fileName: `${b.meet.name}_秩序册.docx`,
    counts: { classes: classIds.length, people, events: new Set(b.entries.map((e) => e.eventId)).size },
  };
}

