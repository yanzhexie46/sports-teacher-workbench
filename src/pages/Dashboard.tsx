import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  HeartPulse,
  Medal,
  School,
  Trophy,
  UsersRound,
} from 'lucide-react';
import { db } from '../db/db';
import { getCurrentSemester, getCurrentYear } from '../db/repos';
import { Badge, Button, Card, Notice, PageHeader } from '../components/ui';
import { DemoDataModal } from '../components/DemoDataModal';
import { isDemo } from '../lib/environment';
import { useLocalNow } from '../lib/schoolTimes';
import { classLabel, todayISO } from '../lib/format';
import ScheduleOverview from '../features/progress/ScheduleOverview';

export default function Dashboard() {
  useLocalNow(); // Keep the page's date header in sync when a tab stays open overnight.
  const [stepsExpanded, setStepsExpanded] = useState(false);
  const [seedOpen,setSeedOpen] = useState(false);
  const [seedNotice,setSeedNotice] = useState('');
  const empty = useLiveQuery(async () => (await Promise.all(db.tables.map((table) => table.count()))).every((count) => count === 0), []);
  const year = useLiveQuery(() => getCurrentYear(), []);
  const semester = useLiveQuery(() => getCurrentSemester(), []);

  // 今日课次 + 课后待补录的提醒（数据都在本机，本地算，不发请求）
  const todo = useLiveQuery(async () => {
    const lessons = await db.lessons.toArray();
    // 还没填固定课表的班级（排课按学校统一课表，不再逐节手排）
    const currentYear = await db.years.filter((y) => y.isCurrent).first();
    const yearClasses = currentYear ? await db.classes.where('yearId').equals(currentYear.id!).toArray() : [];
    const semesterNow = await getCurrentSemester();
    const slots = semesterNow
      ? await db.timetable.where('semesterId').equals(semesterNow.id!).toArray()
      : [];
    const withTimetable = new Set(slots.map((s) => s.classId));
    const noTimetable = yearClasses.filter((c) => !withTimetable.has(c.id!));

    const observations = await db.observations.toArray();
    const obsLessonIds = new Set(observations.filter((o) => [o.participation,o.cooperation,o.skill,o.discipline].some((value) => typeof value === 'number') || !!o.tags?.length || !!o.comment?.trim()).map((o) => o.lessonId));
    const pendingObs = lessons.filter((l) => l.status === '已上' && !obsLessonIds.has(l.id!)).length;

    const [entryCount, resultCount] = await Promise.all([db.entries.count(), db.results.count()]);
    return {
      pendingObs,
      pendingEntries: Math.max(0, entryCount - resultCount),
      noTimetableCount: noTimetable.length,
      noTimetableNames: noTimetable.map((c) => classLabel(c)),
      semesterLabel: semesterNow ? `${semesterNow.name}` : '',
    };
  }, []);
  const stats = useLiveQuery(async () => {
    const current = await getCurrentYear();
    const [classes, students, plans, lessons, done, fitness, meets, teams, observations] = await Promise.all([
      current ? db.classes.where('yearId').equals(current.id!).count() : 0,
      db.students.count(),
      db.plans.count(),
      db.lessons.count(),
      db.lessons.filter((l) => l.status === '已上').count(),
      db.fitnessTests.count(),
      db.meets.count(),
      db.teams.count(),
      db.observations.filter((o) => [o.participation,o.cooperation,o.skill,o.discipline].some((value) => typeof value === 'number') || !!o.tags?.length || !!o.comment?.trim()).count(),
    ]);
    return { classes, students, plans, lessons, done, fitness, meets, teams, observations };
  }, []);

  const steps = [
    {
      done: Boolean(year),
      title: '创建学年与学期',
      desc: '先有学年，后面所有班级和进度都挂在它下面',
      to: '/settings/years',
      icon: CalendarDays,
    },
    {
      done: (stats?.classes ?? 0) > 0,
      title: '添加班级',
      desc: '按年级建班，支持从上一学年复制结构',
      to: '/settings/classes',
      icon: School,
    },
    {
      done: (stats?.students ?? 0) > 0,
      title: '导入学生名册',
      desc: '支持连续添加和整列粘贴 Excel',
      to: '/settings/students',
      icon: UsersRound,
    },
    {
      done: (stats?.lessons ?? 0) > 0,
      title: '排教学进度',
      desc: '单元 → 课次 → 目标达成度，按班级各排一条线',
      to: '/progress',
      icon: ClipboardList,
    },
    {
      done: (stats?.fitness ?? 0) > 0,
      title: '录入体测成绩',
      desc: '按项目整班录入，自动判等级并标出待关注学生',
      to: '/fitness',
      icon: HeartPulse,
    },
    {
      done: (stats?.meets ?? 0) > 0,
      title: '组织校运会',
      desc: '项目设置 → 报名 → 成绩与团体积分',
      to: '/meets',
      icon: Trophy,
    },
    {
      done: (stats?.teams ?? 0) > 0,
      title: '建运动队',
      desc: '带训计划、训练日志、运动员成绩档案',
      to: '/teams',
      icon: Medal,
    },
    {
      done: (stats?.plans ?? 0) > 0,
      title: '建立教案库',
      desc: '整理教案模板，编辑内容并关联到课次',
      to: '/plans',
      icon: BookOpen,
    },
  ];
  const completedSteps = steps.filter((step) => step.done).length;
  const compactSteps = completedSteps >= 7 && !stepsExpanded;

  const cards = [
    { label: '班级', value: stats?.classes ?? 0, unit: '个', to: '/settings/classes' },
    { label: '学生', value: stats?.students ?? 0, unit: '人', to: '/settings/students' },
    { label: '课次', value: stats?.lessons ?? 0, unit: '节', to: '/progress' },
    { label: '已完成课次', value: stats?.done ?? 0, unit: '节', to: '/progress' },
    { label: '体测记录', value: stats?.fitness ?? 0, unit: '条', to: '/fitness' },
    { label: '课堂表现', value: stats?.observations ?? 0, unit: '条', to: '/progress' },
  ];

  return (
    <div>
      <PageHeader
        title="工作台"
        description={
          year
            ? `${year.name} 学年 · ${semester?.name ?? '未设置学期'}`
            : '还没有学年数据，从下面第一步开始'
        }
      />

      {isDemo ? <p className="mb-4 text-sm text-slate-500">在线演示 · 数据保存在当前浏览器，与本地工作台不自动同步；清除浏览器数据会丢失记录，请定期导出备份。</p> : null}
      {empty === true ? <Card className="mb-5 space-y-3 border-indigo-200 bg-indigo-50/50 p-5">
        <h2 className="font-semibold text-slate-900">一键体验体育教师工作台</h2>
        <p className="text-sm text-slate-600">按实际带班情况配置班级数和各班人数，生成虚构名册及固定课表。教案、体测、赛事和运动队可自行添加；示例仅保存在当前浏览器。</p>
        <Button onClick={() => setSeedOpen(true)}>配置并生成示例数据</Button>
      </Card> : null}
      {seedNotice ? <div role="status" className="mb-4"><Notice tone="success">{seedNotice}</Notice></div> : null}
      {seedOpen ? <DemoDataModal onClose={() => setSeedOpen(false)} onDone={(message) => { setSeedOpen(false); setSeedNotice(message); }} /> : null}
      <ScheduleOverview semesterId={semester?.id} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        {cards.map((c) => (
          <Link
            key={c.label}
            to={c.to}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300 hover:shadow"
          >
            <div className="text-sm text-slate-500">{c.label}</div>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-2xl font-semibold text-slate-900">{c.value}</span>
              <span className="text-xs text-slate-400">{c.unit}</span>
            </div>
          </Link>
        ))}
      </div>

      <Card className="mt-6 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-800">今日与待办</h2>
          <span className="text-xs text-slate-400">{todayISO()}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Link
            to="/progress"
            className="rounded-lg border border-slate-200 px-3.5 py-3 transition hover:border-indigo-300 hover:bg-indigo-50/40"
          >
            <div className="text-xs text-slate-500">已上但没记课堂表现</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-xl font-semibold text-slate-900">{todo?.pendingObs ?? 0}</span>
              <span className="text-xs text-slate-400">节</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {(todo?.pendingObs ?? 0) === 0 ? '都补录完了' : '到「班级 → 课堂表现」按课次补录'}
            </div>
          </Link>
          <Link
            to="/meets"
            className="rounded-lg border border-slate-200 px-3.5 py-3 transition hover:border-indigo-300 hover:bg-indigo-50/40"
          >
            <div className="text-xs text-slate-500">校运会已报名未录成绩</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-xl font-semibold text-slate-900">{todo?.pendingEntries ?? 0}</span>
              <span className="text-xs text-slate-400">人</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {(todo?.pendingEntries ?? 0) === 0 ? '成绩都录完了' : '到「校运会 → 成绩与积分」录入'}
            </div>
          </Link>
          <Link
            to="/progress"
            className="rounded-lg border border-slate-200 px-3.5 py-3 transition hover:border-indigo-300 hover:bg-indigo-50/40"
          >
            <div className="text-xs text-slate-500">还没填固定课表的班级</div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-xl font-semibold text-slate-900">{todo?.noTimetableCount ?? 0}</span>
              <span className="text-xs text-slate-400">个</span>
            </div>
            <div className="mt-1 truncate text-xs text-slate-500">
              {(todo?.noTimetableCount ?? 0) === 0
                ? `本学期每个班都填好了课表`
                : `${(todo?.noTimetableNames ?? []).slice(0, 2).join('、')}${(todo?.noTimetableCount ?? 0) > 2 ? ' 等' : ''}`}
            </div>
          </Link>
        </div>
      </Card>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">开始使用</h2>
            <div className="flex items-center gap-2">
              <Badge tone="indigo">{completedSteps} / {steps.length}</Badge>
              {completedSteps >= 7 ? <button type="button" className="text-xs font-medium text-indigo-600 hover:underline" onClick={() => setStepsExpanded((expanded) => !expanded)}>{stepsExpanded ? '收起步骤' : '展开步骤'}</button> : null}
            </div>
          </div>
          {compactSteps ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">上手流程已完成 {completedSteps}/{steps.length}。需要查看或补充步骤时，可点击“展开步骤”。</p> : <ol className="grid gap-1 sm:grid-cols-2">
            {steps.map((s, index) => {
              const Icon = s.icon;
              return (
                <li key={s.title}>
                  <Link to={s.to} className="flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-slate-50">
                    <span
                      className={
                        s.done
                          ? 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600'
                          : 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500'
                      }
                    >
                      {s.done ? <CheckCircle2 size={16} /> : <Icon size={16} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-800">
                        {index + 1}. {s.title}
                      </span>
                      <span className="block text-xs leading-snug text-slate-500">{s.desc}</span>
                    </span>
                    <ArrowRight size={15} className="shrink-0 text-slate-300" />
                  </Link>
                </li>
              );
            })}
          </ol>}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-800">数据在哪</h2>
          <p className="text-sm leading-relaxed text-slate-600">
            所有数据保存在这台电脑的浏览器里（IndexedDB），断网也能用。换电脑或重装系统前，请到
            <Link to="/data" className="mx-1 font-medium text-indigo-600 hover:underline">
              数据备份
            </Link>
            导出一份 JSON。
          </p>
          <div className="mt-4 space-y-2 rounded-lg bg-slate-50 px-3.5 py-3 text-xs leading-relaxed text-slate-500">
            <div>建议每学期末导出一次备份，文件名带日期，存到网盘或 U 盘。</div>
            <div>
              教案库支持保存和编辑教案模板，也可将教案关联到教学课次。
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

